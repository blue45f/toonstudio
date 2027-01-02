import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { test } = process.env.VITEST ? await import("vitest") : await import("node:test");
import { buildCutsReactionRuntimeAclSql, buildCutsReactionCapabilitySql } from "./cuts-reaction-database-contract.mjs";
import { buildStudioProjectPersistenceRuntimeAclSql, buildStudioProjectPersistenceCapabilitySql } from "./studio-project-persistence-database-contract.mjs";
import { HISTORICAL_BASELINE_RELATIONS, POST_BASELINE_RELATIONS } from "./run-production-database-migrations-relations.mjs";
import { EXPECTED_POST_BASELINE_RELATIONS } from "./lib/production-db-migrations-readiness.fixture.mjs";
import { BOOTSTRAP_CONTRACT_PATHS } from "./bootstrap-database-contract-paths.mjs";

const role = "synthetic_runtime";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("cuts reaction contract declares only repository-specific privileges", () => {
  const grants = buildCutsReactionRuntimeAclSql(role);
  assert.deepEqual(grants.match(/^GRANT .*;$/gmu), [
    'GRANT SELECT, INSERT, DELETE ON TABLE public.cuts_clip_like TO "synthetic_runtime";',
    'GRANT SELECT, INSERT ON TABLE public.cuts_clip_view TO "synthetic_runtime";',
  ]);
  assert.equal((grants.match(/^REVOKE ALL ON TABLE.*FROM PUBLIC, "synthetic_runtime";$/gmu) ?? []).length, 2);
  assert.doesNotMatch(grants, /GRANT OPTION|ALTER ROLE|ALTER TABLE/u);
  const verification = buildCutsReactionCapabilitySql(role);
  assert.match(verification, /'public\.cuts_clip_like'/u);
  assert.match(verification, /'public\.cuts_clip_view'/u);
  assert.match(verification, /pg_catalog\.pg_has_role/u);
  assert.match(verification, /WITH GRANT OPTION/u);
  assert.match(verification, /pg_catalog\.has_column_privilege\(0::oid/u);
  for (const rejected of ["public", "anon", "authenticated", "service_role", "postgres", "supabase_admin", "pg_read_all_data", "invalid-role"]) {
    assert.throws(() => buildCutsReactionRuntimeAclSql(rejected));
    assert.throws(() => buildCutsReactionCapabilitySql(rejected));
  }
});

test("story conti uses existing protected document table contract", () => {
  const grants = buildStudioProjectPersistenceRuntimeAclSql(role);
  assert.deepEqual(grants.match(/^GRANT .*public\.studio_story_conti_document.*;$/gmu), [
    'GRANT SELECT, INSERT ON TABLE public.studio_story_conti_document TO "synthetic_runtime";',
    'GRANT UPDATE (revision, document, updated_at) ON TABLE public.studio_story_conti_document TO "synthetic_runtime";',
  ]);
  assert.match(buildStudioProjectPersistenceCapabilitySql(role), /'studio_story_conti_document'/u);
});

test("every new relation belongs to readiness and post-baseline inventories", () => {
  const migrations = ["0180_cuts_clip_reaction.sql", "0181_studio_story_conti_document.sql"];
  const tables = migrations.flatMap((name) => [...read(`../apps/api/src/platform/database/migrations/${name}`).matchAll(/CREATE TABLE IF NOT EXISTS public\.([a-z_]+)/gu)]).map((m) => m[1]);
  assert.deepEqual(tables, ["cuts_clip_like", "cuts_clip_view", "studio_story_conti_document"]);
  const inventory = read("../apps/api/src/modules/health/health-readiness-inventory.ts").split("export const REQUIRED_DATABASE_RELATIONS = [")[1].split("]")[0];
  for (const table of tables) {
    assert.equal((inventory.match(new RegExp(`"${table}"`, "gu")) ?? []).length, 1);
    assert(!HISTORICAL_BASELINE_RELATIONS.includes(table));
    assert(POST_BASELINE_RELATIONS.includes(table));
    assert(EXPECTED_POST_BASELINE_RELATIONS.includes(table));
  }
  assert.deepEqual([...POST_BASELINE_RELATIONS].sort(), [...EXPECTED_POST_BASELINE_RELATIONS].sort());
});

test("migration and managed bootstrap route through the narrow contract builders", () => {
  assert(BOOTSTRAP_CONTRACT_PATHS.includes("scripts/cuts-reaction-database-contract.mjs"));
  const protectedContracts = read("./protected-record-database-contracts.mjs");
  const managed = read("./prepare-managed-database-bootstrap.mjs");
  assert.match(protectedContracts, /\[buildCutsReactionRuntimeAclSql, buildCutsReactionCapabilitySql\]/u);
  assert.match(protectedContracts, /\[buildStudioProjectPersistenceRuntimeAclSql, buildStudioProjectPersistenceCapabilitySql\]/u);
  assert.match(managed, /\n {4}buildCutsReactionRuntimeAclSql,/u);
  assert.match(managed, /\n {4}buildStudioProjectPersistenceRuntimeAclSql,/u);
});
