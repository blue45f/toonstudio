/**
 * incident-alerts.sender.ts — 장애 알림 발송.
 *
 * 발송 경로는 인터페이스 뒤에 둔다. 기본값은 로그 기록만 하는 sender이고,
 * Resend 설정(인증 메일과 같은 키·발신자)과 대표 메일이 모두 있을 때만
 * Resend 메일을 보낸다. 새로 들이는 유료 서비스가 없다.
 */
import { Logger } from "@nestjs/common";

import type {
  IncidentAlertSeverity,
  IncidentAlertsConfig,
} from "./incident-alerts.config";

export type IncidentAlertKind = "opened" | "escalated" | "resolved" | "test";

export interface IncidentAlertMessage {
  readonly kind: IncidentAlertKind;
  readonly title: string;
  readonly body: string;
  readonly severity: IncidentAlertSeverity | "info";
  readonly incidentId: string | null;
  readonly statusUrl: string | null;
}

export interface IncidentAlertDelivery {
  readonly delivered: boolean;
  readonly reason?: string;
}

export interface IncidentAlertSender {
  readonly kind: "resend" | "log";
  send(message: IncidentAlertMessage): Promise<IncidentAlertDelivery>;
}

type FetchFunction = (
  input: string,
  init?: Record<string, unknown>,
) => Promise<{ ok: boolean; status: number }>;

/** 발송 설정이 없을 때 쓰는 기본 sender. 메일 대신 로그만 남긴다. */
export class LogIncidentAlertSender implements IncidentAlertSender {
  readonly kind = "log" as const;
  private readonly logger = new Logger(LogIncidentAlertSender.name);

  async send(message: IncidentAlertMessage): Promise<IncidentAlertDelivery> {
    this.logger.warn(
      `[incident-alert:${message.kind}] ${message.title} — ${message.body}`,
    );
    return { delivered: false, reason: "alert-sender-not-configured" };
  }
}

/** Resend 메일 sender. 인증 메일과 같은 API 키·발신자를 쓴다. */
export class ResendIncidentAlertSender implements IncidentAlertSender {
  readonly kind = "resend" as const;
  private readonly logger = new Logger(ResendIncidentAlertSender.name);

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly to: string,
    private readonly fetchImpl: FetchFunction = fetch as unknown as FetchFunction,
  ) {}

  async send(message: IncidentAlertMessage): Promise<IncidentAlertDelivery> {
    const subject = `[툰스튜디오 장애 알림] ${message.title}`;
    const text = [
      message.body,
      message.statusUrl ? `상태 확인: ${message.statusUrl}` : "",
      message.incidentId ? `장애 ID: ${message.incidentId}` : "",
    ]
      .filter((line) => line.length > 0)
      .join("\n");
    try {
      const response = await this.fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: this.from,
          to: [this.to],
          subject,
          text,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        this.logger.warn(
          `[incident-alert] resend failed: status=${response.status}`,
        );
        return { delivered: false, reason: "resend-delivery-failed" };
      }
      return { delivered: true };
    } catch (error) {
      this.logger.warn(
        `[incident-alert] resend error: ${(error as Error)?.message ?? "unknown"}`,
      );
      return { delivered: false, reason: "resend-delivery-error" };
    }
  }
}

export function resolveIncidentAlertSender(
  config: IncidentAlertsConfig,
  fetchImpl?: FetchFunction,
): IncidentAlertSender {
  if (
    config.alertEmail
    && config.resendApiKey
    && config.resendFrom
  ) {
    return new ResendIncidentAlertSender(
      config.resendApiKey,
      config.resendFrom,
      config.alertEmail,
      fetchImpl,
    );
  }
  return new LogIncidentAlertSender();
}
