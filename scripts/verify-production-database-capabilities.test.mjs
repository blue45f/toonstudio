import { buildStudioProjectPersistenceCapabilitySql, buildStudioProjectPersistenceRuntimeAclSql } from "./studio-project-persistence-database-contract.mjs";
import { describe, expect, test } from "vitest";
import { buildManagedRuntimeAclSql } from "./prepare-managed-database-bootstrap.mjs";
import { BOOTSTRAP_CONTRACT_PATHS } from "./bootstrap-database-contract-paths.mjs";
import { COMMENT_VISIBILITY_READY_SQL } from "../apps/api/src/modules/health/health-comment-visibility.ts";
import { buildStoryAuthoringRuntimeAclSql, buildStoryAuthoringCapabilitySql } from "./story-authoring-database-contract.mjs";
import { buildCharacterCanonCapabilitySql, buildCharacterCanonRuntimeAclSql } from "./character-canon-database-contract.mjs";
import { buildCharacterChatProfileCapabilitySql, buildCharacterChatProfileRuntimeAclSql } from "./character-chat-profile-database-contract.mjs";
import { buildCutsReactionRuntimeAclSql, buildCutsReactionCapabilitySql } from "./cuts-reaction-database-contract.mjs";
import { buildComicWorldCapabilitySql, buildComicWorldRuntimeAclSql } from "./comic-world-database-contract.mjs";
import { buildIpGovernanceRuntimeAclSql, buildIpGovernanceCapabilitySql } from "./ip-governance-database-contract.mjs";
import { applyProtectedRecordRuntimeContracts, buildProtectedRecordCapabilitySql } from "./protected-record-database-contracts.mjs";
import { buildAiOperationsRuntimeAclSql, buildAiOperationsCapabilitySql } from "./ai-operations-database-contract.mjs";
import { buildCustomerSupportRuntimeAclSql, buildCustomerSupportCapabilitySql } from "./customer-support-database-contract.mjs";
import { buildStudioAiPersistenceRuntimeAclViolationSql } from "./studio-ai-persistence-runtime-acl.mjs";

import {
  buildAuthRuntimeAclViolationSql,
  buildAuthSchemaCapabilityViolationSql,
  buildProductionCapabilityVerificationSql,
  loadHealthReadinessContract,
  validateRuntimeDatabaseRole,
} from "./verify-production-database-capabilities.mjs";
import {
  buildCreatorAssetObjectStorageRuntimeAclViolationSql,
  buildCreatorRoleWorkspaceRuntimeAclViolationSql,
  buildCreatorMarketplaceRuntimeAclViolationSql,
  buildMessagingRuntimeAclViolationSql,
  buildMembershipRuntimeAclViolationSql,
  buildMigrationLedgerRuntimeAclViolationSql,
  buildPersonalCloudRuntimeAclViolationSql,
  buildRuntimeCutoverLedgerAclViolationSql,
  buildRuntimeDatabaseRoleBoundaryStateSql,
  buildStudioProductionRuntimeAclViolationSql,
  buildStudioProjectGraphRuntimeAclSql,
  buildStudioProjectGraphRuntimeAclViolationSql,
  buildTrafficAnalyticsRuntimeAclViolationSql,
} from "./run-production-database-migrations.mjs";

test("loads the runtime health readiness relation and cutover contract", () => {
  const contract = loadHealthReadinessContract();
  expect(contract.relationNames.length).toBeGreaterThan(50);
  expect(contract.relationNames).toContain("creator_draft_collaboration_room");
  expect(contract.relationNames).toContain("creator_marketplace_resource");
  expect(contract.relationNames).toContain("creator_marketplace_library_item");
  expect(contract.relationNames).toContain(
    "creator_marketplace_package_moderation",
  );
  for (const relation of [
    "creator_studio_personal_kit",
    "creator_work_production_workspace",
    "creator_work_review_feedback",
    "creator_work_review_link",
  ]) {
    expect(contract.relationNames).toContain(relation);
  }
  expect(contract.relationNames).toContain("personal_cloud_connection");
  expect(contract.relationNames).toContain("character_chat_profile");
  expect(contract.relationNames).toContain("member_message_thread");
  expect(contract.relationNames).toContain("member_message_report");
  expect(contract.relationNames).toContain("traffic_share_event");
  expect(contract.relationNames).toContain("creator_role_workspace_preference");
  expect(contract.specialCapabilities).toContain("commentVisibilityReady");
  expect(contract.migrationIds).toEqual([
    "0017_creator_work_live_lock_revision",
    "0025_auth_lifecycle_contract",
    "0026_creator_draft_cloud_save_intent",
    "0027_creator_draft_atomic_publication",
    "0030_creator_marketplace_immutable_releases",
    "0031_creator_marketplace_moderation",
    "0032_creator_marketplace_release_lifecycle",
    "0033_creator_marketplace_cloud_library",
    "0034_creator_marketplace_package_moderation",
    "0051_personal_cloud_connections",
    "0059_member_messaging",
  ]);
});

