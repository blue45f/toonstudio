import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { Image, encodeJpeg, encodePng } from "image-js";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import {
  LayeredStageJobConflict, PostgresLayeredStageJobRepository,
  type LayeredStageJobClaim, type LayeredStageJobPayload, type LayeredStageSqlPool,
} from "./studio-layered-stage-job.repository";

import type { StudioAiAdmissionGate } from "./studio-ai-admission";
import { InMemoryStudioAiImageBudgetStore } from "./studio-ai-image-budget";
import { StudioAiImageService, type StudioAiImageGenerationResponse } from "./studio-ai-image.service";
import { StudioLayeredStageLedgerService } from "./studio-layered-stage-ledger.service";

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

const imageBase64 = Buffer.from(encodePng(new Image(16, 16, { colorModel: "RGBA", data: new Uint8Array(16 * 16 * 4).fill(255) }))).toString("base64");
const generatedImage: StudioAiImageGenerationResponse = {
  image: { base64: imageBase64, contentType: "image/png", width: 16, height: 16 },
  provider: "cloudflare", model: "test-model", quota: { userDailyLimit: 20, userRemaining: 19 },
  aiDisclosure: { aiGenerated: true, generator: "test", compliance: "KR-AI-Basic-Act-Art31", embeddedPngText: false },
};
const region = {
  requestId: "recovery-request", projectId: "local-document", targetStages: ["lineart", "coloring", "background"],
  regionMask: { kind: "rect", x: 0, y: 0, width: 20, height: 20 },
  characterId: null, sceneInstruction: "테스트 장면", backgroundReferenceRef: null,
};
const key = "layered-recovery-integration";
const wallet = { getOverview: async () => ({ membership: { planId: "free" }, wallet: { studioCredits: { available: 0, reserved: 0 } } }) };
function imageStub() {
  return {
    status: () => ({
      configured: true, provider: "cloudflare" as const, model: "test-model", width: 1024, height: 1024,
      userDailyLimit: 20, requiresAuth: true,
      references: { configured: true, model: "test-model", maxReferences: 4, maxEdge: 512 },
    }),
    generate: vi.fn(async () => structuredClone(generatedImage)),
  };
}
function realImageService() {
  vi.stubEnv("STUDIO_AI_FREE_POOL_ENABLED", "true");
  vi.stubEnv("STUDIO_AI_FREE_CLOUDFLARE_ACCOUNT_ID", "0123456789abcdef0123456789abcdef");
  vi.stubEnv("STUDIO_AI_FREE_CLOUDFLARE_API_TOKEN", "synthetic-test-token");
  vi.stubEnv("STUDIO_AI_FREE_CLOUDFLARE_CONFIRMED", "true");
  const lease = { token: "image-recovery-test-lease", fence: "3", expiresAt: new Date(Date.now() + 60_000) };
  const gate = {
    acquire: vi.fn(async () => ({ status: "acquired" as const, lease, receipt: { userKeyHash: new Uint8Array(32).fill(1), requestHash: new Uint8Array(32).fill(2), fence: "3" } })),
    renew: vi.fn(async () => lease), release: vi.fn(async () => true),
    markSent: vi.fn(async () => true), markSucceeded: vi.fn(async () => true), markAmbiguous: vi.fn(async () => true),
    abandonBeforeSend: vi.fn(async () => true), abandonSafeRejection: vi.fn(async () => true),
  } satisfies StudioAiAdmissionGate;
  const budget = new InMemoryStudioAiImageBudgetStore();
  return { images: new StudioAiImageService(gate, budget), gate, budget };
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
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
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

  it.each(["write-rejected", "ack-lost", "repair-ack-lost"] as const)("전송 전 %s 이후 저장된 선화를 유지하고 재시작한 서비스가 나머지만 생성한다", async (mode) => {
    const images = imageStub();
    const service = new StudioLayeredStageLedgerService(images, wallet, repository);
    const checkpoint = repository.checkpoint.bind(repository);
    let writes = 0;
    vi.spyOn(repository, "checkpoint").mockImplementation(async (job, token) => {
      writes += 1;
      if (writes !== 3 || mode !== "write-rejected") await checkpoint(job, token);
      if (writes === 3) throw new Error("pre-send checkpoint failed");
    });
    if (mode === "repair-ack-lost") {
      const release = repository.release.bind(repository);
      vi.spyOn(repository, "release").mockImplementationOnce(async (job, token) => {
        await release(job, token);
        throw new Error("release acknowledgement lost");
      });
    }
    const first = await service.generateRegion("owner", region, key);
    expect(first).toMatchObject({ status: "partial", assets: [{ stage: "lineart" }], failures: [{ stage: "coloring", retryable: true }] });
    expect(first.failures).toHaveLength(1);
    expect(images.generate).toHaveBeenCalledTimes(1);
    const restarted = new PostgresLayeredStageJobRepository(scoped);
    const stored = await restarted.get("owner", first.jobId);
    expect(stored?.payload.steps[0]).toMatchObject({ state: "succeeded", asset: first.assets[0] });
    expect(stored?.payload.steps[1]).toMatchObject({ state: "failed", failure: { retryable: true } });
    const resumedService = new StudioLayeredStageLedgerService(images, wallet, restarted);
    const result = await resumedService.generateRegion("owner", region, key);
    expect(result.status).toBe("complete");
    expect(result.assets[0]).toEqual(first.assets[0]);
    expect(images.generate).toHaveBeenCalledTimes(3);
    expect(await resumedService.generateRegion("owner", region, key)).toEqual(result);
    expect(images.generate).toHaveBeenCalledTimes(3);
  });

  it("이전 요청의 복구 쓰기는 실행권이 교체된 새 작업 상태를 덮어쓰지 못한다", async () => {
    const images = imageStub();
    const service = new StudioLayeredStageLedgerService(images, wallet, repository);
    const checkpoint = repository.checkpoint.bind(repository);
    let writes = 0;
    let replacement: LayeredStageJobClaim | undefined;
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(repository, "checkpoint").mockImplementation(async (job, token) => {
      await checkpoint(job, token);
      if (++writes !== 3) return;
      await pool.query(`UPDATE "${schema}".studio_layered_stage_job SET claim_until = clock_timestamp() - interval '1 second'`);
      const rows = await pool.query<{ key_hash: string }>(`SELECT key_hash FROM "${schema}".studio_layered_stage_job WHERE id = $1`, [job.id]);
      const row = rows.rows[0];
      if (!row) throw new Error("stored request expected");
      replacement = await new PostgresLayeredStageJobRepository(scoped).claim({ id: job.id, userId: job.userId, keyHash: row.key_hash, requestHash: job.requestHash, payload: job.payload });
      throw new Error("old acknowledgement lost after claim replacement");
    });
    const first = await service.generateRegion("owner", region, key);
    expect(first).toMatchObject({ status: "partial", assets: [{ stage: "lineart" }], failures: [{ stage: "coloring", retryable: false }] });
    if (!replacement || replacement.kind !== "acquired") throw new Error("replacement claim expected");
    expect((await repository.get("owner", first.jobId))?.payload).toEqual(replacement.job.payload);
    expect(replacement.job.payload.steps[1]).toMatchObject({ state: "ambiguous", failure: { code: "GENERATION_OUTCOME_UNKNOWN", retryable: false } });
    expect(images.generate).toHaveBeenCalledTimes(1);
    await repository.release(replacement.job, replacement.token);
  });

  it("실제 생성 뒤 결과 쓰기 실패는 영속 running을 남겨 재시작 후 자동 재생성을 막는다", async () => {
    const images = imageStub();
    const service = new StudioLayeredStageLedgerService(images, wallet, repository);
    const checkpoint = repository.checkpoint.bind(repository);
    vi.spyOn(repository, "checkpoint").mockImplementationOnce(checkpoint).mockRejectedValueOnce(new Error("post-provider write failed"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const one = { ...region, targetStages: ["lineart"] };
    const first = await service.generateRegion("owner", one, key);
    expect(first).toMatchObject({ status: "partial", assets: [{ base64: imageBase64 }], failures: [{ code: "LAYERED_STAGE_RESULT_NOT_STORED", retryable: false }] });
    const stored = await repository.get("owner", first.jobId);
    expect(stored?.payload.steps[0]?.state).toBe("running");
    expect(stored?.payload.steps[0]?.asset).toBeUndefined();
    await pool.query(`UPDATE "${schema}".studio_layered_stage_job SET claim_until = clock_timestamp() - interval '1 second'`);
    const restarted = new StudioLayeredStageLedgerService(images, wallet, new PostgresLayeredStageJobRepository(scoped));
    expect(await restarted.generateRegion("owner", one, key)).toMatchObject({ status: "failed", assets: [], failures: [{ code: "GENERATION_OUTCOME_UNKNOWN", retryable: false }] });
    expect(images.generate).toHaveBeenCalledTimes(1);
  });

  it("실제 checkpoint 대기 중 취소는 DB에도 재시도 가능한 미전송 상태로 저장한다", async () => {
    const controller = new AbortController();
    const images = imageStub();
    const service = new StudioLayeredStageLedgerService(images, wallet, repository);
    const checkpoint = repository.checkpoint.bind(repository);
    vi.spyOn(repository, "checkpoint").mockImplementationOnce(async (job, token) => { await checkpoint(job, token); controller.abort(); });
    const one = { ...region, targetStages: ["lineart"] };
    const first = await service.generateRegion("owner", one, key, controller.signal);
    expect(first).toMatchObject({ status: "failed", assets: [], failures: [{ code: "REQUEST_CANCELLED_BEFORE_SEND", retryable: true }] });
    expect(images.generate).not.toHaveBeenCalled();
    const restarted = new StudioLayeredStageLedgerService(images, wallet, new PostgresLayeredStageJobRepository(scoped));
    expect((await restarted.generateRegion("owner", one, key)).status).toBe("complete");
    expect(images.generate).toHaveBeenCalledTimes(1);
  });

  it.each(["admission", "usage", "cancel-before-send"] as const)("실제 이미지 서비스의 %s 실패는 DB 재개 후 같은 키로 한 번만 생성한다", async (phase) => {
    const { images, gate, budget } = realImageService();
    const controller = new AbortController();
    const jpegBase64 = Buffer.from(encodeJpeg(new Image(16, 16, { colorModel: "RGB", data: new Uint8Array(16 * 16 * 3).fill(255) }))).toString("base64");
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, result: { image: jpegBase64 } }), { headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);
    if (phase === "admission") gate.acquire.mockRejectedValueOnce(new Error("admission unavailable"));
    else if (phase === "usage") vi.spyOn(budget, "reserve").mockRejectedValueOnce(new Error("usage unavailable"));
    else vi.spyOn(budget, "reserve").mockImplementationOnce(async (input) => {
      // 예약이 잡힌 뒤 전송 전에 취소해 실제 예약 해제 경로를 거친다.
      const reserved = await InMemoryStudioAiImageBudgetStore.prototype.reserve.call(budget, input);
      controller.abort();
      return reserved;
    });
    const service = new StudioLayeredStageLedgerService(images, wallet, repository);
    const one = { ...region, targetStages: ["lineart"] };
    const first = await service.generateRegion("owner", one, key, controller.signal);
    const code = {
      admission: "FREE_AI_ADMISSION_UNAVAILABLE",
      usage: "FREE_AI_USAGE_LEDGER_UNAVAILABLE",
      "cancel-before-send": "REQUEST_CANCELLED_BEFORE_SEND",
    }[phase];
    expect(first).toMatchObject({ status: "failed", assets: [], failures: [{ code, retryable: true }] });
    expect(gate.markSent).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(budget.records).toHaveLength(0);
    const restarted = new StudioLayeredStageLedgerService(images, wallet, new PostgresLayeredStageJobRepository(scoped));
    const result = await restarted.generateRegion("owner", one, key);
    expect(result.status).toBe("complete");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await restarted.generateRegion("owner", one, key)).toEqual(result);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("실제 이미지 서비스의 전송 후 취소는 같은 키로 다시 전송하지 않는다", async () => {
    const { images, gate, budget } = realImageService();
    const controller = new AbortController();
    const fetchMock = vi.fn(async () => { controller.abort(); throw new DOMException("Aborted after dispatch", "AbortError"); });
    vi.stubGlobal("fetch", fetchMock);
    const service = new StudioLayeredStageLedgerService(images, wallet, repository);
    const one = { ...region, targetStages: ["lineart"] };
    const first = await service.generateRegion("owner", one, key, controller.signal);
    expect(first).toMatchObject({ status: "failed", assets: [], failures: [{ retryable: false }] });
    expect(gate.markAmbiguous).toHaveBeenCalledTimes(1);
    expect(budget.records).toMatchObject([{ status: "client_aborted" }]);
    expect(await service.generateRegion("owner", one, key)).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
