import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  VITEST_VALIDATED_REMOTE_DATABASE_MARKER,
  validatePostgresIntegrationUrl,
} from "./run-postgres-integration-tests.mjs";
import {
  buildStudioAiPersistenceRuntimeAclSql,
  buildStudioAiPersistenceRuntimeAclViolationSql,
} from "./studio-ai-persistence-runtime-acl.mjs";

const target = process.env.TEST_DATABASE_URL?.trim();
const suffix = randomUUID().replaceAll("-", "");
const schema = `ai_persistence_${suffix}`;
const migrationRole = `ai_migrator_${suffix}`;
const runtimeRole = `ai_runtime_${suffix}`;
const publicProbeRole = `ai_public_probe_${suffix}`;
const tables = ["studio_layered_stage_job", "studio_scenario_project", "studio_scenario_dispatch", "studio_3d_generation_jobs", "studio_3d_generation_artifacts", "studio_3d_generation_provider_identities"];
const scoped = (sql) => sql.replaceAll("public.", `${schema}.`);
const migrations = ["0155_studio_layered_stage_job", "0156_studio_scenario_project", "0171_studio_3d_generation_storage"].map((name) =>
  readFileSync(new URL(`../apps/api/src/platform/database/migrations/${name}.sql`, import.meta.url), "utf8"),
);
const hash = (character) => character.repeat(64);

