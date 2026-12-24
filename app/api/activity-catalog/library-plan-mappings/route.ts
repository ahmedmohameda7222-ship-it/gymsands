import {loadOwnedCustomMapping} from "@/lib/mcp/custom-exercise";
import { libraryJson, rejectUnknown, withLibraryRoute } from "../_library-shared";
import { asLibraryProviderError } from "@/services/activity-catalog/server/library-errors";
import { hasVerifiedLibraryAuthority, libraryPlanMapping } from "@/lib/train/muscle-intelligence/library-plan-mapping";
import type { AdvancedMuscleMappingReference } from "@/lib/train/muscle-intelligence/advanced-exposure";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Read-only, authenticated, bounded lookup of public anatomy by exact plan identities.
 *  Existing legacy rows keep their reviewed mapping when V2 has no matching identity.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const ids = [...new Set((url.searchParams.get("ids") ?? "").split(",").map(id=>id.trim().toLowerCase()))];
  const anatomy=url.searchParams.get("anatomy")==="1";
  if ((url.searchParams.has("anatomy")&&(!anatomy||ids.length!==1))||rejectUnknown(url,["ids","anatomy"]) || ids.length>50 || ids.some(id=>!UUID.test(id))) {
    return libraryJson({error:"The catalog request is invalid.",code:"catalog_bad_request"},400);
  }
  return withLibraryRoute(request,"library_plan_mappings",async (provider,context)=>{
    const mappings: Record<string,AdvancedMuscleMappingReference|null> = {};
    for(let offset=0;offset<ids.length;offset+=4) {
      await Promise.all(ids.slice(offset,offset+4).map(async id=>{
        try {
          const custom=await loadOwnedCustomMapping({supabase:context.supabase,userId:context.user.id},id);
          if(custom){const {workloadModel,...reference}=custom;mappings[id]=anatomy||workloadModel==="resistance_sets"?reference:null;return;}
          const result=await provider.getActivityByIdentifier(id,{locale:"en"});
          if(result.meta.source==="legacy"&&!result.meta.degraded) return;
          mappings[id] = result.data.id===id&&hasVerifiedLibraryAuthority(result.data,result.meta)
            ? libraryPlanMapping(result.data,result.meta) : null;
        } catch(error) {
          if(asLibraryProviderError(error).code!=="catalog_not_found") mappings[id]=null;
        }
      }));
    }
    return {body:{mappings},count:Object.keys(mappings).length};
  });
}
