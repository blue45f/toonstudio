import { validateRuntimeDatabaseRole } from "./validate-production-database-url.mjs";

function runtimeRole(value) {
  const role = validateRuntimeDatabaseRole(value);
  if (["public", "anon", "authenticated", "service_role", "postgres", "supabase_admin"].includes(role) || role.startsWith("pg_")) {
    throw new Error("캐릭터 챗 프로필에는 전용 앱 런타임 역할이 필요합니다.");
  }
  return role;
}

/** 프로필 저장소가 사용하는 권한만 운영 migration/빈 DB bootstrap에서 부여한다. */
export function buildCharacterChatProfileRuntimeAclSql(value) {
  const role = runtimeRole(value);
  return `
REVOKE ALL ON TABLE public.character_chat_profile FROM PUBLIC, "${role}";
REVOKE ALL ("ownerId", "profileId", document, "createdAt", "updatedAt")
  ON TABLE public.character_chat_profile FROM PUBLIC, "${role}";
GRANT SELECT, INSERT, DELETE ON TABLE public.character_chat_profile TO "${role}";
GRANT UPDATE (document, "updatedAt") ON TABLE public.character_chat_profile TO "${role}";
`;
}

export function buildCharacterChatProfileCapabilitySql(value) {
  const role = runtimeRole(value);
  return `DO $chat_profile_capability$ BEGIN
  IF to_regclass('public.character_chat_profile') IS NULL THEN
    RAISE EXCEPTION 'character chat profile migration is missing';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_class relation
    WHERE relation.oid='public.character_chat_profile'::regclass
      AND (pg_catalog.pg_has_role('${role}',relation.relowner,'MEMBER')
        OR EXISTS (
          SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS privilege(name)
          WHERE pg_catalog.has_table_privilege('${role}',relation.oid,privilege.name)
              IS DISTINCT FROM (privilege.name IN ('SELECT','INSERT','DELETE'))
            OR pg_catalog.has_table_privilege('${role}',relation.oid,privilege.name || ' WITH GRANT OPTION')
            OR pg_catalog.has_table_privilege(0::oid,relation.oid,privilege.name)
        )
        OR EXISTS (
          SELECT 1 FROM pg_catalog.pg_attribute attribute CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) AS privilege(name)
          WHERE attribute.attrelid=relation.oid AND attribute.attnum>0 AND NOT attribute.attisdropped
            AND (pg_catalog.has_column_privilege('${role}',relation.oid,attribute.attname,privilege.name) IS DISTINCT FROM (
              privilege.name IN ('SELECT','INSERT') OR (privilege.name='UPDATE'
                AND attribute.attname::text=ANY(ARRAY['document','updatedAt'])))
              OR pg_catalog.has_column_privilege('${role}',relation.oid,attribute.attname,privilege.name || ' WITH GRANT OPTION')
              OR pg_catalog.has_column_privilege(0::oid,relation.oid,attribute.attname,privilege.name))
        ))
  ) THEN RAISE EXCEPTION 'character chat profile runtime privileges are invalid';
  END IF;
END $chat_profile_capability$;`;
}
