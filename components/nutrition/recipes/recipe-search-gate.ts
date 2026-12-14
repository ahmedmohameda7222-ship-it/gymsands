// A transport can finish after abort; identity is authoritative for UI updates.
export function createRecipeSearchGate() {
  let active: AbortController | null = null;
  function cancel() {
    const previous = active;
    active = null;
    previous?.abort();
  }
  return {
    begin() {
      cancel();
      const controller = new AbortController();
      active = controller;
      return controller;
    },
    cancel,
    isCurrent(controller: AbortController) {
      return active === controller && !controller.signal.aborted;
    },
  };
}
