import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import {
  HEALTH_READINESS_QUERY_TIMEOUT_MS,
  PostgresHealthReadinessRepository,
  REQUIRED_DATABASE_MIGRATIONS,
  REQUIRED_DATABASE_RELATIONS,
} from "./health-readiness.repository";
import { ROLE_SEPARATION_ACL_FLAGS } from "./health-readiness-role-separation";

// AI 보드는 별도 승인 migration 전까지 해당 API만 503을 반환하며 전역 readiness를 막지 않는다.
const AI_OPERATIONS_API_LOCAL_RELATIONS = [
  "admin_ai_operations_audit",
  "admin_ai_operations_board",
  "admin_ai_operations_receipt",
] as const;

const ASSET_PLATFORM_RELATIONS = [
  "creator_asset_artifact",
  "creator_asset_artifact_set",
  "creator_asset_license_snapshot",
  "creator_asset_processing_run",
  "creator_asset_processing_step",
  "creator_asset_qa_report",
  "creator_asset_rights_evidence",
  "creator_asset_upload_session",
  "creator_marketplace_draft",
  "creator_marketplace_draft_revision",
  "creator_marketplace_entitlement_grant",
  "creator_marketplace_release_artifact_binding",
  "creator_marketplace_release_availability",
  "creator_work_catalog_asset_binding",
] as const;

const PRODUCTION_DIVISION_RELATIONS = [
  "production_binary_lock", "production_cut_slice",
  "production_qa_inspection", "production_royalty_ledger",
] as const;

function completeSchemaCatalog() {
  return {
    relationNames: [...REQUIRED_DATABASE_RELATIONS],
    adminColumnsReady: true,
    customerSupportAclReady: true,
    authUserColumnsReady: true,
    authUserConstraintsReady: true,
    authUserStatusIndexReady: true,
    authAccountColumnsReady: true,
    authAccountConstraintsReady: true,
    authAccountUserIndexReady: true,
    authRuntimeDmlReady: true,
    personalCloudConnectionAclReady: true,
    marketplaceResourceAclReady: true,
    marketplaceCloudLibraryAclReady: true,
    marketplaceCloudLibraryTriggerReady: true,
    marketplacePackageModerationAclReady: true,
    marketplacePackageModerationTriggerReady: true,
    marketplacePublishGateAclReady: true,
    marketplaceReportAclReady: true,
    marketplaceReportGateAclReady: true,
    marketplaceResourceLifecycleTriggerReady: true,
    marketplaceResourceTimestampPrecisionReady: true,
    marketplaceSearchGenerated: true,
    marketplaceSearchIndexReady: true,
    marketplaceTagIndexReady: true,
    commentActivityReanchorReady: true,
    commentMutationReanchorReady: true,
    commentMutationMessageNullable: true,
    commentVisibilityReady: true,
    trigramExtensionReady: true,
  };
}

