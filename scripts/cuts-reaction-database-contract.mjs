import { validateRuntimeDatabaseRole } from "./validate-production-database-url.mjs";

function runtimeRole(value) {
  const role = validateRuntimeDatabaseRole(value);
  if (["public", "anon", "authenticated", "service_role", "postgres", "supabase_admin"].includes(role) || role.startsWith("pg_")) {
    throw new Error("컷 반응 기록에는 전용 앱 런타임 역할이 필요합니다.");
  }
  return role;
}

const TABLE_CONTRACTS = Object.freeze([
  { table: "cuts_clip_like", privileges: ["SELECT", "INSERT", "DELETE"] },
  { table: "cuts_clip_view", privileges: ["SELECT", "INSERT"] },
]);

/** 컷 반응 저장소의 실제 질의에 필요한 권한만 적용한다. */
export function buildCutsReactionRuntimeAclSql(value) {
  const role = runtimeRole(value);
  return TABLE_CONTRACTS.map(({ table, privileges }) => `
REVOKE ALL ON TABLE public.${table} FROM PUBLIC, "${role}";
REVOKE ALL ("clipId", "userId", "createdAt")
  ON TABLE public.${table} FROM PUBLIC, "${role}";
GRANT ${privileges.join(", ")} ON TABLE public.${table} TO "${role}";
`).join("");
}

export function buildCutsReactionCapabilitySql(value) {
  const role = runtimeRole(value);
  return TABLE_CONTRACTS.map(({ table, privileges }) => `
DO $cuts_reaction_capability$ BEGIN
  IF to_regclass('public.${table}') IS NULL THEN
    RAISE EXCEPTION 'cuts reaction migration table is missing: ${table}';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class relation
    WHERE relation.oid='public.${table}'::regclass
      AND (pg_catalog.pg_has_role('${role}',relation.relowner,'MEMBER')
        OR EXISTS (
          SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS privilege(name)
          WHERE pg_catalog.has_table_privilege('${role}',relation.oid,privilege.name)
              IS DISTINCT FROM (privilege.name IN (${privileges.map((name) => "'" + name + "'").join(",")}))
            OR pg_catalog.has_table_privilege('${role}',relation.oid,privilege.name || ' WITH GRANT OPTION')
            OR pg_catalog.has_table_privilege(0::oid,relation.oid,privilege.name)
        )
        OR EXISTS (
          SELECT 1 FROM pg_catalog.pg_attribute attribute CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) AS privilege(name)
          WHERE attribute.attrelid=relation.oid AND attribute.attnum>0 AND NOT attribute.attisdropped
            AND (pg_catalog.has_column_privilege('${role}',relation.oid,attribute.attname,privilege.name) IS DISTINCT FROM (privilege.name IN ('SELECT','INSERT'))
              OR pg_catalog.has_column_privilege('${role}',relation.oid,attribute.attname,privilege.name || ' WITH GRANT OPTION')
              OR pg_catalog.has_column_privilege(0::oid,relation.oid,attribute.attname,privilege.name))
        ))
  ) THEN RAISE EXCEPTION 'cuts reaction runtime privileges are invalid: ${table}';
  END IF;
END $cuts_reaction_capability$;`).join("");
}
