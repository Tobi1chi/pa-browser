export type BrowserAction = "pause" | "resume" | "takeOver" | "handBack";

export function browserControl() {
  let mode: "running" | "paused" | "takenOver" = "running";
  let open = true;
  let working = 0;
  let takeover = 0;
  let resume = Promise.withResolvers<void>();
  let idle = Promise.withResolvers<void>();
  const state = () => ({ paused: mode !== "running", takenOver: mode === "takenOver" });

  const wait = async (signal?: AbortSignal) => {
    while (open && mode !== "running") {
      signal?.throwIfAborted();
      if (!signal) await resume.promise;
      else {
        const abort = Promise.withResolvers<void>();
        const stop = () => abort.reject(signal.reason);
        signal.addEventListener("abort", stop, { once: true });
        try { await Promise.race([resume.promise, abort.promise]); }
        finally { signal.removeEventListener("abort", stop); }
      }
    }
    signal?.throwIfAborted();
    if (!open) throw new Error("浏览器服务已停止。");
  };
  async function enter(signal?: AbortSignal) {
    let held = false;
    const acquire = async () => {
      // Recheck after awaiting. A control action may have arrived in that microtask.
      do { await wait(signal); } while (state().paused);
      if (!open) throw new Error("浏览器服务已停止。");
      if (working++ === 0) idle = Promise.withResolvers<void>();
      held = true;
    };
    const leave = () => {
      if (held && --working === 0) idle.resolve();
      held = false;
    };
    await acquire();
    return {
      leave,
      async checkpoint() {
        if (!state().paused) { signal?.throwIfAborted(); return; }
        leave();
        await acquire();
      },
      async during<T>(operation: () => Promise<T>) {
        const before = takeover;
        leave();
        const value = await operation();
        await acquire();
        return { value, changed: takeover !== before };
      },
    };
  }
  return {
    state,
    enter,
    async act(action: BrowserAction) {
      if (action === "resume" || action === "handBack") {
        if (action === "resume" && mode === "takenOver") return state();
        mode = "running";
        resume.resolve();
        resume = Promise.withResolvers<void>();
      } else if (mode !== "takenOver") {
        mode = action === "pause" ? "paused" : "takenOver";
        if (mode === "takenOver") takeover++;
      }
      if (working && mode !== "running") await idle.promise;
      return state();
    },
    close() { open = false; resume.resolve(); },
  };
}
