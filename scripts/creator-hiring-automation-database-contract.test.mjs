import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { HIRING_RELATIONS, HIRING_FUNCTIONS, buildHiringAutomationRuntimeAclSql, buildHiringAutomationCapabilitySql } from "./creator-hiring-automation-database-contract.mjs";
import { loadMigrationManifest } from "./run-production-database-migrations.mjs";
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const sql = read("../apps/api/src/platform/database/migrations/0079_creator_hiring_automation.sql");
test("0079 closes its atomic transaction and exactly matches the canonical job/receipt contract", () => {
  expect(sql).toMatch(/^BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect([...sql.matchAll(/CREATE TABLE (\w+)/gu)].map((m) => m[1]).sort()).toEqual(HIRING_RELATIONS.map((r) => r.relation).sort());
  expect([...sql.matchAll(/CREATE FUNCTION (\w+)/gu)].map((m) => m[1]).sort()).toEqual([...HIRING_FUNCTIONS].sort());
  expect(sql).toContain("claim_token"); expect(sql).toContain("next_round");
  expect(sql).not.toContain("target_round"); expect(sql).not.toContain("lease_token");
  const manifest = loadMigrationManifest().slice(0, 154); expect(manifest).toHaveLength(154);
  expect(manifest.slice(95, 115).map((m) => m.id)).toEqual(["0096_studio_virtual_space_custom_furniture", "0097_admin_member_test_accounts", "0098_studio_virtual_space_runtime_security", "0099_studio_manuscript_version_share", "0100_creator_work_team_comment_mentions", "0101_studio_virtual_space_booking_likes", "0102_studio_recording_booth_asset", "0103_studio_virtual_space_entry_code", "0104_community_post_likes", "0105_community_post_reports", "0106_studio_godot_space_layout", "0107_studio_godot_space_background", "0108_studio_project_library", "0109_production_organization", "0110_stage_consensus_gate", "0111_studio_op_log", "0112_production_team_audit_read", "0113_production_episode_voice_commentary", "0114_studio_ai_premium_route_ledger", "0115_studio_ai_usage_ledger_reserved_tokens"]);
  expect(manifest.slice(115, 154).map((m) => m.id)).toEqual(["0116_studio_review_comment_pen_strokes", "0117_studio_scoped_write_policy", "0118_customer_support", "0119_studio_review_voice_note_guard_schema", "0120_studio_role_pipeline_policy", "0121_studio_bg3d_six_pass_bundle", "0122_admin_workspace", "0123_admin_business_plan", "0124_admin_nestjs_quality", "0125_admin_cloud_workboard", "0126_admin_ai_operations", "0127_admin_workspace_access", "0128_admin_business_plan_access", "0129_studio_work_vrm_cut", "0130_studio_bg3d_vrm_bundle", "0131_studio_space_poll", "0132_admin_production_changes", "0133_production_division_os", "0134_admin_final_submission", "0135_studio_ai_image_generation_ledger", "0136_team_subscription_billing", "0137_team_subscription_tier", "0138_creator_work_trash", "0139_studio_chunked_upload_session", "0140_org_worldview", "0141_service_incident", "0142_marketplace_seller_settlement", "0143_education_institution_class", "0144_organization_sso", "0145_corporate_billing", "0146_corporate_quotation", "0147_organization_sso_saml", "0148_education_lti", "0149_education_canvas_feedback", "0150_education_portfolio_export", "0151_education_canvas_rubric_mapping", "0152_organization_sso_saml_signing", "0153_studio_ai_monthly_credits_ledger", "0154_ip_governance_persistence"]);
  expect(createHash("sha256").update(read("../apps/api/src/platform/database/migrations/0078_creator_hiring_workspace.sql")).digest("hex")).toBe("c8094e53ce497dfd8f0649adb3e51ad67ae4a67f27d4547b5863484d2e8e2085");
});
test("runtime is DML-only and round receipts are immutable", () => {
  const acl = buildHiringAutomationRuntimeAclSql("app_runtime");
  expect(acl).toContain('GRANT SELECT, INSERT ON TABLE "public".creator_hiring_campaign_round');
  expect(acl).not.toContain("GRANT DELETE"); expect(acl).not.toContain("SECURITY DEFINER");
  expect(acl).toContain("creator_hiring_automation_require_ready()");
  expect(buildHiringAutomationCapabilitySql("app_runtime")).toContain("WITH GRANT OPTION");
  expect(sql).toContain("creator_hiring_automation_round_immutable");
});
test.each(["public", "PUBLIC", "", 'role"', "runtime-role"])("rejects unsafe runtime role %s", (role) => {
  expect(() => buildHiringAutomationRuntimeAclSql(role)).toThrow();
  expect(() => buildHiringAutomationCapabilitySql(role)).toThrow();
});
