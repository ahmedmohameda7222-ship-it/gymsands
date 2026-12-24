import type { McpContext } from "@/lib/mcp/auth";
import type { ActivityCatalogProvider } from "@/services/activity-catalog/server/provider";
import { createActivityCatalogProvider } from "@/services/activity-catalog/server/selector";
import { activityToWorkout } from "@/lib/activity-catalog/adapter";
import type { CatalogResult, TrainingActivity } from "@/lib/activity-catalog/types";
import { asCatalogError } from "@/lib/activity-catalog/errors";
import { resolveReviewedAdvancedMappingIdentity } from "@/lib/train/muscle-intelligence/advanced-mapping-registry";
import type { Workout } from "@/types";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 50;
const MAX_PAGES = 4;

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
  return { exercise_id: workout.id, exercise_name: workout.name.slice(0, 200), equipment: workout.equipment.slice(0, 200), target_muscle: workout.target_muscle.slice(0, 200), heatmap_mapped: Boolean(resolveReviewedAdvancedMappingIdentity({ id: workout.id })) };
}
function checked<T>(result: CatalogResult<T>) {
  if (result.meta.degraded) throw new WorkoutCatalogResolutionError("exercise_catalog_unavailable", "Exercise Library is degraded. No workout plan was saved; retry when the authoritative catalog is available.");
  return result;
}
function choices(items: TrainingActivity[]) { return items.slice(0, 3).map(x => `${x.name.slice(0, 65)} (${x.id})`).join("; "); }
function invalidName(name:string, items:TrainingActivity[], code = "exercise_not_found") {
  return new WorkoutCatalogResolutionError(code, `No unique verified exercise for '${name.slice(0, 90)}'. ${items.length ? `Choose the exact variant: ${choices(items)}. ` : ""}Use search_exercises and retry with the catalog exercise_id. No plan was saved.`);
}

/** Uses the same catalog provider as the current manual Workout Plan exercise picker. */
export function createWorkoutCatalogResolver(ctx: McpContext) {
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
