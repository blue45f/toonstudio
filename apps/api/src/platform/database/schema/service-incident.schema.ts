import { index, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

const time = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });

export type ServiceIncidentSeverity = "critical" | "major" | "minor";
export type ServiceIncidentStatus = "open" | "acknowledged" | "resolved";

/**
 * service_incident — 장애 감지·알림이 여는 장애 기록.
 * kind는 장애 종류다. 지금은 readiness(서비스 준비 실패) 하나만 쓴다.
 * failedCapabilities는 장애 시점에 멈추거나 느려진 capability 이름 목록이다.
 */
export const serviceIncidents = pgTable(
  "service_incident",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    severity: text("severity").notNull(),
    status: text("status").notNull(),
    title: text("title").notNull(),
    detail: text("detail").notNull().default(""),
    failedCapabilities: jsonb("failed_capabilities")
      .$type<string[]>()
      .notNull()
      .default([]),
    startedAt: time("started_at").notNull(),
    resolvedAt: time("resolved_at"),
    acknowledgedAt: time("acknowledged_at"),
    acknowledgedBy: text("acknowledged_by"),
    lastAlertAt: time("last_alert_at"),
    alertCount: integer("alert_count").notNull().default(0),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (table) => [
    index("service_incident_status_started").on(
      table.status,
      table.startedAt,
    ),
    index("service_incident_kind_status").on(table.kind, table.status),
  ],
);
