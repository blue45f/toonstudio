import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import {
  LayeredStageJobConflict, PostgresLayeredStageJobRepository,
  type LayeredStageJobPayload, type LayeredStageSqlPool,
} from "./studio-layered-stage-job.repository";

const url = process.env.TEST_DATABASE_URL;
if (process.env.CI && !url) throw new Error("Layered stage DB 검증에는 격리 TEST_DATABASE_URL이 필요합니다.");
const schema = `layered_stage_${randomUUID().replaceAll("-", "")}`;
const sql = (source: string) => source.replaceAll("public.", `"${schema}".`);
const migration = readFileSync(new URL("../../platform/database/migrations/0155_studio_layered_stage_job.sql", import.meta.url), "utf8");

function draft(): LayeredStageJobPayload {
  return {
    requestId: "test-request", operation: "region",
    commercialRights: { status: "unknown", planAtGeneration: "pro", commercialUseAllowed: null, retroactiveUpgradeAllowed: false, rightsNoticeKo: "제공자 권한 미확인" },
    quality: { requested: "high", applied: "provider-default", selectable: false },
    steps: [{ id: "lineart", stage: "lineart", state: "pending" }, { id: "coloring", stage: "coloring", state: "pending" }],
  };
}
function input(overrides: Partial<Parameters<PostgresLayeredStageJobRepository["claim"]>[0]> = {}) {
  return { id: `ls_${"a".repeat(64)}`, userId: "owner", keyHash: "a".repeat(64), requestHash: "b".repeat(64), payload: draft(), ...overrides };
}

