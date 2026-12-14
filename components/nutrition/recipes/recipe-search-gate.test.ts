import assert from "node:assert/strict";
import { describe, it } from "vitest";
import { createRecipeSearchGate } from "./recipe-search-gate";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe("latest recipe search wins", () => {
  it("invalidates an old request immediately when input changes", () => {
    const gate = createRecipeSearchGate();
    const old = gate.begin();
    gate.cancel();
    assert.equal(old.signal.aborted, true);
    assert.equal(gate.isCurrent(old), false);
  });
  it("rejects an old success even when the transport ignores cancellation", async () => {
    const gate = createRecipeSearchGate();
    const first = deferred<string>();
    const second = deferred<string>();
    const accepted: string[] = [];
    async function run(promise: Promise<string>) {
      const request = gate.begin();
      const value = await promise;
      if (gate.isCurrent(request)) accepted.push(value);
    }
    const a = run(first.promise);
    const b = run(second.promise);
    second.resolve("new"); await b;
    first.resolve("old"); await a;
    assert.deepEqual(accepted, ["new"]);
  });
  it("rejects an obsolete failure without ending the active request", async () => {
    const gate = createRecipeSearchGate();
    const old = gate.begin();
    const next = gate.begin();
    const failure = deferred<never>();
    const result = failure.promise.catch(() => gate.isCurrent(old));
    failure.reject(new Error("old error"));
    assert.equal(await result, false);
    assert.equal(gate.isCurrent(next), true);
  });
  it("supports repeated retry and cancellation without reviving a prior request", () => {
    const gate = createRecipeSearchGate();
    const first = gate.begin();
    const retry = gate.begin();
    assert.equal(first.signal.aborted, true);
    assert.equal(gate.isCurrent(retry), true);
    gate.cancel(); gate.cancel();
    assert.equal(gate.isCurrent(retry), false);
    assert.equal(gate.isCurrent(gate.begin()), true);
  });
});
