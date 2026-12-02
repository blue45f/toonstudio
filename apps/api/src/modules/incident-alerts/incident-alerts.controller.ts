/**
 * incident-alerts.controller.ts — 장애 상태·알림 관리자 API.
 *
 * 모두 관리자 전용이다. 조회와 변경 모두 AdminMutationGuard를 쓴다.
 * 응답의 날짜는 ISO 문자열로 내보낸다.
 */
import {
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";

import { AdminMutationGuard } from "../admin/admin-mutation.guard";
import { IncidentAlertsService } from "./incident-alerts.service";
import type { ServiceIncidentRecord } from "./incident-alerts.store";

export interface IncidentDto {
  readonly id: string;
  readonly kind: string;
  readonly severity: string;
  readonly status: string;
  readonly title: string;
  readonly detail: string;
  readonly failedCapabilities: readonly string[];
  readonly startedAt: string;
  readonly resolvedAt: string | null;
  readonly acknowledgedAt: string | null;
  readonly acknowledgedBy: string | null;
  readonly lastAlertAt: string | null;
  readonly alertCount: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

function toIncidentDto(record: ServiceIncidentRecord): IncidentDto {
  return {
    id: record.id,
    kind: record.kind,
    severity: record.severity,
    status: record.status,
    title: record.title,
    detail: record.detail,
    failedCapabilities: record.failedCapabilities,
    startedAt: record.startedAt.toISOString(),
    resolvedAt: record.resolvedAt?.toISOString() ?? null,
    acknowledgedAt: record.acknowledgedAt?.toISOString() ?? null,
    acknowledgedBy: record.acknowledgedBy,
    lastAlertAt: record.lastAlertAt?.toISOString() ?? null,
    alertCount: record.alertCount,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function normalizeLimit(value?: string): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed)) return 20;
  return Math.max(1, Math.min(100, parsed));
}

@Controller("admin")
@UseGuards(AdminMutationGuard)
export class IncidentAlertsController {
  constructor(
    @Inject(IncidentAlertsService)
    private readonly incidents: IncidentAlertsService,
  ) {}

  @Get("incident-status")
  async getStatus() {
    const snapshot = await this.incidents.getStatus();
    return {
      ...snapshot,
      openIncidents: snapshot.openIncidents.map(toIncidentDto),
      recentIncidents: snapshot.recentIncidents.map(toIncidentDto),
    };
  }

  @Get("incidents")
  async listIncidents(@Query("limit") limit?: string) {
    const records = await this.incidents.listIncidents(normalizeLimit(limit));
    return { incidents: records.map(toIncidentDto) };
  }

  @Post("incident-monitor/check")
  async runCheck() {
    const result = await this.incidents.runCheck();
    return {
      ...result,
      incident: result.incident ? toIncidentDto(result.incident) : null,
    };
  }

  @Post("incidents/:id/acknowledge")
  async acknowledge(
    @Param("id") id: string,
    @Headers("x-user-id") userId?: string,
  ) {
    if (!userId) throw new ForbiddenException("로그인이 필요해요.");
    const record = await this.incidents.acknowledge(id, userId);
    if (!record) {
      throw new NotFoundException("장애 기록을 찾을 수 없어요.");
    }
    return { incident: toIncidentDto(record) };
  }

  @Post("incident-monitor/test-alert")
  async sendTestAlert() {
    return this.incidents.sendTestAlert();
  }
}
