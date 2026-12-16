import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminTrafficController } from "./admin-traffic.controller";
import { AdminTrafficService } from "./admin-traffic.service";
import type { TrafficAnalyticsRepository } from "../traffic-analytics/traffic-analytics.repository";

vi.mock("./admin-types", () => ({ requireAdminUser: vi.fn() }));

function fixture() {
  const repository: TrafficAnalyticsRepository = {
    persistPageView: vi.fn(), persistHeartbeat: vi.fn(), persistShareEvent: vi.fn(),
    persistWebVitals: vi.fn(), cleanup: vi.fn(), checkHealth: vi.fn(async () => true),
    overview: vi.fn(async () => ({})), pulse: vi.fn(async () => ({})),
    webVitalsSamples: vi.fn(async () => []),
  };
  return { repository, controller: new AdminTrafficController(new AdminTrafficService(repository)) };
}

describe("관리자 CWV 기기 입력 경계", () => {
  it.each([undefined, "all", "mobile", "desktop", "tablet"])("유효한 기기 %s를 같은 기간 비교에 전달한다", async (deviceType) => {
    const { controller, repository } = fixture();
    const report = await controller.getWebVitals("admin", "7", deviceType);
    const expected = deviceType === "all" ? undefined : deviceType;
    expect(report.deviceType).toBe(expected ?? "all");
    expect(repository.webVitalsSamples).toHaveBeenCalledTimes(2);
    for (const [query] of vi.mocked(repository.webVitalsSamples).mock.calls) {
      expect(query.deviceType).toBe(expected);
    }
  });

  it.each(["", "phone", "Mobile", " mobile ", null, ["mobile", "desktop"], {}].map((deviceType) => ({ deviceType })))("잘못된 기기 입력 $deviceType은 조회 전에 거부한다", async ({ deviceType }) => {
    const { controller, repository } = fixture();
    await expect(controller.getWebVitals("admin", "7", deviceType)).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.webVitalsSamples).not.toHaveBeenCalled();
  });

  it("로그인이 없으면 기기와 관계없이 조회하지 않는다", async () => {
    const { controller, repository } = fixture();
    await expect(controller.getWebVitals(undefined, "7", "mobile")).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.webVitalsSamples).not.toHaveBeenCalled();
  });
});

describe("관리자 트래픽 개요·실시간 컨트롤러 입력 경계", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("로그인이 없으면 overview와 pulse를 조회하지 않는다", async () => {
    const { controller, repository } = fixture();
    await expect(controller.getOverview(undefined, "7", "1")).rejects.toBeInstanceOf(ForbiddenException);
    await expect(controller.getPulse(undefined)).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.overview).not.toHaveBeenCalled();
    expect(repository.pulse).not.toHaveBeenCalled();
  });

  it("refresh=1/true는 쿨다운 이후 캐시를 우회하고 그 외 값은 캐시를 유지한다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-16T00:00:00.000Z"));
    const { controller, repository } = fixture();
    vi.mocked(repository.overview)
      .mockResolvedValueOnce({ seq: 1 })
      .mockResolvedValueOnce({ seq: 2 })
      .mockResolvedValueOnce({ seq: 3 });

    await expect(controller.getOverview("admin", "7")).resolves.toEqual({ seq: 1 });
    await vi.advanceTimersByTimeAsync(60_000);

    // refresh=0, false, undefined는 캐시를 그대로 사용한다.
    await expect(controller.getOverview("admin", "7", "0")).resolves.toEqual({ seq: 1 });
    await expect(controller.getOverview("admin", "7", "false")).resolves.toEqual({ seq: 1 });
    expect(repository.overview).toHaveBeenCalledTimes(1);

    // refresh=1 은 60초 쿨다운 이후 즉시 재조회한다.
    await expect(controller.getOverview("admin", "7", "1")).resolves.toEqual({ seq: 2 });
    expect(repository.overview).toHaveBeenCalledTimes(2);

    // 쿨다운 내에서는 refresh=1도 캐시를 반환한다.
    await expect(controller.getOverview("admin", "7", "1")).resolves.toEqual({ seq: 2 });
    expect(repository.overview).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(60_000);
    await expect(controller.getOverview("admin", "7", "true")).resolves.toEqual({ seq: 3 });
    expect(repository.overview).toHaveBeenCalledTimes(3);
  });
});
