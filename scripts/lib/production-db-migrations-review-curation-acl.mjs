import { validateRuntimeDatabaseRole } from "../validate-production-database-url.mjs";
import { sqlLiteral } from "./production-db-migrations-planning.mjs";

export const MARKETPLACE_REVIEW_CURATION_MUTABLE_COLUMNS = Object.freeze([
  "placement", "revision", "reason", "updatedBy", "updatedAt",
]);
const TABLES = ["creator_marketplace_review_curation", "creator_marketplace_review_curation_audit"];

/** @param {string} runtimeRole @returns {string} */
export function buildMarketplaceReviewCurationRuntimeAclSql(runtimeRole) {
  const role = validateRuntimeDatabaseRole(runtimeRole);
  const columns = MARKETPLACE_REVIEW_CURATION_MUTABLE_COLUMNS.map((column) => `"${column}"`).join(", ");
  return TABLES.map((table) => `
DO $market_review_curation_columns$
DECLARE column_list text;
BEGIN
  SELECT string_agg(format('%I', attname), ', ' ORDER BY attnum) INTO column_list
  FROM pg_catalog.pg_attribute
  WHERE attrelid = 'public.${table}'::regclass AND attnum > 0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.${table} FROM %I', column_list, ${sqlLiteral(role)});
  EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.${table} FROM PUBLIC', column_list);
END
$market_review_curation_columns$;
REVOKE ALL ON TABLE public.${table} FROM "${role}";
REVOKE ALL ON TABLE public.${table} FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE public.${table} TO "${role}";
${table === TABLES[0] ? `GRANT UPDATE (${columns}) ON TABLE public.${table} TO "${role}";` : ""}
ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ${table}_runtime ON public.${table};
CREATE POLICY ${table}_runtime ON public.${table}
  FOR ALL TO "${role}" USING (true) WITH CHECK (true);
`).join("\n") + `
REVOKE ALL ON FUNCTION public.market_review_curation_audit_immutable_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.market_review_curation_audit_immutable_guard() FROM "${role}";
`;
}

/** @param {string} runtimeRole @returns {string} */
export function buildMarketplaceReviewCurationRuntimeAclViolationSql(runtimeRole) {
  const role = sqlLiteral(validateRuntimeDatabaseRole(runtimeRole));
  const mutable = MARKETPLACE_REVIEW_CURATION_MUTABLE_COLUMNS.map(sqlLiteral).join(", ");
  const tables = TABLES.map((table) => `(
    NOT pg_catalog.has_table_privilege(${role}, 'public.${table}', 'SELECT')
    OR NOT pg_catalog.has_table_privilege(${role}, 'public.${table}', 'INSERT')
    OR EXISTS (
      SELECT 1 FROM unnest(ARRAY['UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']::text[]) denied(privilege)
      WHERE pg_catalog.has_table_privilege(${role}, 'public.${table}', denied.privilege)
    )
    OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_attribute attribute
      WHERE attribute.attrelid = 'public.${table}'::regclass AND attribute.attnum > 0 AND NOT attribute.attisdropped
        AND pg_catalog.has_column_privilege(${role}, attribute.attrelid, attribute.attname, 'UPDATE')
          IS DISTINCT FROM (${table === TABLES[0] ? `attribute.attname = ANY(ARRAY[${mutable}]::text[])` : "false"})
    )
    OR EXISTS (
      SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']::text[]) denied(privilege)
      WHERE pg_catalog.has_any_column_privilege(0::oid, 'public.${table}', denied.privilege)
    )
    OR EXISTS (
      SELECT 1 FROM unnest(ARRAY['DELETE','TRUNCATE','TRIGGER']::text[]) denied(privilege)
      WHERE pg_catalog.has_table_privilege(0::oid, 'public.${table}', denied.privilege)
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class relation
      JOIN pg_catalog.pg_policy policy ON policy.polrelid = relation.oid
      WHERE relation.oid = 'public.${table}'::regclass AND relation.relrowsecurity
        AND policy.polname = '${table}_runtime' AND policy.polcmd = '*'
        AND policy.polroles = ARRAY[${role}::regrole::oid]
        AND pg_catalog.pg_get_expr(policy.polqual, policy.polrelid) = 'true'
        AND pg_catalog.pg_get_expr(policy.polwithcheck, policy.polrelid) = 'true'
    )
  )`).join(" OR ");
  return `(${tables} OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger audit_trigger
    JOIN pg_catalog.pg_proc guard ON guard.oid = audit_trigger.tgfoid
    WHERE audit_trigger.tgrelid = 'public.creator_marketplace_review_curation_audit'::regclass
      AND audit_trigger.tgname = 'market_review_curation_audit_immutable'
      AND NOT audit_trigger.tgisinternal AND audit_trigger.tgenabled = 'O' AND audit_trigger.tgtype = 58
      AND guard.pronamespace = 'public'::regnamespace
      AND guard.proname = 'market_review_curation_audit_immutable_guard'
      AND NOT guard.prosecdef AND guard.prorettype = 'trigger'::regtype
  ))`;
}
