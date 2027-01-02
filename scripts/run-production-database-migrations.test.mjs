import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

import { expect, test } from "vitest";

import { EXPECTED_POST_BASELINE_RELATIONS } from "./lib/production-db-migrations-readiness.fixture.mjs";
import { runOnpodLedgerInspectWithClient } from "./onpod-additive-migrations.mjs";

import {
  collectProductionCompatibilityIssues,
  compareFrozenMigrationChecksums,
  compareSchemaVersions,
} from "./verify-production-release-compatibility.mjs";

import {
  buildCommunityCafeCapabilitySql,
  buildCommunityCafeRuntimeAclSql,
} from "./community-cafe-database-contract.mjs";

import {
  POST_BASELINE_RELATIONS,
  buildAuthRuntimeAclSql,
  buildCommunityCommentRuntimeAclSql,
  buildTrafficAnalyticsRuntimeAclSql,
  buildTrafficAnalyticsRuntimeAclViolationSql,
  buildCreatorRoleWorkspaceRuntimeAclSql,
  buildCreatorRoleWorkspaceRuntimeAclViolationSql,
  buildCommunityCommentRuntimeAclViolationSql,
  buildAuthRuntimeAclViolationSql,
  buildCreatorAssetObjectStorageRuntimeAclSql,
  buildCreatorAssetObjectStorageRuntimeAclViolationSql,
  buildCreatorMarketplaceRuntimeAclSql,
  buildCreatorMarketplaceRuntimeAclViolationSql,
  buildHistoricalAdoptionVerificationSql,
  buildMessagingRuntimeAclSql,
  buildMessagingRuntimeAclViolationSql,
  buildMembershipRuntimeAclSql,
  buildMembershipRuntimeAclViolationSql,
  buildMigrationLedgerRuntimeAclSql,
  buildMigrationLedgerRuntimeAclViolationSql,
  buildPersonalCloudRuntimeAclSql,
  buildPersonalCloudRuntimeAclViolationSql,
  buildRepairLockTakeoverSql,
  buildRuntimeCutoverLedgerAclSql,
  buildRuntimeCutoverLedgerAclViolationSql,
  buildRuntimeDatabaseRoleBoundaryStateSql,
  buildStudioProductionRuntimeAclSql,
  buildStudioProjectGraphRuntimeAclSql,
  buildStudioProjectGraphRuntimeAclViolationSql,
  buildStudioProductionRuntimeAclViolationSql,
  decideMigrationAction,
  loadMigrationManifest,
  validateMigrationSequenceContinuity,
  validateRuntimeDatabaseRole,
} from "./run-production-database-migrations.mjs";

test("음성 검수 함수 복구는 기배포 0093 원문과 체크섬을 보존한다", () => {
  const migration = loadMigrationManifest().find(({ id }) => id === "0093_review_voice_note_constraints_repair");
  expect(migration?.checksum).toBe("ce0c65d00a2aee5cdde93eaf9e26966d37e73ceafa25a15d85ee75781a393a5c");
});

test("migration directory matches the managed manifest without duplicate sequence numbers", () => {
  const files = readdirSync(new URL("../apps/api/src/platform/database/migrations/", import.meta.url))
    .filter((name) => /^\d{4}_.+\.sql$/u.test(name))
    .sort();
  const manifestFiles = loadMigrationManifest().map(({ id }) => id + ".sql");
  expect(files).toEqual(manifestFiles);
  const sequences = files.map((name) => name.slice(0, 4));
  expect(new Set(sequences).size).toBe(sequences.length);
});

test("applied studio media inference migration remains checksum-immutable", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0045_studio_media_inference_jobs",
  );

  expect(migration?.checksum).toBe(
    "319baddddcd1f478477ea1175c27b773b0f29cf3baf920816b7263e6a3d3fd38",
  );
});

test("share analytics migration stores bounded privacy-preserving events", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0066_share_analytics_events",
  );
  expect(migration?.id).toBe("0066_share_analytics_events");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    "CREATE TABLE IF NOT EXISTS public.traffic_share_event",
    "visitor_hash text NOT NULL",
    "session_hash text NOT NULL",
    "traffic_share_event_channel",
    "traffic_share_event_outcome",
    "'opened', 'completed', 'cancelled', 'failed'",
    "traffic_share_event_occurred_at_idx",
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toMatch(/^--[\s\S]*BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/\b(?:ip_address|query_string|message_body)\b/iu);
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA)/iu);
});

test("auth identity hardening migration preserves legacy access and enforces normalized ownership", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0062_auth_identity_hardening",
  );
  expect(migration?.id).toBe("0062_auth_identity_hardening");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'SET "emailVerified" = COALESCE("createdAt", now())',
    'idx_user_email_normalized_unique',
    'idx_account_user_provider_unique',
    'idx_verification_token_token',
    'account_provider_account_id_length_check',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toMatch(/^--[\s\S]*BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA)/iu);
});

test("account consolidation migration is additive, auditable, and keeps merged aliases", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0069_account_consolidation",
  );
  expect(migration?.id).toBe("0069_account_consolidation");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'ADD COLUMN IF NOT EXISTS "mergedIntoUserId" text',
    "'active', 'suspended', 'deleted', 'merged'",
    'CREATE TABLE IF NOT EXISTS public.account_merge',
    'account_merge_sourceUserId_user_id_fk',
    'account_merge_targetUserId_user_id_fk',
    'account_merge_token_hash_check',
    'idx_account_merge_source_status',
    'REVOKE ALL ON TABLE public.account_merge FROM PUBLIC',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toMatch(/^--[\s\S]*BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA|COLUMN)/iu);
});

test("creator role profile migration is additive, versioned, and structurally guarded", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0063_creator_role_profile",
  );
  expect(migration?.id).toBe("0063_creator_role_profile");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'ADD COLUMN IF NOT EXISTS "creatorRoleProfile" jsonb',
    '"version":1',
    '"secondaryRoles":[]',
    '"specialties":[]',
    '"roleVisibility":true',
    'ALTER COLUMN "creatorRoleProfile" SET NOT NULL',
    'user_creator_role_profile_object_check',
    '"creatorRoleProfile" ?& ARRAY[',
    "'primaryRole'",
    "'secondaryRoles'",
    "'specialties'",
    "'roleVisibility'",
    "'activeRole'",
    "jsonb_typeof(\"creatorRoleProfile\") = 'object'",
    "jsonb_typeof(\"creatorRoleProfile\" -> 'secondaryRoles') = 'array'",
    "jsonb_typeof(\"creatorRoleProfile\" -> 'specialties') = 'array'",
    "jsonb_typeof(\"creatorRoleProfile\" -> 'roleVisibility') = 'boolean'",
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toMatch(/^--[\s\S]*BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA|COLUMN)/iu);
});

test("creator role workspace migration preserves opt-in privacy and bounded project preferences", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0067_creator_role_workspace_personalization",
  );
  expect(migration?.id).toBe("0067_creator_role_workspace_personalization");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'UPDATE public."user"',
    "'{roleVisibility}'",
    "'false'::jsonb",
    'ALTER COLUMN "creatorRoleProfile" SET DEFAULT',
    'CREATE TABLE IF NOT EXISTS public."creator_role_workspace_preference"',
    'PRIMARY KEY ("userId", "projectKey")',
    'creator_role_workspace_preference_document_check',
    'idx_creator_role_workspace_preference_updated',
    'idx_user_creator_role_primary_public',
    'idx_user_creator_role_specialties_gin',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toMatch(/^--[\s\S]*BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA|COLUMN)/iu);
});

test("Studio ProjectGraph migration installs immutable revisions and loss-visible imports", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0064_studio_project_graph_v3",
  );
  expect(migration?.id).toBe("0064_studio_project_graph_v3");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    "CREATE TABLE IF NOT EXISTS studio_project_graph",
    "CREATE TABLE IF NOT EXISTS studio_artifact",
    "CREATE TABLE IF NOT EXISTS studio_revision",
    "CREATE TABLE IF NOT EXISTS studio_blob",
    "CREATE TABLE IF NOT EXISTS studio_external_file_binding",
    "CREATE TABLE IF NOT EXISTS studio_compatibility_report",
    "CREATE TABLE IF NOT EXISTS studio_review_comment",
    "CREATE TABLE IF NOT EXISTS studio_capability_ledger",
    "studio_revision_immutable_update",
    "studio_validate_review_comment_anchor",
    "studio_compatibility_report_approval_only",
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toMatch(/^BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA)/iu);
});

test("creator series lifecycle migration adds hiatus without accepting arbitrary states", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0065_creator_series_lifecycle",
  );
  expect(migration?.id).toBe("0065_creator_series_lifecycle");
  const sql = migration?.contents ?? "";

  expect(sql).toContain("UPDATE public.creator_series");
  expect(sql).toContain("DROP CONSTRAINT IF EXISTS creator_series_status_check");
  expect(sql).toContain("ADD CONSTRAINT creator_series_status_check");
  expect(sql).toContain("'ongoing', 'hiatus', 'completed'");
  expect(sql).toContain("VALIDATE CONSTRAINT creator_series_status_check");
  expect(sql).toMatch(/^BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA)/iu);
});

test("Studio AI free pool migration supports three reviewed provider attempts", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0056_studio_ai_free_pool_contract",
  );
  expect(migration?.id).toBe("0056_studio_ai_free_pool_contract");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'CHECK ("attemptCount" BETWEEN 0 AND 3)',
    "'assistant', 'composition', 'scenario', 'translation', 'dialogue', 'palette'",
    "'gemini', 'groq', 'openrouter', 'zai', 'deepseek'",
    'CHECK ("attemptCount" BETWEEN 1 AND 3)',
    'VALIDATE CONSTRAINT "studio_ai_request_receipt_attempt_count_check"',
    'VALIDATE CONSTRAINT "studio_ai_usage_attempt_count_check"',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toMatch(/^--[\s\S]*BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA)/iu);
});

test("Studio AI provider expansion supports nine reviewed external free attempts", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0060_studio_ai_free_provider_expansion",
  );
  expect(migration?.id).toBe("0060_studio_ai_free_provider_expansion");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'CHECK ("attemptCount" BETWEEN 0 AND 9)',
    "'gemini', 'qwen', 'groq', 'sambanova', 'zai', 'mistral', 'cloudflare', 'openrouter', 'siliconflow', 'deepseek'",
    'CHECK ("attemptCount" BETWEEN 1 AND 9)',
    'VALIDATE CONSTRAINT "studio_ai_request_receipt_attempt_count_check"',
    'VALIDATE CONSTRAINT "studio_ai_usage_provider_check"',
    'VALIDATE CONSTRAINT "studio_ai_usage_attempt_count_check"',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toMatch(/^--[\s\S]*BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA)/iu);
});

test("Studio AI premium route migration only widens the provider check and adds a budget index", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0114_studio_ai_premium_route_ledger",
  );
  expect(migration?.id).toBe("0114_studio_ai_premium_route_ledger");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    "'gemini', 'qwen', 'groq', 'sambanova', 'zai', 'mistral', 'cloudflare', 'openrouter', 'siliconflow', 'deepseek', 'anthropic'",
    'VALIDATE CONSTRAINT "studio_ai_usage_provider_check"',
    'CREATE INDEX IF NOT EXISTS "idx_studio_ai_usage_provider_started"',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toMatch(/^--[\s\S]*BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA|INDEX)/iu);
  expect(sql).not.toContain("attemptCount");
});

test("Studio AI ledger reservation migration only adds a nullable non-negative column", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0115_studio_ai_usage_ledger_reserved_tokens",
  );
  expect(migration?.id).toBe("0115_studio_ai_usage_ledger_reserved_tokens");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'ADD COLUMN IF NOT EXISTS "reservedTokens" integer;',
    'CHECK ("reservedTokens" IS NULL OR "reservedTokens" >= 0) NOT VALID',
    'VALIDATE CONSTRAINT "studio_ai_usage_reserved_tokens_check"',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  // 빈 DB 부트스트랩은 같은 제약을 선언한 현재 Drizzle 스키마를 먼저 만든 뒤 마이그레이션을 다시 적용하므로, 없을 때만 더한다.
  expect(sql).toMatch(/IF NOT EXISTS \(\s*SELECT 1\s*FROM pg_constraint\s*WHERE conname = 'studio_ai_usage_reserved_tokens_check'\s*AND conrelid = 'studio_ai_usage_ledger'::regclass\s*\) THEN\s*ALTER TABLE "studio_ai_usage_ledger"\s*ADD CONSTRAINT "studio_ai_usage_reserved_tokens_check"/u);
  expect(sql).toMatch(/^--[\s\S]*BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/\bDROP\b/iu);
  expect(sql).not.toMatch(/NOT NULL|SET DEFAULT|\bDEFAULT\b/iu);
});

