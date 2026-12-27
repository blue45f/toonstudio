#![forbid(unsafe_code)]
//! PostgreSQL 17 직접 OAuth 사용자 생성·로그인·연결 저장소 (런타임 DDL 금지).
//!
//! - NestJS `apps/api/src/server/oauth.ts` (`upsertOAuthUser`, `linkOAuthUser`) 및
//!   `user-lifecycle.ts` (`getUserAuthBlock`, `normalizeSessionVersion`) 계약 패리티.
//! - 이메일은 가변 프로필 데이터이므로 검증 여부와 무관하게 기존 계정과 자동 병합하지 않는다.
//! - 이메일 미제공·미검증 시 임의 UUID 대신 결정적 플레이스홀더
//!   `{provider}_{provider_account_id}@{provider}.local`을 사용한다.
//! - 로그인/upsert 시 레거시 `"account"` 토큰 컬럼 7종을 매번 `NULL`로 비운다.
//! - `link_oauth_user`는 교착 상태 방지를 위해 항상 `"user" FOR UPDATE`를 선점한 뒤
//!   `"account"`를 조회·잠근다.

use crate::crypto::random_uuid_v4;
use crate::pg_read_queries::normalize_user_role;
use crate::pg_rw::{PgRwError, PgRwPool};

use super::credentials::{
    empty_creator_role_profile_v2, is_oauth_provider, normalize_session_version,
    user_auth_block_message, UNSUPPORTED_PROVIDER_MSG,
};
use super::{
    is_unique_violation, is_valid_email_basic, map_pg_unavailable, normalize_email,
    optional_non_empty,
};

pub const MAX_PROVIDER_ACCOUNT_ID_BYTES: usize = 512;
pub const ACCOUNT_USER_PROVIDER_UNIQUE_CONSTRAINT: &str = "idx_account_user_provider_unique";
pub const INVALID_PROVIDER_ACCOUNT_ID_MSG: &str = "제공자 계정 식별자가 올바르지 않아요.";
pub const MISSING_USER_MSG: &str = "사용자 정보를 확인할 수 없어요.";
const USER_CONFLICT_UNRESOLVED_MSG: &str = "oauth user conflict could not be resolved";
const ACCOUNT_CONFLICT_UNRESOLVED_MSG: &str = "oauth account conflict could not be resolved";
const AVATAR_COLORS: [&str; 6] = [
    "#ff5a36", "#9b7bff", "#5a8cff", "#22b8a6", "#ff6b9d", "#f4a52a",
];

pub const FIND_OAUTH_ACCOUNT_USER_SQL: &str = r#"SELECT "userId"::text FROM public."account" WHERE "provider" = $1::text AND "providerAccountId" = $2::text LIMIT 1"#;
pub const FIND_USER_BY_EMAIL_SQL: &str = r#"SELECT "id"::text FROM public."user" WHERE lower(btrim("email"::text)) = $1::text LIMIT 1"#;
pub const FIND_USER_BY_EXACT_EMAIL_SQL: &str = r#"SELECT "id"::text FROM public."user" WHERE "email" = $1::text LIMIT 1"#;
pub const INSERT_OAUTH_USER_SQL: &str = r#"INSERT INTO public."user"
  ("id", "email", "emailVerified", "name", "image", "avatar", "passwordHash", "role", "status", "sessionVersion", "creatorRoleProfile", "createdAt")
