import { randomUUID } from "node:crypto";

import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminModerationService } from "./admin-moderation.service";

interface Statement {
  sql: string;
  args: unknown[];
}

const boundary = vi.hoisted(() => ({
  execute: vi.fn<(input: Statement | string) => Promise<{ rows: Record<string, unknown>[]; rowsAffected: number }>>(),
  requireAdmin: vi.fn<{ (id: string): Promise<{ id: string }> }>(),
  audit: vi.fn(),
  deleteFanPost: vi.fn(),
  ensureCommunityTables: vi.fn().mockResolvedValue(undefined),
  dbUpdateReturning: vi.fn(),
}));

vi.mock("../../platform/database", () => ({
  dbClient: { execute: boundary.execute },
  db: {
    update: () => ({
      set: () => ({
        where: () => ({
          returning: boundary.dbUpdateReturning,
        }),
      }),
    }),
  },
  fanPosts: { id: "fan_post.id" },
  reviews: { id: "review.id" },
  feedbackPosts: { id: "feedback_post.id" },
  creatorWorks: { id: "creator_work.id" },
  creatorWorkComments: { id: "creator_work_comment.id" },
}));
vi.mock("../../server/community", () => ({
  deleteFanPost: boundary.deleteFanPost,
  ensureCommunityTables: boundary.ensureCommunityTables,
}));
vi.mock("./admin-types", () => ({
  requireAdminUser: boundary.requireAdmin,
  ensureAdminSchema: vi.fn().mockResolvedValue(undefined),
  logAuditAction: boundary.audit,
}));

const service = new AdminModerationService();
const cases = [
  {
    type: "콘텐츠 신고",
    id: "report-1",
    table: "admin_content_reports",
    keyArgs: ["report-1"],
    predicate: "status = 'pending'",
    ownerColumn: "resolvedBy",
    timeColumn: "resolvedAt",
    auditAction: "CONTENT_REPORT_RESOLVE",
    actualKey: "id = 'report-1'",
    initialStatus: "pending",
  },
  {
    type: "게시글 신고",
    id: "fanpost:post-1:reporter-1",
    table: "fan_post_report",
    keyArgs: ["post-1", "reporter-1"],
    predicate: "status = 'pending'",
    ownerColumn: "resolvedBy",
    timeColumn: "resolvedAt",
    auditAction: "FAN_POST_REPORT_RESOLVE",
    actualKey: "\"postId\" = 'post-1' AND \"userId\" = 'reporter-1'",
    initialStatus: "pending",
  },
  {
    type: "신규 메시지 신고",
    id: "message:message-open",
    table: "member_message_report",
    keyArgs: ["message-open"],
    predicate: "status IN ('open', 'reviewing')",
    ownerColumn: "reviewedBy",
    timeColumn: "reviewedAt",
    auditAction: "MESSAGE_REPORT_RESOLVE",
    actualKey: "id = 'message-open'",
    initialStatus: "open",
  },
  {
    type: "검토 중 메시지 신고",
    id: "message:message-reviewing",
    table: "member_message_report",
    keyArgs: ["message-reviewing"],
    predicate: "status IN ('open', 'reviewing')",
    ownerColumn: "reviewedBy",
    timeColumn: "reviewedAt",
    auditAction: "MESSAGE_REPORT_RESOLVE",
    actualKey: "id = 'message-reviewing'",
    initialStatus: "reviewing",
  },
] as const;

beforeEach(() => {
  boundary.execute.mockReset();
  boundary.audit.mockReset();
  boundary.deleteFanPost.mockReset();
  boundary.dbUpdateReturning.mockReset();
  boundary.requireAdmin.mockReset().mockImplementation(async (id) => ({ id }));
});

