import { readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { loadMigrationManifest } from "./run-production-database-migrations.mjs";
import { buildStoryAuthoringCapabilitySql, buildStoryAuthoringRuntimeAclSql } from "./story-authoring-database-contract.mjs";

test("MAINTAIN 검사는 PG17 이상에서만 활성화해 PG16의 알 수 없는 권한 오류를 피한다", () => {
  const sql = buildStoryAuthoringCapabilitySql("story_runtime");
  const initialPrivileges = sql.match(/table_privileges text\[\] := ARRAY\[([^\]]+)\]/u)?.[1];
  expect(initialPrivileges).toBeDefined();
  expect(initialPrivileges).not.toContain("MAINTAIN");
  expect(sql).toMatch(/IF pg_catalog\.current_setting\('server_version_num'\)::integer >= 170000 THEN\s+table_privileges := array_append\(table_privileges, 'MAINTAIN'\);\s+END IF;/u);
  expect(sql).toContain("FROM unnest(table_privileges) AS privilege(name)");
  expect(sql).toContain("privilege.name || ' WITH GRANT OPTION'");
  expect(sql).toContain("has_table_privilege(0::oid,relation.oid,privilege.name)");
});

test("접근을 실제 허용하는 단일 permissive 정책을 요구한다", () => {
  const sql = buildStoryAuthoringCapabilitySql("story_runtime");
  expect(sql).toContain("AND policy.polpermissive");
  expect(sql).toContain("policy.polname='story_authoring_api' AND policy.polcmd='*'");
  expect(sql).toContain("policy.polroles=ARRAY[(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='story_runtime')]");
});

test("회원·반·기관의 FOR SHARE는 updatedAt 한 열의 UPDATE 권한으로 준비한다", () => {
  const sql = buildStoryAuthoringRuntimeAclSql("story_runtime");
  for (const name of ["education_class", "education_class_member", "education_institution"]) {
    expect(sql).toContain(`GRANT UPDATE ("updatedAt") ON TABLE public.${name} TO "story_runtime";`);
    expect(sql).not.toContain(`GRANT UPDATE ON TABLE public.${name}`);
  }
});

test("manifest lists every numbered SQL migration exactly once in order", () => {
  const manifest = loadMigrationManifest();
  const diskFiles = readdirSync(new URL("../apps/api/src/platform/database/migrations/", import.meta.url))
    .filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/u.test(name)).sort();
  expect(manifest.map(({ id }) => id + ".sql")).toEqual(diskFiles);
  expect(manifest.length).toBeGreaterThanOrEqual(174);
  expect(manifest[0].id).toBe("0001_studio_ai_usage_ledger");
  expect(manifest[130].id).toBe("0131_studio_space_poll");
  expect(manifest[132].id).toBe("0133_production_division_os");
  expect(manifest[134].id).toBe("0135_studio_ai_image_generation_ledger");
  expect(manifest[152].id).toBe("0153_studio_ai_monthly_credits_ledger");
  expect(manifest.slice(153, 174).map(({ id }) => id)).toEqual([
    "0154_ip_governance_persistence",
    "0155_studio_layered_stage_job",
    "0156_studio_scenario_project",
    "0157_custom_voice",
    "0158_community_participation",
    "0159_character_canon_library",
    "0160_comic_world_library",
    "0161_marketplace_review_attachment",
    "0162_marketplace_review_curation",
    "0163_classroom_conversations",
    "0164_community_post_attachments",
    "0165_studio_project_persistence",
    "0166_studio_team_comment_region_anchor",
    "0167_studio_project_member",
    "0168_studio_pinned_review_decision",
    "0169_studio_team_comment_visibility_target",
    "0170_creator_marketplace_toonstudio_standard_license",
    "0171_studio_3d_generation_storage",
    "0172_traffic_web_vital",
    "0173_studio_branching_graph",
    "0174_studio_byok_and_lora_guard",
  ]);
  expect(new Set(manifest.map(({ checksum }) => checksum)).size).toBe(manifest.length);
});
