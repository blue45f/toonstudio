/** 런타임 준비 상태와 운영 DB 검증기가 함께 읽는 영속 데이터 목록·카탈로그 계약. */
/** 기능별 영속 릴레이션을 모두 확인해 일부 기능만 빠진 호스트의 준비 완료를 막는다. */
export const REQUIRED_DATABASE_RELATIONS = [
  "account",
  "account_merge",
  "admin_announcements",
  "admin_audit_logs",
  "admin_banned_words",
  "admin_business_plan",
  "admin_business_plan_access_audit",
  "admin_business_plan_audit",
  "admin_business_plan_grant",
  "admin_business_plan_receipt",
  "admin_business_plan_revision",
  "admin_cloud_workboard",
  "admin_cloud_workboard_audit",
  "admin_cloud_workboard_receipt",
  "admin_content_reports",
  "admin_final_submission",
  "admin_final_submission_audit",
  "admin_final_submission_receipt",
  "admin_member_test_accounts",
  "admin_nestjs_quality_board",
  "admin_nestjs_quality_history",
  "admin_production_change_audit",
  "admin_production_change_capture",
  "admin_production_change_request",
  "admin_promos",
  "admin_security_policies",
  "admin_workspace",
  "admin_workspace_access_audit",
  "admin_workspace_audit",
  "admin_workspace_business_grant",
  "admin_workspace_receipt",
  "app_setting",
  "business_inquiry",
  "character_canon_library",
  "character_chat_profile",
  "collection",
  "collection_item",
  "comic_world_library",
  "commerce_entitlement",
  "commerce_order",
  "commerce_payment_event",
  "commerce_product_price",
  "community_cafe",
  "community_cafe_ban",
  "community_cafe_invite",
  "community_cafe_join_request",
  "community_cafe_member",
  "community_cafe_moderation_log",
  "community_participation",
  "community_post_attachment",
  "corporate_payment",
  "corporate_quotation",
  "corporate_quotation_item",
  "corporate_tax_invoice",
  "creator_asset",
  "creator_asset_artifact",
  "creator_asset_artifact_set",
  "creator_asset_license_snapshot",
  "creator_asset_processing_run",
  "creator_asset_processing_step",
  "creator_asset_qa_report",
  "creator_asset_report",
  "creator_asset_rights_evidence",
  "creator_asset_storage_object",
  "creator_asset_storage_replica",
  "creator_asset_upload_session",
  "creator_business_profile",
  "creator_campaign",
  "creator_challenge",
  "creator_collab_application",
  "creator_collab_bookmark",
  "creator_collab_post",
  "creator_collab_report",
  "creator_collaboration_preference",
  "creator_collection_item",
  "creator_custom_voice",
  "creator_draft_collaboration_room",
  "creator_external_publication",
  "creator_follow",
  "creator_ip_proposal",
  "creator_marketplace_draft",
  "creator_marketplace_draft_revision",
  "creator_marketplace_entitlement_grant",
  "creator_marketplace_library_item",
  "creator_marketplace_package_moderation",
  "creator_marketplace_package_moderation_decision",
  "creator_marketplace_publish_gate",
  "creator_marketplace_release_artifact_binding",
  "creator_marketplace_release_availability",
  "creator_marketplace_resource",
  "creator_marketplace_resource_report",
  "creator_marketplace_resource_report_gate",
  "creator_marketplace_review_attachment",
  "creator_marketplace_review_curation",
  "creator_marketplace_review_curation_audit",
  "creator_portfolio_entry",
  "creator_profile",
  "creator_promotion_bookmark",
  "creator_promotion_comment",
  "creator_promotion_comment_like",
  "creator_promotion_post",
  "creator_promotion_report",
  "creator_role_workspace_preference",
  "creator_series",
  "creator_studio_personal_kit",
  "creator_support_application",
  "creator_support_offer",
  "creator_work",
  "creator_work_asset",
  "creator_work_asset_storage_reference",
  "creator_work_asset_tombstone",
  "creator_work_bookmark",
  "creator_work_catalog_asset_binding",
  "creator_work_collaboration_event",
  "creator_work_collaborator",
  "creator_work_comment",
  "creator_work_comment_like",
  "creator_work_crdt_node_load",
  "creator_work_crdt_raster_checkpoint_job",
  "creator_work_crdt_snapshot",
  "creator_work_crdt_update",
  "creator_work_crdt_update_receipt",
  "creator_work_like",
  "creator_work_live_lock",
  "creator_work_live_lock_clock",
  "creator_work_op_log",
  "creator_work_op_snapshot",
  "creator_work_production_workspace",
  "creator_work_publication",
  "creator_work_publication_media",
  "creator_work_raster_asset",
  "creator_work_release",
  "creator_work_release_approval",
  "creator_work_report",
  "creator_work_review_feedback",
  "creator_work_review_link",
  "creator_work_revision",
  "creator_work_scoped_write_policy",
  "creator_work_scoped_write_receipt",
  "creator_work_team_comment_activity",
  "creator_work_team_comment_message",
  "creator_work_team_comment_mutation",
  "creator_work_team_comment_read",
  "creator_work_team_comment_thread",
  "customer_support_ai_attempt",
  "customer_support_conversation",
  "customer_support_message",
  "cuts_clip_like",
  "cuts_clip_view",
  "education_assignment",
  "education_canvas_connection",
  "education_canvas_feedback_delivery",
  "education_canvas_rubric_mapping",
  "education_class",
  "education_class_invite",
  "education_class_member",
  "education_conversation_share",
  "education_grade",
  "education_institution",
  "education_lesson_plan",
  "education_license_ledger",
  "education_lti_context",
  "education_lti_launch",
  "education_lti_platform",
  "education_lti_resource_link",
  "education_portfolio_export",
  "education_submission",
  "fan_post",
  "fan_post_like",
  "fan_post_reply",
  "fan_post_report",
  "feedback_post",
  "feedback_reply",
  "feedback_vote",
  "ip_governance_issued_trust_seals",
  "ip_governance_title_revocations",
  "marketplace_seller_settlement",
  "marketplace_seller_settlement_item",
  "member_level",
  "member_message",
  "member_message_block",
  "member_message_participant",
  "member_message_preference",
  "member_message_report",
  "member_message_thread",
  "membership_grant",
  "membership_notice",
  "membership_policy_change",
  "membership_policy_override",
  "membership_resource_state",
  "membership_resource_usage_event",
  "membership_reward_reversal",
  "monetization_plan",
  "org_worldview",
  "org_worldview_change",
  "org_worldview_character",
  "org_worldview_work_link",
  "organization_sso_provider",
  "personal_cloud_connection",
  "production_binary_lock",
  "production_cut_slice",
  "production_episode_voice_commentary",
  "production_integration_connection",
  "production_integration_oauth_state",
  "production_integration_receipt",
  "production_operation_policy",
  "production_operation_policy_audit",
  "production_operation_policy_receipt",
  "production_organization",
  "production_organization_audit",
  "production_organization_invite",
  "production_organization_link",
  "production_organization_member",
  "production_organization_notice",
  "production_organization_receipt",
  "production_project",
  "production_project_event",
  "production_project_mutation_receipt",
  "production_push_subscription",
  "production_qa_inspection",
  "production_royalty_ledger",
  "production_stage_gate",
  "production_stage_gate_audit",
  "production_stage_gate_decision",
  "production_stage_gate_receipt",
  "production_stage_gate_round",
  "production_team_audit",
  "production_team_invite",
  "production_team_member",
  "production_team_project",
  "production_team_receipt",
  "production_team_workspace",
  "rating",
  "read",
  "revenue_ledger",
  "review",
  "review_like",
  "review_reply",
  "service_incident",
  "session",
  "shared_library_placement",
  "socket_io_attachments",
  "studio_ai_comic_director_approval",
  "studio_ai_comic_director_artifact",
  "studio_ai_comic_director_job",
  "studio_ai_comic_director_job_event",
  "studio_ai_comic_director_session",
  "studio_ai_daily_quota",
  "studio_ai_global_daily_quota",
  "studio_ai_request_gate",
  "studio_ai_request_receipt",
  "studio_ai_usage_ledger",
  "studio_ai_visual_bible_revision",
  "studio_artifact",
  "studio_bg3d_bundle_artifact",
  "studio_bg3d_bundle_revision",
  "studio_blob",
  "studio_candidate_decision_document",
  "studio_capability_ledger",
  "studio_compatibility_report",
  "studio_external_file_binding",
  "studio_godot_space_background",
  "studio_godot_space_layout",
  "studio_identity_anchor_bible",
  "studio_layered_stage_job",
  "studio_mutation_receipt",
  "studio_operation",
  "studio_pinned_review_decision",
  "studio_pinned_review_feedback",
  "studio_pinned_review_share",
  "studio_project_graph",
  "studio_project_library_entry",
  "studio_project_member",
  "studio_recording_booth_asset",
  "studio_review",
  "studio_review_comment",
  "studio_review_comment_assignee",
  "studio_review_delivery",
  "studio_review_delivery_event",
  "studio_review_policy",
  "studio_review_policy_event",
  "studio_review_reviewer",
  "studio_review_voice_note",
  "studio_revision",
  "studio_revision_blob",
  "studio_revision_parent",
  "studio_scenario_dispatch",
  "studio_scenario_project",
  "studio_scene_card_document",
  "studio_space_poll",
  "studio_space_poll_vote",
  "studio_story_conti_document",
  "studio_story_stage_pipeline",
  "studio_story_structure_map",
  "studio_upload_session",
  "studio_upload_session_chunk",
  "studio_virtual_space_booking",
  "studio_virtual_space_custom_furniture",
  "studio_virtual_space_decoration_layout",
  "studio_virtual_space_gallery_like",
  "studio_virtual_space_waitlist_entry",
  "studio_work_vrm_cut",
  "subscription",
  "supporter_funding_setting",
  "supporter_payment",
  "team_subscription",
  "team_subscription_charge",
  "toonspectrum_schema_migration",
  "traffic_page_view",
  "traffic_session",
  "traffic_share_event",
  "user",
  "verificationToken",
  "wallet_account",
  "wallet_ledger_entry",
  "wallet_lot",
  "wallet_reservation",
  "wallet_reservation_allocation",
] as const;

