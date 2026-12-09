import { validateRuntimeDatabaseRole } from "./validate-production-database-url.mjs";

function runtimeRole(value) {
  const role = validateRuntimeDatabaseRole(value);
  if (["public", "anon", "authenticated", "service_role", "postgres"].includes(role) || role.startsWith("pg_")) {
    throw new Error("캐릭터 자료실에는 전용 앱 런타임 역할이 필요합니다.");
  }
  return role;
}

/** 운영 migration·빈 DB bootstrap에서만 적용하며 API 요청 중 DDL을 실행하지 않는다. */
export function buildCharacterCanonRuntimeAclSql(value) {
  const role = runtimeRole(value);
  return `
REVOKE ALL ON TABLE public.character_canon_library FROM PUBLIC, "${role}";
REVOKE ALL ("ownerId", revision, document, "createdAt", "updatedAt")
  ON TABLE public.character_canon_library FROM PUBLIC, "${role}";
GRANT SELECT, INSERT ON TABLE public.character_canon_library TO "${role}";
GRANT UPDATE (revision, document, "updatedAt") ON TABLE public.character_canon_library TO "${role}";
`;
}

export function buildCharacterCanonCapabilitySql(value) {
  const role = runtimeRole(value);
  return `DO $canon_capability$ BEGIN
  IF to_regclass('public.character_canon_library') IS NULL THEN
    RAISE EXCEPTION 'character canon library migration is missing';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_class relation
    WHERE relation.oid='public.character_canon_library'::regclass
      AND (relation.relowner=(SELECT oid FROM pg_roles WHERE rolname='${role}')
        OR EXISTS (
          SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS privilege(name)
          WHERE has_table_privilege('${role}',relation.oid,privilege.name) IS DISTINCT FROM (privilege.name IN ('SELECT','INSERT'))
            OR has_table_privilege('${role}',relation.oid,privilege.name || ' WITH GRANT OPTION')
            OR has_table_privilege(0::oid,relation.oid,privilege.name)
        )
        OR EXISTS (
          SELECT 1 FROM pg_attribute attribute CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) AS privilege(name)
          WHERE attribute.attrelid=relation.oid AND attribute.attnum>0 AND NOT attribute.attisdropped
            AND (has_column_privilege('${role}',relation.oid,attribute.attname,privilege.name) IS DISTINCT FROM (
              privilege.name IN ('SELECT','INSERT') OR (privilege.name='UPDATE'
                AND attribute.attname::text=ANY(ARRAY['revision','document','updatedAt'])))
              OR has_column_privilege('${role}',relation.oid,attribute.attname,privilege.name || ' WITH GRANT OPTION')
              OR has_column_privilege(0::oid,relation.oid,attribute.attname,privilege.name))
        ))
  ) THEN RAISE EXCEPTION 'character canon library runtime privileges are invalid';
  END IF;
END $canon_capability$;`;
}
