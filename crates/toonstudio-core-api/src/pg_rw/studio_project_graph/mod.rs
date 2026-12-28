#![forbid(unsafe_code)]
//! `studio_project_graph` 도메인(`0064`, `0082`, `0083`, `0087`, `0088`, `0090`, `0093`, `0099`,
//! `0102`, `0116`, `0119`, `0131`, `0168`) PostgreSQL 17 직접 읽기/쓰기 저장소.
//!
//! - 런타임 DDL 금지: 테이블·인덱스·트리거·RLS 정책은 배포 migration만 소유한다.
//! - `with_query_client` 읽기 경로는 `FOR SHARE`/`FOR UPDATE`/advisory lock 없이 비잠금으로 유지한다.
//! - `creator_work`(`createdAt`, `updatedAt`)와 `"user"` 시각 컬럼은 naive UTC(`timestamp without time zone`)다.
//!   읽기 시 `AT TIME ZONE` 이중 시프트 없이 `to_char(col, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`를 쓴다.
//!   반면 `creator_work."deletedAt"`, `creator_work_collaborator.*`, `0064`~`0168` 전 테이블은 `timestamptz`다.
//! - `0064`/`0082`/`0083`/`0087`/`0088`/`0090`/`0102`/`0116`/`0168` 불변·검증 트리거 오류(`P0001`/`23514`/`55000`)는
//!   원시 SQLSTATE·제약명·DSN을 숨긴 `PgRwError::Conflict`로 매핑한다.

pub mod access_and_core;
pub mod capture_attestation;
pub mod capture_preview_objects;
pub mod capture_scoped_write;
pub mod capture_status;
pub mod capture_write;
mod capture_write_commit;
mod capture_write_storage;
pub mod core_graph_reviews;
mod core_graph_revisions;
pub mod core_graph_routes;
mod core_mutations;
pub mod deliveries;
pub mod handoff_envelope_basis;
mod handoff_envelope_schema;
pub mod handoff_envelopes;
pub mod media_assets;
mod pinned_shares;
mod review_policy_and_compat;
pub mod reviews_and_policy;
pub mod shares;
pub mod work_sessions;
mod world_acoustic;
mod world_acoustic_ops;
mod world_acoustic_proofs;
pub mod world_acoustic_sessions;
pub mod world_and_sessions;
pub mod world_conversation;
mod world_conversation_store;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::pg_rw::PgRwError;

pub const STATEMENT_TIMEOUT_LOCAL_SQL: &str = "SET LOCAL statement_timeout = 4500";
pub const MAX_IDENTIFIER_CHARS: usize = 160;
pub const STUDIO_WORLD_ARTIFACT_PREFIX: &str = "studio-world-";
pub const STUDIO_WORK_SESSION_ARTIFACT_PREFIX: &str = "studio-work-session:";

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const FORBIDDEN_MSG: &str = "이 작업을 수행할 권한이 없어요.";
pub const NOT_FOUND_MSG: &str = "대상을 찾을 수 없어요.";
pub const INVALID_INPUT_MSG: &str = "요청 입력 내용을 확인해 주세요.";
pub const CONFLICT_MSG: &str = "요청 상태가 충돌했어요. 다시 확인한 뒤 시도해 주세요.";
pub const IMMUTABLE_MSG: &str = "고정된 기록은 변경하거나 삭제할 수 없어요.";
pub const INVARIANT_MSG: &str = "스튜디오 데이터 무결성 규칙에 맞지 않는 요청이에요.";
pub const SCHEMA_UNAVAILABLE_MSG: &str =
    "스튜디오 프로젝트 저장소를 준비하는 중이에요. 잠시 후 다시 시도해 주세요.";
pub const STORE_UNAVAILABLE_MSG: &str =
    "스튜디오 프로젝트 저장소를 일시적으로 사용할 수 없어요. 잠시 후 다시 시도해 주세요.";
pub const ROW_DECODE_ERR_MSG: &str = "studio project graph row decode error";

/// 행 디코딩 실패를 원시 오류·컬럼명 없이 고정 메시지로 축약한다.
pub fn decode_err(_err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(ROW_DECODE_ERR_MSG.to_string())
}

