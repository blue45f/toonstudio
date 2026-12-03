import { expect, it } from "vitest";

import { loadBootstrapContract } from "./bootstrap-empty-production-database.mjs";
import { buildIpGovernanceCapabilitySql, buildIpGovernanceRuntimeAclSql } from "./ip-governance-database-contract.mjs";
import { buildManagedRuntimeAclSql } from "./prepare-managed-database-bootstrap.mjs";
import { applyProtectedRecordRuntimeContracts, buildProtectedRecordCapabilitySql } from "./protected-record-database-contracts.mjs";
import { POST_BASELINE_RELATIONS } from "./run-production-database-migrations-relations.mjs";

const migrationId = "0154_ip_governance_persistence";
const role = "fixture_runtime";
const relations = ["ip_governance_issued_trust_seals", "ip_governance_title_revocations"];

it("정본 부트스트랩은 기존 JSONB를 변경하지 않는 권리 원장 migration을 포함한다", () => {
  const contract = loadBootstrapContract();
  const migration = contract.pending.find(({ id }) => id === migrationId);
  expect(migration).toBeDefined();
  expect(migration.contents).toMatch(/\nBEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(migration.contents).not.toMatch(/\b(?:UPDATE public\.|DELETE FROM|DROP TABLE|TRUNCATE)\b/u);
  expect(contract.fingerprintPaths).toContain(migration.relativePath);
  for (const name of relations) {
    expect(migration.contents).toContain(`CREATE TABLE IF NOT EXISTS public.${name}`);
    expect(migration.contents).toContain(`ALTER TABLE public.${name} ENABLE ROW LEVEL SECURITY`);
    expect(POST_BASELINE_RELATIONS).toContain(name);
  }
  expect(migration.contents).toContain("payload JSONB NOT NULL");
  expect(migration.contents).toContain("FROM public.ip_governance_revocations");
  expect(migration.contents).toContain("ON CONFLICT (slug, seal_digest_hash) DO NOTHING");
  expect(migration.contents).not.toMatch(/FROM public\.ip_governance_trust_seals/u);
});

it("인증과 철회의 실제 열에만 런타임 권한을 부여하고 두 부트스트랩에서 공유한다", () => {
  const acl = buildIpGovernanceRuntimeAclSql(role);
  const capability = buildIpGovernanceCapabilitySql(role);
  expect(acl).toContain('GRANT UPDATE ("payload", "superseded_seal_digest_hash", "updated_at") ON TABLE public.ip_governance_issued_trust_seals');
  expect(acl).toContain('GRANT UPDATE ("payload", "revoked_at") ON TABLE public.ip_governance_title_revocations');
  expect(acl).toContain("CREATE POLICY ip_governance_issued_trust_seals_runtime");
  expect(acl).not.toMatch(/GRANT[^;]*(?:DELETE|TRUNCATE|TO PUBLIC|ip_governance_creator_alerts)/u);
  expect(acl).toContain("REVOKE ALL PRIVILEGES (");
  expect(capability).toContain("has_any_column_privilege(browser_role");
  expect(capability).toContain("pg_catalog.pg_policies");
  const executed = [];
  applyProtectedRecordRuntimeContracts((sql) => executed.push(sql), role);
  expect(executed).toEqual(expect.arrayContaining([acl, capability]));
  expect(buildProtectedRecordCapabilitySql(role)).toContain(capability);
  const managedAcl = buildManagedRuntimeAclSql(role);
  expect(managedAcl).toContain('GRANT INSERT ("slug", "payload", "updated_at") ON TABLE public.ip_governance_issued_trust_seals');
  expect(managedAcl).toContain("CREATE POLICY ip_governance_title_revocations_runtime");
});

it.each(["public", "anon", "authenticated", "service_role", "postgres", "pg_read_all_data", "supabase_admin", "bad-role"])(
  "전용 앱 이외의 역할에는 ACL을 만들지 않는다: %s",
  (role) => {
    expect(() => buildIpGovernanceRuntimeAclSql(role)).toThrow();
    expect(() => buildIpGovernanceCapabilitySql(role)).toThrow();
  },
);
