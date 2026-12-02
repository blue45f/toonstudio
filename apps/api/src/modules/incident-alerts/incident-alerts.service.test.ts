import { describe, expect, it } from "vitest";

import type { HealthService } from "../health/health.service";
import { resolveIncidentAlertsConfig } from "./incident-alerts.config";
import type { CapabilityState } from "./incident-alerts.evaluation";
import type {
  IncidentAlertMessage,
  IncidentAlertSender,
} from "./incident-alerts.sender";
import { IncidentAlertsService } from "./incident-alerts.service";
import { InMemoryIncidentAlertsStore } from "./incident-alerts.store";

class StubSender implements IncidentAlertSender {
  readonly kind = "log" as const;
  readonly sent: IncidentAlertMessage[] = [];

  async send(message: IncidentAlertMessage) {
    this.sent.push(message);
    return { delivered: true };
  }
}

function makeHealth(
  ready: boolean,
  capabilities: Record<string, CapabilityState>,
) {
  return {
    checkCapabilities: async () => ({
      status: ready ? "available" : "degraded",
      incidentId: null,
      retryAfterSeconds: null,
      checkedAt: new Date().toISOString(),
      edgeOriginAuth: "disabled",
      capabilities,
    }),
    checkReadiness: async () => ({
      ready,
      database: ready,
      schema: ready,
      realtime: ready,
      objectStorage: ready,
      coordination: ready,
      durableQueueExecutor: ready,
    }),
  } as unknown as HealthService;
}

function makeService(options?: {
  enabled?: boolean;
  ready?: boolean;
  capabilities?: Record<string, CapabilityState>;
}) {
  const enabled = options?.enabled ?? true;
  const ready = options?.ready ?? true;
  const capabilities = options?.capabilities ?? {
    publicCatalog: "available",
    authSession: "available",
  };
  const sender = new StubSender();
  const store = new InMemoryIncidentAlertsStore();
  const service = new IncidentAlertsService(
    makeHealth(ready, capabilities),
    store,
    resolveIncidentAlertsConfig({
      INCIDENT_ALERTS_ENABLED: enabled ? "true" : "false",
      INCIDENT_ALERT_EMAIL: "owner@example.com",
      RESEND_API_KEY: "re_key",
      AUTH_EMAIL_FROM: "noreply@example.com",
    }),
    sender,
  );
  return { service, sender, store };
}

const T0 = new Date("2026-12-01T00:00:00.000Z");
const plusMinutes = (base: Date, minutes: number) =>
  new Date(base.getTime() + minutes * 60_000);

