#![forbid(unsafe_code)]
//! 실시간 작업실 입장권 발급용 PostgreSQL 17 읽기 전용 인가 헬퍼 (`creator_work` · `creator_work_collaborator`).
//!
//! - 정본 스키마: `creator.schema.ts`, `0003_creator_work_collaboration.sql`,
//!   `0020_creator_draft_collaboration_room.sql`, `0027_creator_draft_atomic_publication.sql`.
//! - `creator_work` + `creator_draft_collaboration_room` LEFT JOIN 조회와 `creator_work_collaborator`
//!   조회 모두 순수 `SELECT`만 실행한다(`FOR SHARE`/`FOR UPDATE` 미사용 → transaction pooler `READ ONLY`
//!   트랜잭션에서도 SQLSTATE `25006` 없이 `PgRwPool::with_query_client`로 안전하게 동작).
//! - 프로젝트 공간 게스트 자격 검증은 `space_access` 훅으로 위임하며(`verify_guest_via_space_access` 제공),
//!   저장소 오류·비정상 상태·만료 임대는 모두 fail-closed(`Ok(None)`)로 수렴한다.
//! - 런타임 DDL 금지. DB 오류 원문(SQLSTATE·DSN·SQL 파라미터)은 고정 문구로 대체한다.

use serde_json::{json, Value};

use super::space_access::{
    verify_entry_code, verify_invite, ENTRY_CODE_ALPHABET, ENTRY_CODE_LENGTH, INVITE_TOKEN_LENGTH,
};
use crate::crypto::{parse_iso8601_ms, unix_timestamp_ms};
use crate::pg_rw::{PgRwError, PgRwPool};

pub const GUEST_SESSION_ID_LENGTH: usize = 16;
pub const UNAVAILABLE_MESSAGE: &str = "실시간 작업실 입장권 권한을 확인할 수 없어요.";

const SELECT_WORK_AUTH_SQL: &str = r#"SELECT w."id"::text, w."userId"::text, w."status"::text, w."hidden", d."status"::text, d."ownerUserId"::text, CASE WHEN d."expiresAt" IS NOT NULL THEN floor(extract(epoch FROM d."expiresAt") * 1000)::bigint ELSE NULL END, CASE WHEN d."expiresAt" IS NOT NULL THEN (d."expiresAt" > clk.ts) ELSE NULL END, (extract(epoch FROM date_trunc('milliseconds', clk.ts)) * 1000)::bigint FROM "creator_work" w CROSS JOIN (SELECT clock_timestamp() AS ts) AS clk LEFT JOIN "creator_draft_collaboration_room" d ON d."workId" = w."id" WHERE w."id" = $1::text AND w."deletedAt" IS NULL LIMIT 1"#;
const SELECT_COLLABORATOR_ROLE_SQL: &str = r#"SELECT "role"::text, "status"::text FROM "creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text LIMIT 1"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GuestAccessInput {
    Invite {
        token: String,
        guest_session_id: String,
    },
    EntryCode {
        code: String,
        guest_session_id: String,
    },
}

