import { describe, expect, it, vi } from "vitest";
const owner = "11111111-1111-4111-8111-111111111111";
const { batch, single } = vi.hoisted(() => ({ batch: vi.fn(), single: vi.fn() }));
vi.mock("@/lib/supabase/client", () => {
  const rows = [
    { id: "1", user_id: "owner", storage_path: "owner/a.jpg" },
    { id: "2", user_id: "owner", storage_path: "owner/b.jpg" }
  ];
  const builder = {
    select: () => builder, eq: () => builder, order: () => builder,
    then: (resolve: (v: unknown) => void) => resolve({ data: rows, error: null })
  };
  return { supabase: { from: () => builder, storage: { from: () => ({createSignedUrls: batch, createSignedUrl: single}) } } };
});
import { getProgressPhotos } from "./progress-photos";
describe("Progress photo list", () => {
  it("signs all paths in one call and correctly preserves failed items", async () => {
    batch.mockResolvedValue({data: [{path:"owner/a.jpg",signedUrl:"signed-a",error:null},{path:"owner/b.jpg",signedUrl:null,error:"missing"}], error:null});
    single.mockResolvedValue({ data: { signedUrl: "old" }});
    const result = await getProgressPhotos(owner);
    expect(batch).toHaveBeenCalledWith(["owner/a.jpg","owner/b.jpg"],3600);
    expect(single).not.toHaveBeenCalled();
    expect(result.map(photo => photo.signed_url)).toEqual(["signed-a",null]);
  });
});
