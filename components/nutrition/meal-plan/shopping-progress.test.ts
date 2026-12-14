import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { shoppingNeedKey, summarizeShoppingProgress } from "./shopping-progress";

const chicken = { foodId: "chicken", unit: "g", qualifier: null };
const cooked = { ...chicken, qualifier: "cooked" };
const water = { foodId: "water", unit: "ml", qualifier: null };

describe("Shopping purchase progress", () => {
  it("keeps all three states and excludes unneeded rows from the purchase denominator", () => {
    assert.deepEqual(summarizeShoppingProgress([chicken], {}, [{ state: "Purchased" }, { state: "Don't need" }]), { needed: 1, purchased: 1, notNeeded: 1, required: 2, total: 3 });
  });
  it("ignores orphan state overrides for rows no longer in the list", () => {
    assert.deepEqual(summarizeShoppingProgress([chicken], { [shoppingNeedKey(water)]: "Purchased" }, []), { needed: 1, purchased: 0, notNeeded: 0, required: 1, total: 1 });
  });
  it("keeps differently qualified derived rows independent", () => {
    assert.deepEqual(summarizeShoppingProgress([chicken, cooked], { [shoppingNeedKey(chicken)]: "Purchased" }, []), { needed: 1, purchased: 1, notNeeded: 0, required: 2, total: 2 });
  });
  it("does not imply a purchase target for an empty list", () => {
    assert.deepEqual(summarizeShoppingProgress([], {}, []), { needed: 0, purchased: 0, notNeeded: 0, required: 0, total: 0 });
  });
  it("does not count items already at home as purchased", () => {
    assert.deepEqual(summarizeShoppingProgress([chicken], { [shoppingNeedKey(chicken)]: "Don't need" }, [{ state: "Don't need" }]), { needed: 0, purchased: 0, notNeeded: 2, required: 0, total: 2 });
  });
  it("counts each visible derived or manual row once even when the name matches", () => {
    assert.deepEqual(summarizeShoppingProgress([chicken], { [shoppingNeedKey(chicken)]: "Purchased" }, [{ state: "Purchased" }]), { needed: 0, purchased: 2, notNeeded: 0, required: 2, total: 2 });
  });
});