test("Studio AI image generation migration only widens the task check and adds a budget index", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0135_studio_ai_image_generation_ledger",
  );
  expect(migration?.id).toBe("0135_studio_ai_image_generation_ledger");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    "'assistant', 'composition', 'scenario', 'translation', 'dialogue', 'palette', 'image'",
    'DROP CONSTRAINT IF EXISTS "studio_ai_usage_task_check"',
    'VALIDATE CONSTRAINT "studio_ai_usage_task_check"',
    'CREATE INDEX IF NOT EXISTS "idx_studio_ai_usage_task_started"',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toMatch(/^--[\s\S]*BEGIN;[\s\S]*COMMIT;\s*$/u);
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA|INDEX|COLUMN)/iu);
  expect(sql).not.toMatch(/ADD COLUMN|SET DEFAULT|NOT NULL/iu);
});

test("creator community publishing migration separates immutable releases from discovery state", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0049_creator_community_publishing",
  );
  expect(migration?.id).toBe("0049_creator_community_publishing");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'CREATE TABLE IF NOT EXISTS public."creator_work_bookmark"',
    'CREATE TABLE IF NOT EXISTS public."creator_work_release"',
    'CREATE TABLE IF NOT EXISTS public."creator_work_publication"',
    'CREATE TABLE IF NOT EXISTS public."creator_portfolio_entry"',
    'CREATE TABLE IF NOT EXISTS public."creator_external_publication"',
    'CREATE TABLE IF NOT EXISTS public."creator_work_report"',
    'FOREIGN KEY ("workId", "releaseId")',
    'ON DELETE CASCADE',
    'creator_work_release_immutable_trigger',
    'creator_work_publication_lifecycle_check',
    'REVOKE ALL ON TABLE public."creator_work_bookmark" FROM PUBLIC',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).not.toMatch(/UPDATE[\s\S]*"manifest"\s*=/u);
});

test("community governance migration is additive and stores only invite hashes", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0058_community_cafe_governance",
  );
  expect(migration?.id).toBe("0058_community_cafe_governance");
  const sql = migration?.contents ?? "";
  for (const fragment of [
    "ADD COLUMN IF NOT EXISTS kind",
    "community_cafe_join_request",
    "community_cafe_invite",
    "community_cafe_ban",
    "community_cafe_moderation_log",
    '"codeHash" text NOT NULL UNIQUE',
    "uq_community_cafe_single_owner",
    "REVOKE ALL ON TABLE",
  ]) {
    expect(sql).toContain(fragment);
  }
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA|COLUMN)/iu);
  expect(sql).not.toMatch(/\bcode\s+text\b/iu);
});

test("community governance runtime ACL is bounded and capability checked", () => {
  const grant = buildCommunityCafeRuntimeAclSql("toonspectrum_runtime");
  const capability = buildCommunityCafeCapabilitySql("toonspectrum_runtime");
  for (const relation of [
    "community_cafe",
    "community_cafe_member",
    "community_cafe_join_request",
    "community_cafe_invite",
    "community_cafe_ban",
    "community_cafe_moderation_log",
  ]) {
    expect(grant).toContain(`public.${relation}`);
    expect(capability).toContain(relation);
  }
  expect(grant).toContain(
    "GRANT SELECT, INSERT, UPDATE ON TABLE public.community_cafe",
  );
  expect(grant).toContain(
    "GRANT SELECT, INSERT ON TABLE public.community_cafe_moderation_log",
  );
  expect(grant).not.toContain(
    "UPDATE, DELETE ON TABLE public.community_cafe_moderation_log",
  );
  expect(grant).not.toContain("TRUNCATE");
  expect(capability).toContain("community cafe runtime DML privileges are incomplete");
  expect(capability).toContain("community cafe runtime role has unexpected privileges");
  expect(capability).toContain("pg_catalog.aclexplode");
  expect(capability).toContain("privilege.grantee = 0");
  expect(capability).toContain("community cafe relations are exposed to PUBLIC");
});

test("community governance ACL rejects unsafe runtime role names", () => {
  for (const role of ["PUBLIC", "public", "runtime-role", 'runtime"role', ""]) {
    expect(() => buildCommunityCafeRuntimeAclSql(role)).toThrow(
      "explicit safe community runtime role",
    );
    expect(() => buildCommunityCafeCapabilitySql(role)).toThrow(
      "explicit safe community runtime role",
    );
  }
});

test("AI Comic Director migration provisions the complete durable workflow schema", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0052_studio_ai_comic_director",
  );
  expect(migration?.id).toBe("0052_studio_ai_comic_director");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'CREATE TABLE IF NOT EXISTS "studio_ai_comic_director_session"',
    'CREATE TABLE IF NOT EXISTS "studio_ai_visual_bible_revision"',
    'CREATE TABLE IF NOT EXISTS "studio_ai_comic_director_job"',
    'CREATE TABLE IF NOT EXISTS "studio_ai_comic_director_job_event"',
    'CREATE TABLE IF NOT EXISTS "studio_ai_comic_director_artifact"',
    'CREATE TABLE IF NOT EXISTS "studio_ai_comic_director_approval"',
    'uq_studio_ai_comic_job_event_sequence',
    'uq_studio_ai_comic_approval_revision_digest',
    'REVOKE ALL ON TABLE',
    'studio AI Comic Director relations are incomplete',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA)/iu);
});

test("community comments migration provisions threads, edit state, reactions, and bounded ACL", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0057_community_threaded_comments",
  );
  expect(migration?.id).toBe("0057_community_threaded_comments");
  const sql = migration?.contents ?? "";
  for (const requiredFragment of [
    'ADD COLUMN IF NOT EXISTS "parentId" text',
    'ADD COLUMN IF NOT EXISTS "deletedAt"',
    'ADD COLUMN IF NOT EXISTS "updatedAt"',
    'creator_work_comment_work_id_unique',
    'UNIQUE ("workId", "id")',
    'creator_work_comment_parent_fkey',
    'creator_promotion_comment_post_id_unique',
    'UNIQUE ("postId", "id")',
    'creator_promotion_comment_parent_fkey',
    'REFERENCES public."creator_work_comment" ("workId", "id")\n      ON DELETE CASCADE',
    'REFERENCES public."creator_promotion_comment" ("postId", "id")\n      ON DELETE CASCADE',
    'CREATE TABLE IF NOT EXISTS public."creator_work_comment_like"',
    'CREATE TABLE IF NOT EXISTS public."creator_promotion_comment_like"',
    'ON DELETE CASCADE',
    'REVOKE ALL ON TABLE',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA)/iu);

  const grant = buildCommunityCommentRuntimeAclSql("toonspectrum_runtime");
  expect(grant).toContain('public.creator_work_comment_like');
  expect(grant).toContain('public.creator_promotion_comment_like');
  expect(grant).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE');
  expect(grant).toContain('TO "toonspectrum_runtime"');
  const violation = buildCommunityCommentRuntimeAclViolationSql(
    "toonspectrum_runtime",
  );
  expect(violation).toContain("has_table_privilege");
  expect(violation).toContain("0::oid");
  expect(violation).not.toContain("'PUBLIC'");
});

test("member messaging migration provisions request-gated conversations", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0059_member_messaging",
  );
  expect(migration?.id).toBe("0059_member_messaging");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'CREATE TABLE IF NOT EXISTS public."member_message_thread"',
    'CREATE TABLE IF NOT EXISTS public."member_message_participant"',
    'CREATE TABLE IF NOT EXISTS public."member_message"',
    'CREATE TABLE IF NOT EXISTS public."member_message_block"',
    'CREATE TABLE IF NOT EXISTS public."member_message_preference"',
    'CREATE TABLE IF NOT EXISTS public."member_message_report"',
    'member_message_thread_pair_unique',
    'member_message_report_reporter_message_unique',
    'REVOKE ALL ON TABLE public."member_message_thread" FROM PUBLIC',
    'member messaging relations are incomplete',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(migration?.checksum).toBe(
    "a61d3478ce216bc700578854bc662c38020812f423253fe2d66273cb7e19fbbb",
  );
  expect(sql).not.toContain('INSERT INTO public."toonspectrum_schema_migration"');
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA)/iu);
});

test("member messaging cutover marker verifies and publishes readiness evidence", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0061_member_messaging_cutover_marker",
  );
  expect(migration?.id).toBe("0061_member_messaging_cutover_marker");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    "LOCK TABLE",
    'public."member_message_thread"',
    "member_message_thread_actor_check",
    "idx_member_message_report_status_created",
    "member messaging foreign keys are incomplete",
    "VALUES ('0059_member_messaging', statement_timestamp())",
    'ON CONFLICT ("id") DO NOTHING',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA)/iu);
});

test("member messaging runtime ACL grants bounded DML without PUBLIC access", () => {
  const grant = buildMessagingRuntimeAclSql("toonspectrum_runtime");
  const violation = buildMessagingRuntimeAclViolationSql("toonspectrum_runtime");

  for (const relation of [
    "member_message",
    "member_message_block",
    "member_message_participant",
    "member_message_preference",
    "member_message_report",
    "member_message_thread",
  ]) {
    expect(grant).toContain(`public.${relation}`);
    expect(violation).toContain(`public.${relation}`);
  }
  expect(grant).toContain("SELECT, INSERT, UPDATE, DELETE");
  expect(grant).toContain("FROM PUBLIC");
  expect(violation).toContain("TRUNCATE");
  expect(violation).toContain("0::oid");
  expect(violation).not.toContain("'PUBLIC'");
});

test("personal cloud runtime ACL grants only bounded credential DML", () => {
  const grant = buildPersonalCloudRuntimeAclSql("toonspectrum_runtime");
  const violation = buildPersonalCloudRuntimeAclViolationSql("toonspectrum_runtime");

  expect(grant).toContain("REVOKE ALL ON TABLE public.personal_cloud_connection FROM PUBLIC");
  expect(grant).toContain("SELECT, INSERT, UPDATE, DELETE");
  expect(grant).not.toContain("TRUNCATE");
  expect(violation).toContain("personal_cloud_connection");
  expect(violation).toContain("TRUNCATE");
  expect(violation).toContain("REFERENCES");
  expect(violation).toContain("TRIGGER");
  expect(violation).toContain("0::oid");
  expect(violation).not.toContain("'PUBLIC'");
});

test("creator storage location migration pins primaries and inventories verified replicas", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0048_creator_asset_storage_locations",
  );
  expect(migration?.id).toBe("0048_creator_asset_storage_locations");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'ADD COLUMN IF NOT EXISTS "providerId" text',
    "coalesce(\"providerId\", 'supabase')",
    "toonspectrum.private-object-storage.v2",
    "creator_asset_storage_object_provider_check",
    "CREATE TABLE IF NOT EXISTS public.creator_asset_storage_replica",
    "creator_asset_storage_replica_object_fkey",
    "creator_asset_storage_replica_path_unique",
    "creator_asset_storage_replica_validate_trigger",
    "storage replica cannot duplicate the primary provider",
    "storage replica metadata differs from the primary object",
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toContain("REVOKE ALL ON TABLE public.creator_asset_storage_replica FROM PUBLIC");
});

test("studio production migration persists private workflows and token-hashed review links", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0050_studio_production_workspace_review_links_personal_kit",
  );
  expect(migration?.id).toBe(
    "0050_studio_production_workspace_review_links_personal_kit",
  );
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'CREATE TABLE IF NOT EXISTS "creator_work_production_workspace"',
    'CREATE TABLE IF NOT EXISTS "creator_studio_personal_kit"',
    'CREATE TABLE IF NOT EXISTS "creator_work_review_link"',
    'CREATE TABLE IF NOT EXISTS "creator_work_review_feedback"',
    '"tokenHash" text NOT NULL UNIQUE',
    "creator_work_review_link_hash_check",
    "creator_work_review_feedback_anchor_check",
    'REFERENCES "creator_work"("id") ON DELETE CASCADE',
    'REVOKE ALL ON TABLE "creator_work_production_workspace" FROM PUBLIC',
    'REVOKE ALL ON TABLE "creator_studio_personal_kit" FROM PUBLIC',
    'REVOKE ALL ON TABLE "creator_work_review_link" FROM PUBLIC',
    'REVOKE ALL ON TABLE "creator_work_review_feedback" FROM PUBLIC',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).not.toContain('"token" text');
});