VALUES
  ($1::text, $2::text, CASE WHEN $3::boolean THEN (now() AT TIME ZONE 'UTC') ELSE NULL END, $4::text, $5::text, $6::text, NULL, 'user', 'active', 1, $7::jsonb, (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("email") DO NOTHING
RETURNING "id"::text"#;
pub const INSERT_OAUTH_ACCOUNT_SQL: &str = r#"INSERT INTO public."account" ("userId", "type", "provider", "providerAccountId")
VALUES ($1::text, 'oauth', $2::text, $3::text)
ON CONFLICT ("provider", "providerAccountId") DO NOTHING"#;
pub const DELETE_ORPHAN_OAUTH_USER_SQL: &str = r#"DELETE FROM public."user"
WHERE "id" = $1::text AND NOT EXISTS (SELECT 1 FROM public."account" WHERE "userId" = $1::text)"#;
pub const SCRUB_LEGACY_OAUTH_TOKENS_SQL: &str = r#"UPDATE public."account"
SET "refresh_token" = NULL, "access_token" = NULL, "expires_at" = NULL, "token_type" = NULL,
    "scope" = NULL, "id_token" = NULL, "session_state" = NULL
WHERE "provider" = $1::text AND "providerAccountId" = $2::text"#;
pub const FIND_USER_FOR_OAUTH_SQL: &str = r#"SELECT "id"::text, "name"::text, "email"::text, "image"::text, "role"::text,
       COALESCE(NULLIF(BTRIM("status"::text), ''), 'active'), COALESCE("sessionVersion", 1)::int4
FROM public."user" WHERE "id" = $1::text LIMIT 1"#;
pub const LOCK_USER_FOR_OAUTH_LINK_SQL: &str = r#"SELECT "email"::text, ("emailVerified" IS NOT NULL),
       COALESCE(NULLIF(BTRIM("status"::text), ''), 'active')
FROM public."user" WHERE "id" = $1::text FOR UPDATE"#;
pub const FIND_USER_PROVIDER_ACCOUNT_SQL: &str = r#"SELECT "providerAccountId"::text FROM public."account"
WHERE "userId" = $1::text AND "provider" = $2::text LIMIT 1 FOR UPDATE"#;
pub const VERIFY_LINKED_USER_EMAIL_SQL: &str = r#"UPDATE public."user"
SET "emailVerified" = (now() AT TIME ZONE 'UTC')
WHERE "id" = $1::text AND "email" = $2::text AND "emailVerified" IS NULL AND "status" = 'active'"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OAuthProfileInput {
    pub provider: String,
    pub provider_account_id: String,
    pub email: Option<String>,
    pub email_verified: bool,
    pub name: Option<String>,
    pub image: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum UpsertOAuthOutcome {
    Authenticated {
        user_id: String, email: String, name: Option<String>, image: Option<String>,
        role: String, session_version: u64, created_new: bool,
    },
    AccountLinkRequired,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LinkOAuthOutcome {
    Linked { user_id: String, provider: String, email_verified_updated: bool },
    IdentityAlreadyLinked,
    ProviderAlreadyLinked,
    UserUnavailable,
}

struct ValidatedOAuthProfile {
    provider: String, provider_account_id: String, normalized_email: Option<String>,
    trusted_email: Option<String>, email_verified: bool, display_name: String, avatar_image: Option<String>,
}

enum UpsertTxOutcome { Done(UpsertOAuthOutcome), Blocked(PgRwError) }
enum ResolutionStep { Existing { user_id: String }, CreatedOrReused { user_id: String, created_new: bool }, AccountLinkRequired }

fn row_err(ctx: &'static str, err: tokio_postgres::Error) -> PgRwError { map_pg_unavailable(ctx, err) }

fn provider_label(provider: &str) -> &'static str {
    match provider {
        "google" => "Google", "apple" => "Apple", "github" => "GitHub",
        "naver" => "네이버", "kakao" => "카카오", _ => "OAuth",
    }
}

fn avatar_for(seed: &str) -> &'static str {
    let (mut h, mut utf16) = (0u32, [0u16; 2]);
    for ch in seed.chars() {
        h = h.wrapping_mul(31).wrapping_add(u32::from(ch.encode_utf16(&mut utf16)[0]));
    }
    AVATAR_COLORS[(h as usize) % AVATAR_COLORS.len()]
}

fn normalize_provider_account_id(raw: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.len() > MAX_PROVIDER_ACCOUNT_ID_BYTES
        || trimmed.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err(PgRwError::BadRequest(INVALID_PROVIDER_ACCOUNT_ID_MSG.to_string()));
    }
    Ok(trimmed.to_string())
}

fn normalize_optional_email(raw: Option<&str>) -> Option<String> {
    let candidate = normalize_email(raw?);
    is_valid_email_basic(&candidate).then_some(candidate)
}

fn placeholder_email(provider: &str, provider_account_id: &str) -> String {
    format!("{provider}_{provider_account_id}@{provider}.local")
}

fn resolve_upsert_email(provider: &str, provider_account_id: &str, trusted_email: Option<&str>) -> String {
    match trusted_email {
        Some(email) => email.to_string(),
        None => placeholder_email(provider, provider_account_id),
    }
}

fn validate_profile(profile: &OAuthProfileInput) -> Result<ValidatedOAuthProfile, PgRwError> {
    if !is_oauth_provider(&profile.provider) {
        return Err(PgRwError::BadRequest(UNSUPPORTED_PROVIDER_MSG.to_string()));
    }
    let provider_account_id = normalize_provider_account_id(&profile.provider_account_id)?;
    let normalized_email = normalize_optional_email(profile.email.as_deref());
    let trusted_email = if profile.email_verified { normalized_email.clone() } else { None };
    let display_name = optional_non_empty(profile.name.as_deref())
        .unwrap_or_else(|| provider_label(&profile.provider).to_string());
    let avatar_image = optional_non_empty(profile.image.as_deref());
    Ok(ValidatedOAuthProfile {
        provider: profile.provider.clone(),
        provider_account_id,
        normalized_email,
        trusted_email,
        email_verified: profile.email_verified,
        display_name,
        avatar_image,
    })
}

fn map_oauth_block_error(status: &str) -> Option<PgRwError> {
    user_auth_block_message(status).map(|msg| PgRwError::Forbidden(msg.to_string()))
}

fn is_unique_violation_on_constraint(err: &tokio_postgres::Error, constraint: &str) -> bool {
    is_unique_violation(err)
        && err.as_db_error().and_then(|db_err| db_err.constraint()) == Some(constraint)
}

fn should_verify_linked_email(
    profile_email_verified: bool,
    target_email: Option<&str>,
    target_email_verified: bool,
    normalized_email: Option<&str>,
) -> bool {
    profile_email_verified
        && !target_email_verified
        && matches!((target_email, normalized_email), (Some(target), Some(norm)) if target == norm)
}

async fn find_account_user_id(
    tx: &deadpool_postgres::Transaction<'_>,
    provider: &str,
    provider_account_id: &str,
) -> Result<Option<String>, PgRwError> {
    let Some(row) = tx
        .query_opt(FIND_OAUTH_ACCOUNT_USER_SQL, &[&provider, &provider_account_id])
        .await
        .map_err(|e| row_err("auth.oauth.find_account", e))?
    else {
        return Ok(None);
    };
    row.try_get(0).map(Some).map_err(|e| row_err("auth.oauth.decode_account", e))
}

async fn resolve_upsert_identity(
    tx: &deadpool_postgres::Transaction<'_>,
    profile: &ValidatedOAuthProfile,
    fallback_email: &str,
) -> Result<ResolutionStep, PgRwError> {
    if let Some(user_id) = find_account_user_id(tx, &profile.provider, &profile.provider_account_id).await? {
        return Ok(ResolutionStep::Existing { user_id });
    }
    if let Some(ref trusted_email) = profile.trusted_email {
        let existing_owner = tx
            .query_opt(FIND_USER_BY_EMAIL_SQL, &[trusted_email])
            .await
            .map_err(|e| row_err("auth.oauth.check_email", e))?;
        if existing_owner.is_some() {
            if let Some(raced_id) = find_account_user_id(tx, &profile.provider, &profile.provider_account_id).await? {
                return Ok(ResolutionStep::Existing { user_id: raced_id });
            }
            return Ok(ResolutionStep::AccountLinkRequired);
        }
    }

    let candidate_id = random_uuid_v4();
    let has_trusted_email = profile.trusted_email.is_some();
    let avatar_color = avatar_for(fallback_email).to_string();
    let role_profile = empty_creator_role_profile_v2();
    let inserted_row = tx
        .query_opt(
            INSERT_OAUTH_USER_SQL,
            &[&candidate_id, &fallback_email, &has_trusted_email, &profile.display_name, &profile.avatar_image, &avatar_color, &role_profile],
        )
        .await
        .map_err(|e| row_err("auth.oauth.insert_user", e))?;

    let inserted_user_id = match inserted_row {
        Some(row) => Some(row.try_get::<_, String>(0).map_err(|e| row_err("auth.oauth.decode_inserted_user", e))?),
        None => None,
    };
    let account_owner_id = match inserted_user_id {
        Some(ref id) => id.clone(),
        None => {
            if let Some(raced_id) = find_account_user_id(tx, &profile.provider, &profile.provider_account_id).await? {
                return Ok(ResolutionStep::Existing { user_id: raced_id });
            }
            if profile.trusted_email.is_some() {
                return Ok(ResolutionStep::AccountLinkRequired);
            }
            let Some(placeholder_row) = tx
                .query_opt(FIND_USER_BY_EXACT_EMAIL_SQL, &[&fallback_email])
                .await
                .map_err(|e| row_err("auth.oauth.find_placeholder_user", e))?
            else {
                return Err(PgRwError::Unavailable(USER_CONFLICT_UNRESOLVED_MSG.to_string()));
            };
            placeholder_row.try_get::<_, String>(0).map_err(|e| row_err("auth.oauth.decode_placeholder_user", e))?
        }
    };

    tx.execute(INSERT_OAUTH_ACCOUNT_SQL, &[&account_owner_id, &profile.provider, &profile.provider_account_id])
        .await
        .map_err(|e| row_err("auth.oauth.insert_account", e))?;
    let Some(authoritative_id) = find_account_user_id(tx, &profile.provider, &profile.provider_account_id).await? else {
        return Err(PgRwError::Unavailable(ACCOUNT_CONFLICT_UNRESOLVED_MSG.to_string()));
    };

    let created_new = match inserted_user_id {
        Some(ref created_id) if *created_id != authoritative_id => {
            tx.execute(DELETE_ORPHAN_OAUTH_USER_SQL, &[created_id])
                .await
                .map_err(|e| row_err("auth.oauth.delete_orphan_user", e))?;
            false
        }
        Some(_) => true,
        None => false,
    };
    Ok(ResolutionStep::CreatedOrReused { user_id: authoritative_id, created_new })
}

async fn scrub_tokens_and_load_user(
    tx: &deadpool_postgres::Transaction<'_>,
    profile: &ValidatedOAuthProfile,
    user_id: &str,
    fallback_email: &str,
    created_new: bool,
) -> Result<UpsertTxOutcome, PgRwError> {
    tx.execute(SCRUB_LEGACY_OAUTH_TOKENS_SQL, &[&profile.provider, &profile.provider_account_id])
        .await
        .map_err(|e| row_err("auth.oauth.scrub_tokens", e))?;
    let Some(row) = tx
        .query_opt(FIND_USER_FOR_OAUTH_SQL, &[&user_id])
        .await
        .map_err(|e| row_err("auth.oauth.load_user", e))?
    else {
        return Ok(UpsertTxOutcome::Blocked(PgRwError::Forbidden(MISSING_USER_MSG.to_string())));
    };

    let saved_id: String = row.try_get(0).map_err(|e| row_err("auth.oauth.decode_user", e))?;
    let saved_name: Option<String> = row.try_get(1).map_err(|e| row_err("auth.oauth.decode_user", e))?;
    let saved_email: Option<String> = row.try_get(2).map_err(|e| row_err("auth.oauth.decode_user", e))?;
    let saved_image: Option<String> = row.try_get(3).map_err(|e| row_err("auth.oauth.decode_user", e))?;
    let role_raw: Option<String> = row.try_get(4).map_err(|e| row_err("auth.oauth.decode_user", e))?;
    let status: String = row.try_get(5).map_err(|e| row_err("auth.oauth.decode_user", e))?;
    let sv_raw: i32 = row.try_get(6).map_err(|e| row_err("auth.oauth.decode_user", e))?;
    if let Some(block_err) = map_oauth_block_error(&status) {
        return Ok(UpsertTxOutcome::Blocked(block_err));
    }

    Ok(UpsertTxOutcome::Done(UpsertOAuthOutcome::Authenticated {
        user_id: saved_id,
        email: saved_email.unwrap_or_else(|| fallback_email.to_string()),
        name: saved_name.or_else(|| Some(profile.display_name.clone())),
        image: saved_image.or_else(|| profile.avatar_image.clone()),
        role: normalize_user_role(role_raw.as_deref()),
        session_version: normalize_session_version(sv_raw),
        created_new,
    }))
}

/// OAuth 프로필로 계정을 조회하거나 신규 생성한다.
/// 기존 이메일 충돌 시 자동 병합하지 않고 `AccountLinkRequired`를 반환하며,
/// 차단 상태(`suspended`/`deleted`/`merged`)라도 레거시 공급자 토큰 7종 정리는 커밋한 뒤 `Forbidden`을 반환한다.
pub fn upsert_oauth_user(pool: &PgRwPool, profile: &OAuthProfileInput) -> Result<UpsertOAuthOutcome, PgRwError> {
    let normalized = validate_profile(profile)?;
    let fallback_email = resolve_upsert_email(
        &normalized.provider,
        &normalized.provider_account_id,
        normalized.trusted_email.as_deref(),
    );

    let outcome = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            match resolve_upsert_identity(tx, &normalized, &fallback_email).await? {
                ResolutionStep::AccountLinkRequired => Ok(UpsertTxOutcome::Done(UpsertOAuthOutcome::AccountLinkRequired)),
                ResolutionStep::Existing { user_id } => {
                    scrub_tokens_and_load_user(tx, &normalized, &user_id, &fallback_email, false).await
                }
                ResolutionStep::CreatedOrReused { user_id, created_new } => {
                    scrub_tokens_and_load_user(tx, &normalized, &user_id, &fallback_email, created_new).await
                }
            }
        })
    })?;

    match outcome {
        UpsertTxOutcome::Done(result) => Ok(result),
        UpsertTxOutcome::Blocked(err) => Err(err),
    }
}

