/**
 * `/api/studio/ai/monthly-credits/status` 백엔드 원장 상태 조회 클라이언트.
 * 롤링 배포 중 404 또는 오프라인 환경에서는 예외를 던지지 않고 null을 반환해
 * UI가 조용히 시뮬레이터 미리보기 모드로 유지되도록 한다.
 */

export interface LiveMonthlyCreditsStatus {
  readonly authenticated: boolean;
  readonly source: "postgres" | "memory-fallback";
  readonly billingMode: "free" | "paid";
  readonly paidBillingBlocked: boolean;
  readonly utcMonth: string;
  readonly baseMonthlyCredits: number;
  readonly activityEarnedCredits: number;
  readonly usedCredits: number;
  readonly remainingCredits: number;
  readonly gpuPoolMonthlyCapCredits: number;
  readonly singleUserMaxSharePct: number;
  readonly singleUserMaxGpuCredits: number;
  readonly singleUserUsedSharePct: number;
  readonly monopolyGuardTriggered: boolean;
  readonly noticeKo: string;
}

const DEFAULT_ENDPOINT = "/api/studio/ai/monthly-credits/status";

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function parseLiveMonthlyCreditsStatus(raw: unknown): LiveMonthlyCreditsStatus | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  const billingMode = candidate.billingMode;
  const source = candidate.source;
  if (billingMode !== "free" && billingMode !== "paid") return null;
  if (typeof candidate.utcMonth !== "string" || !/^\d{4}-\d{2}$/u.test(candidate.utcMonth)) {
    return null;
  }
  if (
    !isNonNegativeFiniteNumber(candidate.baseMonthlyCredits)
    || !isNonNegativeFiniteNumber(candidate.activityEarnedCredits)
    || !isNonNegativeFiniteNumber(candidate.usedCredits)
    || !isNonNegativeFiniteNumber(candidate.remainingCredits)
    || !isNonNegativeFiniteNumber(candidate.gpuPoolMonthlyCapCredits)
    || !isNonNegativeFiniteNumber(candidate.singleUserMaxSharePct)
    || !isNonNegativeFiniteNumber(candidate.singleUserUsedSharePct)
    || typeof candidate.monopolyGuardTriggered !== "boolean"
    || typeof candidate.paidBillingBlocked !== "boolean"
  ) {
    return null;
  }

  const singleUserMaxGpuCredits = isNonNegativeFiniteNumber(candidate.singleUserMaxGpuCredits)
    ? candidate.singleUserMaxGpuCredits
    : Math.floor((candidate.gpuPoolMonthlyCapCredits * candidate.singleUserMaxSharePct) / 100);

  return {
    authenticated: candidate.authenticated === true,
    source: source === "postgres" ? "postgres" : "memory-fallback",
    billingMode,
    paidBillingBlocked: candidate.paidBillingBlocked,
    utcMonth: candidate.utcMonth,
    baseMonthlyCredits: candidate.baseMonthlyCredits,
    activityEarnedCredits: candidate.activityEarnedCredits,
    usedCredits: candidate.usedCredits,
    remainingCredits: candidate.remainingCredits,
    gpuPoolMonthlyCapCredits: candidate.gpuPoolMonthlyCapCredits,
    singleUserMaxSharePct: candidate.singleUserMaxSharePct,
    singleUserMaxGpuCredits,
    singleUserUsedSharePct: candidate.singleUserUsedSharePct,
    monopolyGuardTriggered: candidate.monopolyGuardTriggered,
    noticeKo: typeof candidate.noticeKo === "string" ? candidate.noticeKo : "",
  };
}

export async function fetchLiveMonthlyCreditsStatus(options: {
  readonly endpoint?: string;
  readonly fetchImpl?: typeof fetch;
  readonly signal?: AbortSignal;
} = {}): Promise<LiveMonthlyCreditsStatus | null> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch?.bind(globalThis);
  if (!fetchFn) return null;

  try {
    const response = await fetchFn(options.endpoint ?? DEFAULT_ENDPOINT, {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
      signal: options.signal,
    });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    return parseLiveMonthlyCreditsStatus(payload);
  } catch {
    return null;
  }
}
