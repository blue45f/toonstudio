import { setTimeout as sleep } from "node:timers/promises";

const TRANSIENT_GET_STATUSES = new Set([408, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);
const MAX_ATTEMPTS = 3;

export function isTransientWorkerStateStatus(status) {
  return TRANSIENT_GET_STATUSES.has(status);
}

function transportFailure(error) {
  return error instanceof TypeError || error?.name === "AbortError" || error?.name === "TimeoutError";
}

/** Only the management state GETs are retryable. Never retry publication or relax transition checks. */
export function createWorkerStateReader(fetchImpl, headers, {
  attemptTimeoutMs = 10_000,
  deadlineMs = 30_000,
  retryDelayMs = 250,
} = {}) {
  if (!Number.isSafeInteger(attemptTimeoutMs) || attemptTimeoutMs < 1 || attemptTimeoutMs > 30_000
    || !Number.isSafeInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > 60_000
    || !Number.isSafeInteger(retryDelayMs) || retryDelayMs < 0 || retryDelayMs > 1_000) {
    throw new RangeError("[cloud-deploy:cloudflare] Worker 상태 조회 제한 시간이 올바르지 않습니다.");
  }
  const deadline = performance.now() + deadlineMs;
  const timeoutError = () => new Error("[cloud-deploy:cloudflare] Cloudflare Worker 상태 조회 제한 시간을 초과했습니다.");
  return async function read(url) {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw timeoutError();
      const controller = new AbortController();
      let timer;
      try {
        const result = await Promise.race([
          (async () => {
            const response = await fetchImpl(url, { method: "GET", headers, signal: controller.signal });
            if (response.ok) {
              return { ok: true, status: response.status, body: await response.json() };
            }
            // Do not keep an unused response body alive across retries.
            void response.body?.cancel?.().catch(() => {});
            return { ok: false, status: response.status };
          })(),
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              controller.abort();
              reject(new DOMException("Worker state GET timed out", "TimeoutError"));
            }, Math.max(1, Math.min(attemptTimeoutMs, remaining)));
          }),
        ]);
        if (result.ok || !isTransientWorkerStateStatus(result.status) || attempt === MAX_ATTEMPTS - 1) return result;
      } catch (error) {
        if (!transportFailure(error)) throw error;
        if (attempt === MAX_ATTEMPTS - 1) {
          throw new Error("[cloud-deploy:cloudflare] Cloudflare Worker 상태 조회 중 연결 오류가 반복되었습니다.", { cause: error });
        }
      } finally {
        clearTimeout(timer);
      }
      const delay = retryDelayMs * (attempt + 1);
      if (performance.now() + delay >= deadline) throw timeoutError();
      if (delay > 0) await sleep(delay);
    }
    throw timeoutError();
  };
}
