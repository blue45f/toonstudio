/**
 * 다중 공개 읽기 원점(PUBLIC_READ_API_ORIGINS 최대 8개 + CORE_API_ORIGIN)의
 * Isolate 단위 헬스 추적 및 서킷 브레이커.
 *
 * 절전 또는 장애 중인 원점의 연속 실패(429/502/503/504 또는 네트워크 예외)를 감지해
 * 정상 복제본을 우선 배치하고, 모든 원점 서킷이 열렸을 때는 검증된 정적 스냅샷이 있는
 * 익명 공개 읽기 요청에 한해 0ms 즉시 폴백을 허용해 onpod 깨우기 지연을 막는다.
 */

export const DEFAULT_CIRCUIT_BREAKER_THRESHOLD = 3;
export const DEFAULT_CIRCUIT_BREAKER_COOLDOWN_MS = 30_000;
export const DEFAULT_PUBLIC_READ_TIMEOUT_MS = 7_000;

export function resolvePublicReadTimeoutMs(raw?: string): number {
  return clampInt(raw, DEFAULT_PUBLIC_READ_TIMEOUT_MS, 1_000, 15_000);
}

export class UpstreamExhaustedError extends Error {
  readonly attempted: number;

  constructor(attempted: number) {
    super("UPSTREAM_EXHAUSTED");
    this.attempted = attempted;
  }
}

function cyrb53(value: string): number {
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    high = Math.imul(high ^ code, 2_654_435_761);
    low = Math.imul(low ^ code, 1_597_334_677);
  }
  high = Math.imul(high ^ (high >>> 16), 2_246_822_507)
    ^ Math.imul(low ^ (low >>> 13), 3_266_489_909);
  low = Math.imul(low ^ (low >>> 16), 2_246_822_507)
    ^ Math.imul(high ^ (high >>> 13), 3_266_489_909);
  return 4_294_967_296 * (2_097_151 & low) + (high >>> 0);
}

export function orderedReadOrigins(
  request: Request,
  origins: readonly URL[],
  parsedUrl?: URL,
): readonly URL[] {
  if (origins.length <= 1) return origins;
  const url = parsedUrl ?? new URL(request.url);
  const edgeRequestId = request.headers.get("cf-ray")?.trim();
  const routingKey = edgeRequestId
    ? `${edgeRequestId}:${url.pathname}:${url.search}`
    : `${request.method}:${url.pathname}:${url.search}`;
  return [...origins].sort((left, right) => {
    const rightScore = cyrb53(`${routingKey}\u0000${right.origin}`);
    const leftScore = cyrb53(`${routingKey}\u0000${left.origin}`);
    return rightScore - leftScore || left.origin.localeCompare(right.origin);
  });
}

export interface CircuitBreakerConfig {
  readonly failureThreshold: number;
  readonly cooldownMs: number;
}

interface OriginHealthState {
  consecutiveFailures: number;
  openedUntilMs: number;
}

function clampInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function resolveCircuitBreakerConfig(env: {
  readonly PUBLIC_READ_CIRCUIT_BREAKER_THRESHOLD?: string;
  readonly PUBLIC_READ_CIRCUIT_BREAKER_COOLDOWN_MS?: string;
}): CircuitBreakerConfig {
  return {
    failureThreshold: clampInt(
      env.PUBLIC_READ_CIRCUIT_BREAKER_THRESHOLD,
      DEFAULT_CIRCUIT_BREAKER_THRESHOLD,
      1,
      20,
    ),
    cooldownMs: clampInt(
      env.PUBLIC_READ_CIRCUIT_BREAKER_COOLDOWN_MS,
      DEFAULT_CIRCUIT_BREAKER_COOLDOWN_MS,
      1_000,
      300_000,
    ),
  };
}

export function createPublicReadCircuitBreaker(options: {
  readonly now?: () => number;
} = {}) {
  const now = options.now ?? (() => Date.now());
  const stateByOrigin = new Map<string, OriginHealthState>();

  function isOpen(originKey: string, currentMs = now()): boolean {
    const entry = stateByOrigin.get(originKey);
    if (!entry) return false;
    return currentMs < entry.openedUntilMs;
  }

  function recordSuccess(originKey: string): void {
    stateByOrigin.delete(originKey);
  }

  function recordFailure(originKey: string, config: CircuitBreakerConfig): boolean {
    const currentMs = now();
    const existing = stateByOrigin.get(originKey);
    const consecutiveFailures = (existing?.consecutiveFailures ?? 0) + 1;
    const openedUntilMs = consecutiveFailures >= config.failureThreshold
      ? currentMs + config.cooldownMs
      : (existing?.openedUntilMs ?? 0);
    stateByOrigin.set(originKey, { consecutiveFailures, openedUntilMs });
    return currentMs < openedUntilMs;
  }

  /**
   * 기존 해시 순서를 보존한 채 서킷이 닫혀 있거나 쿨다운이 지난 원점을 앞쪽으로 정렬한다.
   */
  function orderOriginsByHealth(origins: readonly URL[]): readonly URL[] {
    if (origins.length <= 1) return origins;
    const currentMs = now();
    const healthy: URL[] = [];
    const cooling: URL[] = [];
    for (const origin of origins) {
      if (isOpen(origin.origin, currentMs)) {
        cooling.push(origin);
      } else {
        healthy.push(origin);
      }
    }
    return cooling.length === 0 || healthy.length === 0 ? origins : [...healthy, ...cooling];
  }

  function areAllOriginsOpen(origins: readonly URL[]): boolean {
    if (origins.length === 0) return false;
    const currentMs = now();
    return origins.every((origin) => isOpen(origin.origin, currentMs));
  }

  return {
    isOpen,
    recordSuccess,
    recordFailure,
    orderOriginsByHealth,
    areAllOriginsOpen,
  };
}
