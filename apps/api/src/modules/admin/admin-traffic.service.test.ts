import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminTrafficService } from "./admin-traffic.service";
import type { TrafficAnalyticsRepository } from "../traffic-analytics/traffic-analytics.repository";

const admin = vi.hoisted(() => vi.fn());
vi.mock("./admin-types", () => ({ requireAdminUser: admin }));

function fixture() {
  const repository: TrafficAnalyticsRepository = {
    persistPageView: vi.fn(), persistHeartbeat: vi.fn(), persistShareEvent: vi.fn(), cleanup: vi.fn(),
    persistWebVitals: vi.fn(), webVitalsSamples: vi.fn(async () => []),
    overview: vi.fn(async () => ({ status: "live" })), pulse: vi.fn(async () => ({ activeVisitors: 3 })), checkHealth: vi.fn(async () => true),
  };
  return { repository, service: new AdminTrafficService(repository) };
}

beforeEach(() => { admin.mockReset().mockResolvedValue(undefined); });

describe("관리자 트래픽 저장소 권한 경계", () => {
  it("관리자 확인 이후 선택된 repository만 읽고 기간·응답을 유지한다", async () => {
    const { repository, service } = fixture();
    await expect(service.getOverview("admin", "8")).resolves.toEqual({ status: "live" });
    expect(admin).toHaveBeenCalledWith("admin");
    expect(repository.overview).toHaveBeenCalledWith(expect.objectContaining({ days: 7, bucketSeconds: 21600 }));
  });

  it("pulse 캐시가 있어도 권한을 다시 확인하고 권한 없으면 저장소를 호출하지 않는다", async () => {
    const { repository, service } = fixture();
    await service.getPulse("admin");
    await service.getPulse("admin");
    expect(repository.pulse).toHaveBeenCalledTimes(1);
    admin.mockRejectedValue(new Error("forbidden"));
    await expect(service.getPulse("member")).rejects.toThrow("forbidden");
    await expect(service.getOverview("member", "7")).rejects.toThrow("forbidden");
    expect(repository.pulse).toHaveBeenCalledTimes(1);
    expect(repository.overview).not.toHaveBeenCalled();
  });

  it("CWV 리포트는 현재·직전 기간을 나란히 읽어 회귀까지 판정한다", async () => {
    const { repository, service } = fixture();
    const good = Array.from({ length: 30 }, () => ({ path: "/", lcpMs: 2_000, cls: 0.05, inpMs: 150 }));
    const bad = Array.from({ length: 30 }, () => ({ path: "/", lcpMs: 4_500, cls: 0.05, inpMs: 150 }));
    vi.mocked(repository.webVitalsSamples)
      .mockResolvedValueOnce(bad)
      .mockResolvedValueOnce(good);
    const report = await service.getWebVitals("admin", "30");
    expect(admin).toHaveBeenCalledWith("admin");
    expect(repository.webVitalsSamples).toHaveBeenCalledTimes(2);
    expect(report.status).toBe("regressed");
    expect(report.windowDays).toBe(30);
    expect(report.deviceType).toBe("all");
    expect(report.alerts[0]).toMatchObject({ metric: "LCP", severity: "critical" });

    admin.mockRejectedValue(new Error("forbidden"));
    await expect(service.getWebVitals("member", "30")).rejects.toThrow("forbidden");
    expect(repository.webVitalsSamples).toHaveBeenCalledTimes(2);
  });

  it("선택 저장소의 장애를 비어 있는 PostgreSQL 결과로 바꾸지 않는다", async () => {
    const { repository, service } = fixture();
    vi.mocked(repository.overview).mockRejectedValue(new Error("unavailable"));
    await expect(service.getOverview("admin", "1")).rejects.toThrow("unavailable");
  });

  it("모바일 비교는 같은 기기와 연속된 동일 길이 기간만 조회한다", async () => {
    const { repository, service } = fixture();
    const report = await service.getWebVitals("admin", "7", "mobile");
    const [current, previous] = vi.mocked(repository.webVitalsSamples).mock.calls.map(([query]) => query);
    expect(current).toBeDefined();
    expect(previous).toBeDefined();
    if (!current || !previous) throw new Error("비교 기간 조회가 누락됐어요.");
    expect(current.deviceType).toBe("mobile");
    expect(previous.deviceType).toBe("mobile");
    expect(previous.end).toEqual(current.start);
    expect(current.end.getTime() - current.start.getTime()).toBe(7 * 86_400_000);
    expect(previous.end.getTime() - previous.start.getTime()).toBe(7 * 86_400_000);
    expect(report).toMatchObject({ deviceType: "mobile", windowDays: 7, status: "insufficient-data" });
    const unavailable = fixture();
    vi.mocked(unavailable.repository.webVitalsSamples).mockRejectedValue(new Error("unavailable"));
    await expect(unavailable.service.getWebVitals("admin", "7", "mobile")).rejects.toThrow("unavailable");
  });
});