describe("신고 처리 요청", () => {
  it.each(cases)("대기 중인 $type 즉시 처리와 감사 기록을 유지한다", async (sample) => {
    boundary.execute.mockResolvedValueOnce({ rows: [], rowsAffected: 1 });
    await expect(service.resolveContentReport("admin-a", sample.id, "resolve", "  검토 메모  ")).resolves.toEqual({
      ok: true, reportId: sample.id, status: "resolved",
    });
    expect(boundary.execute).toHaveBeenCalledExactlyOnceWith({
      sql: expect.stringMatching(/UPDATE[\s\S]+AND status/u),
      args: ["resolved", "admin-a", "검토 메모", ...sample.keyArgs],
    });
    expect(boundary.execute.mock.calls[0]?.[0]).toMatchObject({
      sql: expect.stringContaining(sample.predicate),
    });
    expect(boundary.audit).toHaveBeenCalledOnce();
    expect(boundary.audit.mock.calls[0]?.[1]).toBe(sample.auditAction);
  });

  it.each(cases)("이미 처리된 $type 재요청을 거부하고 감사 기록을 추가하지 않는다", async (sample) => {
    boundary.execute
      .mockResolvedValueOnce({ rows: [], rowsAffected: 0 })
      .mockResolvedValueOnce({ rows: [{ exists: 1 }], rowsAffected: 1 });
    await expect(service.resolveContentReport("admin-a", sample.id, "dismiss")).rejects.toThrow(ConflictException);
    expect(boundary.execute).toHaveBeenNthCalledWith(2, {
      sql: expect.stringContaining("SELECT 1 FROM"),
      args: [...sample.keyArgs],
    });
    expect(boundary.audit).not.toHaveBeenCalled();
  });

  it("대상이 존재하지 않으면 입력 오류로 반환한다", async () => {
    boundary.execute.mockResolvedValue({ rows: [], rowsAffected: 0 });
    await expect(service.resolveContentReport("admin-a", "message:missing", "dismiss")).rejects.toThrow(BadRequestException);
    expect(boundary.audit).not.toHaveBeenCalled();
  });

  it("관리자 검증이 완료되기 전에 DB에 기록하지 않는다", async () => {
    boundary.requireAdmin.mockRejectedValueOnce(new ForbiddenException());
    await expect(service.resolveContentReport("reader", "report-1", "resolve")).rejects.toThrow(ForbiddenException);
    expect(boundary.execute).not.toHaveBeenCalled();
  });
});

describe("모더레이션 감사 로그 및 금칙어 장애 전파", () => {
  it("게시글 삭제·첨부 초기화·숨김 전환 시 모두 감사 로그를 남긴다", async () => {
    boundary.deleteFanPost.mockResolvedValueOnce({ deleted: true });
    await service.deleteCommunityPost("admin-a", "post-9");
    expect(boundary.audit).toHaveBeenCalledWith("admin-a", "COMMUNITY_POST_DELETE", "fan_post", "post-9", {});

    boundary.dbUpdateReturning.mockResolvedValueOnce([{ id: "post-9" }]);
    await service.clearCommunityPostAttachments("admin-a", "post-9");
    expect(boundary.audit).toHaveBeenCalledWith("admin-a", "COMMUNITY_POST_ATTACHMENTS_CLEAR", "fan_post", "post-9", {});

    boundary.dbUpdateReturning.mockResolvedValueOnce([{ id: "rev-1" }]);
    await service.setContentVisibility("admin-a", "review", "rev-1", true);
    expect(boundary.audit).toHaveBeenCalledWith("admin-a", "CONTENT_VISIBILITY_CHANGE", "review", "rev-1", { hidden: true });
  });

  it("금칙어 조회/추가 중 DB 장애가 발생하면 빈 목록이나 400으로 위장하지 않고 그대로 전파한다", async () => {
    const dbFailure = new Error("connection terminated unexpectedly");
    boundary.execute.mockRejectedValueOnce(dbFailure);
    await expect(service.getBannedWords("admin-a")).rejects.toThrow(dbFailure);

    boundary.execute.mockRejectedValueOnce(dbFailure);
    await expect(service.addBannedWord("admin-a", "금칙어")).rejects.toThrow(dbFailure);
    await expect(service.addBannedWord("admin-a", "   ")).rejects.toThrow(BadRequestException);
  });
});

