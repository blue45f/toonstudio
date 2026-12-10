import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { buildMarketplaceReviewCurationRuntimeAclSql } from "../../../scripts/lib/production-db-migrations-review-curation-acl.mjs";
import { validatePostgresIntegrationUrl } from "../../../scripts/run-postgres-integration-tests.mjs";

/** 명시적인 로컬 테스트 DB 안의 새 schema/role만 생성·삭제한다. 환경 미지정은 성공이나 skip이 아니다. */
const target = process.env.TEST_DATABASE_URL?.trim();
if (!target) throw new Error("격리 TEST_DATABASE_URL이 필요합니다.");
const validated = validatePostgresIntegrationUrl(target);
if (!validated.loopback || !/(?:^|[_-])(?:test|testing|ci|integration)(?:$|[_-])/iu.test(validated.databaseName)
  || /(?:^|[_-])(?:prod|production)(?:$|[_-])/iu.test(validated.databaseName)) {
  throw new Error("폐기 가능한 로컬 테스트 DB만 허용합니다.");
}
process.env.DATABASE_URL = target;
const schemaName = `market_curation_${randomUUID().replaceAll("-", "")}`;
const role = `curation_runtime_${randomUUID().replaceAll("-", "")}`;
const quotedSchema = `"${schemaName}"`;
const quotedRole = `"${role}"`;
const root = new Pool({ connectionString: target, max: 1 });
const owner = new Pool({ connectionString: target, options: `-c search_path=${schemaName}`, max: 3 });
const runtime = new Pool({ connectionString: target, options: `-c search_path=${schemaName} -c role=${role}`, max: 4 });
const checks: string[] = [];
let schemaCreated = false;
let roleCreated = false;
const startedAt = new Date().toISOString();

