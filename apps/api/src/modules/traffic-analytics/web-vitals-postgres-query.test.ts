import { beforeEach, describe, expect, it, vi } from "vitest";

import { PostgresTrafficAnalyticsRepository } from "./traffic-analytics-postgres.repository";

const query = vi.hoisted(() => vi.fn());
vi.mock("../../platform/database", () => ({ dbPool: { query } }));

beforeEach(() => {
  query.mockReset().mockResolvedValue({ rows: [
    { path: "/discover", lcp_ms: 2_000, cls: "0.0500", inp_ms: null },
  ] });
});

describe("PostgreSQL CWV 기기 조회 경계", () => {
  it.each([undefined, "mobile", "desktop", "tablet"] as const)("%s 조건을 바인딩하고 CLS 숫자 변환을 보존한다", async (deviceType) => {
    const start = new Date("2026-12-07T00:00:00Z");
    const end = new Date("2026-12-14T00:00:00Z");
    const result = await new PostgresTrafficAnalyticsRepository().webVitalsSamples({ start, end, deviceType });
    expect(query).toHaveBeenCalledWith(expect.stringContaining("AND ($3::text IS NULL OR device_type = $3)"), [start, end, deviceType ?? null]);
    expect(result).toEqual([{ path: "/discover", lcpMs: 2_000, cls: 0.05, inpMs: null }]);
  });

  it("저장소 오류는 빈 성공으로 바꾸지 않는다", async () => {
    query.mockRejectedValue(new Error("database unavailable"));
    await expect(new PostgresTrafficAnalyticsRepository().webVitalsSamples({
      start: new Date(0), end: new Date(1), deviceType: "mobile",
    })).rejects.toThrow("database unavailable");
  });
});