test("generated verification covers runtime capabilities and exact migration checksums", () => {
  const sql = buildProductionCapabilityVerificationSql("webdex_runtime");
  expect(sql).toContain(`IF NOT (${COMMENT_VISIBILITY_READY_SQL}) THEN
    RAISE EXCEPTION 'team-comment visibility and target capability is missing';`);
  expect(sql).toContain(buildAiOperationsCapabilitySql("webdex_runtime"));
  expect(sql).toContain(buildCharacterChatProfileCapabilitySql("webdex_runtime"));
  expect(sql).toContain(buildCustomerSupportCapabilitySql("webdex_runtime"));
  expect(sql).toContain(buildStudioAiPersistenceRuntimeAclViolationSql("webdex_runtime"));
  expect(sql).toContain(
    buildCreatorAssetObjectStorageRuntimeAclViolationSql("webdex_runtime"),
  );
  expect(sql).toContain(
    buildTrafficAnalyticsRuntimeAclViolationSql("webdex_runtime"),
  );
  expect(sql).toContain(
    buildCreatorRoleWorkspaceRuntimeAclViolationSql("webdex_runtime"),
  );
  expect(sql).toContain(
    buildCreatorMarketplaceRuntimeAclViolationSql("webdex_runtime"),
  );
  expect(sql).toContain(
    buildStudioProductionRuntimeAclViolationSql("webdex_runtime"),
    buildStudioProjectGraphRuntimeAclViolationSql("webdex_runtime"),
  );
  expect(sql).toContain(
    buildPersonalCloudRuntimeAclViolationSql("webdex_runtime"),
  );
  expect(sql).toContain(
    buildMembershipRuntimeAclViolationSql("webdex_runtime"),
  );
  expect(sql).toContain(
    buildRuntimeCutoverLedgerAclViolationSql("webdex_runtime"),
  );
  expect(sql).toContain(
    buildMigrationLedgerRuntimeAclViolationSql("webdex_runtime"),
  );
  expect(sql).toContain(
    buildRuntimeDatabaseRoleBoundaryStateSql("webdex_runtime"),
  );
  expect(sql).toContain(buildAuthSchemaCapabilityViolationSql());
  expect(sql).toContain(
    buildAuthRuntimeAclViolationSql("webdex_runtime"),
  );
  for (const requiredFragment of [
    "creator_work_team_comment_activity_action_check",
    "creator_work_team_comment_mutation_operation_check",
    "idx_creator_marketplace_resource_search",
    "gin_trgm_ops",
    "idx_creator_marketplace_resource_tags",
    "jsonb_path_ops",
    "creator_work_series_idx",
    "creator_work_challenge_idx",
    "creator_series_user_idx",
    "creator community runtime index capability is missing",
    "toonspectrum_ops.deployment_migration",
    "deployment_migration_provenance_check",
    "deployment_migration_provenance_state_check",
    "migration ledger contains interrupted or failed rows",
    "__managed_history_through_0019__",
    "0023_production_migration_ledger",
    "0024_creator_asset_object_storage",
    "0025_auth_lifecycle_contract",
    "0026_creator_draft_cloud_save_intent",
    "0027_creator_draft_atomic_publication",
    "0029_creator_community_runtime_indexes",
    "0030_creator_marketplace_immutable_releases",
    "0031_creator_marketplace_moderation",
    "0032_creator_marketplace_release_lifecycle",
    "0033_creator_marketplace_cloud_library",
    "0034_creator_marketplace_package_moderation",
    "timestamp\\(3\\) with time zone",
    "creator_marketplace_resource_relist_non_head",
    "creator_marketplace_resource_delist_non_head",
    "creator_marketplace_resource_hidden_legacy",
    "creator_marketplace_resource_lifecycle_timestamp_required",
    "creator_marketplace_package_moderated",
    "creator_marketplace_library_insert_guard",
    "creator_marketplace_library_000_package_update_guard",
    "creator_marketplace_library_package_available",
    "exact_release_listed",
    "creator_marketplace_library_soft_delete_cleanup",
    "creator_marketplace_package_moderation_state_guard",
    "creator marketplace cloud-library trigger capability is missing",
    "creator marketplace package-moderation trigger capability is missing",
    "creator_marketplace_resource_report_package_epoch_reporter_v3_unique",
    "packageReportEpoch",
    "package_report_epoch",
    "creator marketplace report epoch capability is missing",
    "creator marketplace resource timestamp precision capability is missing",
    "creator marketplace lifecycle trigger capability is missing",
    "'adopted'",
    "'executed'",
    "'bootstrap'",
    "runtime and migration database roles are not safely separated",
    "runtime database role owns the migration ledger",
    "runtime role lacks the exact creator object-storage privileges",
    "runtime role lacks the exact traffic analytics privileges",
    "runtime role lacks the exact creator role workspace privileges",
    "runtime role lacks the exact creator marketplace privileges",
    "runtime role lacks the exact Studio production privileges",
    "runtime role lacks the exact cutover-readiness ledger privileges",
    "authentication lifecycle schema capability is incomplete",
    "runtime role lacks the exact authentication lifecycle privileges",
    "idx_user_status_created",
    "idx_account_user",
    "user_status_check",
    "user_session_version_check",
    "runtime-has-memberships",
    "runtime-can-create-database-objects",
    "runtime-can-create-public-objects",
    "runtime-owns-public-relation",
    "runtime-owns-extension",
    "runtime database role retains migration schema or ledger privileges",
    "creator_asset_storage_object",
    "creator_work_asset_storage_reference",
    "creator_work_publication_media",
    "has_column_privilege",
    "has_schema_privilege",
    "has_table_privilege",
    "'webdex_runtime'",
  ]) {
    expect(sql).toMatch(new RegExp(requiredFragment, "u"));
  }
});

