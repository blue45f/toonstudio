import { describe, expect, it, vi } from "vitest";

import { resolveIncidentAlertsConfig } from "./incident-alerts.config";
import {
  LogIncidentAlertSender,
  ResendIncidentAlertSender,
  resolveIncidentAlertSender,
} from "./incident-alerts.sender";

describe("resolveIncidentAlertSender", () => {
  it("설정이 없으면 로그 sender다", () => {
    const sender = resolveIncidentAlertSender(
      resolveIncidentAlertsConfig({}),
    );
    expect(sender.kind).toBe("log");
  });

  it("대표 메일이 없으면 Resend 키가 있어도 로그 sender다", () => {
    const sender = resolveIncidentAlertSender(
      resolveIncidentAlertsConfig({
        RESEND_API_KEY: "re_key",
        AUTH_EMAIL_FROM: "noreply@example.com",
      }),
    );
    expect(sender.kind).toBe("log");
  });

  it("메일·키·발신자가 모두 있으면 resend sender다", () => {
    const sender = resolveIncidentAlertSender(
      resolveIncidentAlertsConfig({
        INCIDENT_ALERT_EMAIL: "owner@example.com",
        RESEND_API_KEY: "re_key",
        AUTH_EMAIL_FROM: "noreply@example.com",
      }),
    );
    expect(sender.kind).toBe("resend");
  });
});

describe("LogIncidentAlertSender", () => {
  it("보내지 않고 이유를 돌려준다", async () => {
    const sender = new LogIncidentAlertSender();
    const result = await sender.send({
      kind: "opened",
      title: "서비스가 준비되지 않았어요.",
      body: "detail",
      severity: "critical",
      incidentId: "inc-1",
      statusUrl: null,
    });
    expect(result.delivered).toBe(false);
    expect(result.reason).toBe("alert-sender-not-configured");
  });
});

describe("ResendIncidentAlertSender", () => {
  it("Resend에 메일을 보내고 성공하면 delivered다", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200 }));
    const sender = new ResendIncidentAlertSender(
      "re_key",
      "noreply@example.com",
      "owner@example.com",
      fetchImpl as never,
    );
    const result = await sender.send({
      kind: "opened",
      title: "서비스가 준비되지 않았어요.",
      body: "detail",
      severity: "critical",
      incidentId: "inc-1",
      statusUrl: "https://example.com/admin/platform/operations",
    });
    expect(result.delivered).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [
      string,
      { headers: Record<string, string>; body: string },
    ];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.headers.Authorization).toBe("Bearer re_key");
    const body = JSON.parse(init.body) as {
      from: string;
      to: string[];
      subject: string;
      text: string;
    };
    expect(body.from).toBe("noreply@example.com");
    expect(body.to).toEqual(["owner@example.com"]);
    expect(body.subject).toContain("장애 알림");
    expect(body.text).toContain("inc-1");
  });

  it("Resend가 실패 상태를 돌려주면 delivered가 아니다", async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 401 }));
    const sender = new ResendIncidentAlertSender(
      "bad-key",
      "noreply@example.com",
      "owner@example.com",
      fetchImpl as never,
    );
    const result = await sender.send({
      kind: "test",
      title: "테스트",
      body: "body",
      severity: "info",
      incidentId: null,
      statusUrl: null,
    });
    expect(result.delivered).toBe(false);
    expect(result.reason).toBe("resend-delivery-failed");
  });

  it("fetch가 던지면 delivered가 아니다", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("network down");
    });
    const sender = new ResendIncidentAlertSender(
      "re_key",
      "noreply@example.com",
      "owner@example.com",
      fetchImpl as never,
    );
    const result = await sender.send({
      kind: "test",
      title: "테스트",
      body: "body",
      severity: "info",
      incidentId: null,
      statusUrl: null,
    });
    expect(result.delivered).toBe(false);
    expect(result.reason).toBe("resend-delivery-error");
  });
});
