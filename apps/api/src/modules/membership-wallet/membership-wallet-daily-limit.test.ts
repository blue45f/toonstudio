import type { PoolClient } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { enforceStudioGenerationDailyLimit } from "./membership-wallet-daily-limit";

function database(used = "7") {
  const query = vi.fn(async () => ({ rows: [{ used }] }));
  return { query, client: { query } as unknown as Pick<PoolClient, "query"> };
}

afterEach(() => vi.useRealTimers());

describe("Studio 생성 일일 한도", () => {
  it("마켓 구매와 보상 포인트, 미설정 한도는 예약 집계를 수행하지 않는다", async () => {
    const { query, client } = database();
    await enforceStudioGenerationDailyLimit(client, { asset: "studio_credit", featureKey: "market.purchase", dailyLimit: 10 }, "account", 50);
    await enforceStudioGenerationDailyLimit(client, { asset: "reward_point", dailyLimit: 10 }, "account", 50);
    await enforceStudioGenerationDailyLimit(client, { asset: "studio_credit" }, "account", 50);
    expect(query).not.toHaveBeenCalled();
  });

  it("KST 기준 하루에 생성 예약 및 캡처만 집계하고 환불과 마켓 구매를 제외한다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-02T16:00:00.000Z"));
    const { query, client } = database();
    await expect(enforceStudioGenerationDailyLimit(client, { asset: "studio_credit", dailyLimit: 10 }, "account", 3)).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("AND \"featureKey\" IS DISTINCT FROM 'market.purchase'"),
      ["account", new Date("2027-01-02T15:00:00.000Z"), new Date("2027-01-03T15:00:00.000Z")],
    );
    const sql = (query.mock.calls[0] as unknown[])[0];
    expect(sql).toContain('WHEN status = \'reserved\' THEN "requestedAmount"');
    expect(sql).toContain('WHEN status = \'captured\' THEN "capturedAmount"');
    expect(sql).toContain("refund_entry.\"entryType\" = 'refund'");
  });

  it("한도 초과 시 남은 양과 다음 초기화 시각을 기존 오류에 담는다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-02T16:00:00.000Z"));
    const { client } = database();
    await expect(enforceStudioGenerationDailyLimit(client, { asset: "studio_credit", dailyLimit: 10 }, "account", 4))
      .rejects.toMatchObject({
        status: 409,
        response: { code: "studio_credit_daily_limit_exceeded", dailyLimit: 10, used: 7, requested: 4, remaining: 3, nextResetAt: "2027-01-03T15:00:00.000Z" },
      });
  });
});
