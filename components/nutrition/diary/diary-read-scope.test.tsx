// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { DiaryPage } from "./diary-page";
const mock = vi.hoisted(() => ({ date: "2026-12-24", router: { replace: vi.fn(), push: vi.fn() }, auth: {session:{ access_token:"token",user:{id:"owner"}}} }));
vi.mock("next/navigation",()=>({useRouter:()=>mock.router,useSearchParams:()=>new URLSearchParams({date:mock.date})}));
vi.mock("@/components/auth/auth-provider",()=>({useAuth:()=>mock.auth}));
vi.mock("@/lib/hooks/use-today-date",()=>({useTodayDate:()=>"2026-12-24"}));
vi.mock("@/lib/i18n/eat",()=>({useEatTranslation:()=>({et:(key:string)=>key,mealLabel:(key:string)=>key})}));
vi.mock("@/lib/i18n/nutrition-v1",()=>({useNutritionV1Translation:()=>({nt:(key:string)=>key,language:"en",dir:"ltr"})}));
vi.mock("@/components/nutrition/diary/logging-session",()=>({LoggingSession:()=>null}));
(globalThis as typeof globalThis & {IS_REACT_ACT_ENVIRONMENT: boolean}).IS_REACT_ACT_ENVIRONMENT=true;
function payload(caloriesKcal:number) {
  const values={caloriesKcal,proteinG:1,carbsG:1,fatG:1};
  return new Response(JSON.stringify({position:{actual:values,remaining:values,target:values},domains:{actual:{status:"ready",data:{logs:[]}},planned:{status:"ready",data:[]},hydration:{status:"ready",data:{totalMl:0}},savedMeals:{status:"ready",data:[]},target:{status:"ready",data:{available:false}}}}));
}
it("aborts earlier date fetch and ignores a late obsolete response", async()=>{
  let settleOld!: (value:Response)=>void;
  const read=vi.fn().mockImplementationOnce(()=>new Promise<Response>(resolve=>{settleOld=resolve;})).mockResolvedValueOnce(payload(222));
  vi.stubGlobal("fetch",read);
  const host=document.createElement("div");document.body.appendChild(host); const root=createRoot(host);
  try{
    await act(async()=>root.render(<DiaryPage/>));
    mock.date="2026-12-23";
    await act(async()=>root.render(<DiaryPage/>));
    expect(host.querySelector("#actual-heading")?.textContent).toContain("222");
    await act(async()=>settleOld(payload(111)));
    expect(host.querySelector("#actual-heading")?.textContent).toContain("222");
    expect(read.mock.calls[0][1].signal.aborted).toBe(true);
  } finally {await act(async()=>root.unmount());host.remove();vi.unstubAllGlobals();}
});
