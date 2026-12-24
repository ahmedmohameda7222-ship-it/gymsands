// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import Wellness from "@/app/(private)/wellness/page";
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mocks = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/components/auth/auth-provider",()=>({useAuth:()=>({user:{id:"owner"}})}));
vi.mock("@/components/ui/toaster",()=>({useToast:()=>({toast:mocks.toast})}));
vi.mock("@/lib/hooks/use-today-date",()=>({useTodayDate:()=>"2026-12-24"}));
vi.mock("@/services/database/nutrition",()=>({getWaterLogs:()=>Promise.resolve([{amount_ml:500}]),getCalorieTargets:()=>Promise.resolve({water_ml:2000})}));
vi.mock("@/services/database/wellness",()=>({getDailyFitTasks:()=>Promise.resolve([]),getSupplementLogs:()=>Promise.resolve([]),getFitnessHabits:()=>new Promise(()=>{})}));
vi.mock("@/services/wellness/wellness-data",()=>({getSleepRecoveryHistory:()=>Promise.resolve([])}));
vi.mock("next/link",()=>({default:({children,href}: {children:React.ReactNode,href:string})=><a href={href}>{children}</a>}));
it("shows usable hydration and tracker links while unrelated habits remain pending", async () => {
  const host=document.createElement("div"); document.body.appendChild(host); const root=createRoot(host);
  try {
    await act(async()=>root.render(<Wellness/>));
    expect(host.querySelector('a[href="/hydration"]')?.textContent).toContain("25%");
    expect(host.querySelector('a[href="/habits"]')?.textContent).toContain("Loading");
    expect(host.textContent).not.toContain("Routine clear");
  } finally { await act(async()=>root.unmount()); host.remove(); }
});