// 명시적으로 선택한 일회용 DB 안에만 임의 스키마와 역할을 만들며 운영 URL은 연결 전에 거부한다.
describe.skipIf(!target)("Studio AI 저장소의 기존 DB 증분 업그레이드 권한", () => {
  let admin;
  let migrator;
  let runtime;
  let publicProbe;
  let schemaCreated = false;
  const createdRoles = [];

  beforeAll(async () => {
    validatePostgresIntegrationUrl(target, {
      allowRemoteTestDatabase: process.env[VITEST_VALIDATED_REMOTE_DATABASE_MARKER] === "true",
    });
    admin = new pg.Client({ connectionString: target });
    await admin.connect();
    const capability = await admin.query(
      "SELECT rolsuper OR rolcreaterole AS allowed FROM pg_catalog.pg_roles WHERE rolname = current_user",
    );
    if (!capability.rows[0]?.allowed) {
      throw new Error("Studio AI 권한 통합 테스트의 일회용 DB 계정에는 CREATEROLE 권한이 필요합니다.");
    }
    for (const role of [migrationRole, runtimeRole, publicProbeRole]) {
      await admin.query(`CREATE ROLE ${role} NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`);
      createdRoles.push(role);
      await admin.query(`GRANT ${role} TO CURRENT_USER`);
    }
    async function connectAs(role) {
      const client = new pg.Client({ connectionString: target, options: `-c search_path=${schema},pg_catalog` });
      await client.connect();
      try {
        await client.query(`SET ROLE ${role}`);
        expect((await client.query("SELECT current_user AS role")).rows[0].role).toBe(role);
        return client;
      } catch (error) {
        await client.end();
        throw error;
      }
    }
    migrator = await connectAs(migrationRole);
    runtime = await connectAs(runtimeRole);
    publicProbe = await connectAs(publicProbeRole);
  });

  beforeEach(async () => {
    await admin.query(`CREATE SCHEMA ${schema} AUTHORIZATION ${migrationRole}`);
    schemaCreated = true;
    await migrator.query(`
      CREATE TABLE "user" (id text PRIMARY KEY);
      CREATE TABLE prior_migration_record (id text PRIMARY KEY, value text NOT NULL);
      INSERT INTO "user" VALUES ('owner'), ('other');
      INSERT INTO prior_migration_record VALUES ('existing', '기존 저장 자료');
      GRANT USAGE ON SCHEMA ${schema} TO ${runtimeRole}, ${publicProbeRole};
      GRANT SELECT ON "user" TO ${runtimeRole};
      GRANT SELECT, INSERT, UPDATE, DELETE ON prior_migration_record TO ${runtimeRole};
    `);
    for (const migration of migrations) await migrator.query(scoped(migration));
    const owners = await admin.query(`
      SELECT relation.relname AS name, owner_role.rolname AS owner
      FROM pg_catalog.pg_class AS relation
      JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      JOIN pg_catalog.pg_roles AS owner_role ON owner_role.oid = relation.relowner
      WHERE namespace.nspname = $1 AND relation.relname = ANY($2::text[])
      ORDER BY relation.relname
    `, [schema, tables]);
    expect(owners.rows).toEqual([...tables].sort().map((name) => ({ name, owner: migrationRole })));
  });

  afterEach(async () => {
    await runtime?.query("ROLLBACK");
    await migrator?.query("ROLLBACK");
    if (schemaCreated) {
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      schemaCreated = false;
    }
  });

  afterAll(async () => {
    await runtime?.end();
    await publicProbe?.end();
    await migrator?.end();
    if (admin) {
      try {
        if (schemaCreated) await admin.query(`DROP SCHEMA ${schema} CASCADE`);
        for (const role of createdRoles.toReversed()) await admin.query(`DROP ROLE ${role}`);
      } finally {
        await admin.end();
      }
    }
  });

  async function aclInvalid() {
    const result = await migrator.query(`SELECT ${scoped(buildStudioAiPersistenceRuntimeAclViolationSql(runtimeRole))} AS invalid`);
    return result.rows[0].invalid;
  }

  async function applyRuntimeAcl() {
    await migrator.query(scoped(buildStudioAiPersistenceRuntimeAclSql(runtimeRole)));
  }

  async function insertRuntimeRecords() {
    await runtime.query(`
      INSERT INTO studio_layered_stage_job
        (id, user_id, key_hash, request_hash, payload, claim_token, claim_until)
      VALUES ('stage-job', 'owner', $1, $2, $3, 'claim-first', clock_timestamp() + interval '5 minutes')
      RETURNING *
    `, [hash("a"), hash("b"), { steps: [{ id: "lineart", state: "pending" }] }]);
    await runtime.query(`
      INSERT INTO studio_scenario_project (user_id, project_id, revision, graph, graph_hash)
      VALUES ('owner', 'scenario-project', 1, $1, $2) RETURNING *
    `, [{ title: "저장된 원고", sourceText: "장면 1. 원문" }, hash("c")]);
    await runtime.query(`
      INSERT INTO studio_scenario_dispatch
        (id, user_id, project_id, project_revision, key_hash, request_hash, state)
      VALUES ('dispatch-job', 'owner', 'scenario-project', 1, $1, $2, 'submitting')
      ON CONFLICT (user_id, key_hash) DO NOTHING RETURNING *
    `, [hash("d"), hash("e")]);
    await runtime.query(`INSERT INTO studio_3d_generation_jobs VALUES
      ('job', 'owner', 'idem', 1, 'pending', 1, 1, '{}'::jsonb)`);
    await runtime.query(`INSERT INTO studio_3d_generation_artifacts VALUES
      ('revision', 'job', 'hash', 1, 'model/gltf-binary', 'object', '{}'::jsonb, '\\x01', 1)`);
    await runtime.query(`INSERT INTO studio_3d_generation_provider_identities VALUES ('job', 'sealed', 1)`);
  }

  async function snapshot() {
    const result = {};
    for (const table of tables) {
      result[table] = (await runtime.query(`SELECT to_jsonb(record) AS value FROM ${table} AS record ORDER BY to_jsonb(record)::text`))
        .rows.map((row) => row.value);
    }
    return result;
  }

  it("기존 테이블만 권한이 있는 상태에서 새 저장소의 권한 누락을 검출한다", async () => {
    expect((await runtime.query("SELECT value FROM prior_migration_record WHERE id = 'existing'")).rows[0].value)
      .toBe("기존 저장 자료");
    expect(await aclInvalid()).toBe(true);
    for (const table of tables) {
      await expect(runtime.query(`SELECT * FROM ${table} LIMIT 1`)).rejects.toMatchObject({ code: "42501" });
    }
    await expect(insertRuntimeRecords()).rejects.toMatchObject({ code: "42501" });
    await applyRuntimeAcl();
    expect(await aclInvalid()).toBe(false);
    await insertRuntimeRecords();
    for (const rows of Object.values(await snapshot())) expect(rows).toHaveLength(1);
    expect((await runtime.query("SELECT value FROM prior_migration_record WHERE id = 'existing'")).rows[0].value)
      .toBe("기존 저장 자료");
  });

  it("비소유자 역할로 작업 잠금·체크포인트·원고 리비전·실행 상태를 갱신한다", async () => {
    await applyRuntimeAcl();
    await insertRuntimeRecords();
    await runtime.query("BEGIN");
    try {
      expect((await runtime.query("SELECT id FROM studio_layered_stage_job WHERE id = 'stage-job' FOR UPDATE")).rowCount).toBe(1);
      await runtime.query(`
        UPDATE studio_layered_stage_job
        SET payload = $1, claim_token = 'claim-next', claim_until = clock_timestamp() + interval '5 minutes',
            updated_at = clock_timestamp()
        WHERE id = 'stage-job' AND user_id = 'owner'
      `, [{ steps: [{ id: "lineart", state: "succeeded", asset: { id: "preserved-result" } }] }]);
      expect((await runtime.query("SELECT project_id FROM studio_scenario_project WHERE user_id = 'owner' FOR UPDATE")).rowCount)
        .toBe(1);
      await runtime.query(`
        UPDATE studio_scenario_project
        SET revision = 2, graph = $1, graph_hash = $2, updated_at = clock_timestamp()
        WHERE user_id = 'owner' AND project_id = 'scenario-project' AND revision = 1
      `, [{ title: "수정된 원고", sourceText: "장면 1. 수정본" }, hash("f")]);
      await runtime.query(`
        UPDATE studio_scenario_dispatch
        SET state = 'accepted', prompt_id = 'accepted-provider-job', origin = 'https://provider.example.test',
            updated_at = clock_timestamp()
        WHERE id = 'dispatch-job' AND user_id = 'owner'
      `);
      await runtime.query("COMMIT");
    } catch (error) {
      await runtime.query("ROLLBACK");
      throw error;
    }
    await runtime.query(`
      UPDATE studio_layered_stage_job SET claim_token = NULL, claim_until = NULL, updated_at = clock_timestamp()
      WHERE id = 'stage-job' AND claim_token = 'claim-next'
    `);
    const records = await snapshot();
    expect(records.studio_layered_stage_job[0]).toMatchObject({
      user_id: "owner", key_hash: hash("a"), request_hash: hash("b"), claim_token: null, claim_until: null,
      payload: { steps: [{ id: "lineart", state: "succeeded", asset: { id: "preserved-result" } }] },
    });
    expect(records.studio_scenario_project[0]).toMatchObject({
      revision: 2, graph: { title: "수정된 원고", sourceText: "장면 1. 수정본" }, graph_hash: hash("f"),
    });
    expect(records.studio_scenario_dispatch[0]).toMatchObject({
      state: "accepted", project_revision: 1, prompt_id: "accepted-provider-job", origin: "https://provider.example.test",
    });
    expect(await aclInvalid()).toBe(false);
  });

  it("3D 생성 작업·아티팩트·공급자 식별자는 초기 준비 및 재실행에서 실제 SQL 권한을 지킨다", async () => {
    await applyRuntimeAcl();
    await runtime.query(`SELECT job.job_id, job.user_id, job.idempotency_key_hash, job.generation,
      job.state, job.created_at_ms, job.updated_at_ms, job.record_json,
      artifact.revision_id, artifact.source_job_id, artifact.content_hash_sha256,
      artifact.byte_length, artifact.mime_type, artifact.object_key, artifact.revision_json,
      artifact.artifact_bytes, artifact.created_at_ms
      FROM studio_3d_generation_jobs AS job CROSS JOIN studio_3d_generation_artifacts AS artifact LIMIT 0`);
    await runtime.query("SELECT job_id, sealed_identity, updated_at_ms FROM studio_3d_generation_provider_identities LIMIT 0");
    await insertRuntimeRecords();
    await runtime.query(`INSERT INTO studio_3d_generation_jobs VALUES
      ('job', 'owner', 'idem', 2, 'ready', 1, 2, '{"state":"ready"}'::jsonb)
      ON CONFLICT (job_id) DO UPDATE SET generation=EXCLUDED.generation, state=EXCLUDED.state,
      updated_at_ms=EXCLUDED.updated_at_ms, record_json=EXCLUDED.record_json
      WHERE studio_3d_generation_jobs.generation <= EXCLUDED.generation`);
    await expect(runtime.query(`INSERT INTO studio_3d_generation_jobs VALUES
      ('job2', 'owner', 'idem', 1, 'pending', 1, 1, '{}'::jsonb)`)).rejects.toMatchObject({ code: "23505" });
    await expect(runtime.query(`INSERT INTO studio_3d_generation_artifacts VALUES
      ('revision2', 'job', 'hash', 1, 'model/gltf-binary', 'object', '{}'::jsonb, '\\x01', 1)`)).rejects.toMatchObject({ code: "23505" });
    await expect(runtime.query(`INSERT INTO studio_3d_generation_artifacts VALUES
      ('revision3', 'missing', 'hash2', 1, 'model/gltf-binary', 'object', '{}'::jsonb, '\\x01', 1)`)).rejects.toMatchObject({ code: "23503" });
    await runtime.query("INSERT INTO studio_3d_generation_provider_identities VALUES ('job','sealed-new',2) ON CONFLICT (job_id) DO UPDATE SET sealed_identity=EXCLUDED.sealed_identity, updated_at_ms=EXCLUDED.updated_at_ms");
    await expect(runtime.query("UPDATE studio_3d_generation_provider_identities SET job_id='other'")).rejects.toMatchObject({ code: "42501" });
    await expect(publicProbe.query("SELECT sealed_identity FROM studio_3d_generation_provider_identities")).rejects.toMatchObject({ code: "42501" });
    const before = await snapshot();
    await migrator.query(scoped(migrations.at(-1)));
    await applyRuntimeAcl();
    expect(await snapshot()).toEqual(before);
    expect(await aclInvalid()).toBe(false);
    expect((await runtime.query("DELETE FROM studio_3d_generation_provider_identities WHERE job_id='job'")).rowCount).toBe(1);
    expect((await runtime.query("SELECT COUNT(*)::int AS n FROM studio_3d_generation_jobs")).rows[0].n).toBe(1);
  });

  it("식별자·요청 해시·생성 시각 변경과 직접 삭제·TRUNCATE를 거부한다", async () => {
    await applyRuntimeAcl();
    await insertRuntimeRecords();
    const before = await snapshot();
    const immutable = {
      studio_layered_stage_job: ["id", "user_id", "key_hash", "request_hash", "created_at"],
      studio_scenario_project: ["user_id", "project_id", "created_at"],
      studio_scenario_dispatch: ["id", "user_id", "project_id", "project_revision", "key_hash", "request_hash", "created_at"],
      studio_3d_generation_jobs: ["job_id", "user_id", "idempotency_key_hash", "created_at_ms"],
      studio_3d_generation_artifacts: ["revision_id", "source_job_id", "content_hash_sha256", "artifact_bytes"],
    };
    for (const [table, columns] of Object.entries(immutable)) {
      for (const column of columns) {
        await expect(runtime.query(`UPDATE ${table} SET ${column} = ${column}`)).rejects.toMatchObject({ code: "42501" });
      }
      await expect(runtime.query(`DELETE FROM ${table}`)).rejects.toMatchObject({ code: "42501" });
    }
    await expect(runtime.query(`TRUNCATE ${tables.join(", ")}`)).rejects.toMatchObject({ code: "42501" });
    expect(await snapshot()).toEqual(before);
  });

  it.each([
    { name: "PUBLIC의 테이블 읽기", grant: "GRANT SELECT ON studio_layered_stage_job TO PUBLIC", probe: "payload" },
    { name: "PUBLIC의 열 읽기", grant: "GRANT SELECT (request_hash) ON studio_layered_stage_job TO PUBLIC", probe: "request_hash" },
    { name: "테이블 권한 재위임", grant: `GRANT SELECT ON studio_layered_stage_job TO ${runtimeRole} WITH GRANT OPTION` },
    { name: "열 권한 재위임", grant: `GRANT UPDATE (payload) ON studio_layered_stage_job TO ${runtimeRole} WITH GRANT OPTION` },
    { name: "불변 열 쓰기", grant: `GRANT UPDATE (request_hash) ON studio_layered_stage_job TO ${runtimeRole}` },
    { name: "전체 쓰기와 삭제", grant: `GRANT UPDATE, DELETE, TRUNCATE ON studio_layered_stage_job TO ${runtimeRole}` },
  ])("$name 권한 이탈을 탐지하고 저장 자료를 보존하며 회수한다", async ({ grant, probe }) => {
    await applyRuntimeAcl();
    await insertRuntimeRecords();
    const before = await snapshot();
    await migrator.query(grant);
    expect(await aclInvalid()).toBe(true);
    if (probe) expect((await publicProbe.query(`SELECT ${probe} FROM studio_layered_stage_job`)).rowCount).toBe(1);
    await applyRuntimeAcl();
    expect(await aclInvalid()).toBe(false);
    await expect(publicProbe.query("SELECT request_hash FROM studio_layered_stage_job")).rejects.toMatchObject({ code: "42501" });
    const privileges = await migrator.query(`
      SELECT has_table_privilege($1::text, $2::text, 'SELECT WITH GRANT OPTION') AS table_regrant,
             has_column_privilege($1::text, $2::text, 'payload', 'UPDATE WITH GRANT OPTION') AS column_regrant
    `, [runtimeRole, `${schema}.studio_layered_stage_job`]);
    expect(privileges.rows[0]).toEqual({ table_regrant: false, column_regrant: false });
    expect(await snapshot()).toEqual(before);
  });

  it("PG17의 runtime·PUBLIC MAINTAIN을 회수하고 PG16에서는 미지원 권한을 평가하지 않는다", async () => {
    await applyRuntimeAcl();
    await insertRuntimeRecords();
    const before = await snapshot();
    const version = Number((await migrator.query("SHOW server_version_num")).rows[0].server_version_num);
    expect(Number.isSafeInteger(version)).toBe(true);
    const privilegeQuery = `
      SELECT has_table_privilege($1::text, $2::text, 'MAINTAIN') AS allowed
    `;
    const relation = `${schema}.studio_layered_stage_job`;

    if (version < 170000) {
      // PG16에는 MAINTAIN이 없다. 원시 검사는 거부되지만 정상 ACL의 전체 판정은 성공해야 한다.
      await expect(migrator.query(privilegeQuery, [runtimeRole, relation]))
        .rejects.toMatchObject({ code: "22023" });
      await expect(aclInvalid()).resolves.toBe(false);
      // 버전 분기가 검사를 통째로 생략하지 않고 기존 권한 이탈은 계속 잡는지도 확인한다.
      await migrator.query("GRANT DELETE ON studio_layered_stage_job TO PUBLIC");
      expect(await aclInvalid()).toBe(true);
      await applyRuntimeAcl();
      expect(await aclInvalid()).toBe(false);
      expect(await snapshot()).toEqual(before);
      return;
    }

    for (const recipient of [runtimeRole, "PUBLIC"]) {
      await migrator.query(`GRANT MAINTAIN ON studio_layered_stage_job TO ${recipient}`);
      expect((await migrator.query(privilegeQuery, [runtimeRole, relation])).rows[0].allowed).toBe(true);
      expect((await migrator.query(privilegeQuery, [publicProbeRole, relation])).rows[0].allowed)
        .toBe(recipient === "PUBLIC");
      expect(await aclInvalid()).toBe(true);
      await applyRuntimeAcl();
      expect(await aclInvalid()).toBe(false);
      for (const role of [runtimeRole, publicProbeRole]) {
        expect((await migrator.query(privilegeQuery, [role, relation])).rows[0].allowed).toBe(false);
      }
      expect(await snapshot()).toEqual(before);
    }
  });

  it("SQL과 ACL을 다시 적용해도 기존 원고·실행 영수증·작업 결과와 최소 권한을 보존한다", async () => {
    await applyRuntimeAcl();
    await insertRuntimeRecords();
    const before = await snapshot();
    for (let attempt = 0; attempt < 2; attempt += 1) {
      for (const migration of migrations) await migrator.query(scoped(migration));
      await applyRuntimeAcl();
      expect(await aclInvalid()).toBe(false);
      expect(await snapshot()).toEqual(before);
    }
    await expect(runtime.query("DELETE FROM studio_scenario_dispatch")).rejects.toMatchObject({ code: "42501" });
    await expect(publicProbe.query("SELECT * FROM studio_scenario_project")).rejects.toMatchObject({ code: "42501" });
  });
});
