/**
 * 빈 DB를 확인하고 런타임 로그인을 막은 부트스트랩에서만 호출한다.
 * 현재 Drizzle 스키마에 포함된 전방 migration 소유 테이블은 원본 SQL이
 * 제약·트리거까지 다시 만들도록 역사적 기준선 채택 전에 제거한다.
 */
const FORWARD_MIGRATION_TABLES = Object.freeze([
  "admin_announcements",
  "admin_audit_logs",
  "admin_banned_words",
  "admin_cloud_workboard_receipt",
  "admin_cloud_workboard_audit",
  "admin_cloud_workboard",
  "admin_workspace_access_audit", "admin_workspace_business_grant",
  "admin_workspace_receipt", "admin_workspace_audit", "admin_workspace",
  "admin_business_plan_access_audit", "admin_business_plan_grant",
  "admin_business_plan_receipt", "admin_business_plan_audit", "admin_business_plan_revision", "admin_business_plan",
  "admin_ai_operations_receipt", "admin_ai_operations_audit", "admin_ai_operations_board",
  "admin_nestjs_quality_history", "admin_nestjs_quality_board",
  "admin_content_reports",
  "admin_promos",
  "admin_security_policies",
  "creator_work_publication_media",
  "creator_work_asset_storage_reference",
  "creator_asset_storage_object",
  "creator_marketplace_library_item",
  "creator_marketplace_package_moderation",
  "creator_marketplace_package_moderation_decision",
  "creator_marketplace_publish_gate",
  "creator_marketplace_resource_report_gate",
  "creator_marketplace_resource_report",
  "creator_marketplace_resource",
  "creator_draft_collaboration_room",
  "personal_cloud_connection",
  "creator_marketplace_draft",
  "creator_marketplace_draft_revision",
  "creator_asset_upload_session",
  "creator_asset_processing_run",
  "creator_asset_processing_step",
  "creator_asset_artifact_set",
  "creator_asset_artifact",
  "creator_asset_qa_report",
  "creator_asset_license_snapshot",
  "creator_asset_rights_evidence",
  "creator_marketplace_release_artifact_binding",
  "creator_marketplace_release_availability",
  "creator_marketplace_entitlement_grant",
  "creator_work_catalog_asset_binding",
  // 0144가 만들고 0147·0152가 바꾸는 조직 SSO 제공자 테이블. Drizzle 기본
  // 스키마에도 같은 테이블이 있어 0147의 ADD CONSTRAINT가 이미 있는 제약과
  // 충돌한다. 경계에서 지워야 0144가 OIDC 형태로 다시 만들고 0147·0152가
  // 순서대로 적용된다. 이 테이블을 참조하는 외래키는 없다.
  "organization_sso_provider",
]);

export function buildForwardMigrationBoundarySql() {
  return `
DROP TABLE IF EXISTS
${FORWARD_MIGRATION_TABLES.map((table) => `  public.${table}`).join(",\n")}
CASCADE;
DROP EXTENSION IF EXISTS pg_trgm;
`;
}