test("creator marketplace release migration backfills immutable SemVer order", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0030_creator_marketplace_immutable_releases",
  );
  expect(migration?.id).toBe("0030_creator_marketplace_immutable_releases");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'ADD COLUMN IF NOT EXISTS "releaseOrdinal" integer',
    'ADD COLUMN IF NOT EXISTS "delistedAt" timestamptz',
    "creator_marketplace_semver_compare",
    "creator_marketplace_resource_immutable_release",
    "pg_advisory_xact_lock",
    "equal-precedence release equivocation",
    'creator_marketplace_resource_publisher_package_ordinal_unique',
    'creator_marketplace_resource_publisher_package_precedence_uniq',
    'WHERE "hidden" = false AND "delistedAt" IS NULL',
    "0030_creator_marketplace_immutable_releases",
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).not.toMatch(/UPDATE[\s\S]*"manifest"\s*=/u);
});

test("creator marketplace moderation migration preserves evidence and separates visibility", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0031_creator_marketplace_moderation",
  );
  expect(migration?.id).toBe("0031_creator_marketplace_moderation");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'CREATE TABLE IF NOT EXISTS public."creator_marketplace_resource_report"',
    'CREATE TABLE IF NOT EXISTS public."creator_marketplace_resource_report_gate"',
    'UNIQUE ("resourceSnapshotId", "reporterKeyHash")',
    'octet_length("reporterKeyHash") = 32',
    "creator marketplace report evidence is immutable",
    "creator marketplace moderation decision is immutable",
    "creator marketplace owner delisting is monotonic",
    'NEW."semverContractVersion" IS DISTINCT FROM OLD."semverContractVersion"',
    "creator_marketplace_resource_lifecycle_update",
    "0031_creator_marketplace_moderation",
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toContain('NEW."delistedAt"');
  expect(sql).not.toMatch(/UPDATE[\s\S]*"manifest"\s*=/u);
});

test("creator marketplace lifecycle migration permits only a fresh non-moderated head relist", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0032_creator_marketplace_release_lifecycle",
  );
  expect(migration?.id).toBe(
    "0032_creator_marketplace_release_lifecycle",
  );
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'ALTER COLUMN "createdAt" TYPE timestamptz(3)',
    'ALTER COLUMN "updatedAt" TYPE timestamptz(3)',
    "creator_marketplace_resource_immutable_content",
    "creator_marketplace_resource_lifecycle_separation",
    "creator_marketplace_resource_relist_moderated",
    "creator_marketplace_resource_relist_non_head",
    "creator_marketplace_resource_lifecycle_timestamp_required",
    "creator_marketplace_resource_publish_moderated",
    "pg_advisory_xact_lock",
    "NEW.\"updatedAt\" <= OLD.\"updatedAt\"",
    "0032_creator_marketplace_release_lifecycle",
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).not.toMatch(/UPDATE[\s\S]*"manifest"\s*=/u);
});

test("creator marketplace package cutover guards withdrawal and confirmation availability", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0034_creator_marketplace_package_moderation",
  );
  expect(migration?.id).toBe("0034_creator_marketplace_package_moderation");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    "creator_marketplace_resource_delist_non_head",
    "creator_marketplace_resource_relist_non_head",
    "creator_marketplace_library_package_available",
    "creator marketplace library membership requires an active publisher",
    "creator marketplace library membership requires a listed package head",
    'ADD COLUMN "packageReportEpoch" integer',
    "creator_marketplace_resource_report_package_epoch_reporter_v3_unique",
    "new creator marketplace reports require package epoch evidence v3",
    'package_report_epoch IS DISTINCT FROM NEW."packageReportEpoch"',
    "exact_release_listed",
    "publisher_status IS DISTINCT FROM 'active'",
    'release."delistedAt" IS NULL',
    "ORDER BY account.\"id\"",
  ]) {
    expect(sql).toContain(requiredFragment);
  }
});

test("creator community migration aligns canonical runtime indexes and records readiness", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0029_creator_community_runtime_indexes",
  );
  expect(migration?.id).toBe("0029_creator_community_runtime_indexes");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'DROP INDEX IF EXISTS public."idx_creator_work_series_episode"',
    'DROP INDEX IF EXISTS public."idx_creator_work_challenge_created"',
    'CREATE INDEX "creator_work_series_idx"',
    'CREATE INDEX "creator_work_challenge_idx"',
    'CREATE INDEX "creator_series_user_idx"',
    "creator community runtime indexes are incomplete",
    "0029_creator_community_runtime_indexes",
    'INSERT INTO public."toonspectrum_schema_migration"',
  ]) {
    expect(sql).toContain(requiredFragment);
  }

  const drizzleSchema = readFileSync(
    new URL("../apps/api/src/platform/database/schema/creator.schema.ts", import.meta.url),
    "utf8",
  );
  for (const canonicalIndex of [
    'index("creator_work_series_idx").on(t.seriesId, t.episodeNo)',
    'index("creator_work_challenge_idx").on(t.challengeId)',
    'index("creator_series_user_idx").on(t.userId)',
  ]) {
    expect(drizzleSchema).toContain(canonicalIndex);
  }
  expect(drizzleSchema).not.toContain("idx_creator_work_series_episode");
  expect(drizzleSchema).not.toContain("idx_creator_work_challenge_created");
});

test("auth lifecycle migration owns schema repair and a durable readiness marker", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0025_auth_lifecycle_contract",
  );
  expect(migration?.id).toBe("0025_auth_lifecycle_contract");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    'ALTER TABLE "user"',
    'ALTER TABLE "account"',
    'CONSTRAINT "user_status_check"',
    'CONSTRAINT "user_session_version_check"',
    'CONSTRAINT "account_userId_user_id_fk"',
    'CREATE INDEX "idx_user_status_created"',
    'CREATE INDEX "idx_account_user"',
    "0025_auth_lifecycle_contract",
    'INSERT INTO "toonspectrum_schema_migration"',
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).toContain('ON DELETE CASCADE');
  expect(sql).not.toMatch(/GRANT\s+CREATE|ALTER\s+ROLE/u);

  // db/schema.ts 는 배럴이다 — user/account 테이블 선언은 schema/auth.schema.ts 가 소유한다.
  const drizzleSchema = readFileSync(
    new URL("../apps/api/src/platform/database/schema/auth.schema.ts", import.meta.url),
    "utf8",
  );
  expect(drizzleSchema).toContain(
    'index("idx_user_status_created").on(u.status, u.createdAt)',
  );
});

test("cloud-save intent migration widens and validates the existing room check", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0026_creator_draft_cloud_save_intent",
  );
  expect(migration?.id).toBe("0026_creator_draft_cloud_save_intent");
  const sql = migration?.contents ?? "";

  expect(sql).toContain(
    'DROP CONSTRAINT IF EXISTS "creator_draft_collaboration_room_provision_intent_check"',
  );
  expect(sql).toContain(
    "CHECK (\"provisionIntent\" IN ('share-link', 'invite-member', 'cloud-save'))",
  );
  expect(sql).toContain(
    'VALIDATE CONSTRAINT "creator_draft_collaboration_room_provision_intent_check"',
  );
  expect(sql).toContain("0026_creator_draft_cloud_save_intent");
  expect(sql).toContain('INSERT INTO "toonspectrum_schema_migration"');
});

test("atomic publication migration records an exact revision and final-status receipt", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0027_creator_draft_atomic_publication"
  );
  expect(migration?.id).toBe("0027_creator_draft_atomic_publication");
  const sql = migration?.contents ?? "";

  expect(sql).toContain('ADD COLUMN IF NOT EXISTS "promotionExpectedWorkRevision" integer');
  expect(sql).toContain('ADD COLUMN IF NOT EXISTS "promotionFinalStatus" text');
  expect(sql).toContain("'draft', 'published'");
  expect(sql).toContain(
    'VALIDATE CONSTRAINT "creator_draft_collaboration_room_state_check"',
  );
  expect(sql).toContain("0027_creator_draft_atomic_publication");
  expect(sql).toContain('INSERT INTO "toonspectrum_schema_migration"');
  expect(sql).not.toMatch(/UPDATE\s+"creator_draft_collaboration_room"/u);
});

test("manifest sequence continuity rejects a missing middle number", () => {
  expect(() =>
    validateMigrationSequenceContinuity([
      { id: "0001_first", sequence: 1 },
      { id: "0003_gap", sequence: 3 },
    ]),
  ).toThrow(/expected 0002 but found 0003/u);
});

const publishedReserved0179Anchors = [
  { sequence: 178, id: "0178_creator_asset_contract_transition_integrity", checksum: "f0f2ab776711ea4342920bfd164088951035ea9ad68fb8421f72b1425fe2342e" },
  { sequence: 180, id: "0180_cuts_clip_reaction", checksum: "d3ad80b4955a66b6fc7b494674cf653c7b9bcb2122269213b006cbad7d0f6e7d" },
  { sequence: 181, id: "0181_studio_story_conti_document", checksum: "729611d08fe9cd9de9f65c3e50802508e5badbace00a8aa62af5a34901dc40e4" },
  { sequence: 182, id: "0182_user_age_confirmation", checksum: "bd6c611810e3c57b6766e2fa4c7f4402dc6444c701198864cd47369167199bc1" },
];

function reserved0179Fixture() {
  return [
    ...Array.from({ length: 177 }, (_, index) => ({
      sequence: index + 1, id: String(index + 1).padStart(4, "0") + "_fixture", checksum: "fixture",
    })),
    ...publishedReserved0179Anchors.map((entry) => ({ ...entry })),
  ];
}

test("0179 예약은 공개된 네 SQL의 ID와 체크섬이 정확한 현재 정본에만 적용한다", () => {
  const manifest = loadMigrationManifest();
  expect(manifest.filter(({ sequence }) => sequence >= 178 && sequence <= 182)
    .map(({ id, sequence, checksum }) => ({ id, sequence, checksum }))).toEqual(publishedReserved0179Anchors);
  expect(manifest.some(({ sequence }) => sequence === 179)).toBe(false);
  const fixture = reserved0179Fixture();
  expect(validateMigrationSequenceContinuity(fixture)).toBe(fixture);
  const historical = fixture.slice(0, 178);
  expect(validateMigrationSequenceContinuity(historical)).toBe(historical);
  const future = [...fixture, { sequence: 183, id: "0183_future", checksum: "fixture" }];
  expect(validateMigrationSequenceContinuity(future)).toBe(future);
});

test("0179 이외 번호 누락·중복·역순 또는 예약 번호 삽입은 계속 거절한다", () => {
  for (const sequence of [2, 177, 178, 180, 181, 182]) {
    const invalid = reserved0179Fixture().filter((entry) => entry.sequence !== sequence);
    expect(() => validateMigrationSequenceContinuity(invalid)).toThrow();
  }
  const inserted = reserved0179Fixture();
  inserted.splice(178, 0, { sequence: 179, id: "0179_not_a_migration", checksum: "fixture" });
  expect(() => validateMigrationSequenceContinuity(inserted)).toThrow();
  const duplicated = reserved0179Fixture();
  duplicated.splice(179, 0, { ...duplicated[178] });
  expect(() => validateMigrationSequenceContinuity(duplicated)).toThrow();
  const reversed = reserved0179Fixture();
  [reversed[179], reversed[180]] = [reversed[180], reversed[179]];
  expect(() => validateMigrationSequenceContinuity(reversed)).toThrow();
  const futureGap = [...reserved0179Fixture(), { sequence: 184, id: "0184_gap", checksum: "fixture" }];
  expect(() => validateMigrationSequenceContinuity(futureGap)).toThrow(/expected 0183 but found 0184/u);
});

test("0179 예약의 공개 이력 앵커 ID·체크섬이 하나라도 다르면 거절한다", () => {
  for (const sequence of [178, 180, 181, 182]) {
    for (const field of ["id", "checksum"]) {
      const fixture = reserved0179Fixture();
      fixture.find((entry) => entry.sequence === sequence)[field] = "different";
      expect(() => validateMigrationSequenceContinuity(fixture)).toThrow();
    }
  }
});

