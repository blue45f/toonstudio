#!/usr/bin/env node
/**
 * 서울 onpod 단일 소유자 DB(`toonstudio-db`)용 검토된 추가형(additive) SQL 마이그레이션 실행기.
 *
 * 안전 불변식:
 * - 공개 5432 포트 허용목록을 열지 않고 `onpod exec <app>` 내부에서 VPC 사설 주소
 *   (`toonstudio-db.db.onpod.local:5432`)로만 연결한다.
 * - `scripts/production-database-migrations.manifest` 정본 순서·SHA-256 체크섬과
 *   `toonspectrum_ops.deployment_migration` 원장 무결성을 먼저 읽기 전용으로 검증한다.
 * - 실행 대상 모든 미적용 파일에 대해 파괴적 DDL(`DROP TABLE/COLUMN/INDEX`, 단독 `TRUNCATE`,
 *   `RENAME`, `ALTER COLUMN TYPE/SET NOT NULL`, 분리 역할 `GRANT`, `pg_catalog` 비한정 함수)을
 *   사전 정적 차단(fail-closed)한다.
 * - `toonspectrum_ops.deployment_migration_lock` 단일 락과 원장 행(`applying` → `applied`/`failed`)을
 *   기록하며, 비밀값·접속 문자열은 절대 출력하지 않는다.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { redactSensitiveText } from "./lib/deploy-auth-env.mjs";

const MODULE_PATH = realpathSync(fileURLToPath(import.meta.url));
export const ROOT = resolve(dirname(MODULE_PATH), "..");
export const ONPOD_MIGRATION_RESULT_PREFIX = "TOONSTUDIO_ONPOD_MIGRATION_JSON:";

const MIGRATION_DIRECTORY = "apps/api/src/platform/database/migrations";
const MANIFEST_FILE = "scripts/production-database-migrations.manifest";
const EXPECTED_INTERNAL_DB_HOST = "toonstudio-db.db.onpod.local";
const MARKER_ID = "__managed_history_through_0019__";
const LEDGER_BOOTSTRAP_ID = "0023_production_migration_ledger";
const SHA40_PATTERN = /^[0-9a-f]{40}$/u;
const MAX_EXEC_OUTPUT_BYTES = 2 * 1024 * 1024;

export function loadReviewedMigrationManifest(root = ROOT) {
  const manifestPath = resolve(root, MANIFEST_FILE);
  const directoryPath = resolve(root, MIGRATION_DIRECTORY);
  const paths = readFileSync(manifestPath, "utf8")
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  if (paths.length === 0) {
    throw new Error("[onpod-migrations] 마이그레이션 매니페스트가 비어 있습니다.");
  }
  if (new Set(paths).size !== paths.length) {
    throw new Error("[onpod-migrations] 마이그레이션 매니페스트에 중복 경로가 있습니다.");
  }

  const files = readdirSync(directoryPath)
    .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/u.test(name))
    .sort();
  if (paths.length !== files.length) {
    throw new Error(
      `[onpod-migrations] 매니페스트(${paths.length}건)와 디렉터리 SQL 파일(${files.length}건) 수가 일치하지 않습니다.`,
    );
  }

  const entries = paths.map((relativePath, index) => {
    const expectedPath = `${MIGRATION_DIRECTORY}/${files[index]}`;
    if (relativePath !== expectedPath) {
      throw new Error(
        `[onpod-migrations] 매니페스트 항목 순서 불일치: 기대=${expectedPath}, 실제=${relativePath}`,
      );
    }
    const sequence = Number(files[index].slice(0, 4));
    if (sequence !== index + 1) {
      throw new Error(
        `[onpod-migrations] 마이그레이션 번호가 0001부터 연속되지 않습니다: ${files[index]}`,
      );
    }
    const absolutePath = resolve(root, relativePath);
    const contents = readFileSync(absolutePath, "utf8");
    const checksum = createHash("sha256").update(contents, "utf8").digest("hex");
    return Object.freeze({
      id: files[index].slice(0, -4),
      sequence,
      relativePath,
      contents,
      checksum,
    });
  });

  return Object.freeze(entries);
}

/**
 * SQL 주석(`--`, `/* ... *\/`)과 단일 인용 문자열 리터럴(`'...'`)만 제거한다.
 * `DO $tag$ ... $tag$` 본문은 의도적으로 유지하여 내부의 파괴적 DDL도 반드시 검사한다.
 */
