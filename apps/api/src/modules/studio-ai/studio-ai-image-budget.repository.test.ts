import { describe, expect, it, vi } from "vitest";

import {
  PostgresStudioAiImageBudgetStore,
  STUDIO_AI_IMAGE_BUDGET_LOCK_KEY,
  STUDIO_AI_IMAGE_LEDGER_TASK,
} from "./studio-ai-image-budget.repository";

describe("PostgresStudioAiImageBudgetStore", () => {
  it("원장 준비 여부와 오늘 이미지 장수를 한 질의로 읽고, 확정 거절은 세지 않으며 참조 이미지는 두 단위로 센다", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{ ledgerReady: true, userImages: "3", globalUnits: 41 }],
    });
    const store = new PostgresStudioAiImageBudgetStore({ query });

    await expect(store.todayUsage("user-1")).resolves.toEqual({ ledgerReady: true, userImages: 3, globalUnits: 41 });

    const [sql, values] = query.mock.calls[0] as [string, unknown[]];
    expect(values).toEqual(["user-1", "'image'", "image", ["@cf/black-forest-labs/flux-2-klein-4b"], 2]);
    expect(sql).toContain("CASE WHEN ledger.model = ANY($4::text[]) THEN $5::integer ELSE 1 END");
    expect(sql).toContain("constraint_record.conname = 'studio_ai_usage_task_check'");
    expect(sql).toContain("constraint_record.convalidated");
    expect(sql).toContain("ledger.task = $3");
    expect(sql).toContain("ledger.status NOT IN ('provider_rate_limited', 'content_filtered')");
    expect(sql).toContain("AT TIME ZONE 'UTC'");
  });

  it("행이 없거나 값이 이상하면 준비되지 않은 것으로 보고 장수를 0으로 읽는다", async () => {
    const store = new PostgresStudioAiImageBudgetStore({ query: vi.fn().mockResolvedValue({ rows: [] }) });
    await expect(store.todayUsage("user-1")).resolves.toEqual({ ledgerReady: false, userImages: 0, globalUnits: 0 });

    const weird = new PostgresStudioAiImageBudgetStore({
      query: vi.fn().mockResolvedValue({ rows: [{ ledgerReady: "yes", userImages: -1, globalUnits: "x" }] }),
    });
    await expect(weird.todayUsage("user-1")).resolves.toEqual({ ledgerReady: false, userImages: 0, globalUnits: 0 });
  });

  it("프롬프트 없이 작업·제공자·모델·상태·시각만 원장에 남긴다", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const store = new PostgresStudioAiImageBudgetStore({ query });
    const startedAt = new Date("2026-10-30T09:00:00.000Z");
    const finishedAt = new Date("2026-10-30T09:00:04.000Z");

    await store.record({
      userId: "user-1",
      provider: "cloudflare",
      model: "@cf/black-forest-labs/flux-1-schnell",
      attemptCount: 12,
      status: "success",
      startedAt,
      finishedAt,
    });

    const [sql, values] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("INSERT INTO studio_ai_usage_ledger");
    expect(sql).toContain("NULL, NULL, NULL");
    expect(values).toEqual([
      "user-1",
      STUDIO_AI_IMAGE_LEDGER_TASK,
      "cloudflare",
      "@cf/black-forest-labs/flux-1-schnell",
      9,
      "success",
      startedAt,
      finishedAt,
    ]);
  });

  it("advisory lock 트랜잭션 안에서 전역·사용자 예산을 검사하고 보수적 예약 행을 삽입한다", async () => {
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // pg_advisory_xact_lock
      .mockResolvedValueOnce({ rows: [{ ledgerReady: true, userImages: 1, globalUnits: 149 }] }) // IMAGE_BUDGET_SQL
      .mockResolvedValueOnce({ rows: [{ id: "88" }] }) // INSERT RETURNING id
      .mockResolvedValueOnce({ rows: [] }); // COMMIT
    const release = vi.fn();
    const store = new PostgresStudioAiImageBudgetStore({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue({ query: clientQuery, release }),
    });
    const startedAt = new Date("2026-10-30T09:00:00.000Z");

    await expect(store.reserve({
      userId: "user-1",
      provider: "cloudflare",
      model: "@cf/black-forest-labs/flux-1-schnell",
      requestUnits: 1,
      limits: { userDailyImages: 10, globalDailyImages: 150 },
      startedAt,
    })).resolves.toEqual({
      id: "88",
      decision: "allowed",
      usageBefore: { ledgerReady: true, userImages: 1, globalUnits: 149 },
    });

    expect(clientQuery.mock.calls[0]?.[0]).toBe("BEGIN");
    expect(clientQuery.mock.calls[1]).toEqual([
      "SELECT pg_catalog.pg_advisory_xact_lock($1)",
      [STUDIO_AI_IMAGE_BUDGET_LOCK_KEY],
    ]);
    expect(clientQuery.mock.calls[3]?.[0]).toContain("RETURNING id::text AS id");
    expect(clientQuery.mock.calls[3]?.[1]).toEqual([
      "user-1",
      STUDIO_AI_IMAGE_LEDGER_TASK,
      "cloudflare",
      "@cf/black-forest-labs/flux-1-schnell",
      1,
      "network_error",
      startedAt,
      startedAt,
    ]);
    expect(clientQuery.mock.calls[4]?.[0]).toBe("COMMIT");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("전역 상한을 넘기면 삽입 없이 종료하고, 오류 시 ROLLBACK 후 연결을 반환한다", async () => {
    const clientQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ ledgerReady: true, userImages: 0, globalUnits: 150 }] })
      .mockResolvedValueOnce({ rows: [] });
    const release = vi.fn();
    const store = new PostgresStudioAiImageBudgetStore({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue({ query: clientQuery, release }),
    });

    await expect(store.reserve({
      userId: "user-2",
      provider: "cloudflare",
      model: "@cf/black-forest-labs/flux-1-schnell",
      requestUnits: 1,
      limits: { userDailyImages: 10, globalDailyImages: 150 },
      startedAt: new Date("2026-10-30T09:00:00.000Z"),
    })).resolves.toEqual({
      id: null,
      decision: "global_limit",
      usageBefore: { ledgerReady: true, userImages: 0, globalUnits: 150 },
    });
    expect(clientQuery).toHaveBeenCalledTimes(4);
    expect(release).toHaveBeenCalledTimes(1);

    const failingClientQuery = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(new Error("lock error"))
      .mockResolvedValueOnce({ rows: [] });
    const failingRelease = vi.fn();
    const failingStore = new PostgresStudioAiImageBudgetStore({
      query: vi.fn(),
      connect: vi.fn().mockResolvedValue({ query: failingClientQuery, release: failingRelease }),
    });

    await expect(failingStore.reserve({
      userId: "user-2",
      provider: "cloudflare",
      model: "@cf/black-forest-labs/flux-1-schnell",
      requestUnits: 1,
      limits: { userDailyImages: 10, globalDailyImages: 150 },
      startedAt: new Date("2026-10-30T09:00:00.000Z"),
    })).rejects.toThrow("lock error");
    expect(failingClientQuery.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
    expect(failingRelease).toHaveBeenCalledTimes(1);
  });

  it("finalizeReservation과 releaseReservation은 예약 행을 갱신하거나 삭제한다", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });
    const store = new PostgresStudioAiImageBudgetStore({ query });
    const startedAt = new Date("2026-10-30T09:00:00.000Z");
    const finishedAt = new Date("2026-10-30T09:00:02.000Z");

    await store.finalizeReservation("88", {
      userId: "user-1",
      provider: "cloudflare",
      model: "@cf/black-forest-labs/flux-1-schnell",
      attemptCount: 2,
      status: "success",
      startedAt,
      finishedAt,
    });
    expect(query.mock.calls[0]?.[0]).toContain("UPDATE studio_ai_usage_ledger");
    expect(query.mock.calls[0]?.[1]).toEqual([
      "88",
      "user-1",
      "cloudflare",
      "@cf/black-forest-labs/flux-1-schnell",
      2,
      "success",
      finishedAt,
      STUDIO_AI_IMAGE_LEDGER_TASK,
    ]);

    await store.releaseReservation("88");
    expect(query.mock.calls[1]?.[0]).toContain("DELETE FROM studio_ai_usage_ledger");
    expect(query.mock.calls[1]?.[1]).toEqual(["88", STUDIO_AI_IMAGE_LEDGER_TASK]);
  });
});