impl GuestAccessInput {
    pub fn guest_session_id(&self) -> &str {
        match self {
            Self::Invite { guest_session_id, .. } | Self::EntryCode { guest_session_id, .. } => {
                guest_session_id
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RealtimeCreatorCapabilities {
    pub view: bool,
    pub comment: bool,
    pub edit: bool,
    pub manage_members: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RealtimeAuthorizationGrant {
    pub role: &'static str,
    pub capabilities: RealtimeCreatorCapabilities,
    pub authorization_epoch_ms: u64,
    pub authorization_expires_at_ms: Option<u64>,
}

fn unavailable() -> PgRwError {
    PgRwError::Unavailable(UNAVAILABLE_MESSAGE.into())
}

fn map_pg_error(_err: tokio_postgres::Error) -> PgRwError {
    // SQLSTATE·DSN·SQL 파라미터를 응답이나 오류 메시지에 남기지 않는다.
    unavailable()
}

pub fn is_identifier(value: &str) -> bool {
    (1..=160).contains(&value.chars().count())
        && value == value.trim()
        && value.chars().all(|c| {
            let cp = u32::from(c);
            cp > 0x1f && !(0x7f..=0x9f).contains(&cp)
        })
}

pub fn is_canonical_scope(work_id: &str, room_id: &str) -> bool {
    work_id == room_id && is_identifier(work_id)
}

pub fn is_jam_scope(work_id: &str, room_id: &str) -> bool {
    if work_id != room_id {
        return false;
    }
    let Some((prefix, suffix)) = work_id
        .strip_prefix("work-instant-")
        .and_then(|rest| rest.split_once('-'))
    else {
        return false;
    };
    let is_token = |t: &str| t.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    (1..=16).contains(&prefix.len()) && suffix.len() == 4 && is_token(prefix) && is_token(suffix)
}

/// `creator-collaboration.policy.ts`의 active 상태 역할별 권한을 투영한다 (`respondInvite` 제외).
pub fn role_capabilities(role: &str) -> Option<(&'static str, RealtimeCreatorCapabilities)> {
    match role {
        "owner" => Some(("owner", RealtimeCreatorCapabilities { view: true, comment: true, edit: true, manage_members: true })),
        "admin" => Some(("admin", RealtimeCreatorCapabilities { view: true, comment: true, edit: true, manage_members: true })),
        "editor" => Some(("editor", RealtimeCreatorCapabilities { view: true, comment: true, edit: true, manage_members: false })),
        "commenter" => Some(("commenter", RealtimeCreatorCapabilities { view: true, comment: true, edit: false, manage_members: false })),
        "viewer" => Some(("viewer", RealtimeCreatorCapabilities { view: true, comment: false, edit: false, manage_members: false })),
        _ => None,
    }
}

pub fn validate_guest_access(guest: &GuestAccessInput) -> Option<GuestAccessInput> {
    let gsid = guest.guest_session_id();
    if gsid.len() != GUEST_SESSION_ID_LENGTH
        || !gsid.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
    {
        return None;
    }
    match guest {
        GuestAccessInput::Invite { token, guest_session_id } => {
            if token.len() != INVITE_TOKEN_LENGTH
                || !token.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
            {
                return None;
            }
            Some(GuestAccessInput::Invite {
                token: token.clone(),
                guest_session_id: guest_session_id.clone(),
            })
        }
        GuestAccessInput::EntryCode { code, guest_session_id } => {
            let normalized = code.trim().to_ascii_uppercase();
            if normalized.len() != ENTRY_CODE_LENGTH
                || !normalized.bytes().all(|b| ENTRY_CODE_ALPHABET.contains(&b))
            {
                return None;
            }
            Some(GuestAccessInput::EntryCode {
                code: normalized,
                guest_session_id: guest_session_id.clone(),
            })
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn resolve_draft_lease(
    draft_status: Option<&str>,
    draft_owner: Option<&str>,
    work_owner: &str,
    work_status: &str,
    work_hidden: bool,
    expires_at_ms: Option<i64>,
    is_unexpired: Option<bool>,
    now_ms: i64,
) -> Option<Option<u64>> {
    let Some(status) = draft_status else { return Some(None); };
    if draft_owner != Some(work_owner) { return None; }
    if status == "promoted" { return Some(None); }
    if status != "active" || work_status != "draft" || !work_hidden || is_unexpired != Some(true) {
        return None;
    }
    let exp = expires_at_ms.filter(|&ms| ms > now_ms && ms > 0)?;
    u64::try_from(exp).ok().map(Some)
}

fn extract_valid_expiry_ms(res: &Value, now_ms: u64) -> Option<u64> {
    if res.get("valid").and_then(Value::as_bool) != Some(true) {
        return None;
    }
    let raw = res.get("expiresAt").and_then(Value::as_str)?;
    let ms = parse_iso8601_ms(raw).filter(|&v| v > 0)?;
    u64::try_from(ms).ok().filter(|&v| v > now_ms)
}

/// `space_access` PG17 저장소로 프로젝트 공간 초대 토큰·입장코드를 검증하고 만료 시각(ms)을 돌려준다.
/// `verify_invite`는 읽기 전용이며 `verify_entry_code`는 시도 횟수 잠금을 갱신(`with_rw_tx`)한다.
pub fn verify_guest_via_space_access(
    pool: &PgRwPool,
    work_id: &str,
    guest: &GuestAccessInput,
) -> Result<Option<u64>, PgRwError> {
    let Some(normalized) = validate_guest_access(guest) else { return Ok(None); };
    if !is_identifier(work_id) { return Ok(None); }
    let payload = match normalized {
        GuestAccessInput::Invite { token, .. } => json!({
            "token": token,
            "context": { "kind": "project-space", "projectId": work_id },
        }),
        GuestAccessInput::EntryCode { code, .. } => json!({
            "spaceId": work_id,
            "code": code,
        }),
    };
    let raw = serde_json::to_vec(&payload).map_err(|_| unavailable())?;
    let result = match guest {
        GuestAccessInput::Invite { .. } => verify_invite(pool, &raw)?,
        GuestAccessInput::EntryCode { .. } => verify_entry_code(pool, &raw)?,
    };
    Ok(extract_valid_expiry_ms(&result, unix_timestamp_ms()))
}

/// `creator_work`(+ 선택 `creator_draft_collaboration_room`)와 `creator_work_collaborator`를
/// 읽기 전용(`with_query_client`, 잠금 없음)으로 조회해 실시간 티켓 인가 결정을 반환한다.
pub fn authorize_creator_work(
    pool: &PgRwPool,
    actor_user_id: &str,
    work_id: &str,
) -> Result<Option<RealtimeAuthorizationGrant>, PgRwError> {
    if !is_identifier(actor_user_id) || !is_identifier(work_id) {
        return Ok(None);
    }
    let actor = actor_user_id.to_owned();
    let work = work_id.to_owned();
    pool.with_query_client(move |client| Box::pin(async move {
        let Some(work_row) = client.query_opt(SELECT_WORK_AUTH_SQL, &[&work]).await.map_err(map_pg_error)? else {
            return Ok(None);
        };
        let row_work_id: String = work_row.try_get(0).map_err(map_pg_error)?;
        let owner_user_id: String = work_row.try_get(1).map_err(map_pg_error)?;
        let work_status: String = work_row.try_get(2).map_err(map_pg_error)?;
        let work_hidden: bool = work_row.try_get(3).map_err(map_pg_error)?;
        let draft_status: Option<String> = work_row.try_get(4).map_err(map_pg_error)?;
        let draft_owner: Option<String> = work_row.try_get(5).map_err(map_pg_error)?;
        let draft_expires_ms: Option<i64> = work_row.try_get(6).map_err(map_pg_error)?;
        let draft_unexpired: Option<bool> = work_row.try_get(7).map_err(map_pg_error)?;
        let now_ms: i64 = work_row.try_get(8).map_err(map_pg_error)?;
        if row_work_id != work || now_ms <= 0 {
            return Ok(None);
        }
        let Some(lease_expiry) = resolve_draft_lease(
            draft_status.as_deref(), draft_owner.as_deref(), &owner_user_id,
            &work_status, work_hidden, draft_expires_ms, draft_unexpired, now_ms,
        ) else {
            return Ok(None);
        };
        let epoch_ms = u64::try_from(now_ms).map_err(|_| unavailable())?.max(1);
        let role_str = if actor == owner_user_id {
            "owner".to_owned()
        } else {
            let Some(member_row) = client.query_opt(SELECT_COLLABORATOR_ROLE_SQL, &[&work, &actor]).await.map_err(map_pg_error)? else {
                return Ok(None);
            };
            let role: String = member_row.try_get(0).map_err(map_pg_error)?;
            let status: String = member_row.try_get(1).map_err(map_pg_error)?;
            if status != "active" {
                return Ok(None);
            }
            role
        };
        let Some((role, capabilities)) = role_capabilities(&role_str) else {
            return Ok(None);
        };
        Ok(Some(RealtimeAuthorizationGrant {
            role,
            capabilities,
            authorization_epoch_ms: epoch_ms,
            authorization_expires_at_ms: lease_expiry,
        }))
    }))
}

/// 표준 스코프·즉시 잼·프로젝트 공간 게스트(`check_space_guest` 훅)·저장 작품 ACL을 통합 판정한다.
/// 게스트 검증 훅 오류는 존재 여부 노출을 막기 위해 `Ok(None)`(거부)로 수렴한다.
pub fn authorize_ticket_access<F>(
    pool: &PgRwPool,
    actor_user_id: &str,
    work_id: &str,
    room_id: &str,
    workloads: &[String],
    guest: Option<&GuestAccessInput>,
    check_space_guest: F,
) -> Result<Option<RealtimeAuthorizationGrant>, PgRwError>
where
    F: FnOnce(&str, &GuestAccessInput) -> Result<Option<u64>, PgRwError>,
{
    if !is_canonical_scope(work_id, room_id) {
        return Ok(None);
    }
    let now_ms = unix_timestamp_ms();
    if is_jam_scope(work_id, room_id) {
        let Some((_, capabilities)) = role_capabilities("editor") else { return Ok(None); };
        return Ok(Some(RealtimeAuthorizationGrant {
            role: "editor",
            capabilities,
            authorization_epoch_ms: now_ms.max(1),
            authorization_expires_at_ms: None,
        }));
    }
    if let Some(raw_guest) = guest {
        let Some(normalized) = validate_guest_access(raw_guest) else { return Ok(None); };
        if actor_user_id != format!("guest:{}", normalized.guest_session_id())
            || workloads.is_empty()
            || !workloads.iter().all(|w| w == "presence")
        {
            return Ok(None);
        }
        let expires_at_ms = match check_space_guest(work_id, &normalized) {
            Ok(Some(ms)) => ms,
            Err(e @ (PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_))) => return Err(e),
            _ => return Ok(None),
        };
        if expires_at_ms <= now_ms {
            return Ok(None);
        }
        let Some((_, capabilities)) = role_capabilities("viewer") else { return Ok(None); };
        return Ok(Some(RealtimeAuthorizationGrant {
            role: "viewer",
            capabilities,
            authorization_epoch_ms: now_ms.max(1),
            authorization_expires_at_ms: Some(expires_at_ms),
        }));
    }
    authorize_creator_work(pool, actor_user_id, work_id)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 2] = [SELECT_WORK_AUTH_SQL, SELECT_COLLABORATOR_ROLE_SQL];

    fn has_keyword(sql: &str, keyword: &str) -> bool {
        let (bytes, needle) = (sql.as_bytes(), keyword.as_bytes());
        let is_ident = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
        let mut offset = 0;
        while let Some(pos) = sql[offset..].find(keyword) {
            let (start, end) = (offset + pos, offset + pos + needle.len());
            if (start == 0 || !is_ident(bytes[start - 1])) && (end == bytes.len() || !is_ident(bytes[end])) {
                return true;
            }
            offset = end;
        }
        false
    }

    #[test]
    fn sql_constants_are_read_only_ddl_free_and_lock_free() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            for forbidden in [
                "CREATE", "ALTER", "DROP", "TRUNCATE", "INSERT", "UPDATE", "DELETE", "GRANT",
                "REVOKE", "FOR SHARE", "FOR UPDATE",
            ] {
                assert!(!has_keyword(&upper, forbidden), "forbidden {forbidden} in {sql}");
            }
        }
        assert!(SELECT_WORK_AUTH_SQL.contains(r#"FROM "creator_work" w"#));
        assert!(SELECT_WORK_AUTH_SQL.contains(r#"LEFT JOIN "creator_draft_collaboration_room" d ON d."workId" = w."id""#));
        assert!(SELECT_WORK_AUTH_SQL.contains(r#"WHERE w."id" = $1::text AND w."deletedAt" IS NULL LIMIT 1"#));
        assert!(SELECT_COLLABORATOR_ROLE_SQL.contains(r#"FROM "creator_work_collaborator""#));
        assert!(SELECT_COLLABORATOR_ROLE_SQL.contains(r#"WHERE "workId" = $1::text AND "userId" = $2::text LIMIT 1"#));
    }

    #[test]
    fn validates_scopes_roles_guest_credentials_draft_leases_and_redaction() {
        assert!(is_canonical_scope("work-1", "work-1"));
        assert!(!is_canonical_scope("work-1", "work-2"));
        assert!(!is_canonical_scope(" work-1", " work-1"));
        assert!(is_jam_scope("work-instant-m5kabcde-i54w", "work-instant-m5kabcde-i54w"));
        assert!(!is_jam_scope("work-instant-m5kabcde-i54w", "other"));
        assert!(!is_jam_scope("work-instant-a-b-i54w", "work-instant-a-b-i54w"));
        assert_eq!(role_capabilities("viewer").unwrap().1, RealtimeCreatorCapabilities { view: true, comment: false, edit: false, manage_members: false });
        assert!(role_capabilities("commenter").unwrap().1.comment);
        assert!(!role_capabilities("editor").unwrap().1.manage_members);
        assert!(role_capabilities("admin").unwrap().1.manage_members);
        assert!(role_capabilities("owner").unwrap().1.manage_members);
        assert!(role_capabilities("guest").is_none());

        let gsid = "Ab3dEf6hJkLmNpQr";
        let token = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde";
        assert!(validate_guest_access(&GuestAccessInput::Invite { token: token.into(), guest_session_id: gsid.into() }).is_some());
        assert!(validate_guest_access(&GuestAccessInput::Invite { token: "short".into(), guest_session_id: gsid.into() }).is_none());
        let code_ok = validate_guest_access(&GuestAccessInput::EntryCode { code: " ab34ef ".into(), guest_session_id: gsid.into() }).unwrap();
        assert_eq!(code_ok, GuestAccessInput::EntryCode { code: "AB34EF".into(), guest_session_id: gsid.into() });
        for bad_code in ["AB04EF", "ABO4EF", "AB14EF", "ABI4EF", "AB34E"] {
            assert!(validate_guest_access(&GuestAccessInput::EntryCode { code: bad_code.into(), guest_session_id: gsid.into() }).is_none());
        }

        // Draft collaboration room lease matrix.
        assert_eq!(resolve_draft_lease(None, None, "o", "published", false, None, None, 1_000), Some(None));
        assert_eq!(resolve_draft_lease(Some("promoted"), Some("o"), "o", "published", false, None, None, 1_000), Some(None));
        assert_eq!(resolve_draft_lease(Some("active"), Some("o"), "o", "draft", true, Some(2_000), Some(true), 1_000), Some(Some(2_000)));
        assert_eq!(resolve_draft_lease(Some("active"), Some("other"), "o", "draft", true, Some(2_000), Some(true), 1_000), None);
        assert_eq!(resolve_draft_lease(Some("active"), Some("o"), "o", "published", true, Some(2_000), Some(true), 1_000), None);
        assert_eq!(resolve_draft_lease(Some("active"), Some("o"), "o", "draft", false, Some(2_000), Some(true), 1_000), None);
        assert_eq!(resolve_draft_lease(Some("active"), Some("o"), "o", "draft", true, Some(900), Some(false), 1_000), None);
        assert_eq!(resolve_draft_lease(Some("corrupt"), Some("o"), "o", "draft", true, Some(2_000), Some(true), 1_000), None);

        assert_eq!(extract_valid_expiry_ms(&json!({"valid": true, "expiresAt": "2026-08-01T00:00:00.000Z"}), 1_785_459_600_000), Some(1_785_542_400_000));
        assert_eq!(extract_valid_expiry_ms(&json!({"valid": true, "expiresAt": "2026-07-01T00:00:00.000Z"}), 1_785_459_600_000), None);
        assert_eq!(extract_valid_expiry_ms(&json!({"valid": false, "expiresAt": "2026-08-01T00:00:00.000Z"}), 1_785_459_600_000), None);
        assert_eq!(unavailable().to_string(), format!("postgres rw unavailable: {UNAVAILABLE_MESSAGE}"));
        assert!(!UNAVAILABLE_MESSAGE.contains("postgres://") && !UNAVAILABLE_MESSAGE.contains("SQLSTATE"));
    }
}
