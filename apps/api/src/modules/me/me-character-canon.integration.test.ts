import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";

import { Module, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { TOONSPECTRUM_CSRF_HEADER, TOONSPECTRUM_CSRF_HEADER_VALUE } from "@toonstudio/contracts/security/csrf";
import { emptyCharacterCanonDocument, type CharacterCanonDocument } from "@toonstudio/contracts/studio-character-canon";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildCharacterCanonCapabilitySql, buildCharacterCanonRuntimeAclSql } from "../../../../../scripts/character-canon-database-contract.mjs";
import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import { validateRuntimeDatabaseRole } from "../../../../../scripts/validate-production-database-url.mjs";
import { createCsrfProtectionMiddleware } from "../../csrf-middleware";
import { dbPool } from "../../platform/database";
import { encryptSessionCookieToken, signSession } from "../../server/session";
import { resolveSessionCookieName } from "../../session-cookie";
import { sessionAuth } from "../../session-middleware";
import { MeCharacterCanonController } from "./me-character-canon.controller";
import { ME_CHARACTER_CANON_REPOSITORY, PostgresMeCharacterCanonRepository } from "./me-character-canon.repository";

const databaseUrl = process.env.TEST_DATABASE_URL;
const migration = readFileSync(new URL("../../platform/database/migrations/0159_character_canon_library.sql", import.meta.url), "utf8");
const document = (name: string): CharacterCanonDocument => ({ ...emptyCharacterCanonDocument(), sheets: [{
  id: "same-character-id", name, appearance: "은발", outfit: "작업복", tags: [], referenceImage: null,
  referenceSource: null, referenceLabel: null, createdAt: "2026-12-09T00:00:00.000Z", updatedAt: "2026-12-09T00:00:00.000Z",
}] });