test("runtime database role is explicit and identifier-safe", () => {
  expect(validateRuntimeDatabaseRole("toonspectrum_runtime")).toBe(
    "toonspectrum_runtime",
  );
  for (const invalidRole of [undefined, "", "RuntimeRole", "role-with-dash"]) {
    expect(() => validateRuntimeDatabaseRole(invalidRole)).toThrow(
      /explicit lowercase PostgreSQL role/u,
    );
  }
});

test("auth runtime ACL is normalized to the exact DML contract", () => {
  const sql = buildAuthRuntimeAclSql("toonspectrum_runtime");
  const violation = buildAuthRuntimeAclViolationSql("toonspectrum_runtime");

  expect(sql).toContain('public."user",\n  public.account,\n  public.account_merge\nFROM PUBLIC;');
  expect(sql).toContain('public."user",\n  public.account,\n  public.account_merge\nFROM "toonspectrum_runtime";');
  expect(sql).toContain(
    'GRANT SELECT, INSERT, UPDATE, DELETE\n  ON TABLE public."user", public.account',
  );
  expect(sql).toContain(
    "GRANT SELECT, INSERT\n  ON TABLE public.account_merge",
  );
  expect(sql).toContain(
    'GRANT UPDATE ("targetUserId", status, "completedAt", summary)\n  ON TABLE public.account_merge',
  );
  expect(sql).not.toMatch(/GRANT[^;]*(?:TRUNCATE|REFERENCES|TRIGGER)/u);
  expect(violation).toContain("'public.account_merge'");
  expect(violation).toContain("'SELECT, INSERT'");
  expect(violation).toContain("'targetUserId', 'status', 'completedAt', 'summary'");
  expect(violation).toContain("'id', 'sourceUserId', 'tokenHash', 'expiresAt', 'createdAt'");
  expect(violation).toContain("'SELECT, INSERT, UPDATE, DELETE'");
  for (const elevatedPrivilege of ["TRUNCATE", "REFERENCES", "TRIGGER"]) {
    expect(violation).toContain(`'${elevatedPrivilege}'`);
  }
});

test("traffic analytics runtime ACL is private and least-privilege", () => {
  const sql = buildTrafficAnalyticsRuntimeAclSql("toonspectrum_runtime");
  const violation = buildTrafficAnalyticsRuntimeAclViolationSql(
    "toonspectrum_runtime",
  );

  for (const relation of [
    "public.traffic_page_view",
    "public.traffic_session",
    "public.traffic_share_event",
    "public.traffic_web_vital",
  ]) {
    expect(sql).toContain(relation);
  }
  expect(sql).toContain("FROM PUBLIC;");
  expect(sql).toContain('FROM "toonspectrum_runtime";');
  expect(sql).toContain(
    "GRANT SELECT, INSERT, DELETE\n  ON TABLE public.traffic_page_view, public.traffic_share_event, public.traffic_web_vital",
  );
  expect(sql).toContain(
    "GRANT SELECT, INSERT, UPDATE, DELETE\n  ON TABLE public.traffic_session",
  );
  expect(sql).not.toMatch(/GRANT[^;]*(?:TRUNCATE|REFERENCES|TRIGGER)/u);
  for (const relation of [
    "public.traffic_page_view",
    "public.traffic_session",
    "public.traffic_share_event",
    "public.traffic_web_vital",
  ]) {
    expect(violation).toContain(`'${relation}'`);
  }
  expect(violation).toContain("'SELECT, INSERT, UPDATE, DELETE'");
  expect(violation).toContain("'TRUNCATE', 'REFERENCES', 'TRIGGER'");
});

test("creator role workspace runtime ACL is revision-bounded and private", () => {
  const sql = buildCreatorRoleWorkspaceRuntimeAclSql("toonspectrum_runtime");
  const violation = buildCreatorRoleWorkspaceRuntimeAclViolationSql(
    "toonspectrum_runtime",
  );

  expect(sql).toContain("DO $creator_role_workspace_acl$");
  expect(sql).toContain(
    "REVOKE ALL ON TABLE public.creator_role_workspace_preference FROM PUBLIC;",
  );
  expect(sql).toContain(
    'REVOKE ALL ON TABLE public.creator_role_workspace_preference FROM "toonspectrum_runtime";',
  );
  expect(sql).toContain(
    "GRANT SELECT, INSERT\n  ON TABLE public.creator_role_workspace_preference",
  );
  expect(sql).toContain(
    'GRANT UPDATE ("revision", "document", "updatedAt")',
  );
  expect(sql).not.toMatch(/GRANT[^;]*(?:DELETE|TRUNCATE|REFERENCES|TRIGGER)/u);
  for (const mutableColumn of ["revision", "document", "updatedAt"]) {
    expect(violation).toContain(`'${mutableColumn}'`);
  }
  expect(sql).not.toContain('GRANT UPDATE ("userId"');
  expect(sql).not.toContain('GRANT UPDATE ("projectKey"');
  expect(sql).not.toContain('GRANT UPDATE ("createdAt"');
});

