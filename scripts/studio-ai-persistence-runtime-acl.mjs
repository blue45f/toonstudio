import { validateRuntimeDatabaseRole } from "./database-runtime-role.mjs";

// 생성 작업과 원고의 식별자·요청 해시는 보존하고 서비스가 갱신하는 상태만 허용한다.
const relations = [
  { name: "studio_layered_stage_job", mutable: ["payload", "claim_token", "claim_until", "updated_at"] },
  { name: "studio_scenario_project", mutable: ["graph", "graph_hash", "revision", "updated_at"] },
  { name: "studio_scenario_dispatch", mutable: ["state", "prompt_id", "origin", "updated_at"] },
  { name: "studio_3d_generation_jobs", mutable: ["generation", "state", "updated_at_ms", "record_json"] },
  { name: "studio_3d_generation_artifacts", mutable: [] },
  { name: "studio_3d_generation_provider_identities", mutable: ["sealed_identity", "updated_at_ms"], removable: true },
];

function runtimeRole(value) {
  const role = validateRuntimeDatabaseRole(value);
  if (["public", "anon", "authenticated", "service_role", "postgres"].includes(role) || /^(?:pg_|supabase_)/u.test(role)) {
    throw new Error("Studio AI 저장소에는 전용 API 런타임 역할을 지정해 주세요.");
  }
  return role;
}

/** 역할이 분리된 배포에서 실행한다. 이미 적용된 SQL과 운영 데이터는 변경하지 않는다. */
export function buildStudioAiPersistenceRuntimeAclSql(value) {
  const role = runtimeRole(value);
  const tables = relations.map(({ name }) => `public.${name}`).join(", ");
  return `BEGIN;
REVOKE ALL ON TABLE ${tables} FROM PUBLIC, "${role}";
DO $studio_ai_persistence_acl$
DECLARE relation_name text; columns text;
BEGIN
  FOREACH relation_name IN ARRAY ARRAY[${relations.map(({ name }) => `'${name}'`).join(", ")}] LOOP
    SELECT string_agg(format('%I', attname), ', ' ORDER BY attnum) INTO columns FROM pg_attribute
      WHERE attrelid=format('public.%I', relation_name)::regclass AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM PUBLIC, %I', columns, relation_name, '${role}');
  END LOOP;
END $studio_ai_persistence_acl$;
GRANT SELECT, INSERT ON TABLE ${tables} TO "${role}";
${relations.filter(({ mutable }) => mutable.length > 0).map(({ name, mutable }) => `GRANT UPDATE (${mutable.map((column) => `"${column}"`).join(", ")}) ON TABLE public.${name} TO "${role}";`).join("\n")}
${relations.filter(({ removable }) => removable).map(({ name }) => `GRANT DELETE ON TABLE public.${name} TO "${role}";`).join("\n")}
COMMIT;`;
}

/** 읽기 전용 판정식. API 계정에는 테이블 소유권과 권한 재위임을 허용하지 않는다. */
export function buildStudioAiPersistenceRuntimeAclViolationSql(value) {
  const role = `'${runtimeRole(value)}'`;
  const contracts = relations.map(({ name, mutable, removable = false }) => `('${name}'::text, ARRAY[${mutable.map((column) => `'${column}'`).join(", ")}]::text[], ${removable})`).join(",\n      ");
  // PostgreSQL 16의 권한 함수에 MAINTAIN을 넘기지 않도록 검사 목록 자체를 버전별로 만든다.
  return `EXISTS (
    SELECT 1 FROM (VALUES ${contracts}) AS contract(name, mutable, removable)
    LEFT JOIN pg_class relation ON relation.oid=to_regclass('public.' || contract.name)
    WHERE relation.oid IS NULL OR relation.relowner=(SELECT oid FROM pg_roles WHERE rolname=${role})
      OR EXISTS (
        SELECT 1 FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']
          || CASE WHEN current_setting('server_version_num')::integer >= 170000
            THEN ARRAY['MAINTAIN']::text[] ELSE ARRAY[]::text[] END) AS privilege(name)
        WHERE has_table_privilege(${role},relation.oid,privilege.name) IS DISTINCT FROM (privilege.name IN ('SELECT','INSERT') OR (contract.removable AND privilege.name='DELETE'))
          OR has_table_privilege(${role},relation.oid,privilege.name || ' WITH GRANT OPTION')
          OR has_table_privilege(0::oid,relation.oid,privilege.name)
      )
      OR EXISTS (
        SELECT 1 FROM pg_attribute attribute CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) AS privilege(name)
        WHERE attribute.attrelid=relation.oid AND attribute.attnum>0 AND NOT attribute.attisdropped
          AND (has_column_privilege(${role},relation.oid,attribute.attname,privilege.name) IS DISTINCT FROM (
            privilege.name IN ('SELECT','INSERT') OR (privilege.name='UPDATE' AND attribute.attname::text=ANY(contract.mutable)))
            OR has_column_privilege(${role},relation.oid,attribute.attname,privilege.name || ' WITH GRANT OPTION')
            OR has_column_privilege(0::oid,relation.oid,attribute.attname,privilege.name))
      )
      OR EXISTS (
        SELECT 1 FROM unnest(contract.mutable) AS expected(name)
        LEFT JOIN pg_attribute attribute ON attribute.attrelid=relation.oid AND attribute.attname::text=expected.name
          AND attribute.attnum>0 AND NOT attribute.attisdropped
        WHERE attribute.attnum IS NULL
      )
  )`;
}