function status(expected: number) {
  // ESM CLI와 CJS API의 클래스 객체 일치 대신 실제 HTTP 오류 계약을 검증한다.
  return (error: unknown) => error instanceof Error && "getStatus" in error
    && typeof error.getStatus === "function" && error.getStatus() === expected;
}
async function check(name: string, run: () => Promise<void>) {
  await run();
  checks.push(name);
}
async function count(table: "creator_marketplace_review_curation" | "creator_marketplace_review_curation_audit", id: string) {
  const result = await owner.query<{ count: number }>(`SELECT count(*)::int AS count FROM ${table} WHERE "reviewId"=$1`, [id]);
  return result.rows[0]?.count ?? 0;
}
async function main() {
  const databaseModule = await import("../src/platform/database/index.ts");
  try {
    await root.query(`CREATE SCHEMA ${quotedSchema}`);
    schemaCreated = true;
    await root.query(`CREATE ROLE ${quotedRole} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
    roleCreated = true;
    await owner.query(`
      CREATE TABLE "user" ("id" text PRIMARY KEY, "role" text NOT NULL, "status" text NOT NULL DEFAULT 'active', "deletedAt" timestamp);
      CREATE TABLE review (
        "id" text PRIMARY KEY, "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
        "titleId" text NOT NULL, "rating" integer NOT NULL, "hidden" boolean NOT NULL DEFAULT false
      );
    `);
    const migration = (await readFile(new URL("../src/platform/database/migrations/0162_marketplace_review_curation.sql", import.meta.url), "utf8"))
      .replaceAll("public.", `${quotedSchema}.`);
    await owner.query(migration);
    await owner.query(buildMarketplaceReviewCurationRuntimeAclSql(role).replaceAll("public.", `${quotedSchema}.`));
    await owner.query(`
      GRANT USAGE ON SCHEMA ${quotedSchema} TO ${quotedRole};
      GRANT SELECT, UPDATE("status") ON "user" TO ${quotedRole};
      GRANT SELECT, UPDATE("hidden") ON review TO ${quotedRole};
      INSERT INTO "user"("id","role","status","deletedAt") VALUES
        ('admin','admin','active',null), ('admin-two','admin','active',null),
        ('operator','operator','active',null), ('owner','user','active',null),
        ('publisher','creator','active',null), ('suspended','admin','suspended',null),
        ('deleted','admin','active',now()), ('revoked','admin','active',null);
    `);
    const prefix = "toonspectrum:market-package:";
    for (const [id, hidden, title] of [
      ["race", false, `${prefix}race`], ["overflow", false, `${prefix}overflow`],
      ["revoked-review", false, `${prefix}revoked`], ["hidden", true, `${prefix}hidden`],
      ["normal", false, `${prefix}normal`], ["foreign", false, "ordinary-content"],
    ] as const) {
      await owner.query('INSERT INTO review("id","userId","titleId","rating","hidden") VALUES ($1,$2,$3,$4,$5)',
        [id, "owner", title, 40, hidden]);
    }
    const schema = await import("../src/platform/database/schema/index.ts");
    const database = drizzle(runtime, { schema });
    const { CreatorMarketplaceReviewCurationRepository } = await import("../src/modules/creator-marketplace/creator-marketplace-review-curation.repository.ts");
    const { loadCreatorMarketplaceReviewCurations } = await import("../src/modules/creator-marketplace/creator-marketplace-review-curation-query.ts");
    const repository = new CreatorMarketplaceReviewCurationRepository(database);
    const input = { placement: "featured" as const, expectedRevision: 0, reason: "구체적인 사용 경험" };

    await check("미지정 조회는 normal/0이며 데이터베이스에 새 행을 만들지 않는다", async () => {
      assert.deepEqual(await repository.get("race", "admin"), {
        reviewId: "race", placement: "normal", revision: 0, reason: null, updatedBy: null, updatedAt: null,
      });
      assert.equal(await count("creator_marketplace_review_curation", "race"), 0);
    });
    await check("소유자·판매자·정지·탈퇴·없는 계정은 실제 DB 권한 판정에서 거부한다", async () => {
      for (const actor of ["owner", "publisher", "suspended", "deleted", "missing"]) {
        await assert.rejects(repository.get("race", actor), status(403));
        await assert.rejects(repository.set("race", actor, input), status(403));
      }
      assert.equal(await count("creator_marketplace_review_curation_audit", "race"), 0);
    });
    await check("일반 콘텐츠 후기와 없는 후기는 관리자가 요청해도 마켓 경로로 지정하지 못한다", async () => {
      for (const id of ["foreign", "missing"]) {
        await assert.rejects(repository.get(id, "admin"), status(404));
        await assert.rejects(repository.set(id, "admin", input), status(404));
      }
    });
    await check("동일 후기 최초 지정의 동시 expectedRevision 0은 한 상태·한 감사만 저장한다", async () => {
      const results = await Promise.allSettled([
        repository.set("race", "admin", input),
        repository.set("race", "admin-two", { ...input, placement: "deprioritized", reason: "검토가 필요한 후기" }),
      ]);
      assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
      const rejected = results.find((result) => result.status === "rejected");
      assert.ok(rejected?.status === "rejected" && status(409)(rejected.reason));
      const saved = await repository.get("race", "admin");
      assert.equal(saved.revision, 1);
      assert.equal(await count("creator_marketplace_review_curation", "race"), 1);
      const audit = await owner.query('SELECT "previousPlacement","placement","previousRevision","revision","actorId","reason" FROM creator_marketplace_review_curation_audit WHERE "reviewId"=$1', ["race"]);
      assert.deepEqual(audit.rows, [{ previousPlacement: "normal", placement: saved.placement,
        previousRevision: 0, revision: 1, actorId: saved.updatedBy, reason: saved.reason }]);
    });
    await check("오래된 revision의 재전송은 409이며 감사 이력이 늘지 않는다", async () => {
      await assert.rejects(repository.set("race", "admin", input), status(409));
      assert.equal(await count("creator_marketplace_review_curation_audit", "race"), 1);
    });
    await check("운영자의 기본 위치 복귀도 동일한 최소 컬럼 ACL 아래 새 이력을 남긴다", async () => {
      const saved = await repository.set("race", "operator", { placement: "normal", expectedRevision: 1, reason: "기본 위치로 복원" });
      assert.equal(saved.revision, 2);
      assert.equal(saved.placement, "normal");
      assert.equal(saved.updatedBy, "operator");
      assert.equal(await count("creator_marketplace_review_curation_audit", "race"), 2);
      assert.deepEqual((await owner.query('SELECT "rating","hidden" FROM review WHERE "id"=$1', ["race"])).rows, [{ rating: 40, hidden: false }]);
    });
    await check("같은 위치를 명시적으로 다시 지정하면 새 사유와 revision을 보존한다", async () => {
      const saved = await repository.set("race", "operator", { placement: "normal", expectedRevision: 2, reason: "검토 후 기본 위치 유지" });
      assert.equal(saved.revision, 3);
      assert.equal(saved.reason, "검토 후 기본 위치 유지");
      assert.equal(await count("creator_marketplace_review_curation_audit", "race"), 3);
    });
    await check("감사 INSERT 오류는 같은 transaction의 상태 변경까지 롤백한다", async () => {
      await owner.query(`
        CREATE FUNCTION curation_fixture_audit_failure() RETURNS trigger LANGUAGE plpgsql AS $fixture$
        BEGIN
          IF NEW."reason" = 'forced-audit-failure' THEN RAISE EXCEPTION 'fixture audit failure'; END IF;
          RETURN NEW;
        END $fixture$;
        CREATE TRIGGER curation_fixture_audit_failure BEFORE INSERT ON creator_marketplace_review_curation_audit
          FOR EACH ROW EXECUTE FUNCTION curation_fixture_audit_failure();
      `);
      const before = await repository.get("race", "admin");
      await assert.rejects(repository.set("race", "admin", {
        placement: "featured", expectedRevision: 3, reason: "forced-audit-failure",
      }));
      assert.deepEqual(await repository.get("race", "admin"), before);
      assert.equal(await count("creator_marketplace_review_curation_audit", "race"), 3);
      await owner.query("DROP TRIGGER curation_fixture_audit_failure ON creator_marketplace_review_curation_audit");
    });
    await check("최대 int revision은 오버플로 대신 409로 종료한다", async () => {
      await owner.query('INSERT INTO creator_marketplace_review_curation("reviewId","placement","revision","reason","updatedBy") VALUES ($1,$2,$3,$4,$5)',
        ["overflow", "normal", 2_147_483_647, "경계 fixture", "admin"]);
      await assert.rejects(repository.set("overflow", "admin", {
        ...input, expectedRevision: 2_147_483_647,
      }), status(409));
      assert.equal(await count("creator_marketplace_review_curation_audit", "overflow"), 0);
    });
    await check("관리자 행 잠금 대기 중 권한 철회가 완료되면 변경을 거부한다", async () => {
      const blocker = await owner.connect();
      let pending: Promise<unknown> | undefined;
      try {
        await blocker.query("BEGIN");
        const pid = (await blocker.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]?.pid;
        await blocker.query('UPDATE "user" SET "role"=$1 WHERE "id"=$2', ["user", "revoked"]);
        pending = repository.set("revoked-review", "revoked", input).catch((error: unknown) => error);
        let blocked = false;
        for (let attempt = 0; attempt < 100 && !blocked; attempt++) {
          blocked = (await root.query<{ blocked: boolean }>("SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))) AS blocked", [pid])).rows[0]?.blocked ?? false;
          if (!blocked) await new Promise((resolve) => setTimeout(resolve, 10));
        }
        assert.equal(blocked, true);
        await blocker.query("COMMIT");
        assert.ok(status(403)(await pending));
        assert.equal(await count("creator_marketplace_review_curation", "revoked-review"), 0);
      } finally {
        await blocker.query("ROLLBACK");
        blocker.release();
        await pending;
      }
    });
    await check("운영자 계정 삭제 뒤에도 현재 상태와 감사의 actor 문자열이 유지된다", async () => {
      await owner.query('DELETE FROM "user" WHERE "id"=$1', ["operator"]);
      const state = await repository.get("race", "admin");
      assert.equal(state.updatedBy, "operator");
      assert.equal((await owner.query('SELECT count(*)::int AS n FROM creator_marketplace_review_curation_audit WHERE "actorId"=$1', ["operator"])).rows[0]?.n, 2);
    });
    await check("감사 UPDATE·DELETE·TRUNCATE는 소유자 연결에서도 trigger가 거부한다", async () => {
      for (const statement of [
        'UPDATE creator_marketplace_review_curation_audit SET "reason"=\'changed\'',
        "DELETE FROM creator_marketplace_review_curation_audit",
        "TRUNCATE creator_marketplace_review_curation_audit",
      ]) {
        await assert.rejects(owner.query(statement), { code: "55000" });
      }
      assert.equal(await count("creator_marketplace_review_curation_audit", "race"), 3);
    });
    await check("runtime은 후기 identity UPDATE와 상태 DELETE 및 감사 변경 권한이 없다", async () => {
      for (const statement of [
        'UPDATE creator_marketplace_review_curation SET "reviewId"="reviewId"',
        "DELETE FROM creator_marketplace_review_curation",
        'UPDATE creator_marketplace_review_curation_audit SET "reason"=\'changed\'',
        "DELETE FROM creator_marketplace_review_curation_audit",
        "TRUNCATE creator_marketplace_review_curation_audit",
      ]) await assert.rejects(runtime.query(statement), { code: "42501" });
    });
    await check("공개 batch는 숨김·타영역을 제외하고 사유·처리자를 반환하지 않는다", async () => {
      await repository.set("hidden", "admin", input);
      const values = await loadCreatorMarketplaceReviewCurations(["race", "normal", "hidden", "foreign", "missing"], database);
      assert.deepEqual([...values.keys()].sort(), ["normal", "race"]);
      assert.deepEqual(values.get("race"), { placement: "normal", revision: 3 });
      assert.deepEqual(values.get("normal"), { placement: "normal", revision: 0 });
      assert.ok(!JSON.stringify([...values]).includes("operator"));
      assert.ok(!JSON.stringify([...values]).includes("검토"));
    });
    await check("migration 재실행은 이력을 유지하고 기본 익명 접근을 허용하지 않는다", async () => {
      await owner.query(migration);
      assert.equal(await count("creator_marketplace_review_curation_audit", "race"), 3);
      const security = await root.query<{ relname: string; relrowsecurity: boolean; public_grants: number }>(`
        SELECT c.relname,c.relrowsecurity,
          (SELECT count(*)::int FROM aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) AS public_grants
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname=$1 AND c.relname=ANY($2::text[])
      `, [schemaName, ["creator_marketplace_review_curation", "creator_marketplace_review_curation_audit"]]);
      assert.equal(security.rows.length, 2);
      for (const row of security.rows) {
        assert.equal(row.relrowsecurity, true);
        assert.equal(row.public_grants, 0);
      }
    });
    await check("후기 삭제는 현재 위치만 없애고 당시 감사 이력을 보존한다", async () => {
      await owner.query('DELETE FROM review WHERE "id"=$1', ["race"]);
      assert.equal(await count("creator_marketplace_review_curation", "race"), 0);
      assert.equal(await count("creator_marketplace_review_curation_audit", "race"), 3);
      await assert.rejects(repository.get("race", "admin"), status(404));
    });
  } finally {
    await runtime.end();
    await owner.end();
    await databaseModule.dbPool.end();
    if (schemaCreated) await root.query(`DROP SCHEMA ${quotedSchema} CASCADE`);
    if (roleCreated) await root.query(`DROP ROLE ${quotedRole}`);
    await root.end();
  }
  console.log(JSON.stringify({ passed: true, startedAt, finishedAt: new Date().toISOString(), checks }, null, 2));
}

await main();
