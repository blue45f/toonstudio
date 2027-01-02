import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, test } from "vitest";

import {
  EMPTY_DATABASE_BOOTSTRAP_CONFIRMATION,
  assessBootstrapState,
  buildBootstrapDatabaseInspectionSql,
  buildBootstrapDrizzleConfigSource,
  buildBootstrapProvisioningSql,
  buildForwardMigrationBoundarySql,
  buildResetApplicationSchemasSql,
  buildRuntimeBootstrapAclSql,
  buildRuntimeLoginGateSql,
  buildRuntimeLoginGateVerificationSql,
  buildRuntimeLoginRestoreSql,
  expectedResetConfirmation,
  extractDrizzleSchemaPaths,
  findProvisioningMismatches,
  generateCurrentSchemaDdl,
  loadBootstrapContract,
  parseBootstrapArguments,
  parseGeneratedSchemaDdl,
  redactDatabaseSecrets,
  resolveDrizzleSchemaPaths,
  validateRuntimeDatabasePassword,
} from "./bootstrap-empty-production-database.mjs";
import { loadMigrationManifest } from "./run-production-database-migrations.mjs";
import { validateProductionDatabaseUrl } from "./validate-production-database-url.mjs";

const RELEASE_SHA = "a".repeat(40);
const DATABASE_CONTRACT = validateProductionDatabaseUrl(
  "postgresql://migrator:secret@127.0.0.1:55432/toonspectrum_bootstrap",
  { allowLoopback: true },
);

function inspection(overrides = {}) {
  return {
    activeConnectionCount: 0,
    applicationObjectCount: 0,
    applicationObjectSample: [],
    databaseName: "toonspectrum_bootstrap",
    migratorCanCreateInDatabase: true,
    migratorCanCreateInPublic: true,
    migratorCanCreateRole: true,
    migratorRole: "toonspectrum_migrator",
    operationsSchemaExists: false,
    readOnly: false,
    runtimeRoleCanLogin: true,
    runtimeBoundaryState: "separated",
    runtimeRoleExists: true,
    runtimeRoleHasMemberships: false,
    runtimeRoleInheritsMigrator: false,
    runtimeRoleOwnsDatabase: false,
    runtimeRolePrivileged: false,
    trigramExtensionInstalled: false,
    ...overrides,
  };
}

describe("empty production database bootstrap CLI boundary", () => {
  test("accepts a read-only plan without destructive tokens", () => {
    expect(
      parseBootstrapArguments([
        "--",
        "--plan",
        "--runtime-database-role",
        "toonspectrum_runtime",
        "--release-sha",
        RELEASE_SHA,
        "--allow-loopback",
      ]),
    ).toMatchObject({
      allowLoopback: true,
      execute: false,
      releaseSha: RELEASE_SHA,
      runtimeDatabaseRole: "toonspectrum_runtime",
    });
  });

  test("treats dry-run as the plan boundary", () => {
    expect(
      parseBootstrapArguments([
        "--dry-run",
        "--runtime-database-role",
        "toonspectrum_runtime",
        "--release-sha",
        RELEASE_SHA,
      ]).execute,
    ).toBe(false);
  });

  test("requires exactly one plan or execute mode", () => {
    const common = [
      "--runtime-database-role",
      "toonspectrum_runtime",
      "--release-sha",
      RELEASE_SHA,
    ];
    expect(() => parseBootstrapArguments(common)).toThrow(/exactly one/u);
    expect(() =>
      parseBootstrapArguments(["--plan", "--execute", ...common]),
    ).toThrow(/exactly one/u);
    expect(() =>
      parseBootstrapArguments(["--plan", "--dry-run", ...common]),
    ).toThrow(/exactly one/u);
  });

  test("requires the independent bootstrap confirmation for execution", () => {
    const arguments_ = [
      "--execute",
      "--runtime-database-role",
      "toonspectrum_runtime",
      "--release-sha",
      RELEASE_SHA,
    ];
    expect(() => parseBootstrapArguments(arguments_)).toThrow(
      /exact destructive confirmation/u,
    );
    expect(
      parseBootstrapArguments([
        ...arguments_,
        "--confirmation",
        EMPTY_DATABASE_BOOTSTRAP_CONFIRMATION,
      ]).execute,
    ).toBe(true);
  });

  test("rejects malformed releases, duplicate values and unknown flags", () => {
    expect(() =>
      parseBootstrapArguments([
        "--plan",
        "--runtime-database-role",
        "toonspectrum_runtime",
        "--release-sha",
        "short",
      ]),
    ).toThrow(/40-character/u);
    expect(() =>
      parseBootstrapArguments([
        "--plan",
        "--runtime-database-role",
        "toonspectrum_runtime",
        "--runtime-database-role",
        "another_runtime",
        "--release-sha",
        RELEASE_SHA,
      ]),
    ).toThrow(/duplicate/iu);
    expect(() => parseBootstrapArguments(["--unsafe"])).toThrow(/unknown/iu);
  });
});

