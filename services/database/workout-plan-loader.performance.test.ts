import { describe, expect, it, vi } from "vitest";
const owner = "11111111-1111-4111-8111-111111111111";
const plan = "22222222-2222-4222-8222-222222222222";
const calls = vi.hoisted(() => ({ eq: vi.fn(), order: vi.fn() }));
vi.mock("@/lib/supabase/client", () => {
  const builder = {
    select: () => builder,
    eq: (field: string, value: string) => { calls.eq(field, value); return builder; },
    order: async () => { calls.order(); return { data: [], error: null }; }
  };
  return { supabase: { from: () => builder } };
});
import { getActiveWorkoutPlan, getWorkoutPlanById } from "./workout-plan-loader";
describe("Workout plan detail query", () => {
  it("queries active plan before fetching fallback plans", async () => {
    calls.eq.mockClear();
    await getActiveWorkoutPlan(owner);
    expect(calls.eq).toHaveBeenCalledWith("is_active", true);
  });
  it("requests only the selected owned plan rather than every plan", async () => {
    calls.eq.mockClear(); calls.order.mockClear();
    await expect(getWorkoutPlanById(owner, plan)).resolves.toBeNull();
    expect(calls.eq).toHaveBeenCalledWith("user_id", owner);
    expect(calls.eq).toHaveBeenCalledWith("id", plan);
    expect(calls.order).toHaveBeenCalledTimes(1);
  });
});
