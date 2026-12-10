import { validateRuntimeDatabaseRole } from "./validate-production-database-url.mjs";

/** 소유자·동의 세대·파일 결합 이력은 API 런타임에서 변경하지 않는다. */
export const STORY_AUTHORING_RELATIONS = Object.freeze([
  ["education_conversation_share", ["requestDigest", "title", "messages", "status", "revision",
    "revokedAt", "reviewedBy", "reviewedAt", "reviewReason", "updatedAt"]],
  ["community_post_attachment", ["postId", "postKey", "position", "state", "providerId", "bucket",
    "objectPath", "digest", "leaseToken", "leaseExpiresAt", "cleanupAt", "updatedAt", "deletedAt"]],
]);
const EDUCATION_READS = ["education_class", "education_class_member", "education_institution"];

function runtimeRole(value) {
  const role = validateRuntimeDatabaseRole(value);
  if (["public", "anon", "authenticated", "service_role", "postgres"].includes(role) || role.startsWith("pg_")) {
    throw new Error("교실 대화·보드 파일에는 전용 API 런타임 역할이 필요합니다.");
  }
  return role;
}

/** 적용은 운영 migration/bootstrap에서만 한다. 브라우저 역할에는 정책을 부여하지 않는다. */
export function buildStoryAuthoringRuntimeAclSql(value) {
  const role = runtimeRole(value);
  const tables = STORY_AUTHORING_RELATIONS.map(([name, mutable]) => `
ALTER TABLE public.${name} ENABLE ROW LEVEL SECURITY;
DO $story_authoring_columns$
DECLARE columns text;
BEGIN
  SELECT string_agg(format('%I',attname),', ' ORDER BY attnum) INTO columns
    FROM pg_catalog.pg_attribute WHERE attrelid='public.${name}'::regclass AND attnum>0 AND NOT attisdropped;
  EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.${name} FROM "${role}", PUBLIC', columns);
END $story_authoring_columns$;
REVOKE ALL ON TABLE public.${name} FROM PUBLIC, "${role}";
GRANT SELECT, INSERT ON TABLE public.${name} TO "${role}";
GRANT UPDATE (${mutable.map((column) => `"${column}"`).join(", ")}) ON TABLE public.${name} TO "${role}";
DROP POLICY IF EXISTS story_authoring_api ON public.${name};
CREATE POLICY story_authoring_api ON public.${name} FOR ALL TO "${role}" USING (true) WITH CHECK (true);
`).join("\n");
  // FOR SHARE는 SELECT뿐 아니라 한 열의 UPDATE 권한도 필요하다. 기존 교육 쓰기 권한은 유지한다.
  const locks = EDUCATION_READS.map((name) => `GRANT UPDATE ("updatedAt") ON TABLE public.${name} TO "${role}";`).join("\n");
  return `BEGIN;\n${tables}\nGRANT SELECT ON TABLE ${EDUCATION_READS.map((name) => `public.${name}`).join(", ")} TO "${role}";\n${locks}\nCOMMIT;`;
}

export function buildStoryAuthoringCapabilitySql(value) {
  const role = runtimeRole(value);
  const rows = STORY_AUTHORING_RELATIONS.map(([name, mutable]) =>
    `('${name}'::text,ARRAY[${mutable.map((column) => `'${column}'`).join(",")}]::text[])`).join(",\n");
  return `DO $story_authoring_capability$
DECLARE
  table_privileges text[] := ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'];
BEGIN
  -- PostgreSQL 16은 MAINTAIN을 해석하지 못하므로 지원 버전에서만 검사 목록에 넣는다.
  IF pg_catalog.current_setting('server_version_num')::integer >= 170000 THEN
    table_privileges := array_append(table_privileges, 'MAINTAIN');
  END IF;
  IF EXISTS (
    SELECT 1 FROM (VALUES ${rows}) AS contract(name,mutable)
    LEFT JOIN pg_catalog.pg_class relation ON relation.oid=to_regclass('public.' || contract.name)
    WHERE relation.oid IS NULL OR NOT relation.relrowsecurity
      OR relation.relowner=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='${role}')
      OR EXISTS (
        SELECT 1 FROM unnest(table_privileges) AS privilege(name)
        WHERE pg_catalog.has_table_privilege('${role}',relation.oid,privilege.name) IS DISTINCT FROM (privilege.name IN ('SELECT','INSERT'))
          OR pg_catalog.has_table_privilege('${role}',relation.oid,privilege.name || ' WITH GRANT OPTION')
          OR pg_catalog.has_table_privilege(0::oid,relation.oid,privilege.name)
      )
      OR EXISTS (
        SELECT 1 FROM pg_catalog.pg_attribute attribute CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) AS privilege(name)
        WHERE attribute.attrelid=relation.oid AND attribute.attnum>0 AND NOT attribute.attisdropped
          AND (pg_catalog.has_column_privilege('${role}',relation.oid,attribute.attname,privilege.name) IS DISTINCT FROM (
            privilege.name IN ('SELECT','INSERT') OR (privilege.name='UPDATE' AND attribute.attname::text=ANY(contract.mutable)))
            OR pg_catalog.has_column_privilege('${role}',relation.oid,attribute.attname,privilege.name || ' WITH GRANT OPTION')
            OR pg_catalog.has_column_privilege(0::oid,relation.oid,attribute.attname,privilege.name))
      )
      OR (SELECT count(*) FROM pg_catalog.pg_policy policy WHERE policy.polrelid=relation.oid) <> 1
      OR NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_policy policy
        WHERE policy.polrelid=relation.oid AND policy.polname='story_authoring_api' AND policy.polcmd='*'
          AND policy.polpermissive
          AND policy.polroles=ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='${role}')]
          AND pg_get_expr(policy.polqual,policy.polrelid)='true'
          AND pg_get_expr(policy.polwithcheck,policy.polrelid)='true'
      )
  ) THEN RAISE EXCEPTION '교실 대화·보드 파일의 런타임 권한 또는 RLS 정책이 불완전합니다'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY[${EDUCATION_READS.map((name) => `'${name}'`).join(",")}]) AS required(name)
    WHERE NOT pg_catalog.has_table_privilege('${role}', 'public.' || required.name, 'SELECT')
      OR NOT pg_catalog.has_any_column_privilege('${role}', 'public.' || required.name, 'UPDATE'))
  THEN RAISE EXCEPTION '교실 대화 권한 재검사용 테이블을 읽고 잠글 수 없습니다'; END IF;
END $story_authoring_capability$;`;
}
