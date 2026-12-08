/** Bounded deadline race and immediate-or-idle scheduler for Studio autosave discovery. */
export function settleStudioPromiseWithDeadline<T>(
  promise: Promise<T>,
  fallback: T,
  timeoutMs = 1200,
): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = window.setTimeout(() => resolve(fallback), timeoutMs);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      () => {
        window.clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

export function scheduleAutosaveDiscovery(
  immediate: boolean,
  runDiscovery: () => void,
  scheduleIdleFn: (cb: () => void) => () => void,
): () => void {
  if (!immediate) return scheduleIdleFn(runDiscovery);
  const timer = window.setTimeout(runDiscovery, 0);
  return () => window.clearTimeout(timer);
}