test("보호 기록 권한 적용은 개별 SQL과 실행 순서를 보존하며 오류 시 즉시 중단한다", () => {
  const executed = [];
  applyProtectedRecordRuntimeContracts((sql) => executed.push(sql), "webdex_runtime");
  expect(executed).toEqual([
    buildAiOperationsRuntimeAclSql("webdex_runtime"), buildAiOperationsCapabilitySql("webdex_runtime"),
    buildCustomerSupportRuntimeAclSql("webdex_runtime"), buildCustomerSupportCapabilitySql("webdex_runtime"),
    buildIpGovernanceRuntimeAclSql("webdex_runtime"), buildIpGovernanceCapabilitySql("webdex_runtime"),
    buildCharacterCanonRuntimeAclSql("webdex_runtime"), buildCharacterCanonCapabilitySql("webdex_runtime"),
    buildCharacterChatProfileRuntimeAclSql("webdex_runtime"), buildCharacterChatProfileCapabilitySql("webdex_runtime"),
    buildCutsReactionRuntimeAclSql("webdex_runtime"), buildCutsReactionCapabilitySql("webdex_runtime"),
    buildComicWorldRuntimeAclSql("webdex_runtime"), buildComicWorldCapabilitySql("webdex_runtime"),
    buildStoryAuthoringRuntimeAclSql("webdex_runtime"), buildStoryAuthoringCapabilitySql("webdex_runtime"),
    buildStudioProjectPersistenceRuntimeAclSql("webdex_runtime"), buildStudioProjectPersistenceCapabilitySql("webdex_runtime"),
  ]);
  const stopped = [];
  expect(() => applyProtectedRecordRuntimeContracts((sql) => {
    stopped.push(sql);
    if (stopped.length === 2) throw new Error("합성 권한 검증 실패");
  }, "webdex_runtime")).toThrow("합성 권한 검증 실패");
  expect(stopped).toEqual(executed.slice(0, 2));
});

test("보호 기록 읽기 검증은 권한을 바꾸지 않고 잘못된 역할은 실행 전에 거부한다", () => {
  const verification = buildProtectedRecordCapabilitySql("webdex_runtime");
  expect(verification).not.toMatch(/\b(?:GRANT|REVOKE)\s+(?:ALL|SELECT|UPDATE|INSERT)\b/u);
  const executed = [];
  expect(() => applyProtectedRecordRuntimeContracts((sql) => executed.push(sql), "public")).toThrow();
  expect(executed).toHaveLength(0);
});