describe("bootstrap target assessment", () => {
  test("permits a genuinely empty database with separated roles", () => {
    const result = assessBootstrapState({
      databaseContract: DATABASE_CONTRACT,
      inspection: inspection(),
      runtimeDatabaseRole: "toonspectrum_runtime",
    });
    expect(result).toMatchObject({
      nonempty: false,
      resetAuthorized: false,
      runtimeRoleMustBeCreated: false,
    });
  });

  test("requires a second database-bound token before resetting objects", () => {
    const state = inspection({
      applicationObjectCount: 3,
      applicationObjectSample: ["public.user", "public.creator_work"],
    });
    const withoutReset = assessBootstrapState({
      databaseContract: DATABASE_CONTRACT,
      inspection: state,
      runtimeDatabaseRole: "toonspectrum_runtime",
    });
    expect(withoutReset.nonempty).toBe(true);
    expect(withoutReset.resetAuthorized).toBe(false);
    expect(withoutReset.expectedResetConfirmation).toBe(
      "RESET-AND-BOOTSTRAP-TOONSPECTRUM-DATABASE:toonspectrum_bootstrap",
    );

    expect(
      assessBootstrapState({
        databaseContract: DATABASE_CONTRACT,
        inspection: state,
        resetConfirmation: expectedResetConfirmation(
          DATABASE_CONTRACT.databaseName,
        ),
        runtimeDatabaseRole: "toonspectrum_runtime",
      }).resetAuthorized,
    ).toBe(true);
    expect(() =>
      assessBootstrapState({
        databaseContract: DATABASE_CONTRACT,
        inspection: state,
        resetConfirmation:
          "RESET-AND-BOOTSTRAP-TOONSPECTRUM-DATABASE:another_database",
        runtimeDatabaseRole: "toonspectrum_runtime",
      }),
    ).toThrow(/does not exactly match/u);
  });

  test("blocks active clients, read-only targets and same-role execution", () => {
    const base = {
      databaseContract: DATABASE_CONTRACT,
      runtimeDatabaseRole: "toonspectrum_runtime",
    };
    expect(() =>
      assessBootstrapState({
        ...base,
        inspection: inspection({ activeConnectionCount: 1 }),
      }),
    ).toThrow(/other client connection/u);
    expect(() =>
      assessBootstrapState({
        ...base,
        inspection: inspection({ readOnly: true }),
      }),
    ).toThrow(/read-only/u);
    expect(() =>
      assessBootstrapState({
        ...base,
        inspection: inspection({ migratorRole: "toonspectrum_runtime" }),
      }),
    ).toThrow(/must be different/u);
  });

  test.each([
    ["runtimeRoleCanLogin", false],
    ["runtimeRolePrivileged", true],
    ["runtimeRoleHasMemberships", true],
    ["runtimeRoleInheritsMigrator", true],
    ["runtimeRoleOwnsDatabase", true],
  ])("blocks an unsafe existing runtime role: %s", (field, value) => {
    expect(() =>
      assessBootstrapState({
        databaseContract: DATABASE_CONTRACT,
        inspection: inspection({ [field]: value }),
        runtimeDatabaseRole: "toonspectrum_runtime",
      }),
    ).toThrow(/separation boundary/u);
  });

  test("allows plan inspection of a missing role but requires a strong secret to execute", () => {
    const missingRole = inspection({
      runtimeBoundaryState: "missing",
      runtimeRoleCanLogin: false,
      runtimeRoleExists: false,
    });
    expect(
      assessBootstrapState({
        databaseContract: DATABASE_CONTRACT,
        inspection: missingRole,
        runtimeDatabaseRole: "toonspectrum_runtime",
      }).runtimeRoleMustBeCreated,
    ).toBe(true);
    expect(() =>
      assessBootstrapState({
        databaseContract: DATABASE_CONTRACT,
        inspection: missingRole,
        requireRuntimePassword: true,
        runtimeDatabaseRole: "toonspectrum_runtime",
      }),
    ).toThrow(/24-1024/u);
    expect(
      assessBootstrapState({
        databaseContract: DATABASE_CONTRACT,
        inspection: missingRole,
        requireRuntimePassword: true,
        runtimeDatabasePassword: "a-strong-runtime-password-1234",
        runtimeDatabaseRole: "toonspectrum_runtime",
      }).runtimeRoleMustBeCreated,
    ).toBe(true);
  });
});

