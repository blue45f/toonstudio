import { validateRuntimeDatabaseRole } from "./validate-production-database-url.mjs";

const STUDIO_PROJECT_PERSISTENCE_TABLES = Object.freeze([
  "studio_story_structure_map",
  "studio_story_conti_document",
  "studio_scene_card_document",
  "studio_story_stage_pipeline",
  "studio_candidate_decision_document",
  "studio_identity_anchor_bible",
]);

function runtimeRole(value) {
  const role = validateRuntimeDatabaseRole(value);
  if (["public", "anon", "authenticated", "service_role", "postgres"].includes(role) || role.startsWith("pg_")) {
    throw new Error("프로젝트 기획·생성 문서 저장소에는 전용 앱 런타임 역할이 필요합니다.");
  }
  return role;
}

/** 운영 migration·빈 DB bootstrap에서만 적용하며 API 요청 중 DDL을 실행하지 않는다. */
export function buildStudioProjectPersistenceRuntimeAclSql(value) {
  const role = runtimeRole(value);
  return STUDIO_PROJECT_PERSISTENCE_TABLES.map((table) => `
REVOKE ALL ON TABLE public.${table} FROM PUBLIC, "${role}";
REVOKE ALL (owner_id, project_id, revision, document, created_at, updated_at)
  ON TABLE public.${table} FROM PUBLIC, "${role}";
GRANT SELECT, INSERT ON TABLE public.${table} TO "${role}";
GRANT UPDATE (revision, document, updated_at) ON TABLE public.${table} TO "${role}";
`).join("") + `
REVOKE ALL ON TABLE public.studio_project_member FROM PUBLIC, "${role}";
REVOKE ALL (owner_id, project_id, user_id, role, status, invited_by, expires_at, created_at, updated_at)
  ON TABLE public.studio_project_member FROM PUBLIC, "${role}";
GRANT SELECT, INSERT ON TABLE public.studio_project_member TO "${role}";
GRANT UPDATE (role, status, invited_by, expires_at, updated_at)
  ON TABLE public.studio_project_member TO "${role}";
`;
}

export function buildStudioProjectPersistenceCapabilitySql(value) {
  const role = runtimeRole(value);
  const tableList = STUDIO_PROJECT_PERSISTENCE_TABLES.map((t) => `'${t}'`).join(", ");
  return `DO $studio_project_persistence_capability$
DECLARE
  expected_table text;
BEGIN
  FOREACH expected_table IN ARRAY ARRAY[${tableList}] LOOP
    IF to_regclass('public.' || expected_table) IS NULL THEN
      RAISE EXCEPTION 'studio project persistence migration table is missing: %', expected_table;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_class relation
      WHERE relation.oid = to_regclass('public.' || expected_table)
        AND (relation.relowner = (SELECT oid FROM pg_roles WHERE rolname = '${role}')
          OR EXISTS (
            SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) AS privilege(name)
            WHERE has_table_privilege('${role}', relation.oid, privilege.name) IS DISTINCT FROM (privilege.name IN ('SELECT','INSERT'))
              OR has_table_privilege('${role}', relation.oid, privilege.name || ' WITH GRANT OPTION')
              OR has_table_privilege(0::oid, relation.oid, privilege.name)
          )
          OR EXISTS (
            SELECT 1 FROM pg_attribute attribute CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) AS privilege(name)
            WHERE attribute.attrelid = relation.oid AND attribute.attnum > 0 AND NOT attribute.attisdropped
              AND (has_column_privilege('${role}', relation.oid, attribute.attname, privilege.name) IS DISTINCT FROM (
                privilege.name IN ('SELECT','INSERT') OR (privilege.name = 'UPDATE'
                  AND attribute.attname::text = ANY(ARRAY['revision','document','updated_at'])))
                OR has_column_privilege('${role}', relation.oid, attribute.attname, privilege.name || ' WITH GRANT OPTION')
                OR has_column_privilege(0::oid, relation.oid, attribute.attname, privilege.name))
          ))
    ) THEN
      RAISE EXCEPTION 'studio project persistence runtime privileges are invalid for %', expected_table;
    END IF;
  END LOOP;
END $studio_project_persistence_capability$;`;
}