describe("관리자 트래픽 서버 TTL 캐시·singleflight·쿨다운·권한 선검증", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("개요(overview)는 기간(days)별로 10분간 캐시하고 만료 후 다시 조회한다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T00:00:00.000Z"));
    const { repository, service } = fixture();
    vi.mocked(repository.overview)
      .mockResolvedValueOnce({ status: "live", rangeDays: 7, seq: 1 })
      .mockResolvedValueOnce({ status: "live", rangeDays: 30, seq: 2 })
      .mockResolvedValueOnce({ status: "live", rangeDays: 7, seq: 3 });

    await expect(service.getOverview("admin", "7")).resolves.toEqual({ status: "live", rangeDays: 7, seq: 1 });
    // 정규화된 동일 기간("8" -> 7)과 반복 조회는 캐시에서 반환한다.
    await expect(service.getOverview("admin", "8")).resolves.toEqual({ status: "live", rangeDays: 7, seq: 1 });
    expect(repository.overview).toHaveBeenCalledTimes(1);

    // 다른 기간(30일)은 별도 캐시 키로 격리된다.
    await expect(service.getOverview("admin", "30")).resolves.toEqual({ status: "live", rangeDays: 30, seq: 2 });
    expect(repository.overview).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(10 * 60_000 - 1);
    await expect(service.getOverview("admin", "7")).resolves.toEqual({ status: "live", rangeDays: 7, seq: 1 });
    expect(repository.overview).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    await expect(service.getOverview("admin", "7")).resolves.toEqual({ status: "live", rangeDays: 7, seq: 3 });
    expect(repository.overview).toHaveBeenCalledTimes(3);
  });

  it("캐시가 채워져 있어도 항상 requireAdminUser를 먼저 확인한다", async () => {
    const { repository, service } = fixture();
    await service.getOverview("admin", "7");
    await service.getWebVitals("admin", "7", "mobile");
    await service.getPulse("admin");

    admin.mockRejectedValue(new Error("forbidden"));
    await expect(service.getOverview("member", "7")).rejects.toThrow("forbidden");
    await expect(service.getOverview("member", "7", true)).rejects.toThrow("forbidden");
    await expect(service.getWebVitals("member", "7", "mobile")).rejects.toThrow("forbidden");
    await expect(service.getPulse("member")).rejects.toThrow("forbidden");

    expect(repository.overview).toHaveBeenCalledTimes(1);
    expect(repository.webVitalsSamples).toHaveBeenCalledTimes(2);
    expect(repository.pulse).toHaveBeenCalledTimes(1);
  });

  it("동시 요청은 overview·webVitals·pulse 모두 singleflight로 1회만 실행한다", async () => {
    const { repository, service } = fixture();
    let resolveOverview!: (value: Record<string, unknown>) => void;
    vi.mocked(repository.overview).mockImplementation(
      () => new Promise((resolve) => { resolveOverview = resolve; }),
    );
    const resolveSamples: Array<(value: []) => void> = [];
    vi.mocked(repository.webVitalsSamples).mockImplementation(
      () => new Promise((resolve) => { resolveSamples.push(resolve); }),
    );
    let resolvePulse!: (value: Record<string, unknown>) => void;
    vi.mocked(repository.pulse).mockImplementation(
      () => new Promise((resolve) => { resolvePulse = resolve; }),
    );

    const overviewP1 = service.getOverview("admin", "7");
    const overviewP2 = service.getOverview("admin", "7");
    const overviewForceWhileInFlight = service.getOverview("admin", "7", true);
    const vitalsP1 = service.getWebVitals("admin", "7", "mobile");
    const vitalsP2 = service.getWebVitals("admin", "7", "mobile");
    const pulseP1 = service.getPulse("admin");
    const pulseP2 = service.getPulse("admin");

    await vi.waitFor(() => {
      expect(repository.overview).toHaveBeenCalledTimes(1);
      expect(repository.webVitalsSamples).toHaveBeenCalledTimes(2);
      expect(repository.pulse).toHaveBeenCalledTimes(1);
    });

    resolveOverview({ status: "live" });
    resolveSamples.forEach((finish) => finish([]));
    resolvePulse({ activeVisitors: 5 });

    await expect(Promise.all([overviewP1, overviewP2, overviewForceWhileInFlight])).resolves.toEqual([
      { status: "live" }, { status: "live" }, { status: "live" },
    ]);
    await expect(Promise.all([vitalsP1, vitalsP2])).resolves.toHaveLength(2);
    await expect(Promise.all([pulseP1, pulseP2])).resolves.toEqual([
      { activeVisitors: 5 }, { activeVisitors: 5 },
    ]);
  });

  it("수동 새로고침(forceRefresh)은 60초 쿨다운 내에서는 캐시를 반환하고 이후 재조회한다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T00:00:00.000Z"));
    const { repository, service } = fixture();
    vi.mocked(repository.overview)
      .mockResolvedValueOnce({ version: 1 })
      .mockResolvedValueOnce({ version: 2 });

    await expect(service.getOverview("admin", "7")).resolves.toEqual({ version: 1 });
    expect(repository.overview).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(59_999);
    await expect(service.getOverview("admin", "7", true)).resolves.toEqual({ version: 1 });
    expect(repository.overview).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await expect(service.getOverview("admin", "7", true)).resolves.toEqual({ version: 2 });
    expect(repository.overview).toHaveBeenCalledTimes(2);

    // 방금 새로고침한 직후 다시 강제 새로고침하면 새 60초 쿨다운이 적용된다.
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(service.getOverview("admin", "7", true)).resolves.toEqual({ version: 2 });
    expect(repository.overview).toHaveBeenCalledTimes(2);
  });

  it("Web Vitals는 (days, deviceType)별로 5분 캐시하고 pulse는 15초 캐시한다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T00:00:00.000Z"));
    const { repository, service } = fixture();

    await service.getWebVitals("admin", "7", undefined);
    await service.getWebVitals("admin", "7", undefined);
    expect(repository.webVitalsSamples).toHaveBeenCalledTimes(2);

    await service.getWebVitals("admin", "7", "mobile");
    await service.getWebVitals("admin", "30", "mobile");
    expect(repository.webVitalsSamples).toHaveBeenCalledTimes(6);

    await vi.advanceTimersByTimeAsync(5 * 60_000 - 1);
    await service.getWebVitals("admin", "7", "mobile");
    expect(repository.webVitalsSamples).toHaveBeenCalledTimes(6);

    await vi.advanceTimersByTimeAsync(1);
    await service.getWebVitals("admin", "7", "mobile");
    expect(repository.webVitalsSamples).toHaveBeenCalledTimes(8);

    await service.getPulse("admin");
    await vi.advanceTimersByTimeAsync(14_999);
    await service.getPulse("admin");
    expect(repository.pulse).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await service.getPulse("admin");
    expect(repository.pulse).toHaveBeenCalledTimes(2);
  });

  it("저장소 오류는 캐시하지 않고 다음 요청에서 즉시 재시도한다", async () => {
    const { repository, service } = fixture();
    vi.mocked(repository.overview)
      .mockRejectedValueOnce(new Error("d1 overview down"))
      .mockResolvedValueOnce({ status: "live" });
    vi.mocked(repository.webVitalsSamples)
      .mockRejectedValueOnce(new Error("d1 vitals down"))
      .mockResolvedValue([]);
    vi.mocked(repository.pulse)
      .mockRejectedValueOnce(new Error("d1 pulse down"))
      .mockResolvedValueOnce({ activeVisitors: 1 });

    await expect(service.getOverview("admin", "7")).rejects.toThrow("d1 overview down");
    await expect(service.getOverview("admin", "7")).resolves.toEqual({ status: "live" });
    expect(repository.overview).toHaveBeenCalledTimes(2);

    await expect(service.getWebVitals("admin", "7", "desktop")).rejects.toThrow("d1 vitals down");
    await expect(service.getWebVitals("admin", "7", "desktop")).resolves.toMatchObject({ deviceType: "desktop" });
    expect(repository.webVitalsSamples).toHaveBeenCalledTimes(4);

    await expect(service.getPulse("admin")).rejects.toThrow("d1 pulse down");
    await expect(service.getPulse("admin")).resolves.toEqual({ activeVisitors: 1 });
    expect(repository.pulse).toHaveBeenCalledTimes(2);
  });
});