/**
 * Only cutovers that cannot be proven by a final-looking Drizzle schema use the durable ledger.
 * 대부분의 0018+ migration은 릴레이션·capability로 증명한다. 불변 ordinal을 쓰는 0030은 원장으로도 보호한다.
 * 인덱스 전용 0029는 운영 capability 검증기가 확인한다.
 * Likewise 0065-0067 never write this legacy cutover ledger. Their schemas are checked via
 * required product relations and their exact checksums via toonspectrum_ops.deployment_migration.
 * Requiring fabricated legacy rows would permanently reject a correctly migrated database.
 */
export const REQUIRED_DATABASE_MIGRATIONS = [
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
] as const;

export interface SchemaCatalogRow {
  relationNames: string[] | null;
  adminColumnsReady: boolean;
  customerSupportAclReady: boolean;
  authUserColumnsReady: boolean;
  authUserConstraintsReady: boolean;
  authUserStatusIndexReady: boolean;
  authAccountColumnsReady: boolean;
  authAccountConstraintsReady: boolean;
  authAccountUserIndexReady: boolean;
  authRuntimeDmlReady: boolean;
  personalCloudConnectionAclReady: boolean;
  marketplaceResourceAclReady: boolean;
  marketplaceResourceLifecycleTriggerReady: boolean;
  marketplaceResourceTimestampPrecisionReady: boolean;
  marketplaceCloudLibraryAclReady: boolean;
  marketplaceCloudLibraryTriggerReady: boolean;
  marketplacePackageModerationAclReady: boolean;
  marketplacePackageModerationTriggerReady: boolean;
  marketplacePublishGateAclReady: boolean;
  marketplaceReportAclReady: boolean;
  marketplaceReportGateAclReady: boolean;
  marketplaceSearchGenerated: boolean;
  marketplaceSearchIndexReady: boolean;
  marketplaceTagIndexReady: boolean;
  commentActivityReanchorReady: boolean;
  commentMutationReanchorReady: boolean;
  commentMutationMessageNullable: boolean;
  commentVisibilityReady: boolean;
  trigramExtensionReady: boolean;
}

