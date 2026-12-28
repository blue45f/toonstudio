#![forbid(unsafe_code)]
//! OAuth 공급자 연결 해제 웹훅 PG17 트랜잭션 저장소 (런타임 DDL 금지).
//!
//! - NestJS `kakao-unlink-webhook.ts`, `naver-unlink-webhook.ts`,
//!   `user-lifecycle.ts:130-173` 계약 패리티.
//! - 교착 상태 방지를 위해 후보 `userId`만 먼저 읽은 뒤 항상 `"user"` 행을
//!   `FOR UPDATE`로 선점하고 `"account"` 행을 후순위로 잠근다.
//! - `creatorRoleProfile`은 PG17 `0076_creator_role_profile_v2.sql` 컬럼
//!   `DEFAULT` v2 빈 객체(`roleVisibility: false` 포함)로 초기화한다.

use serde_json::Value;

use crate::crypto::unix_timestamp_ms;
use crate::pg_rw::{PgRwError, PgRwPool};

use super::map_pg_unavailable;

pub const DELETED_USER_DISPLAY_NAME: &str = "탈퇴한 사용자";
pub const DELETED_USER_AVATAR: &str = "#5b5751";
pub const DELETED_EMAIL_MAX_CHARS: usize = 240;
pub const SUSPENSION_REASON_MAX_CHARS: usize = 300;
pub const ACCOUNT_MERGED_MSG: &str = "다른 계정으로 통합된 계정이에요.";

/// `0076_creator_role_profile_v2.sql` 컬럼 `DEFAULT`와 바이트 단위로 일치하는 v2 빈 기본값.
pub const EMPTY_CREATOR_ROLE_PROFILE_V2_JSON: &str = r#"{"version":2,"primaryRole":null,"secondaryRoles":[],"specialties":[],"experienceLevel":null,"collaborationStatus":null,"roleVisibility":false,"visibility":{"roles":false,"specialties":false,"experienceLevel":false,"collaborationStatus":false},"activeRole":null,"usagePurposes":[],"roleAliases":[],"workCapacity":{"weeklyHours":null,"maxConcurrentTasks":null,"availabilityNote":""},"defaultNotificationLevel":"standard","onboarding":{"status":"not-started","step":1,"completedAt":null,"updatedAt":null},"projectRolePreferences":[]}"#;

pub const FIND_ACCOUNT_USER_CANDIDATE_SQL: &str = r#"SELECT "userId"::text
FROM public."account"
WHERE "provider" = $1::text
  AND "providerAccountId" = $2::text
LIMIT 1"#;

pub const LOCK_USER_FOR_UNLINK_WEBHOOK_SQL: &str = r#"SELECT "passwordHash"::text,
       COALESCE(NULLIF(BTRIM("status"::text), ''), 'active'),
       COALESCE("sessionVersion", 1)::int4
FROM public."user"
WHERE "id" = $1::text
FOR UPDATE"#;

pub const LOCK_TARGET_ACCOUNT_SQL: &str = r#"SELECT "userId"::text
FROM public."account"
WHERE "provider" = $1::text
  AND "providerAccountId" = $2::text
  AND "userId" = $3::text
FOR UPDATE"#;

pub const LOCK_OTHER_ACCOUNT_EXISTS_SQL: &str = r#"SELECT 1
FROM public."account"
WHERE "userId" = $1::text
  AND ("provider" <> $2::text OR "providerAccountId" <> $3::text)
LIMIT 1
FOR UPDATE"#;

pub const DELETE_TARGET_ACCOUNT_SQL: &str = r#"DELETE FROM public."account"
WHERE "userId" = $1::text
  AND "provider" = $2::text
  AND "providerAccountId" = $3::text"#;

pub const BUMP_USER_SESSION_VERSION_SQL: &str = r#"UPDATE public."user"
SET "sessionVersion" = COALESCE("sessionVersion", 1) + 1
WHERE "id" = $1::text
RETURNING "sessionVersion"::int4"#;

pub const SOFT_DELETE_USER_SQL: &str = r#"UPDATE public."user"
SET "status" = 'deleted',
    "deletedAt" = (now() AT TIME ZONE 'UTC'),
    "suspendedAt" = NULL,
    "suspensionReason" = $2::text,
    "sessionVersion" = COALESCE("sessionVersion", 1) + 1,
    "role" = 'user',
    "email" = $3::text,
    "passwordHash" = NULL,
    "name" = '탈퇴한 사용자',
    "image" = NULL,
    "avatar" = '#5b5751',
    "bio" = NULL,
    "creatorRoleProfile" = $4::jsonb,
    "regionSettings" = NULL
WHERE "id" = $1::text
  AND "status" <> 'merged'
