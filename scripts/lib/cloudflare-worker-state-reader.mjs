import { setTimeout as sleep } from "node:timers/promises";

const TRANSIENT_GET_STATUSES = new Set([408, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);
const MAX_ATTEMPTS = 3;

// 예외 메시지와 URL에는 계정 정보가 포함될 수 있어 알려진 연결 오류 코드만 기록한다.
const NETWORK_CODES = new Set([
  "ECONNRESET", "ECONNREFUSED", "EAI_AGAIN", "ENOTFOUND", "ETIMEDOUT", "ENETUNREACH",
  "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT",
]);

function transportFailure(error) {
  return error instanceof TypeError || error?.name === "AbortError" || error?.name === "TimeoutError";
}

/** 관리 API의 상태 조회만 재시도한다. 발행과 전환 검증은 호출자가 한 번씩 수행한다. */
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
  return async function read(url, operation) {
    const context = `[cloud-deploy:cloudflare] Worker 상태 조회(${operation})`;
    const timeoutError = () => new Error(`${context} 제한 시간을 초과했습니다.`);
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
            // 응답 폐기 실패가 원래 HTTP 상태를 덮어쓰지 않게 한다.
            void response.body?.cancel?.().catch(() => undefined);
            return { ok: false, status: response.status };
          })(),
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              controller.abort();
              reject(new DOMException("Worker state GET timed out", "TimeoutError"));
            }, Math.max(1, Math.min(attemptTimeoutMs, remaining)));
          }),
        ]);
        if (result.ok || !TRANSIENT_GET_STATUSES.has(result.status) || attempt === MAX_ATTEMPTS - 1) return result;
      } catch (error) {
        if (error instanceof SyntaxError) throw new SyntaxError(`${context} 응답이 올바른 JSON이 아닙니다.`, { cause: error });
        if (!transportFailure(error)) throw error;
        if (attempt === MAX_ATTEMPTS - 1) {
          const code = error.cause?.code ?? error.code;
          const reason = NETWORK_CODES.has(code) ? code : controller.signal.aborted ? "timeout" : "transport";
          throw new Error(`${context} GET ${MAX_ATTEMPTS}회 실패 (${reason}).`, { cause: error });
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