test("creator object storage runtime ACL is least-privilege and preserves immutable identity", () => {
  const sql = buildCreatorAssetObjectStorageRuntimeAclSql(
    "toonspectrum_runtime",
  );

  expect(sql).toContain(
    'REVOKE ALL ON TABLE\n  public.creator_asset_storage_object,',
  );
  expect(sql).toContain(
    'public.creator_work_asset_storage_reference,\n  public.creator_work_publication_media\nFROM PUBLIC;',
  );
  expect(sql).toContain(
    'GRANT SELECT\n  ON TABLE public.creator_asset_storage_object',
  );
  expect(sql).toContain(
    'GRANT INSERT (\n  "purpose",\n  "digest",\n  "contractVersion",',
  );
  expect(sql).toContain(
    'GRANT UPDATE ("state", "deleteToken", "updatedAt", "deletedAt")',
  );
  expect(sql).toContain(
    'GRANT SELECT, DELETE\n  ON TABLE public.creator_work_asset_storage_reference',
  );
  expect(sql).toContain(
    'GRANT INSERT (\n  "workId",\n  "purpose",\n  "referenceId",',
  );
  expect(sql).toContain(
    'GRANT UPDATE ("state", "deleteToken", "updatedAt")',
  );
  expect(sql).toContain(
    'GRANT SELECT\n  ON TABLE public.creator_work_publication_media',
  );
  expect(sql).toContain(
    'GRANT INSERT (\n  "workId",\n  "slot",\n  "pageIndex",\n  "purpose",\n  "objectDigest",\n  "mediaType",',
  );
  expect(sql).not.toMatch(/GRANT[^;]*UPDATE\s+ON TABLE/u);
  expect(sql).not.toMatch(/GRANT[^;(]*INSERT\s+ON TABLE/u);
  for (const immutableColumn of [
    "purpose",
    "digest",
    "providerId",
    "objectPath",
    "byteLength",
    "contentType",
    "workId",
    "referenceId",
    "objectDigest",
    "sourceAssetId",
    "slot",
    "pageIndex",
    "mediaType",
  ]) {
    expect(sql).not.toContain(`UPDATE ("${immutableColumn}"`);
  }
});

test("creator object-storage grants and verification share one exact SQL contract", () => {
  const violation = buildCreatorAssetObjectStorageRuntimeAclViolationSql(
    "toonspectrum_runtime",
  );
  for (const requiredColumn of [
    "contractVersion",
    "providerId",
    "objectPath",
    "byteLength",
    "contentType",
    "deleteToken",
    "deletedAt",
    "objectDigest",
    "sourceAssetId",
    "slot",
    "pageIndex",
    "mediaType",
    "createdBy",
  ]) {
    expect(violation).toContain(`'${requiredColumn}'`);
  }
  expect(violation).toContain("has_column_privilege");
  expect(violation).toContain("has_table_privilege");
  expect(violation).toContain("'toonspectrum_runtime'");
});

test("Studio ProjectGraph runtime ACL keeps immutable evidence append-only", () => {
  const sql = buildStudioProjectGraphRuntimeAclSql("toonspectrum_runtime");
  const violation = buildStudioProjectGraphRuntimeAclViolationSql(
    "toonspectrum_runtime",
  );

  expect(sql).toContain("DO $studio_project_graph_acl$");
  expect(sql).toContain("public.studio_project_graph");
  expect(sql).toContain("public.studio_revision");
  expect(sql).toContain("public.studio_external_file_binding");
  expect(sql).toContain("public.studio_capability_ledger");
  expect(sql).toContain(
    'GRANT UPDATE ("headRevisionId", "approvedRevisionId", "updatedAt")',
  );
  expect(sql).toContain(
    'GRANT UPDATE ("approvedBy", "approvedAt")',
  );
  expect(sql).toContain(
    'GRANT UPDATE ("displayPath", "syncMode", "remoteVersion", "remoteEtag", "contentHash", "lastSyncedRevisionId", "lastSyncedAt", "updatedAt")',
  );
  expect(sql).not.toMatch(/GRANT UPDATE \([^)]*rootGraphHash/u);
  expect(sql).not.toMatch(/GRANT UPDATE \([^)]*operation/u);
  expect(sql).not.toMatch(/GRANT UPDATE[^;]*studio_review_reviewer/u);
  expect(sql).not.toContain('GRANT UPDATE ("decision", "decidedAt")');
  expect(sql).not.toMatch(/GRANT INSERT[^;]*studio_capability_ledger/u);
  expect(sql).not.toContain(
    'GRANT UPDATE ("decision", "decidedAt")\n  ON TABLE public.studio_review_reviewer',
  );
  expect(sql).toContain(
    'GRANT UPDATE ("status", "resolutionRevisionId", "resolvedBy", "updatedAt")\n  ON TABLE public.studio_review_comment',
  );

  for (const relation of [
    "studio_project_graph",
    "studio_artifact",
    "studio_revision",
    "studio_operation",
    "studio_compatibility_report",
    "studio_external_file_binding",
    "studio_review",
    "studio_review_reviewer",
    "studio_review_policy",
    "studio_review_policy_event",
    "studio_capability_ledger",
  ]) {
    expect(violation).toContain(`'${relation}'`);
  }
  for (const privilege of [
    "SELECT WITH GRANT OPTION",
    "INSERT WITH GRANT OPTION",
    "UPDATE WITH GRANT OPTION",
    "DELETE WITH GRANT OPTION",
    "TRUNCATE WITH GRANT OPTION",
    "REFERENCES WITH GRANT OPTION",
    "TRIGGER WITH GRANT OPTION",
  ]) {
    expect(violation).toContain(`'${privilege}'`);
  }
});

test("Studio production runtime ACL is exact and append-only where required", () => {
  const sql = buildStudioProductionRuntimeAclSql("toonspectrum_runtime");
  const violation = buildStudioProductionRuntimeAclViolationSql(
    "toonspectrum_runtime",
  );

  expect(sql).toContain("DO $studio_production_acl$");
  expect(sql).toContain(
    "REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM %I",
  );
  expect(sql).toContain(
    "REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM PUBLIC",
  );
  expect(sql).toContain(
    "GRANT SELECT, INSERT\n  ON TABLE\n    public.creator_work_production_workspace,",
  );
  expect(sql).toContain(
    'GRANT UPDATE ("revision", "document", "updatedBy", "updatedAt")',
  );
  expect(sql).toContain(
    'GRANT UPDATE ("revision", "document", "updatedAt")',
  );
  expect(sql).toContain('GRANT UPDATE ("revokedAt", "updatedAt")');
  expect(sql).not.toMatch(
    /GRANT[^;]*UPDATE[^;]*creator_work_review_feedback/u,
  );
  expect(sql).not.toMatch(/GRANT[^;]*DELETE/u);

  for (const relation of [
    "creator_work_production_workspace",
    "creator_studio_personal_kit",
    "creator_work_review_link",
    "creator_work_review_feedback",
  ]) {
    expect(violation).toContain(`'${relation}'`);
  }  for (const mutableColumn of [
    "updatedBy",
    "revision",
    "document",
    "revokedAt",
    "updatedAt",
  ]) {
    expect(violation).toContain(`'${mutableColumn}'`);
  }
  for (const privilege of [
    "SELECT",
    "INSERT",
    "UPDATE",
    "DELETE",
    "TRUNCATE",
    "REFERENCES",
    "TRIGGER",
  ]) {
    expect(violation).toContain(`'${privilege}'`);
  }
  expect(violation).toContain("WITH GRANT OPTION");
  expect(violation).toContain("has_any_column_privilege");
  expect(violation).toContain("0::oid");

  const runner = readFileSync(
    new URL("./run-production-database-migrations.mjs", import.meta.url),
    "utf8",
  );
  expect(runner).toContain(
    "buildStudioProductionRuntimeAclSql(runtimeDatabaseRole)",
  );
});

test("creator marketplace runtime ACL is normalized to the repository contract", () => {
  const sql = buildCreatorMarketplaceRuntimeAclSql("toonspectrum_runtime");
  const violation = buildCreatorMarketplaceRuntimeAclViolationSql(
    "toonspectrum_runtime",
  );

  expect(sql).toContain(
    "REVOKE ALL ON TABLE\n  public.creator_marketplace_resource,\n  public.creator_marketplace_library_item,\n  public.creator_marketplace_package_moderation,\n  public.creator_marketplace_package_moderation_decision,\n  public.creator_marketplace_publish_gate,",
  );
  expect(sql).toContain("DO $creator_marketplace_acl$");
  expect(sql).toContain("REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM %I");
  expect(sql).toContain("REVOKE ALL PRIVILEGES (%s) ON TABLE public.%I FROM PUBLIC");
  expect(sql).toContain(
    "GRANT SELECT, INSERT\n  ON TABLE public.creator_marketplace_resource",
  );
  expect(sql).toContain(
    'GRANT UPDATE ("delistedAt", "updatedAt")\n  ON TABLE public.creator_marketplace_resource',
  );
  expect(sql).not.toMatch(/GRANT UPDATE \([^)]*"hidden"/u);
  expect(sql).toContain(
    "GRANT SELECT, INSERT\n  ON TABLE public.creator_marketplace_library_item",
  );
  expect(sql).toContain('"lastConfirmedReleaseOrdinal"');
  expect(sql).toContain(
    "GRANT SELECT, INSERT\n  ON TABLE public.creator_marketplace_package_moderation",
  );
  expect(sql).toContain('"currentDecisionId"');
  expect(sql).toContain(
    "GRANT SELECT, INSERT\n  ON TABLE public.creator_marketplace_package_moderation_decision",
  );
  expect(sql).not.toMatch(
    /GRANT[^;]*DELETE[^;]*creator_marketplace_library_item/u,
  );
  expect(sql).not.toContain(
    "GRANT SELECT, INSERT, DELETE\n  ON TABLE public.creator_marketplace_resource",
  );
  expect(sql).not.toMatch(
    /GRANT SELECT, INSERT, UPDATE, DELETE\n {2}ON TABLE public\.creator_marketplace_resource\n/u,
  );
  expect(sql).toContain(
    "GRANT SELECT, INSERT, UPDATE, DELETE\n  ON TABLE public.creator_marketplace_publish_gate",
  );
  expect(sql).toContain(
    "GRANT SELECT, INSERT\n  ON TABLE public.creator_marketplace_resource_report",
  );
  expect(sql).toContain(
    'GRANT UPDATE ("status", "resolutionNote", "reviewedBy", "reviewedAt")',
  );
  expect(sql).toContain(
    "GRANT SELECT, INSERT, UPDATE, DELETE\n  ON TABLE public.creator_marketplace_resource_report_gate",
  );
  expect(sql).toContain('FROM "toonspectrum_runtime";');
  for (const privilege of [
    "SELECT",
    "INSERT",
    "UPDATE",
    "DELETE",
    "TRUNCATE",
    "REFERENCES",
    "TRIGGER",
  ]) {
    expect(violation).toContain(`'${privilege}'`);
  }
  expect(violation).toContain("public.creator_marketplace_resource");
  expect(violation).toContain("public.creator_marketplace_library_item");
  expect(violation).toContain("public.creator_marketplace_package_moderation");
  expect(violation).toContain(
    "public.creator_marketplace_package_moderation_decision",
  );
  expect(violation).toContain("public.creator_marketplace_publish_gate");
  expect(violation).toContain("public.creator_marketplace_resource_report");
  expect(violation).toContain("public.creator_marketplace_resource_report_gate");
  expect(violation).toContain("immutable_attribute");
  expect(violation).toContain("'hidden'");
  expect(violation).toContain("'delistedAt'");
  expect(violation).toContain("'updatedAt'");
  expect(violation).toContain("'toonspectrum_runtime'");
  expect(violation).toContain("has_any_column_privilege");
  expect(violation).toContain("WITH GRANT OPTION");
  expect(violation).toContain("0::oid");
  expect(violation).toContain("public_column_privilege");
  expect(violation).toContain("public_table_privilege");

  const runner = readFileSync(
    new URL("./run-production-database-migrations.mjs", import.meta.url),
    "utf8",
  );
  expect(runner).toContain(
    "buildCreatorMarketplaceRuntimeAclSql(runtimeDatabaseRole)",
  );
});

test("membership runtime ACL is private and keeps ledgers append-only", () => {
  const sql = buildMembershipRuntimeAclSql("toonspectrum_runtime");
  const violation = buildMembershipRuntimeAclViolationSql(
    "toonspectrum_runtime",
  );
  expect(sql).toContain(
    "REVOKE ALL ON SEQUENCE public.membership_policy_change_revision_seq FROM PUBLIC",
  );
  expect(sql).toContain(
    "GRANT SELECT ON TABLE",
  );
  expect(sql).toContain(
    "GRANT UPDATE (\"availableAmount\", \"reservedAmount\", \"lifetimeGranted\", \"lifetimeSpent\", \"updatedAt\")",
  );
  expect(sql).not.toMatch(
    /GRANT UPDATE[^;]*wallet_ledger_entry/u,
  );
  expect(sql).not.toMatch(
    /GRANT (?:UPDATE|DELETE)[^;]*membership_policy_change/u,
  );
  expect(violation).toContain("membership_policy_change_revision_seq");
  expect(violation).toContain("WITH GRANT OPTION");
  expect(violation).toContain("0::oid");

  const runner = readFileSync(
    new URL("./run-production-database-migrations.mjs", import.meta.url),
    "utf8",
  );
  expect(runner).toContain(
    "buildMembershipRuntimeAclSql(runtimeDatabaseRole)",
  );
});

test("runtime role boundary rejects membership, DDL and ownership capabilities", () => {
  const sql = buildRuntimeDatabaseRoleBoundaryStateSql(
    "toonspectrum_runtime",
  );
  for (const boundary of [
    "runtime-has-memberships",
    "runtime-owns-database",
    "runtime-can-create-database-objects",
    "runtime-can-create-public-objects",
    "runtime-owns-public-relation",
    "runtime-owns-extension",
  ]) {
    expect(sql).toContain(boundary);
  }
  expect(sql).toContain("pg_catalog.pg_has_role");
  expect(sql).toContain("pg_catalog.has_database_privilege");
  expect(sql).toContain("pg_catalog.has_schema_privilege");
  expect(sql).toContain("OR NOT rolcanlogin");

  const bootstrapGatedSql = buildRuntimeDatabaseRoleBoundaryStateSql(
    "toonspectrum_runtime",
    { requireLogin: false },
  );
  expect(bootstrapGatedSql).not.toContain("OR NOT rolcanlogin");
  expect(bootstrapGatedSql).toContain("runtime-has-memberships");
  expect(() =>
    buildRuntimeDatabaseRoleBoundaryStateSql("toonspectrum_runtime", {
      requireLogin: "sometimes",
    }),
  ).toThrow(/login boundary mode/u);
});

test("runtime cutover ledger ACL is exact, read-only and private", () => {
  const normalization = buildRuntimeCutoverLedgerAclSql(
    "toonspectrum_runtime",
  );
  expect(normalization).toContain(
    "REVOKE ALL ON TABLE public.toonspectrum_schema_migration FROM PUBLIC",
  );
  expect(normalization).toContain(
    'REVOKE ALL ON TABLE public.toonspectrum_schema_migration FROM "toonspectrum_runtime"',
  );
  expect(normalization).toContain(
    'GRANT SELECT ("id") ON TABLE public.toonspectrum_schema_migration TO "toonspectrum_runtime"',
  );

  const violation = buildRuntimeCutoverLedgerAclViolationSql(
    "toonspectrum_runtime",
  );
  expect(violation).toContain("public.toonspectrum_schema_migration");
  expect(violation).toContain("'SELECT WITH GRANT OPTION'");
  expect(violation).toContain("'appliedAt'");
  expect(violation).toContain("has_column_privilege");
  expect(violation).toContain("has_any_column_privilege");
  expect(violation).toContain("0::oid");
  for (const privilege of [
    "INSERT",
    "UPDATE",
    "DELETE",
    "TRUNCATE",
    "REFERENCES",
    "TRIGGER",
  ]) {
    expect(violation).toContain(`'${privilege}'`);
  }

  const runner = readFileSync(
    new URL("./run-production-database-migrations.mjs", import.meta.url),
    "utf8",
  );
  expect(runner).toContain(
    "buildRuntimeCutoverLedgerAclSql(runtimeDatabaseRole)",
  );
});

test("migration ledger ACL revokes PUBLIC and runtime access and verifies effective denial", () => {
  const normalization = buildMigrationLedgerRuntimeAclSql(
    "toonspectrum_runtime",
  );
  expect(normalization).toContain(
    "REVOKE ALL ON SCHEMA toonspectrum_ops FROM PUBLIC",
  );
  expect(normalization).toContain(
    "REVOKE ALL ON ALL TABLES IN SCHEMA toonspectrum_ops FROM PUBLIC",
  );
  expect(normalization).toContain("FROM %I");

  const violation = buildMigrationLedgerRuntimeAclViolationSql(
    "toonspectrum_runtime",
  );
  expect(violation).toContain("toonspectrum_ops.deployment_migration");
  expect(violation).toContain("toonspectrum_ops.deployment_migration_lock");
  for (const privilege of [
    "SELECT",
    "INSERT",
    "UPDATE",
    "DELETE",
    "TRUNCATE",
    "REFERENCES",
    "TRIGGER",
  ]) {
    expect(violation).toContain(`'${privilege}'`);
  }
});

test("historical adoption requires structural evidence through 0019", () => {
  const sql = buildHistoricalAdoptionVerificationSql();
  for (const requiredFragment of [
    "0017_creator_work_live_lock_revision",
    "creator_work_live_lock_revision_check",
    "creator_work_team_comment_mutation_operation_check",
    "studio_ai_request_gate_lease_state_check",
    "studio_ai_request_receipt_status_check",
    "idx_studio_ai_request_receipt_expires",
    "cannot adopt through 0019",
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).not.toContain("creator_marketplace_resource");
});

test("historical adoption and post-baseline relations exactly partition runtime readiness", () => {
  expect(POST_BASELINE_RELATIONS).toEqual(EXPECTED_POST_BASELINE_RELATIONS);
  const readinessSource = readFileSync(
    new URL(
      "../apps/api/src/modules/health/health-readiness-inventory.ts",
      import.meta.url,
    ),
    "utf8",
  );
  const readinessDeclaration =
    /export const REQUIRED_DATABASE_RELATIONS = \[([\s\S]*?)\] as const/u.exec(
      readinessSource,
    );
  expect(readinessDeclaration).not.toBeNull();
  const requiredRelations = [
    ...readinessDeclaration[1].matchAll(/"([^"]+)"/gu),
  ].map((match) => match[1]);

  const historicalSql = buildHistoricalAdoptionVerificationSql();
  const historicalRequirementArray =
    /FROM unnest\(ARRAY\[([\s\S]*?)\]::text\[\]\) AS required_relation/u.exec(
      historicalSql,
    );
  expect(historicalRequirementArray).not.toBeNull();
  const historicalRelations = [
    ...historicalRequirementArray[1].matchAll(/'([^']+)'/gu),
  ].map((match) => match[1]);

  expect(historicalRelations).toEqual(
    requiredRelations.filter(
      (relation) => !POST_BASELINE_RELATIONS.includes(relation),
    ),
  );
  expect([...historicalRelations, ...POST_BASELINE_RELATIONS].toSorted()).toEqual(
    requiredRelations.toSorted(),
  );
  expect(new Set(requiredRelations).size).toBe(requiredRelations.length);
});

