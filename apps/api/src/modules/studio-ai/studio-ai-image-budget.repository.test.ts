import { describe, expect, it, vi } from "vitest";

import { PostgresStudioAiImageBudgetStore, STUDIO_AI_IMAGE_LEDGER_TASK } from "./studio-ai-image-budget.repository";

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
});
