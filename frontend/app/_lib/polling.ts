/** Schedule from completion. Hidden tabs resume with one fresh status check. */
export function startPolling(
  task: (signal: AbortSignal) => Promise<void>,
  intervalMs: number,
  immediate = false,
) {
  const controller = new AbortController();
  const page = typeof document === "undefined" ? undefined : document;
  const active = () => !controller.signal.aborted && page?.visibilityState !== "hidden";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  const run = async () => {
    if (running || !active()) return;
    running = true;
    try {
      await task(controller.signal);
    } finally {
      running = false;
      if (active()) timer = setTimeout(run, intervalMs);
    }
  };
  const visibilityChanged = () => {
    clearTimeout(timer);
    if (active()) void run();
  };
  page?.addEventListener("visibilitychange", visibilityChanged);
  if (immediate) void run();
  else if (active()) timer = setTimeout(run, intervalMs);
  return () => {
    controller.abort();
    page?.removeEventListener("visibilitychange", visibilityChanged);
    clearTimeout(timer);
  };
}
