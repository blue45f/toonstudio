//! 관리자 보드 운영 읽기 전용 감사의 정본 스키마·허용목록·SQL 가드 (`scripts/onpod-admin-db-audit-payload.mjs` 패리티).

use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};

use super::{is_lowercase_hex_len, is_valid_migration_id};

pub const MAX_AUDIT_RELATIONS: usize = 19;
pub const MAX_CATALOG_ROWS: usize = 2048;

pub const ADMIN_BOARD_RELATIONS: [&str; MAX_AUDIT_RELATIONS] = [
    "admin_workspace",
    "admin_workspace_audit",
    "admin_workspace_receipt",
    "admin_workspace_business_grant",
    "admin_workspace_access_audit",
    "admin_business_plan",
    "admin_business_plan_revision",
    "admin_business_plan_audit",
    "admin_business_plan_receipt",
    "admin_business_plan_grant",
    "admin_business_plan_access_audit",
    "admin_nestjs_quality_board",
    "admin_nestjs_quality_history",
    "admin_cloud_workboard",
    "admin_cloud_workboard_audit",
    "admin_cloud_workboard_receipt",
    "admin_ai_operations_board",
    "admin_ai_operations_audit",
    "admin_ai_operations_receipt",
];

pub const ALLOWED_COLUMN_TYPES: [&str; 8] = [
    "text",
    "integer",
    "bigint",
    "jsonb",
    "uuid",
    "boolean",
    "timestamp with time zone",
    "timestamp without time zone",
];

pub fn canonical_columns(relation: &str) -> Option<&'static str> {
    match relation {
        "admin_workspace" => Some("id revision payload payload_digest updated_by updated_at operations_revision operations_updated_at business_revision business_updated_at business_owner_user_id"),
        "admin_workspace_audit" => Some("board_id revision actor_user_id action before_digest after_digest occurred_at scope scope_revision"),
        "admin_workspace_receipt" => Some("board_id actor_user_id mutation_id request_digest accepted_revision accepted_at scope accepted_scope_revision"),
        "admin_workspace_business_grant" => Some("board_id user_id can_write can_export granted_by updated_at revoked_at"),
        "admin_workspace_access_audit" => Some("id board_id actor_user_id subject_user_id action mutation_id request_digest can_write can_export occurred_at"),
        "admin_business_plan" => Some("id revision payload updated_at owner_user_id"),
        "admin_business_plan_revision" => Some("revision payload created_at"),
        "admin_business_plan_audit" => Some("revision actor_user_id before_digest after_digest occurred_at"),
        "admin_business_plan_receipt" => Some("actor_user_id mutation_id request_digest accepted_revision created_at"),
        "admin_business_plan_grant" => Some("user_id can_write can_export granted_by updated_at revoked_at"),
        "admin_business_plan_access_audit" => Some("id actor_user_id action subject_user_id mutation_id request_digest can_write can_export occurred_at"),
        "admin_nestjs_quality_board" => Some("repository revision document updated_by updated_at"),
        "admin_nestjs_quality_history" => Some("repository revision actor_id mutation_id request_digest reason changed_task_ids snapshot_changed before_document after_document created_at"),
        "admin_cloud_workboard" => Some("owner_user_id board_id revision payload stored_at"),
        "admin_cloud_workboard_audit" => Some("owner_user_id board_id revision actor_user_id mutation_id before_digest after_digest task_count occurred_at"),
        "admin_cloud_workboard_receipt" => Some("owner_user_id board_id mutation_id request_digest accepted_revision"),
        "admin_ai_operations_board" => Some("id revision payload updated_at"),
        "admin_ai_operations_audit" => Some("revision actor_user_id before_digest after_digest occurred_at"),
        "admin_ai_operations_receipt" => Some("actor_user_id mutation_id request_digest accepted_revision"),
        _ => None,
    }
}

