import "reflect-metadata";

import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";

import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";
import { emptyCharacterCanonDocument } from "@toonstudio/contracts/studio-character-canon";
import {
  canSendStudioComicWorldPlace,
  emptyStudioComicWorldDocument,
  type StudioComicWorldDocument,
  type StudioComicWorldSnapshot,
} from "@toonstudio/contracts/studio-comic-world";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildComicWorldCapabilitySql } from "../../../../../scripts/comic-world-database-contract.mjs";
import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import { validateRuntimeDatabaseRole } from "../../../../../scripts/validate-production-database-url.mjs";
import { configureApiBodyParserBoundary } from "../../config/api-body-parser-boundary";
import { createCsrfProtectionMiddleware } from "../../csrf-middleware";
import { dbPool } from "../../platform/database";
import { encryptSessionCookieToken, signSession } from "../../server/session";
import { revokeUserSessions } from "../../server/user-lifecycle";
import { resolveSessionCookieName } from "../../session-cookie";
import { sessionAuth } from "../../session-middleware";
import { PostgresStudioAiComicDirectorRepository } from "../studio-ai/studio-ai-comic-director.repository";
import { PostgresMeCharacterCanonRepository } from "./me-character-canon.repository";
import { MeComicWorldController } from "./me-comic-world.controller";
import { ME_COMIC_WORLD_REPOSITORY, PostgresMeComicWorldRepository } from "./me-comic-world.repository";

const databaseUrl = process.env.TEST_DATABASE_URL;
if (process.env.CI && !databaseUrl) throw new Error("세계관 저장소 검증에는 격리 TEST_DATABASE_URL이 필요합니다.");
const migration = readFileSync(new URL("../../platform/database/migrations/0159_comic_world_library.sql", import.meta.url), "utf8");
const clientTime = "2020-01-01T00:00:00.000Z";
function document(name = "달빛역"): StudioComicWorldDocument {
  return { version: 1, places: [{
    id: "same-place-id", instanceId: "client-instance", name, aliases: ["역"], description: "푸른 기둥이 있는 역", visualAnchors: ["왼쪽의 시계탑"],
    referenceImage: "/assets/station.png", rightsStatus: "allowed", canSendToExternalProvider: true, active: true, locked: true,
    revision: 999, createdAt: clientTime, updatedAt: clientTime,
  }], rules: [{ id: "moon", text: "밤에는 달이 두 개 뜬다.", active: true }] };
}