RETURNING "id"::text,
          "status"::text,
          "sessionVersion"::int4,
          "suspensionReason"::text,
          to_char("deletedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;

pub const DELETE_ALL_USER_ACCOUNTS_SQL: &str =
    r#"DELETE FROM public."account" WHERE "userId" = $1::text"#;

pub const DELETE_ALL_USER_SESSIONS_SQL: &str =
    r#"DELETE FROM public."session" WHERE "userId" = $1::text"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UnlinkProviderSubjectOutcome {
    NotLinked,
    LinkRemoved {
        user_id: String,
        session_version: u64,
    },
    AccountDeleted {
        user_id: String,
        session_version: u64,
        suspension_reason: Option<String>,
        deleted_at: String,
    },
}

impl UnlinkProviderSubjectOutcome {
    pub const fn as_status_str(&self) -> &'static str {
        match self {
            Self::NotLinked => "not-linked",
            Self::LinkRemoved { .. } => "link-removed",
            Self::AccountDeleted { .. } => "account-deleted",
        }
    }
}

pub fn empty_creator_role_profile_v2() -> Value {
    serde_json::from_str(EMPTY_CREATOR_ROLE_PROFILE_V2_JSON)
        .expect("static creatorRoleProfile v2 default JSON must be valid")
}

/// `user-lifecycle.ts:137`: `deleted+${userId}.${Date.now()}@deleted.local`.slice(0, 240).
pub fn format_deleted_email(user_id: &str, now_ms: u64) -> String {
    format!("deleted+{user_id}.{now_ms}@deleted.local")
        .chars()
        .take(DELETED_EMAIL_MAX_CHARS)
        .collect()
}

/// `user-lifecycle.ts:144`: `reason.trim().slice(0, 300) || null`.
pub fn normalize_suspension_reason(reason: &str) -> Option<String> {
    let trimmed: String = reason
        .trim()
        .chars()
        .take(SUSPENSION_REASON_MAX_CHARS)
        .collect();
    (!trimmed.is_empty()).then_some(trimmed)
}

fn normalize_session_version(raw: i32) -> u64 {
    u64::try_from(raw.max(1)).unwrap_or(1)
}

fn validate_subject_args(provider: &str, provider_account_id: &str) -> Result<(), PgRwError> {
    if provider.trim().is_empty()
        || provider != provider.trim()
        || provider.chars().count() > 64
    {
        return Err(PgRwError::BadRequest(
            "유효하지 않은 OAuth 제공자 식별자예요.".to_string(),
        ));
    }
    if provider_account_id.trim().is_empty()
        || provider_account_id != provider_account_id.trim()
        || provider_account_id.chars().count() > 512
    {
        return Err(PgRwError::BadRequest(
            "유효하지 않은 외부 계정 식별자예요.".to_string(),
        ));
    }
    Ok(())
}