pub fn canonical_constraints(relation: &str) -> Option<&'static str> {
    match relation {
        "admin_workspace" => Some("admin_workspace_state_check admin_workspace_operations_scope_check admin_workspace_business_scope_check"),
        "admin_workspace_audit" => Some("admin_workspace_audit_before_check admin_workspace_audit_scope_check"),
        "admin_workspace_receipt" => Some("admin_workspace_receipt_scope_check"),
        "admin_workspace_business_grant" => Some("admin_workspace_grant_revoked_check"),
        "admin_workspace_access_audit" => Some("admin_workspace_access_event_check"),
        "admin_business_plan" => Some("admin_business_plan_singleton_check admin_business_plan_revision_check admin_business_plan_state_check"),
        "admin_business_plan_revision" => Some("admin_business_plan_snapshot_revision_check admin_business_plan_snapshot_payload_check"),
        "admin_business_plan_audit" => Some("admin_business_plan_audit_before_digest_check admin_business_plan_audit_after_digest_check"),
        "admin_business_plan_receipt" => Some("admin_business_plan_receipt_digest_check"),
        "admin_business_plan_grant" => Some("admin_business_plan_grant_revoked_check"),
        "admin_business_plan_access_audit" => Some("admin_business_plan_access_audit_request_unique admin_business_plan_access_audit_shape_check"),
        "admin_nestjs_quality_board" => Some("admin_nestjs_quality_board_document_check"),
        "admin_nestjs_quality_history" => Some("admin_nestjs_quality_history_mutation_unique admin_nestjs_quality_history_before_check admin_nestjs_quality_history_after_check"),
        "admin_cloud_workboard" => Some("admin_cloud_workboard_id_check admin_cloud_workboard_revision_check admin_cloud_workboard_payload_check admin_cloud_workboard_time_check"),
        "admin_cloud_workboard_audit" => Some("admin_cloud_workboard_audit_actor_check admin_cloud_workboard_audit_revision_check admin_cloud_workboard_audit_before_check admin_cloud_workboard_audit_after_check admin_cloud_workboard_audit_count_check"),
        "admin_cloud_workboard_receipt" => Some("admin_cloud_workboard_receipt_digest_check"),
        "admin_ai_operations_board" => Some("admin_ai_operations_board_singleton admin_ai_operations_board_revision admin_ai_operations_board_state admin_ai_operations_board_payload"),
        "admin_ai_operations_audit" => Some("admin_ai_operations_audit_revision admin_ai_operations_audit_before admin_ai_operations_audit_after"),
        "admin_ai_operations_receipt" => Some("admin_ai_operations_receipt_digest"),
        _ => None,
    }
}

pub fn canonical_triggers(relation: &str) -> Option<&'static str> {
    match relation {
        "admin_business_plan" => Some("admin_business_plan_delete_guard admin_business_plan_truncate_guard"),
        "admin_business_plan_revision" => Some("admin_business_plan_revision_immutable admin_business_plan_revision_truncate_guard"),
        "admin_business_plan_audit" => Some("admin_business_plan_audit_immutable admin_business_plan_audit_truncate_guard"),
        "admin_business_plan_receipt" => Some("admin_business_plan_receipt_immutable admin_business_plan_receipt_truncate_guard"),
        "admin_business_plan_access_audit" => Some("admin_business_plan_access_audit_immutable admin_business_plan_access_audit_truncate_guard"),
        "admin_nestjs_quality_history" => Some("admin_nestjs_quality_history_immutable"),
        _ => None,
    }
}

pub fn split_names(raw: Option<&str>) -> Vec<&str> {
    raw.map(|s| s.split(' ').filter(|p| !p.is_empty()).collect())
        .unwrap_or_default()
}