describe("PostgresHealthReadinessRepository", () => {
  it.each([...ASSET_PLATFORM_RELATIONS, ...PRODUCTION_DIVISION_RELATIONS])(
    "rejects otherwise complete infrastructure when %s is missing",
    async (missingRelation) => {
      expect(REQUIRED_DATABASE_RELATIONS).toContain(missingRelation);
      const query = vi.fn().mockResolvedValue({
        rows: [{
          ...completeSchemaCatalog(),
          relationNames: REQUIRED_DATABASE_RELATIONS.filter(
            (relation) => relation !== missingRelation,
          ),
        }],
      });
      const repository = new PostgresHealthReadinessRepository({ query } as never);

      await expect(repository.isSchemaReady()).resolves.toBe(false);
      expect(query).toHaveBeenCalledOnce();
    },
  );

  describe("런타임 역할 분리(ROLE_SEPARATION_ACL_FLAGS)", () => {
    const completeMigrations = { rows: [{ migrationIds: [...REQUIRED_DATABASE_MIGRATIONS] }] };
    const withFlags = (flags: Record<string, boolean>) => ({
      rows: [{ ...completeSchemaCatalog(), ...flags }],
    });
    const allSixFalse = Object.fromEntries(
      ROLE_SEPARATION_ACL_FLAGS.map((flag) => [flag, false]),
    );

    it("역할 분리가 필요한 표의 ACL 검사 이름과 정확히 같다", () => {
      expect([...ROLE_SEPARATION_ACL_FLAGS].sort()).toEqual([
        "customerSupportAclReady",
        "marketplaceCloudLibraryAclReady",
        "marketplacePackageModerationAclReady",
        "marketplacePublishGateAclReady",
        "marketplaceReportAclReady",
        "marketplaceReportGateAclReady",
        "marketplaceResourceAclReady",
      ]);
    });

    it.each(ROLE_SEPARATION_ACL_FLAGS)(
      "기본(분리) 모드는 %s 가 false 이면 준비되지 않은 것으로 본다",
      async (flag) => {
        const query = vi.fn().mockResolvedValue(withFlags({ [flag]: false }));
        const repository = new PostgresHealthReadinessRepository({ query } as never);
        await expect(repository.isSchemaReady()).resolves.toBe(false);
        expect(query).toHaveBeenCalledOnce();
      },
    );

    it("roleMode 를 separated 로 명시해도 기본과 같다", async () => {
      const query = vi.fn().mockResolvedValue(withFlags(allSixFalse));
      const repository = new PostgresHealthReadinessRepository(
        { query } as never,
        "separated",
      );
      await expect(repository.isSchemaReady()).resolves.toBe(false);
    });

    it("single-owner 는 여섯 ACL 검사가 모두 false 여도 나머지가 충족되면 준비된 것으로 본다", async () => {
      const query = vi
        .fn()
        .mockResolvedValueOnce(withFlags(allSixFalse))
        .mockResolvedValueOnce(completeMigrations);
      const repository = new PostgresHealthReadinessRepository(
        { query } as never,
        "single-owner",
      );
      await expect(repository.isSchemaReady()).resolves.toBe(true);
      expect(query).toHaveBeenCalledTimes(2);
    });

    it.each([
      "adminColumnsReady",
      "authUserColumnsReady",
      "authRuntimeDmlReady",
      "personalCloudConnectionAclReady",
      "marketplaceResourceLifecycleTriggerReady",
      "marketplaceCloudLibraryTriggerReady",
      "marketplacePackageModerationTriggerReady",
      "marketplaceSearchGenerated",
      "marketplaceSearchIndexReady",
      "commentMutationMessageNullable",
    "commentVisibilityReady",
      "commentVisibilityReady",
      "trigramExtensionReady",
    ])("single-owner 라도 %s 가 false 이면 준비되지 않은 것으로 본다", async (flag) => {
      const query = vi.fn().mockResolvedValue(withFlags({ ...allSixFalse, [flag]: false }));
      const repository = new PostgresHealthReadinessRepository(
        { query } as never,
        "single-owner",
      );
      await expect(repository.isSchemaReady()).resolves.toBe(false);
      expect(query).toHaveBeenCalledOnce();
    });

    it("single-owner 라도 필수 관계 누락과 마이그레이션 마커 누락은 거부한다", async () => {
      const missingRelation = vi.fn().mockResolvedValue({
        rows: [{
          ...completeSchemaCatalog(),
          ...allSixFalse,
          relationNames: REQUIRED_DATABASE_RELATIONS.slice(1),
        }],
      });
      await expect(
        new PostgresHealthReadinessRepository({ query: missingRelation } as never, "single-owner").isSchemaReady(),
      ).resolves.toBe(false);

      const missingMarker = vi
        .fn()
        .mockResolvedValueOnce(withFlags(allSixFalse))
        .mockResolvedValueOnce({ rows: [{ migrationIds: REQUIRED_DATABASE_MIGRATIONS.slice(1) }] });
      await expect(
        new PostgresHealthReadinessRepository({ query: missingMarker } as never, "single-owner").isSchemaReady(),
      ).resolves.toBe(false);
    });
  });

  it("rejects otherwise complete infrastructure when administrator columns are missing", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ ...completeSchemaCatalog(), adminColumnsReady: false }] });
    const repository = new PostgresHealthReadinessRepository({ query } as never);
    await expect(repository.isSchemaReady()).resolves.toBe(false);
    expect(query).toHaveBeenCalledOnce();
  });

  it("uses a bounded SELECT 1 database probe", async () => {
    const query = vi.fn().mockResolvedValue({ rows: [{ ready: 1 }] });
    const repository = new PostgresHealthReadinessRepository({ query } as never);

    await expect(repository.isDatabaseReachable()).resolves.toBe(true);
    expect(query).toHaveBeenCalledOnce();
    expect(query.mock.calls[0]?.[0]).toMatchObject({
      query_timeout: HEALTH_READINESS_QUERY_TIMEOUT_MS,
      text: expect.stringMatching(/SELECT 1::integer AS "ready"/u),
    });
  });

  it("requires every product relation, structural cutover, and migration marker", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [completeSchemaCatalog()] })
      .mockResolvedValueOnce({
        rows: [{ migrationIds: [...REQUIRED_DATABASE_MIGRATIONS] }],
      });
    const repository = new PostgresHealthReadinessRepository({ query } as never);

    await expect(repository.isSchemaReady()).resolves.toBe(true);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0]?.[0]).toMatchObject({
      query_timeout: HEALTH_READINESS_QUERY_TIMEOUT_MS,
      text: expect.stringContaining("relation.relname::text"),
      values: [[...REQUIRED_DATABASE_RELATIONS]],
    });
    const catalogQuery = String(query.mock.calls[0]?.[0]?.text);
    expect(catalogQuery).toContain(
      "to_regclass('public.creator_marketplace_resource')",
    );
    expect(catalogQuery).toContain(
      "index_namespace.nspname = 'public'",
    );
    expect(catalogQuery).toContain(
      "table_namespace.nspname = 'public'",
    );
    expect(catalogQuery).toContain(
      "index_method.amname = 'gin'",
    );
    expect(catalogQuery).toContain(
      "operator_class.opcname = 'gin_trgm_ops'",
    );
    expect(catalogQuery).toContain(
      "operator_class.opcname = 'jsonb_path_ops'",
    );
    expect(catalogQuery).toContain(
      "indexed_attribute.attname = 'searchText'",
    );
    expect(catalogQuery).toContain(
      "indexed_attribute.attname = 'tags'",
    );
    expect(catalogQuery).not.toContain("creator_work_series_idx");
    expect(catalogQuery).not.toContain("creator_work_challenge_idx");
    expect(catalogQuery).not.toContain("creator_series_user_idx");
    expect(catalogQuery).toContain(
      ") = '\"delistedAt\" IS NULL'",
    );
    expect(catalogQuery).toContain(
      "owning_extension.extname = 'pg_trgm'",
    );
    expect(catalogQuery).toContain("to_regclass('public.\"user\"')");
    expect(catalogQuery).toContain("to_regclass('public.account')");
    expect(catalogQuery).toContain("idx_user_status_created");
    expect(catalogQuery).toContain("idx_account_user");
    expect(catalogQuery).toContain("user_status_check");
    expect(catalogQuery).toContain("user_session_version_check");
    expect(catalogQuery).toContain("authRuntimeDmlReady");
    expect(catalogQuery).toContain("personalCloudConnectionAclReady");
    expect(catalogQuery).toContain("marketplaceResourceAclReady");
    expect(catalogQuery).toContain("marketplaceCloudLibraryAclReady");
    expect(catalogQuery).toContain("marketplaceCloudLibraryTriggerReady");
    expect(catalogQuery).toContain("marketplacePackageModerationAclReady");
    expect(catalogQuery).toContain("marketplacePackageModerationTriggerReady");
    expect(catalogQuery).toContain("marketplacePublishGateAclReady");
    expect(catalogQuery).toContain("marketplaceReportAclReady");
    expect(catalogQuery).toContain("marketplaceReportGateAclReady");
    expect(catalogQuery).toContain(
      "marketplaceResourceLifecycleTriggerReady",
    );
    expect(catalogQuery).toContain(
      "marketplaceResourceTimestampPrecisionReady",
    );
    expect(catalogQuery).toContain("timestamp(3) with time zone");
    expect(catalogQuery).toContain(
      "creator_marketplace_resource_relist_non_head",
    );
    expect(catalogQuery).toContain(
      "creator_marketplace_resource_delist_non_head",
    );
    expect(catalogQuery).toContain(
      "creator_marketplace_resource_lifecycle_timestamp_required",
    );
    expect(catalogQuery).toContain(
      "creator_marketplace_package_moderated",
    );
    expect(catalogQuery).toContain("packageReportEpoch");
    expect(catalogQuery).toContain(
      "creator_marketplace_resource_report_package_epoch_reporter_v3_unique",
    );
    expect(catalogQuery).toContain("package_report_epoch");
    expect(catalogQuery).toContain(
      "creator_marketplace_library_package_available",
    );
    expect(catalogQuery).toContain("exact_release_listed");
    expect(catalogQuery).toContain("public.creator_marketplace_resource");
    expect(catalogQuery).toContain("public.creator_marketplace_publish_gate");
    expect(catalogQuery).toContain("SELECT, INSERT, UPDATE, DELETE");
    expect(catalogQuery).toContain("has_any_column_privilege");
    expect(catalogQuery).toContain("WITH GRANT OPTION");
    expect(catalogQuery).toContain("0::oid");
    expect(catalogQuery).toContain("public_column_privilege");
    expect(catalogQuery).toContain("public_table_privilege");
    expect(query.mock.calls[1]?.[0]).toMatchObject({
      query_timeout: HEALTH_READINESS_QUERY_TIMEOUT_MS,
      values: [[...REQUIRED_DATABASE_MIGRATIONS]],
    });
  });

  it("fails closed before the ledger query when one relation is absent", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [
        {
          ...completeSchemaCatalog(),
          relationNames: REQUIRED_DATABASE_RELATIONS.slice(1),
        },
      ],
    });
    const repository = new PostgresHealthReadinessRepository({ query } as never);

    await expect(repository.isSchemaReady()).resolves.toBe(false);
    expect(query).toHaveBeenCalledOnce();
  });

  it("requires a valid ready v3 report index with exact ordered keys and predicate", async () => {
    const query = vi.fn().mockResolvedValue({
      rows: [{
        ...completeSchemaCatalog(),
        marketplacePackageModerationTriggerReady: false,
      }],
    });
    const repository = new PostgresHealthReadinessRepository({ query } as never);

    await expect(repository.isSchemaReady()).resolves.toBe(false);
    expect(query).toHaveBeenCalledOnce();
    const sql = String(query.mock.calls[0]?.[0]?.text);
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

  it.each([
    "authUserColumnsReady",
    "authUserConstraintsReady",
    "authUserStatusIndexReady",
    "authAccountColumnsReady",
    "authAccountConstraintsReady",
    "authAccountUserIndexReady",
    "authRuntimeDmlReady",
    "customerSupportAclReady",
    "personalCloudConnectionAclReady",
    "marketplaceResourceAclReady",
    "marketplaceCloudLibraryAclReady",
    "marketplaceCloudLibraryTriggerReady",
    "marketplacePackageModerationAclReady",
    "marketplacePackageModerationTriggerReady",
    "marketplacePublishGateAclReady",
    "marketplaceReportAclReady",
    "marketplaceReportGateAclReady",
    "marketplaceResourceLifecycleTriggerReady",
    "marketplaceResourceTimestampPrecisionReady",
    "marketplaceSearchGenerated",
    "marketplaceSearchIndexReady",
    "marketplaceTagIndexReady",
    "commentActivityReanchorReady",
    "commentMutationReanchorReady",
    "commentMutationMessageNullable",
    "trigramExtensionReady",
  ] as const)("fails closed when %s is missing", async (key) => {
    const query = vi.fn().mockResolvedValue({
      rows: [{ ...completeSchemaCatalog(), [key]: false }],
    });
    const repository = new PostgresHealthReadinessRepository({ query } as never);

    await expect(repository.isSchemaReady()).resolves.toBe(false);
    expect(query).toHaveBeenCalledOnce();
  });

  it("fails closed when the durable cutover marker is absent", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [completeSchemaCatalog()] })
      .mockResolvedValueOnce({ rows: [{ migrationIds: [] }] });
    const repository = new PostgresHealthReadinessRepository({ query } as never);

    await expect(repository.isSchemaReady()).resolves.toBe(false);
  });

  it("requires only real legacy cutovers while retaining every managed migration checksum", () => {
    const directory = new URL("../../platform/database/migrations/", import.meta.url);
    const markerPattern = /INSERT INTO (?:public\.)?"?toonspectrum_schema_migration"?\s*\([^;]+?VALUES\s*\(\s*'([^']+)'/giu;
    const emittedMarkers = new Set(readdirSync(directory).filter((name) => name.endsWith(".sql"))
      .flatMap((name) => [...readFileSync(new URL(name, directory), "utf8").matchAll(markerPattern)])
      .map((match) => match[1]));
    for (const id of REQUIRED_DATABASE_MIGRATIONS) expect(emittedMarkers.has(id), id).toBe(true);
    const manifest = readFileSync(new URL("../../../../../scripts/production-database-migrations.manifest", import.meta.url), "utf8");
    for (const id of ["0065_creator_series_lifecycle", "0066_share_analytics_events", "0067_creator_role_workspace_personalization"]) {
      expect(manifest).toContain(`apps/api/src/platform/database/migrations/${id}.sql`);
      expect(emittedMarkers.has(id), "managed migration must not masquerade as a legacy cutover").toBe(false);
    }
  });

  it("keeps the required relation inventory unique and deterministic", () => {
    const sorted = [...REQUIRED_DATABASE_RELATIONS].sort();
    expect(REQUIRED_DATABASE_RELATIONS).toEqual(sorted);
    expect(new Set(REQUIRED_DATABASE_RELATIONS).size).toBe(
      REQUIRED_DATABASE_RELATIONS.length,
    );
    expect(REQUIRED_DATABASE_RELATIONS).toEqual(
      expect.arrayContaining([
        "user",
        "creator_work",
        "creator_work_raster_asset",
        "creator_work_crdt_raster_checkpoint_job",
        "creator_work_team_comment_thread",
        "studio_ai_request_gate",
        "creator_marketplace_resource",
        "creator_marketplace_library_item",
        "creator_marketplace_package_moderation",
        "creator_marketplace_package_moderation_decision",
        "creator_marketplace_resource_report",
        "creator_marketplace_resource_report_gate",
        "creator_role_workspace_preference",
        "traffic_page_view",
        "traffic_session",
        "traffic_share_event",
        "socket_io_attachments",
      ]),
    );
  });

  it("AI 보드 스키마가 없어도 전역 API readiness의 기존 필수 조건을 유지한다", async () => {
    for (const relation of AI_OPERATIONS_API_LOCAL_RELATIONS) {
      expect(REQUIRED_DATABASE_RELATIONS).not.toContain(relation);
    }
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [completeSchemaCatalog()] })
      .mockResolvedValueOnce({ rows: [{ migrationIds: [...REQUIRED_DATABASE_MIGRATIONS] }] });
    await expect(new PostgresHealthReadinessRepository({ query } as never).isSchemaReady()).resolves.toBe(true);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("모든 선언된 테이블을 전역 필수 또는 명시된 AI 보드 전용 의존성으로 빠짐없이 추적한다", () => {
    // db/schema.ts 는 db/schema/ 도메인 모듈들의 배럴이다 — pgTable 선언은 그 디렉터리에 있다.
    const schemaDir = new URL("../../platform/database/schema/", import.meta.url);
    const schemaFiles = [
      ...readdirSync(schemaDir)
        .filter((name) => name.endsWith(".ts"))
        .sort()
        .map((name) => `../../platform/database/schema/${name}`),
      "../../platform/database/creator-asset-object-storage.schema.ts",
      "../../platform/database/creator-asset-platform.schema.ts",
      "../../platform/database/creator-marketplace-report.schema.ts",
      "../../platform/database/creator-marketplace-library.schema.ts",
      "../../platform/database/creator-marketplace-package-moderation.schema.ts",
      "../../platform/database/creator-marketplace-resource.schema.ts",
      "../../platform/database/studio-crdt-raster-checkpoint.schema.ts",
      "../../platform/database/studio-raster-asset.schema.ts",
    ];
    const schemaRelations = schemaFiles
      .flatMap((path) => [
        ...readFileSync(new URL(path, import.meta.url), "utf8").matchAll(
          /\bpgTable\(\s*"([^"]+)"/gu,
        ),
      ])
      .map((match) => match[1]!);
    const quotedMigrationRelations = [
      "../../platform/database/migrations/0039_creator_asset_platform_foundation.sql",
      "../../platform/database/migrations/0067_creator_role_workspace_personalization.sql",
    ].flatMap((path) => [
      ...readFileSync(new URL(path, import.meta.url), "utf8").matchAll(
        /\bCREATE TABLE(?: IF NOT EXISTS)? public\."([^"]+)"/gu,
      ),
    ]).map((match) => match[1]!);
    const unquotedMigrationRelations = [
      "../../platform/database/migrations/0036_traffic_analytics_relations.sql",
      "../../platform/database/migrations/0066_share_analytics_events.sql",
      "../../platform/database/migrations/0077_membership_operations.sql",
      "../../platform/database/migrations/0118_customer_support.sql",
      "../../platform/database/migrations/0134_admin_final_submission.sql",
      "../../platform/database/migrations/0154_ip_governance_persistence.sql",
      "../../platform/database/migrations/0155_studio_layered_stage_job.sql",
      "../../platform/database/migrations/0156_studio_scenario_project.sql",
      "../../platform/database/migrations/0157_custom_voice.sql",
      "../../platform/database/migrations/0158_community_participation.sql",
      "../../platform/database/migrations/0159_character_canon_library.sql",
      "../../platform/database/migrations/0160_comic_world_library.sql",
      "../../platform/database/migrations/0161_marketplace_review_attachment.sql",
      "../../platform/database/migrations/0162_marketplace_review_curation.sql",
      "../../platform/database/migrations/0163_classroom_conversations.sql",
      "../../platform/database/migrations/0164_community_post_attachments.sql",
      "../../platform/database/migrations/0165_studio_project_persistence.sql",
      "../../platform/database/migrations/0167_studio_project_member.sql",
      "../../platform/database/migrations/0168_studio_pinned_review_decision.sql",
      "../../platform/database/migrations/0176_character_chat_profile.sql",
      "../../platform/database/migrations/0180_cuts_clip_reaction.sql",
      "../../platform/database/migrations/0181_studio_story_conti_document.sql",
    ].flatMap((path) => [
      ...readFileSync(new URL(path, import.meta.url), "utf8").matchAll(
        /\bCREATE TABLE(?: IF NOT EXISTS)? public\.([a-z_]+)/gu,
      ),
    ]).map((match) => match[1]!);
    // Godot 공간 배치·배경 표(0106·0107)는 스키마 접두어 없이 따옴표 이름으로 선언한다.
    const bareQuotedMigrationRelations = [
      "../../platform/database/migrations/0106_studio_godot_space_layout.sql",
      "../../platform/database/migrations/0107_studio_godot_space_background.sql",
    ].flatMap((path) => [
      ...readFileSync(new URL(path, import.meta.url), "utf8").matchAll(
        /\bCREATE TABLE(?: IF NOT EXISTS)? "([^"]+)"/gu,
      ),
    ]).map((match) => match[1]!);
    const migrationRelations = [
      ...quotedMigrationRelations,
      ...unquotedMigrationRelations,
      ...bareQuotedMigrationRelations,
    ];
    expect(migrationRelations.toSorted()).toEqual([
      ...ASSET_PLATFORM_RELATIONS,
      "admin_final_submission",
      "admin_final_submission_audit",
      "admin_final_submission_receipt",
      "character_canon_library",
      "character_chat_profile",
      "comic_world_library",
      "community_participation",
      "community_post_attachment",
      "creator_custom_voice",
      "creator_marketplace_review_attachment",
      "creator_marketplace_review_curation",
      "creator_marketplace_review_curation_audit",
      "creator_role_workspace_preference",
      "customer_support_ai_attempt",
      "customer_support_conversation",
      "customer_support_message",
      "cuts_clip_like",
      "cuts_clip_view",
      "education_conversation_share",
      "ip_governance_issued_trust_seals",
      "ip_governance_title_revocations",
      "membership_notice",
      "membership_policy_change",
      "membership_resource_state",
      "membership_resource_usage_event",
      "membership_reward_reversal",
      "studio_candidate_decision_document",
      "studio_godot_space_background",
      "studio_godot_space_layout",
      "studio_identity_anchor_bible",
      "studio_layered_stage_job",
      "studio_pinned_review_decision",
      "studio_project_member",
      "studio_scene_card_document",
      "studio_scenario_dispatch",
      "studio_scenario_project",
      "studio_story_conti_document",
      "studio_story_stage_pipeline",
      "studio_story_structure_map",
      "traffic_page_view",
      "traffic_session",
      "traffic_share_event",
    ].toSorted());
    const declaredRelations = [
      ...new Set([...schemaRelations, ...migrationRelations]),
    ].sort();

    expect([...REQUIRED_DATABASE_RELATIONS, ...AI_OPERATIONS_API_LOCAL_RELATIONS].sort()).toEqual(declaredRelations);
  });

  it("기능별 스키마 준비도는 비핵심 신규 테이블 누락을 핵심 사용자 기능에서 격리하고, 누락된 도메인만 false로 보고한다", async () => {
    const allRoleFlagsFalse = Object.fromEntries(
      ROLE_SEPARATION_ACL_FLAGS.map((flag) => [flag, false]),
    );
    const missingOptionalQuery = vi.fn().mockResolvedValue({
      rows: [{
        ...completeSchemaCatalog(),
        ...allRoleFlagsFalse,
        relationNames: REQUIRED_DATABASE_RELATIONS.filter(
          (name) => name !== "education_lti_launch" && name !== "corporate_quotation",
        ),
      }],
    });
    const repo = new PostgresHealthReadinessRepository({ query: missingOptionalQuery } as never, "single-owner");
    await expect(repo.checkCapabilitySchemaReadiness()).resolves.toEqual({
      authSession: true,
      communityRead: true,
      communityWrite: true,
      marketplaceRead: true,
      studioProjectRead: true,
      studioCloudSave: true,
      realtimeCollaboration: true,
      publishing: true,
      serverAi: true,
    });

    const missingMarketQuery = vi.fn().mockResolvedValue({
      rows: [{
        ...completeSchemaCatalog(),
        ...allRoleFlagsFalse,
        relationNames: REQUIRED_DATABASE_RELATIONS.filter(
          (name) => name !== "creator_marketplace_resource",
        ),
      }],
    });
    const marketRepo = new PostgresHealthReadinessRepository({ query: missingMarketQuery } as never, "single-owner");
    await expect(marketRepo.checkCapabilitySchemaReadiness()).resolves.toMatchObject({
      authSession: true,
      communityRead: true,
      marketplaceRead: false,
      studioCloudSave: true,
    });
  });

  it("gates creator_work_catalog_asset_binding readiness on migration 0044 BEFORE INSERT OR UPDATE entitlement trigger and constraints", async () => {
    const migration0044Sql = readFileSync(
      new URL(
        "../../platform/database/migrations/0044_creator_work_entitlement_authorization.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(migration0044Sql).toContain("BEFORE INSERT OR UPDATE ON public.\"creator_work_catalog_asset_binding\"");

    const catalogSqls: string[] = [];
    const queryMock = vi.fn().mockImplementation(async (queryArg: string | { text: string }) => {
      const sqlText = typeof queryArg === "string" ? queryArg : queryArg.text;
      catalogSqls.push(sqlText);
      if (catalogSqls.length === 1) {
        // Simulates 0039-0043 applied without 0044: FILTER excludes creator_work_catalog_asset_binding.
        return {
          rows: [{
            ...completeSchemaCatalog(),
            relationNames: REQUIRED_DATABASE_RELATIONS.filter(
              (name) => name !== "creator_work_catalog_asset_binding",
            ),
          }],
        };
      }
      return {
        rows: REQUIRED_DATABASE_MIGRATIONS.map((name) => ({ name })),
      };
    });

    const repo = new PostgresHealthReadinessRepository({ query: queryMock } as never, "single-owner");
    await expect(repo.isSchemaReady()).resolves.toBe(false);
    expect(catalogSqls).toHaveLength(1);
    const catalogSql = catalogSqls[0] ?? "";
    expect(catalogSql).toContain("relation.relname <> 'creator_work_catalog_asset_binding'");
    expect(catalogSql).toContain("pg_catalog.pg_trigger");
    expect(catalogSql).toContain("creator_work_catalog_asset_entitlement");
    expect(catalogSql).toContain("enforce_creator_work_catalog_asset_entitlement");
    expect(catalogSql).toContain("(entitlement_trigger.tgtype & 23) = 23");
    expect(catalogSql).toContain("(entitlement_trigger.tgtype & 64) = 0");
    expect(catalogSql).toContain("tgenabled IN ('O', 'A')");
    for (const constraintName of [
      "creator_work_catalog_asset_binding_entitlement_authorization",
      "creator_work_catalog_asset_binding_entitlement_evidence",
      "creator_work_catalog_asset_binding_entitlement_release",
    ]) {
      expect(migration0044Sql).toContain(constraintName);
      expect(catalogSql).toContain(constraintName);
    }
  });
});
