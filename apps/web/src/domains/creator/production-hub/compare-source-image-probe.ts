/** 로드·오류·시간 초과·화면 이탈 중 가장 먼저 도착한 결과만 받는다. */
export function probeCompareSourceImage(url: string, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const probe = new Image();
    let settled = false;
    const finish = (loaded: boolean, cancelLoad = false) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      probe.onload = null;
      probe.onerror = null;
      if (cancelLoad) probe.removeAttribute("src");
      resolve(loaded);
    };
    const abort = () => finish(false, true);
    const timer = window.setTimeout(abort, 10_000);
    signal.addEventListener("abort", abort, { once: true });
    probe.onload = () => finish(true);
    probe.onerror = () => finish(false);
    probe.src = url;
  });
}
