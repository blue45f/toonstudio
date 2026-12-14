import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import { CommunityParticipationService } from "./community-participation.service";
import { createCommunityParticipationStore, type CommunityParticipationStore } from "./community-participation.store";

vi.mock("../../platform/database", () => ({ dbPool: { query: vi.fn() } }));
vi.mock("../../server/app-config", () => ({ isAdminUser: vi.fn().mockResolvedValue(false) }));

const databaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.CI && !databaseUrl) throw new Error("참여 저장소 검증에는 격리 TEST_DATABASE_URL이 필요해요.");
const schema = `participation_${randomUUID().replaceAll("-", "")}`;
const scopedSql = (value: string) => value.replaceAll("public.", `"${schema}".`);
const migration = readFileSync(new URL("../../platform/database/migrations/0158_community_participation.sql", import.meta.url), "utf8");
const input = () => ({
  submissionId: randomUUID(), withdrawalToken: "b".repeat(64), role: "reader", ageGroup: "18-29",
  consent: { storage: true, contact: true, version: "2026-12-09" }, answers: { need: "essential" },
  contact: { email: "only-test@example.test" },
});

/** 명시된 격리 Postgres의 임의 이름 스키마만 만들고 지운다. 운영 응답은 사용하지 않는다. */
describe.skipIf(!databaseUrl)("공개 참여 실제 Postgres 저장", () => {
  let pool: Pool;
  let store: CommunityParticipationStore;
  let service: CommunityParticipationService;
  let created = false;

  beforeAll(async () => {
    validatePostgresIntegrationUrl(databaseUrl);
    pool = new Pool({ connectionString: databaseUrl, max: 6 });
    await pool.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    store = createCommunityParticipationStore({ query: (text, values) => pool.query(scopedSql(text), values) });
    service = new CommunityParticipationService(store, { isAdmin: async () => true });
    await expect(service.status()).rejects.toMatchObject({ status: 503 });
    await pool.query(scopedSql(migration));
    await expect(service.status()).resolves.toMatchObject({ available: true });
  });
  beforeEach(async () => { await pool.query(`TRUNCATE "${schema}".community_participation`); });
  afterAll(async () => {
    if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
    await pool?.end();
  });

  it("신규 migration과 재실행이 응답을 보존하고 PUBLIC 권한을 주지 않는다", async () => {
    const body = input();
    await service.create(body);
    await pool.query(scopedSql(migration));
    const rows = await service.listForAdmin("admin", {});
    expect(rows.items).toHaveLength(1);
    expect(rows.items[0]?.payload.contact?.email).toBe(body.contact.email);
    const acl = await pool.query<{ grants: number }>(
      `SELECT count(*)::int AS grants FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace,
       LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
       WHERE n.nspname = $1 AND c.relname = 'community_participation' AND a.grantee = 0`, [schema],
    );
    expect(acl.rows[0]?.grants).toBe(0);
  });

  it("제작팀 선택 답변 다섯 항목은 Postgres와 관리자 조회에 보존하고 미선택 연락처는 저장하지 않는다", async () => {
    const payload = {
      role: "creator", ageGroup: "undisclosed",
      consent: { storage: true, contact: false, version: "2026-12-09" },
      answers: {
        teamSize: "4-6", collaborationTools: ["chat", "shared-drive"],
        collaborationPain: "approval-delay", handoffWait: "one-two-days", collaborationIntent: "yes",
      },
    };
    const body = { ...payload, submissionId: randomUUID(), withdrawalToken: "c".repeat(64) };
    await expect(service.create(body)).resolves.toEqual({ accepted: true, receiptId: body.submissionId });

    const stored = await pool.query<{ payload: unknown }>(
      `SELECT payload FROM "${schema}".community_participation WHERE id = $1`, [body.submissionId],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]?.payload).toEqual(payload);
    expect(stored.rows[0]?.payload).not.toHaveProperty("contact");

    const listed = await service.listForAdmin("admin", {});
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]?.receiptId).toBe(body.submissionId);
    expect(listed.items[0]?.payload).toEqual(payload);
    expect(listed.items[0]?.payload).not.toHaveProperty("contact");
    expect(listed.items[0]?.payload).not.toHaveProperty("withdrawalToken");
  });

  it("동일한 동시 재시도 여섯 건은 한 행이고 다른 내용은 409다", async () => {
    const body = input();
    const replies = await Promise.all(Array.from({ length: 6 }, () => service.create(body)));
    expect(replies.every((reply) => reply.receiptId === body.submissionId)).toBe(true);
    expect((await store.list(100))).toHaveLength(1);
    await expect(service.create({ ...body, answers: { need: "unneeded" } })).rejects.toMatchObject({ status: 409 });
    await expect(service.create({ ...body, withdrawalToken: "e".repeat(64) })).rejects.toMatchObject({ status: 409 });
    const restarted = new CommunityParticipationService(store);
    await expect(restarted.create(body)).resolves.toEqual(replies[0]);
  });

  it("틀린 철회 키는 읽을 수 없고 올바른 철회는 원문을 지우며 재접수를 막는다", async () => {
    const body = input();
    await service.create(body);
    await expect(service.withdraw({ submissionId: body.submissionId, withdrawalToken: "e".repeat(64) })).rejects.toMatchObject({ status: 404 });
    const receipt = { submissionId: body.submissionId, withdrawalToken: body.withdrawalToken };
    await expect(service.withdraw(receipt)).resolves.toMatchObject({ withdrawn: true });
    await expect(service.withdraw(receipt)).resolves.toMatchObject({ withdrawn: true });
    expect(await store.list(100)).toEqual([]);
    const tombstone = await pool.query<{ payload: unknown; erased_at: Date | null }>(
      `SELECT payload, erased_at FROM "${schema}".community_participation WHERE id = $1`, [body.submissionId],
    );
    expect(tombstone.rows[0]?.payload).toBeNull();
    expect(tombstone.rows[0]?.erased_at).toBeInstanceOf(Date);
    await expect(service.create(body)).rejects.toMatchObject({ status: 409 });
  });

  it("만료 응답은 즉시 목록에서 제외하며 보관 정리가 원문만 지운다", async () => {
    const body = input();
    await service.create(body);
    await pool.query(
      `UPDATE "${schema}".community_participation
       SET created_at = now() - interval '181 days', expires_at = now() - interval '1 day' WHERE id = $1`,
      [body.submissionId],
    );
    expect(await store.list(100)).toEqual([]);
    await expect(service.create(body)).rejects.toMatchObject({ status: 409 });
    await service.expire();
    const rows = await pool.query<{ payload: unknown }>(`SELECT payload FROM "${schema}".community_participation`);
    expect(rows.rows[0]?.payload).toBeNull();
  });

  it("ID 커서는 같은 생성 시각의 응답도 빠뜨리지 않고 키 해시는 조회에 나오지 않는다", async () => {
    await Promise.all(Array.from({ length: 5 }, () => service.create(input())));
    await pool.query(`UPDATE "${schema}".community_participation SET created_at = date_trunc('second', now()) - interval '1 second'`);
    const first = await store.list(3);
    const last = first[2];
    if (!last) throw new Error("첫 페이지의 응답이 없어요.");
    const second = await store.list(3, last.receiptId);
    expect(new Set([...first, ...second].map((row) => row.receiptId)).size).toBe(5);
    expect(JSON.stringify(first)).not.toContain("request_hash");
    expect(JSON.stringify(first)).not.toContain("withdrawal_hash");
  });

  it("팀 협업 익명 집계는 독자·철회·만료 응답을 빼고 5건 이상에서만 분포를 공개한다", async () => {
    expect(await service.collaborationSummary()).toMatchObject({
      totalResponses: 0,
      breakdownAvailable: false,
      teamSizeCounts: null,
    });
    // 독자·협업 문항 없는 작가 응답은 팀 집계에 포함하지 않는다.
    await service.create(input());
    await service.create({
      submissionId: randomUUID(), withdrawalToken: "d".repeat(64), role: "creator", ageGroup: "undisclosed",
      consent: { storage: true, contact: false, version: "2026-12-09" }, answers: { need: "essential" },
    });

    const teamAnswers = [
      { teamSize: "2-3", collaborationTools: ["chat", "shared-drive"], collaborationPain: "version-confusion", handoffWait: "same-day", collaborationIntent: "yes" },
      { teamSize: "4-6", collaborationTools: ["chat", "email"], collaborationPain: "approval-delay", handoffWait: "one-two-days", collaborationIntent: "yes" },
      { teamSize: "4-6", collaborationTools: ["shared-drive"], collaborationPain: "approval-delay", handoffWait: "one-two-days", collaborationIntent: "maybe" },
      { teamSize: "7-10", collaborationTools: ["chat", "project-tool"], collaborationPain: "handoff-context", handoffWait: "three-plus-days", collaborationIntent: "yes" },
      { teamSize: "solo", collaborationTools: ["none"], collaborationPain: "none", handoffWait: "not-applicable", collaborationIntent: "no" },
    ];
    const submitted: { submissionId: string; withdrawalToken: string }[] = [];
    for (const answers of teamAnswers) {
      const submissionId = randomUUID();
      const withdrawalToken = "f".repeat(64);
      submitted.push({ submissionId, withdrawalToken });
      await service.create({
        submissionId, withdrawalToken, role: "creator", ageGroup: "undisclosed",
        consent: { storage: true, contact: false, version: "2026-12-09" }, answers,
      });
    }

    const full = await service.collaborationSummary();
    expect(full.totalResponses).toBe(5);
    expect(full.breakdownAvailable).toBe(true);
    expect(full.teamSizeCounts).toEqual({ solo: 1, "2-3": 1, "4-6": 2, "7-10": 1, "11-plus": 0, forming: 0 });
    expect(full.collaborationToolCounts).toEqual({ chat: 3, email: 1, "shared-drive": 2, spreadsheet: 0, "project-tool": 1, "in-person": 0, none: 1 });
    expect(full.collaborationPainCounts?.["approval-delay"]).toBe(2);
    expect(full.handoffWaitCounts?.["one-two-days"]).toBe(2);
    expect(full.collaborationIntentCounts).toEqual({ yes: 3, maybe: 1, no: 1 });

    // 1건 철회되면 4건으로 떨어져 분포가 즉시 숨겨진다.
    await service.withdraw(submitted[0]!);
    const suppressed = await service.collaborationSummary();
    expect(suppressed.totalResponses).toBe(4);
    expect(suppressed.breakdownAvailable).toBe(false);
    expect(suppressed.teamSizeCounts).toBeNull();
  });

  it("저장 테이블 장애는 성공 응답을 만들지 않는다", async () => {
    await pool.query(`ALTER TABLE "${schema}".community_participation RENAME TO unavailable_participation`);
    try {
      await expect(service.create(input())).rejects.toMatchObject({ status: 503 });
      await expect(service.status()).rejects.toMatchObject({ status: 503 });
      await expect(service.collaborationSummary()).rejects.toMatchObject({ status: 503 });
    } finally {
      await pool.query(`ALTER TABLE "${schema}".unavailable_participation RENAME TO community_participation`);
    }
  });
});