test("report epoch verifier fails closed for invalid, unready, malformed-key, or wrong-predicate indexes", () => {
  const sql = buildProductionCapabilityVerificationSql("webdex_runtime");
  const boundaryStart = sql.indexOf(
    "FROM pg_catalog.pg_class AS report_epoch_index",
  );
  const boundaryEnd = sql.indexOf(
    "FROM pg_catalog.pg_trigger AS report_insert_trigger",
    boundaryStart,
  );
  expect(boundaryStart).toBeGreaterThan(-1);
  expect(boundaryEnd).toBeGreaterThan(boundaryStart);
  const boundary = sql.slice(boundaryStart, boundaryEnd);
  const compactBoundary = boundary.replace(/\s+/gu, " ");

  expect(compactBoundary).toContain(
    "report_epoch_index_definition.indisvalid",
  );
  expect(compactBoundary).toContain(
    "pg_catalog.current_setting('max_identifier_length')::integer",
  );
  expect(compactBoundary).toContain(
    "report_epoch_index_definition.indisready",
  );
  expect(compactBoundary).toContain(
    "report_epoch_index_definition.indnkeyatts = 5",
  );
  expect(compactBoundary).toContain(
    "report_epoch_index_definition.indnatts = 5",
  );
  expect(compactBoundary).toContain(
    "report_epoch_index_definition.indexprs IS NULL",
  );
  expect(compactBoundary).toContain(
    ") = ARRAY[ 'packagePublisherIdSnapshot', 'packageIdSnapshot', " +
      "'packageModerationRevision', 'packageReportEpoch', 'reporterKeyHash' ]::text[]",
  );
  expect(compactBoundary).toContain(
    "report_epoch_index_definition.indrelid, true ) = " +
      "'(evidence ->> ''schemaVersion''::text) = ''3''::text'",
  );
  expect(boundary).not.toContain("pg_get_indexdef");
  expect(boundary).not.toContain("LIKE '%schemaVersion%3%'");
});

test("capability verifier rejects an implicit or unsafe runtime role", () => {
  expect(validateRuntimeDatabaseRole("webdex_runtime")).toBe(
    "webdex_runtime",
  );
  for (const invalidRole of [undefined, "", "webdex-runtime"]) {
    expect(() => validateRuntimeDatabaseRole(invalidRole)).toThrow(
      /explicit lowercase PostgreSQL role/u,
    );
  }
  expect(() => buildProductionCapabilityVerificationSql()).toThrow(
    /explicit lowercase PostgreSQL role/u,
  );
});

test("production verification includes the member messaging ACL boundary", () => {
  const violation = buildMessagingRuntimeAclViolationSql("webdex_runtime");
  expect(violation).toContain("public.member_message_thread");
  expect(violation).toContain("SELECT, INSERT, UPDATE, DELETE");
  expect(violation).toContain("0::oid");
  expect(violation).not.toContain("'PUBLIC'");
});

test("studio project graph runtime ACL permits comment resolution actor updates without immutable column mutation", () => {
  const acl = buildStudioProjectGraphRuntimeAclSql("webdex_runtime");
  const violation = buildStudioProjectGraphRuntimeAclViolationSql("webdex_runtime");
  expect(acl).toContain(
    'GRANT UPDATE ("status", "resolutionRevisionId", "resolvedBy", "updatedAt")\n  ON TABLE public.studio_review_comment\n  TO "webdex_runtime";',
  );
  expect(violation).toContain(
    "ARRAY['status', 'resolutionRevisionId', 'resolvedBy', 'updatedAt']::text[]",
  );
});

describe("character chat profile runtime ACL", () => {
  const role = "synthetic_runtime";

  test("migration and empty bootstrap use the same narrow table and column privileges", () => {
    const grant = buildCharacterChatProfileRuntimeAclSql(role);
    const check = buildCharacterChatProfileCapabilitySql(role);
    const applied = [];
    applyProtectedRecordRuntimeContracts(sql => applied.push(sql), role);
    expect(applied).toEqual(expect.arrayContaining([grant, check]));
    expect(buildProtectedRecordCapabilitySql(role)).toContain(check);
    expect(buildManagedRuntimeAclSql(role)).toContain(grant.trim());
    expect(BOOTSTRAP_CONTRACT_PATHS).toContain("scripts/character-chat-profile-database-contract.mjs");
    expect(grant).toContain('GRANT SELECT, INSERT, DELETE ON TABLE public.character_chat_profile TO "synthetic_runtime"');
    expect(grant).toContain('GRANT UPDATE (document, "updatedAt") ON TABLE public.character_chat_profile TO "synthetic_runtime"');
    expect(grant).not.toMatch(/GRANT UPDATE ON TABLE|GRANT UPDATE \("ownerId"|GRANT UPDATE \("profileId"|WITH GRANT OPTION/u);
    expect(check).toContain("WITH GRANT OPTION");
    expect(check).toContain("pg_catalog.has_column_privilege(0::oid");
    expect(check).toContain("pg_catalog.pg_has_role");
  });

  test.each(["public", "anon", "authenticated", "service_role", "postgres", "supabase_admin", "pg_read_all_data", "bad-role"])(
    "rejects unsafe or shared runtime role %s before building SQL",
    value => {
      expect(() => buildCharacterChatProfileRuntimeAclSql(value)).toThrow();
      expect(() => buildCharacterChatProfileCapabilitySql(value)).toThrow();
    },
  );
});
