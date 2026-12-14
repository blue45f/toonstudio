import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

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