/** 임의 스키마의 실제 Postgres만 사용한다. 생성 제공자와 유료 외부 서비스는 호출하지 않는다. */
describe.skipIf(!url)("Layered stage job 실제 Postgres", () => {
  let pool: Pool;
  let scoped: LayeredStageSqlPool;
  let repository: PostgresLayeredStageJobRepository;
  let created = false;

  beforeAll(async () => {
    validatePostgresIntegrationUrl(url);
    pool = new Pool({ connectionString: url, max: 6 });
    await pool.query(`CREATE SCHEMA "${schema}"`);
    created = true;
    await pool.query(`CREATE TABLE "${schema}"."user" (id TEXT PRIMARY KEY)`);
    await pool.query(`INSERT INTO "${schema}"."user" (id) VALUES ('owner'), ('other')`);
    scoped = {
      query: (text, values) => pool.query(sql(text), values),
      connect: async () => {
        const client = await pool.connect();
        return { query: (text, values) => client.query(sql(text), values), release: () => client.release() };
      },
    };
    repository = new PostgresLayeredStageJobRepository(scoped);
    await expect(repository.ready()).rejects.toThrow("layered-stage-schema-unavailable");
    await pool.query(sql(migration));
    await repository.ready();
  });

  beforeEach(async () => { await pool.query(`TRUNCATE "${schema}".studio_layered_stage_job`); });
  afterAll(async () => {
    if (created) await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
    await pool?.end();
  });

  it("추가형 migration 재실행이 기존 작업을 보존하며 PUBLIC에는 읽기 권한을 주지 않는다", async () => {
    const claim = await repository.claim(input());
    await pool.query(sql(migration));
    expect((await repository.get("owner", claim.job.id))?.requestHash).toBe("b".repeat(64));
    const acl = await pool.query<{ public_grants: number }>(
      `SELECT count(*)::int AS public_grants FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace,
       LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
       WHERE n.nspname = $1 AND c.relname = 'studio_layered_stage_job' AND a.grantee = 0`, [schema],
    );
    expect(acl.rows[0]?.public_grants).toBe(0);
  });

  it("동시 동일 요청에서 하나만 실행권을 얻고 다른 연결은 진행 상태를 받는다", async () => {
    const outcomes = await Promise.all([repository.claim(input()), repository.claim(input())]);
    expect(outcomes.map((entry) => entry.kind).sort()).toEqual(["acquired", "busy"]);
    expect(outcomes[0]?.job.id).toBe(outcomes[1]?.job.id);
    const rows = await pool.query<{ count: number }>(`SELECT count(*)::int FROM "${schema}".studio_layered_stage_job`);
    expect(rows.rows[0]?.count).toBe(1);
  });

  it("다른 요청도 같은 사용자의 진행 중 작업이 끝나기 전에는 실행하지 않는다", async () => {
    await repository.claim(input());
    await expect(repository.claim(input({ id: `ls_${"c".repeat(64)}`, keyHash: "c".repeat(64) }))).rejects.toMatchObject({ code: "user-busy" });
    const other = await repository.claim(input({ id: `ls_${"d".repeat(64)}`, keyHash: "d".repeat(64), userId: "other" }));
    expect(other.kind).toBe("acquired");
  });

  it("동일 키의 변경 입력과 타인의 조회·checkpoint를 거부한다", async () => {
    const claim = await repository.claim(input());
    if (claim.kind !== "acquired") throw new Error("claim expected");
    await expect(repository.claim(input({ requestHash: "c".repeat(64) }))).rejects.toMatchObject({ code: "key-reused" });
    expect(await repository.get("other", claim.job.id)).toBeNull();
    await expect(repository.checkpoint({ ...claim.job, userId: "other" }, claim.token)).rejects.toBeInstanceOf(LayeredStageJobConflict);
    expect((await repository.get("owner", claim.job.id))?.payload.steps[0]?.state).toBe("pending");
  });

  it("서버 재시작 이후에도 완료 에셋을 그대로 재사용하고 프롬프트는 저장하지 않는다", async () => {
    const claim = await repository.claim(input());
    if (claim.kind !== "acquired") throw new Error("claim expected");
    for (const step of claim.job.payload.steps) {
      step.state = "succeeded";
      step.asset = { id: `asset_${step.id}`, stage: step.stage, base64: "AQID", contentType: "image/png", width: 1, height: 1, provider: "test", model: "test" };
    }
    await repository.checkpoint(claim.job, claim.token);
    await repository.release(claim.job, claim.token);
    const restarted = new PostgresLayeredStageJobRepository(scoped);
    const replay = await restarted.claim(input());
    expect(replay.kind).toBe("replay");
    expect(replay.job.payload.steps.map((step) => step.asset)).toEqual(claim.job.payload.steps.map((step) => step.asset));
    const stored = await pool.query<{ payload: unknown }>(`SELECT payload FROM "${schema}".studio_layered_stage_job`);
    expect(JSON.stringify(stored.rows[0]?.payload)).not.toMatch(/sceneInstruction|conversationBrief|projectId|references/);
  });

  it("만료된 실행은 모호 상태로 남기고 새 claim 이후 이전 프로세스의 쓰기를 막는다", async () => {
    const first = await repository.claim(input());
    if (first.kind !== "acquired") throw new Error("claim expected");
    const firstStep = first.job.payload.steps[0];
    if (!firstStep) throw new Error("step expected");
    firstStep.state = "running";
    await repository.checkpoint(first.job, first.token);
    await pool.query(`UPDATE "${schema}".studio_layered_stage_job SET claim_until = clock_timestamp() - interval '1 second'`);
    const resumed = await repository.claim(input());
    if (resumed.kind !== "acquired") throw new Error("resume claim expected");
    expect(resumed.token).not.toBe(first.token);
    expect(resumed.job.payload.steps[0]).toMatchObject({ state: "ambiguous", failure: { retryable: false } });
    expect(resumed.job.payload.steps[1]?.state).toBe("pending");
    await expect(repository.checkpoint(first.job, first.token)).rejects.toMatchObject({ code: "lease-lost" });
    await expect(repository.release(first.job, first.token)).rejects.toMatchObject({ code: "lease-lost" });
    await repository.release(resumed.job, resumed.token);
    expect((await repository.get("owner", resumed.job.id))?.payload.steps[0]?.state).toBe("ambiguous");
  });

  it("잘못된 권한·저장소 쿼리 오류를 메모리 성공으로 바꾸지 않는다", async () => {
    const unavailable = new PostgresLayeredStageJobRepository({
      query: async () => { throw new Error("database unavailable"); },
      connect: async () => { throw new Error("database unavailable"); },
    });
    await expect(unavailable.ready()).rejects.toThrow("database unavailable");
    await expect(unavailable.claim(input())).rejects.toThrow("database unavailable");
  });

  it("갱신은 유효한 owner/token의 만료시각만 연장하고 payload를 덮어쓰지 않는다", async () => {
    const claim = await repository.claim(input());
    if (claim.kind !== "acquired") throw new Error("claim expected");
    await pool.query(`UPDATE "${schema}".studio_layered_stage_job SET claim_until = clock_timestamp() + interval '1 second'`);
    const original = (await repository.get("owner", claim.job.id))?.payload;
    const first = claim.job.payload.steps[0];
    if (!first) throw new Error("step expected");
    first.state = "running";
    await repository.renew(claim.job, claim.token);
    const row = await pool.query<{ remaining: number; claim_token: string }>(
      `SELECT extract(epoch FROM claim_until - clock_timestamp())::double precision AS remaining, claim_token
       FROM "${schema}".studio_layered_stage_job`,
    );
    expect(row.rows[0]?.remaining).toBeGreaterThan(85);
    expect(row.rows[0]?.remaining).toBeLessThanOrEqual(90);
    expect(row.rows[0]?.claim_token).toBe(claim.token);
    expect((await repository.get("owner", claim.job.id))?.payload).toEqual(original);
    await expect(repository.renew({ ...claim.job, userId: "other" }, claim.token)).rejects.toMatchObject({ code: "lease-lost" });
    await expect(repository.renew(claim.job, randomUUID())).rejects.toMatchObject({ code: "lease-lost" });
  });

  it("만료·교체·release된 token은 갱신으로 실행권을 되살릴 수 없다", async () => {
    const first = await repository.claim(input());
    if (first.kind !== "acquired") throw new Error("claim expected");
    await pool.query(`UPDATE "${schema}".studio_layered_stage_job SET claim_until = clock_timestamp() - interval '1 second'`);
    await expect(repository.renew(first.job, first.token)).rejects.toMatchObject({ code: "lease-lost" });
    const replacement = await repository.claim(input());
    if (replacement.kind !== "acquired") throw new Error("replacement claim expected");
    expect(replacement.token).not.toBe(first.token);
    await expect(repository.renew(first.job, first.token)).rejects.toMatchObject({ code: "lease-lost" });
    await repository.renew(replacement.job, replacement.token);
    await repository.release(replacement.job, replacement.token);
    await expect(repository.renew(replacement.job, replacement.token)).rejects.toMatchObject({ code: "lease-lost" });
    const stored = await pool.query<{ claim_until: Date | null; claim_token: string | null }>(
      `SELECT claim_until, claim_token FROM "${schema}".studio_layered_stage_job`,
    );
    expect(stored.rows[0]).toEqual({ claim_until: null, claim_token: null });
  });

});