pub(crate) fn conflict(code: &'static str, message: &'static str) -> PgRwError {
    PgRwError::Conflict {
        code: Some(code.to_string()),
        message: message.to_string(),
        details: None,
    }
}

/// PostgreSQL 오류를 원시 SQLSTATE·DSN·제약 원문 없이 도메인 `PgRwError`로 변환한다.
pub fn map_graph_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        return map_graph_sqlstate(db_err.code().code(), db_err.constraint());
    }
    PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string())
}

pub(crate) fn map_graph_sqlstate(code: &str, constraint: Option<&str>) -> PgRwError {
    match code {
        "23505" => match constraint.unwrap_or_default() {
            "studio_project_graph_work_unique" => {
                conflict("work_already_linked", "이미 프로젝트 그래프가 연결된 작품이에요.")
            }
            "studio_project_graph_pkey" => {
                conflict("project_exists", "같은 ID의 프로젝트가 이미 있어요.")
            }
            "studio_artifact_pkey" => {
                conflict("artifact_exists", "같은 ID의 아티팩트가 이미 있어요.")
            }
            "studio_revision_pkey" => {
                conflict("revision_exists", "같은 ID의 리비전이 이미 있어요.")
            }
            "studio_review_comment_pkey"
            | "studio_mutation_receipt_pkey"
            | "studio_review_delivery_operation_unique"
            | "studio_review_delivery_event_operation_unique"
            | "studio_pinned_review_share_operation_unique"
            | "studio_review_voice_note_operation_unique"
            | "studio_recording_booth_asset_operation_unique" => {
                conflict("studio_idempotency_conflict", "같은 요청 ID가 다른 내용으로 이미 처리됐어요.")
            }
            _ => conflict("studio_conflict", CONFLICT_MSG),
        },
        "23514" => conflict("studio_invariant_violation", INVARIANT_MSG),
        "P0001" | "55000" => conflict("studio_immutable_violation", IMMUTABLE_MSG),
        "23503" => conflict("studio_reference_invalid", "참조하는 대상이 없거나 삭제됐어요."),
        "22P02" | "22001" | "22003" | "22007" | "22008" | "22023" => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.to_string())
        }
        "25006" => conflict("studio_read_only_tx", CONFLICT_MSG),
        "40001" | "40P01" => {
            conflict("studio_retryable_conflict", "동시 변경과 충돌했어요. 다시 시도해 주세요.")
        }
        "42501" => PgRwError::Forbidden(FORBIDDEN_MSG.to_string()),
        "42P01" | "42703" | "42883" => PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string()),
        _ => PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string()),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollaborationAccess {
    pub view: bool,
    pub comment: bool,
    pub edit: bool,
    pub manage_members: bool,
    pub respond_invite: bool,
    pub owner: bool,
    pub role: Option<CollaborationRole>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CollaborationRole {
    Owner,
    Admin,
    Editor,
    Commenter,
    Viewer,
}

impl CollaborationRole {
    pub fn from_membership(raw: Option<&str>) -> Option<Self> {
        match raw {
            Some("admin") => Some(Self::Admin),
            Some("editor") => Some(Self::Editor),
            Some("commenter") => Some(Self::Commenter),
            Some("viewer") => Some(Self::Viewer),
            _ => None,
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Admin => "admin",
            Self::Editor => "editor",
            Self::Commenter => "commenter",
            Self::Viewer => "viewer",
        }
    }
}

/// `creator-collaboration.policy.ts`와 동일한 소유자/협업자 권한 계산.
pub fn resolve_collaboration_access(
    actor_user_id: &str,
    owner_user_id: &str,
    membership_role: Option<&str>,
    membership_status: Option<&str>,
) -> CollaborationAccess {
    if actor_user_id.is_empty() || owner_user_id.is_empty() {
        return CollaborationAccess {
            view: false,
            comment: false,
            edit: false,
            manage_members: false,
            respond_invite: false,
            owner: false,
            role: None,
        };
    }
    if actor_user_id == owner_user_id {
        return CollaborationAccess {
            view: true,
            comment: true,
            edit: true,
            manage_members: true,
            respond_invite: false,
            owner: true,
            role: Some(CollaborationRole::Owner),
        };
    }
    let role = CollaborationRole::from_membership(membership_role);
    match (role, membership_status) {
        (Some(r), Some("pending")) => CollaborationAccess {
            view: false,
            comment: false,
            edit: false,
            manage_members: false,
            respond_invite: true,
            owner: false,
            role: Some(r),
        },
        (Some(CollaborationRole::Admin), Some("active")) => CollaborationAccess {
            view: true,
            comment: true,
            edit: true,
            manage_members: true,
            respond_invite: false,
            owner: false,
            role: Some(CollaborationRole::Admin),
        },
        (Some(CollaborationRole::Editor), Some("active")) => CollaborationAccess {
            view: true,
            comment: true,
            edit: true,
            manage_members: false,
            respond_invite: false,
            owner: false,
            role: Some(CollaborationRole::Editor),
        },
        (Some(CollaborationRole::Commenter), Some("active")) => CollaborationAccess {
            view: true,
            comment: true,
            edit: false,
            manage_members: false,
            respond_invite: false,
            owner: false,
            role: Some(CollaborationRole::Commenter),
        },
        (Some(CollaborationRole::Viewer), Some("active")) => CollaborationAccess {
            view: true,
            comment: false,
            edit: false,
            manage_members: false,
            respond_invite: false,
            owner: false,
            role: Some(CollaborationRole::Viewer),
        },
        _ => CollaborationAccess {
            view: false,
            comment: false,
            edit: false,
            manage_members: false,
            respond_invite: false,
            owner: false,
            role,
        },
    }
}

pub(crate) fn has_control_chars(value: &str) -> bool {
    value.chars().any(|ch| {
        let cp = u32::from(ch);
        cp < 0x20 || (0x7f..=0x9f).contains(&cp)
    })
}

pub fn require_user_401(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if raw.contains('\0')
        || trimmed.is_empty()
        || trimmed.chars().count() > MAX_IDENTIFIER_CHARS
        || has_control_chars(trimmed)
    {
        return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn require_id(raw: &str, max_chars: usize) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if raw != trimmed
        || trimmed.is_empty()
        || trimmed.chars().count() > max_chars
        || has_control_chars(trimmed)
    {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(trimmed.to_string())
}

pub fn require_optional_id(raw: Option<&str>, max_chars: usize) -> Result<Option<String>, PgRwError> {
    match raw {
        Some(v) => require_id(v, max_chars).map(Some),
        None => Ok(None),
    }
}

pub fn require_sha256_hex(raw: &str) -> Result<String, PgRwError> {
    if raw.len() != 64 || !raw.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(raw.to_string())
}

pub fn require_uuid_v1_to_5(raw: &str) -> Result<String, PgRwError> {
    let bytes = raw.as_bytes();
    let valid_shape = bytes.len() == 36
        && bytes[8] == b'-'
        && bytes[13] == b'-'
        && bytes[18] == b'-'
        && bytes[23] == b'-'
        && (b'1'..=b'5').contains(&bytes[14])
        && matches!(bytes[19], b'8' | b'9' | b'a' | b'b')
        && bytes.iter().enumerate().all(|(idx, &b)| {
            matches!(idx, 8 | 13 | 18 | 23) || b.is_ascii_digit() || (b'a'..=b'f').contains(&b)
        });
    if !valid_shape {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(raw.to_string())
}

pub fn require_uuid_any(raw: &str) -> Result<String, PgRwError> {
    let bytes = raw.as_bytes();
    let valid_shape = bytes.len() == 36
        && bytes[8] == b'-'
        && bytes[13] == b'-'
        && bytes[18] == b'-'
        && bytes[23] == b'-'
        && bytes.iter().enumerate().all(|(idx, &b)| {
            matches!(idx, 8 | 13 | 18 | 23) || b.is_ascii_hexdigit()
        });
    if !valid_shape {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(raw.to_ascii_lowercase())
}

pub fn require_bounded_text(raw: &str, min_chars: usize, max_chars: usize) -> Result<String, PgRwError> {
    if raw.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    let len = raw.trim().chars().count();
    let full_len = raw.chars().count();
    if len < min_chars || full_len > max_chars {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(raw.to_string())
}

pub(crate) fn json_byte_len(value: &Value) -> usize {
    serde_json::to_vec(value).map_or(usize::MAX, |bytes| bytes.len())
}

pub(crate) fn json_has_exact_keys(value: &Value, expected: &[&str]) -> bool {
    let Some(obj) = value.as_object() else {
        return false;
    };
    obj.len() == expected.len() && expected.iter().all(|key| obj.contains_key(*key))
}

pub(crate) fn assert_generic_artifact_id(artifact_id: &str) -> Result<(), PgRwError> {
    if artifact_id.starts_with(STUDIO_WORLD_ARTIFACT_PREFIX)
        || artifact_id.starts_with(STUDIO_WORK_SESSION_ARTIFACT_PREFIX)
    {
        return Err(conflict(
            "dedicated_endpoint_required",
            "전용 권한 엔드포인트가 필요한 예약 아티팩트예요.",
        ));
    }
    Ok(())
}

pub(crate) fn require_timestamptz_text(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if crate::crypto::parse_iso8601_ms(trimmed).is_none() {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
pub fn assert_no_runtime_ddl(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in [
        "CREATE ",
        "ALTER ",
        "DROP ",
        "TRUNCATE ",
        "GRANT ",
        "REVOKE ",
        "DISABLE ROW LEVEL SECURITY",
        "SET ROLE ",
    ] {
        assert!(!upper.contains(kw), "unexpected DDL/role keyword {kw} in SQL: {sql_text}");
    }
}

#[cfg(test)]
pub fn assert_lock_free_read_sql(sql_text: &str) {
    let upper = sql_text.to_ascii_uppercase();
    for kw in [
        "FOR SHARE",
        "FOR UPDATE",
        "FOR NO KEY UPDATE",
        "FOR KEY SHARE",
        "SKIP LOCKED",
        "PG_ADVISORY_",
        "INSERT ",
        "UPDATE ",
        "DELETE ",
    ] {
        assert!(
            !upper.contains(kw),
            "unexpected lock/write keyword {kw} in read SQL: {sql_text}"
        );
    }
}

/// 조인된 `creator_work`(`createdAt`, `updatedAt`) 및 `"user"`의 naive UTC 컬럼을
/// `AT TIME ZONE`으로 이중 시프트하지 않았는지 검증한다.
#[cfg(test)]
pub fn assert_naive_utc_join_safe(sql_text: &str) {
    let lower = sql_text.to_ascii_lowercase();
    for expr in [
        r#"w."createdat" at time zone"#,
        r#"w."updatedat" at time zone"#,
        r#"work."createdat" at time zone"#,
        r#"work."updatedat" at time zone"#,
        r#"u."createdat" at time zone"#,
        r#"u."updatedat" at time zone"#,
        r#"u."emailverified" at time zone"#,
        r#"u."suspendedat" at time zone"#,
        r#"u."deletedat" at time zone"#,
        r#"author."createdat" at time zone"#,
        r#"author."updatedat" at time zone"#,
        r#"actor."createdat" at time zone"#,
        r#"actor."updatedat" at time zone"#,
    ] {
        assert!(!lower.contains(expr), "double-shifted naive UTC join column {expr}: {sql_text}");
    }
}

#[cfg(test)]
pub fn assert_sequential_placeholders(sql_text: &str, expected_count: usize) {
    let mut found = std::collections::BTreeSet::new();
    let bytes = sql_text.as_bytes();
    let (mut in_single, mut i) = (false, 0);
    while i < bytes.len() {
        if bytes[i] == b'\'' {
            in_single = !in_single;
            i += 1;
            continue;
        }
        if !in_single && bytes[i] == b'$' {
            let start = i + 1;
            let mut end = start;
            while end < bytes.len() && bytes[end].is_ascii_digit() {
                end += 1;
            }
            if end > start {
                if let Ok(num) = sql_text[start..end].parse::<usize>() {
                    found.insert(num);
                }
                i = end;
                continue;
            }
        }
        i += 1;
    }
    let expected: std::collections::BTreeSet<usize> = (1..=expected_count).collect();
    assert_eq!(found, expected, "placeholder mismatch in SQL: {sql_text}");
}

#[cfg(test)]
pub fn assert_no_secret_projection(sql_text: &str, forbidden_cols: &[&str]) {
    let lower = sql_text.to_ascii_lowercase();
    if let Some(after_select) = lower.strip_prefix("select ") {
        let bytes = after_select.as_bytes();
        let mut depth = 0_usize;
        let mut from_idx = after_select.len();
        for i in 0..bytes.len() {
            match bytes[i] {
                b'(' => depth += 1,
                b')' => depth = depth.saturating_sub(1),
                _ if depth == 0 && after_select[i..].starts_with(" from ") => {
                    from_idx = i;
                    break;
                }
                _ => {}
            }
        }
        let projection = &after_select[..from_idx];
        for (col_idx, col) in forbidden_cols.iter().enumerate() {
            let needle = col.to_ascii_lowercase();
            assert!(!projection.contains(&needle), "forbidden column #{col_idx} in SELECT");
        }
    }
    if let Some(idx) = lower.find(" returning ") {
        let returning = &lower[idx..];
        for (col_idx, col) in forbidden_cols.iter().enumerate() {
            let needle = col.to_ascii_lowercase();
            assert!(!returning.contains(&needle), "forbidden column #{col_idx} in RETURNING");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_immutability_and_invariant_sqlstates_without_leaks() {
        assert_eq!(
            map_graph_sqlstate("P0001", None),
            conflict("studio_immutable_violation", IMMUTABLE_MSG)
        );
        assert_eq!(
            map_graph_sqlstate("55000", None),
            conflict("studio_immutable_violation", IMMUTABLE_MSG)
        );
        assert_eq!(
            map_graph_sqlstate("23514", None),
            conflict("studio_invariant_violation", INVARIANT_MSG)
        );
        assert_eq!(
            map_graph_sqlstate("23505", Some("studio_project_graph_work_unique")),
            conflict("work_already_linked", "이미 프로젝트 그래프가 연결된 작품이에요.")
        );
        assert_eq!(
            map_graph_sqlstate("23505", Some("studio_review_voice_note_operation_unique")),
            conflict(
                "studio_idempotency_conflict",
                "같은 요청 ID가 다른 내용으로 이미 처리됐어요."
            )
        );
        assert_eq!(
            map_graph_sqlstate("42501", None),
            PgRwError::Forbidden(FORBIDDEN_MSG.to_string())
        );
        assert_eq!(
            map_graph_sqlstate("42P01", None),
            PgRwError::Unavailable(SCHEMA_UNAVAILABLE_MSG.to_string())
        );
        assert_eq!(
            map_graph_sqlstate("08006", None),
            PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.to_string())
        );
        for msg in [
            ROW_DECODE_ERR_MSG,
            SCHEMA_UNAVAILABLE_MSG,
            STORE_UNAVAILABLE_MSG,
            INVALID_INPUT_MSG,
            CONFLICT_MSG,
            IMMUTABLE_MSG,
            INVARIANT_MSG,
        ] {
            for leaked in ["postgres://", "SQLSTATE", "objectPath", "tokenHash", "passwordHash"] {
                assert!(!msg.contains(leaked), "leaked {leaked:?} in {msg:?}");
            }
        }
    }

    #[test]
    fn resolves_collaboration_roles_and_validates_identifiers() {
        let owner = resolve_collaboration_access("u1", "u1", None, None);
        assert!(owner.owner && owner.manage_members && owner.edit && owner.comment && owner.view);
        let editor = resolve_collaboration_access("u2", "u1", Some("editor"), Some("active"));
        assert!(editor.edit && editor.comment && editor.view && !editor.manage_members);
        let pending = resolve_collaboration_access("u2", "u1", Some("admin"), Some("pending"));
        assert!(!pending.view && pending.respond_invite);
        assert!(require_user_401("  ").is_err());
        assert!(require_id("bad\nid", 160).is_err());
        assert!(require_sha256_hex(&"a".repeat(64)).is_ok());
        assert!(require_sha256_hex(&"A".repeat(64)).is_err());
        assert!(require_uuid_v1_to_5("550e8400-e29b-41d4-a716-446655440000").is_ok());
        assert!(require_uuid_v1_to_5("550e8400-e29b-61d4-a716-446655440000").is_err());
        assert!(assert_generic_artifact_id("studio-world-abc").is_err());
        assert!(assert_generic_artifact_id("studio-work-session:abc").is_err());
        assert!(assert_generic_artifact_id("artifact-normal-1").is_ok());
    }
}