describe("bootstrap SQL and repository contract", () => {
  test("inspection observes application objects, connections and role hazards", () => {
    const sql = buildBootstrapDatabaseInspectionSql("toonspectrum_runtime");
    expect(sql).toContain("pg_catalog.pg_stat_activity");
    expect(sql).toContain("backend_type = 'client backend'");
    expect(sql).toContain("toonspectrum_ops");
    expect(sql).toContain("pg_catalog.pg_auth_members");
    expect(sql).toContain("runtimeRoleOwnsDatabase");
  });

  test("reset SQL is database-bound and drops only application schemas", () => {
    const sql = buildResetApplicationSchemasSql({
      databaseName: "toonspectrum_bootstrap",
      runtimeDatabaseRole: "toonspectrum_runtime",
    });
    expect(sql).toContain(
      "current_database() <> 'toonspectrum_bootstrap'",
    );
    expect(sql).toContain("DROP SCHEMA IF EXISTS toonspectrum_ops CASCADE");
    expect(sql).toContain("DROP SCHEMA IF EXISTS public CASCADE");
    expect(sql).toContain("CREATE SCHEMA public AUTHORIZATION CURRENT_USER");
    expect(sql).not.toMatch(/DROP DATABASE|DROP OWNED/u);
  });

  test("recreates forward-owned relations before IF NOT EXISTS migrations run", () => {
    const sql = buildForwardMigrationBoundarySql();
    expect(sql).toContain("public.creator_draft_collaboration_room");
    expect(sql).toContain("public.personal_cloud_connection");
    expect(sql).toContain("DROP EXTENSION IF EXISTS pg_trgm");
    expect(sql).not.toContain('public."user"');
  });

  test("0147이 바꾸는 organization_sso_provider는 전방 경계에서 다시 만든다", () => {
    // 0147은 Drizzle 기본 스키마에 이미 있는 kind 제약을 ADD CONSTRAINT로
    // 더한다. 경계가 테이블을 지우지 않으면 부트스트랩이 0147에서
    // 'constraint "organization_sso_provider_kind_check" already exists'로
    // 멈추고 테스트가 시작도 하지 못한다(2026-12-02 Full Test Diagnostic).
    // 0144가 OIDC 형태로 다시 만들고 0147·0152가 순서대로 적용된다.
    const sql = buildForwardMigrationBoundarySql();
    expect(sql).toContain("public.organization_sso_provider");
  });

  test("통합 관리자 보드 7개 migration의 모든 테이블을 빈 DB 전방 경계에서 다시 만든다", () => {
    const migrations = loadMigrationManifest().filter(({ sequence }) => sequence >= 122 && sequence <= 128);
    const tables = migrations.flatMap(({ contents }) => [...contents.matchAll(/^CREATE TABLE IF NOT EXISTS public\.(\w+)\s*\(/gmu)].map((match) => match[1]));
    expect(migrations).toHaveLength(7);
    expect(tables).toHaveLength(19);
    const sql = buildForwardMigrationBoundarySql();
    for (const table of tables) expect(sql).toMatch(new RegExp(`\\bpublic\\.${table}\\b`, "u"));
  });

  test("0039 소유 테이블은 현재 Drizzle 스키마와 중복 생성하지 않는다", () => {
    const foundationSql = readFileSync(
      new URL("../apps/api/src/platform/database/migrations/0039_creator_asset_platform_foundation.sql", import.meta.url),
      "utf8",
    );
    const tables = [...foundationSql.matchAll(/^CREATE TABLE public\."([^"]+)"/gmu)]
      .map((match) => match[1]);
    expect(tables).toHaveLength(14);
    const boundarySql = buildForwardMigrationBoundarySql();
    for (const table of tables) {
      expect(boundarySql).toMatch(new RegExp(`\\bpublic\\.${table}\\b`, "u"));
    }
  });

  test("runtime ACL preserves migration and object-storage boundaries", () => {
    const sql = buildRuntimeBootstrapAclSql("toonspectrum_runtime");
    expect(sql).toContain("REVOKE ALL ON ALL TABLES IN SCHEMA public");
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.toonspectrum_schema_migration FROM PUBLIC",
    );
    expect(sql).toContain(
      'GRANT SELECT ("id") ON TABLE public.toonspectrum_schema_migration',
    );
    expect(sql).toContain("creator_asset_storage_object");
    expect(sql).toContain("creator_work_asset_storage_reference");
    expect(sql).toContain("creator_work_publication_media");
    expect(sql).toContain("\\gexec");
    expect(sql).not.toContain("GRANT CREATE ON SCHEMA public");
  });

  test("runtime writer gate is database-bound, blocks login and rechecks clients", () => {
    const gate = buildRuntimeLoginGateSql({
      databaseName: "toonspectrum_bootstrap",
      runtimeDatabaseRole: "toonspectrum_runtime",
    });
    const verification = buildRuntimeLoginGateVerificationSql({
      databaseName: "toonspectrum_bootstrap",
      runtimeDatabaseRole: "toonspectrum_runtime",
    });

    expect(gate).toContain(
      "current_database() <> 'toonspectrum_bootstrap'",
    );
    expect(gate).toContain("ALTER ROLE %I NOLOGIN");
    expect(gate).toContain("backend_type = 'client backend'");
    expect(verification).toContain("AND NOT rolcanlogin");
    expect(verification).toContain("database client raced");
    expect(gate).not.toContain("REVOKE CONNECT");
    expect(gate).not.toContain("FROM PUBLIC");
  });

  test("runtime writer gate restoration is idempotent and refuses unsafe roles", () => {
    const restore = buildRuntimeLoginRestoreSql({
      databaseName: "toonspectrum_bootstrap",
      runtimeDatabaseRole: "toonspectrum_runtime",
    });
    expect(restore).toContain("ALTER ROLE %I LOGIN");
    expect(restore).toContain("AND rolcanlogin");
    expect(restore).toContain("pg_catalog.pg_has_role");
    expect(restore).toContain("runtime role became missing or unsafe");
    expect(restore).not.toContain("PASSWORD");
  });

  test("requires a nontrivial runtime password only when role creation is needed", () => {
    expect(() => validateRuntimeDatabasePassword("too-short")).toThrow(
      /24-1024/u,
    );
    expect(
      validateRuntimeDatabasePassword("a-strong-runtime-password-1234"),
    ).toBe("a-strong-runtime-password-1234");
  });

  test("redacts raw URLs, decoded passwords and encoded password forms", () => {
    const url =
      // secretlint-disable-next-line @secretlint/secretlint-rule-database-connection-string -- synthetic redaction fixture
      "postgresql://migrator:p%40ssword@db.example.test/app?sslmode=verify-full";
    const redacted = redactDatabaseSecrets(
      `failed for ${url}; password=p@ssword; encoded=p%40ssword`,
      [url, "p@ssword"],
    );
    expect(redacted).not.toContain(url);
    expect(redacted).not.toContain("p@ssword");
    expect(redacted).not.toContain("p%40ssword");
    expect(redacted).toContain("[REDACTED]");
  });

  test("pins continuous history and every required forward migration", () => {
    const contract = loadBootstrapContract();
    expect(contract.historical).toHaveLength(19);
    expect(contract.historical[0].id).toBe("0001_studio_ai_usage_ledger");
    expect(contract.historical.at(-1).id).toBe(
      "0019_studio_ai_request_receipt",
    );
    expect(contract.pending.map((migration) => migration.id)).toEqual([
      "0020_creator_draft_collaboration_room",
      "0021_creator_marketplace_resource",
      "0022_creator_marketplace_distributed_gate_search",
      "0024_creator_asset_object_storage",
      "0025_auth_lifecycle_contract",
      "0026_creator_draft_cloud_save_intent",
      "0027_creator_draft_atomic_publication",
      "0028_studio_ai_openrouter_provider",
      "0029_creator_community_runtime_indexes",
      "0030_creator_marketplace_immutable_releases",
      "0031_creator_marketplace_moderation",
      "0032_creator_marketplace_release_lifecycle",
      "0033_creator_marketplace_cloud_library",
      "0034_creator_marketplace_package_moderation",
      "0035_creator_marketplace_3d_asset_kind",
      "0036_traffic_analytics_relations",
      "0037_creator_marketplace_3d_asset_parity",
      "0038_feedback_community",
      "0039_creator_asset_platform_foundation",
      "0040_creator_asset_platform_integrity",
      "0041_creator_asset_evidence_lineage",
      "0042_creator_asset_publication_retention",
      "0043_admin_runtime_schema",
      "0044_creator_work_entitlement_authorization",
      "0045_studio_media_inference_jobs",
      "0046_creator_promotion_community",
      "0047_creator_collaboration_board",
      "0048_creator_asset_storage_locations",
      "0049_creator_community_publishing",
      "0050_studio_production_workspace_review_links_personal_kit",
      "0051_personal_cloud_connections",
      "0052_studio_ai_comic_director",
      "0053_production_collaboration_core",
      "0054_production_external_integrations",
      "0055_personal_cloud_cutover_marker",
      "0056_studio_ai_free_pool_contract",
      "0057_community_threaded_comments",
      "0058_community_cafe_governance",
      "0059_member_messaging",
      "0060_studio_ai_free_provider_expansion",
      "0061_member_messaging_cutover_marker",
      "0062_auth_identity_hardening",
      "0063_creator_role_profile",
      "0064_studio_project_graph_v3",
      "0065_creator_series_lifecycle",
      "0066_share_analytics_events",
      "0067_creator_role_workspace_personalization",
      "0068_business_inquiries",
      "0069_account_consolidation",
      "0070_user_region_settings",
      "0071_supporter_payments",
      "0072_creator_support_program",
      "0073_commerce_payments",
      "0074_creator_ecosystem",
      "0075_membership_wallet_policy",
      "0076_creator_role_profile_v2",
      "0077_membership_operations",
      "0078_creator_hiring_workspace",
      "0079_creator_hiring_automation",
      "0080_creator_career_confirmation",
      "0081_fortune_public_snapshot",
      "0082_studio_review_policy",
      "0083_studio_review_vote_epoch",
      "0084_production_model_v2_compatibility",
      "0085_production_team_workspace",
      "0086_production_operation_policy",
      "0087_studio_pinned_review_share",
      "0088_studio_review_delivery",
      "0089_creator_series_spatial_showcase",
      "0090_studio_review_voice_note",
      "0091_creator_work_publication_media",
      "0092_collaboration_application_selection",
      "0093_review_voice_note_constraints_repair",
      "0094_studio_virtual_space_decoration_layout",
      "0095_studio_virtual_space_decoration_scope_key",
      "0096_studio_virtual_space_custom_furniture",
      "0097_admin_member_test_accounts",
      "0098_studio_virtual_space_runtime_security",
      "0099_studio_manuscript_version_share",
      "0100_creator_work_team_comment_mentions",
      "0101_studio_virtual_space_booking_likes",
      "0102_studio_recording_booth_asset",
      "0103_studio_virtual_space_entry_code",
      "0104_community_post_likes",
      "0105_community_post_reports",
      "0106_studio_godot_space_layout",
      "0107_studio_godot_space_background",
      "0108_studio_project_library",
      "0109_production_organization",
      "0110_stage_consensus_gate",
      "0111_studio_op_log",
      "0112_production_team_audit_read",
      "0113_production_episode_voice_commentary",
      "0114_studio_ai_premium_route_ledger",
      "0115_studio_ai_usage_ledger_reserved_tokens",
      "0116_studio_review_comment_pen_strokes",
      "0117_studio_scoped_write_policy",
      "0118_customer_support",
      "0119_studio_review_voice_note_guard_schema",
      "0120_studio_role_pipeline_policy",
      "0121_studio_bg3d_six_pass_bundle",
      "0122_admin_workspace",
      "0123_admin_business_plan",
      "0124_admin_nestjs_quality",
      "0125_admin_cloud_workboard",
      "0126_admin_ai_operations",
      "0127_admin_workspace_access",
      "0128_admin_business_plan_access",
      "0129_studio_work_vrm_cut",
      "0130_studio_bg3d_vrm_bundle",
      "0131_studio_space_poll",
      "0132_admin_production_changes",
      "0133_production_division_os",
      "0134_admin_final_submission",
      "0135_studio_ai_image_generation_ledger",
      "0136_team_subscription_billing",
      "0137_team_subscription_tier",
      "0138_creator_work_trash",
      "0139_studio_chunked_upload_session",
      "0140_org_worldview",
      "0141_service_incident",
      "0142_marketplace_seller_settlement",
      "0143_education_institution_class",
      "0144_organization_sso",
      "0145_corporate_billing",
      "0146_corporate_quotation",
      "0147_organization_sso_saml",
      "0148_education_lti",
      "0149_education_canvas_feedback",
      "0150_education_portfolio_export",
      "0151_education_canvas_rubric_mapping",
      "0152_organization_sso_saml_signing",
      "0153_studio_ai_monthly_credits_ledger",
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
      "0175_marketplace_review_integrity",
      "0176_character_chat_profile",
      "0177_creator_marketplace_draft_revision_integrity",
      "0178_creator_asset_contract_transition_integrity",
      "0180_cuts_clip_reaction",
      "0181_studio_story_conti_document",
      "0182_user_age_confirmation",
      "0183_character_chat_profile_tombstone",
      "0184_account_deletion_job",
      "0185_organization_credit_pool",
      "0186_education_lti_learner_age_attestation",
      "0187_developer_api_key",
      "0188_newsletter_subscription",
      "0189_account_object_deletion_job",
      "0190_apple_refresh_token",
      "0191_studio_story_conti_image",
      "0192_newsletter_subscription_cadence",
    ]);
    expect(contract.fingerprint).toMatch(/^[0-9a-f]{64}$/u);
    expect(contract.fingerprintPaths).toEqual(expect.arrayContaining([
      "scripts/database-runtime-role.mjs",
      "scripts/character-chat-profile-database-contract.mjs",
      "scripts/studio-ai-persistence-runtime-acl.mjs",
      "scripts/bootstrap-forward-migration-boundary.mjs",
      "scripts/admin-workspace-database-contract.mjs",
      "apps/api/src/platform/database/schema/admin-workspace.schema.ts",
      "scripts/admin-nestjs-quality-database-contract.mjs",
      "apps/api/src/platform/database/schema/admin.schema.ts",
      "scripts/production-database-connection.mjs",
      "apps/api/src/modules/health/health-readiness-inventory.ts",
      "apps/api/src/platform/database/creator-asset-platform.schema.ts",
      "apps/api/src/platform/database/creator-asset-processing.schema.ts",
      "apps/api/src/platform/database/creator-asset-rights-evidence.schema.ts",
      "scripts/creator-hiring-database-contract.mjs",
      "scripts/creator-hiring-automation-database-contract.mjs",
      "scripts/creator-career-confirmation-database-contract.mjs",
    ]));
  });

  test("0094~0096은 원자적 적용과 사용자 소유권·기존 배치 보존을 유지한다", () => {
    const migrations = loadBootstrapContract().manifest.filter(({ sequence }) => sequence >= 94 && sequence <= 96);
    expect(migrations.map(({ id }) => id)).toEqual([
      "0094_studio_virtual_space_decoration_layout",
      "0095_studio_virtual_space_decoration_scope_key",
      "0096_studio_virtual_space_custom_furniture",
    ]);
    for (const { contents } of migrations) {
      expect(contents).toMatch(/\nBEGIN;[\s\S]*COMMIT;\s*$/u);
      expect(contents).toContain("SET LOCAL lock_timeout = '5s'");
      expect(contents).toContain("SET LOCAL statement_timeout = '90s'");
      expect(contents).toContain("SET LOCAL search_path = pg_catalog, public");
      expect(contents).not.toMatch(/\b(?:DROP (?:TABLE|SCHEMA)|TRUNCATE|DELETE FROM)\b/iu);
    }
    const [layout, scope, furniture] = migrations.map(({ contents }) => contents);
    expect(layout).toContain('PRIMARY KEY ("userId", "districtKey")');
    expect(layout).toContain('CHECK (jsonb_array_length("placements") <= 36)');
    expect(layout).toContain('CHECK ("revision" >= 0)');
    expect(scope).toMatch(/SET "scopeKey" = "districtKey"\s+WHERE "scopeKey" IS NULL;[\s\S]*ALTER COLUMN "scopeKey" SET NOT NULL;[\s\S]*PRIMARY KEY \("userId", "scopeKey"\)/u);
    expect(scope).toContain('CHECK (char_length("scopeKey") <= 240)');
    for (const sql of [layout, furniture]) {
      expect(sql).toContain('FOREIGN KEY ("userId") REFERENCES public."user"("id") ON DELETE CASCADE');
    }
    expect(furniture).toContain('CHECK ("width" > 0 AND "height" > 0 AND "byteLength" > 0)');
  });
});

