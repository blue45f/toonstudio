import "reflect-metadata";

import { randomBytes, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";

import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import { configureApiBodyParserBoundary } from "../../config/api-body-parser-boundary";
import { dbPool } from "../../platform/database";
import { ZodValidationPipe } from "../../platform/http/zod-validation.pipe";
import { signSession } from "../../server/session";
import { revokeUserSessions } from "../../server/user-lifecycle";
import { sessionAuth } from "../../session-middleware";
import { StudioAiComicDirectorController } from "./studio-ai-comic-director.controller";
import {
  PostgresStudioAiComicDirectorRepository,
  STUDIO_AI_COMIC_DIRECTOR_REPOSITORY,
} from "./studio-ai-comic-director.repository";
import { StudioAiComicDirectorService, studioAiComicDirectorDigest } from "./studio-ai-comic-director.service";

import type {
  StudioAiComicDirectorSessionRecord,
  StudioAiVisualBiblePublicationRecord,
} from "./studio-ai-comic-director.contract";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.CI && !databaseUrl) throw new Error("바이블 원자 게시 검증에는 격리 TEST_DATABASE_URL이 필요합니다.");

function bible(allowed: boolean) {
  return {
    version: 1, revision: 91, status: "draft", updatedAt: "2026-01-01T00:00:00.000Z",
    worldRules: ["밤에는 두 개의 달이 뜬다."],
    entries: [{ id: "station", kind: "location", label: "달빛역", rightsStatus: allowed ? "allowed" : "blocked", canSendToExternalProvider: allowed }],
  };
}