/// 로그인된 사용자 계정에 OAuth 정체성을 명시적으로 연결한다.
/// 교착 상태 방지를 위해 `"user" FOR UPDATE`를 먼저 획득한 뒤 `"account"` 충돌을 검증한다.
pub fn link_oauth_user(
    pool: &PgRwPool,
    user_id: &str,
    profile: &OAuthProfileInput,
) -> Result<LinkOAuthOutcome, PgRwError> {
    let uid = user_id.trim();
    if uid.is_empty() {
        return Ok(LinkOAuthOutcome::UserUnavailable);
    }
    let normalized = validate_profile(profile)?;
    let uid_owned = uid.to_string();

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(target_row) = tx
                .query_opt(LOCK_USER_FOR_OAUTH_LINK_SQL, &[&uid_owned])
                .await
                .map_err(|e| row_err("auth.oauth_link.lock_user", e))?
            else {
                return Ok(LinkOAuthOutcome::UserUnavailable);
            };
            let target_email: Option<String> = target_row.try_get(0).map_err(|e| row_err("auth.oauth_link.decode_user", e))?;
            let target_email_verified: bool = target_row.try_get(1).map_err(|e| row_err("auth.oauth_link.decode_user", e))?;
            let status: String = target_row.try_get(2).map_err(|e| row_err("auth.oauth_link.decode_user", e))?;
            if user_auth_block_message(&status).is_some() {
                return Ok(LinkOAuthOutcome::UserUnavailable);
            }

            if let Some(owner_id) = find_account_user_id(tx, &normalized.provider, &normalized.provider_account_id).await? {
                if owner_id == uid_owned {
                    return Ok(LinkOAuthOutcome::Linked { user_id: uid_owned, provider: normalized.provider, email_verified_updated: false });
                }
                return Ok(LinkOAuthOutcome::IdentityAlreadyLinked);
            }

            let existing_provider = tx
                .query_opt(FIND_USER_PROVIDER_ACCOUNT_SQL, &[&uid_owned, &normalized.provider])
                .await
                .map_err(|e| row_err("auth.oauth_link.check_provider", e))?;
            if existing_provider.is_some() {
                return Ok(LinkOAuthOutcome::ProviderAlreadyLinked);
            }

            match tx
                .execute(INSERT_OAUTH_ACCOUNT_SQL, &[&uid_owned, &normalized.provider, &normalized.provider_account_id])
                .await
            {
                Ok(_) => {}
                Err(err) if is_unique_violation_on_constraint(&err, ACCOUNT_USER_PROVIDER_UNIQUE_CONSTRAINT) => {
                    return Ok(LinkOAuthOutcome::ProviderAlreadyLinked);
                }
                Err(err) => return Err(row_err("auth.oauth_link.insert_account", err)),
            }

            let authoritative = find_account_user_id(tx, &normalized.provider, &normalized.provider_account_id).await?;
            if authoritative.as_deref() != Some(uid_owned.as_str()) {
                return Ok(LinkOAuthOutcome::IdentityAlreadyLinked);
            }

            let mut email_verified_updated = false;
            if should_verify_linked_email(
                normalized.email_verified,
                target_email.as_deref(),
                target_email_verified,
                normalized.normalized_email.as_deref(),
            ) {
                if let Some(ref email_to_verify) = normalized.normalized_email {
                    let updated = tx
                        .execute(VERIFY_LINKED_USER_EMAIL_SQL, &[&uid_owned, email_to_verify])
                        .await
                        .map_err(|e| row_err("auth.oauth_link.verify_email", e))?;
                    email_verified_updated = updated > 0;
                }
            }

            Ok(LinkOAuthOutcome::Linked { user_id: uid_owned, provider: normalized.provider, email_verified_updated })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::auth::credentials::{
        DELETED_ACCOUNT_MSG, MERGED_ACCOUNT_MSG, SUSPENDED_ACCOUNT_MSG, UNSUPPORTED_ACCOUNT_MSG,
    };

    const ALL_OAUTH_SQL: &[&str] = &[
        FIND_OAUTH_ACCOUNT_USER_SQL, FIND_USER_BY_EMAIL_SQL, FIND_USER_BY_EXACT_EMAIL_SQL,
        INSERT_OAUTH_USER_SQL, INSERT_OAUTH_ACCOUNT_SQL, DELETE_ORPHAN_OAUTH_USER_SQL,
        SCRUB_LEGACY_OAUTH_TOKENS_SQL, FIND_USER_FOR_OAUTH_SQL, LOCK_USER_FOR_OAUTH_LINK_SQL,
        FIND_USER_PROVIDER_ACCOUNT_SQL, VERIFY_LINKED_USER_EMAIL_SQL,
    ];

    fn sample_profile(provider: &str, subject: &str) -> OAuthProfileInput {
        OAuthProfileInput {
            provider: provider.to_string(),
            provider_account_id: subject.to_string(),
            email: Some("  Creator@ToonStudio.Cloud  ".to_string()),
            email_verified: true,
            name: Some("  Kim  ".to_string()),
            image: Some("  https://cdn.example.com/a.png  ".to_string()),
        }
    }

    #[test]
    fn oauth_sql_forbids_runtime_ddl_and_preserves_locking_and_utc_contracts() {
        for sql in ALL_OAUTH_SQL {
            let upper = sql.to_ascii_uppercase();
            for forbidden in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
                assert!(!upper.contains(forbidden), "unexpected {forbidden} in {sql}");
            }
        }
        assert!(INSERT_OAUTH_USER_SQL.contains(r#"ON CONFLICT ("email") DO NOTHING"#));
        assert!(INSERT_OAUTH_USER_SQL.contains("now() AT TIME ZONE 'UTC'"));
        assert!(INSERT_OAUTH_USER_SQL.contains(r#""creatorRoleProfile""#) && INSERT_OAUTH_USER_SQL.contains("$7::jsonb"));
        assert!(INSERT_OAUTH_ACCOUNT_SQL.contains(r#"ON CONFLICT ("provider", "providerAccountId") DO NOTHING"#));
        assert!(FIND_USER_BY_EMAIL_SQL.contains(r#"lower(btrim("email"::text)) = $1::text"#));
        assert!(DELETE_ORPHAN_OAUTH_USER_SQL.contains(r#"NOT EXISTS (SELECT 1 FROM public."account""#));
        assert!(LOCK_USER_FOR_OAUTH_LINK_SQL.contains("FOR UPDATE"));
        assert!(FIND_USER_PROVIDER_ACCOUNT_SQL.contains("FOR UPDATE"));
        assert!(!FIND_USER_FOR_OAUTH_SQL.contains("FOR UPDATE"));
        assert!(VERIFY_LINKED_USER_EMAIL_SQL.contains(r#""emailVerified" = (now() AT TIME ZONE 'UTC')"#));
        assert!(VERIFY_LINKED_USER_EMAIL_SQL.contains(r#"AND "email" = $2::text"#));
        assert!(VERIFY_LINKED_USER_EMAIL_SQL.contains(r#"AND "emailVerified" IS NULL"#));
        assert!(VERIFY_LINKED_USER_EMAIL_SQL.contains(r#"AND "status" = 'active'"#));
    }

    #[test]
    fn scrub_sql_clears_all_seven_legacy_provider_token_columns() {
        for col in ["refresh_token", "access_token", "expires_at", "token_type", "scope", "id_token", "session_state"] {
            let clause = format!(r#""{col}" = NULL"#);
            assert!(SCRUB_LEGACY_OAUTH_TOKENS_SQL.contains(&clause), "missing {clause}");
        }
        assert!(SCRUB_LEGACY_OAUTH_TOKENS_SQL.contains(r#"WHERE "provider" = $1::text"#));
        assert!(SCRUB_LEGACY_OAUTH_TOKENS_SQL.contains(r#"AND "providerAccountId" = $2::text"#));
    }

    #[test]
    fn placeholder_email_is_deterministic_and_used_when_missing_or_unverified() {
        assert_eq!(placeholder_email("google", "12345"), "google_12345@google.local");
        assert_eq!(placeholder_email("apple", "001234.AbCd"), "apple_001234.AbCd@apple.local");
        assert_eq!(resolve_upsert_email("kakao", "999", None), resolve_upsert_email("kakao", "999", None));
        assert_eq!(resolve_upsert_email("naver", "sub7", None), "naver_sub7@naver.local");
        assert_eq!(resolve_upsert_email("google", "1", Some("creator@toonstudio.cloud")), "creator@toonstudio.cloud");
    }

    #[test]
    fn provider_and_profile_validation_plus_error_mapping() {
        for provider in ["google", "apple", "kakao", "naver", "github"] {
            let p = validate_profile(&sample_profile(provider, "  sub-1  ")).unwrap();
            assert_eq!((p.provider.as_str(), p.provider_account_id.as_str()), (provider, "sub-1"));
            assert_eq!(p.trusted_email.as_deref(), Some("creator@toonstudio.cloud"));
            assert_eq!((p.display_name.as_str(), p.avatar_image.as_deref()), ("Kim", Some("https://cdn.example.com/a.png")));
        }
        let mut unverified = sample_profile("naver", "n-42");
        unverified.email_verified = false;
        unverified.name = Some("   ".to_string());
        let parsed = validate_profile(&unverified).unwrap();
        assert_eq!((parsed.trusted_email.as_deref(), parsed.normalized_email.as_deref()), (None, Some("creator@toonstudio.cloud")));
        assert_eq!(parsed.display_name, "네이버");
        assert_eq!(resolve_upsert_email(&parsed.provider, &parsed.provider_account_id, parsed.trusted_email.as_deref()), "naver_n-42@naver.local");

        for bad in ["discord", "Google", " google ", ""] {
            assert_eq!(validate_profile(&sample_profile(bad, "sub-1")).err(), Some(PgRwError::BadRequest(UNSUPPORTED_PROVIDER_MSG.to_string())));
        }
        let long_id = "x".repeat(MAX_PROVIDER_ACCOUNT_ID_BYTES + 1);
        for bad_id in ["", "   ", "has space", "bad\nid", long_id.as_str()] {
            assert_eq!(validate_profile(&sample_profile("github", bad_id)).err(), Some(PgRwError::BadRequest(INVALID_PROVIDER_ACCOUNT_ID_MSG.to_string())));
        }
        assert_eq!(map_oauth_block_error("active"), None);
        assert_eq!(map_oauth_block_error("deleted"), Some(PgRwError::Forbidden(DELETED_ACCOUNT_MSG.to_string())));
        assert_eq!(map_oauth_block_error("merged"), Some(PgRwError::Forbidden(MERGED_ACCOUNT_MSG.to_string())));
        assert_eq!(map_oauth_block_error("suspended"), Some(PgRwError::Forbidden(SUSPENDED_ACCOUNT_MSG.to_string())));
        assert_eq!(map_oauth_block_error("unknown"), Some(PgRwError::Forbidden(UNSUPPORTED_ACCOUNT_MSG.to_string())));

        assert!(should_verify_linked_email(true, Some("a@b.com"), false, Some("a@b.com")));
        assert!(!should_verify_linked_email(false, Some("a@b.com"), false, Some("a@b.com")));
        assert!(!should_verify_linked_email(true, Some("a@b.com"), true, Some("a@b.com")));
        assert!(!should_verify_linked_email(true, Some("A@b.com"), false, Some("a@b.com")));
        assert!(!should_verify_linked_email(true, Some("a@b.com"), false, Some("c@b.com")));
        assert!(!should_verify_linked_email(true, None, false, Some("a@b.com")));
        assert!(!should_verify_linked_email(true, Some("a@b.com"), false, None));
        assert_eq!((avatar_for(""), avatar_for("a")), ("#ff5a36", "#9b7bff"));
    }
}