describe("deterministic Drizzle base schema provisioning", () => {
  test("manifest와 생성 DDL이 함께 만드는 비멱등 테이블은 모두 전방 경계에 포함한다", () => {
    const generatedTables = new Set(generateCurrentSchemaDdl().tableNames);
    const boundarySql = buildForwardMigrationBoundarySql();
    const boundaryTables = new Set(
      [...boundarySql.matchAll(/\bpublic\.([a-z_][a-z0-9_]*)\b/gu)].map((match) => match[1]),
    );
    const overlaps = loadBootstrapContract().pending.flatMap((migration) =>
      [...migration.contents.matchAll(/^\s*CREATE\s+TABLE\s+(?:"?public"?\.)?"?([a-z_][a-z0-9_]*)"?\s*\(/gimu)]
        .map((match) => ({ migration: migration.id, table: match[1] }))
        .filter(({ table }) => generatedTables.has(table)),
    );
    expect(overlaps.length).toBeGreaterThanOrEqual(14);
    expect(overlaps.filter(({ table }) => !boundaryTables.has(table))).toEqual([]);
  }, 60_000);

  test("derives the provisioning schema entries from the live Drizzle config", () => {
    const schemaPaths = resolveDrizzleSchemaPaths();
    expect(schemaPaths).toHaveLength(12);
    expect(schemaPaths).toEqual(expect.arrayContaining([
      "../apps/api/src/platform/database/creator-marketplace-review-curation.schema.ts",
      "../apps/api/src/platform/database/creator-asset-rights-evidence.schema.ts",
      "../apps/api/src/platform/database/studio-crdt-raster-checkpoint.schema.ts",
      "../apps/api/src/platform/database/studio-raster-asset.schema.ts",
    ].map((schemaPath) => fileURLToPath(new URL(schemaPath, import.meta.url)))));
    expect(schemaPaths[0]).toMatch(
      /apps\/api\/src\/platform\/database\/schema\/index\.ts$/u,
    );
    expect(schemaPaths.every((path) => path.startsWith("/"))).toBe(true);
  });

  test("fails loudly when the Drizzle config stops declaring a literal schema list", () => {
    expect(() => extractDrizzleSchemaPaths("export default {};\n")).toThrow(
      /literal schema path list/u,
    );
    expect(() =>
      extractDrizzleSchemaPaths("export default { schema: [] };\n"),
    ).toThrow(/empty schema path list/u);
  });

  test("generates a credential-free config so provisioning never introspects a live database", () => {
    const source = buildBootstrapDrizzleConfigSource({
      outDirectory: "/tmp/bootstrap-out",
      schemaPaths: ["/repo/apps/api/src/platform/database/schema/index.ts"],
    });
    expect(source).toContain('dialect: "postgresql"');
    expect(source).toContain("/tmp/bootstrap-out");
    expect(source).not.toContain("dbCredentials");
    expect(source).not.toContain("DATABASE_URL");
  });

  test("splits generated DDL on statement breakpoints and inventories created tables", () => {
    const parsed = parseGeneratedSchemaDdl(
      [
        'CREATE TABLE "creator_work" ("id" text PRIMARY KEY);',
        "--> statement-breakpoint",
        'CREATE TABLE "creator_work_revision" ("workId" text);',
        "--> statement-breakpoint",
        'ALTER TABLE "creator_work" ADD CONSTRAINT "creator_work_fk" FOREIGN KEY ("id") REFERENCES "creator_work_revision" ("workId");',
        "",
      ].join("\n"),
    );
    expect(parsed.statements).toHaveLength(3);
    expect(parsed.tableNames).toEqual([
      "creator_work",
      "creator_work_revision",
    ]);
  });

  test("wraps provisioning DDL in exactly one transaction", () => {
    const sql = buildBootstrapProvisioningSql([
      'CREATE TABLE "a" ("id" text);',
      'CREATE TABLE "b" ("id" text)',
    ]);
    expect(sql.startsWith("BEGIN;\n")).toBe(true);
    expect(sql.endsWith("\nCOMMIT;")).toBe(true);
    expect(sql).toContain('CREATE TABLE "b" ("id" text);');
    expect(sql.match(/BEGIN;/gu)).toHaveLength(1);
    expect(sql.match(/COMMIT;/gu)).toHaveLength(1);
  });

  test("reports provisioned table drift in both directions", () => {
    expect(findProvisioningMismatches(["a", "b"], ["b", "c"])).toEqual({
      missing: ["a"],
      unexpected: ["c"],
    });
    expect(findProvisioningMismatches(["a"], ["a"])).toEqual({
      missing: [],
      unexpected: [],
    });
  });

  test("provisions by generating DDL instead of pushing against live database state", () => {
    const source = readFileSync(
      new URL("./bootstrap-empty-production-database.mjs", import.meta.url),
      "utf8",
    );
    expect(source).not.toContain('"drizzle-kit", "push"');
    expect(source).not.toContain('"exec", "drizzle-kit"');
    expect(source).toContain('"generate"');
    expect(source).toContain("BEGIN;");
  });
});
