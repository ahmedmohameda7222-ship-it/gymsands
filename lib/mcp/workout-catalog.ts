import type { McpContext } from "@/lib/mcp/auth";
import type { ActivityCatalogProvider } from "@/services/activity-catalog/server/provider";
import { createActivityCatalogProvider } from "@/services/activity-catalog/server/selector";
import { activityToWorkout, libraryActivityToWorkout } from "@/lib/activity-catalog/adapter";
import type { CatalogResult, TrainingActivity } from "@/lib/activity-catalog/types";
import { asCatalogError } from "@/lib/activity-catalog/errors";
import { resolveReviewedAdvancedMappingIdentity } from "@/lib/train/muscle-intelligence/advanced-mapping-registry";
import type { Workout } from "@/types";
import { serverEnv } from "@/lib/integrations/env";
import { createLibraryActivityProvider } from "@/services/activity-catalog/server/library-selector";
import type { LibraryActivityProvider } from "@/services/activity-catalog/server/library-provider";
import { asLibraryProviderError } from "@/services/activity-catalog/server/library-errors";
import type { LibraryActivity, LibraryActivityDetail, LibraryProviderMeta, LibraryResult } from "@/lib/activity-catalog/library-types";
import { toCatalogLocaleFromIntlLocale } from "@/lib/activity-catalog/catalog-locale";
import { hasVerifiedLibraryAuthority, libraryPlanMapping } from "@/lib/train/muscle-intelligence/library-plan-mapping";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 50;
const MAX_PAGES = 4;
const SEARCH_DETAIL_CONCURRENCY = 4;
const NON_DISTINCTIVE_EQUIPMENT_WORDS = new Set(["machine","dumbbell","barbell","cable","band","kettlebell"]);

export class WorkoutCatalogResolutionError extends Error {
  constructor(readonly code: string, message: string) { super(message.slice(0, 490)); }
}
function clean(value: string) { return value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(); }
function aliases(activity: TrainingActivity) {
  return [activity.name, activity.slug, ...Object.values(activity.translations).flatMap(x => x.name ? [x.name] : [])].map(clean);
}
function exactName(activity: TrainingActivity, name: string) { return aliases(activity).includes(clean(name)); }
function publicExercise(activity: TrainingActivity, meta: CatalogResult<unknown>["meta"]) {
  const workout = activityToWorkout(activity, meta);
  return { exercise_id: workout.id, exercise_name: workout.name.slice(0, 200), equipment: searchEquipment(workout.equipment), target_muscle: searchMuscles(workout.target_muscle), heatmap_mapped: Boolean(resolveReviewedAdvancedMappingIdentity({ id: workout.id })) };
}
// The public response requires nonblank strings. Do not invent equipment or anatomy.
function searchEquipment(value: string) { return value.trim().slice(0,200) || "Not specified by Exercise Library"; }
function searchMuscles(value: string, heatMapNotApplicable = false) { return value.trim().slice(0,200) || (heatMapNotApplicable ? "Not applicable" : "Not specified by Exercise Library"); }
function checked<T>(result: CatalogResult<T>) {
  if (result.meta.degraded) throw new WorkoutCatalogResolutionError("exercise_catalog_unavailable", "Exercise Library is degraded. No workout plan was saved; retry when the authoritative catalog is available.");
  return result;
}
function choices(items: ReadonlyArray<{id:string;name:string}>) { return items.slice(0, 3).map(x => `${x.name.slice(0, 65)} (${x.id})`).join("; "); }
function invalidName(name:string, items:ReadonlyArray<{id:string;name:string}>, code = "exercise_not_found") {
  return new WorkoutCatalogResolutionError(code, `No unique verified exercise for '${name.slice(0, 90)}'. ${items.length ? `Choose the exact variant: ${choices(items)}. ` : ""}Use search_exercises and retry with the catalog exercise_id. No plan was saved.`);
}

type ResolvedWorkout = Workout & { planHeatmapMapped?: boolean };
type WorkoutCatalogResolver = {
  search(query: string, locale: string, limit: number, domain?: string): Promise<{ exercises: ReturnType<typeof publicExercise>[]; has_more: boolean }>;
  resolve(name: string, exerciseId: string | undefined, equipment: string | undefined, locale: string, block?: string): Promise<ResolvedWorkout>;
};

/** Match the active Library cutover, keeping V1/legacy compatibility explicit. */
export function createWorkoutCatalogResolver(ctx: Pick<McpContext, "supabase">): WorkoutCatalogResolver {
  const mode = serverEnv.plaivraActivityCatalogMode;
  if (mode === "library_v2" || mode === "library_v2_with_legacy_fallback") {
    return createV2WorkoutCatalogResolver(ctx, mode);
  }
  return createLegacyWorkoutCatalogResolver(ctx);
}

