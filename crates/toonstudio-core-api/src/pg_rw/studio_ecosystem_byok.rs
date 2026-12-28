#![forbid(unsafe_code)]
//! `GET/POST /api/studio-ecosystem/handoff/byok/:workspaceId`용 PostgreSQL 17 읽기 전용 소유자 검증.
//!
//! - 정본 스키마: `0085_production_team_workspace.sql` (`production_team_workspace`,
//!   `production_team_member`, `REVOKE ALL FROM PUBLIC`) 및 `public."user"`.
//! - 순수 `SELECT`만 실행한다(`FOR SHARE`/`FOR UPDATE` 미사용 → transaction pooler `READ ONLY`
//!   트랜잭션에서도 SQLSTATE `25006` 없이 `PgRwPool::with_query_client`로 동작).
//! - DB 연결·쿼리·디코드 오류는 `Ok(false)`로 폴백하지 않고 `Err(PgRwError::Unavailable(_))`
//!   (HTTP `503`)로 fail-closed 한다. 런타임 DDL 금지.

use crate::pg_rw::{PgRwError, PgRwPool};

pub const WORKSPACE_ID_MAX_CHARS: usize = 128;

const INVALID_LOGIN_MSG: &str = "유효한 로그인이 필요해요.";
const INVALID_WORKSPACE_ID_MSG: &str = "작업방 ID를 확인해 주세요.";
const WORKSPACE_NOT_FOUND_MSG: &str = "접근 가능한 워크스페이스가 없어요.";
const OWNER_ONLY_MSG: &str = "작업방 소유자만 이 설정을 관리할 수 있어요.";
const UNAVAILABLE_MSG: &str = "워크스페이스 소유자 권한을 확인할 수 없어요.";

const SELECT_ACTIVE_USER_SQL: &str =
    r#"SELECT "id"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' LIMIT 1"#;

const SELECT_WORKSPACE_OWNER_SQL: &str = "SELECT w.owner_user_id::text, m.role::text FROM public.production_team_workspace AS w INNER JOIN public.production_team_member AS m ON m.workspace_id = w.id AND m.user_id = $1::text WHERE w.id = $2::text LIMIT 1";

fn unavailable() -> PgRwError {
    PgRwError::Unavailable(UNAVAILABLE_MSG.into())
}

fn map_pg_error(_err: tokio_postgres::Error) -> PgRwError {
    // SQLSTATE·DSN·SQL 파라미터를 노출하지 않고 항상 fail-closed 503으로 닫는다.
    unavailable()
}

fn normalize_actor_user_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(PgRwError::Forbidden(INVALID_LOGIN_MSG.into()));
    }
    Ok(trimmed.to_string())
}

pub fn normalize_workspace_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    let has_control = trimmed.chars().any(|c| {
        let cp = u32::from(c);
        cp <= 0x1f || (0x7f..=0x9f).contains(&cp)
    });
    if len == 0 || len > WORKSPACE_ID_MAX_CHARS || has_control {
        return Err(PgRwError::BadRequest(INVALID_WORKSPACE_ID_MSG.into()));
    }
    Ok(trimmed.to_string())
}

fn evaluate_owner_row(
    actor_user_id: &str,
    owner_user_id: &str,
    member_role: &str,
) -> Result<bool, PgRwError> {
    if actor_user_id.is_empty() || member_role != "owner" || owner_user_id != actor_user_id {
        return Err(PgRwError::Forbidden(OWNER_ONLY_MSG.into()));
    }
    Ok(true)
}

