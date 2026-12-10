import { validateRuntimeDatabaseRole } from "../validate-production-database-url.mjs";
import { sqlLiteral } from "./production-db-migrations-planning.mjs";

export const MARKETPLACE_REVIEW_ATTACHMENT_MUTABLE_COLUMNS = Object.freeze([
  "reviewId", "reviewKey", "position", "state", "providerId", "bucket", "objectPath", "digest",
  "contentType", "byteLength", "width", "height", "leaseToken", "leaseExpiresAt",
  "cleanupAt", "updatedAt", "deletedAt",
]);

export function buildMarketplaceReviewAttachmentRuntimeAclSql(runtimeRole) {
  const role = validateRuntimeDatabaseRole(runtimeRole);
  const columns = MARKETPLACE_REVIEW_ATTACHMENT_MUTABLE_COLUMNS.map((column) => `"${column}"`).join(", ");
  return `
DO $market_review_attachment_columns$
DECLARE column_list text;
BEGIN
  SELECT string_agg(format('%I', attname), ', ' ORDER BY attnum) INTO column_list
  FROM pg_catalog.pg_attribute
  WHERE attrelid = 'public.creator_marketplace_review_attachment'::regclass
    AND attnum > 0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.creator_marketplace_review_attachment FROM %I',
    column_list, ${sqlLiteral(role)});
  EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.creator_marketplace_review_attachment FROM PUBLIC', column_list);
END
$market_review_attachment_columns$;
REVOKE ALL ON TABLE public.creator_marketplace_review_attachment FROM "${role}";
REVOKE ALL ON TABLE public.creator_marketplace_review_attachment FROM PUBLIC;
GRANT SELECT, INSERT ON TABLE public.creator_marketplace_review_attachment TO "${role}";
GRANT UPDATE (${columns}) ON TABLE public.creator_marketplace_review_attachment TO "${role}";
ALTER TABLE public.creator_marketplace_review_attachment ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS marketplace_review_attachment_runtime ON public.creator_marketplace_review_attachment;
CREATE POLICY marketplace_review_attachment_runtime ON public.creator_marketplace_review_attachment
  FOR ALL TO "${role}" USING (true) WITH CHECK (true);
`;
}

export function buildMarketplaceReviewAttachmentRuntimeAclViolationSql(runtimeRole) {
  const role = validateRuntimeDatabaseRole(runtimeRole);
  const roleLiteral = sqlLiteral(role);
  const columns = MARKETPLACE_REVIEW_ATTACHMENT_MUTABLE_COLUMNS.map(sqlLiteral).join(", ");
  return `(
    NOT pg_catalog.has_table_privilege(${roleLiteral}, 'public.creator_marketplace_review_attachment', 'SELECT')
    OR NOT pg_catalog.has_table_privilege(${roleLiteral}, 'public.creator_marketplace_review_attachment', 'INSERT')
    OR EXISTS (
      SELECT 1 FROM unnest(ARRAY['UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']::text[]) denied(privilege)
      WHERE pg_catalog.has_table_privilege(${roleLiteral}, 'public.creator_marketplace_review_attachment', denied.privilege)
    )
    OR EXISTS (
      SELECT 1 FROM unnest(ARRAY[${columns}]::text[]) needed(column_name)
      WHERE NOT pg_catalog.has_column_privilege(${roleLiteral}, 'public.creator_marketplace_review_attachment', needed.column_name, 'UPDATE')
    )
    OR EXISTS (
      SELECT 1 FROM pg_catalog.pg_attribute attribute
      WHERE attribute.attrelid = 'public.creator_marketplace_review_attachment'::regclass
        AND attribute.attnum > 0 AND NOT attribute.attisdropped
        AND attribute.attname <> ALL(ARRAY[${columns}]::text[])
        AND pg_catalog.has_column_privilege(${roleLiteral}, attribute.attrelid, attribute.attname, 'UPDATE')
    )
    OR EXISTS (
      SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']::text[]) denied(privilege)
      WHERE pg_catalog.has_any_column_privilege(0::oid, 'public.creator_marketplace_review_attachment', denied.privilege)
    )
    OR EXISTS (
      SELECT 1 FROM unnest(ARRAY['DELETE','TRUNCATE','TRIGGER']::text[]) denied(privilege)
      WHERE pg_catalog.has_table_privilege(0::oid, 'public.creator_marketplace_review_attachment', denied.privilege)
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class relation
      JOIN pg_catalog.pg_policy policy ON policy.polrelid = relation.oid
      WHERE relation.oid = 'public.creator_marketplace_review_attachment'::regclass
        AND relation.relrowsecurity AND policy.polname = 'marketplace_review_attachment_runtime'
        AND policy.polcmd = '*'
        AND policy.polroles = ARRAY[${roleLiteral}::regrole::oid]
        AND pg_catalog.pg_get_expr(policy.polqual, policy.polrelid) = 'true'
        AND pg_catalog.pg_get_expr(policy.polwithcheck, policy.polrelid) = 'true'
    )
  )`;
}