function createLegacyWorkoutCatalogResolver(ctx: Pick<McpContext, "supabase">): WorkoutCatalogResolver {
  const provider: ActivityCatalogProvider = createActivityCatalogProvider(ctx.supabase);
  const search = async (query: string, locale: string, limit: number) => {
    if (!query.trim()) throw new WorkoutCatalogResolutionError("invalid_exercise_query", "Provide a non-empty exercise search query.");
    const result = checked(await provider.searchActivities({ query: query.trim(), locale, limit, offset: 0 }));
    return { exercises: result.data.activities.filter(x=>uuid.test(x.id)).slice(0, limit).map(x=>publicExercise(x,result.meta)), has_more: result.data.pagination.nextOffset != null };
  };
  const cache = new Map<string, Promise<Workout>>();
  const resolve = (name:string, exerciseId: string | undefined, equipment:string | undefined, locale:string):Promise<Workout> => {
    const key = JSON.stringify([clean(name),exerciseId ?? null,clean(equipment ?? ""),locale]);
    const prior=cache.get(key); if(prior) return prior;
    const pending = (async ()=>{
      if (exerciseId) {
        if (!uuid.test(exerciseId)) throw invalidName(name, []);
        const normalizedId=exerciseId.toLowerCase();
        const detail=checked(await provider.getActivity(normalizedId,{locale}));
        if (detail.data.id.toLowerCase() !== normalizedId || !exactName(detail.data,name)) throw invalidName(name,[detail.data],"exercise_identity_mismatch");
        return activityToWorkout(detail.data,detail.meta);
      }
      let offset=0;
      const candidates=new Map<string,TrainingActivity>();
      let lastMeta:CatalogResult<unknown>["meta"]|undefined;
      for(let page=0;page<MAX_PAGES;page++) {
        const response=checked(await provider.searchActivities({query:name.trim(),locale,limit:PAGE_SIZE,offset}));
        lastMeta=response.meta;
        for(const candidate of response.data.activities) if(uuid.test(candidate.id)) candidates.set(candidate.id,candidate);
        const next=response.data.pagination.nextOffset;
        if(next==null) {
          const exact=[...candidates.values()].filter(x=>exactName(x,name));
          const sameEquipment=equipment ? exact.filter(x=>x.equipment.some(e=>[e.name,e.slug].map(clean).includes(clean(equipment)))) : [];
          const matches=exact.length>1&&sameEquipment.length===1 ? sameEquipment : exact;
          if(matches.length!==1) throw invalidName(name, matches.length ? matches : [...candidates.values()],matches.length>1?"exercise_ambiguous":"exercise_not_found");
          return activityToWorkout(matches[0],lastMeta);
        }
        if(next<=offset) break;
        offset=next;
      }
      throw invalidName(name,[...candidates.values()],"exercise_ambiguous");
    })().catch(cause=>{if(cause instanceof WorkoutCatalogResolutionError)throw cause; const error=asCatalogError(cause); if(error.code==="catalog_not_found")throw invalidName(name,[]);throw new WorkoutCatalogResolutionError("exercise_catalog_unavailable","Exercise Library lookup failed. No workout plan was saved; retry later.");});
    cache.set(key,pending);return pending;
  };
  return {search,resolve};
}

