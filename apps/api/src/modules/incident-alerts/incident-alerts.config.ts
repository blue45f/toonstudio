/**
 * incident-alerts.config.ts — 장애 감지·알림 설정.
 *
 * 기본값은 꺼짐이다. 오류 진단이 기본 꺼짐인 것처럼, 대표에게 메일을 보내는
 * 감시도 명시적으로 켤 때만 동작한다. 알림 발송은 인증 메일과 같은 Resend
 * 설정을 재사용하므로 새로 들이는 유료 서비스가 없다.
 */

export type IncidentAlertSeverity = "critical" | "major" | "minor";

export type IncidentStatus = "open" | "acknowledged" | "resolved";

export type ServiceStatus = "ok" | "degraded" | "down";

export interface IncidentAlertsConfig {
  /** 감시·알림 전체 on/off. 꺼져 있으면 점검 기록만 남기고 알림을 보내지 않는다. */
  readonly enabled: boolean;
  /** 장애 알림을 받을 대표 메일 주소. 없으면 로그 기록만 한다. */
  readonly alertEmail: string | null;
  readonly resendApiKey: string | undefined;
  readonly resendFrom: string | undefined;
  /** 장애로 확정하기까지 필요한 연속 실패 횟수. 기본 2회. */
  readonly failureThreshold: number;
  /** 같은 장애에 대한 반복 알림 최소 간격(분). 기본 60분. */
  readonly alertCooldownMinutes: number;
  /** 한 번 점검할 때 기다리는 시간(ms). 기본 5000. */
  readonly probeTimeoutMs: number;
  /** 점검 간격(ms). 기본 60000. */
  readonly probeIntervalMs: number;
  /** 알림 메일의 상태 페이지 링크에 쓰는 웹 기본 주소. */
  readonly statusBaseUrl: string;
}

type IncidentAlertsEnvironment = Partial<
  Record<
    | "INCIDENT_ALERTS_ENABLED"
    | "INCIDENT_ALERT_EMAIL"
    | "RESEND_API_KEY"
    | "AUTH_EMAIL_FROM"
    | "WEB_APP_BASE_URL"
    | "INCIDENT_ALERT_FAILURE_THRESHOLD"
    | "INCIDENT_ALERT_COOLDOWN_MINUTES"
    | "INCIDENT_ALERT_PROBE_TIMEOUT_MS"
    | "INCIDENT_ALERT_PROBE_INTERVAL_MS",
    string | undefined
  >
>;

function optional(value: string | undefined): string | undefined {
  const normalized = value?.trim();
  return normalized || undefined;
}

function positiveInt(
  value: string | undefined,
  fallback: number,
): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function resolveIncidentAlertsConfig(
  environment: IncidentAlertsEnvironment = process.env,
): IncidentAlertsConfig {
  const alertEmail = optional(environment.INCIDENT_ALERT_EMAIL) ?? null;
  const resendApiKey = optional(environment.RESEND_API_KEY);
  const resendFrom = optional(environment.AUTH_EMAIL_FROM);
  const statusBaseUrl = (
    optional(environment.WEB_APP_BASE_URL) ?? "http://localhost:5173"
  ).replace(/\/$/u, "");
  return {
    enabled: environment.INCIDENT_ALERTS_ENABLED === "true",
    alertEmail,
    resendApiKey,
    resendFrom,
    failureThreshold: positiveInt(
      environment.INCIDENT_ALERT_FAILURE_THRESHOLD,
      2,
    ),
    alertCooldownMinutes: positiveInt(
      environment.INCIDENT_ALERT_COOLDOWN_MINUTES,
      60,
    ),
    probeTimeoutMs: positiveInt(
      environment.INCIDENT_ALERT_PROBE_TIMEOUT_MS,
      5_000,
    ),
    probeIntervalMs: positiveInt(
      environment.INCIDENT_ALERT_PROBE_INTERVAL_MS,
      60_000,
    ),
    statusBaseUrl,
  };
}
