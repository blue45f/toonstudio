import { STUDIO_READER_CAPABILITY_HEADERS } from "./studio-reader-capabilities";
import type { ApiOptions } from "./api";

const MANUSCRIPT_READ_DEADLINE_MS = 45_000;

function manuscriptReadSignal(caller?: AbortSignal): AbortSignal {
  if (caller?.aborted) return caller;
  if (typeof AbortSignal.timeout === "function" && (!caller || typeof AbortSignal.any === "function")) {
    const deadline = AbortSignal.timeout(MANUSCRIPT_READ_DEADLINE_MS);
    return caller ? AbortSignal.any([caller, deadline]) : deadline;
  }

  // Safari/WebKit 환경에서도 본문 읽기까지의 총 시간 제한과 호출자 취소를 함께 유지한다.
  const combined = new AbortController();
  const abortFromCaller = () => combined.abort(caller?.reason);
  const deadlineTimer = setTimeout(() => combined.abort(
    new DOMException("Manuscript read deadline exceeded", "TimeoutError"),
  ), MANUSCRIPT_READ_DEADLINE_MS);
  combined.signal.addEventListener("abort", () => {
    clearTimeout(deadlineTimer);
    caller?.removeEventListener("abort", abortFromCaller);
  }, { once: true });
  caller?.addEventListener("abort", abortFromCaller, { once: true });
  return combined.signal;
}

/** Only idempotent manuscript GETs opt in; publishing and save mutations never retry. */
export function creatorWorkReadOptions(
  signal?: AbortSignal,
  params?: ApiOptions["params"],
): ApiOptions {
  // This signal also bounds response.text(), which runs after the shared client's header timeout.
  return {
    params, headers: STUDIO_READER_CAPABILITY_HEADERS,
    signal: manuscriptReadSignal(signal),
    timeout: 15_000,
    retry: {
      limit: 2,
      methods: ["get"],
      statusCodes: [408, 429, 500, 502, 503, 504],
      retryOnTimeout: true,
      maxRetryAfter: 3_000,
      backoffLimit: 1_500,
      jitter: true,
    },
  };
}
