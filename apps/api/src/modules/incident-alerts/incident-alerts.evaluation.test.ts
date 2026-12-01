import { describe, expect, it } from "vitest";

import {
  computeUptime,
  evaluateProbe,
  isAlertDue,
} from "./incident-alerts.evaluation";

describe("evaluateProbe", () => {
  it("전부 정상이면 ok이고 심각도가 없다", () => {
    const result = evaluateProbe({
      ready: true,
      capabilities: { publicCatalog: "available", authSession: "available" },
      checkedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(result.status).toBe("ok");
    expect(result.severity).toBeNull();
    expect(result.failedCapabilities).toEqual([]);
  });

  it("ready가 false면 down·critical이다", () => {
    const result = evaluateProbe({
      ready: false,
      capabilities: { publicCatalog: "available" },
      checkedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(result.status).toBe("down");
    expect(result.severity).toBe("critical");
  });

  it("프로브 자체가 실패하면 down·critical이다", () => {
    const result = evaluateProbe({
      ready: true,
      capabilities: {},
      checkedAt: "2026-12-01T00:00:00.000Z",
      error: "probe-timeout",
    });
    expect(result.status).toBe("down");
    expect(result.severity).toBe("critical");
    expect(result.summary).toContain("probe-timeout");
  });

  it("unavailable capability가 있으면 degraded·major이고 이름을 모은다", () => {
    const result = evaluateProbe({
      ready: true,
      capabilities: {
        publicCatalog: "available",
        communityWrite: "unavailable",
        studioCloudSave: "unavailable",
      },
      checkedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(result.status).toBe("degraded");
    expect(result.severity).toBe("major");
    expect(result.failedCapabilities).toEqual([
      "communityWrite",
      "studioCloudSave",
    ]);
  });

  it("degraded만 있으면 degraded·minor이다", () => {
    const result = evaluateProbe({
      ready: true,
      capabilities: { serverAi: "degraded" },
      checkedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(result.status).toBe("degraded");
    expect(result.severity).toBe("minor");
    expect(result.degradedCapabilities).toEqual(["serverAi"]);
  });
});

describe("computeUptime", () => {
  it("기록이 없으면 null이다", () => {
    const result = computeUptime([], Date.parse("2026-12-01T00:00:00Z"), 86_400_000);
    expect(result.uptimePercent).toBeNull();
    expect(result.totalChecks).toBe(0);
  });

  it("실패 비율로 가동률을 계산하고 창 밖 기록은 빼다", () => {
    const now = Date.parse("2026-12-01T12:00:00Z");
    const result = computeUptime(
      [
        { atMs: now - 60_000, ok: true },
        { atMs: now - 120_000, ok: true },
        { atMs: now - 180_000, ok: false },
        { atMs: now - 240_000, ok: true },
        // 창(1시간) 밖 기록은 제외한다.
        { atMs: now - 2 * 3_600_000, ok: false },
      ],
      now,
      3_600_000,
    );
    expect(result.totalChecks).toBe(4);
    expect(result.failedChecks).toBe(1);
    expect(result.uptimePercent).toBe(75);
    expect(result.windowMinutes).toBe(60);
  });
});

describe("isAlertDue", () => {
  it("보낸 적이 없으면 보낸다", () => {
    expect(isAlertDue(null, 60, 1_000_000)).toBe(true);
  });

  it("쿨다운 안이면 보내지 않는다", () => {
    expect(isAlertDue(1_000_000, 60, 1_000_000 + 30 * 60_000)).toBe(false);
  });

  it("쿨다운이 지나면 보낸다", () => {
    expect(isAlertDue(1_000_000, 60, 1_000_000 + 61 * 60_000)).toBe(true);
  });
});
