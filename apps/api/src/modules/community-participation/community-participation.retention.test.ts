import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CommunityParticipationRetention } from "./community-participation.retention";
import { CommunityParticipationService } from "./community-participation.service";
import type { CommunityParticipationStore } from "./community-participation.store";

vi.mock("../../platform/database", () => ({ dbPool: { query: vi.fn() } }));
vi.mock("../../server/app-config", () => ({ isAdminUser: vi.fn().mockResolvedValue(false) }));

describe("참여 응답 보관 기간 정리", () => {
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("시작과 매시간 정리하고 실패 후에도 재시도하며 종료 때 예약을 해제한다", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
    const store: CommunityParticipationStore = {
      ready: vi.fn(), accept: vi.fn(), withdraw: vi.fn(), list: vi.fn(),
      expire: vi.fn().mockRejectedValueOnce(new Error("private payload detail")).mockResolvedValue(undefined),
    };
    const retention = new CommunityParticipationRetention(new CommunityParticipationService(store));
    retention.onModuleInit();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.expire).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("private payload detail");
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(store.expire).toHaveBeenCalledTimes(2);
    retention.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(store.expire).toHaveBeenCalledTimes(2);
  });
});