describe.skipIf(!databaseUrl)("캐논 실제 PostgreSQL·인증 HTTP", () => {
  let owner: Pool;
  let runtime: Pool;
  let repository: PostgresMeCharacterCanonRepository;
  let app: INestApplication;
  let baseUrl = "";
  let runtimeRole = "";
  const owners: string[] = [];
  const schema = `canon_empty_${randomUUID().replaceAll("-", "")}`;
  let schemaCreated = false;

  async function newOwner(): Promise<string> {
    const id = randomUUID();
    await owner.query('INSERT INTO public."user" (id, name, email, status, "sessionVersion") VALUES ($1, $2, $3, \'active\', 1)', [id, "자료실 검증", `${id}@example.test`]);
    owners.push(id);
    return id;
  }

  beforeAll(async () => {
    validatePostgresIntegrationUrl(databaseUrl);
    runtimeRole = validateRuntimeDatabaseRole(process.env.TEST_RUNTIME_DATABASE_ROLE ?? process.env.STUDIO_LIVE_POSTGRES_RUNTIME_ROLE);
    owner = new Pool({ connectionString: databaseUrl, max: 4 });
    await owner.query(migration);
    await owner.query(buildCharacterCanonRuntimeAclSql(runtimeRole));
    await owner.query(buildCharacterCanonCapabilitySql(runtimeRole));
    runtime = new Pool({ connectionString: databaseUrl, max: 4, options: `-c role=${runtimeRole}` });
    repository = new PostgresMeCharacterCanonRepository(runtime);
    @Module({ controllers: [MeCharacterCanonController], providers: [{ provide: ME_CHARACTER_CANON_REPOSITORY, useValue: repository }] })
    class CanonHttpModule {}
    app = await NestFactory.create(CanonHttpModule, { logger: false });
    app.setGlobalPrefix("api");
    app.use(sessionAuth);
    app.use(createCsrfProtectionMiddleware({ NODE_ENV: "test" }));
    await app.listen(0, "127.0.0.1");
    const address: AddressInfo = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${address.port}/api/me/canon-characters`;
  }, 30_000);

  afterAll(async () => {
    await app?.close();
    await runtime?.end();
    if (owner) {
      if (owners.length > 0) await owner.query('DELETE FROM public."user" WHERE id = ANY($1::text[])', [owners]);
      if (schemaCreated) await owner.query(`DROP SCHEMA "${schema}" CASCADE`);
      await owner.end();
    }
    await dbPool.end();
  });

  async function request(ownerId: string | null, body?: unknown, overrides: Record<string, string> = {}) {
    const response = await fetch(baseUrl, {
      method: body === undefined ? "GET" : "PUT",
      headers: {
        "Content-Type": "application/json", Origin: "http://localhost:5173",
        [TOONSPECTRUM_CSRF_HEADER]: TOONSPECTRUM_CSRF_HEADER_VALUE,
        ...(ownerId ? { Cookie: `${resolveSessionCookieName()}=${encryptSessionCookieToken(signSession(ownerId))}` } : {}),
        ...overrides,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, headers: response.headers, body: await response.json() };
  }

  it("빈 schema에 적용하고 기존 문서가 생긴 뒤 재적용해도 보존한다", async () => {
    await owner.query(`CREATE SCHEMA "${schema}"; CREATE TABLE "${schema}"."user" (id text PRIMARY KEY); INSERT INTO "${schema}"."user" VALUES ('local-owner')`);
    schemaCreated = true;
    const scopedMigration = migration.replaceAll("public.", `"${schema}".`);
    await owner.query(scopedMigration);
    await owner.query(`INSERT INTO "${schema}".character_canon_library ("ownerId", revision, document) VALUES ('local-owner', 3, $1::jsonb)`, [JSON.stringify(document("보존할 자료"))]);
    await owner.query(scopedMigration);
    const result = await owner.query(`SELECT revision, document FROM "${schema}".character_canon_library`);
    expect(result.rows).toEqual([{ revision: 3, document: document("보존할 자료") }]);
  });

  it("소유하지 않은 runtime 역할로 생성·수정하고 새 저장소 인스턴스에서 복원한다", async () => {
    const user = await newOwner();
    expect((await repository.get(user)).revision).toBe(0);
    expect((await repository.save(user, 0, document("처음")))?.revision).toBe(1);
    expect((await repository.save(user, 1, document("다음")))?.revision).toBe(2);
    const restarted = new PostgresMeCharacterCanonRepository(runtime);
    expect((await restarted.get(user)).document).toEqual(document("다음"));
    await expect(runtime.query('UPDATE public.character_canon_library SET "ownerId" = $1 WHERE "ownerId" = $1', [user])).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query('DELETE FROM public.character_canon_library WHERE "ownerId" = $1', [user])).rejects.toMatchObject({ code: "42501" });
  });

  it("같은 캐릭터 ID가 있어도 계정별 자료와 삭제를 분리한다", async () => {
    const a = await newOwner(), b = await newOwner();
    await repository.save(a, 0, document("A 전용")); await repository.save(b, 0, document("B 전용"));
    await repository.save(a, 1, emptyCharacterCanonDocument());
    expect((await repository.get(a)).document.sheets).toHaveLength(0);
    expect((await repository.get(b)).document).toEqual(document("B 전용"));
  });

  it("동시 최초 생성과 같은 revision의 동시 수정은 각각 한 건만 성공한다", async () => {
    const user = await newOwner();
    const created = await Promise.all([repository.save(user, 0, document("창 A")), repository.save(user, 0, document("창 B"))]);
    expect(created.filter(Boolean)).toHaveLength(1);
    const updated = await Promise.all([repository.save(user, 1, document("수정 A")), repository.save(user, 1, document("수정 B"))]);
    expect(updated.filter(Boolean)).toHaveLength(1);
    expect((await repository.get(user)).revision).toBe(2);
    expect(await repository.save(user, 1, emptyCharacterCanonDocument())).toBeNull();
    expect((await repository.get(user)).document.sheets).toHaveLength(1);
  });

  it("미인증·평문 사용자 헤더를 거절하고 실제 서명 쿠키로 복원한다", async () => {
    const user = await newOwner();
    expect((await request(null)).status).toBe(401);
    expect((await request(null, undefined, { "x-user-id": user })).status).toBe(401);
    const result = await request(user);
    expect(result.status).toBe(200); expect(result.body.ownerId).toBe(user);
    expect(result.headers.get("cache-control")).toContain("private, no-store");
  });

  it("쿠키 계정 변경·CSRF 없는 변경·잘못된 문서를 거절한다", async () => {
    const a = await newOwner(), b = await newOwner();
    const body = { expectedOwnerId: a, baseRevision: 0, document: document("A 초안") };
    expect((await request(b, body)).status).toBe(403);
    expect((await request(a, body, { [TOONSPECTRUM_CSRF_HEADER]: "" })).status).toBe(403);
    expect((await request(a, { ...body, document: { ...body.document, extra: true } })).status).toBe(400);
    expect((await repository.get(a)).revision).toBe(0); expect((await repository.get(b)).revision).toBe(0);
  });

  it("HTTP 저장·충돌·다른 기기 복원에서 같은 revision 계약을 지킨다", async () => {
    const user = await newOwner();
    const body = { expectedOwnerId: user, baseRevision: 0, document: document("복원할 시트") };
    expect((await request(user, body)).status).toBe(200);
    const conflict = await request(user, body);
    expect(conflict.status).toBe(409); expect(conflict.body.latest.revision).toBe(1);
    expect((await request(user)).body.document).toEqual(body.document);
  });
});