/// 활성 사용자 여부와 워크스페이스 정본 소유자(`owner_user_id == actor && role == 'owner'`)를
/// 순수 `SELECT`(`with_query_client`, 잠금 없음)로 확인한다.
///
/// - 검증 통과 시 `Ok(true)`를 반환한다(`Ok(false)`는 절대 반환하지 않는다).
/// - 비활성/미등록 사용자 또는 비소유자는 `Err(PgRwError::Forbidden(_))`.
/// - 존재하지 않거나 비멤버 워크스페이스는 `Err(PgRwError::NotFound(_))`.
/// - 모든 DB/디코드 오류는 fail-closed `Err(PgRwError::Unavailable(_))`(`503`)로 반환한다.
pub fn verify_workspace_owner(
    pool: &PgRwPool,
    actor_user_id: &str,
    workspace_id: &str,
) -> Result<bool, PgRwError> {
    let actor = normalize_actor_user_id(actor_user_id)?;
    let clean_workspace_id = normalize_workspace_id(workspace_id)?;

    pool.with_query_client(move |client| {
        Box::pin(async move {
            let user_row = client
                .query_opt(SELECT_ACTIVE_USER_SQL, &[&actor])
                .await
                .map_err(map_pg_error)?;
            if user_row.is_none() {
                return Err(PgRwError::Forbidden(INVALID_LOGIN_MSG.into()));
            }

            let ws_row = client
                .query_opt(SELECT_WORKSPACE_OWNER_SQL, &[&actor, &clean_workspace_id])
                .await
                .map_err(map_pg_error)?;
            let Some(row) = ws_row else {
                return Err(PgRwError::NotFound(WORKSPACE_NOT_FOUND_MSG.into()));
            };
            let owner_user_id: String = row.try_get(0).map_err(map_pg_error)?;
            let member_role: String = row.try_get(1).map_err(map_pg_error)?;
            evaluate_owner_row(&actor, &owner_user_id, &member_role)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 2] = [SELECT_ACTIVE_USER_SQL, SELECT_WORKSPACE_OWNER_SQL];

    fn has_keyword(sql: &str, keyword: &str) -> bool {
        let (bytes, needle) = (sql.as_bytes(), keyword.as_bytes());
        let is_ident = |b: u8| b.is_ascii_alphanumeric() || b == b'_';
        let mut offset = 0;
        while let Some(pos) = sql[offset..].find(keyword) {
            let (start, end) = (offset + pos, offset + pos + needle.len());
            if (start == 0 || !is_ident(bytes[start - 1]))
                && (end == bytes.len() || !is_ident(bytes[end]))
            {
                return true;
            }
            offset = end;
        }
        false
    }

    #[test]
    fn sql_constants_are_pure_select_with_zero_ddl_and_zero_row_locks() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            assert!(upper.starts_with("SELECT "), "must start with SELECT: {sql}");
            assert!(!sql.contains(';'), "must be single statement: {sql}");
            for forbidden in [
                "CREATE", "ALTER", "DROP", "TRUNCATE", "INSERT", "UPDATE", "DELETE", "GRANT",
                "REVOKE", "SET", "FOR SHARE", "FOR UPDATE",
            ] {
                assert!(!has_keyword(&upper, forbidden), "forbidden {forbidden} in {sql}");
            }
        }
        assert!(SELECT_ACTIVE_USER_SQL.contains(r#"public."user""#));
        assert!(SELECT_ACTIVE_USER_SQL.contains(r#""status" = 'active'"#));
        assert!(SELECT_WORKSPACE_OWNER_SQL.contains("public.production_team_workspace"));
        assert!(SELECT_WORKSPACE_OWNER_SQL.contains("public.production_team_member"));
        assert!(SELECT_WORKSPACE_OWNER_SQL.contains("INNER JOIN public.production_team_member AS m ON m.workspace_id = w.id AND m.user_id = $1::text"));
        assert!(SELECT_WORKSPACE_OWNER_SQL.contains("WHERE w.id = $2::text LIMIT 1"));
    }

    #[test]
    fn validates_inputs_and_enforces_canonical_owner_invariant() {
        assert_eq!(normalize_actor_user_id("  user-1  ").unwrap(), "user-1");
        assert!(matches!(normalize_actor_user_id(""), Err(PgRwError::Forbidden(_))));
        assert!(matches!(normalize_actor_user_id("   "), Err(PgRwError::Forbidden(_))));
        assert!(matches!(normalize_actor_user_id("u\0bad"), Err(PgRwError::Forbidden(_))));

        assert_eq!(normalize_workspace_id("  ws-alpha  ").unwrap(), "ws-alpha");
        assert!(normalize_workspace_id(&"w".repeat(128)).is_ok());
        assert!(matches!(normalize_workspace_id(&"w".repeat(129)), Err(PgRwError::BadRequest(_))));
        assert!(matches!(normalize_workspace_id(""), Err(PgRwError::BadRequest(_))));
        assert!(matches!(normalize_workspace_id("ws\n1"), Err(PgRwError::BadRequest(_))));
        assert!(matches!(normalize_workspace_id("ws\x001"), Err(PgRwError::BadRequest(_))));

        assert!(evaluate_owner_row("u1", "u1", "owner").unwrap());
        for (actor, owner, role) in [
            ("u1", "u1", "admin"),
            ("u1", "u1", "member"),
            ("u1", "u1", "guest"),
            ("u1", "u2", "owner"),
            ("u2", "u1", "owner"),
            ("", "", "owner"),
        ] {
            assert!(
                matches!(evaluate_owner_row(actor, owner, role), Err(PgRwError::Forbidden(_))),
                "expected Forbidden for ({actor}, {owner}, {role})"
            );
        }

        let err = unavailable();
        assert!(matches!(err, PgRwError::Unavailable(_)));
        assert!(!err.to_string().contains("postgres://") && !err.to_string().contains("SQLSTATE"));
    }
}