pub fn is_safe_audit_sql(sql: &str) -> bool {
    if sql == "BEGIN READ ONLY" || sql == "ROLLBACK" {
        return true;
    }
    if sql.starts_with("SELECT ") || sql.starts_with("SELECT\n") || sql.starts_with("SELECT\t") {
        return !sql.contains(';');
    }
    for prefix in [
        "SET LOCAL statement_timeout = '",
        "SET LOCAL lock_timeout = '",
        "SET LOCAL idle_in_transaction_session_timeout = '",
    ] {
        if let Some(rest) = sql.strip_prefix(prefix) {
            if let Some(digits) = rest.strip_suffix("s'") {
                return !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit());
            }
        }
    }
    false
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditMigrationEntry {
    pub id: String,
    pub checksum: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditInput {
    pub expected_migrations: Vec<AuditMigrationEntry>,
    pub expected_relations: Vec<String>,
    #[serde(default)]
    pub columns: BTreeMap<String, String>,
    #[serde(default)]
    pub constraints: BTreeMap<String, String>,
    #[serde(default)]
    pub triggers: BTreeMap<String, String>,
}

pub fn parse_audit_input(raw: &str) -> Result<AuditInput, &'static str> {
    let input: AuditInput = serde_json::from_str(raw).map_err(|_| "AUDIT_PAYLOAD_FAILED")?;
    if input.expected_migrations.is_empty() || input.expected_migrations.len() > 512 {
        return Err("AUDIT_PAYLOAD_FAILED");
    }
    for entry in &input.expected_migrations {
        if !is_valid_migration_id(&entry.id) || !is_lowercase_hex_len(&entry.checksum, 64) {
            return Err("AUDIT_PAYLOAD_FAILED");
        }
    }
    let sequence: Vec<_> = input
        .expected_migrations
        .iter()
        .map(|entry| (entry.id.as_str(), entry.checksum.as_str()))
        .collect();
    if !super::migration_sequence::valid_expected_migration_sequence(&sequence) {
        return Err("AUDIT_PAYLOAD_FAILED");
    }
    if input.expected_relations.is_empty()
        || input.expected_relations.len() > ADMIN_BOARD_RELATIONS.len()
    {
        return Err("AUDIT_PAYLOAD_FAILED");
    }
    let mut seen = HashSet::new();
    for relation in &input.expected_relations {
        if !ADMIN_BOARD_RELATIONS.contains(&relation.as_str()) || !seen.insert(relation.as_str()) {
            return Err("AUDIT_PAYLOAD_FAILED");
        }
    }
    for (rel, val) in &input.columns {
        if canonical_columns(rel) != Some(val.as_str()) {
            return Err("AUDIT_PAYLOAD_FAILED");
        }
    }
    for (rel, val) in &input.constraints {
        if canonical_constraints(rel) != Some(val.as_str()) {
            return Err("AUDIT_PAYLOAD_FAILED");
        }
    }
    for (rel, val) in &input.triggers {
        if canonical_triggers(rel) != Some(val.as_str()) {
            return Err("AUDIT_PAYLOAD_FAILED");
        }
    }
    Ok(input)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditRuntime {
    pub image_sha: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditTls {
    pub enabled: bool,
    pub authorized: Option<bool>,
    pub protocol: Option<String>,
    pub peer_fingerprint_sha256: Option<String>,
    pub valid_from: Option<String>,
    pub valid_to: Option<String>,
    pub hostname_matches: Option<bool>,
    pub configured_mode: String,
    pub channel_binding_enforced: bool,
    pub migration_transport_verified: bool,
    pub limitation: &'static str,
    pub cert_observation: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditRole {
    pub superuser: Option<bool>,
    pub create_database: Option<bool>,
    pub create_role: Option<bool>,
    pub replication: Option<bool>,
    pub bypass_rls: Option<bool>,
    pub can_login: Option<bool>,
    pub owns_database: Option<bool>,
    pub session_matches: Option<bool>,
    pub membership_count: Option<u64>,
    pub configured_mode: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditDatabase {
    pub host_matched: bool,
    pub read_only: Option<bool>,
    pub rolled_back: bool,
    pub connection_closed: bool,
    pub tls: Option<AuditTls>,
    pub role: Option<AuditRole>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditLedgerEntry {
    pub id: String,
    pub checksum: Option<String>,
    pub state: &'static str,
    pub provenance: &'static str,
    pub release_sha: Option<String>,
    pub started_at: Option<String>,
    pub applied_at: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditComparison {
    pub id: String,
    pub status: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditMigrations {
    pub ledger_exists: Option<bool>,
    pub entries: Vec<AuditLedgerEntry>,
    pub unknown_rows_count: Option<u64>,
    pub truncated: bool,
    pub integrity: &'static str,
    pub order_valid: Option<bool>,
    pub comparisons: Vec<AuditComparison>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditColumnInfo {
    pub name: String,
    pub present: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub r#type: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub not_null: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub has_default: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub public_grant_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub other_role_grant_count: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditConstraintRequired {
    pub name: String,
    pub present: bool,
    pub validated: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditConstraints {
    pub count: usize,
    pub unvalidated_count: usize,
    pub type_counts: BTreeMap<&'static str, usize>,
    pub required: Vec<AuditConstraintRequired>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditTriggerRequired {
    pub name: String,
    pub present: bool,
    pub enabled: Option<&'static str>,
    pub expected_function: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditTriggers {
    pub count: usize,
    pub unknown_count: usize,
    pub required: Vec<AuditTriggerRequired>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEffectivePrivileges {
    pub select: Option<bool>,
    pub insert: Option<bool>,
    pub update: Option<bool>,
    pub delete: Option<bool>,
    pub truncate: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditRelationInfo {
    pub name: String,
    pub present: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rls: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub force_rls: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owned_by_current_role: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effective_privileges: Option<AuditEffectivePrivileges>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub public_grant_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub other_role_grant_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub policy_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub public_policy_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub columns: Option<Vec<AuditColumnInfo>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unknown_column_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub constraints: Option<AuditConstraints>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub triggers: Option<AuditTriggers>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditOwnershipEntry {
    pub name: String,
    pub status: &'static str,
    pub row_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owner_count: Option<Option<u64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_row_count: Option<Option<u64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_grant_count: Option<Option<u64>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditReport {
    pub schema_version: u8,
    pub mode: &'static str,
    pub status: &'static str,
    pub reason: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runtime: Option<AuditRuntime>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub database: Option<AuditDatabase>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub migrations: Option<AuditMigrations>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub durable_lock_count: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub catalog: Option<Vec<AuditRelationInfo>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ownership: Option<Vec<AuditOwnershipEntry>>,
}

impl AuditReport {
    pub fn payload_failed() -> Self {
        Self {
            schema_version: 1,
            mode: "read-only",
            status: "error",
            reason: Some("AUDIT_PAYLOAD_FAILED"),
            runtime: None,
            database: None,
            migrations: None,
            durable_lock_count: None,
            catalog: None,
            ownership: None,
        }
    }

    pub fn initial(expected_migrations: &[AuditMigrationEntry]) -> Self {
        Self {
            schema_version: 1,
            mode: "read-only",
            status: "error",
            reason: None,
            runtime: Some(AuditRuntime { image_sha: None }),
            database: Some(AuditDatabase {
                host_matched: false,
                read_only: None,
                rolled_back: false,
                connection_closed: false,
                tls: None,
                role: None,
            }),
            migrations: Some(AuditMigrations {
                ledger_exists: None,
                entries: Vec::new(),
                unknown_rows_count: None,
                truncated: false,
                integrity: "unknown",
                order_valid: None,
                comparisons: expected_migrations
                    .iter()
                    .map(|entry| AuditComparison {
                        id: entry.id.clone(),
                        status: "unknown",
                    })
                    .collect(),
            }),
            durable_lock_count: None,
            catalog: Some(Vec::new()),
            ownership: Some(Vec::new()),
        }
    }

    pub fn reset_unverified_migrations(&mut self) {
        if let Some(migrations) = self.migrations.as_mut() {
            for cmp in &mut migrations.comparisons {
                cmp.status = "unknown";
            }
            migrations.integrity = "unknown";
            migrations.order_valid = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use toonstudio_crypto_tls::crypto::sha256_hex;

    #[test]
    fn enforces_canonical_audit_allowlists_and_rejects_arbitrary_sql() {
        let csum = sha256_hex(b"SELECT 1;");
        let ok = serde_json::json!({
            "expectedMigrations": [{ "id": "0001_init", "checksum": csum }],
            "expectedRelations": ["admin_workspace"],
            "columns": { "admin_workspace": canonical_columns("admin_workspace").unwrap() },
            "constraints": { "admin_workspace": canonical_constraints("admin_workspace").unwrap() }
        })
        .to_string();
        assert!(parse_audit_input(&ok).is_ok());

        let bad_rel = serde_json::json!({
            "expectedMigrations": [{ "id": "0001_init", "checksum": csum }],
            "expectedRelations": ["user"]
        })
        .to_string();
        assert_eq!(parse_audit_input(&bad_rel).unwrap_err(), "AUDIT_PAYLOAD_FAILED");

        let bad_col = serde_json::json!({
            "expectedMigrations": [{ "id": "0001_init", "checksum": csum }],
            "expectedRelations": ["admin_workspace"],
            "columns": { "admin_workspace": "id password_hash" }
        })
        .to_string();
        assert_eq!(parse_audit_input(&bad_col).unwrap_err(), "AUDIT_PAYLOAD_FAILED");

        assert!(is_safe_audit_sql("BEGIN READ ONLY"));
        assert!(is_safe_audit_sql("ROLLBACK"));
        assert!(is_safe_audit_sql("SET LOCAL statement_timeout = '5s'"));
        assert!(is_safe_audit_sql("SELECT /*audit:session*/ 1"));
        assert!(!is_safe_audit_sql("SELECT 1; DROP TABLE users"));
        assert!(!is_safe_audit_sql("DELETE FROM admin_workspace"));
    }
}
