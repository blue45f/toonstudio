import { describe, expect, it } from "vitest";

import {
  buildStudioAiPersistenceRuntimeAclSql,
  buildStudioAiPersistenceRuntimeAclViolationSql,
} from "./studio-ai-persistence-runtime-acl.mjs";

describe("Studio AI 원고·생성 작업 런타임 권한", () => {
  it.each([
    "", undefined, null, 42, {}, "UPPERCASE", "bad-role", 'runtime"; DROP ROLE test', "a".repeat(64),
    "public", "postgres", "anon", "authenticated", "service_role", "pg_read_all_data", "supabase_admin",
  ])("전용 API 역할로 사용할 수 없는 입력 %s를 거부한다", (role) => {
    expect(() => buildStudioAiPersistenceRuntimeAclSql(role)).toThrow();
    expect(() => buildStudioAiPersistenceRuntimeAclViolationSql(role)).toThrow();
  });

  it("읽기·삽입과 필요한 상태 갱신만 허용하고 원고 식별자·요청 결합은 보존한다", () => {
    const sql = buildStudioAiPersistenceRuntimeAclSql("app_runtime");
    expect(sql).toContain('GRANT SELECT, INSERT ON TABLE public.studio_layered_stage_job, public.studio_scenario_project, public.studio_scenario_dispatch, public.studio_3d_generation_jobs, public.studio_3d_generation_artifacts, public.studio_3d_generation_provider_identities TO "app_runtime"');
    const updateGrants = [...sql.matchAll(/GRANT UPDATE \(([^)]+)\) ON TABLE public\.(\w+) TO "app_runtime";/gu)]
      .map((match) => [match[2], [...match[1].matchAll(/"([a-z_]+)"/gu)].map((column) => column[1])]);
    expect(Object.fromEntries(updateGrants)).toEqual({
      studio_layered_stage_job: ["payload", "claim_token", "claim_until", "updated_at"],
      studio_scenario_project: ["graph", "graph_hash", "revision", "updated_at"],
      studio_scenario_dispatch: ["state", "prompt_id", "origin", "updated_at"],
      studio_3d_generation_jobs: ["generation", "state", "updated_at_ms", "record_json"],
      studio_3d_generation_provider_identities: ["sealed_identity", "updated_at_ms"],
    });
    expect(sql.match(/GRANT DELETE[^;]+;/gu)).toEqual(['GRANT DELETE ON TABLE public.studio_3d_generation_provider_identities TO "app_runtime";']);
    expect(sql).not.toMatch(/GRANT[^;]*(?:TRUNCATE|REFERENCES|TRIGGER|MAINTAIN|WITH GRANT OPTION|UPDATE\s+ON)/u);
    expect(sql).not.toMatch(/(?:ALTER|DROP|CREATE)\s+(?:TABLE|ROLE)|(?:DELETE FROM|INSERT INTO|UPDATE)\s+public\./u);
  });

  it("테이블과 실제 모든 컬럼에 남은 PUBLIC·런타임 권한을 한 트랜잭션에서 회수한다", () => {
    const sql = buildStudioAiPersistenceRuntimeAclSql("app_runtime");
    expect(sql).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
    expect(sql).toContain('REVOKE ALL ON TABLE public.studio_layered_stage_job, public.studio_scenario_project, public.studio_scenario_dispatch, public.studio_3d_generation_jobs, public.studio_3d_generation_artifacts, public.studio_3d_generation_provider_identities FROM PUBLIC, "app_runtime";');
    expect(sql).toContain("FROM pg_attribute");
    expect(sql).toContain("attnum>0 AND NOT attisdropped");
    expect(sql).toContain("REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM PUBLIC, %I");
    expect(sql.indexOf("REVOKE ALL PRIVILEGES")).toBeLessThan(sql.indexOf("GRANT SELECT"));
  });

  it("검증은 누락·소유권·과도한 테이블과 컬럼 권한·재위임을 읽기 전용으로 검사한다", () => {
    const sql = buildStudioAiPersistenceRuntimeAclViolationSql("app_runtime");
    expect(sql).toContain("relation.oid IS NULL OR relation.relowner=");
    expect(sql).toContain("privilege.name IN ('SELECT','INSERT')");
    expect(sql).toContain("attribute.attname::text=ANY(contract.mutable)");
    expect(sql).toContain("has_table_privilege(0::oid");
    expect(sql).toContain("has_column_privilege(0::oid");
    expect(sql).toContain("has_table_privilege('app_runtime',relation.oid,privilege.name || ' WITH GRANT OPTION')");
    expect(sql).toContain("has_column_privilege('app_runtime',relation.oid,attribute.attname,privilege.name || ' WITH GRANT OPTION')");
    expect(sql).toContain("unnest(contract.mutable)");
    expect(sql).toContain("WHERE attribute.attnum IS NULL");
    expect(sql).not.toMatch(/\b(?:GRANT|REVOKE|ALTER|DROP|CREATE)\s+(?:SELECT|ALL|TABLE|ROLE)|;|\bBEGIN\b|\bCOMMIT\b/u);
  });

  it("MAINTAIN은 PostgreSQL 17 이상에서만 테이블 권한 검사 목록에 포함한다", () => {
    const sql = buildStudioAiPersistenceRuntimeAclViolationSql("app_runtime");
    expect(sql).toMatch(/unnest\(ARRAY\['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'\]\s*\|\| CASE WHEN current_setting\('server_version_num'\)::integer >= 170000\s*THEN ARRAY\['MAINTAIN'\]::text\[\] ELSE ARRAY\[\]::text\[\] END\) AS privilege\(name\)/u);
    expect(sql).not.toMatch(/has_(?:table|column)_privilege\([^)]*'MAINTAIN/u);
  });
});