export type DatabaseCapabilityKey =
  | "authSession"
  | "communityRead"
  | "communityWrite"
  | "marketplaceRead"
  | "studioProjectRead"
  | "studioCloudSave"
  | "realtimeCollaboration"
  | "publishing"
  | "serverAi";

export type CapabilitySchemaReadiness = Readonly<Record<DatabaseCapabilityKey, boolean>>;

/**
 * 각 사용자 노출 기능이 실제로 의존하는 핵심 public 테이블 집합.
 * 전역 `/api/health/ready`는 여전히 REQUIRED_DATABASE_RELATIONS 전체를 엄격히 요구하되,
 * `/api/health/capabilities`는 무관한 신규 도메인 테이블(교육·법인 정산·관리 보드 등)의
 * 마이그레이션 지연만으로 핵심 사용자 기능 전체가 제한 상태로 번지지 않게 격리한다.
 */
export const CAPABILITY_REQUIRED_RELATIONS: Readonly<
  Record<DatabaseCapabilityKey, readonly (typeof REQUIRED_DATABASE_RELATIONS)[number][]>
> = {
  authSession: ["account", "session", "user", "verificationToken"],
  communityRead: ["community_cafe", "creator_work", "fan_post", "feedback_post", "review"],
  communityWrite: [
    "community_cafe",
    "creator_work",
    "fan_post",
    "fan_post_reply",
    "feedback_post",
    "review",
    "review_reply",
  ],
  marketplaceRead: [
    "creator_asset",
    "creator_marketplace_library_item",
    "creator_marketplace_resource",
  ],
  studioProjectRead: ["creator_work", "studio_project_graph", "studio_revision"],
  studioCloudSave: ["creator_work", "studio_blob", "studio_project_graph", "studio_revision"],
  realtimeCollaboration: [
    "creator_work_crdt_snapshot",
    "creator_work_crdt_update",
    "creator_work_live_lock",
    "socket_io_attachments",
  ],
  publishing: ["creator_series", "creator_work", "creator_work_publication", "creator_work_release"],
  serverAi: ["studio_ai_daily_quota", "studio_ai_request_gate", "studio_ai_usage_ledger"],
};