test("an exact applied checksum is skipped", () => {
  const migration = {
    id: "0023_production_migration_ledger",
    sequence: 23,
    checksum: "a".repeat(64),
  };
  expect(
    decideMigrationAction({
      migration,
      ledgerEntry: {
        id: migration.id,
        checksum: migration.checksum,
        state: "applied",
        provenance: "bootstrap",
      },
      mode: "apply",
      adoptionMarkerPresent: true,
    }),
  ).toBe("skip");
});

test("historical missing ledger entries fail closed in normal apply mode", () => {
  expect(
    () =>
      decideMigrationAction({
        migration: {
          id: "0019_studio_ai_request_receipt",
          sequence: 19,
          checksum: "b".repeat(64),
        },
        ledgerEntry: undefined,
        mode: "apply",
        adoptionMarkerPresent: true,
      }),
  ).toThrow(/no adopted ledger record/u);
});

test("adoption marks reviewed historical rows without treating them as executable", () => {
  expect(
    decideMigrationAction({
      migration: {
        id: "0019_studio_ai_request_receipt",
        sequence: 19,
        checksum: "b".repeat(64),
      },
      ledgerEntry: undefined,
      mode: "adopt",
      adoptionMarkerPresent: false,
    }),
  ).toBe("adopt");
});

test("a future missing migration is pending after historical adoption", () => {
  expect(
    decideMigrationAction({
      migration: {
        id: "0026_future_contract",
        sequence: 26,
        checksum: "c".repeat(64),
      },
      ledgerEntry: undefined,
      mode: "apply",
      adoptionMarkerPresent: true,
    }),
  ).toBe("apply");
});

test("an interrupted migration requires explicit repair", () => {
  const migration = {
    id: "0022_creator_marketplace_distributed_gate_search",
    sequence: 22,
    checksum: "d".repeat(64),
  };
  expect(
    () =>
      decideMigrationAction({
        migration,
        ledgerEntry: {
          id: migration.id,
          checksum: migration.checksum,
          state: "applying",
          provenance: "executed",
        },
        mode: "apply",
        adoptionMarkerPresent: true,
      }),
  ).toThrow(/explicit repair/u);
  expect(
    decideMigrationAction({
      migration,
      ledgerEntry: {
        id: migration.id,
        checksum: migration.checksum,
        state: "failed",
        provenance: "executed",
      },
      mode: "repair",
      adoptionMarkerPresent: false,
    }),
  ).toBe("repair");
});

test("repair never creates a missing historical or pending ledger row", () => {
  for (const migration of [
    {
      id: "0019_studio_ai_request_receipt",
      sequence: 19,
      checksum: "e".repeat(64),
    },
    {
      id: "0026_future_contract",
      sequence: 26,
      checksum: "f".repeat(64),
    },
  ]) {
    expect(() =>
      decideMigrationAction({
        migration,
        ledgerEntry: undefined,
        mode: "repair",
        adoptionMarkerPresent: true,
      }),
    ).toThrow(/Repair cannot create missing migration/u);
  }
});

test("repair lock takeover is an owner-token CAS with a stale-age fence", () => {
  const ownerToken = "9".repeat(64);
  const sql = buildRepairLockTakeoverSql(ownerToken);
  expect(sql).toContain(`'${ownerToken}'`);
  expect(sql).toContain("current_lock.\"acquiredAt\" <=");
  expect(sql).toContain("interval '60 minutes'");
  expect(sql).toContain("'owner-mismatch'");
  expect(sql).toContain("'token-required'");
  expect(sql).not.toMatch(/DELETE FROM[^]*WHERE lock\."singleton" = true;\s*$/u);
});

test("editing an already adopted migration is always rejected", () => {
  expect(
    () =>
      decideMigrationAction({
        migration: {
          id: "0013_creator_asset_marketplace",
          sequence: 13,
          checksum: "1".repeat(64),
        },
        ledgerEntry: {
          id: "0013_creator_asset_marketplace",
          checksum: "2".repeat(64),
          state: "applied",
          provenance: "adopted",
        },
        mode: "repair",
        adoptionMarkerPresent: true,
      }),
  ).toThrow(/checksum drift/u);
});

test("an exact checksum with the wrong provenance is rejected", () => {
  const migration = {
    id: "0023_production_migration_ledger",
    sequence: 23,
    checksum: "3".repeat(64),
  };
  expect(() =>
    decideMigrationAction({
      migration,
      ledgerEntry: {
        id: migration.id,
        checksum: migration.checksum,
        state: "applied",
        provenance: "executed",
      },
      mode: "apply",
      adoptionMarkerPresent: true,
    }),
  ).toThrow(/provenance drift/u);
});


test("personal cloud migration persists only encrypted account credentials", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0051_personal_cloud_connections",
  );
  expect(migration?.id).toBe("0051_personal_cloud_connections");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    "CREATE TABLE IF NOT EXISTS public.personal_cloud_connection",
    'PRIMARY KEY ("userId", "provider")',
    "personal_cloud_connection_user_fkey",
    "personal_cloud_connection_provider_check",
    '"encryptedAccessToken" text NOT NULL',
    '"encryptedRefreshToken" text NOT NULL',
    "idx_personal_cloud_connection_updated",
    "REVOKE ALL ON TABLE public.personal_cloud_connection FROM PUBLIC",
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).not.toMatch(/\b(?:access|refresh)_token\b/iu);
});

test("personal cloud cutover marker is a forward-only verified repair", () => {
  const migration = loadMigrationManifest().find(
    ({ id }) => id === "0055_personal_cloud_cutover_marker",
  );
  expect(migration?.id).toBe("0055_personal_cloud_cutover_marker");
  const sql = migration?.contents ?? "";

  for (const requiredFragment of [
    "personal_cloud_cutover_marker_contract",
    "IN SHARE ROW EXCLUSIVE MODE",
    "personal cloud connection columns are incomplete",
    "personal cloud connection constraints are incomplete",
    "personal cloud connection indexes are incomplete",
    'INSERT INTO public."toonspectrum_schema_migration"',
    "0051_personal_cloud_connections",
    "ON CONFLICT",
  ]) {
    expect(sql).toContain(requiredFragment);
  }
  expect(sql).not.toMatch(/DROP\s+(?:TABLE|SCHEMA)/iu);
  expect(sql).not.toContain(
    "CREATE TABLE IF NOT EXISTS public.personal_cloud_connection",
  );
});


test("review policy metadata has only current-state column grants and vote history stays append-only", () => {
  const acl = buildStudioProjectGraphRuntimeAclSql("toonspectrum_runtime"), violation = buildStudioProjectGraphRuntimeAclViolationSql("toonspectrum_runtime");
  expect(acl).toContain('GRANT UPDATE ("policyVersion", "stateVersion", "definition", "configuredBy", "configuredAt")\n  ON TABLE public.studio_review_policy');
  expect(acl).not.toMatch(/GRANT UPDATE[^;]+ON TABLE public\.studio_review_policy_event/u);
  expect(violation).toContain("'studio_review_policy'::text");
  expect(violation).toContain("'studio_review_policy_event'::text");
  expect(loadMigrationManifest().some((migration) => migration.id === "0083_studio_review_vote_epoch")).toBe(true);
  expect(loadMigrationManifest().some((migration) => migration.id === "0082_studio_review_policy")).toBe(true);
});


test("group review runtime ACL keeps source identity and event history immutable", () => {
  const sql = buildStudioProjectGraphRuntimeAclSql("toonspectrum_runtime");
  const violation = buildStudioProjectGraphRuntimeAclViolationSql("toonspectrum_runtime");
  expect(sql).toContain('GRANT UPDATE ("policyVersion", "stateVersion", "definition", "configuredBy", "configuredAt")');
  expect(sql).not.toMatch(/GRANT (?:DELETE|UPDATE)[^;]*public\.studio_review_policy_event/u);
  expect(sql).not.toMatch(/GRANT UPDATE[^;]*"(?:rootGraphHash|revisionId|reviewId)"[^;]*public\.studio_review_policy/u);
  expect(sql).toContain('REVOKE ALL ON FUNCTION public.studio_review_policy_actor_epoch(text,text) FROM PUBLIC');
  expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.studio_review_policy_actor_epoch(text,text)');
  expect(violation).toContain('EXECUTE WITH GRANT OPTION');
  expect(violation).toContain('prosecdef');
});

test("pinned review shares preserve immutable metadata and permit only revocation updates", () => {
  const acl = buildStudioProductionRuntimeAclSql("toonspectrum_runtime"), guard = buildStudioProductionRuntimeAclViolationSql("toonspectrum_runtime");
  expect(acl).toContain('GRANT UPDATE ("revokedAt")\n  ON TABLE public.studio_pinned_review_share');
  expect(acl).toContain("public.studio_pinned_review_feedback");
  expect(acl).toContain("public.studio_pinned_review_decision");
  expect(guard).toContain("'studio_pinned_review_share'::text, ARRAY['revokedAt']::text[]");
  expect(guard).toContain("'studio_pinned_review_feedback'::text, ARRAY[]::text[]");
  expect(guard).toContain("'studio_pinned_review_decision'::text, ARRAY[]::text[]");
  const migration = loadMigrationManifest().find((item) => item.id === "0087_studio_pinned_review_share");
  expect(migration.contents).toContain("studio_pinned_review_share_immutable_update");
  expect(migration.contents).toContain("studio_pinned_review_feedback_immutable_update");
  expect(migration.contents).not.toMatch(/ALTER TABLE|UPDATE creator_work|DROP TABLE/iu);
  const decisionMigration = loadMigrationManifest().find((item) => item.id === "0168_studio_pinned_review_decision");
  expect(decisionMigration.contents).toContain("studio_pinned_review_decision_immutable_update");
  expect(decisionMigration.contents).not.toMatch(/ALTER TABLE|UPDATE creator_work|DROP TABLE/iu);
});

test("approved review delivery grants only bounded state and archive evidence updates", () => {
  const acl = buildStudioProductionRuntimeAclSql("toonspectrum_runtime"), guard = buildStudioProductionRuntimeAclViolationSql("toonspectrum_runtime");
  expect(acl).toContain("public.studio_review_delivery");
  expect(acl).toContain("public.studio_review_delivery_event");
  expect(acl).toContain('GRANT UPDATE (state, version, "archiveSha256", "archiveByteLength", "updatedAt", "issuedAt", "deliveredAt", "acceptedAt", "cancelledAt")');
  expect(acl).toContain("GRANT USAGE, SELECT ON SEQUENCE public.studio_review_delivery_event_sequence_seq");
  expect(acl).not.toMatch(/GRANT (?:DELETE|TRUNCATE)\s+ON[^;]*studio_review_delivery/iu);
  expect(guard).toContain("'studio_review_delivery'::text, ARRAY['state','version','archiveSha256','archiveByteLength','updatedAt','issuedAt','deliveredAt','acceptedAt','cancelledAt']::text[]");
  expect(guard).toContain("'studio_review_delivery_event'::text, ARRAY[]::text[]");
  expect(guard).toContain("studio_review_delivery_event_sequence_seq");
  const migration = loadMigrationManifest().find((item) => item.id === "0088_studio_review_delivery");
  expect(migration.contents).toContain("studio_review_delivery_guard_update");
  expect(migration.contents).toContain("studio_review_delivery_event_immutable_update");
  expect(migration.contents).toContain("review delivery immutable inputs changed");
  expect(migration.contents).not.toMatch(/DROP TABLE|TRUNCATE|UPDATE creator_work/iu);
});