export function stripSqlCommentsAndLiterals(sqlSource) {
  let out = "";
  let i = 0;
  let blockCommentDepth = 0;
  while (i < sqlSource.length) {
    const ch = sqlSource[i];
    const next = sqlSource[i + 1];
    if (blockCommentDepth > 0) {
      if (ch === "/" && next === "*") {
        blockCommentDepth += 1;
        i += 2;
      } else if (ch === "*" && next === "/") {
        blockCommentDepth -= 1;
        i += 2;
        out += " ";
      } else {
        i += 1;
      }
      continue;
    }
    if (ch === "-" && next === "-") {
      while (i < sqlSource.length && sqlSource[i] !== "\n") i += 1;
      out += "\n";
      continue;
    }
    if (ch === "/" && next === "*") {
      blockCommentDepth = 1;
      i += 2;
      continue;
    }
    if (ch === "'") {
      i += 1;
      while (i < sqlSource.length) {
        if (sqlSource[i] === "'" && sqlSource[i + 1] === "'") {
          i += 2;
        } else if (sqlSource[i] === "'") {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      out += " '' ";
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * 상시 승인 범위(`production-database-migrations-additive`) 안에서 안전하게 자동 적용 가능한
 * 비파괴 추가·완화형 SQL인지 정적 검증한다. 파괴적 DDL이나 분리 역할 전용 구문은 즉시 차단한다.
 */
export function verifyAdditiveOnpodMigrationSql(id, sqlSource) {
  if (typeof sqlSource !== "string" || sqlSource.trim().length === 0) {
    throw new Error(`[onpod-migrations] ${id}: SQL 본문이 비어 있습니다.`);
  }
  const activeSql = stripSqlCommentsAndLiterals(sqlSource);
  const violations = [];

  const destructiveDrop = activeSql.match(
    /\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE|TYPE|EXTENSION|INDEX|VIEW|MATERIALIZED\s+VIEW|SEQUENCE)\b/giu,
  );
  if (destructiveDrop) {
    violations.push(`파괴적 DROP 구문 포함 (${destructiveDrop[0].replace(/\s+/gu, " ")})`);
  }

  for (const match of activeSql.matchAll(/\bTRUNCATE\b/giu)) {
    const before = activeSql.slice(Math.max(0, (match.index ?? 0) - 40), match.index ?? 0);
    if (!/\b(?:BEFORE|AFTER|OR)\s+$/iu.test(before)) {
      violations.push("단독 TRUNCATE 구문 포함");
      break;
    }
  }

  const renameMatch = activeSql.match(/\bRENAME\s+(?:TO|COLUMN|CONSTRAINT)\b/iu);
  if (renameMatch) {
    violations.push(`RENAME 구문 포함 (${renameMatch[0].replace(/\s+/gu, " ")})`);
  }

  const blockingAlterColumn = activeSql.match(
    /\bALTER\s+COLUMN\b[^;]*\b(?:SET\s+DATA\s+TYPE|TYPE|SET\s+NOT\s+NULL)\b/iu,
  );
  if (blockingAlterColumn) {
    violations.push("비추가형 ALTER COLUMN(TYPE/SET NOT NULL) 구문 포함");
  }

  if (/\bGRANT\b/iu.test(activeSql)) {
    violations.push("단일 소유자 DB와 비호환되는 GRANT 구문 포함");
  }

  if (
    /\bSET\s+LOCAL\s+search_path\s*=\s*pg_catalog\b/iu.test(activeSql)
    && /\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?!public\.)[a-z_"]/iu.test(activeSql)
  ) {
    violations.push("pg_catalog 우선 search_path 아래 비한정 CREATE FUNCTION 포함");
  }

  if (violations.length > 0) {
    throw new Error(
      `[onpod-migrations] ${id}은(는) 상시 승인된 추가형 마이그레이션 경계를 벗어납니다: ${violations.join("; ")}`,
    );
  }
  return Object.freeze({ id, additive: true });
}

// 컨테이너 내부(`onpod exec`)로 직렬화 실행되므로 외부 클로저를 참조하지 않는다.
async function executeLedgerInspectInsideContainer(config, runtime) {
  const report = {
    schemaVersion: 1,
    operation: "inspect",
    status: "error",
    reason: null,
    appliedCount: 0,
    durableLockCount: null,
    pendingIds: [],
    checksumDriftIds: [],
    incompleteIds: [],
    unknownRowCount: null,
  };
  let client;
  let inTx = false;
  try {
    let parsed;
    try {
      parsed = new URL(runtime.env?.DATABASE_URL);
    } catch {
      report.reason = "DATABASE_URL_UNAVAILABLE";
      return report;
    }
    if (
      !["postgres:", "postgresql:"].includes(parsed.protocol)
      || parsed.hostname !== config.expectedHost
      || (parsed.port && parsed.port !== "5432")
    ) {
      report.reason = "DATABASE_HOST_MISMATCH";
      return report;
    }
    let Client;
    try {
      Client = runtime.Client ?? runtime.createRequire("/app/apps/api/package.json")("pg").Client;
    } catch (error) {
      const msg = typeof error?.message === "string" ? error.message : "";
      if (
        error?.code === "MODULE_NOT_FOUND"
        && /\bCannot find module ['"](?:pg|\/app\/apps\/api\/package\.json)['"]/u.test(msg)
      ) {
        report.reason = "PG_MODULE_UNAVAILABLE";
        return report;
      }
      throw error;
    }
    client = new Client({
      connectionString: runtime.env.DATABASE_URL,
      application_name: "toonstudio-onpod-additive-inspect",
      connectionTimeoutMillis: 8000,
      query_timeout: 15000,
    });
    await client.connect();
    await client.query("BEGIN READ ONLY");
    inTx = true;
    await client.query("SET LOCAL statement_timeout = '10s'");
    await client.query("SET LOCAL lock_timeout = '3s'");

    const presence = (
      await client.query(
        "SELECT to_regclass('toonspectrum_ops.deployment_migration') IS NOT NULL AS ledger_exists, to_regclass('toonspectrum_ops.deployment_migration_lock') IS NOT NULL AS lock_exists",
      )
    ).rows[0];
    if (!presence?.ledger_exists || !presence?.lock_exists) {
      report.reason = "MIGRATION_LEDGER_MISSING";
      return report;
    }

    const lockCount = Number(
      (await client.query("SELECT count(*)::text AS cnt FROM toonspectrum_ops.deployment_migration_lock")).rows[0]?.cnt ?? "0",
    );
    report.durableLockCount = Number.isSafeInteger(lockCount) ? lockCount : null;
    if (lockCount !== 0) {
      report.reason = "MIGRATION_LOCK_ACTIVE";
      return report;
    }

    const knownIds = [...config.expectedMigrations.map((entry) => entry.id), config.markerId];
    const unknownRowCount = Number(
      (
        await client.query(
          "SELECT count(*)::text AS cnt FROM toonspectrum_ops.deployment_migration WHERE NOT (id = ANY($1::text[]))",
          [knownIds],
        )
      ).rows[0]?.cnt ?? "0",
    );
    report.unknownRowCount = unknownRowCount;
    if (unknownRowCount > 0) {
      report.reason = "UNKNOWN_LEDGER_ROWS";
      return report;
    }

    const rows = (
      await client.query(
        'SELECT "id", "checksum", "state", "provenance", "releaseSha", "appliedAt" FROM toonspectrum_ops.deployment_migration ORDER BY "id"',
      )
    ).rows;
    const byId = new Map(rows.map((row) => [row.id, row]));

    const expectedMarkerChecksum = runtime
      .createHash("sha256")
      .update(
        config.expectedMigrations
          .filter((entry) => Number(entry.id.slice(0, 4)) <= 19)
          .map((entry) => `${entry.id}:${entry.checksum}\n`)
          .join(""),
      )
      .digest("hex");
    const marker = byId.get(config.markerId);
    if (
      !marker
      || marker.checksum !== expectedMarkerChecksum
      || marker.state !== "applied"
      || marker.provenance !== "adopted"
      || !marker.appliedAt
    ) {
      report.reason = "ADOPTION_MARKER_INVALID";
      return report;
    }

    let sawPending = false;
    for (const entry of config.expectedMigrations) {
      const row = byId.get(entry.id);
      const seq = Number(entry.id.slice(0, 4));
      const expectedProvenance =
        seq <= 19 ? "adopted" : entry.id === config.ledgerBootstrapId ? "bootstrap" : "executed";
      if (!row) {
        if (seq <= 19 || entry.id === config.ledgerBootstrapId) {
          report.incompleteIds.push(entry.id);
          continue;
        }
        sawPending = true;
        report.pendingIds.push(entry.id);
        continue;
      }
      if (row.checksum !== entry.checksum) {
        report.checksumDriftIds.push(entry.id);
        continue;
      }
      if (row.state !== "applied" || row.provenance !== expectedProvenance || !row.appliedAt) {
        report.incompleteIds.push(entry.id);
        continue;
      }
      if (sawPending && entry.id !== config.ledgerBootstrapId) {
        report.reason = "LEDGER_ORDER_GAP";
        return report;
      }
      report.appliedCount += 1;
    }

    if (report.checksumDriftIds.length > 0) {
      report.reason = "LEDGER_CHECKSUM_DRIFT";
      return report;
    }
    if (report.incompleteIds.length > 0) {
      report.reason = "LEDGER_INCOMPLETE_ROWS";
      return report;
    }

    report.status = "ok";
    return report;
  } catch (error) {
    report.reason = `INSPECT_FAILED:${error?.code || "ERROR"}`;
    return report;
  } finally {
    if (client) {
      if (inTx) {
        try { await client.query("ROLLBACK"); } catch { /* ignore */ }
      }
      try { await client.end(); } catch { /* ignore */ }
    }
  }
}

// 컨테이너 내부(`onpod exec`)로 직렬화 실행되므로 외부 클로저를 참조하지 않는다.
async function executeAdditiveApplyInsideContainer(config, runtime) {
  const report = {
    schemaVersion: 1,
    operation: "apply",
    status: "error",
    reason: null,
    appliedIds: [],
    skippedIds: [],
    failedId: null,
    pgCode: null,
    lockReleased: false,
  };
  let client;
  let ownerToken = null;
  try {
    let parsed;
    try {
      parsed = new URL(runtime.env?.DATABASE_URL);
    } catch {
      report.reason = "DATABASE_URL_UNAVAILABLE";
      return report;
    }
    if (
      !["postgres:", "postgresql:"].includes(parsed.protocol)
      || parsed.hostname !== config.expectedHost
      || (parsed.port && parsed.port !== "5432")
    ) {
      report.reason = "DATABASE_HOST_MISMATCH";
      return report;
    }

    let Client;
    try {
      Client = runtime.Client ?? runtime.createRequire("/app/apps/api/package.json")("pg").Client;
    } catch (error) {
      const msg = typeof error?.message === "string" ? error.message : "";
      if (
        error?.code === "MODULE_NOT_FOUND"
        && /\bCannot find module ['"](?:pg|\/app\/apps\/api\/package\.json)['"]/u.test(msg)
      ) {
        report.reason = "PG_MODULE_UNAVAILABLE";
        return report;
      }
      throw error;
    }
    client = new Client({
      connectionString: runtime.env.DATABASE_URL,
      application_name: "toonstudio-onpod-additive-apply",
      connectionTimeoutMillis: 10000,
      query_timeout: 90000,
    });
    await client.connect();

    const candidateToken = runtime.randomBytes(32).toString("hex");
    const claimedLock = (
      await client.query(
        'INSERT INTO toonspectrum_ops.deployment_migration_lock ("singleton", "ownerToken", "releaseSha", "acquiredAt") VALUES (true, $1, $2, statement_timestamp()) ON CONFLICT ("singleton") DO NOTHING RETURNING "ownerToken"',
        [candidateToken, config.releaseSha],
      )
    ).rows[0]?.ownerToken;
    if (claimedLock !== candidateToken) {
      report.reason = "MIGRATION_LOCK_ACTIVE";
      return report;
    }
    ownerToken = candidateToken;

    for (const migration of config.pendingMigrations) {
      const existing = (
        await client.query(
          'SELECT "checksum", "state" FROM toonspectrum_ops.deployment_migration WHERE "id" = $1',
          [migration.id],
        )
      ).rows[0];
      if (existing) {
        if (existing.state === "applied" && existing.checksum === migration.checksum) {
          report.skippedIds.push(migration.id);
          continue;
        }
        report.failedId = migration.id;
        report.reason = "LEDGER_ROW_CONFLICT";
        return report;
      }

      await client.query(
        'INSERT INTO toonspectrum_ops.deployment_migration ("id", "checksum", "state", "provenance", "releaseSha", "startedAt", "appliedAt", "updatedAt") VALUES ($1, $2, \'applying\', \'executed\', $3, statement_timestamp(), NULL, statement_timestamp())',
        [migration.id, migration.checksum, config.releaseSha],
      );

      try {
        const leadingTrimmed = migration.contents
          .replace(/^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*/u, "")
          .trimStart();
        const sqlToRun = /^BEGIN\b/iu.test(leadingTrimmed)
          ? migration.contents
          : `BEGIN;\n${migration.contents}\nCOMMIT;`;
        await client.query(sqlToRun);
        await client.query(
          'UPDATE toonspectrum_ops.deployment_migration SET "state" = \'applied\', "appliedAt" = statement_timestamp(), "updatedAt" = statement_timestamp() WHERE "id" = $1 AND "checksum" = $2 AND "releaseSha" = $3 AND "state" = \'applying\'',
          [migration.id, migration.checksum, config.releaseSha],
        );
        report.appliedIds.push(migration.id);
      } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* ignore */ }
        try {
          await client.query(
            'UPDATE toonspectrum_ops.deployment_migration SET "state" = \'failed\', "updatedAt" = statement_timestamp() WHERE "id" = $1 AND "checksum" = $2 AND "releaseSha" = $3 AND "state" = \'applying\'',
            [migration.id, migration.checksum, config.releaseSha],
          );
        } catch { /* fail-closed: applying state also blocks future runs */ }
        report.failedId = migration.id;
        report.pgCode = typeof error?.code === "string" ? error.code : null;
        report.reason = `MIGRATION_EXEC_FAILED:${report.pgCode || "ERROR"}`;
        return report;
      }
    }

    report.status = "ok";
    return report;
  } catch (error) {
    report.pgCode = typeof error?.code === "string" ? error.code : null;
    report.reason = `APPLY_FAILED:${report.pgCode || "ERROR"}`;
    return report;
  } finally {
    if (client && ownerToken) {
      try {
        await client.query(
          'DELETE FROM toonspectrum_ops.deployment_migration_lock WHERE "singleton" = true AND "ownerToken" = $1',
          [ownerToken],
        );
        report.lockReleased = true;
      } catch {
        report.lockReleased = false;
      }
    }
    if (client) {
      try { await client.end(); } catch { /* ignore */ }
    }
  }
}

const ONPOD_DB_OPS_BIN = "/usr/local/bin/toonstudio-core-api-server";
const inspectConfig = (manifest) => ({
  expectedHost: EXPECTED_INTERNAL_DB_HOST, markerId: MARKER_ID, ledgerBootstrapId: LEDGER_BOOTSTRAP_ID,
  expectedMigrations: manifest.map(({ id, checksum }) => ({ id, checksum })),
});
const applyConfig = ({ pendingMigrations, releaseSha }) => {
  if (!SHA40_PATTERN.test(releaseSha || "")) {
    throw new Error("[onpod-migrations] releaseSha는 소문자 40자리 16진수여야 합니다.");
  }
  return {
    expectedHost: EXPECTED_INTERNAL_DB_HOST, releaseSha,
    pendingMigrations: pendingMigrations.map(({ id, checksum, contents }) => ({ id, checksum, contents })),
  };
};
export function resolveOnpodDbOpsRunner(raw) {
  const normalized = raw == null ? "" : String(raw).trim();
  if (normalized === "" || normalized === "node") return "node";
  if (normalized === "rust") return "rust";
  throw new Error("[onpod-migrations] 지원하지 않는 TOONSTUDIO_ONPOD_DB_OPS_RUNNER 값입니다.");
}
export function buildOnpodLedgerInspectRustPayload(manifest) {
  return JSON.stringify(inspectConfig(manifest));
}
export function buildOnpodAdditiveApplyRustPayload(options) {
  return JSON.stringify(applyConfig(options));
}

export function buildOnpodLedgerInspectPayload(manifest) {
  const config = inspectConfig(manifest);
  return `"use strict";\n(async () => {\nconst report = await (${executeLedgerInspectInsideContainer.toString()})(${JSON.stringify(config)}, {
  env: process.env,
  createRequire: require("node:module").createRequire,
  createHash: require("node:crypto").createHash,
});
process.stdout.write(${JSON.stringify(ONPOD_MIGRATION_RESULT_PREFIX)} + JSON.stringify(report) + "\\n");
process.exitCode = report.status === "ok" ? 0 : 1;
})().catch(() => {
process.stdout.write(${JSON.stringify(ONPOD_MIGRATION_RESULT_PREFIX)} + JSON.stringify({schemaVersion:1,operation:"inspect",status:"error",reason:"PAYLOAD_CRASH"}) + "\\n");
process.exitCode = 1;
});\n`;
}

export function buildOnpodAdditiveApplyPayload(options) {
  const config = applyConfig(options);
  return `"use strict";\n(async () => {\nconst report = await (${executeAdditiveApplyInsideContainer.toString()})(${JSON.stringify(config)}, {
  env: process.env,
  createRequire: require("node:module").createRequire,
  randomBytes: require("node:crypto").randomBytes,
});
process.stdout.write(${JSON.stringify(ONPOD_MIGRATION_RESULT_PREFIX)} + JSON.stringify(report) + "\\n");
process.exitCode = report.status === "ok" ? 0 : 1;
})().catch(() => {
process.stdout.write(${JSON.stringify(ONPOD_MIGRATION_RESULT_PREFIX)} + JSON.stringify({schemaVersion:1,operation:"apply",status:"error",reason:"PAYLOAD_CRASH"}) + "\\n");
process.exitCode = 1;
});\n`;
}

export async function runOnpodLedgerInspectWithClient(manifest, runtime) {
  return executeLedgerInspectInsideContainer(inspectConfig(manifest), runtime);
}

export async function runOnpodAdditiveApplyWithClient({ pendingMigrations, releaseSha }, runtime) {
  return executeAdditiveApplyInsideContainer({ expectedHost: EXPECTED_INTERNAL_DB_HOST, releaseSha, pendingMigrations }, runtime);
}

export function parseOnpodMigrationExecOutput(raw) {
  if (typeof raw !== "string") {
    throw new Error("[onpod-migrations] onpod exec 출력이 비어 있습니다.");
  }
  const lines = raw
    .split(/\r?\n/u)
    .filter((line) => line.startsWith(ONPOD_MIGRATION_RESULT_PREFIX));
  if (lines.length !== 1) {
    throw new Error("[onpod-migrations] onpod exec 응답에서 단일 결과 JSON을 찾지 못했습니다.");
  }
  return JSON.parse(lines[0].slice(ONPOD_MIGRATION_RESULT_PREFIX.length));
}

export async function wakeOnpodOriginIfSleeping({
  originUrl,
  fetchImpl = fetch,
  maxAttempts = 10,
  delayMs = 3_000,
}) {
  const liveUrl = `${originUrl.replace(/\/+$/u, "")}/api/health/live`;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetchImpl(liveUrl, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
      void response.body?.cancel().catch(() => undefined);
      if (response.status === 200) return true;
    } catch {
      // 절전 해제 중 일시 오류는 재시도한다.
    }
    if (attempt < maxAttempts) {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, delayMs));
    }
  }
  return false;
}

function isMissingContainerNodeError(execError) {
  if (!execError || typeof execError !== "object" || execError.code === "ENOENT") {
    return false;
  }
  const stderr = typeof execError.stderr === "string" ? execError.stderr : "";
  const messageLines = (execError instanceof Error ? execError.message : "")
    .split(/\r?\n/u)
    .filter((line) => !/^Command failed:/u.test(line.trim()));
  const detail = [stderr, ...messageLines].join("\n");
  return (
    /(?<![\w-])['"]?node['"]?:\s*(?:not found|no such file(?:\s+or directory)?)\b/iu.test(detail)
    || /\bexec:\s*['"]?node['"]?\s*:\s*(?:executable file not found|not found)\b/iu.test(detail)
    || /\bexecutable file not found\b[^\n]*(?<![\w-])['"]?node['"]?(?![\w-])/iu.test(detail)
    || /\bno such file or directory\b[^\n]*(?<![\w-])['"]?node['"]?(?![\w-])/iu.test(detail)
  );
}

function createMissingNodePgError(appName, code) {
  return new Error(
    `[onpod-migrations] 컨테이너(${appName})에서 Node.js 또는 /app/apps/api/package.json(pg) 런타임을 찾지 못했습니다(${code}). `
    + "Node-less rust-pg17-runtime 이미지에서는 외부 마이그레이션 실행기(VPC 접근 러너 또는 별도 마이그레이션 잡)로 선행 실행한 뒤 "
    + "`--skip-additive-migrations`로 배포하세요.",
  );
}

function execDbOpsOnOnpod({ onpodBin, appName, runner, subcommand, payload, timeoutSeconds, root, childEnv, execFileImpl }) {
  const targetArgs = runner === "rust"
    ? [ONPOD_DB_OPS_BIN, "db-ops", subcommand]
    : ["node", "--max-old-space-size=96", "-"];
  let stdout;
  let execError = null;
  try {
    stdout = execFileImpl(onpodBin, ["exec", appName, "--stdin", "--timeout", String(timeoutSeconds), "--", ...targetArgs], {
      cwd: root, env: childEnv, input: payload, encoding: "utf8",
      maxBuffer: MAX_EXEC_OUTPUT_BYTES, stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (error) {
    execError = error;
    stdout = typeof error?.stdout === "string" ? error.stdout : "";
  }
  try {
    return { parsed: parseOnpodMigrationExecOutput(stdout), execError };
  } catch {
    if (runner === "node" && isMissingContainerNodeError(execError)) {
      throw createMissingNodePgError(appName, "NODE_RUNTIME_UNAVAILABLE");
    }
    if (execError) {
      throw new Error(
        `[onpod-migrations] ${runner === "rust" ? "rust db-ops" : "onpod exec"} 실행 실패: ${redactSensitiveText(execError instanceof Error ? execError.message : "CLI 오류")}`,
        { cause: execError },
      );
    }
    throw new Error("[onpod-migrations] onpod exec JSON 결과를 파싱하지 못했습니다.");
  }
}

export async function inspectAndApplyOnpodAdditiveMigrations({
  appName, originUrl, releaseSha, childEnv, root = ROOT, dryRun = false,
  appState = "running", onpodBin = "onpod", execFileImpl = execFileSync, fetchImpl = fetch,
  dbOpsRunner = childEnv?.TOONSTUDIO_ONPOD_DB_OPS_RUNNER ?? process.env.TOONSTUDIO_ONPOD_DB_OPS_RUNNER ?? "node",
}) {
  if (!SHA40_PATTERN.test(releaseSha || "")) {
    throw new Error("[onpod-migrations] releaseSha는 소문자 40자리 16진수 SHA여야 합니다.");
  }
  const runner = resolveOnpodDbOpsRunner(dbOpsRunner);
  const manifest = loadReviewedMigrationManifest(root);
  if (appState !== "running") {
    const woke = await wakeOnpodOriginIfSleeping({ originUrl, fetchImpl });
    if (!woke) {
      throw new Error(`[onpod-migrations] ${appName} 컨테이너가 기동되지 않아 마이그레이션 점검을 중단했습니다.`);
    }
  }
  const inspectPayload = runner === "rust" ? buildOnpodLedgerInspectRustPayload(manifest) : buildOnpodLedgerInspectPayload(manifest);
  const { parsed: inspect } = execDbOpsOnOnpod({
    onpodBin, appName, runner, subcommand: "inspect-ledger", payload: inspectPayload,
    timeoutSeconds: 45, root, childEnv, execFileImpl,
  });

  if (inspect.status !== "ok") {
    if (inspect.reason === "PG_MODULE_UNAVAILABLE") {
      throw createMissingNodePgError(appName, "PG_MODULE_UNAVAILABLE");
    }
    throw new Error(
      `[onpod-migrations] 운영 DB 원장 사전 점검 실패 (${inspect.reason || "UNKNOWN"}, drift=${inspect.checksumDriftIds?.length ?? 0}, incomplete=${inspect.incompleteIds?.length ?? 0}, lock=${inspect.durableLockCount ?? "unknown"})`,
    );
  }

  const pendingIds = Array.isArray(inspect.pendingIds) ? inspect.pendingIds : [];
  if (pendingIds.length === 0) {
    return {
      status: "up-to-date",
      appliedCount: inspect.appliedCount,
      pendingIds: [],
      appliedIds: [],
    };
  }

  const byId = new Map(manifest.map((entry) => [entry.id, entry]));
  const pendingMigrations = pendingIds.map((id) => {
    const entry = byId.get(id);
    if (!entry) {
      throw new Error(`[onpod-migrations] 매니페스트에서 미적용 항목을 찾지 못했습니다: ${id}`);
    }
    verifyAdditiveOnpodMigrationSql(entry.id, entry.contents);
    return entry;
  });

  if (dryRun) {
    return {
      status: "dry-run-ready",
      appliedCount: inspect.appliedCount,
      pendingIds,
      appliedIds: [],
    };
  }

  const applyPayload = runner === "rust"
    ? buildOnpodAdditiveApplyRustPayload({ pendingMigrations, releaseSha })
    : buildOnpodAdditiveApplyPayload({ pendingMigrations, releaseSha });
  const { parsed: applied } = execDbOpsOnOnpod({
    onpodBin, appName, runner, subcommand: "apply-additive", payload: applyPayload,
    timeoutSeconds: 120, root, childEnv, execFileImpl,
  });

  if (applied.status !== "ok" || applied.lockReleased !== true) {
    if (applied.reason === "PG_MODULE_UNAVAILABLE") {
      throw createMissingNodePgError(appName, "PG_MODULE_UNAVAILABLE");
    }
    throw new Error(
      `[onpod-migrations] 추가형 마이그레이션 적용 중단 (failedId=${applied.failedId ?? "none"}, reason=${applied.reason ?? "LOCK_NOT_RELEASED"}, lockReleased=${String(applied.lockReleased)}, appliedBeforeFailure=${applied.appliedIds?.length ?? 0})`,
    );
  }

  return {
    status: "applied",
    appliedCount: inspect.appliedCount + (applied.appliedIds?.length ?? 0),
    pendingIds,
    appliedIds: applied.appliedIds ?? [],
    skippedIds: applied.skippedIds ?? [],
  };
}
