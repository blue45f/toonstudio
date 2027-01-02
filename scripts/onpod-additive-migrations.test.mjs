const { describe, test } = process.env.VITEST ? await import("vitest") : await import("node:test");
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  ONPOD_MIGRATION_RESULT_PREFIX,
  buildOnpodAdditiveApplyPayload,
  buildOnpodAdditiveApplyRustPayload,
  buildOnpodLedgerInspectRustPayload,
  inspectAndApplyOnpodAdditiveMigrations,
  loadReviewedMigrationManifest,
  resolveOnpodDbOpsRunner,
  runOnpodAdditiveApplyWithClient,
  runOnpodLedgerInspectWithClient,
  stripSqlCommentsAndLiterals,
  verifyAdditiveOnpodMigrationSql,
} from "./onpod-additive-migrations.mjs";

const SAMPLE_SHA = "a".repeat(40);
const DB_URL = "postgresql://toonstudio-db.db.onpod.local:5432/toonstudio";

function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

describe("onpod 추가형 마이그레이션 정적 검증 및 원장/락 안전성", () => {
  test("복제 음성 migration을 정식 목록에서 발견하고 원문·체크섬을 적용 payload에 포함한다", () => {
    const migration = loadReviewedMigrationManifest().find((entry) => entry.id === "0157_custom_voice");
    assert.ok(migration);
    assert.equal(migration.sequence, 157);
    assert.equal(verifyAdditiveOnpodMigrationSql(migration.id, migration.contents).additive, true);
    const payload = buildOnpodAdditiveApplyPayload({ pendingMigrations: [migration], releaseSha: SAMPLE_SHA });
    assert.ok(payload.includes(JSON.stringify(migration.id)));
    assert.ok(payload.includes(JSON.stringify(migration.checksum)));
    assert.ok(payload.includes(JSON.stringify(migration.contents)));
  });

  test("0179 예약 번호는 공개 SQL ID·체크섬을 변경하지 않고 정본에서 읽는다", () => {
    const manifest = loadReviewedMigrationManifest();
    assert.equal(manifest.some(({ sequence }) => sequence === 179), false);
    assert.deepEqual(manifest.filter(({ sequence }) => sequence >= 178 && sequence <= 182)
      .map(({ id, checksum }) => ({ id, checksum })), [
      { id: "0178_creator_asset_contract_transition_integrity", checksum: "f0f2ab776711ea4342920bfd164088951035ea9ad68fb8421f72b1425fe2342e" },
      { id: "0180_cuts_clip_reaction", checksum: "d3ad80b4955a66b6fc7b494674cf653c7b9bcb2122269213b006cbad7d0f6e7d" },
      { id: "0181_studio_story_conti_document", checksum: "729611d08fe9cd9de9f65c3e50802508e5badbace00a8aa62af5a34901dc40e4" },
      { id: "0182_user_age_confirmation", checksum: "bd6c611810e3c57b6766e2fa4c7f4402dc6444c701198864cd47369167199bc1" },
    ]);
  });

  test("실제 저장소 매니페스트의 0133~0153 마이그레이션은 모두 추가형 검증을 통과한다", () => {
    const manifest = loadReviewedMigrationManifest();
    assert.ok(manifest.length >= 153);
    const recent = manifest.filter((entry) => entry.sequence >= 133);
    assert.ok(recent.length >= 21);
    for (const migration of recent) {
      const result = verifyAdditiveOnpodMigrationSql(migration.id, migration.contents);
      assert.equal(result.additive, true, migration.id);
    }
  });

  test("아직 미적용된 0170은 정본 제약 이름과 유효성 확인을 같은 트랜잭션에 보존한다", () => {
    const migration = loadReviewedMigrationManifest().find((entry) => entry.id === "0170_creator_marketplace_toonstudio_standard_license");
    assert.ok(migration);
    assert.equal(verifyAdditiveOnpodMigrationSql(migration.id, migration.contents).additive, true);
    const sql = migration.contents;
    const begin = sql.indexOf("BEGIN;");
    const end = sql.lastIndexOf("COMMIT;");
    for (const name of ["creator_marketplace_resource_license_check", "creator_marketplace_resource_report_evidence_check"]) {
      const drop = sql.indexOf(`DROP CONSTRAINT IF EXISTS "${name}"`);
      const add = sql.indexOf(`ADD CONSTRAINT "${name}"`);
      const validate = sql.indexOf(`VALIDATE CONSTRAINT "${name}"`);
      assert.ok(begin >= 0 && drop > begin && add > drop && validate > add && end > validate);
    }
    assert.doesNotMatch(stripSqlCommentsAndLiterals(sql), /\bRENAME\b|\b(?:INSERT|UPDATE|DELETE)\b/iu);
  });

  test("주석과 문자열 리터럴 안의 롤백 예시는 무시하되 실행 SQL의 파괴적 DDL은 모두 차단한다", () => {
    const safeWithRollbackComment = `
      -- 롤백: DROP TABLE "example_table"; TRUNCATE TABLE "example_table";
      /* DROP COLUMN "legacy" */
      BEGIN;
      CREATE TABLE IF NOT EXISTS "example_table" ("id" text PRIMARY KEY, "note" text DEFAULT 'DROP TABLE foo');
      CREATE TRIGGER example_truncate_guard BEFORE TRUNCATE ON public.example_table FOR EACH STATEMENT EXECUTE FUNCTION public.guard();
      COMMIT;
    `;
    assert.equal(verifyAdditiveOnpodMigrationSql("9999_safe_comment", safeWithRollbackComment).additive, true);
    assert.ok(!stripSqlCommentsAndLiterals(safeWithRollbackComment).includes("DROP COLUMN"));

    const forbiddenCases = [
      ["DROP TABLE", 'BEGIN; DROP TABLE IF EXISTS "user"; COMMIT;'],
      ["DROP COLUMN", 'BEGIN; ALTER TABLE "user" DROP COLUMN "bio"; COMMIT;'],
      ["DROP INDEX", 'BEGIN; DROP INDEX IF EXISTS "idx_user_status"; COMMIT;'],
      ["standalone TRUNCATE", 'BEGIN; TRUNCATE TABLE "user"; COMMIT;'],
      ["RENAME COLUMN", 'BEGIN; ALTER TABLE "user" RENAME COLUMN "bio" TO "summary"; COMMIT;'],
      ["ALTER COLUMN SET NOT NULL", 'BEGIN; ALTER TABLE "user" ALTER COLUMN "bio" SET NOT NULL; COMMIT;'],
      ["ALTER COLUMN TYPE", 'BEGIN; ALTER TABLE "user" ALTER COLUMN "bio" TYPE varchar(20); COMMIT;'],
      ["GRANT", 'BEGIN; GRANT SELECT ON TABLE "user" TO toonspectrum_app; COMMIT;'],
      [
        "pg_catalog unqualified function",
        'BEGIN; SET LOCAL search_path = pg_catalog, public; CREATE OR REPLACE FUNCTION bad_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$; COMMIT;',
      ],
      [
        "destructive SQL inside DO block",
        "BEGIN; DO $$ BEGIN EXECUTE 'ok'; DROP TABLE \"user\"; END $$; COMMIT;",
      ],
    ];
    for (const [label, sql] of forbiddenCases) {
      assert.throws(
        () => verifyAdditiveOnpodMigrationSql(`9999_${label}`, sql),
        /추가형 마이그레이션 경계를 벗어납니다/u,
        `${label} must be rejected`,
      );
    }
  });

  test("원장 읽기 전용 점검과 락 기반 순차 적용·롤백·락 해제가 정상 동작한다", async () => {
    const manifest = [
      ...Array.from({ length: 19 }, (_, idx) => {
        const num = String(idx + 1).padStart(4, "0");
        const contents = `SELECT ${idx + 1};`;
        return { id: `${num}_hist`, sequence: idx + 1, contents, checksum: sha256(contents) };
      }),
      { id: "0020_a", sequence: 20, contents: "BEGIN; SELECT 20; COMMIT;", checksum: sha256("BEGIN; SELECT 20; COMMIT;") },
      { id: "0021_b", sequence: 21, contents: "BEGIN; SELECT 21; COMMIT;", checksum: sha256("BEGIN; SELECT 21; COMMIT;") },
      { id: "0022_c", sequence: 22, contents: "BEGIN; SELECT 22; COMMIT;", checksum: sha256("BEGIN; SELECT 22; COMMIT;") },
      { id: "0023_production_migration_ledger", sequence: 23, contents: "BEGIN; SELECT 23; COMMIT;", checksum: sha256("BEGIN; SELECT 23; COMMIT;") },
      { id: "0024_new_table", sequence: 24, contents: 'BEGIN; CREATE TABLE IF NOT EXISTS "t_new" ("id" text PRIMARY KEY); COMMIT;', checksum: sha256('BEGIN; CREATE TABLE IF NOT EXISTS "t_new" ("id" text PRIMARY KEY); COMMIT;') },
    ];
    const markerChecksum = sha256(
      manifest.slice(0, 19).map((m) => `${m.id}:${m.checksum}\n`).join(""),
    );
    const ledgerRows = new Map([
      ["__managed_history_through_0019__", { id: "__managed_history_through_0019__", checksum: markerChecksum, state: "applied", provenance: "adopted", releaseSha: SAMPLE_SHA, appliedAt: "2026-10-22T00:00:00.000Z" }],
      ...manifest.slice(0, 19).map((m) => [m.id, { id: m.id, checksum: m.checksum, state: "applied", provenance: "adopted", releaseSha: SAMPLE_SHA, appliedAt: "2026-10-22T00:00:00.000Z" }]),
      ...manifest.slice(19, 22).map((m) => [m.id, { id: m.id, checksum: m.checksum, state: "applied", provenance: "executed", releaseSha: SAMPLE_SHA, appliedAt: "2026-10-22T00:00:00.000Z" }]),
      ["0023_production_migration_ledger", { id: "0023_production_migration_ledger", checksum: manifest[22].checksum, state: "applied", provenance: "bootstrap", releaseSha: SAMPLE_SHA, appliedAt: "2026-10-22T00:00:00.000Z" }],
    ]);
    let lockOwner = null;
    const executedSql = [];

    class FakeClient {
      async connect() {}
      async end() {}
      async query(sql, values = []) {
        if (sql.includes("ledger_exists")) return { rows: [{ ledger_exists: true, lock_exists: true }] };
        if (sql.startsWith("DELETE FROM toonspectrum_ops.deployment_migration_lock")) {
          if (lockOwner === values[0]) lockOwner = null;
          return { rows: [] };
        }
        if (sql.includes("FROM toonspectrum_ops.deployment_migration_lock")) {
          return { rows: [{ cnt: lockOwner ? "1" : "0" }] };
        }
        if (sql.includes("WHERE NOT (id = ANY")) return { rows: [{ cnt: "0" }] };
        if (sql.startsWith('SELECT "id", "checksum", "state"')) return { rows: [...ledgerRows.values()] };
        if (sql.startsWith("INSERT INTO toonspectrum_ops.deployment_migration_lock")) {
          if (lockOwner) return { rows: [] };
          lockOwner = values[0];
          return { rows: [{ ownerToken: lockOwner }] };
        }
        if (sql.startsWith("DELETE FROM toonspectrum_ops.deployment_migration_lock")) {
          if (lockOwner === values[0]) lockOwner = null;
          return { rows: [] };
        }
        if (sql.startsWith('SELECT "checksum", "state" FROM toonspectrum_ops.deployment_migration')) {
          const row = ledgerRows.get(values[0]);
          return { rows: row ? [row] : [] };
        }
        if (sql.startsWith("INSERT INTO toonspectrum_ops.deployment_migration")) {
          ledgerRows.set(values[0], {
            id: values[0], checksum: values[1], state: "applying", provenance: "executed", releaseSha: values[2], appliedAt: null,
          });
          return { rows: [] };
        }
        if (sql.startsWith("UPDATE toonspectrum_ops.deployment_migration")) {
          const row = ledgerRows.get(values[0]);
          if (row) {
            row.state = sql.includes("'applied'") ? "applied" : "failed";
            if (row.state === "applied") row.appliedAt = "2026-12-03T00:00:00.000Z";
          }
          return { rows: [] };
        }
        if (sql.includes("CREATE TABLE IF NOT EXISTS")) {
          executedSql.push(sql);
          return { rows: [] };
        }
        return { rows: [] };
      }
    }

    const runtime = {
      env: { DATABASE_URL: DB_URL },
      Client: FakeClient,
      createHash,
      randomBytes: () => Buffer.alloc(32, 0xab),
    };

    const inspect = await runOnpodLedgerInspectWithClient(manifest, runtime);
    assert.equal(inspect.status, "ok");
    assert.deepEqual(inspect.pendingIds, ["0024_new_table"]);
    assert.equal(inspect.appliedCount, 23);

    const applied = await runOnpodAdditiveApplyWithClient(
      { pendingMigrations: [manifest[23]], releaseSha: SAMPLE_SHA },
      runtime,
    );
    assert.equal(applied.status, "ok");
    assert.deepEqual(applied.appliedIds, ["0024_new_table"]);
    assert.equal(applied.lockReleased, true);
    assert.equal(lockOwner, null);
    assert.equal(executedSql.length, 1);
    assert.equal(ledgerRows.get("0024_new_table")?.state, "applied");
  });

  test("오케스트레이터는 미적용 건이 없으면 onpod apply exec를 호출하지 않고, 있으면 사전 검증 후 적용한다", async () => {
    const calls = [];
    const execFileMock = (bin, args) => {
      calls.push([bin, args]);
      if (calls.length === 1) {
        return `${ONPOD_MIGRATION_RESULT_PREFIX}${JSON.stringify({
          schemaVersion: 1, operation: "inspect", status: "ok", reason: null,
          appliedCount: 153, durableLockCount: 0, pendingIds: [], checksumDriftIds: [], incompleteIds: [], unknownRowCount: 0,
        })}\n`;
      }
      throw new Error("should not call apply when up-to-date");
    };
    const upToDate = await inspectAndApplyOnpodAdditiveMigrations({
      appName: "toonstudio-api",
      originUrl: "https://toonstudio-api.onpod.ai",
      releaseSha: SAMPLE_SHA,
      childEnv: {},
      execFileImpl: execFileMock,
    });
    assert.equal(upToDate.status, "up-to-date");
    assert.equal(calls.length, 1);

    // pending이 있으면 1회 inspect + 1회 apply
    let step = 0;
    const applied = await inspectAndApplyOnpodAdditiveMigrations({
      appName: "toonstudio-api",
      originUrl: "https://toonstudio-api.onpod.ai",
      releaseSha: SAMPLE_SHA,
      childEnv: {},
      execFileImpl: () => {
        step += 1;
        if (step === 1) {
          return `${ONPOD_MIGRATION_RESULT_PREFIX}${JSON.stringify({
            schemaVersion: 1, operation: "inspect", status: "ok", reason: null,
            appliedCount: 152, durableLockCount: 0,
            pendingIds: ["0153_studio_ai_monthly_credits_ledger"],
            checksumDriftIds: [], incompleteIds: [], unknownRowCount: 0,
          })}\n`;
        }
        return `${ONPOD_MIGRATION_RESULT_PREFIX}${JSON.stringify({
          schemaVersion: 1, operation: "apply", status: "ok", reason: null,
          appliedIds: ["0153_studio_ai_monthly_credits_ledger"], skippedIds: [], failedId: null, pgCode: null, lockReleased: true,
        })}\n`;
      },
    });
    assert.equal(applied.status, "applied");
    assert.deepEqual(applied.appliedIds, ["0153_studio_ai_monthly_credits_ledger"]);
    assert.equal(step, 2);
  });

  test("Node-less 또는 pg 미포함 컨테이너에서는 불투명 오류 대신 명시적 사유 코드로 실패한다", async () => {
    const makeThrowingRuntime = (makeError) => ({
      env: { DATABASE_URL: DB_URL },
      createRequire: () => () => {
        throw makeError();
      },
      createHash,
      randomBytes: () => Buffer.alloc(32, 0x01),
    });

    for (const target of ["pg", "/app/apps/api/package.json"]) {
      const missingPgRuntime = makeThrowingRuntime(() => {
        const err = new Error(`Cannot find module '${target}'`);
        err.code = "MODULE_NOT_FOUND";
        return err;
      });
      const inspectMissingPg = await runOnpodLedgerInspectWithClient([], missingPgRuntime);
      assert.equal(inspectMissingPg.status, "error");
      assert.equal(inspectMissingPg.reason, "PG_MODULE_UNAVAILABLE");
      const applyMissingPg = await runOnpodAdditiveApplyWithClient(
        { pendingMigrations: [], releaseSha: SAMPLE_SHA },
        missingPgRuntime,
      );
      assert.equal(applyMissingPg.status, "error");
      assert.equal(applyMissingPg.reason, "PG_MODULE_UNAVAILABLE");
    }

    const nonPgErrors = [
      [
        () => {
          const err = new Error("Cannot find module './broken-dep'");
          err.code = "MODULE_NOT_FOUND";
          return err;
        },
        "MODULE_NOT_FOUND",
      ],
      [() => new SyntaxError("Unexpected token"), "ERROR"],
      [
        () => {
          const err = new Error("permission denied");
          err.code = "EACCES";
          return err;
        },
        "EACCES",
      ],
    ];
    for (const [makeError, expectedCode] of nonPgErrors) {
      const runtime = makeThrowingRuntime(makeError);
      const inspectErr = await runOnpodLedgerInspectWithClient([], runtime);
      assert.equal(inspectErr.status, "error");
      assert.equal(inspectErr.reason, `INSPECT_FAILED:${expectedCode}`);
      const applyErr = await runOnpodAdditiveApplyWithClient(
        { pendingMigrations: [], releaseSha: SAMPLE_SHA },
        runtime,
      );
      assert.equal(applyErr.status, "error");
      assert.equal(applyErr.reason, `APPLY_FAILED:${expectedCode}`);
    }

    await assert.rejects(
      () => inspectAndApplyOnpodAdditiveMigrations({
        appName: "toonstudio-api",
        originUrl: "https://toonstudio-api.onpod.ai",
        releaseSha: SAMPLE_SHA,
        childEnv: {},
        execFileImpl: () => `${ONPOD_MIGRATION_RESULT_PREFIX}${JSON.stringify({
          schemaVersion: 1, operation: "inspect", status: "error", reason: "PG_MODULE_UNAVAILABLE",
        })}\n`,
      }),
      /PG_MODULE_UNAVAILABLE[\s\S]*--skip-additive-migrations/u,
    );

    for (const stderr of [
      "exec: \"node\": executable file not found in $PATH",
      "sh: node: not found",
    ]) {
      await assert.rejects(
        () => inspectAndApplyOnpodAdditiveMigrations({
          appName: "toonstudio-api",
          originUrl: "https://toonstudio-api.onpod.ai",
          releaseSha: SAMPLE_SHA,
          childEnv: {},
          execFileImpl: () => {
            const err = new Error("Command failed: onpod exec toonstudio-api --stdin --timeout 45 -- node --max-old-space-size=96 -");
            err.status = 127;
            err.stderr = stderr;
            throw err;
          },
        }),
        (err) => {
          assert.match(err.message, /NODE_RUNTIME_UNAVAILABLE[\s\S]*--skip-additive-migrations/u);
          assert.equal(err.cause, undefined);
          return true;
        },
      );
    }

    await assert.rejects(
      () => inspectAndApplyOnpodAdditiveMigrations({
        appName: "toonstudio-api",
        originUrl: "https://toonstudio-api.onpod.ai",
        releaseSha: SAMPLE_SHA,
        childEnv: {},
        execFileImpl: () => {
          const err = new Error("Command failed: onpod exec toonstudio-api --stdin --timeout 45 -- node --max-old-space-size=96 -");
          err.status = 127;
          err.stderr = "foo: not found";
          throw err;
        },
      }),
      /onpod exec 실행 실패/u,
    );

    await assert.rejects(
      () => inspectAndApplyOnpodAdditiveMigrations({
        appName: "toonstudio-api",
        originUrl: "https://toonstudio-api.onpod.ai",
        releaseSha: SAMPLE_SHA,
        childEnv: {},
        execFileImpl: () => {
          const err = new Error("spawn onpod ENOENT");
          err.code = "ENOENT";
          throw err;
        },
      }),
      /onpod exec 실행 실패/u,
    );
  });

  test("TOONSTUDIO_ONPOD_DB_OPS_RUNNER=rust 는 Node fallback 없이 Rust db-ops CLI 계약으로 실행한다", async () => {
    assert.equal(resolveOnpodDbOpsRunner(undefined), "node");
    assert.equal(resolveOnpodDbOpsRunner(""), "node");
    assert.equal(resolveOnpodDbOpsRunner("node"), "node");
    assert.equal(resolveOnpodDbOpsRunner("rust"), "rust");
    assert.throws(() => resolveOnpodDbOpsRunner("invalid"), /TOONSTUDIO_ONPOD_DB_OPS_RUNNER/u);

    const manifest = loadReviewedMigrationManifest();
    const inspectJson = JSON.parse(buildOnpodLedgerInspectRustPayload(manifest));
    assert.equal(inspectJson.expectedHost, "toonstudio-db.db.onpod.local");
    assert.equal(inspectJson.expectedMigrations.length, manifest.length);

    const sample = manifest.find((entry) => entry.id === "0157_custom_voice");
    const applyJson = JSON.parse(buildOnpodAdditiveApplyRustPayload({ pendingMigrations: [sample], releaseSha: SAMPLE_SHA }));
    assert.equal(applyJson.releaseSha, SAMPLE_SHA);
    assert.equal(applyJson.pendingMigrations[0].id, "0157_custom_voice");
    assert.equal(applyJson.pendingMigrations[0].checksum, sample.checksum);

    const calls = [];
    const applied = await inspectAndApplyOnpodAdditiveMigrations({
      appName: "toonstudio-api",
      originUrl: "https://toonstudio-api.onpod.ai",
      releaseSha: SAMPLE_SHA,
      childEnv: { TOONSTUDIO_ONPOD_DB_OPS_RUNNER: "rust" },
      execFileImpl: (bin, args, opts) => {
        calls.push({ bin, args, input: opts.input });
        if (calls.length === 1) {
          return `${ONPOD_MIGRATION_RESULT_PREFIX}${JSON.stringify({
            schemaVersion: 1, operation: "inspect", status: "ok", reason: null,
            appliedCount: manifest.length - 1, durableLockCount: 0,
            pendingIds: ["0153_studio_ai_monthly_credits_ledger"],
            checksumDriftIds: [], incompleteIds: [], unknownRowCount: 0,
          })}\n`;
        }
        return `${ONPOD_MIGRATION_RESULT_PREFIX}${JSON.stringify({
          schemaVersion: 1, operation: "apply", status: "ok", reason: null,
          appliedIds: ["0153_studio_ai_monthly_credits_ledger"], skippedIds: [], failedId: null, pgCode: null, lockReleased: true,
        })}\n`;
      },
    });
    assert.equal(applied.status, "applied");
    assert.deepEqual(calls[0].args, [
      "exec", "toonstudio-api", "--stdin", "--timeout", "45", "--",
      "/usr/local/bin/toonstudio-core-api-server", "db-ops", "inspect-ledger",
    ]);
    assert.deepEqual(calls[1].args, [
      "exec", "toonstudio-api", "--stdin", "--timeout", "120", "--",
      "/usr/local/bin/toonstudio-core-api-server", "db-ops", "apply-additive",
    ]);
    assert.equal(JSON.parse(calls[0].input).expectedHost, "toonstudio-db.db.onpod.local");
    assert.equal(JSON.parse(calls[1].input).pendingMigrations[0].id, "0153_studio_ai_monthly_credits_ledger");

    await assert.rejects(
      () => inspectAndApplyOnpodAdditiveMigrations({
        appName: "toonstudio-api",
        originUrl: "https://toonstudio-api.onpod.ai",
        releaseSha: SAMPLE_SHA,
        childEnv: { TOONSTUDIO_ONPOD_DB_OPS_RUNNER: "rust" },
        execFileImpl: () => {
          const err = new Error("Command failed");
          err.status = 127;
          err.stderr = "sh: node: not found";
          throw err;
        },
      }),
      /rust db-ops 실행 실패/u,
    );
    await assert.rejects(
      () => inspectAndApplyOnpodAdditiveMigrations({
        appName: "toonstudio-api",
        originUrl: "https://toonstudio-api.onpod.ai",
        releaseSha: SAMPLE_SHA,
        childEnv: { TOONSTUDIO_ONPOD_DB_OPS_RUNNER: "bogus-secret-value" },
        execFileImpl: () => assert.fail("invalid runner must fail before exec"),
      }),
      (err) => {
        assert.match(err.message, /TOONSTUDIO_ONPOD_DB_OPS_RUNNER/u);
        assert.equal(err.message.includes("bogus-secret-value"), false);
        return true;
      },
    );

    let unreleasedStep = 0;
    await assert.rejects(
      () => inspectAndApplyOnpodAdditiveMigrations({
        appName: "toonstudio-api",
        originUrl: "https://toonstudio-api.onpod.ai",
        releaseSha: SAMPLE_SHA,
        childEnv: { TOONSTUDIO_ONPOD_DB_OPS_RUNNER: "rust" },
        execFileImpl: () => {
          unreleasedStep += 1;
          if (unreleasedStep === 1) {
            return `${ONPOD_MIGRATION_RESULT_PREFIX}${JSON.stringify({
              schemaVersion: 1, operation: "inspect", status: "ok", reason: null,
              appliedCount: manifest.length - 1, durableLockCount: 0,
              pendingIds: ["0153_studio_ai_monthly_credits_ledger"],
              checksumDriftIds: [], incompleteIds: [], unknownRowCount: 0,
            })}\n`;
          }
          return `${ONPOD_MIGRATION_RESULT_PREFIX}${JSON.stringify({
            schemaVersion: 1, operation: "apply", status: "ok", reason: null,
            appliedIds: ["0153_studio_ai_monthly_credits_ledger"], skippedIds: [], failedId: null, pgCode: null, lockReleased: false,
          })}\n`;
        },
      }),
      /lockReleased=false/u,
    );
  });
});
