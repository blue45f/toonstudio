import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CAREER_CONFIRMATION_FUNCTIONS, CAREER_CONFIRMATION_RELATIONS, buildCareerConfirmationCapabilitySql, buildCareerConfirmationRuntimeAclSql } from './creator-career-confirmation-database-contract.mjs';
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const sql = read('../apps/api/src/platform/database/migrations/0080_creator_career_confirmation.sql');
test('정본 0080은 0154까지의 migration과 원본0078을 보존하며 원자성을 유지한다', () => {
  expect(sql).toMatch(/\nBEGIN;[\s\S]*COMMIT;\s*$/u);
  const migrationsThrough0154 = readdirSync(new URL('../apps/api/src/platform/database/migrations/', import.meta.url)).filter((f) => /^\d{4}_.+\.sql$/u.test(f)).sort().slice(0, 154);
  expect(migrationsThrough0154).toHaveLength(154);
  expect(migrationsThrough0154[130]).toBe('0131_studio_space_poll.sql');
  expect(migrationsThrough0154[131]).toBe('0132_admin_production_changes.sql');
  expect(migrationsThrough0154[132]).toBe('0133_production_division_os.sql');
  expect(migrationsThrough0154[133]).toBe('0134_admin_final_submission.sql');
  expect(migrationsThrough0154[134]).toBe('0135_studio_ai_image_generation_ledger.sql');
  expect(migrationsThrough0154.at(-2)).toBe('0153_studio_ai_monthly_credits_ledger.sql');
  expect(migrationsThrough0154.at(-1)).toBe('0154_ip_governance_persistence.sql');
  expect(createHash('sha256').update(read('../apps/api/src/platform/database/migrations/0078_creator_hiring_workspace.sql')).digest('hex')).toBe('c8094e53ce497dfd8f0649adb3e51ad67ae4a67f27d4547b5863484d2e8e2085');
  expect([...sql.matchAll(/CREATE TABLE (\w+)/gu)].map((m) => m[1]).sort()).toEqual(CAREER_CONFIRMATION_RELATIONS.map((r) => r.relation).sort());
  expect([...sql.matchAll(/CREATE FUNCTION (\w+)/gu)].map((m) => m[1]).sort()).toEqual([...CAREER_CONFIRMATION_FUNCTIONS].sort());
  expect(sql).not.toMatch(/SECURITY DEFINER|CREATE OR REPLACE|ALTER TABLE creator_hiring_/u);
});
test('least privilege contract grants only state and one-way redaction columns, never audit mutation or DDL', () => {
  const acl = buildCareerConfirmationRuntimeAclSql('fixture_runtime');
  expect(acl).not.toMatch(/GRANT[^;]*(?:DELETE|TRUNCATE|TRIGGER|REFERENCES|ALL|TO PUBLIC)/u);
  expect(acl).not.toMatch(/GRANT UPDATE[^;]*confirmation_(?:event|receipt)/u);
  expect(acl).toContain('GRANT UPDATE ("state","revision","confirmed_at","snapshot","redacted_at","redaction_reason")');
  expect(acl).not.toContain('creator_hiring_');
  expect(acl).toContain('REVOKE ALL PRIVILEGES (%s)');
  for (const check of ['WITH GRANT OPTION', 'has_column_privilege(0::oid', 'has_table_privilege(0::oid', 'pg_auth_members', 'prosecdef', 'convalidated', 'indisvalid']) expect(sql).toContain(check);
  expect(buildCareerConfirmationCapabilitySql('fixture_runtime')).toContain('SET LOCAL ROLE "fixture_runtime"');
});
test.each(['public', 'PUBLIC', '', 'runtime-role', 'role";DROP'])('rejects unsafe role %s', (role) => {
  expect(() => buildCareerConfirmationRuntimeAclSql(role)).toThrow(); expect(() => buildCareerConfirmationCapabilitySql(role)).toThrow();
});
