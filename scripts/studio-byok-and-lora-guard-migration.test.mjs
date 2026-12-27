import { expect, test } from "vitest";
import { loadMigrationManifest } from "./run-production-database-migrations.mjs";

const MIGRATION_ID = "0173_studio_byok_and_lora_guard";

function stripSqlComments(sql) {
  return sql.replace(/--[^\n]*/gu, "").replace(/\/\*[\s\S]*?\*\//gu, "");
}

function getMigration() {
  const migration = loadMigrationManifest().find(({ id }) => id === MIGRATION_ID);
  expect(migration, `manifest에 ${MIGRATION_ID} 항목이 있어야 한다`).toBeDefined();
  return migration;
}

test("0173 마이그레이션은 순수 추가형·재실행 안전 DDL만 포함하고 트랜잭션 타임아웃을 설정한다", () => {
  const { contents } = getMigration();
  const code = stripSqlComments(contents);

  expect(code).toMatch(/\bBEGIN;/u);
  expect(code).toContain("SET LOCAL lock_timeout = '5s';");
  expect(code).toContain("SET LOCAL statement_timeout = '90s';");
  expect(code).toMatch(/\bCOMMIT;/u);

  for (const forbidden of [/\bDROP\b/iu, /\bALTER\b/iu, /\bTRUNCATE\b/iu, /\bRENAME\b/iu]) {
    expect(code).not.toMatch(forbidden);
  }

  for (const statement of [
    "CREATE TABLE IF NOT EXISTS public.studio_byok_workspace_policy",
    "CREATE INDEX IF NOT EXISTS studio_byok_workspace_policy_owner_idx",
    "CREATE SEQUENCE IF NOT EXISTS public.studio_lora_guard_job_seq",
    "CREATE TABLE IF NOT EXISTS public.studio_lora_guard_daily_spend",
    "CREATE TABLE IF NOT EXISTS public.studio_lora_guard_monthly_spend",
    "CREATE TABLE IF NOT EXISTS public.studio_lora_guard_user_daily_queue",
    "CREATE INDEX IF NOT EXISTS studio_lora_guard_user_daily_queue_day_idx",
    "CREATE TABLE IF NOT EXISTS public.studio_lora_guard_idempotency_receipt",
    "CREATE INDEX IF NOT EXISTS studio_lora_guard_idempotency_receipt_created_idx",
  ]) {
    expect(code).toContain(statement);
  }

  for (const unguarded of [
    /\bCREATE TABLE\s+(?!IF NOT EXISTS\b)/iu,
    /\bCREATE (?:UNIQUE )?INDEX\s+(?!IF NOT EXISTS\b)/iu,
    /\bCREATE SEQUENCE\s+(?!IF NOT EXISTS\b)/iu,
  ]) {
    expect(code).not.toMatch(unguarded);
  }
});

test("studio_byok_workspace_policy는 평문 API 키 없이 마스킹 힌트와 0원 토큰 차감을 강제한다", () => {
  const code = stripSqlComments(getMigration().contents);
  const block = code.match(
    /CREATE TABLE IF NOT EXISTS public\.studio_byok_workspace_policy \(([\s\S]*?)\);\n/u,
  )?.[1];
  expect(block).toBeDefined();

  expect(block).toContain("workspace_id text PRIMARY KEY REFERENCES public.production_team_workspace(id) ON DELETE CASCADE");
  expect(block).toContain('owner_user_id text NOT NULL REFERENCES public."user"(id) ON DELETE RESTRICT');
  expect(block).toContain("enabled boolean NOT NULL DEFAULT false");
  expect(block).toContain("provider IN ('openai', 'anthropic', 'gemini', 'local')");
  expect(block).toContain("masked_key_hint text");
  expect(block).toContain(String.raw`masked_key_hint ~ '^\*{4}-[A-Za-z0-9]{4}$'`);
  expect(block).toContain("enabled OR masked_key_hint IS NULL");
  expect(block).toContain("platform_token_charge_krw = 0");

  // 평문 API 키·시크릿을 담을 수 있는 컬럼이 없어야 한다.
  expect(block).not.toMatch(/\b(api_key|secret_key|raw_key|plaintext_key|key_material|access_token)\b/iu);
});

test("LoRA 가드 원장 테이블·시퀀스와 PUBLIC 권한 회수 계약을 보장한다", () => {
  const code = stripSqlComments(getMigration().contents);

  for (const fragment of [
    "AS bigint",
    "START WITH 1",
    "INCREMENT BY 1",
    "NO MAXVALUE",
    "NO CYCLE",
    "utc_day text PRIMARY KEY",
    "utc_month text PRIMARY KEY",
    "spent_usd_cents bigint NOT NULL DEFAULT 0",
    "spent_krw bigint NOT NULL DEFAULT 0",
    "CHECK (spent_usd_cents >= 0)",
    "CHECK (spent_krw >= 0)",
    "PRIMARY KEY (user_id, utc_day)",
    "CHECK (used_count >= 0)",
    "PRIMARY KEY (user_id, idempotency_key)",
    "idempotency_key ~ '^[A-Za-z0-9_.:-]{8,128}$'",
    "payload_fingerprint ~ '^[0-9a-f]{64}$'",
    "job_id text NOT NULL UNIQUE",
    "workload_kind IN ('lora_training', 'lora_inference', 'standard_gpu_queue')",
    "jsonb_typeof(receipt) = 'object'",
    "sequence_no bigint NOT NULL UNIQUE",
    "CHECK (sequence_no >= 1)",
    "public.studio_byok_workspace_policy",
    "public.studio_lora_guard_daily_spend",
    "public.studio_lora_guard_monthly_spend",
    "public.studio_lora_guard_user_daily_queue",
    "public.studio_lora_guard_idempotency_receipt",
    "FROM PUBLIC;",
    "REVOKE ALL ON SEQUENCE public.studio_lora_guard_job_seq FROM PUBLIC;",
  ]) {
    expect(code).toContain(fragment);
  }
});
