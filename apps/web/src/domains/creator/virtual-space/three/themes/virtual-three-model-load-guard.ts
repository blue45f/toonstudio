export function assertActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("3D 모델 준비가 취소됐어요.", "AbortError");
}

/** 공유 fetch/Worker를 중단하지 않고 취소한 구독자의 대기만 끝낸다. */
export function awaitForCaller<T>(task: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return task;
  return new Promise<T>((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(new DOMException("3D 모델 준비가 취소됐어요.", "AbortError"));
    };
    // 취소 이후 공유 작업이 실패해도 미처리 rejection으로 남기지 않는다.
    task.then((value) => {
      signal.removeEventListener("abort", abort);
      resolve(value);
    }, (error: unknown) => {
      signal.removeEventListener("abort", abort);
      reject(error);
    });
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
  });
}
