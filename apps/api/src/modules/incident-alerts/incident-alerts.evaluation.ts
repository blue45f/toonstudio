/**
 * incident-alerts.evaluation.ts — 점검 결과 판정 순수 함수.
 *
 * 외부 의존성이 없어 단위 테스트만으로 검증한다. 판정 기준은
 * /health/capabilities가 내놓는 capability 상태를 그대로 쓴다.
 */
import type {
  IncidentAlertSeverity,
  ServiceStatus,
} from "./incident-alerts.config";

export type CapabilityState = "available" | "degraded" | "unavailable";

export interface ProbeInput {
  /** /health/ready의 ready 값. false면 서비스 중단으로 본다. */
  readonly ready: boolean;
  readonly capabilities: Readonly<Record<string, CapabilityState>>;
  readonly checkedAt: string;
  /** 프로브 자체가 실패했을 때(타임아웃·예외) 남긴다. */
  readonly error?: string | null;
}

export interface ProbeEvaluation {
  readonly status: ServiceStatus;
  /** ok면 null이다. */
  readonly severity: IncidentAlertSeverity | null;
  readonly failedCapabilities: readonly string[];
  readonly degradedCapabilities: readonly string[];
  readonly summary: string;
}

export function evaluateProbe(input: ProbeInput): ProbeEvaluation {
  const entries = Object.entries(input.capabilities);
  const failed = entries
    .filter(([, state]) => state === "unavailable")
    .map(([name]) => name);
  const degraded = entries
    .filter(([, state]) => state === "degraded")
    .map(([name]) => name);

  if (!input.ready || input.error) {
    return {
      status: "down",
      severity: "critical",
      failedCapabilities: failed,
      degradedCapabilities: degraded,
      summary: input.error
        ? `서비스 점검에 실패했어요 (${input.error}).`
        : "서비스가 준비되지 않았어요.",
    };
  }
  if (failed.length > 0) {
    return {
      status: "degraded",
      severity: "major",
      failedCapabilities: failed,
      degradedCapabilities: degraded,
      summary: `일부 기능이 멈췄어요: ${failed.join(", ")}.`,
    };
  }
  if (degraded.length > 0) {
    return {
      status: "degraded",
      severity: "minor",
      failedCapabilities: failed,
      degradedCapabilities: degraded,
      summary: `일부 기능이 느려졌어요: ${degraded.join(", ")}.`,
    };
  }
  return {
    status: "ok",
    severity: null,
    failedCapabilities: failed,
    degradedCapabilities: degraded,
    summary: "모든 기능이 정상이에요.",
  };
}

export interface ProbeCheckPoint {
  readonly atMs: number;
  readonly ok: boolean;
}

export interface UptimeSummary {
  /** 0~100. 점검 기록이 없으면 null이다. */
  readonly uptimePercent: number | null;
  readonly totalChecks: number;
  readonly failedChecks: number;
  readonly windowMinutes: number;
}

/** 최근 windowMs 안의 점검 기록으로 가동률을 계산한다. */
export function computeUptime(
  checks: readonly ProbeCheckPoint[],
  nowMs: number,
  windowMs: number,
): UptimeSummary {
  const windowMinutes = Math.round(windowMs / 60_000);
  const inWindow = checks.filter((check) => check.atMs > nowMs - windowMs);
  const total = inWindow.length;
  if (total === 0) {
    return {
      uptimePercent: null,
      totalChecks: 0,
      failedChecks: 0,
      windowMinutes,
    };
  }
  const failed = inWindow.filter((check) => !check.ok).length;
  return {
    uptimePercent: Math.round(((total - failed) / total) * 1000) / 10,
    totalChecks: total,
    failedChecks: failed,
    windowMinutes,
  };
}

/** 같은 장애의 반복 알림을 쿨다운 간격으로만 보낸다. */
export function isAlertDue(
  lastAlertAtMs: number | null,
  cooldownMinutes: number,
  nowMs: number,
): boolean {
  if (lastAlertAtMs === null) return true;
  return nowMs - lastAlertAtMs >= cooldownMinutes * 60_000;
}
