/**
 * incident-alerts.store.ts — 장애 기록 저장소.
 *
 * 서비스는 이 인터페이스에만 의존한다. 기본 구현은 Drizzle/Postgres,
 * 테스트는 같은 파일의 인메모리 구현을 쓴다.
 */
import { randomUUID } from "node:crypto";

import { and, desc, eq, inArray } from "drizzle-orm";

import { db } from "../../platform/database";
import {
  serviceIncidents,
  type ServiceIncidentSeverity,
  type ServiceIncidentStatus,
} from "../../platform/database/schema/service-incident.schema";
import type { IncidentAlertSeverity } from "./incident-alerts.config";

export const INCIDENT_ALERTS_STORE = Symbol("INCIDENT_ALERTS_STORE");

export interface ServiceIncidentRecord {
  readonly id: string;
  readonly kind: string;
  readonly severity: IncidentAlertSeverity;
  readonly status: ServiceIncidentStatus;
  readonly title: string;
  readonly detail: string;
  readonly failedCapabilities: readonly string[];
  readonly startedAt: Date;
  readonly resolvedAt: Date | null;
  readonly acknowledgedAt: Date | null;
  readonly acknowledgedBy: string | null;
  readonly lastAlertAt: Date | null;
  readonly alertCount: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateServiceIncidentInput {
  readonly kind: string;
  readonly severity: IncidentAlertSeverity;
  readonly title: string;
  readonly detail: string;
  readonly failedCapabilities: readonly string[];
  readonly startedAt: Date;
}

export interface ServiceIncidentPatch {
  readonly severity?: IncidentAlertSeverity;
  readonly status?: ServiceIncidentStatus;
  readonly title?: string;
  readonly detail?: string;
  readonly failedCapabilities?: readonly string[];
  readonly resolvedAt?: Date | null;
  readonly acknowledgedAt?: Date | null;
  readonly acknowledgedBy?: string | null;
  readonly lastAlertAt?: Date | null;
  readonly alertCount?: number;
}

export interface IncidentAlertsStore {
  findById(id: string): Promise<ServiceIncidentRecord | null>;
  /** 미해결 장애(open·acknowledged)를 찾는다. */
  findUnresolvedByKind(kind: string): Promise<ServiceIncidentRecord | null>;
  /** 미해결 장애 목록(open·acknowledged). */
  listUnresolved(): Promise<ServiceIncidentRecord[]>;
  listRecent(limit: number): Promise<ServiceIncidentRecord[]>;
  create(input: CreateServiceIncidentInput): Promise<ServiceIncidentRecord>;
  update(
    id: string,
    patch: ServiceIncidentPatch,
  ): Promise<ServiceIncidentRecord | null>;
}

type ServiceIncidentRow = typeof serviceIncidents.$inferSelect;

function toRecord(row: ServiceIncidentRow): ServiceIncidentRecord {
  return {
    id: row.id,
    kind: row.kind,
    severity: row.severity as ServiceIncidentSeverity,
    status: row.status as ServiceIncidentStatus,
    title: row.title,
    detail: row.detail,
    failedCapabilities: (row.failedCapabilities ?? []) as string[],
    startedAt: row.startedAt,
    resolvedAt: row.resolvedAt,
    acknowledgedAt: row.acknowledgedAt,
    acknowledgedBy: row.acknowledgedBy,
    lastAlertAt: row.lastAlertAt,
    alertCount: row.alertCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Postgres 구현. 장애 기록은 service_incident 테이블에만 둔다. */
export class PostgresIncidentAlertsStore implements IncidentAlertsStore {
  async findById(id: string): Promise<ServiceIncidentRecord | null> {
    const rows = await db
      .select()
      .from(serviceIncidents)
      .where(eq(serviceIncidents.id, id))
      .limit(1);
    const row = rows[0];
    return row ? toRecord(row) : null;
  }

  async findUnresolvedByKind(
    kind: string,
  ): Promise<ServiceIncidentRecord | null> {
    const rows = await db
      .select()
      .from(serviceIncidents)
      .where(
        and(
          eq(serviceIncidents.kind, kind),
          inArray(serviceIncidents.status, ["open", "acknowledged"]),
        ),
      )
      .orderBy(desc(serviceIncidents.startedAt))
      .limit(1);
    const row = rows[0];
    return row ? toRecord(row) : null;
  }

  async listUnresolved(): Promise<ServiceIncidentRecord[]> {
    const rows = await db
      .select()
      .from(serviceIncidents)
      .where(inArray(serviceIncidents.status, ["open", "acknowledged"]))
      .orderBy(desc(serviceIncidents.startedAt));
    return rows.map(toRecord);
  }

  async listRecent(limit: number): Promise<ServiceIncidentRecord[]> {
    const bounded = Math.max(1, Math.min(100, Math.floor(limit)));
    const rows = await db
      .select()
      .from(serviceIncidents)
      .orderBy(desc(serviceIncidents.startedAt))
      .limit(bounded);
    return rows.map(toRecord);
  }

  async create(
    input: CreateServiceIncidentInput,
  ): Promise<ServiceIncidentRecord> {
    const now = new Date();
    const rows = await db
      .insert(serviceIncidents)
      .values({
        id: randomUUID(),
        kind: input.kind,
        severity: input.severity,
        status: "open",
        title: input.title,
        detail: input.detail,
        failedCapabilities: [...input.failedCapabilities],
        startedAt: input.startedAt,
        resolvedAt: null,
        acknowledgedAt: null,
        acknowledgedBy: null,
        lastAlertAt: null,
        alertCount: 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    const row = rows[0];
    if (!row) throw new Error("장애 기록 생성에 실패했어요.");
    return toRecord(row);
  }

  async update(
    id: string,
    patch: ServiceIncidentPatch,
  ): Promise<ServiceIncidentRecord | null> {
    const values: Record<string, unknown> = { updatedAt: new Date() };
    if (patch.severity !== undefined) values.severity = patch.severity;
    if (patch.status !== undefined) values.status = patch.status;
    if (patch.title !== undefined) values.title = patch.title;
    if (patch.detail !== undefined) values.detail = patch.detail;
    if (patch.failedCapabilities !== undefined) {
      values.failedCapabilities = [...patch.failedCapabilities];
    }
    if (patch.resolvedAt !== undefined) values.resolvedAt = patch.resolvedAt;
    if (patch.acknowledgedAt !== undefined) {
      values.acknowledgedAt = patch.acknowledgedAt;
    }
    if (patch.acknowledgedBy !== undefined) {
      values.acknowledgedBy = patch.acknowledgedBy;
    }
    if (patch.lastAlertAt !== undefined) values.lastAlertAt = patch.lastAlertAt;
    if (patch.alertCount !== undefined) values.alertCount = patch.alertCount;
    const rows = await db
      .update(serviceIncidents)
      .set(values)
      .where(eq(serviceIncidents.id, id))
      .returning();
    const row = rows[0];
    return row ? toRecord(row) : null;
  }
}

/** 테스트용 인메모리 구현. 프로덕션에서는 쓰지 않는다. */
export class InMemoryIncidentAlertsStore implements IncidentAlertsStore {
  private readonly records: ServiceIncidentRecord[] = [];

  async findById(id: string): Promise<ServiceIncidentRecord | null> {
    return this.records.find((record) => record.id === id) ?? null;
  }

  async findUnresolvedByKind(
    kind: string,
  ): Promise<ServiceIncidentRecord | null> {
    const open = this.records
      .filter(
        (record) =>
          record.kind === kind
          && (record.status === "open" || record.status === "acknowledged"),
      )
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    return open[0] ?? null;
  }

  async listUnresolved(): Promise<ServiceIncidentRecord[]> {
    return this.records
      .filter(
        (record) =>
          record.status === "open" || record.status === "acknowledged",
      )
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
  }

  async listRecent(limit: number): Promise<ServiceIncidentRecord[]> {
    const bounded = Math.max(1, Math.min(100, Math.floor(limit)));
    return [...this.records]
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
      .slice(0, bounded);
  }

  async create(
    input: CreateServiceIncidentInput,
  ): Promise<ServiceIncidentRecord> {
    const now = new Date();
    const record: ServiceIncidentRecord = {
      id: randomUUID(),
      kind: input.kind,
      severity: input.severity,
      status: "open",
      title: input.title,
      detail: input.detail,
      failedCapabilities: [...input.failedCapabilities],
      startedAt: input.startedAt,
      resolvedAt: null,
      acknowledgedAt: null,
      acknowledgedBy: null,
      lastAlertAt: null,
      alertCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.records.push(record);
    return record;
  }

  async update(
    id: string,
    patch: ServiceIncidentPatch,
  ): Promise<ServiceIncidentRecord | null> {
    const index = this.records.findIndex((record) => record.id === id);
    if (index < 0) return null;
    const current = this.records[index] as ServiceIncidentRecord;
    const updated: ServiceIncidentRecord = {
      ...current,
      severity: patch.severity ?? current.severity,
      status: patch.status ?? current.status,
      title: patch.title ?? current.title,
      detail: patch.detail ?? current.detail,
      failedCapabilities: patch.failedCapabilities
        ? [...patch.failedCapabilities]
        : current.failedCapabilities,
      resolvedAt:
        patch.resolvedAt !== undefined
          ? patch.resolvedAt
          : current.resolvedAt,
      acknowledgedAt:
        patch.acknowledgedAt !== undefined
          ? patch.acknowledgedAt
          : current.acknowledgedAt,
      acknowledgedBy:
        patch.acknowledgedBy !== undefined
          ? patch.acknowledgedBy
          : current.acknowledgedBy,
      lastAlertAt:
        patch.lastAlertAt !== undefined
          ? patch.lastAlertAt
          : current.lastAlertAt,
      alertCount: patch.alertCount ?? current.alertCount,
      updatedAt: new Date(),
    };
    this.records[index] = updated;
    return updated;
  }
}