describe("IncidentAlertsService", () => {
  it("정상 프로브는 장애를 열지 않고 가동률 100을 만든다", async () => {
    const { service } = makeService();
    const result = await service.runCheck(T0);
    expect(result.status).toBe("ok");
    expect(result.incident).toBeNull();
    const status = await service.getStatus(plusMinutes(T0, 1).getTime());
    expect(status.uptime24h.uptimePercent).toBe(100);
    expect(status.openIncidents).toHaveLength(0);
  });

  it("임계값 미만 실패는 장애를 열지 않고 남은 횟수를 알린다", async () => {
    const { service, sender } = makeService({
      ready: false,
      capabilities: { publicCatalog: "available" },
    });
    const result = await service.runCheck(T0);
    expect(result.status).toBe("down");
    expect(result.incident).toBeNull();
    expect(result.pendingFailures).toBe(1);
    expect(sender.sent).toHaveLength(0);
  });

  it("연속 실패가 임계값에 닿으면 장애를 열고 알림을 보낸다", async () => {
    const { service, sender, store } = makeService({
      ready: true,
      capabilities: {
        publicCatalog: "available",
        communityWrite: "unavailable",
      },
    });
    await service.runCheck(T0);
    const result = await service.runCheck(plusMinutes(T0, 1));
    expect(result.status).toBe("degraded");
    expect(result.incident).not.toBeNull();
    expect(result.incident?.severity).toBe("major");
    expect(result.incident?.failedCapabilities).toEqual(["communityWrite"]);
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]?.kind).toBe("opened");
    expect(await store.listUnresolved()).toHaveLength(1);
  });

  it("쿨다운 안의 반복 실패는 알림을 다시 보내지 않는다", async () => {
    const { service, sender } = makeService({
      ready: false,
      capabilities: {},
    });
    await service.runCheck(T0);
    await service.runCheck(plusMinutes(T0, 1));
    expect(sender.sent).toHaveLength(1);
    await service.runCheck(plusMinutes(T0, 2));
    await service.runCheck(plusMinutes(T0, 3));
    expect(sender.sent).toHaveLength(1);
  });

  it("쿨다운이 지나면 같은 장애를 다시 알린다", async () => {
    const { service, sender } = makeService({
      ready: false,
      capabilities: {},
    });
    await service.runCheck(T0);
    await service.runCheck(plusMinutes(T0, 1));
    expect(sender.sent).toHaveLength(1);
    await service.runCheck(plusMinutes(T0, 62));
    expect(sender.sent).toHaveLength(2);
    expect(sender.sent[1]?.kind).toBe("escalated");
  });

  it("복구되면 장애를 닫고 복구 알림을 보낸다", async () => {
    const failing = makeService({ ready: false, capabilities: {} });
    await failing.service.runCheck(T0);
    await failing.service.runCheck(plusMinutes(T0, 1));
    expect(failing.sender.sent).toHaveLength(1);

    // 같은 store·sender로 복구 프로브를 돌린다.
    const recovered = new IncidentAlertsService(
      makeHealth(true, { publicCatalog: "available" }),
      failing.store,
      resolveIncidentAlertsConfig({
        INCIDENT_ALERTS_ENABLED: "true",
        INCIDENT_ALERT_EMAIL: "owner@example.com",
        RESEND_API_KEY: "re_key",
        AUTH_EMAIL_FROM: "noreply@example.com",
      }),
      failing.sender,
    );
    const result = await recovered.runCheck(plusMinutes(T0, 2));
    expect(result.status).toBe("ok");
    expect(result.incident?.status).toBe("resolved");
    expect(failing.sender.sent).toHaveLength(2);
    expect(failing.sender.sent[1]?.kind).toBe("resolved");
    expect(await failing.store.listUnresolved()).toHaveLength(0);
  });

  it("감시가 꺼져 있으면 실패해도 장애를 열거나 알림을 보내지 않는다", async () => {
    const { service, sender, store } = makeService({
      enabled: false,
      ready: false,
      capabilities: {},
    });
    const result = await service.runCheck(T0);
    expect(result.status).toBe("down");
    expect(result.incident).toBeNull();
    expect(sender.sent).toHaveLength(0);
    expect(await store.listUnresolved()).toHaveLength(0);
  });

  it("확인(acknowledge)하면 상태가 acknowledged가 된다", async () => {
    const { service } = makeService({
      ready: false,
      capabilities: {},
    });
    await service.runCheck(T0);
    const opened = await service.runCheck(plusMinutes(T0, 1));
    const id = opened.incident?.id;
    expect(id).toBeDefined();
    const acknowledged = await service.acknowledge(id as string, "admin-1");
    expect(acknowledged?.status).toBe("acknowledged");
    expect(acknowledged?.acknowledgedBy).toBe("admin-1");
    expect(await service.acknowledge("없는-id", "admin-1")).toBeNull();
  });

  it("테스트 알림을 보낸다", async () => {
    const { service, sender } = makeService();
    const result = await service.sendTestAlert();
    expect(result.delivered).toBe(true);
    expect(sender.sent).toHaveLength(1);
    expect(sender.sent[0]?.kind).toBe("test");
  });

  it("getStatus는 가동률과 미해결 장애를 함께 보여준다", async () => {
    const { service } = makeService({
      ready: false,
      capabilities: {},
    });
    await service.runCheck(T0);
    await service.runCheck(plusMinutes(T0, 1));
    const status = await service.getStatus(plusMinutes(T0, 2).getTime());
    expect(status.enabled).toBe(true);
    expect(status.status).toBe("down");
    expect(status.openIncidents).toHaveLength(1);
    expect(status.uptime24h.totalChecks).toBe(2);
    expect(status.uptime24h.failedChecks).toBe(2);
    expect(status.uptime24h.uptimePercent).toBe(0);
  });
});
