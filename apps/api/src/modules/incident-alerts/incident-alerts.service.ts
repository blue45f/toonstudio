/**
 * incident-alerts.service.ts — 장애 감지·알림 오케스트레이션.
 *
 * /health/capabilities를 주기적으로 프로브하고, 연속 실패가 임계값을 넘으면
 * 장애를 열어 대표에게 알린다. 복구되면 장애를 닫고 복구 알림을 보낸다.
 * 알림은 쿨다운 간격으로만 반복한다. 자동 되돌리기(롤백)는 하지 않는다.
 * 감시가 꺼져 있으면 점검 기록만 남기고 장애를 열거나 알림을 보내지 않는다.
 */
import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";

import { HealthService } from "../health/health.service";
import {
  type IncidentAlertsConfig,
} from "./incident-alerts.config";
import {
  computeUptime,
  evaluateProbe,
  isAlertDue,
  type CapabilityState,
  type ProbeCheckPoint,
  type ProbeEvaluation,
  type UptimeSummary,
} from "./incident-alerts.evaluation";
import type {
  IncidentAlertDelivery,
  IncidentAlertSender,
} from "./incident-alerts.sender";
import {
  INCIDENT_ALERTS_STORE,
  type IncidentAlertsStore,
  type ServiceIncidentRecord,
} from "./incident-alerts.store";

export const INCIDENT_ALERTS_CONFIG = Symbol("INCIDENT_ALERTS_CONFIG");
export const INCIDENT_ALERT_SENDER = Symbol("INCIDENT_ALERT_SENDER");

/** 지금은 서비스 준비 실패(readiness) 한 종류만 감시한다. */
export const READINESS_INCIDENT_KIND = "readiness";

const RECENT_CHECKS_MAX = 500;

const SEVERITY_ORDER = { minor: 1, major: 2, critical: 3 } as const;

export interface IncidentCheckResult {
  readonly skipped: boolean;
  readonly checkedAt: string;
  readonly status: "ok" | "degraded" | "down";
  readonly summary: string;
  /** 이번 점검으로 열리거나 바뀐 장애. 없으면 null이다. */
  readonly incident: ServiceIncidentRecord | null;
  /** 장애 확정까지 남은 연속 실패 횟수. 장애가 확정됐으면 0이다. */
  readonly pendingFailures: number;
}

export interface IncidentStatusSnapshot {
  readonly enabled: boolean;
  readonly senderKind: "resend" | "log";
  readonly alertEmailConfigured: boolean;
  readonly status: "ok" | "degraded" | "down";
  readonly summary: string;
  readonly checkedAt: string | null;
  readonly capabilities: Readonly<Record<string, CapabilityState>>;
  readonly uptime24h: UptimeSummary;
  readonly uptime7d: UptimeSummary;
  readonly openIncidents: readonly ServiceIncidentRecord[];
  readonly recentIncidents: readonly ServiceIncidentRecord[];
}

