import { NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

import { IncidentAlertsController } from "./incident-alerts.controller";
import type { IncidentAlertsService } from "./incident-alerts.service";
import type { ServiceIncidentRecord } from "./incident-alerts.store";

function makeRecord(overrides?: Partial<ServiceIncidentRecord>) {
  const now = new Date("2026-12-01T00:00:00.000Z");
  return {
    id: "inc-1",
    kind: "readiness",
    severity: "major",
    status: "open",
    title: "일부 기능이 멈췄어요: communityWrite.",
    detail: "detail",
    failedCapabilities: ["communityWrite"],
    startedAt: now,
    resolvedAt: null,
    acknowledgedAt: null,
    acknowledgedBy: null,
    lastAlertAt: now,
    alertCount: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as ServiceIncidentRecord;
}

function makeController(serviceOverrides?: Record<string, unknown>) {
  const service = {
    getStatus: vi.fn(async () => ({
      enabled: true,
      senderKind: "log",
      alertEmailConfigured: false,
      status: "degraded",
      summary: "summary",
      checkedAt: "2026-12-01T00:00:00.000Z",
      capabilities: { communityWrite: "unavailable" },
      uptime24h: {
        uptimePercent: 90,
        totalChecks: 10,
        failedChecks: 1,
        windowMinutes: 1440,
      },
      uptime7d: {
        uptimePercent: 99,
        totalChecks: 100,
        failedChecks: 1,
        windowMinutes: 10080,
      },
      openIncidents: [makeRecord()],
      recentIncidents: [makeRecord()],
    })),
    listIncidents: vi.fn(async () => [makeRecord()]),
    runCheck: vi.fn(async () => ({
      skipped: false,
      checkedAt: "2026-12-01T00:00:00.000Z",
      status: "ok",
      summary: "ok",
      incident: null,
      pendingFailures: 0,
    })),
    acknowledge: vi.fn(async (id: string) =>
      id === "inc-1" ? makeRecord({ status: "acknowledged" }) : null,
    ),
    sendTestAlert: vi.fn(async () => ({ delivered: false })),
    ...serviceOverrides,
  } as unknown as IncidentAlertsService;
  return {
    controller: new IncidentAlertsController(service),
    service,
  };
}

describe("IncidentAlertsController", () => {
  it("상태 조회는 날짜를 ISO 문자열로 바꾼다", async () => {
    const { controller } = makeController();
    const result = await controller.getStatus();
    expect(result.status).toBe("degraded");
    expect(result.openIncidents[0]?.startedAt).toBe("2026-12-01T00:00:00.000Z");
    expect(result.uptime24h.uptimePercent).toBe(90);
  });

  it("목록 조회는 limit을 1~100으로 묶는다", async () => {
    const { controller, service } = makeController();
    await controller.listIncidents("500");
    expect(service.listIncidents).toHaveBeenCalledWith(100);
    await controller.listIncidents("abc");
    expect(service.listIncidents).toHaveBeenCalledWith(20);
  });

  it("없는 장애를 확인하면 404다", async () => {
    const { controller } = makeController();
    await expect(
      controller.acknowledge("없는-id", "admin-1"),
    ).rejects.toThrow(NotFoundException);
  });

  it("확인은 기록을 돌려준다", async () => {
    const { controller } = makeController();
    const result = await controller.acknowledge("inc-1", "admin-1");
    expect(result.incident.status).toBe("acknowledged");
  });

  it("수동 점검과 테스트 알림을 그대로 넘긴다", async () => {
    const { controller, service } = makeController();
    const checked = await controller.runCheck();
    expect(checked.status).toBe("ok");
    const tested = await controller.sendTestAlert();
    expect(tested.delivered).toBe(false);
    expect(service.sendTestAlert).toHaveBeenCalledTimes(1);
  });
});
