import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock("../../platform/database", () => ({ dbPool: { query: mocks.query } }));

async function loadSubject() {
  return import("./community-schema");
}

const readyResult = { rows: [{ ready: true }] };
const incompleteResult = { rows: [{ ready: false }] };

describe("창작 커뮤니티 스키마의 읽기 전용 준비 상태 확인", () => {
  beforeEach(() => {
    mocks.query.mockReset();
    vi.resetModules();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const [statement] of mocks.query.mock.calls) {
      expect(String(statement)).toMatch(/^\s*WITH\b/u);
      expect(String(statement)).not.toMatch(/\b(?:CREATE|ALTER|DROP|INSERT|UPDATE|DELETE)\b/iu);
    }
  });

  it("현재 스키마의 준비 상태를 확인하고 성공한 결과만 공유한다", async () => {
    mocks.query.mockResolvedValueOnce(readyResult);
    const {
      ensureCreatorCommunitySchema,
      ensureCreatorCommunitySchemaForCapability,
      requireCreatorCommunitySchema,
    } = await loadSubject();

    await expect(ensureCreatorCommunitySchema()).resolves.toBe(true);
    await expect(ensureCreatorCommunitySchemaForCapability("creator.community")).resolves.toBe(true);
    await expect(requireCreatorCommunitySchema("creator.community")).resolves.toBeUndefined();

    expect(mocks.query).toHaveBeenCalledOnce();
    const verificationSql = String(mocks.query.mock.calls[0]?.[0]);
    expect(verificationSql).toContain('FROM "creator_work"');
    expect(verificationSql).toContain('FROM "creator_work_revision"');
    expect(verificationSql).toContain('"showcaseEnabled"');
    expect(verificationSql).toContain("normalized_check_constraints");
    expect(verificationSql).toContain("creator_work_revision_positive_check");
    expect(verificationSql).toContain("creator_work_revision_restored_from_positive_check");
    expect(verificationSql).toContain("creator_work_revision_snapshot_object_check");
    expect(verificationSql).toContain("constraint_row.contype = 'p'");
    expect(verificationSql).toContain("constraint_row.contype = 'f'");
    expect(verificationSql).not.toContain("creator_work_series_idx");
    expect(verificationSql).not.toContain("creator_work_challenge_idx");
    expect(verificationSql).not.toContain("creator_series_user_idx");
    expect(verificationSql).toContain("WHERE NOT EXISTS");
    expect(verificationSql).toContain('work_revision."revision" = work."revision"');
  });

  it.each([
    { label: "revision 제약이나 기준 스냅샷이 부족한", result: incompleteResult },
    { label: "검증 결과 행이 없는", result: { rows: [] } },
    { label: "명시적인 준비 완료 결과가 없는", result: { rows: [{}] } },
  ])("$label DB는 자동 복구 없이 미준비로 판정한다", async ({ result }) => {
    mocks.query.mockResolvedValueOnce(result);
    const { ensureCreatorCommunitySchemaForCapability } = await loadSubject();

    await expect(ensureCreatorCommunitySchemaForCapability("creator.community")).resolves.toBe(false);
    expect(mocks.query).toHaveBeenCalledOnce();
  });

  it.each([
    ["테이블", "42P01"],
    ["컬럼", "42703"],
  ])("%s이 없으면 DDL을 실행하지 않고 SCHEMA_NOT_READY로 요청을 거절한다", async (_label, code) => {
    mocks.query.mockRejectedValueOnce(Object.assign(new Error("schema shape is incomplete"), { code }));
    const { requireCreatorCommunitySchema } = await loadSubject();

    await expect(requireCreatorCommunitySchema("creator.community")).rejects.toMatchObject({
      response: {
        statusCode: 503,
        code: "SCHEMA_NOT_READY",
        capability: "creator.community",
      },
    });
    expect(mocks.query).toHaveBeenCalledOnce();
  });

  it("revision 무결성이 확인되지 않은 DB도 SCHEMA_NOT_READY로 거절한다", async () => {
    mocks.query.mockResolvedValueOnce(incompleteResult);
    const { requireCreatorCommunitySchema } = await loadSubject();

    await expect(requireCreatorCommunitySchema("creator.community")).rejects.toMatchObject({
      response: { code: "SCHEMA_NOT_READY" },
    });
    expect(mocks.query).toHaveBeenCalledOnce();
  });

  it("외부 마이그레이션 이후에는 다시 조회하고 준비 완료를 캐시한다", async () => {
    mocks.query
      .mockResolvedValueOnce(incompleteResult)
      .mockResolvedValueOnce(readyResult);
    const { ensureCreatorCommunitySchema } = await loadSubject();

    await expect(ensureCreatorCommunitySchema()).resolves.toBe(false);
    await expect(ensureCreatorCommunitySchema()).resolves.toBe(true);
    await expect(ensureCreatorCommunitySchema()).resolves.toBe(true);
    expect(mocks.query).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["연결", "ECONNREFUSED"],
    ["읽기 권한", "42501"],
  ])("%s 장애는 DB 장애로 알리고 재시도 간격 이후 읽기 전용으로 회복한다", async (_label, code) => {
    vi.useFakeTimers();
    mocks.query
      .mockRejectedValueOnce(Object.assign(new Error("verification unavailable"), { code }))
      .mockResolvedValueOnce(readyResult);
    const { requireCreatorCommunitySchema } = await loadSubject();

    await expect(requireCreatorCommunitySchema("creator.community")).rejects.toMatchObject({
      response: { code: "DATABASE_UNAVAILABLE", retryAfterSeconds: 30 },
    });
    await vi.advanceTimersByTimeAsync(1_001);
    await expect(requireCreatorCommunitySchema("creator.community")).rejects.toMatchObject({
      response: { code: "DATABASE_UNAVAILABLE", retryAfterSeconds: 29 },
    });
    expect(mocks.query).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(29_000);
    await expect(requireCreatorCommunitySchema("creator.community")).resolves.toBeUndefined();
    await expect(requireCreatorCommunitySchema("creator.community")).resolves.toBeUndefined();
    expect(mocks.query).toHaveBeenCalledTimes(2);
  });

  it("동시에 시작한 확인 요청은 한 번의 조회를 공유한다", async () => {
    let resolveVerification: ((value: typeof readyResult) => void) | undefined;
    mocks.query.mockImplementationOnce(
      () => new Promise<typeof readyResult>((resolve) => {
        resolveVerification = resolve;
      }),
    );
    const { ensureCreatorCommunitySchema } = await loadSubject();

    const first = ensureCreatorCommunitySchema();
    const second = ensureCreatorCommunitySchema();
    resolveVerification?.(readyResult);

    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    expect(mocks.query).toHaveBeenCalledOnce();
  });

  it("동시 확인이 실패해도 다음 요청은 완료되지 않은 Promise를 재사용하지 않는다", async () => {
    let resolveVerification: ((value: typeof incompleteResult) => void) | undefined;
    mocks.query
      .mockImplementationOnce(() => new Promise<typeof incompleteResult>((resolve) => {
        resolveVerification = resolve;
      }))
      .mockResolvedValueOnce(readyResult);
    const { ensureCreatorCommunitySchema } = await loadSubject();

    const first = ensureCreatorCommunitySchema();
    const second = ensureCreatorCommunitySchema();
    resolveVerification?.(incompleteResult);

    await expect(Promise.all([first, second])).resolves.toEqual([false, false]);
    await expect(ensureCreatorCommunitySchema()).resolves.toBe(true);
    expect(mocks.query).toHaveBeenCalledTimes(2);
  });
});
