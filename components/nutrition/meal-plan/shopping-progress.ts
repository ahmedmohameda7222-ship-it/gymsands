export type ShoppingState = "Needed" | "Purchased" | "Don't need";
type NeedKey = { foodId: string; unit: string; qualifier: string | null };

export function shoppingNeedKey(need: NeedKey) {
  return `${need.foodId}|${need.unit}|${need.qualifier ?? ""}`;
}

export function summarizeShoppingProgress(needs: readonly NeedKey[], states: Readonly<Record<string, ShoppingState>>, manualItems: readonly { state: ShoppingState }[]) {
  let needed = 0;
  let purchased = 0;
  let notNeeded = 0;
  const visibleStates = [...needs.map(need => states[shoppingNeedKey(need)] ?? "Needed"), ...manualItems.map(item => item.state)];
  for (const state of visibleStates) {
    if (state === "Purchased") purchased += 1;
    else if (state === "Don't need") notNeeded += 1;
    else needed += 1;
  }
  return { needed, purchased, notNeeded, required: needed + purchased, total: visibleStates.length };
}
