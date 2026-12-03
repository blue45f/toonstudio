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
  execute: vi.fn<(input: Statement) => Promise<{ rows: Record<string, unknown>[]; rowsAffected: number }>>(),
  requireAdmin: vi.fn<{ (id: string): Promise<{ id: string }> }>(),
  audit: vi.fn(),
}));

vi.mock("../../platform/database", () => ({ dbClient: { execute: boundary.execute } }));
vi.mock("../../server/community", () => ({}));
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
    expect(boundary.execute.mock.calls[0]?.[0].sql).toContain(sample.predicate);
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
    boundary.execute.mockImplementation(async ({ sql, args }) => {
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