/**
 * 0044(`creator_work_entitlement_authorization`)는 0041의 `AFTER` 트리거를
 * `BEFORE INSERT OR UPDATE` + 행별 권한/유효기간/증거 무결성 검사 함수로 교체한다.
 * `toonspectrum_schema_migration` 원장을 쓰지 않으므로 `querySchemaCatalog`가
 * `creator_work_catalog_asset_binding`을 준비 완료로 인정하기 전에 이 정의를 직접 확인한다.
 */
export const CREATOR_WORK_CATALOG_ASSET_ENTITLEMENT_READY_SQL = `
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_trigger AS entitlement_trigger
    JOIN pg_catalog.pg_proc AS entitlement_function
      ON entitlement_function.oid = entitlement_trigger.tgfoid
    WHERE entitlement_trigger.tgrelid =
      to_regclass('public.creator_work_catalog_asset_binding')
      AND entitlement_trigger.tgname =
        'creator_work_catalog_asset_entitlement'
      AND NOT entitlement_trigger.tgisinternal
      AND entitlement_trigger.tgenabled IN ('O', 'A')
      AND (entitlement_trigger.tgtype & 23) = 23
      AND (entitlement_trigger.tgtype & 64) = 0
      AND entitlement_function.pronamespace = pg_catalog.to_regnamespace('public')
      AND entitlement_function.proname =
        'enforce_creator_work_catalog_asset_entitlement'
      AND pg_catalog.pg_get_functiondef(entitlement_function.oid)
        LIKE '%creator_work_catalog_asset_binding_entitlement_authorization%'
      AND pg_catalog.pg_get_functiondef(entitlement_function.oid)
        LIKE '%creator_work_catalog_asset_binding_entitlement_evidence%'
      AND pg_catalog.pg_get_functiondef(entitlement_function.oid)
        LIKE '%creator_work_catalog_asset_binding_entitlement_release%'
  )
`;