test("review voice notes grant only append plus explicit deletion markers", () => {
  const acl = buildStudioProductionRuntimeAclSql("toonspectrum_runtime"), guard = buildStudioProductionRuntimeAclViolationSql("toonspectrum_runtime");
  expect(acl).toContain("public.studio_review_voice_note");
  expect(acl).toContain('GRANT UPDATE ("deletedAt", "deleteOperationId")\n  ON TABLE public.studio_review_voice_note');
  expect(acl).not.toMatch(/GRANT (?:DELETE|TRUNCATE)\s+ON[^;]*studio_review_voice_note/iu);
  expect(guard).toContain("'studio_review_voice_note'::text, ARRAY['deletedAt','deleteOperationId']::text[]");
  const migration = loadMigrationManifest().find((item) => item.id === "0090_studio_review_voice_note");
  expect(migration.contents.trimStart().startsWith("-- Explicit, short review explanations")).toBe(true);
  expect(migration.contents).toContain("BEGIN;");
  expect(migration.contents.trimEnd().endsWith("COMMIT;")).toBe(true);
  expect(migration.contents).toContain("studio_review_voice_note_guard_update");
  expect(migration.contents).toContain("review voice note immutable fields changed");
  expect(migration.contents).toContain("REVOKE ALL ON TABLE studio_review_voice_note FROM PUBLIC");
  expect(migration.contents).not.toMatch(/DROP TABLE|TRUNCATE|UPDATE creator_work/iu);
});


test("creator publication media stores immutable object references without inline bytes", () => {
  const migration = loadMigrationManifest().find(
    (item) => item.id === "0091_creator_work_publication_media",
  );
  expect(migration?.contents).toContain(
    "CREATE TABLE IF NOT EXISTS public.creator_work_publication_media",
  );
  expect(migration?.contents).toContain(
    'PRIMARY KEY ("workId", slot, "objectDigest")',
  );
  expect(migration?.contents).toContain(
    'FOREIGN KEY (purpose, "objectDigest")',
  );
  expect(migration?.contents).toContain(
    "REVOKE ALL ON TABLE public.creator_work_publication_media FROM PUBLIC",
  );
  expect(migration?.contents).not.toMatch(/data:image|base64/iu);
});


test("기존 운영 릴리스의 SQL 92개와 런타임·리소스 식별자를 보존한다", () => {
  expect(collectProductionCompatibilityIssues()).toEqual([]);
});

test("과거 SQL의 주석 변경과 파일 누락도 기배포 이력 불일치로 거절한다", () => {
  const frozen = [{ id: "0001_example", sha256: "a".repeat(64) }];
  expect(compareFrozenMigrationChecksums(frozen, frozen)).toEqual([]);
  expect(compareFrozenMigrationChecksums(frozen, [])).toHaveLength(1);
  expect(compareFrozenMigrationChecksums(frozen, [{
    id: "0001_example", sha256: "b".repeat(64),
  }])).toHaveLength(1);
});

test("패키지 간 Zod 기본값의 의미가 달라지는 버전 분리를 거절한다", () => {
  const root = { path: "package.json", declared: "4.4.3", installed: "4.4.3" };
  expect(compareSchemaVersions([root])).toEqual([]);
  expect(compareSchemaVersions([root, {
    path: "packages/contracts/package.json", declared: "4.4.3", installed: "4.5.4",
  }])).toHaveLength(1);
  expect(compareSchemaVersions([{ ...root, declared: "^4.4.3" }])).toHaveLength(1);
});

test("0097 테스트 계정 구분은 공개 프로필과 분리된 관리자 전용 원자적 마이그레이션이다", () => {
  const migration = loadMigrationManifest().find(({ id }) => id === "0097_admin_member_test_accounts");
  expect(migration?.sequence).toBe(97);
  const sql = migration.contents.replace(/^--.*$/gmu, "").trim();
  expect(sql).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain("SET LOCAL lock_timeout = '5s'");
  expect(sql).toContain("SET LOCAL statement_timeout = '60s'");
  expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.admin_member_test_accounts");
  expect(sql).toContain('"isTestAccount" boolean NOT NULL DEFAULT false');
  expect(sql).toContain('CHECK (length(btrim("reason")) BETWEEN 1 AND 300)');
  expect(sql).toContain('REFERENCES public."user"("id") ON DELETE CASCADE');
  expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
  expect(sql).toContain("REVOKE ALL ON public.admin_member_test_accounts FROM PUBLIC");
  expect(sql).toContain("ARRAY['anon', 'authenticated']");
  expect(sql).toContain("GRANT SELECT, INSERT, UPDATE ON public.admin_member_test_accounts TO toonspectrum_runtime");
  expect(sql).not.toMatch(/GRANT[^;]*(?:DELETE|TRUNCATE|ALL|TO PUBLIC)/u);
  expect(sql).not.toMatch(/ALTER TABLE\s+public\."?user"?\b/iu);
  expect(sql).not.toMatch(/\b(?:DROP (?:TABLE|SCHEMA)|TRUNCATE|DELETE FROM|SECURITY DEFINER)\b/iu);
});

test("0099 원고 버전 스냅샷·공유 링크는 토큰 원문을 저장하지 않는 서버 정본 마이그레이션이다", () => {
  const migration = loadMigrationManifest().find(({ id }) => id === "0099_studio_manuscript_version_share");
  expect(migration?.sequence).toBe(99);
  const sql = migration.contents.replace(/^--.*$/gmu, "").trim();
  expect(sql).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain("SET LOCAL lock_timeout = '5s'");
  expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.studio_manuscript_snapshot");
  expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.studio_manuscript_version_share");
  expect(sql).toContain('REFERENCES public.studio_revision(id) ON DELETE CASCADE');
  expect(sql).toContain('REFERENCES public.studio_artifact(id) ON DELETE CASCADE');
  expect(sql).toContain('"tokenHash" text NOT NULL UNIQUE');
  expect(sql).toContain("CHECK (permission IN ('view', 'comment', 'edit'))");
  expect(sql).not.toMatch(/\b(?:DROP TABLE|TRUNCATE|DELETE FROM)\b/iu);
});

test("0142 마켓 판매자 정산 마이그레이션은 추가형 장부 테이블만 만든다", () => {
  // 매니페스트는 main에서 0135까지만 등록돼 있어 loadMigrationManifest()가
  // 실패하므로(기존 드리프트, PR #3088에서 해소 예정), 이 검사는
  // 마이그레이션 파일을 직접 읽는다.
  const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0142_marketplace_seller_settlement.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const body = sql.replace(/^--.*$/gmu, "").trim();
  expect(body).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "marketplace_seller_settlement"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "marketplace_seller_settlement_item"');
  expect(sql).toContain('"sellerId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE');
  expect(sql).toContain('"settlementId" text NOT NULL REFERENCES "marketplace_seller_settlement"("id") ON DELETE CASCADE');
  expect(sql).toContain('"orderId" text REFERENCES "commerce_order"("id") ON DELETE SET NULL');
  expect(sql).toContain('"uq_marketplace_seller_settlement_seller_period"');
  expect(sql).toContain("CHECK (\"status\" in ('pending', 'requested', 'approved', 'paid', 'on_hold'))");
  expect(sql).toContain('"netAmountKrw" = "grossAmountKrw" - "platformFeeKrw"');
  expect(body).not.toMatch(/\b(?:DROP TABLE|TRUNCATE|DELETE FROM|ALTER TABLE)\b/iu);
});


test("0143 교육 기관용 반·과제 관리 마이그레이션은 추가형 테이블만 만든다", () => {
  // 매니페스트는 main에서 0135까지만 등록돼 있어 loadMigrationManifest()가
  // 실패하므로(기존 드리프트, 0136~0142와 함께 갱신 예정), 이 검사는
  // 마이그레이션 파일을 직접 읽는다. 0143은 매니페스트에 등록하지 않는다.
  const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0143_education_institution_class.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const body = sql.replace(/^--.*$/gmu, "").trim();
  expect(body).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_institution"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_class"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_class_member"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_class_invite"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_lesson_plan"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_assignment"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_submission"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_grade"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_license_ledger"');
  expect(sql).toContain('"ownerId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE');
  expect(sql).toContain('"institutionId" text NOT NULL REFERENCES "education_institution"("id") ON DELETE CASCADE');
  expect(sql).toContain('"classId" text NOT NULL REFERENCES "education_class"("id") ON DELETE CASCADE');
  expect(sql).toContain('"assignmentId" text NOT NULL REFERENCES "education_assignment"("id") ON DELETE CASCADE');
  expect(sql).toContain('"submissionId" text NOT NULL REFERENCES "education_submission"("id") ON DELETE CASCADE');
  expect(sql).toContain('"uq_education_class_member_class_user"');
  expect(sql).toContain('"uq_education_class_invite_code_hash"');
  expect(sql).toContain('"uq_education_lesson_plan_class"');
  expect(sql).toContain('"uq_education_submission_assignment_student"');
  expect(sql).toContain('"uq_education_grade_submission"');
  expect(sql).toContain('CHECK ("kind" in (\'university\', \'academy\', \'public\', \'online\'))');
  expect(sql).toContain('CHECK ("status" in (\'assigned\', \'submitted\', \'critiqued\', \'revised\', \'passed\'))');
  expect(sql).toContain('CHECK ("totalScore" >= 5 and "totalScore" <= 25)');
  expect(sql).toContain('CHECK ("grade" in (\'S\', \'A\', \'B\', \'C\'))');
  expect(sql).toContain('CHECK ("seats" >= 1 and "seats" <= 10000)');
  expect(body).not.toMatch(/\b(?:DROP TABLE|TRUNCATE|DELETE FROM|ALTER TABLE)\b/iu);
});

test("0145 법인 결제·세금계산서 마이그레이션은 추가형 장부 테이블만 만든다", () => {
  // 매니페스트는 main에서 0135까지만 등록돼 있어 loadMigrationManifest()가
  // 실패하므로(기존 드리프트, 0136~0144와 함께 갱신 예정), 이 검사는
  // 마이그레이션 파일을 직접 읽는다. 0145는 매니페스트에 등록하지 않는다.
  const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0145_corporate_billing.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const body = sql.replace(/^--.*$/gmu, "").trim();
  expect(body).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "corporate_tax_invoice"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "corporate_payment"');
  expect(sql).toContain('"organizationId" text NOT NULL REFERENCES "production_organization"("id") ON DELETE CASCADE');
  expect(sql).toContain('"uq_corporate_tax_invoice_document_number"');
  expect(sql).toContain('"uq_corporate_tax_invoice_source"');
  expect(sql).toContain('CHECK ("status" in (\'issued\', \'cancelled\'))');
  expect(sql).toContain('CHECK ("method" in (\'card\', \'bank_transfer\', \'postpaid\'))');
  expect(sql).toContain('CHECK ("status" in (\'pending\', \'confirmed\', \'failed\', \'cancelled\'))');
  expect(sql).toContain('"totalAmountKrw" = "supplyAmountKrw" + "vatAmountKrw"');
  expect(sql).toContain('"businessNumber" ~ \'^\\d{10}$\'');
  expect(sql).toContain('"accountLast4" = \'\' or "accountLast4" ~ \'^\\d{4}$\'');
  expect(sql).toContain('"method" <> \'postpaid\' or "dueAt" is not null');
  expect(body).not.toMatch(/\b(?:DROP TABLE|TRUNCATE|DELETE FROM|ALTER TABLE)\b/iu);
});

test("0146 법인 견적서 마이그레이션은 추가형 장부 테이블만 만든다", () => {
  // 매니페스트는 0144까지만 등록돼 있어 loadMigrationManifest()가
  // 0145·0146을 모른다(기존 드리프트, 0136~0145와 함께 갱신 예정).
  // 이 검사는 마이그레이션 파일을 직접 읽는다. 0146은 매니페스트에
  // 등록하지 않는다. 0145는 세금계산서·법인결제 PR #3117로 합쳐졌다.
  const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0146_corporate_quotation.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const body = sql.replace(/^--.*$/gmu, "").trim();
  expect(body).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "corporate_quotation"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "corporate_quotation_item"');
  expect(sql).toContain('"organizationId" text NOT NULL REFERENCES "production_organization"("id") ON DELETE CASCADE');
  expect(sql).toContain('"quotationId" text NOT NULL REFERENCES "corporate_quotation"("id") ON DELETE CASCADE');
  expect(sql).toContain('"uq_corporate_quotation_document_number"');
  expect(sql).toContain('CHECK ("status" in (\'draft\', \'issued\', \'accepted\', \'cancelled\'))');
  expect(sql).toContain('CHECK ("kind" in (\'team_subscription\', \'studio_service\', \'institution_license\', \'other\'))');
  expect(sql).toContain('"totalAmountKrw" = "supplyAmountKrw" + "vatAmountKrw"');
  expect(sql).toContain('"businessNumber" ~ \'^\\d{10}$\'');
  expect(sql).toContain('"amountKrw" = "quantity" * "unitPriceKrw"');
  expect(body).not.toMatch(/\b(?:DROP TABLE|TRUNCATE|DELETE FROM|ALTER TABLE)\b/iu);
});

