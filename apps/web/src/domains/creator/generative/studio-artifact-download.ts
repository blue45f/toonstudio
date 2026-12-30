/** 헤더를 받은 뒤에도 원본 다운로드와 이미 시작된 본문 읽기에 같은 시간·취소 경계를 적용한다. */
export async function withStudioArtifactDeadline<T>(
  caller: AbortSignal,
  milliseconds: number,
  operation: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  caller.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort(caller.reason);
  caller.addEventListener("abort", abort, { once: true });
  const timer = globalThis.setTimeout(() => {
    controller.abort(new DOMException("결과 파일을 받는 시간이 초과됐어요.", "TimeoutError"));
  }, milliseconds);
  try {
    const result = await operation(controller.signal);
    controller.signal.throwIfAborted();
    return result;
  } finally {
    globalThis.clearTimeout(timer);
    caller.removeEventListener("abort", abort);
  }
}

/** 원점이 본문을 멈춰도 호출자 취소가 reader.read()를 깨우도록 하고 실제 바이트 한도를 적용한다. */
export async function readStudioArtifactBytes(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  maxBytes: number,
  tooLargeMessage: string,
): Promise<{ chunks: Uint8Array<ArrayBuffer>[]; size: number }> {
  if (signal.aborted) {
    void body.cancel(signal.reason).catch(() => {});
    signal.throwIfAborted();
  }
  const reader = body.getReader();
  const abort = () => { void reader.cancel(signal.reason).catch(() => {}); };
  signal.addEventListener("abort", abort, { once: true });
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const next = await reader.read();
      signal.throwIfAborted();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > maxBytes) throw new Error(tooLargeMessage);
      chunks.push(Uint8Array.from(next.value));
    }
    return { chunks, size };
  } catch (error) {
    void reader.cancel(error).catch(() => {});
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
    reader.releaseLock();
  }
}
