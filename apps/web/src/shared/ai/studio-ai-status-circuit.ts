import { api, httpStatus, isAppApiError } from "@/platform/api";
import { SERVICE_CAPABILITY_RECOVERY_EVENT, isAbortError } from "@/platform/api-error";

export const STUDIO_AI_STATUS_CIRCUIT_COOLDOWN_MS = 60_000;

interface CircuitSnapshot {
  readonly openUntil: number;
  readonly error: unknown;
  readonly fetchRef: typeof globalThis.fetch | undefined;
}

let inFlightProbe: Promise<unknown> | null = null;
let circuitSnapshot: CircuitSnapshot | null = null;
let listenersInstalled = false;

export function resetStudioAiStatusCircuit(): void {
  inFlightProbe = null;
  circuitSnapshot = null;
}

function ensureRecoveryListeners(): void {
  if (listenersInstalled || typeof globalThis.addEventListener !== "function") return;
  listenersInstalled = true;
  globalThis.addEventListener("online", resetStudioAiStatusCircuit);
  globalThis.addEventListener(SERVICE_CAPABILITY_RECOVERY_EVENT, resetStudioAiStatusCircuit);
}

export function isStudioAiStatusTransientUnavailableError(error: unknown): boolean {
  if (isAbortError(error)) return false;
  const status = httpStatus(error);
  if (status !== null && status >= 500) return true;
  if (isAppApiError(error)) {
    return (
      error.kind === "capability_unavailable"
      || error.kind === "offline"
      || error.kind === "unreachable"
      || error.kind === "timeout"
      || error.kind === "server"
      || (error.status !== null && error.status >= 500)
    );
  }
  if (error instanceof TypeError) return true;
  if (error instanceof Error) {
    return /502|503|504|offline|network|failed to fetch|timeout/iu.test(error.message);
  }
  return false;
}

function readOpenCircuitError(now = Date.now()): unknown | null {
  if (!circuitSnapshot) return null;
  if (circuitSnapshot.fetchRef !== globalThis.fetch || now >= circuitSnapshot.openUntil) {
    circuitSnapshot = null;
    return null;
  }
  return circuitSnapshot.error;
}

function tripCircuit(error: unknown, cooldownMs = STUDIO_AI_STATUS_CIRCUIT_COOLDOWN_MS): void {
  circuitSnapshot = {
    openUntil: Date.now() + cooldownMs,
    error,
    fetchRef: globalThis.fetch,
  };
}

function raceWithCallerSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

/**
 * `/api/studio-ai/status` 공용 조회기.
 * - `retry: 0`으로 503 자동 3연속 증폭을 차단한다.
 * - 동시 마운트된 스튜디오 패널들의 상태 조회를 단일 요청으로 합친다.
 * - 로컬 API/DB 미기동(502/503/504·네트워크 단절) 시 60초 서킷 브레이커를 열어
 *   콘솔 503 반복 출력을 막고, 온라인 복구 신호 수신 시 즉시 닫는다.
 */
export async function fetchStudioAiStatusRaw(signal?: AbortSignal): Promise<unknown> {
  ensureRecoveryListeners();
  if (signal?.aborted) {
    throw signal.reason ?? new DOMException("Aborted", "AbortError");
  }

  const cachedError = readOpenCircuitError();
  if (cachedError !== null) {
    throw cachedError;
  }

  if (!inFlightProbe) {
    const activeFetchRef = globalThis.fetch;
    const probe = api.get<unknown>("/studio-ai/status", { retry: 0 })
      .then((payload) => {
        if (circuitSnapshot?.fetchRef === activeFetchRef) {
          circuitSnapshot = null;
        }
        return payload;
      })
      .catch((error: unknown) => {
        if (isStudioAiStatusTransientUnavailableError(error) && globalThis.fetch === activeFetchRef) {
          tripCircuit(error);
        }
        throw error;
      })
      .finally(() => {
        if (inFlightProbe === probe) {
          inFlightProbe = null;
        }
      });
    inFlightProbe = probe;
  }

  return raceWithCallerSignal(inFlightProbe, signal);
}