const LIBRARY_DOMAINS = ["strength","mobility","cardio_conditioning","general_home","calisthenics","cycling","running","swimming","pilates","yoga"] as const;
function domainsForBlock(block?: string): readonly string[] {
  if (block === "warmup" || block === "cooldown") return ["mobility","strength","general_home"];
  if (block === "cardio") return ["cardio_conditioning","running","cycling","swimming"];
  return ["strength"];
}
function libraryNames(activity: LibraryActivity) {
  return [activity.name, activity.slug, ...activity.aliases.flatMap(alias =>
    [alias.aliasText, alias.alias_text, alias.text, alias.name].filter((value): value is string => typeof value === "string"))];
}
function libraryExact(activity: LibraryActivity, name: string) { return libraryNames(activity).map(clean).includes(clean(name)); }
function matchesSearchWords(activity: LibraryActivity, words: readonly string[]) {
  // Search suggestions only. This never changes the stricter plan identity check.
  return libraryNames(activity).some(name => {
    const tokens = new Set(clean(name).split(" "));
    return words.every(word => tokens.has(word));
  });
}
function checkedV2<T>(result: LibraryResult<T>): LibraryResult<T> {
  if (result.meta.fallbackReason === "catalog_rate_limited") throw new WorkoutCatalogResolutionError("exercise_catalog_rate_limited", "Exercise Library is busy. Wait before retrying; do not retry in parallel.");
  if (result.meta.degraded || result.meta.source !== "library_v2" || result.meta.apiVersion !== "v2")
    throw new WorkoutCatalogResolutionError("exercise_catalog_unavailable", "Authoritative Library V2 is unavailable. No workout plan was saved.");
  return result;
}
function verifiedV2Workout(detail: LibraryActivityDetail, meta: LibraryProviderMeta): ResolvedWorkout {
  if (!hasVerifiedLibraryAuthority(detail, meta)) throw new WorkoutCatalogResolutionError("exercise_catalog_unavailable", "Library exercise release or revision authority could not be verified. No workout plan was saved.");
  return {...libraryActivityToWorkout(detail, meta), planHeatmapMapped: Boolean(libraryPlanMapping(detail, meta))};
}
function createV2WorkoutCatalogResolver(ctx: Pick<McpContext, "supabase">, mode: "library_v2" | "library_v2_with_legacy_fallback"): WorkoutCatalogResolver {
  const provider: LibraryActivityProvider = createLibraryActivityProvider(ctx.supabase, mode);
  const cache = new Map<string, Promise<ResolvedWorkout>>();
  const search = async (query: string, locale: string, limit: number, domain = "strength") => {
    query = query.trim();
    if (!query || query.length > 100 || !LIBRARY_DOMAINS.some(value => value === domain)) throw new WorkoutCatalogResolutionError("invalid_exercise_query", "Provide a non-empty query of at most 100 characters and a supported Library domain.");
    try {
      const catalogLocale = toCatalogLocaleFromIntlLocale(locale);
      const result = await provider.searchActivities({domain, query, locale:catalogLocale, limit});
      checkedV2(result);
      let candidates = result.data.filter(x=>uuid.test(x.id));
      let hasMore = result.pagination.nextCursor !== null;
      const sameRelease = (other: LibraryProviderMeta) => other.libraryRelease?.id === result.meta.libraryRelease?.id && other.libraryRelease?.checksum === result.meta.libraryRelease?.checksum
        && other.catalogRelease?.id === result.meta.catalogRelease?.id && other.catalogRelease?.checksum === result.meta.catalogRelease?.checksum;
      // The published catalog matches literal substrings. Normalized word matching
      // is a bounded discovery fallback for punctuation and word-order differences.
      const words = [...new Set(clean(query).split(" ").filter(Boolean))];
      if (!candidates.length && !hasMore && words.length > 1) {
        const descriptive = words.filter(word=>!NON_DISTINCTIVE_EQUIPMENT_WORDS.has(word));
        const anchor = [...(descriptive.length ? descriptive : words)].sort((a,b)=>b.length-a.length)[0];
        let cursor: string | undefined;
        const matches = new Map<string,LibraryActivity>();
        for (let page=0;page<MAX_PAGES;page++) {
          const response = await provider.searchActivities({domain,query:anchor,locale:catalogLocale,limit:PAGE_SIZE,cursor});
          checkedV2(response);
          if (response.restarted || !sameRelease(response.meta)) throw new WorkoutCatalogResolutionError("exercise_catalog_unavailable","The Exercise Library release changed during lookup. Retry the search.");
          for (const candidate of response.data) if(uuid.test(candidate.id)&&matchesSearchWords(candidate,words)) matches.set(candidate.id,candidate);
          const next = response.pagination.nextCursor;
          hasMore = next !== null;
          if (!next || matches.size > limit) break;
          if (next === cursor) throw new WorkoutCatalogResolutionError("exercise_catalog_unavailable","Exercise Library search pagination did not advance. Retry later.");
          cursor = next;
        }
        candidates = [...matches.values()];
        hasMore ||= candidates.length > limit;
      }
      // Search summaries intentionally omit semantic authority and anatomy. Fetch
      // the published details for selected candidates only, with bounded parallelism.
      const selected = candidates.slice(0,limit);
      const exercises: ReturnType<typeof publicExercise>[] = [];
      for(let offset=0;offset<selected.length;offset+=SEARCH_DETAIL_CONCURRENCY) {
        const batch = await Promise.all(selected.slice(offset,offset+SEARCH_DETAIL_CONCURRENCY).map(async activity=>{
          const candidateDetail = activity as LibraryActivityDetail;
          const detail = hasVerifiedLibraryAuthority(candidateDetail,result.meta) ? {data:candidateDetail,meta:result.meta}
            : checkedV2(await provider.getActivity(domain,activity.id,{locale:catalogLocale}));
          if(!sameRelease(detail.meta)||detail.data.id!==activity.id||detail.data.revisionId!==activity.revisionId||detail.data.revisionNumber!==activity.revisionNumber||detail.data.name!==activity.name||detail.data.domain!==domain)
            throw new WorkoutCatalogResolutionError("exercise_catalog_unavailable","Exercise Library search result changed during lookup. Retry later.");
          const workout = verifiedV2Workout(detail.data,detail.meta);
          return {exercise_id:workout.id,exercise_name:workout.name.slice(0,200),equipment:searchEquipment(workout.equipment),
            target_muscle:searchMuscles(workout.target_muscle,detail.data.heatMap?.policy==="not_applicable"),heatmap_mapped:Boolean(workout.planHeatmapMapped)};
        }));
        exercises.push(...batch);
      }
      return {exercises,has_more:hasMore};
    } catch (cause) {
      if(cause instanceof WorkoutCatalogResolutionError)throw cause;
      if(asLibraryProviderError(cause).code==="catalog_rate_limited")
        throw new WorkoutCatalogResolutionError("exercise_catalog_rate_limited","Exercise Library is busy. Wait before retrying; do not retry in parallel.");
      throw new WorkoutCatalogResolutionError("exercise_catalog_unavailable","Exercise Library lookup failed. Retry later.");
    }
  };
  const resolve: WorkoutCatalogResolver["resolve"] = (name, exerciseId, equipment, locale, block) => {
    const key = JSON.stringify([clean(name),exerciseId??null,clean(equipment??""),locale,exerciseId?null:block??"strength"]);
    const prior=cache.get(key); if(prior) return prior;
    const pending = (async ()=>{
      const catalogLocale=toCatalogLocaleFromIntlLocale(locale);
      if(exerciseId) {
        if(!uuid.test(exerciseId)) throw invalidName(name,[]);
        const detail=checkedV2(await provider.getActivityByIdentifier(exerciseId.toLowerCase(),{locale:catalogLocale}));
        if(detail.data.id.toLowerCase()!==exerciseId.toLowerCase()||!libraryExact(detail.data,name)) throw invalidName(name,[detail.data],"exercise_identity_mismatch");
        return verifiedV2Workout(detail.data,detail.meta);
      }
      const candidates = new Map<string,LibraryActivity>();
      for(const domain of domainsForBlock(block)) {
        let cursor: string | undefined;
        for(let page=0;page<MAX_PAGES;page++) {
          const result=await provider.searchActivities({domain,query:name.trim(),locale:catalogLocale,limit:PAGE_SIZE,cursor});
          checkedV2(result);
          if(result.restarted) throw new WorkoutCatalogResolutionError("exercise_catalog_unavailable","The Library release changed during lookup. No workout plan was saved.");
          for(const activity of result.data) if(uuid.test(activity.id)) candidates.set(activity.id,activity);
          const next=result.pagination.nextCursor;
          if(next===null) break;
          if(next===cursor||page===MAX_PAGES-1) throw invalidName(name,[...candidates.values()],"exercise_ambiguous");
          cursor=next;
        }
      }
      const exact=[...candidates.values()].filter(x=>libraryExact(x,name));
      const sameEquipment=equipment?exact.filter(x=>x.equipment.some(e=>[e.name,e.slug].some(value=>value&&clean(value)===clean(equipment)))):[];
      const matches=exact.length>1&&sameEquipment.length===1?sameEquipment:exact;
      if(matches.length!==1) throw invalidName(name, matches.length?matches:[...candidates.values()],matches.length>1?"exercise_ambiguous":"exercise_not_found");
      const selected=matches[0];
      const detail=checkedV2(await provider.getActivityByIdentifier(selected.id,{locale:catalogLocale}));
      if(detail.data.id!==selected.id||detail.data.revisionId!==selected.revisionId||!libraryExact(detail.data,name)) throw invalidName(name,[detail.data],"exercise_identity_mismatch");
      return verifiedV2Workout(detail.data,detail.meta);
    })().catch(cause=>{
      if(cause instanceof WorkoutCatalogResolutionError) throw cause;
      if(asLibraryProviderError(cause).code==="catalog_not_found") throw invalidName(name,[]);
      throw new WorkoutCatalogResolutionError("exercise_catalog_unavailable","Exercise Library V2 lookup failed. No workout plan was saved; retry later.");
    });
    cache.set(key,pending);return pending;
  };
  return {search,resolve};
}
