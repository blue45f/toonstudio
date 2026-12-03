import { validateRuntimeDatabaseRole } from "./database-runtime-role.mjs";

const tables = [
  {
    name: "ip_governance_issued_trust_seals",
    columns: ["slug", "payload", "superseded_seal_digest_hash", "updated_at"],
    insert: ["slug", "payload", "updated_at"],
    update: ["payload", "superseded_seal_digest_hash", "updated_at"],
  },
  {
    name: "ip_governance_title_revocations",
    columns: ["seal_digest_hash", "slug", "payload", "revoked_at"],
    insert: ["seal_digest_hash", "slug", "payload", "revoked_at"],
    update: ["payload", "revoked_at"],
  },
];

const browserRoles = "ARRAY['anon', 'authenticated', 'service_role']";
const tablePrivileges = "SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER";
const columnNames = (columns) => columns.map((column) => `"${column}"`).join(", ");

function runtimeRole(value) {
  const role = validateRuntimeDatabaseRole(value);
  if (["public", "anon", "authenticated", "service_role", "postgres"].includes(role) || /^(?:pg_|supabase_)/u.test(role)) {
    throw new Error("작품 권리 원장에는 전용 API 런타임 역할이 필요합니다.");
  }
  return role;
}

export function buildIpGovernanceRuntimeAclSql(value) {
  const role = `"${runtimeRole(value)}"`;
  return tables.map(({ name, columns, insert, update }) => {
    const relation = `public.${name}`;
    const policy = `${name}_runtime`;
    const allColumns = columnNames(columns);
    return `
REVOKE ALL ON TABLE ${relation} FROM PUBLIC, ${role};
REVOKE ALL PRIVILEGES (${allColumns}) ON TABLE ${relation} FROM PUBLIC, ${role};
DO $ip_governance_browser_acl$
DECLARE browser_role text;
BEGIN
  FOREACH browser_role IN ARRAY ${browserRoles} LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = browser_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE ${relation} FROM %I', browser_role);
      EXECUTE format('REVOKE ALL PRIVILEGES (${allColumns}) ON TABLE ${relation} FROM %I', browser_role);
    END IF;
  END LOOP;
END
$ip_governance_browser_acl$;
DROP POLICY IF EXISTS ${policy} ON ${relation};
GRANT SELECT ON TABLE ${relation} TO ${role};
GRANT INSERT (${columnNames(insert)}) ON TABLE ${relation} TO ${role};
GRANT UPDATE (${columnNames(update)}) ON TABLE ${relation} TO ${role};
CREATE POLICY ${policy} ON ${relation} TO ${role} USING (true) WITH CHECK (true);`;
  }).join("\n");
}

export function buildIpGovernanceCapabilitySql(value) {
  const role = runtimeRole(value);
  const allows = (columns) => `ARRAY[${columns.map((column) => `'${column}'`).join(", ")}]::text[]`;
  const checks = tables.map(({ name, columns, insert, update }) => {
    const relation = `public.${name}`;
    const tableExpression = `'${relation}'`;
    return `
  IF to_regclass(${tableExpression}) IS NULL THEN
    RAISE EXCEPTION 'IP governance relation is missing: ${name}';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid = ${tableExpression}::regclass)
    OR NOT has_table_privilege('${role}', ${tableExpression}, 'SELECT')
    OR has_table_privilege('${role}', ${tableExpression}, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    OR has_table_privilege(0::oid, ${tableExpression}, '${tablePrivileges}')
    OR has_any_column_privilege(0::oid, ${tableExpression}, 'SELECT,INSERT,UPDATE,REFERENCES')
    OR EXISTS (
      SELECT 1 FROM unnest(${allows(columns)}) AS expected(column_name)
      LEFT JOIN pg_catalog.pg_attribute AS attribute
        ON attribute.attrelid = ${tableExpression}::regclass AND attribute.attname::text = expected.column_name
        AND attribute.attnum > 0 AND NOT attribute.attisdropped
      WHERE attribute.attname IS NULL
        OR NOT has_column_privilege('${role}', attribute.attrelid, attribute.attnum, 'SELECT')
        OR has_column_privilege('${role}', attribute.attrelid, attribute.attnum, 'INSERT') <> (expected.column_name = ANY(${allows(insert)}))
        OR has_column_privilege('${role}', attribute.attrelid, attribute.attnum, 'UPDATE') <> (expected.column_name = ANY(${allows(update)}))
        OR has_column_privilege('${role}', attribute.attrelid, attribute.attnum, 'REFERENCES')
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_policies
      WHERE schemaname = 'public' AND tablename = '${name}' AND policyname = '${name}_runtime'
        AND roles = ARRAY['${role}'::name] AND cmd = 'ALL' AND qual = 'true' AND with_check = 'true'
    )
  THEN
    RAISE EXCEPTION 'IP governance access contract does not match: ${name}';
  END IF;
  FOREACH browser_role IN ARRAY ${browserRoles} LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = browser_role)
      AND (has_table_privilege(browser_role, ${tableExpression}, '${tablePrivileges}')
        OR has_any_column_privilege(browser_role, ${tableExpression}, 'SELECT,INSERT,UPDATE,REFERENCES'))
    THEN
      RAISE EXCEPTION 'IP governance relation is accessible to a browser role: ${name}';
    END IF;
  END LOOP;`;
  }).join("\n");
  return `
DO $ip_governance_capability$
DECLARE browser_role text;
BEGIN
${checks}
END
$ip_governance_capability$;
`;
}