test("0147 조직 SSO SAML 마이그레이션은 추가·완화형 변경만 한다", () => {
  // 0147은 기존 organization_sso_provider 테이블에 컬럼을 더하고
  // NOT NULL을 완화하며 CHECK를 종류별 조건으로 교체한다. 0145·0146과 달리
  // ALTER TABLE이 합법이라, 금지 목록에서 ALTER TABLE을 빼고 파괴적
  // 변경(DROP TABLE/COLUMN·TRUNCATE·DELETE FROM·RENAME)만 금지한다.
    const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0147_organization_sso_saml.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const body = sql.replace(/^--.*$/gmu, "").trim();
  expect(body).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain('ADD COLUMN IF NOT EXISTS "kind" text NOT NULL DEFAULT \'oidc\'');
  expect(sql).toContain('ADD COLUMN IF NOT EXISTS "saml_sso_url" text');
  expect(sql).toContain('ADD COLUMN IF NOT EXISTS "saml_certificate" text');
  expect(sql).toContain('ALTER COLUMN "client_id" DROP NOT NULL');
  expect(sql).toContain('ALTER COLUMN "client_secret_ciphertext" DROP NOT NULL');
  expect(sql).toContain('"organization_sso_provider_kind_check"');
  expect(sql).toContain('"organization_sso_provider_issuer_kind_check"');
  expect(sql).toContain('"organization_sso_provider_oidc_fields_check"');
  expect(sql).toContain('"organization_sso_provider_saml_fields_check"');
  expect(sql).toContain('"organization_sso_provider_saml_sso_url_check"');
  expect(sql).toContain('"organization_sso_provider_saml_certificate_check"');
  expect(body).not.toMatch(/\b(?:DROP TABLE|DROP COLUMN|TRUNCATE|DELETE FROM|RENAME)\b/iu);
});

test("0147 조직 SSO SAML 마이그레이션은 재실행 시 기존 제약을 건너뛴다", () => {
  // 0147의 ADD CONSTRAINT는 가드가 없어 이미 적용된 DB에 다시 실행하면
  // 'already exists'로 멈췄다(부트스트랩 진단 실패 원인). 0057과 같은 DO 블록
  // 가드로 6개 제약을 각각 pg_constraint 존재 확인 뒤 추가한다.
  const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0147_organization_sso_saml.sql",
      import.meta.url,
    ),
    "utf8",
  );
  expect(sql).toContain("DO $organization_sso_provider_saml_constraints$");
  for (const constraint of [
    "organization_sso_provider_kind_check",
    "organization_sso_provider_issuer_kind_check",
    "organization_sso_provider_oidc_fields_check",
    "organization_sso_provider_saml_fields_check",
    "organization_sso_provider_saml_sso_url_check",
    "organization_sso_provider_saml_certificate_check",
  ]) {
    expect(sql).toContain(`conname = '${constraint}'`);
    expect(sql).toContain(`ADD CONSTRAINT "${constraint}"`);
  }
});

test("0148 교육 LTI 1.3 마이그레이션은 추가형 테이블만 만든다", () => {
  const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0148_education_lti.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const body = sql.replace(/^--.*$/gmu, "").trim();
  expect(body).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_lti_platform"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_lti_context"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_lti_resource_link"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_lti_launch"');
  expect(sql).toContain('"deepLinkReturnUrl" text');
  expect(sql).toContain('"deepLinkData" text');
  expect(sql).toContain('"institutionId" text NOT NULL REFERENCES "education_institution"("id") ON DELETE CASCADE');
  expect(sql).toContain('"platformId" text NOT NULL REFERENCES "education_lti_platform"("id") ON DELETE CASCADE');
  expect(sql).toContain('"classId" text NOT NULL REFERENCES "education_class"("id") ON DELETE CASCADE');
  expect(sql).toContain('"assignmentId" text NOT NULL REFERENCES "education_assignment"("id") ON DELETE CASCADE');
  expect(sql).toContain('"uq_education_lti_platform_issuer_client_deployment"');
  expect(sql).toContain('"uq_education_lti_context_platform_context"');
  expect(sql).toContain('"uq_education_lti_resource_link_platform_link"');
  expect(sql).toContain('CHECK ("status" in (\'active\', \'disabled\'))');
  expect(sql).toContain('CHECK ("messageType" in (\'resource-link\', \'deep-linking\'))');
  expect(body).not.toMatch(/\b(?:DROP TABLE|TRUNCATE|DELETE FROM|ALTER TABLE)\b/iu);
});

test("0149 교육 Canvas 피드백 마이그레이션은 추가형 테이블만 만든다", () => {
  const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0149_education_canvas_feedback.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const body = sql.replace(/^--.*$/gmu, "").trim();
  expect(body).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_canvas_connection"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_canvas_feedback_delivery"');
  expect(sql).toContain('"institutionId" text NOT NULL REFERENCES "education_institution"("id") ON DELETE CASCADE');
  expect(sql).toContain('"gradeId" text NOT NULL REFERENCES "education_grade"("id") ON DELETE CASCADE');
  expect(sql).toContain('"uq_education_canvas_connection_institution"');
  expect(sql).toContain('"uq_education_canvas_delivery_sent_content"');
  expect(sql).toContain('CHECK ("status" in (\'active\', \'disabled\'))');
  expect(sql).toContain('CHECK ("status" in (\'sent\', \'failed\'))');
  expect(body).not.toMatch(/\b(?:DROP TABLE|TRUNCATE|DELETE FROM|ALTER TABLE)\b/iu);
});

test("0150 교육 포트폴리오 내보내기 마이그레이션은 추가형 테이블만 만든다", () => {
  const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0150_education_portfolio_export.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const body = sql.replace(/^--.*$/gmu, "").trim();
  expect(body).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_portfolio_export"');
  expect(sql).toContain('CHECK ("kind" in (\'personal\', \'class\'))');
  expect(sql).toContain('CHECK ("status" in (\'pending\', \'ready\', \'failed\', \'expired\'))');
  expect(sql).toContain('CHECK ("kind" <> \'personal\' or "studentId" is not null)');
  expect(sql).toContain('"fileBytes" bytea');
  expect(sql).toContain('CREATE INDEX IF NOT EXISTS "idx_education_portfolio_export_class_created"');
  expect(body).not.toMatch(/\b(?:DROP TABLE|TRUNCATE|DELETE FROM|ALTER TABLE)\b/iu);
});

test("0151 교육 Canvas 루브릭 매핑 마이그레이션은 추가형 테이블만 만든다", () => {
  const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0151_education_canvas_rubric_mapping.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const body = sql.replace(/^--.*$/gmu, "").trim();
  expect(body).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "education_canvas_rubric_mapping"');
  expect(sql).toContain('"institutionId" text NOT NULL REFERENCES "education_institution"("id") ON DELETE CASCADE');
  expect(sql).toContain('"axis" text NOT NULL');
  expect(sql).toContain('"criterionId" text NOT NULL');
  expect(sql).toContain('"pointsPossible" real NOT NULL DEFAULT 5');
  expect(sql).toContain('"uq_education_canvas_rubric_mapping_axis"');
  expect(sql).toContain('"idx_education_canvas_rubric_mapping_assignment"');
  expect(sql).toContain('CHECK ("axis" in (\'direction-composition\', \'perspective-anatomy\', \'lineart-pressure\', \'balloon-readability\', \'finish-polish\'))');
  expect(body).not.toMatch(/\b(?:DROP TABLE|TRUNCATE|DELETE FROM|ALTER TABLE)\b/iu);
});

test("0152 조직 SSO SAML SP 서명 마이그레이션은 추가형 변경만 한다", () => {
  const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0152_organization_sso_saml_signing.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const body = sql.replace(/^--.*$/gmu, "").trim();
  expect(body).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain('ADD COLUMN IF NOT EXISTS "saml_sign_authn_request" boolean NOT NULL DEFAULT false');
  expect(sql).toContain('ADD COLUMN IF NOT EXISTS "saml_signature_algorithm" text NOT NULL DEFAULT \'rsa-sha256\'');
  expect(sql).toContain('ADD COLUMN IF NOT EXISTS "saml_signing_private_key_ciphertext" text');
  expect(sql).toContain('ADD COLUMN IF NOT EXISTS "saml_signing_certificate" text');
  expect(sql).toContain('"organization_sso_provider_saml_signature_algorithm_check"');
  expect(sql).toContain('"organization_sso_provider_saml_signing_check"');
  expect(body).not.toMatch(/\b(?:DROP TABLE|DROP COLUMN|TRUNCATE|DELETE FROM|RENAME)\b/iu);
});

test("applied SAML signing migration is immutable and the inspector skips deployed bytes", async () => {
  const id = "0152_organization_sso_saml_signing";
  const deployedChecksum = "20632e7d90bb08ff5576e4a37c929b5e44271d235fa8ba402b936c9dd15d96c5"; // 1aa32026
  const editedChecksum = "9dd3cb6a3b4322aba77100c211251bfa766883dd8076f6adf6e58a42351b8b05"; // #3232
  const manifest = loadMigrationManifest();
  const entry = manifest.find((migration) => migration.id === id);
  expect(entry?.checksum).toBe(deployedChecksum);
  const rows = manifest.map((migration) => ({
    id: migration.id,
    checksum: migration.checksum,
    state: "applied",
    provenance: migration.sequence <= 19 ? "adopted" : migration.sequence === 23 ? "bootstrap" : "executed",
    appliedAt: "2026-12-04T01:00:00Z",
  }));
  rows.push({ id: "__managed_history_through_0019__", state: "applied", provenance: "adopted",
    appliedAt: "2026-12-04T01:00:00Z",
    checksum: createHash("sha256").update(manifest.slice(0, 19).map((m) => `${m.id}:${m.checksum}\n`).join("")).digest("hex") });
  class LedgerFixture {
    async connect() {}
    async end() {}
    async query(sql) {
      if (/^(?:BEGIN READ ONLY$|SET LOCAL |ROLLBACK$)/u.test(sql)) return { rows: [] };
      if (sql.startsWith("SELECT to_regclass")) return { rows: [{ ledger_exists: true, lock_exists: true }] };
      if (sql.startsWith("SELECT count(*)")) return { rows: [{ cnt: "0" }] };
      if (sql.startsWith('SELECT "id", "checksum"')) return { rows };
      throw new Error("Unexpected inspector query");
    }
  }
  const runtime = { Client: LedgerFixture, createHash, env: { DATABASE_URL: "postgresql://toonstudio-db.db.onpod.local:5432/toonstudio" } };
  expect(await runOnpodLedgerInspectWithClient(manifest, runtime))
    .toMatchObject({ status: "ok", appliedCount: manifest.length, pendingIds: [], checksumDriftIds: [] });
  expect(await runOnpodLedgerInspectWithClient(manifest.map((m) => m.id === id ? { ...m, checksum: editedChecksum } : m), runtime))
    .toMatchObject({ status: "error", reason: "LEDGER_CHECKSUM_DRIFT", checksumDriftIds: [id] });
});

test("0153 월 기본 크레딧·활동 적립·1인 5% GPU 독점 방지 마이그레이션은 추가형 장부 테이블만 만든다", () => {
  const sql = readFileSync(
    new URL(
      "../apps/api/src/platform/database/migrations/0153_studio_ai_monthly_credits_ledger.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const body = sql.replace(/^--.*$/gmu, "").trim();
  expect(body).toMatch(/^BEGIN;[\s\S]*COMMIT;$/u);
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "studio_ai_monthly_credit_ledger"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "studio_ai_activity_reward_event"');
  expect(sql).toContain('CREATE TABLE IF NOT EXISTS "studio_ai_monthly_gpu_pool_usage"');
  expect(sql).toContain('"uq_studio_ai_activity_reward_user_idempotency"');
  expect(sql).toContain('"uq_studio_ai_activity_reward_user_action_ref"');
  expect(sql).toContain("CHECK (\"action\" IN ('post', 'comment', 'review', 'helpful-feedback'))");
  expect(body).not.toMatch(/\b(?:DROP TABLE|DROP CONSTRAINT|RENAME|TRUNCATE|DELETE FROM|ALTER TABLE)\b/iu);
});