const integrationUrl = process.env.STUDIO_LIVE_POSTGRES_INTEGRATION_URL?.trim();

describe.runIf(Boolean(integrationUrl))("PostgreSQL 신고 원자적 처리", () => {
  const schema = `report_transition_${randomUUID().replaceAll("-", "")}`;
  let pool: Pool;

  beforeAll(async () => {
    pool = new Pool({ connectionString: integrationUrl, max: 4, statement_timeout: 10_000 });
    await pool.query(`
      CREATE SCHEMA "${schema}";
      CREATE TABLE "${schema}".admin_content_reports (
        id text PRIMARY KEY, status text NOT NULL, "resolvedBy" text, "resolvedAt" timestamp, "resolutionNote" text
      );
      CREATE TABLE "${schema}".fan_post_report (
        "postId" text, "userId" text, status text NOT NULL, "resolvedBy" text, "resolvedAt" timestamp,
        "resolutionNote" text, PRIMARY KEY ("postId", "userId")
      );
      CREATE TABLE "${schema}".member_message_report (
        id text PRIMARY KEY, status text NOT NULL, "reviewedBy" text, "reviewedAt" timestamp, "resolutionNote" text
      );
      INSERT INTO "${schema}".admin_content_reports (id, status) VALUES ('report-1', 'pending');
      INSERT INTO "${schema}".fan_post_report ("postId", "userId", status) VALUES ('post-1', 'reporter-1', 'pending');
      INSERT INTO "${schema}".member_message_report (id, status) VALUES ('message-open', 'open'), ('message-reviewing', 'reviewing');
    `);
  });

  afterAll(async () => {
    try {
      await pool?.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    } finally {
      await pool?.end();
    }
  });

  it.each(cases)("$type 동시 처리 2개 중 1개만 DB와 감사 기록에 반영한다", async (sample) => {
    boundary.execute.mockImplementation(async (input) => {
      const { sql, args } = typeof input === "string" ? { sql: input, args: [] as unknown[] } : input;
      let index = 0;
      const text = sql
        .replaceAll("public.", `"${schema}".`)
        .replaceAll("admin_content_reports", `"${schema}".admin_content_reports`)
        .replace(/\?/gu, () => `$${++index}`);
      const result = await pool.query(text, args);
      return { rows: result.rows, rowsAffected: result.rowCount ?? 0 };
    });

    const selected = () => pool.query<Record<string, unknown>>(
      `SELECT status, "${sample.ownerColumn}" AS owner, "${sample.timeColumn}" AS "changedAt", "resolutionNote" AS note
        FROM "${schema}"."${sample.table}" WHERE ${sample.actualKey}`,
    );
    expect((await selected()).rows[0]?.status).toBe(sample.initialStatus);
    const attempts = await Promise.allSettled([
      service.resolveContentReport("admin-a", sample.id, "resolve", "승인 메모"),
      service.resolveContentReport("admin-b", sample.id, "dismiss", "기각 메모"),
    ]);
    expect(attempts.map((attempt) => attempt.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rejected = attempts.find((attempt) => attempt.status === "rejected");
    expect(rejected?.reason).toBeInstanceOf(ConflictException);
    expect(rejected?.reason.getStatus()).toBe(409);

    const resolved = attempts[0]?.status === "fulfilled";
    const stored = (await selected()).rows[0];
    expect(stored).toMatchObject({
      owner: resolved ? "admin-a" : "admin-b",
      status: resolved ? "resolved" : "dismissed",
      note: resolved ? "승인 메모" : "기각 메모",
      changedAt: expect.any(Date),
    });
    expect(boundary.audit).toHaveBeenCalledOnce();

    await expect(service.resolveContentReport("admin-a", sample.id, "resolve", "다시 보낸 메모")).rejects.toThrow(ConflictException);
    expect((await selected()).rows[0]).toEqual(stored);
    expect(boundary.audit).toHaveBeenCalledOnce();
  });
});