@Injectable()
export class IncidentAlertsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IncidentAlertsService.name);
  private readonly recentChecks: ProbeCheckPoint[] = [];
  private consecutiveFailures = 0;
  private lastCheckAt: Date | null = null;
  private lastEvaluation: ProbeEvaluation | null = null;
  private lastCapabilities: Record<string, CapabilityState> = {};
  private timer: NodeJS.Timeout | null = null;
  private checking = false;

  constructor(
    @Inject(HealthService)
    private readonly health: HealthService,
    @Inject(INCIDENT_ALERTS_STORE)
    private readonly store: IncidentAlertsStore,
    @Inject(INCIDENT_ALERTS_CONFIG)
    private readonly config: IncidentAlertsConfig,
    @Inject(INCIDENT_ALERT_SENDER)
    private readonly sender: IncidentAlertSender,
  ) {}

  onModuleInit(): void {
    if (!this.config.enabled) return;
    this.timer = setInterval(() => {
      void this.runCheck().catch((error: unknown) => {
        this.logger.warn(
          `주기 점검 실패: ${(error as Error)?.message ?? "unknown"}`,
        );
      });
    }, this.config.probeIntervalMs);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async runCheck(now = new Date()): Promise<IncidentCheckResult> {
    if (this.checking) {
      return {
        skipped: true,
        checkedAt: now.toISOString(),
        status: this.lastEvaluation?.status ?? "ok",
        summary: "이미 점검 중이에요.",
        incident: null,
        pendingFailures: this.consecutiveFailures,
      };
    }
    this.checking = true;
    try {
      const probe = await this.probe(now);
      const evaluation = evaluateProbe(probe);
      this.lastCheckAt = now;
      this.lastEvaluation = evaluation;
      this.lastCapabilities = { ...probe.capabilities };
      this.recordCheck(now.getTime(), evaluation.status === "ok");

      if (!this.config.enabled) {
        return {
          skipped: false,
          checkedAt: now.toISOString(),
          status: evaluation.status,
          summary: `${evaluation.summary} (감시가 꺼져 있어 알림을 보내지 않았어요.)`,
          incident: null,
          pendingFailures: 0,
        };
      }

      if (evaluation.status === "ok") {
        this.consecutiveFailures = 0;
        const incident = await this.resolveUnresolvedIncident(now);
        return {
          skipped: false,
          checkedAt: now.toISOString(),
          status: "ok",
          summary: evaluation.summary,
          incident,
          pendingFailures: 0,
        };
      }

      this.consecutiveFailures += 1;
      if (this.consecutiveFailures < this.config.failureThreshold) {
        return {
          skipped: false,
          checkedAt: now.toISOString(),
          status: evaluation.status,
          summary: evaluation.summary,
          incident: null,
          pendingFailures:
            this.config.failureThreshold - this.consecutiveFailures,
        };
      }
      const incident = await this.openOrEscalate(now, evaluation);
      return {
        skipped: false,
        checkedAt: now.toISOString(),
        status: evaluation.status,
        summary: evaluation.summary,
        incident,
        pendingFailures: 0,
      };
    } finally {
      this.checking = false;
    }
  }

  async getStatus(): Promise<IncidentStatusSnapshot> {
    const now = Date.now();
    const [open, recent] = await Promise.all([
      this.store.listUnresolved(),
      this.store.listRecent(10),
    ]);
    return {
      enabled: this.config.enabled,
      senderKind: this.sender.kind,
      alertEmailConfigured: this.config.alertEmail !== null,
      status: this.lastEvaluation?.status ?? "ok",
      summary: this.lastEvaluation?.summary ?? "아직 점검하지 않았어요.",
      checkedAt: this.lastCheckAt?.toISOString() ?? null,
      capabilities: { ...this.lastCapabilities },
      uptime24h: computeUptime(this.recentChecks, now, 24 * 60 * 60_000),
      uptime7d: computeUptime(this.recentChecks, now, 7 * 24 * 60 * 60_000),
      openIncidents: open,
      recentIncidents: recent,
    };
  }

  async listIncidents(limit: number): Promise<ServiceIncidentRecord[]> {
    return this.store.listRecent(limit);
  }

  async acknowledge(
    id: string,
    userId: string,
  ): Promise<ServiceIncidentRecord | null> {
    const existing = await this.store.findById(id);
    if (!existing) return null;
    if (existing.status === "resolved") return existing;
    return this.store.update(id, {
      status: "acknowledged",
      acknowledgedAt: new Date(),
      acknowledgedBy: userId,
    });
  }

  async sendTestAlert(): Promise<IncidentAlertDelivery> {
    return this.sender.send({
      kind: "test",
      title: "장애 알림 테스트예요.",
      body: "툰스튜디오 장애 알림이 정상적으로 도착하는지 확인하는 테스트 메일이에요.",
      severity: "info",
      incidentId: null,
      statusUrl: `${this.config.statusBaseUrl}/admin/platform/operations`,
    });
  }

  private recordCheck(atMs: number, ok: boolean): void {
    this.recentChecks.push({ atMs, ok });
    if (this.recentChecks.length > RECENT_CHECKS_MAX) {
      this.recentChecks.splice(0, this.recentChecks.length - RECENT_CHECKS_MAX);
    }
  }

  private async probe(now: Date): Promise<{
    ready: boolean;
    capabilities: Record<string, CapabilityState>;
    checkedAt: string;
    error?: string | null;
  }> {
    try {
      const [capabilities, readiness] = await Promise.all([
        this.withTimeout(
          this.health.checkCapabilities(),
          this.config.probeTimeoutMs,
        ),
        this.withTimeout(
          this.health.checkReadiness(),
          this.config.probeTimeoutMs,
        ),
      ]);
      return {
        ready: readiness.ready,
        capabilities: { ...capabilities.capabilities },
        checkedAt: now.toISOString(),
      };
    } catch (error) {
      return {
        ready: false,
        capabilities: {},
        checkedAt: now.toISOString(),
        error: (error as Error)?.message ?? "probe-failed",
      };
    }
  }

  private async withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("probe-timeout")), ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async openOrEscalate(
    now: Date,
    evaluation: ProbeEvaluation,
  ): Promise<ServiceIncidentRecord | null> {
    const existing = await this.store.findUnresolvedByKind(
      READINESS_INCIDENT_KIND,
    );
    if (!existing) {
      const created = await this.store.create({
        kind: READINESS_INCIDENT_KIND,
        severity: evaluation.severity ?? "major",
        title: evaluation.summary,
        detail: this.buildDetail(evaluation),
        failedCapabilities: evaluation.failedCapabilities,
        startedAt: now,
      });
      await this.sendAlert(created, "opened", now);
      return created;
    }
    const severity = this.maxSeverity(
      existing.severity,
      evaluation.severity ?? "major",
    );
    const updated = await this.store.update(existing.id, {
      severity,
      title: evaluation.summary,
      detail: this.buildDetail(evaluation),
      failedCapabilities: evaluation.failedCapabilities,
    });
    if (!updated) return null;
    if (
      isAlertDue(
        updated.lastAlertAt?.getTime() ?? null,
        this.config.alertCooldownMinutes,
        now.getTime(),
      )
    ) {
      await this.sendAlert(updated, "escalated", now);
    }
    return updated;
  }

  private async resolveUnresolvedIncident(
    now: Date,
  ): Promise<ServiceIncidentRecord | null> {
    const existing = await this.store.findUnresolvedByKind(
      READINESS_INCIDENT_KIND,
    );
    if (!existing) return null;
    const resolved = await this.store.update(existing.id, {
      status: "resolved",
      resolvedAt: now,
    });
    if (resolved && resolved.alertCount > 0) {
      await this.sendAlert(resolved, "resolved", now);
    }
    return resolved;
  }

  private async sendAlert(
    incident: ServiceIncidentRecord,
    kind: "opened" | "escalated" | "resolved",
    now: Date,
  ): Promise<void> {
    const title =
      kind === "resolved" ? `복구됐어요: ${incident.title}` : incident.title;
    const body = [
      incident.detail,
      `심각도: ${incident.severity}`,
      `시작: ${incident.startedAt.toISOString()}`,
      kind === "resolved" ? `복구: ${now.toISOString()}` : "",
    ]
      .filter((line) => line.length > 0)
      .join("\n");
    const delivery = await this.sender.send({
      kind,
      title,
      body,
      severity: incident.severity,
      incidentId: incident.id,
      statusUrl: `${this.config.statusBaseUrl}/admin/platform/operations`,
    });
    if (delivery.delivered) {
      await this.store.update(incident.id, {
        lastAlertAt: now,
        alertCount: incident.alertCount + 1,
      });
    }
  }

  private buildDetail(evaluation: ProbeEvaluation): string {
    const parts = [evaluation.summary];
    if (evaluation.failedCapabilities.length > 0) {
      parts.push(`멈춘 기능: ${evaluation.failedCapabilities.join(", ")}`);
    }
    if (evaluation.degradedCapabilities.length > 0) {
      parts.push(`느려진 기능: ${evaluation.degradedCapabilities.join(", ")}`);
    }
    return parts.join("\n");
  }

  private maxSeverity(
    a: "critical" | "major" | "minor",
    b: "critical" | "major" | "minor",
  ): "critical" | "major" | "minor" {
    return SEVERITY_ORDER[a] >= SEVERITY_ORDER[b] ? a : b;
  }
}