/** 실제 서명 인증·HTTP 입력 파이프·런타임 DB 권한을 함께 사용하고 외부 생성은 호출하지 않는다. */
describe.skipIf(!databaseUrl)("작품 기준 원자 게시 PostgreSQL·HTTP", () => {
  let ownerPool: Pool;
  let runtimePool: Pool;
  let repository: PostgresStudioAiComicDirectorRepository;
  let app: INestApplication;
  let origin: string;
  let owner: string;
  let other: string;
  let ownerToken: string;
  let otherToken: string;
  const applicationName = `bible-test-${randomUUID()}`;

  beforeAll(async () => {
    validatePostgresIntegrationUrl(databaseUrl);
    const role = process.env.TEST_RUNTIME_DATABASE_ROLE;
    if (!role || !/^[a-z_][a-z0-9_]*$/u.test(role)) throw new Error("비소유 런타임 DB 역할이 필요합니다.");
    ownerPool = new Pool({ connectionString: databaseUrl, max: 3 });
    runtimePool = new Pool({ connectionString: databaseUrl, options: `-c role=${role}`, application_name: applicationName, max: 6 });
    const identity = await runtimePool.query<{ current_user: string }>("SELECT current_user");
    expect(identity.rows[0]?.current_user).toBe(role);
    repository = new PostgresStudioAiComicDirectorRepository(runtimePool);
    vi.stubEnv("AUTH_SESSION_SECRET", randomBytes(48).toString("base64url"));
    @Module({
      controllers: [StudioAiComicDirectorController],
      providers: [StudioAiComicDirectorService, { provide: STUDIO_AI_COMIC_DIRECTOR_REPOSITORY, useValue: repository }],
    })
    class BiblePublicationTestModule {}
    app = await NestFactory.create(BiblePublicationTestModule, { logger: false, bodyParser: false });
    app.use(sessionAuth);
    configureApiBodyParserBoundary(app, null);
    app.useGlobalPipes(new ZodValidationPipe());
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address() as AddressInfo;
    origin = `http://127.0.0.1:${address.port}/api/studio-ai/comic-director`;
  });

  beforeEach(async () => {
    owner = randomUUID(); other = randomUUID();
    await ownerPool.query('INSERT INTO "user" ("id", "name") VALUES ($1, $3), ($2, $3)', [owner, other, "바이블 원자 게시 검증"]);
    ownerToken = signSession(owner, 1); otherToken = signSession(other, 1);
  });
  afterEach(async () => { await ownerPool.query('DELETE FROM "user" WHERE "id" = ANY($1::text[])', [[owner, other]]); });
  afterAll(async () => {
    await app?.close();
    await Promise.all([runtimePool?.end(), ownerPool?.end(), dbPool.end()]);
    vi.unstubAllEnvs();
  });

  async function request<T>(path: string, body: object | undefined, token = ownerToken, method = "POST") {
    const response = await fetch(`${origin}${path}`, {
      method, headers: { "content-type": "application/json", ...(token ? { "x-user-id": token } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as T };
  }
  function create(payload: Record<string, unknown> = {}) {
    return repository.createSession(owner, {
      title: "원고 그대로", stage: "production", status: "review", baseDocumentRevision: "document-7",
      payload: { storyText: "다온: 그대로 두는 대사.", scenes: [{ id: "scene-1", dialogue: "다온: 그대로 두는 대사.", imageUrl: "blob:existing" }], jobs: [{ id: "job-1" }], visualBible: bible(true), ...payload },
    });
  }
  function publish(sessionId: string, expectedSessionRevision: number, payload = bible(true), status = "approved") {
    return request<StudioAiVisualBiblePublicationRecord>(`/sessions/${sessionId}/visual-bible`, { expectedSessionRevision, status, payload });
  }

  it("작품별 장소 선택을 HTTP 생성·조회·수정과 실제 PostgreSQL 재접속에서 보존한다", async () => {
    const worldSelection = { version: 1, ownerId: owner, places: [{ id: "harbor", instanceId: randomUUID() }], ruleIds: ["moon"] };
    const payload = { storyText: "달빛 항구에서 편지를 읽는다.", scenes: [{ id: "scene-a", sourceScript: { version: 1, page: 2, panel: 7, text: "원문 공백  유지" } }], worldSelection };
    const created = await request<StudioAiComicDirectorSessionRecord>("/sessions", { title: "항구 원고", payload });
    expect(created.status).toBe(201);
    expect(created.body.payload).toEqual(payload);
    const loaded = await request<{ session: StudioAiComicDirectorSessionRecord }>(`/sessions/${created.body.id}`, undefined, ownerToken, "GET");
    expect(loaded.status).toBe(200);
    expect(loaded.body.session.payload).toEqual(payload);
    const reopened = new PostgresStudioAiComicDirectorRepository(runtimePool);
    expect((await reopened.getSession(owner, created.body.id))?.payload).toEqual(payload);

    const emptySelection = { version: 1, ownerId: owner, places: [], ruleIds: [] };
    const next = { ...payload, worldSelection: emptySelection };
    const updated = await request<StudioAiComicDirectorSessionRecord>(`/sessions/${created.body.id}`, { expectedRevision: 1, payload: next }, ownerToken, "PATCH");
    expect(updated.status).toBe(200);
    expect(updated.body.revision).toBe(2);
    expect((await reopened.getSession(owner, created.body.id))?.payload).toEqual(next);
    expect(updated.body.payload.scenes).toEqual(payload.scenes);
  });

  it("장소 선택 수정도 기존 세션 CAS를 따르고 다른 계정에는 선택 본문을 노출하지 않는다", async () => {
    const worldSelection = { version: 1, ownerId: owner, places: [], ruleIds: ["first"] };
    const initial = await create({ worldSelection });
    const responses = await Promise.all(["second", "third"].map(ruleId => request<StudioAiComicDirectorSessionRecord>(`/sessions/${initial.id}`, {
      expectedRevision: 1, payload: { ...initial.payload, worldSelection: { ...worldSelection, ruleIds: [ruleId] } },
    }, ownerToken, "PATCH")));
    expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
    const accepted = responses.find(response => response.status === 200);
    const stored = await repository.getSession(owner, initial.id);
    expect(stored).toEqual(accepted?.body);
    expect(stored?.revision).toBe(2);
    const deniedRead = await request(`/sessions/${initial.id}`, undefined, otherToken, "GET");
    const deniedWrite = await request(`/sessions/${initial.id}`, { expectedRevision: 2, payload: { worldSelection } }, otherToken, "PATCH");
    for (const denied of [deniedRead, deniedWrite]) {
      expect(denied.status).toBe(404);
      expect(denied.body).not.toHaveProperty("session");
      expect(denied.body).not.toHaveProperty("currentSession");
      expect(JSON.stringify(denied.body)).not.toContain("worldSelection");
    }
    expect(await repository.getSession(owner, initial.id)).toEqual(stored);
  });

  it("중복·손상된 장소 선택은 HTTP 입력에서 거절하고 원래 원고와 세션 버전을 보존한다", async () => {
    const initial = await create();
    const worldSelection = { version: 1, ownerId: owner, places: [{ id: "harbor", instanceId: randomUUID() }], ruleIds: ["moon"] };
    const invalid = [
      { ...worldSelection, version: 2 }, { ...worldSelection, ownerId: 1 },
      { ...worldSelection, places: [...worldSelection.places, ...worldSelection.places] },
      { ...worldSelection, places: [{ id: "harbor" }] }, { ...worldSelection, ruleIds: ["moon", "moon"] },
    ];
    for (const selection of invalid) {
      expect((await request("/sessions", { title: "거절되는 원고", payload: { worldSelection: selection } })).status).toBe(400);
      expect((await request(`/sessions/${initial.id}`, { expectedRevision: 1, payload: { ...initial.payload, worldSelection: selection } }, ownerToken, "PATCH")).status).toBe(400);
    }
    expect(await repository.getSession(owner, initial.id)).toEqual(initial);
    const rows = await runtimePool.query('SELECT count(*)::int AS count FROM "studio_ai_comic_director_session" WHERE "userId" = $1', [owner]);
    expect(rows.rows[0]?.count).toBe(1);
  });

  it("선택 필드가 없는 기존 세션을 일반 수정이나 바이블 게시가 계정 전체 선택으로 바꾸지 않는다", async () => {
    const initial = await create();
    const updated = await request<StudioAiComicDirectorSessionRecord>(`/sessions/${initial.id}`, { expectedRevision: 1, title: "제목만 바꾸기" }, ownerToken, "PATCH");
    expect(updated.status).toBe(200);
    expect(updated.body.payload).toEqual(initial.payload);
    expect(updated.body.payload).not.toHaveProperty("worldSelection");
    const published = await publish(initial.id, 2);
    expect(published.status).toBe(201);
    expect(published.body.session.payload).not.toHaveProperty("worldSelection");
    expect(published.body.session.payload.scenes).toEqual(initial.payload.scenes);
  });

  it("게시한 정본·이력·세션 버전을 함께 반환하고 원고와 후보는 보존하며 기존 승인은 무효화한다", async () => {
    const initial = await create({ approval: { id: "legacy-approval" },
      worldSelection: { version: 1, ownerId: owner, places: [{ id: "station", instanceId: randomUUID() }], ruleIds: ["moon"] } });
    const approval = await repository.createApproval(owner, initial.id, { expectedRevision: 1, candidateDigest: "candidate-1" });
    expect(approval?.status).toBe("active");
    const result = await publish(initial.id, 1);
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({ revision: 1, status: "approved", sourceDigest: studioAiComicDirectorDigest(bible(true)), session: { revision: 2, title: initial.title, stage: initial.stage, status: initial.status, baseDocumentRevision: initial.baseDocumentRevision } });
    expect(result.body.payload).toEqual({ ...bible(true), revision: 1, status: "approved", updatedAt: result.body.createdAt });
    expect(result.body.session.payload).toEqual({ ...initial.payload, visualBible: result.body.payload, approval: null });
    const restarted = new PostgresStudioAiComicDirectorRepository(runtimePool);
    expect(await restarted.getSession(owner, initial.id)).toEqual(result.body.session);
    expect((await restarted.listVisualBibleRevisions(owner, initial.id))[0]?.payload).toEqual(result.body.session.payload.visualBible);
    expect(await restarted.currentApproval(owner, initial.id)).toBeNull();
    const storedApproval = await ownerPool.query('SELECT "status", "supersededAt" FROM "studio_ai_comic_director_approval" WHERE "id" = $1', [approval?.id]);
    expect(storedApproval.rows[0]?.status).toBe("superseded");
    expect(storedApproval.rows[0]?.supersededAt).toBeInstanceOf(Date);
  });

  it("같은 세션 버전의 동시 게시는 한 건만 성공하고 나머지는 최신 세션을 반환한다", async () => {
    const initial = await create();
    const responses = await Promise.all([publish(initial.id, 1, bible(true)), publish(initial.id, 1, bible(false))]);
    expect(responses.map((entry) => entry.status).sort()).toEqual([201, 409]);
    const current = await repository.getSession(owner, initial.id);
    expect(current?.revision).toBe(2);
    expect(responses.find((entry) => entry.status === 409)?.body).toMatchObject({ currentRevision: 2, currentSession: current });
    expect(await repository.listVisualBibleRevisions(owner, initial.id)).toHaveLength(1);
  });

  it("권한을 철회한 세션에 이전 게시와 일반 저장을 재전송해도 철회 내용은 유지된다", async () => {
    const initial = await create();
    const published = await publish(initial.id, 1);
    const revoked = await request<StudioAiComicDirectorSessionRecord>(`/sessions/${initial.id}`, {
      expectedRevision: 2, payload: { ...published.body.session.payload, visualBible: bible(false) },
    }, ownerToken, "PATCH");
    expect(revoked.status).toBe(200);
    expect((await publish(initial.id, 2, bible(true))).status).toBe(409);
    expect((await request(`/sessions/${initial.id}`, { expectedRevision: 2, payload: initial.payload }, ownerToken, "PATCH")).status).toBe(409);
    expect(await repository.getSession(owner, initial.id)).toEqual(revoked.body);
    expect(await repository.listVisualBibleRevisions(owner, initial.id)).toHaveLength(1);
    const latest = await publish(initial.id, 3, bible(false), "deprecated");
    expect(latest.status).toBe(201);
    expect(latest.body.session.revision).toBe(4);
    expect(latest.body.payload).toMatchObject({ revision: 2, status: "deprecated", entries: bible(false).entries });
  });

  it("게시와 일반 세션 저장이 경합해도 같은 CAS 버전을 두 번 쓰지 못한다", async () => {
    const initial = await create();
    const responses = await Promise.all([
      publish(initial.id, 1),
      request(`/sessions/${initial.id}`, { expectedRevision: 1, payload: { ...initial.payload, storyText: "다른 창의 편집" } }, ownerToken, "PATCH"),
    ]);
    expect(responses.filter((entry) => entry.status >= 200 && entry.status < 300)).toHaveLength(1);
    expect(responses.filter((entry) => entry.status === 409)).toHaveLength(1);
    const current = await repository.getSession(owner, initial.id);
    expect(current?.revision).toBe(2);
    const archived = await repository.listVisualBibleRevisions(owner, initial.id);
    expect(archived).toHaveLength(responses[0]?.status === 201 ? 1 : 0);
  });

  it("인증 누락·평문 ID·폐기된 세션은 401이며 다른 계정·없는 세션은 404다", async () => {
    const initial = await create();
    const body = { expectedSessionRevision: 1, payload: bible(true) };
    for (const token of ["", owner]) {
      expect((await request(`/sessions/${initial.id}/visual-bible`, body, token)).status).toBe(401);
    }
    const denied = await request(`/sessions/${initial.id}/visual-bible`, body, otherToken);
    expect(denied.status).toBe(404);
    expect(denied.body).not.toHaveProperty("currentSession");
    expect((await publish(randomUUID(), 1)).status).toBe(404);
    await revokeUserSessions(owner);
    expect((await request(`/sessions/${initial.id}/visual-bible`, body, ownerToken)).status).toBe(401);
    expect(await repository.getSession(owner, initial.id)).toEqual(initial);
    expect(await repository.listVisualBibleRevisions(owner, initial.id)).toHaveLength(0);
  });

  it("구형 무조건 게시·잘못된 버전·상태·payload는 HTTP 400으로 거절한다", async () => {
    const initial = await create();
    const inputs = [
      { payload: bible(true) }, { expectedSessionRevision: 0, payload: {} },
      { expectedSessionRevision: "1", payload: {} }, { expectedSessionRevision: 1.5, payload: {} },
      { expectedSessionRevision: 1, status: "active", payload: {} }, { expectedSessionRevision: 1, payload: null },
      { expectedSessionRevision: 1, payload: { text: "가".repeat(800_000) } },
    ];
    for (const input of inputs) expect((await request(`/sessions/${initial.id}/visual-bible`, input)).status).toBe(400);
    expect(await repository.getSession(owner, initial.id)).toEqual(initial);
    expect(await repository.listVisualBibleRevisions(owner, initial.id)).toHaveLength(0);
  });

  it("기존 이력만 있는 세션도 다음 이력 번호부터 현재 정본을 만든다", async () => {
    const initial = await create();
    await ownerPool.query(`INSERT INTO "studio_ai_visual_bible_revision" ("id", "sessionId", "userId", "revision", "status", "sourceDigest", "payload", "createdAt") VALUES ($1,$2,$3,5,'draft','legacy',$4::jsonb,clock_timestamp())`, [randomUUID(), initial.id, owner, JSON.stringify({ old: true })]);
    const published = await publish(initial.id, 1);
    expect(published.status).toBe(201);
    expect(published.body).toMatchObject({ revision: 6, payload: { revision: 6 }, session: { revision: 2 } });
    expect(await repository.listVisualBibleRevisions(owner, initial.id)).toHaveLength(2);
  });

  it("기존 원고와 새 기준을 합쳐 2 MiB를 넘으면 이력과 세션 모두 그대로 둔다", async () => {
    const initial = await create({ storyText: "a".repeat(1_200_000) });
    const result = await request(`/sessions/${initial.id}/visual-bible`, { expectedSessionRevision: 1, payload: { description: "b".repeat(1_000_000) } });
    expect(result.status).toBe(400);
    expect(await repository.getSession(owner, initial.id)).toEqual(initial);
    expect(await repository.listVisualBibleRevisions(owner, initial.id)).toHaveLength(0);
  });

  it("이력과 세션 쓰기 이후 승인 저장이 실패해도 모든 변경을 롤백하고 다시 게시할 수 있다", async () => {
    const initial = await create();
    const approval = await repository.createApproval(owner, initial.id, { expectedRevision: 1, candidateDigest: "rollback-candidate" });
    const name = `bible_failure_${randomUUID().replaceAll("-", "")}`;
    await ownerPool.query(`CREATE FUNCTION "${name}"() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN IF NEW."sessionId" = '${initial.id}' THEN RAISE EXCEPTION 'publication-storage-fixture'; END IF; RETURN NEW; END $fn$`);
    await ownerPool.query(`CREATE TRIGGER "${name}" BEFORE UPDATE ON "studio_ai_comic_director_approval" FOR EACH ROW EXECUTE FUNCTION "${name}"()`);
    try {
      const service = new StudioAiComicDirectorService(repository);
      await expect(service.appendVisualBibleRevision(owner, initial.id, { expectedSessionRevision: 1, payload: bible(false) })).rejects.toThrow("publication-storage-fixture");
      expect(await repository.getSession(owner, initial.id)).toEqual(initial);
      expect(await repository.listVisualBibleRevisions(owner, initial.id)).toHaveLength(0);
      expect(await repository.currentApproval(owner, initial.id)).toEqual(approval);
    } finally {
      await ownerPool.query(`DROP TRIGGER "${name}" ON "studio_ai_comic_director_approval"`);
      await ownerPool.query(`DROP FUNCTION "${name}"()`);
    }
    expect((await publish(initial.id, 1)).status).toBe(201);
  });

  it("진행 중인 세션 갱신 뒤에는 이전 버전의 승인을 새로 만들지 못한다", async () => {
    const initial = await create();
    const blocker = await ownerPool.connect();
    let pending: ReturnType<typeof repository.createApproval> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query('UPDATE "studio_ai_comic_director_session" SET "revision" = 2 WHERE "id" = $1', [initial.id]);
      pending = repository.createApproval(owner, initial.id, { expectedRevision: 1, candidateDigest: "old-review" });
      await vi.waitFor(async () => {
        const waiting = await ownerPool.query<{ count: number }>("SELECT count(*)::int AS count FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'", [applicationName]);
        expect(waiting.rows[0]?.count).toBeGreaterThan(0);
      });
      await blocker.query("COMMIT");
      expect(await pending).toBeNull();
      expect(await repository.currentApproval(owner, initial.id)).toBeNull();
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
      await pending;
    }
  });
});
