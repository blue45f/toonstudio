import { describe, expect, it } from "vitest";

import { resolveIncidentAlertsConfig } from "./incident-alerts.config";

describe("resolveIncidentAlertsConfig", () => {
  it("기본값은 꺼짐이고 임계값·쿨다운 기본값을 쓴다", () => {
    const config = resolveIncidentAlertsConfig({});
    expect(config.enabled).toBe(false);
    expect(config.alertEmail).toBeNull();
    expect(config.resendApiKey).toBeUndefined();
    expect(config.failureThreshold).toBe(2);
    expect(config.alertCooldownMinutes).toBe(60);
    expect(config.probeTimeoutMs).toBe(5_000);
    expect(config.probeIntervalMs).toBe(60_000);
    expect(config.statusBaseUrl).toBe("http://localhost:5173");
  });

  it("환경변수를 읽고 공백·말미 슬래시를 정리한다", () => {
    const config = resolveIncidentAlertsConfig({
      INCIDENT_ALERTS_ENABLED: "true",
      INCIDENT_ALERT_EMAIL: " owner@example.com ",
      RESEND_API_KEY: "re_key",
      AUTH_EMAIL_FROM: "noreply@example.com",
      INCIDENT_ALERT_FAILURE_THRESHOLD: "3",
      INCIDENT_ALERT_COOLDOWN_MINUTES: "30",
      WEB_APP_BASE_URL: "https://example.com/",
    });
    expect(config.enabled).toBe(true);
    expect(config.alertEmail).toBe("owner@example.com");
    expect(config.resendApiKey).toBe("re_key");
    expect(config.resendFrom).toBe("noreply@example.com");
    expect(config.failureThreshold).toBe(3);
    expect(config.alertCooldownMinutes).toBe(30);
    expect(config.statusBaseUrl).toBe("https://example.com");
  });

  it("잘못된 숫자는 기본값으로 돌린다", () => {
    const config = resolveIncidentAlertsConfig({
      INCIDENT_ALERT_FAILURE_THRESHOLD: "0",
      INCIDENT_ALERT_COOLDOWN_MINUTES: "abc",
      INCIDENT_ALERT_PROBE_TIMEOUT_MS: "-1",
    });
    expect(config.failureThreshold).toBe(2);
    expect(config.alertCooldownMinutes).toBe(60);
    expect(config.probeTimeoutMs).toBe(5_000);
  });

  it("enabled가 true가 아니면 꺼짐이다", () => {
    expect(
      resolveIncidentAlertsConfig({ INCIDENT_ALERTS_ENABLED: "1" }).enabled,
    ).toBe(false);
    expect(
      resolveIncidentAlertsConfig({ INCIDENT_ALERTS_ENABLED: "true" }).enabled,
    ).toBe(true);
  });
});