/// 공급자 주체(`provider`, `providerAccountId`) 연결 해제를 단일 트랜잭션으로 처리한다.
/// 다른 로그인 수단(비밀번호 또는 다른 연동 계정)이 있으면 해당 연동 행만 삭제하고
/// 세션을 폐기한다. 마지막 로그인 수단이면 `user-lifecycle.ts` 패리티로 소프트 탈퇴한다.
pub fn unlink_provider_subject(
    pool: &PgRwPool,
    provider: &str,
    provider_account_id: &str,
    reason: &str,
) -> Result<UnlinkProviderSubjectOutcome, PgRwError> {
    validate_subject_args(provider, provider_account_id)?;
    let provider_owned = provider.to_string();
    let subject_owned = provider_account_id.to_string();
    let suspension_reason = normalize_suspension_reason(reason);
    let now_ms = unix_timestamp_ms();

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            // 1. 후보 userId만 비잠금으로 조회해 항상 "user" -> "account" 락 순서를 유지한다.
            let Some(candidate_row) = tx
                .query_opt(
                    FIND_ACCOUNT_USER_CANDIDATE_SQL,
                    &[&provider_owned, &subject_owned],
                )
                .await
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.find_candidate", e))?
            else {
                return Ok(UnlinkProviderSubjectOutcome::NotLinked);
            };
            let user_id: String = candidate_row
                .try_get(0)
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.decode_candidate", e))?;

            // 2. "user" 행을 FOR UPDATE로 먼저 잠근다.
            let Some(user_row) = tx
                .query_opt(LOCK_USER_FOR_UNLINK_WEBHOOK_SQL, &[&user_id])
                .await
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.lock_user", e))?
            else {
                return Ok(UnlinkProviderSubjectOutcome::NotLinked);
            };
            let password_hash: Option<String> = user_row
                .try_get(0)
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.decode_user", e))?;

            // 3. 대상 "account" 행을 FOR UPDATE로 재확인해 동시 변경 레이스를 차단한다.
            if tx
                .query_opt(
                    LOCK_TARGET_ACCOUNT_SQL,
                    &[&provider_owned, &subject_owned, &user_id],
                )
                .await
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.lock_target", e))?
                .is_none()
            {
                return Ok(UnlinkProviderSubjectOutcome::NotLinked);
            }

            // 4. 다른 로그인 수단(비밀번호 또는 다른 account 행) 존재 여부를 판정한다.
            let has_password = password_hash.as_deref().is_some_and(|s| !s.is_empty());
            let has_other_account = tx
                .query_opt(
                    LOCK_OTHER_ACCOUNT_EXISTS_SQL,
                    &[&user_id, &provider_owned, &subject_owned],
                )
                .await
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.check_other", e))?
                .is_some();

            if has_password || has_other_account {
                tx.execute(
                    DELETE_TARGET_ACCOUNT_SQL,
                    &[&user_id, &provider_owned, &subject_owned],
                )
                .await
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.delete_target", e))?;
                let sv_row = tx
                    .query_opt(BUMP_USER_SESSION_VERSION_SQL, &[&user_id])
                    .await
                    .map_err(|e| map_pg_unavailable("auth.unlink_webhook.bump_session", e))?
                    .ok_or_else(|| {
                        PgRwError::Unavailable("auth.unlink_webhook.missing_user".to_string())
                    })?;
                let sv_raw: i32 = sv_row
                    .try_get(0)
                    .map_err(|e| map_pg_unavailable("auth.unlink_webhook.decode_session", e))?;
                tx.execute(DELETE_ALL_USER_SESSIONS_SQL, &[&user_id])
                    .await
                    .map_err(|e| map_pg_unavailable("auth.unlink_webhook.delete_sessions", e))?;
                return Ok(UnlinkProviderSubjectOutcome::LinkRemoved {
                    user_id,
                    session_version: normalize_session_version(sv_raw),
                });
            }

            // 5. 마지막 로그인 수단이면 계정 전체를 소프트 탈퇴하고 모든 연동/세션을 정리한다.
            let deleted_email = format_deleted_email(&user_id, now_ms);
            let empty_profile = empty_creator_role_profile_v2();
            let Some(deleted_row) = tx
                .query_opt(
                    SOFT_DELETE_USER_SQL,
                    &[&user_id, &suspension_reason, &deleted_email, &empty_profile],
                )
                .await
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.soft_delete", e))?
            else {
                return Err(PgRwError::Conflict {
                    code: Some("ACCOUNT_MERGED".to_string()),
                    message: ACCOUNT_MERGED_MSG.to_string(),
                    details: None,
                });
            };
            let deleted_id: String = deleted_row
                .try_get(0)
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.decode_deleted", e))?;
            let sv_raw: i32 = deleted_row
                .try_get(2)
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.decode_deleted", e))?;
            let stored_reason: Option<String> = deleted_row
                .try_get(3)
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.decode_deleted", e))?;
            let deleted_at: String = deleted_row
                .try_get(4)
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.decode_deleted", e))?;

            tx.execute(DELETE_ALL_USER_ACCOUNTS_SQL, &[&deleted_id])
                .await
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.delete_accounts", e))?;
            tx.execute(DELETE_ALL_USER_SESSIONS_SQL, &[&deleted_id])
                .await
                .map_err(|e| map_pg_unavailable("auth.unlink_webhook.delete_sessions", e))?;

            Ok(UnlinkProviderSubjectOutcome::AccountDeleted {
                user_id: deleted_id,
                session_version: normalize_session_version(sv_raw),
                suspension_reason: stored_reason,
                deleted_at,
            })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: &[&str] = &[
        FIND_ACCOUNT_USER_CANDIDATE_SQL,
        LOCK_USER_FOR_UNLINK_WEBHOOK_SQL,
        LOCK_TARGET_ACCOUNT_SQL,
        LOCK_OTHER_ACCOUNT_EXISTS_SQL,
        DELETE_TARGET_ACCOUNT_SQL,
        BUMP_USER_SESSION_VERSION_SQL,
        SOFT_DELETE_USER_SQL,
        DELETE_ALL_USER_ACCOUNTS_SQL,
        DELETE_ALL_USER_SESSIONS_SQL,
    ];

    #[test]
    fn unlink_webhook_sql_forbids_runtime_ddl_and_preserves_lock_order() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("CREATE "), "unexpected CREATE in {sql}");
            assert!(!upper.contains("ALTER "), "unexpected ALTER in {sql}");
            assert!(!upper.contains("DROP "), "unexpected DROP in {sql}");
            assert!(!upper.contains("TRUNCATE "), "unexpected TRUNCATE in {sql}");
        }
        assert!(!FIND_ACCOUNT_USER_CANDIDATE_SQL.contains("FOR UPDATE"));
        assert!(LOCK_USER_FOR_UNLINK_WEBHOOK_SQL.contains(r#"public."user""#));
        assert!(LOCK_USER_FOR_UNLINK_WEBHOOK_SQL.contains("FOR UPDATE"));
        assert!(LOCK_TARGET_ACCOUNT_SQL.contains(r#"AND "userId" = $3::text"#));
        assert!(LOCK_TARGET_ACCOUNT_SQL.contains("FOR UPDATE"));
        assert!(LOCK_OTHER_ACCOUNT_EXISTS_SQL.contains(r#""provider" <> $2::text OR "providerAccountId" <> $3::text"#));
        assert!(LOCK_OTHER_ACCOUNT_EXISTS_SQL.contains("FOR UPDATE"));
        assert!(DELETE_ALL_USER_ACCOUNTS_SQL.contains(r#"public."account""#));
        assert!(DELETE_ALL_USER_SESSIONS_SQL.contains(r#"public."session""#));
    }

    #[test]
    fn soft_delete_sql_and_fields_match_user_lifecycle_and_v2_profile() {
        for expected in [
            r#""status" = 'deleted'"#,
            r#""deletedAt" = (now() AT TIME ZONE 'UTC')"#,
            r#""suspendedAt" = NULL"#,
            r#""suspensionReason" = $2::text"#,
            r#""sessionVersion" = COALESCE("sessionVersion", 1) + 1"#,
            r#""role" = 'user'"#,
            r#""email" = $3::text"#,
            r#""passwordHash" = NULL"#,
            r#""name" = '탈퇴한 사용자'"#,
            r#""image" = NULL"#,
            r#""avatar" = '#5b5751'"#,
            r#""bio" = NULL"#,
            r#""creatorRoleProfile" = $4::jsonb"#,
            r#""regionSettings" = NULL"#,
            r#"AND "status" <> 'merged'"#,
        ] {
            assert!(SOFT_DELETE_USER_SQL.contains(expected), "missing {expected}");
        }
        assert_eq!(DELETED_USER_DISPLAY_NAME, "탈퇴한 사용자");
        assert_eq!(DELETED_USER_AVATAR, "#5b5751");

        assert_eq!(
            format_deleted_email("usr_123", 1_766_800_000_000),
            "deleted+usr_123.1766800000000@deleted.local"
        );
        assert_eq!(
            format_deleted_email(&"a".repeat(260), 123).chars().count(),
            DELETED_EMAIL_MAX_CHARS
        );
        assert_eq!(normalize_suspension_reason("   \t "), None);
        assert_eq!(
            normalize_suspension_reason("  kakao-unlink:UNLINK_FROM_APPS  ").as_deref(),
            Some("kakao-unlink:UNLINK_FROM_APPS")
        );
        assert_eq!(
            normalize_suspension_reason(&"가".repeat(320))
                .unwrap()
                .chars()
                .count(),
            SUSPENSION_REASON_MAX_CHARS
        );

        let profile = empty_creator_role_profile_v2();
        let required_keys = [
            "version",
            "primaryRole",
            "secondaryRoles",
            "specialties",
            "experienceLevel",
            "collaborationStatus",
            "roleVisibility",
            "visibility",
            "activeRole",
            "usagePurposes",
            "roleAliases",
            "workCapacity",
            "defaultNotificationLevel",
            "onboarding",
            "projectRolePreferences",
        ];
        for key in required_keys {
            assert!(profile.get(key).is_some(), "missing v2 key {key}");
        }
        assert_eq!(profile["version"], 2);
        assert_eq!(profile["roleVisibility"], false);
        assert_eq!(profile["visibility"]["roles"], false);
        assert_eq!(profile["visibility"]["specialties"], false);
        assert_eq!(profile["visibility"]["experienceLevel"], false);
        assert_eq!(profile["visibility"]["collaborationStatus"], false);
        assert_eq!(profile["workCapacity"]["weeklyHours"], Value::Null);
        assert_eq!(profile["workCapacity"]["maxConcurrentTasks"], Value::Null);
        assert_eq!(profile["workCapacity"]["availabilityNote"], "");
        assert_eq!(profile["defaultNotificationLevel"], "standard");
        assert_eq!(profile["onboarding"]["status"], "not-started");
        assert_eq!(profile["onboarding"]["step"], 1);
        assert_eq!(profile["onboarding"]["completedAt"], Value::Null);
        assert_eq!(profile["onboarding"]["updatedAt"], Value::Null);

        assert!(validate_subject_args("kakao", "123456789").is_ok());
        assert!(validate_subject_args("", "123").is_err());
        assert!(validate_subject_args(" kakao", "123").is_err());
        assert!(validate_subject_args("naver", "").is_err());
        assert_eq!(UnlinkProviderSubjectOutcome::NotLinked.as_status_str(), "not-linked");
    }
}
