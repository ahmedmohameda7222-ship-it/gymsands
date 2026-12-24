import type { LibraryActivityDetail, LibraryProviderMeta } from "@/lib/activity-catalog/library-types";
import { isCompatibleExerciseHeatMap } from "@/lib/exercise-detail/anatomy-contract";
import { validateAdvancedMuscleMappingEntries, type AdvancedMuscleMappingReference } from "./advanced-exposure";
import { ADVANCED_MUSCLE_MAPPING_SCHEMA_VERSION } from "./versions";

/** A prospective plan uses the exact published V2 authority, never an exercise-name guess. */
export function hasVerifiedLibraryAuthority(detail: LibraryActivityDetail, meta: LibraryProviderMeta): boolean {
  // The released envelope is authoritative; the frozen source snapshot can retain an in_review lifecycle.
  const authority = detail.authority;
  return meta.source === "library_v2" && meta.apiVersion === "v2" && !meta.degraded
    && !!authority
    && authority.activityId === detail.id && authority.revisionId === detail.revisionId
    && authority.revisionNumber === detail.revisionNumber
    && /^[0-9a-f]{64}$/.test(authority.libraryRelease.checksum)
    && /^[0-9a-f]{64}$/.test(authority.catalogRelease.checksum)
    && authority.libraryRelease.id === meta.libraryRelease?.id
    && authority.libraryRelease.checksum === meta.libraryRelease?.checksum
    && authority.catalogRelease.id === meta.catalogRelease?.id
    && authority.catalogRelease.checksum === meta.catalogRelease?.checksum;
}

/** Duration/skill activities retain their own anatomy; they are not resistance sets. */
export function libraryPlanMapping(detail: LibraryActivityDetail, meta: LibraryProviderMeta): AdvancedMuscleMappingReference | null {
  const heat = detail.heatMap;
  if (!hasVerifiedLibraryAuthority(detail, meta) || !isCompatibleExerciseHeatMap(heat)
      || heat.workloadModel.key !== "resistance_sets" || heat.workloadModel.version !== "v1"
      || !/^[0-9a-f]{64}$/.test(heat.mappingChecksum) || !heat.mappingProfileId
      || !Number.isSafeInteger(heat.mappingProfileVersion) || heat.mappingProfileVersion <= 0) return null;
  try {
    return { mappingSetId: heat.mappingProfileId, targetId: detail.id, targetType: "global_exercise",
      mappingVersion: heat.mappingProfileVersion, schemaVersion: ADVANCED_MUSCLE_MAPPING_SCHEMA_VERSION,
      checksum: heat.mappingChecksum, entries: validateAdvancedMuscleMappingEntries(heat.mapping.map((entry,index)=>({...entry,sortOrder:entry.sortOrder??index+1})), {requirePrimary:true}) };
  } catch { return null; }
}