/** 일회용 DB의 실제 비소유 런타임 역할·쿠키 인증·CSRF 경계에서 정본을 저장한다. */
describe.skipIf(!databaseUrl)("세계관 실제 PostgreSQL·인증 HTTP", () => {
  let owner: Pool;
  let runtime: Pool;
  let repository: PostgresMeComicWorldRepository;
  let app: INestApplication;
  let baseUrl: string;
  const owners: string[] = [];
  const schema = `world_empty_${randomUUID().replaceAll("-", "")}`;
  let schemaCreated = false;

  async function newOwner() {
    const id = randomUUID();
    await owner.query('INSERT INTO public."user" (id, name, status, "sessionVersion") VALUES ($1,$2,\'active\',1)', [id, "세계관 검증"]);
    owners.push(id);
    return id;
  }
  function cookie(id: string) { return `${resolveSessionCookieName()}=${encryptSessionCookieToken(signSession(id, 1))}`; }
  async function request<T = Record<string, unknown>>(id: string | null, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(baseUrl, {
      method: body === undefined ? "GET" : "PUT",
      headers: {
        "content-type": "application/json", Origin: "http://localhost:5173",
        [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE,
        ...(id ? { Cookie: cookie(id) } : {}), ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, headers: response.headers, body: await response.json() as T };
  }

  beforeAll(async () => {
    validatePostgresIntegrationUrl(databaseUrl);
    const role = validateRuntimeDatabaseRole(process.env.TEST_RUNTIME_DATABASE_ROLE ?? process.env.STUDIO_LIVE_POSTGRES_RUNTIME_ROLE);
    owner = new Pool({ connectionString: databaseUrl, max: 3 });
    // 공식 bootstrap이 새 migration과 최소 권한을 모두 적용했는지 별도 보정 없이 확인한다.
    await owner.query(buildComicWorldCapabilitySql(role));
    runtime = new Pool({ connectionString: databaseUrl, options: `-c role=${role}`, max: 6 });
    expect((await runtime.query<{ current_user: string }>("SELECT current_user")).rows[0]?.current_user).toBe(role);
    repository = new PostgresMeComicWorldRepository(runtime);
    vi.stubEnv("AUTH_SESSION_SECRET", randomBytes(48).toString("base64url"));
    @Module({ controllers: [MeComicWorldController], providers: [{ provide: ME_COMIC_WORLD_REPOSITORY, useValue: repository }] })
    class ComicWorldHttpModule {}
    app = await NestFactory.create(ComicWorldHttpModule, { logger: false, bodyParser: false });
    app.setGlobalPrefix("api");
    app.use(sessionAuth);
    app.use(createCsrfProtectionMiddleware({ NODE_ENV: "test" }));
    configureApiBodyParserBoundary(app, null);
    await app.listen(0, "127.0.0.1");
    const address = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}/api/me/comic-world`;
  });
  afterAll(async () => {
    await app?.close(); await runtime?.end();
    if (owner) {
      if (owners.length) await owner.query('DELETE FROM public."user" WHERE id = ANY($1::text[])', [owners]);
      if (schemaCreated) await owner.query(`DROP SCHEMA "${schema}" CASCADE`);
      await owner.end();
    }
    await dbPool.end(); vi.unstubAllEnvs();
  });

  it("빈 schema에 적용하고 기존 문서가 생긴 뒤 재적용해도 그대로 보존한다", async () => {
    await owner.query(`CREATE SCHEMA "${schema}"; CREATE TABLE "${schema}"."user" (id text PRIMARY KEY); INSERT INTO "${schema}"."user" VALUES ('local-owner')`);
    schemaCreated = true;
    const scoped = migration.replaceAll("public.", `"${schema}".`);
    await owner.query(scoped);
    await owner.query(`INSERT INTO "${schema}".comic_world_library ("ownerId", revision, document) VALUES ('local-owner',3,$1::jsonb)`, [JSON.stringify(document())]);
    await owner.query(scoped);
    expect((await owner.query(`SELECT revision, document FROM "${schema}".comic_world_library`)).rows).toEqual([{ revision: 3, document: document() }]);
  });

  it("GET은 revision 0의 빈 문서를 반환하며 계정 자료를 자동 생성하지 않는다", async () => {
    const id = await newOwner();
    const result = await request<StudioComicWorldSnapshot>(id);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ownerId: id, revision: 0, document: emptyStudioComicWorldDocument(), updatedAt: null });
    expect(result.headers.get("cache-control")).toContain("private, no-store");
    expect((await owner.query('SELECT count(*)::int AS count FROM public.comic_world_library WHERE "ownerId"=$1', [id])).rows[0]?.count).toBe(0);
  });

  it("runtime 역할로 생성·수정·재시작 복원하며 소유자·생성시각 변경과 직접 삭제를 금지한다", async () => {
    const id = await newOwner();
    const first = await repository.save(id, 0, document());
    expect(first?.revision).toBe(1);
    expect(first?.document.places[0]).toMatchObject({ id: "same-place-id", name: "달빛역", revision: 1 });
    expect(first?.document.places[0]?.instanceId).toMatch(/^[0-9a-f-]{36}$/u);
    expect(first?.document.places[0]?.createdAt).not.toBe(clientTime);
    const changed = await repository.save(id, 1, document("새 이름"));
    expect(changed?.document.places[0]).toMatchObject({ name: "새 이름", revision: 2, instanceId: first?.document.places[0]?.instanceId, createdAt: first?.document.places[0]?.createdAt });
    expect(await new PostgresMeComicWorldRepository(runtime).get(id)).toEqual(changed);
    for (const sql of ['UPDATE public.comic_world_library SET "ownerId"=$1 WHERE "ownerId"=$1', 'UPDATE public.comic_world_library SET "createdAt"=clock_timestamp() WHERE "ownerId"=$1', 'DELETE FROM public.comic_world_library WHERE "ownerId"=$1']) {
      await expect(runtime.query(sql, [id])).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("동일 장소 ID도 계정별로 분리하고 캐릭터·회차별 바이블을 덮어쓰지 않는다", async () => {
    const a = await newOwner(), b = await newOwner();
    const canon = new PostgresMeCharacterCanonRepository(runtime);
    const canonicalCharacters = await canon.save(a, 0, emptyCharacterCanonDocument());
    const director = new PostgresStudioAiComicDirectorRepository(runtime);
    const session = await director.createSession(a, { payload: { storyText: "본편 원고", visualBible: { version: 1, entries: [{ id: "existing-location" }] } } });
    const first = await repository.save(a, 0, document("A 전용"));
    const second = await repository.save(b, 0, document("B 전용"));
    expect(first?.document.places[0]?.instanceId).not.toBe(second?.document.places[0]?.instanceId);
    await repository.save(a, 1, emptyStudioComicWorldDocument());
    expect((await repository.get(a)).document.places).toHaveLength(0);
    expect(await repository.get(b)).toEqual(second);
    expect(await canon.get(a)).toEqual(canonicalCharacters);
    expect(await director.getSession(a, session.id)).toEqual(session);
  });

  it("동시 최초 생성·동일 버전 수정은 각각 하나만 성공하며 지연 저장을 거절한다", async () => {
    const id = await newOwner();
    const created = await Promise.all([repository.save(id, 0, document("창 A")), repository.save(id, 0, document("창 B"))]);
    expect(created.filter(Boolean)).toHaveLength(1);
    const changed = await Promise.all([repository.save(id, 1, document("수정 A")), repository.save(id, 1, document("수정 B"))]);
    expect(changed.filter(Boolean)).toHaveLength(1);
    const latest = await repository.get(id);
    expect(latest.revision).toBe(2); expect(latest.document.places[0]?.revision).toBe(2);
    expect(await repository.save(id, 1, emptyStudioComicWorldDocument())).toBeNull();
    expect(await repository.get(id)).toEqual(latest);
  });

  it("권한 철회·비활성화를 잠금과 별도로 저장하고 오래된 허용 상태로 되돌리지 않는다", async () => {
    const id = await newOwner();
    const first = await repository.save(id, 0, document());
    expect(first).not.toBeNull();
    if (!first) throw new Error("최초 저장 실패");
    const prior = first.document.places[0]!;
    const revoked = await repository.save(id, 1, { ...first.document, places: [{ ...prior, rightsStatus: "blocked", canSendToExternalProvider: false, active: false }] });
    expect(revoked?.document.places[0]).toMatchObject({ locked: true, revision: 2, instanceId: prior.instanceId });
    expect(canSendStudioComicWorldPlace(revoked!.document.places[0]!)).toBe(false);
    expect(canSendStudioComicWorldPlace(prior)).toBe(true);
    expect(await repository.save(id, 1, first.document)).toBeNull();
    expect(await repository.get(id)).toEqual(revoked);
  });

  it("내용이 같으면 장소 메타데이터를 보존하고 ID 재생성에는 새 인스턴스를 부여한다", async () => {
    const id = await newOwner();
    const first = await repository.save(id, 0, document());
    if (!first) throw new Error("최초 저장 실패");
    const same = await repository.save(id, 1, document());
    expect(same?.document).toEqual(first.document);
    await repository.save(id, 2, emptyStudioComicWorldDocument());
    const restored = await repository.save(id, 3, first.document);
    expect(restored?.revision).toBe(4);
    expect(restored?.document.places[0]?.revision).toBe(1);
    expect(restored?.document.places[0]?.instanceId).not.toBe(first.document.places[0]?.instanceId);
  });

  it("실제 쿠키로 저장·다른 기기 복원하고 충돌에는 본인의 최신 문서를 돌려준다", async () => {
    const id = await newOwner();
    const body = { expectedOwnerId: id, baseRevision: 0, document: document() };
    const result = await request<StudioComicWorldSnapshot>(id, body);
    expect(result.status).toBe(200); expect(result.body.revision).toBe(1);
    expect((await request<StudioComicWorldSnapshot>(id)).body).toEqual(result.body);
    const conflict = await request(id, body);
    expect(conflict.status).toBe(409);
    expect(conflict.body).toMatchObject({ code: "world_revision_conflict", latest: result.body });
  });

  it("미인증·위조 헤더·폐기 쿠키·계정 변경·CSRF 없는 저장을 거절한다", async () => {
    const a = await newOwner(), b = await newOwner();
    const body = { expectedOwnerId: a, baseRevision: 0, document: document() };
    expect((await request(null)).status).toBe(401);
    expect((await request(null, undefined, { "x-user-id": a })).status).toBe(401);
    expect((await request(b, body)).status).toBe(403);
    expect((await request(a, body, { [TOONSPECTRUM_CSRF_HEADER]: "" })).status).toBe(403);
    const oldCookie = cookie(a); await revokeUserSessions(a);
    expect((await request(null, undefined, { Cookie: oldCookie })).status).toBe(401);
    expect((await repository.get(a)).revision).toBe(0); expect((await repository.get(b)).revision).toBe(0);
  });

  it("임시 이미지·권리 모순·오래된 형식·큰 문서는 HTTP 400이며 저장하지 않는다", async () => {
    const id = await newOwner();
    const original = document(); const place = original.places[0]!;
    for (const invalid of [
      { ...original, version: 2 }, { ...original, places: [{ ...place, referenceImage: "blob:https://example.test/local" }] },
      { ...original, places: [{ ...place, rightsStatus: "blocked" }] }, { ...original, places: [{ ...place, description: "가".repeat(4_001) }] },
      { ...original, places: Array.from({ length: 65 }, (_, i) => ({ ...place, id: `p-${i}`, instanceId: `i-${i}` })) },
    ]) expect((await request(id, { expectedOwnerId: id, baseRevision: 0, document: invalid })).status).toBe(400);
    expect((await repository.get(id)).revision).toBe(0);
  });

  it("저장 도중 오류가 나면 메타데이터·본문·자료실 버전을 모두 보존하고 재시도할 수 있다", async () => {
    const id = await newOwner();
    const first = await repository.save(id, 0, document());
    const name = `world_failure_${randomUUID().replaceAll("-", "")}`;
    await owner.query(`CREATE FUNCTION "${name}"() RETURNS trigger LANGUAGE plpgsql AS $fn$ BEGIN IF NEW."ownerId"='${id}' THEN RAISE EXCEPTION 'world-storage-fixture'; END IF; RETURN NEW; END $fn$`);
    await owner.query(`CREATE TRIGGER "${name}" BEFORE UPDATE ON public.comic_world_library FOR EACH ROW EXECUTE FUNCTION "${name}"()`);
    try {
      await expect(repository.save(id, 1, document("실패할 변경"))).rejects.toThrow("world-storage-fixture");
      expect(await repository.get(id)).toEqual(first);
    } finally {
      await owner.query(`DROP TRIGGER "${name}" ON public.comic_world_library`);
      await owner.query(`DROP FUNCTION "${name}"()`);
    }
    expect((await repository.save(id, 1, document("다시 저장")))?.revision).toBe(2);
  });

  it("읽을 수 없는 저장 문서를 빈 자료로 취급하거나 자동 덮어쓰지 않는다", async () => {
    const id = await newOwner();
    const first = await repository.save(id, 0, document());
    await owner.query('UPDATE public.comic_world_library SET document=$2::jsonb WHERE "ownerId"=$1', [id, JSON.stringify({ version: 99 })]);
    expect((await request(id)).status).toBe(500);
    expect((await request(id, { expectedOwnerId: id, baseRevision: 1, document: document() })).status).toBe(500);
    const stored = await owner.query('SELECT revision, document FROM public.comic_world_library WHERE "ownerId"=$1', [id]);
    expect(stored.rows[0]).toEqual({ revision: first?.revision, document: { version: 99 } });
  });
});
