#![forbid(unsafe_code)]
//! PostgreSQL 17 직접 인증 자격증명·세션 폐기 저장소 (런타임 DDL 금지).
//!
//! - NestJS `AuthController`, `auth-email-verification.ts`, `auth-sso-password-guard.ts`,
//!   `organization-sso.repository.ts:692-705`, `user-lifecycle.ts:109-128` 계약 패리티.
//! - 모든 비밀번호 scrypt 연산은 DB 연결/트랜잭션 바깥에서 수행한다.
//! - `require_sso` 조회는 `production_organization_member` + `organization_sso_provider`에
//!   `active` 컬럼이 없으므로 `p.enabled = TRUE AND p.require_sso = TRUE AND m.role <> 'owner'` 정본 조건을 사용한다.

use serde_json::{json, Value};

use crate::crypto::random_uuid_v4;
use crate::pg_read_queries::{normalize_user_role, sanitize_app_config};
use crate::pg_rw::{PgRwError, PgRwPool};

use super::password::{
    hash_password, is_password_verification_bounded, password_policy_error, verify_dummy_password,
    verify_password,
};
use super::tokens::{consume_token_in_tx, is_valid_raw_auth_token, AuthTokenPurpose};
use super::{
    is_pg_sqlstate, is_unique_violation, is_valid_email_basic, map_pg_unavailable, normalize_email,
};

pub const VALID_OAUTH_PROVIDERS: [&str; 5] = ["google", "apple", "kakao", "naver", "github"];
pub const MAX_AVATAR_IMAGE_BYTES: usize = 180 * 1024;
pub const DEFAULT_SIGNUP_AVATAR: &str = "oklch(0.72 0.185 42)";
pub const SQLSTATE_UNDEFINED_TABLE: &str = "42P01";

/// `0076_creator_role_profile_v2.sql` 컬럼 `DEFAULT`와 바이트 단위로 일치하는 v2 빈 기본값.
pub const EMPTY_CREATOR_ROLE_PROFILE_V2_JSON: &str = r#"{"version":2,"primaryRole":null,"secondaryRoles":[],"specialties":[],"experienceLevel":null,"collaborationStatus":null,"roleVisibility":false,"visibility":{"roles":false,"specialties":false,"experienceLevel":false,"collaborationStatus":false},"activeRole":null,"usagePurposes":[],"roleAliases":[],"workCapacity":{"weeklyHours":null,"maxConcurrentTasks":null,"availabilityNote":""},"defaultNotificationLevel":"standard","onboarding":{"status":"not-started","step":1,"completedAt":null,"updatedAt":null},"projectRolePreferences":[]}"#;

pub const INVALID_EMAIL_MSG: &str = "이메일 형식이 올바르지 않아요.";
pub const INVALID_CREDENTIALS_MSG: &str = "이메일 또는 비밀번호를 확인해 주세요.";
pub const EMAIL_VERIFICATION_REQUIRED_MSG: &str = "이메일 인증을 완료한 뒤 로그인해 주세요.";
pub const SSO_REQUIRED_MSG: &str =
    "회사 계정(SSO)으로 로그인해 주세요. 비밀번호 로그인은 조직 설정으로 막혀 있어요.";
pub const DELETED_ACCOUNT_MSG: &str = "탈퇴한 계정이에요.";
pub const MERGED_ACCOUNT_MSG: &str = "다른 계정으로 통합된 계정이에요.";
pub const SUSPENDED_ACCOUNT_MSG: &str = "정지된 계정이에요. 운영팀에 문의해 주세요.";
pub const UNSUPPORTED_ACCOUNT_MSG: &str = "사용할 수 없는 계정이에요.";
pub const UNSUPPORTED_PROVIDER_MSG: &str = "지원하지 않는 제공자예요.";
pub const REAUTH_REQUIRED_MSG: &str = "다시 로그인해 주세요.";
pub const LAST_LOGIN_METHOD_MSG: &str =
    "마지막 로그인 수단은 해제할 수 없어요. 다른 로그인 수단을 먼저 연결해 주세요.";
const ENTROPY_UNAVAILABLE_MSG: &str = "보안 난수를 초기화하지 못했어요.";

pub const AUTH_PROVIDERS_CONFIG_SQL: &str =
    r#"SELECT "value" FROM public."app_setting" WHERE "key" = 'config' LIMIT 1"#;
pub const REQUIRE_SSO_PASSWORD_LOGIN_SQL: &str = r#"SELECT 1
FROM public.production_organization_member m
JOIN public.organization_sso_provider p ON p.organization_id = m.organization_id
WHERE m.user_id = $1::text AND p.enabled = TRUE AND p.require_sso = TRUE AND m.role <> 'owner'
LIMIT 1"#;
pub const INSERT_PENDING_SIGNUP_USER_SQL: &str = r#"INSERT INTO public."user"
  ("id", "email", "emailVerified", "name", "image", "avatar", "passwordHash", "role", "status", "sessionVersion", "creatorRoleProfile", "createdAt")
VALUES
  ($1::text, $2::text, NULL, $3::text, $4::text, $5::text, $6::text, 'user', 'active', 1, $7::jsonb, (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("email") DO NOTHING
RETURNING "id"::text, "email"::text"#;
pub const FIND_USER_FOR_EMAIL_DISPATCH_SQL: &str = r#"SELECT "id"::text, "email"::text, ("emailVerified" IS NOT NULL),
       ("passwordHash" IS NOT NULL AND "passwordHash" <> ''), COALESCE(NULLIF(BTRIM("status"::text), ''), 'active')
FROM public."user" WHERE lower(btrim("email"::text)) = $1::text LIMIT 1"#;
pub const VERIFY_EMAIL_UPDATE_USER_SQL: &str = r#"UPDATE public."user"
SET "emailVerified" = (now() AT TIME ZONE 'UTC'), "passwordHash" = $1::text, "sessionVersion" = COALESCE("sessionVersion", 1) + 1
WHERE "id" = $2::text AND "status" = 'active' RETURNING "id"::text, "sessionVersion"::int4"#;
pub const CONFIRM_PASSWORD_RESET_UPDATE_USER_SQL: &str = r#"UPDATE public."user"
SET "passwordHash" = $1::text, "emailVerified" = (now() AT TIME ZONE 'UTC'), "sessionVersion" = COALESCE("sessionVersion", 1) + 1
WHERE "id" = $2::text AND "status" = 'active' RETURNING "id"::text, "sessionVersion"::int4"#;
pub const DELETE_USER_SESSIONS_SQL: &str =
    r#"DELETE FROM public."session" WHERE "userId" = $1::text"#;
pub const FIND_USER_FOR_LOGIN_SQL: &str = r#"SELECT "id"::text, "name"::text, "email"::text, "image"::text, "role"::text,
       COALESCE(NULLIF(BTRIM("status"::text), ''), 'active'), COALESCE("sessionVersion", 1)::int4,
       "passwordHash"::text, ("emailVerified" IS NOT NULL)
FROM public."user" WHERE lower(btrim("email"::text)) = $1::text LIMIT 1"#;
pub const CAS_REHASH_PASSWORD_SQL: &str = r#"UPDATE public."user"
SET "passwordHash" = $1::text WHERE "id" = $2::text AND "passwordHash" = $3::text"#;
pub const BUMP_SESSION_VERSION_SQL: &str = r#"UPDATE public."user"
SET "sessionVersion" = COALESCE("sessionVersion", 1) + 1 WHERE "id" = $1::text RETURNING "sessionVersion"::int4"#;
pub const LOCK_USER_FOR_UNLINK_SQL: &str = r#"SELECT "passwordHash"::text,
       COALESCE(NULLIF(BTRIM("status"::text), ''), 'active'), COALESCE("sessionVersion", 1)::int4
FROM public."user" WHERE "id" = $1::text FOR UPDATE"#;
pub const LIST_USER_ACCOUNT_PROVIDERS_SQL: &str =
    r#"SELECT "provider"::text FROM public."account" WHERE "userId" = $1::text FOR UPDATE"#;
pub const DELETE_USER_OAUTH_ACCOUNT_SQL: &str =
    r#"DELETE FROM public."account" WHERE "userId" = $1::text AND "provider" = $2::text"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthUserRecord {
    pub id: String,
    pub name: Option<String>,
    pub email: Option<String>,
    pub image: Option<String>,
    pub role: String,
    pub status: String,
    pub session_version: u64,
}
impl AuthUserRecord {
    pub fn to_response_json(&self) -> Value {
        json!({ "id": self.id, "name": self.name, "email": self.email, "image": self.image, "role": self.role })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SignupUserOutcome {
    Created { user_id: String, email: String },
    ExistingPendingVerification { user_id: String, email: String },
    Conflict,
}
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VerifiedEmailUser { pub user_id: String, pub session_version: u64 }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PasswordResetUser { pub user_id: String, pub session_version: u64 }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EmailDispatchTarget { pub user_id: String, pub email: String }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RevokeSessionsResult { pub ok: bool, pub session_version: Option<u64> }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnlinkAccountResult { pub changed: bool, pub session_version: u64 }

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PasswordLoginOutcome {
    Authenticated { user: AuthUserRecord, rehashed: bool },
    InvalidInput,
    InvalidCredentials,
    Blocked { message: &'static str },
    EmailVerificationRequired,
    SsoRequired,
}

#[derive(Debug, Clone)]
struct LoginCandidateRow { user: AuthUserRecord, password_hash: Option<String>, email_verified: bool }

pub fn is_oauth_provider(provider: &str) -> bool { VALID_OAUTH_PROVIDERS.contains(&provider) }
pub fn normalize_session_version(raw: i32) -> u64 { u64::try_from(raw.max(1)).unwrap_or(1) }
pub fn empty_creator_role_profile_v2() -> Value {
    serde_json::from_str(EMPTY_CREATOR_ROLE_PROFILE_V2_JSON)
        .expect("static creatorRoleProfile v2 default JSON must be valid")
}
pub fn user_auth_block_message(status: &str) -> Option<&'static str> {
    match status.trim().to_ascii_lowercase().as_str() {
        "active" => None,
        "deleted" => Some(DELETED_ACCOUNT_MSG),
        "merged" => Some(MERGED_ACCOUNT_MSG),
        "suspended" => Some(SUSPENDED_ACCOUNT_MSG),
        _ => Some(UNSUPPORTED_ACCOUNT_MSG),
    }
}

pub fn resolve_signup_name(raw_name: Option<&str>, normalized_email: &str) -> String {
    let trimmed: String = raw_name.unwrap_or("").trim().chars().take(80).collect();
    if !trimmed.is_empty() { return trimmed; }
    normalized_email.split('@').next().unwrap_or("").chars().take(80).collect()
}

pub fn resolve_signup_avatar(raw_avatar: Option<&str>) -> String {
    match raw_avatar.unwrap_or("").trim() {
        "ember-index" => "oklch(0.72 0.185 42)",
        "midnight-archive" => "oklch(0.67 0.13 282)",
        "deep-route" => "oklch(0.7 0.13 222)",
        "mint-signal" => "oklch(0.76 0.14 166)",
        "rose-comment" => "oklch(0.72 0.17 350)",
        "golden-run" => "oklch(0.78 0.15 78)",
        legacy @ ("#ff5a36" | "#9b7bff" | "#5a8cff" | "#22b8a6" | "#ff6b9d" | "#f4a52a") => legacy,
        _ => DEFAULT_SIGNUP_AVATAR,
    }.to_string()
}

pub fn resolve_signup_avatar_image(raw_image: Option<&str>) -> Option<String> {
    let raw = raw_image?.trim();
    let (header, b64) = raw.split_once(',')?;
    let mime = match header.to_ascii_lowercase().as_str() {
        "data:image/png;base64" => "png",
        "data:image/jpeg;base64" => "jpeg",
        "data:image/webp;base64" => "webp",
        _ => return None,
    };
    if !is_valid_std_base64(b64) { return None; }
    let pad = if b64.ends_with("==") { 2 } else if b64.ends_with('=') { 1 } else { 0 };
    if (b64.len() / 4) * 3 - pad > MAX_AVATAR_IMAGE_BYTES { return None; }
    let prefix = decode_std_base64_prefix(b64, 32)?;
    let ok = match mime {
        "png" => prefix.len() >= 8 && prefix[..8] == [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
        "jpeg" => prefix.len() >= 3 && prefix[..3] == [0xff, 0xd8, 0xff],
        "webp" => prefix.len() >= 12 && &prefix[0..4] == b"RIFF" && &prefix[8..12] == b"WEBP",
        _ => false,
    };
    ok.then(|| raw.to_string())
}

fn is_valid_std_base64(value: &str) -> bool {
    if value.is_empty() || !value.len().is_multiple_of(4) { return false; }
    let bytes = value.as_bytes();
    let pad_start = bytes.iter().position(|&b| b == b'=').unwrap_or(bytes.len());
    bytes.len() - pad_start <= 2
        && bytes[pad_start..].iter().all(|&b| b == b'=')
        && bytes[..pad_start].iter().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/'))
}

fn std_b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

fn decode_std_base64_prefix(base64: &str, max_chars: usize) -> Option<Vec<u8>> {
    let take_len = base64.len().min(max_chars - (max_chars % 4));
    let mut out = Vec::with_capacity((take_len / 4) * 3);
    for chunk in base64.as_bytes()[..take_len].as_chunks::<4>().0 {
        let (v0, v1) = (std_b64_val(chunk[0])?, std_b64_val(chunk[1])?);
        out.push((v0 << 2) | (v1 >> 4));
        if chunk[2] != b'=' {
            let v2 = std_b64_val(chunk[2])?;
            out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
            if chunk[3] != b'=' {
                out.push(((v2 & 0x03) << 6) | std_b64_val(chunk[3])?);
            }
        }
    }
    Some(out)
}

fn row_err(ctx: &'static str, err: tokio_postgres::Error) -> PgRwError { map_pg_unavailable(ctx, err) }

pub fn fetch_auth_providers_config(pool: &PgRwPool) -> Result<Value, PgRwError> {
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = client.query_opt(AUTH_PROVIDERS_CONFIG_SQL, &[]).await
                .map_err(|e| row_err("auth.providers_config", e))?;
            let raw = match row {
                Some(r) => r.try_get::<_, Option<Value>>(0).map_err(|e| row_err("auth.providers_config_decode", e))?,
                None => None,
            };
            Ok(sanitize_app_config(raw.as_ref()))
        })
    })
}

/// 조직 SSO 필수(`require_sso`) 구성원(대표 제외)의 비밀번호 로그인 차단 여부를 조회한다.
/// SSO 테이블이 없는 미마이그레이션 환경(`42P01`)에서는 차단하지 않는다.
pub fn has_require_sso_for_password_login(pool: &PgRwPool, user_id: &str) -> Result<bool, PgRwError> {
    if user_id.trim().is_empty() { return Ok(false); }
    let user_id = user_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            match client.query_opt(REQUIRE_SSO_PASSWORD_LOGIN_SQL, &[&user_id]).await {
                Ok(Some(_)) => Ok(true),
                Ok(None) => Ok(false),
                Err(err) if is_pg_sqlstate(&err, SQLSTATE_UNDEFINED_TABLE) => Ok(false),
                Err(err) => Err(row_err("auth.require_sso_guard", err)),
            }
        })
    })
}

pub fn create_pending_signup_user(
    pool: &PgRwPool,
    email: &str,
    password: &str,
    name: Option<&str>,
    avatar: Option<&str>,
    image: Option<&str>,
) -> Result<SignupUserOutcome, PgRwError> {
    let normalized_email = normalize_email(email);
    if !is_valid_email_basic(&normalized_email) {
        return Err(PgRwError::BadRequest(INVALID_EMAIL_MSG.to_string()));
    }
    if let Some(policy_err) = password_policy_error(password) {
        return Err(PgRwError::BadRequest(policy_err));
    }
    let (display_name, avatar_color, avatar_image) = (
        resolve_signup_name(name, &normalized_email),
        resolve_signup_avatar(avatar),
        resolve_signup_avatar_image(image),
    );
    let password_hash = hash_password(password)
        .map_err(|_| PgRwError::Unavailable(ENTROPY_UNAVAILABLE_MSG.to_string()))?;
    let (user_id, profile) = (random_uuid_v4(), empty_creator_role_profile_v2());

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let inserted = match tx.query_opt(
                INSERT_PENDING_SIGNUP_USER_SQL,
                &[&user_id, &normalized_email, &display_name, &avatar_image, &avatar_color, &password_hash, &profile],
            ).await {
                Ok(opt) => opt,
                Err(err) if is_unique_violation(&err) => return Ok(SignupUserOutcome::Conflict),
                Err(err) => return Err(row_err("auth.signup.insert", err)),
            };
            if let Some(row) = inserted {
                let id: String = row.try_get(0).map_err(|e| row_err("auth.signup.decode", e))?;
                let saved_email: String = row.try_get(1).map_err(|e| row_err("auth.signup.decode", e))?;
                return Ok(SignupUserOutcome::Created { user_id: id, email: saved_email });
            }
            let Some(row) = tx.query_opt(FIND_USER_FOR_EMAIL_DISPATCH_SQL, &[&normalized_email]).await
                .map_err(|e| row_err("auth.signup.lookup_existing", e))?
            else { return Ok(SignupUserOutcome::Conflict); };
            let id: String = row.try_get(0).map_err(|e| row_err("auth.signup.existing_decode", e))?;
            let saved_email: Option<String> = row.try_get(1).map_err(|e| row_err("auth.signup.existing_decode", e))?;
            let verified: bool = row.try_get(2).map_err(|e| row_err("auth.signup.existing_decode", e))?;
            let has_pw: bool = row.try_get(3).map_err(|e| row_err("auth.signup.existing_decode", e))?;
            let status: String = row.try_get(4).map_err(|e| row_err("auth.signup.existing_decode", e))?;
            if let Some(email_addr) = saved_email {
                if has_pw && !verified && status.eq_ignore_ascii_case("active") {
                    return Ok(SignupUserOutcome::ExistingPendingVerification { user_id: id, email: email_addr });
                }
            }
            Ok(SignupUserOutcome::Conflict)
        })
    })
}

fn consume_token_and_update_password(
    pool: &PgRwPool,
    purpose: AuthTokenPurpose,
    update_sql: &'static str,
    raw_token: &str,
    new_password: &str,
    err_ctx: &'static str,
) -> Result<Option<(String, u64)>, PgRwError> {
    if let Some(policy_err) = password_policy_error(new_password) {
        return Err(PgRwError::BadRequest(policy_err));
    }
    let trimmed_token = raw_token.trim();
    if !is_valid_raw_auth_token(trimmed_token) { return Ok(None); }
    let password_hash = hash_password(new_password)
        .map_err(|_| PgRwError::Unavailable(ENTROPY_UNAVAILABLE_MSG.to_string()))?;
    let token_owned = trimmed_token.to_string();

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(user_id) = consume_token_in_tx(tx, purpose, &token_owned).await? else { return Ok(None); };
            let Some(row) = tx.query_opt(update_sql, &[&password_hash, &user_id]).await
                .map_err(|e| row_err(err_ctx, e))?
            else { return Ok(None); };
            let updated_id: String = row.try_get(0).map_err(|e| row_err(err_ctx, e))?;
            let sv_raw: i32 = row.try_get(1).map_err(|e| row_err(err_ctx, e))?;
            tx.execute(DELETE_USER_SESSIONS_SQL, &[&user_id]).await
                .map_err(|e| row_err(err_ctx, e))?;
            Ok(Some((updated_id, normalize_session_version(sv_raw))))
        })
    })
}

pub fn verify_email_and_set_password(
    pool: &PgRwPool,
    raw_token: &str,
    new_password: &str,
) -> Result<Option<VerifiedEmailUser>, PgRwError> {
    consume_token_and_update_password(
        pool, AuthTokenPurpose::VerifyEmail, VERIFY_EMAIL_UPDATE_USER_SQL,
        raw_token, new_password, "auth.verify_email",
    ).map(|opt| opt.map(|(user_id, session_version)| VerifiedEmailUser { user_id, session_version }))
}

pub fn confirm_password_reset(
    pool: &PgRwPool,
    raw_token: &str,
    new_password: &str,
) -> Result<Option<PasswordResetUser>, PgRwError> {
    consume_token_and_update_password(
        pool, AuthTokenPurpose::ResetPassword, CONFIRM_PASSWORD_RESET_UPDATE_USER_SQL,
        raw_token, new_password, "auth.password_reset",
    ).map(|opt| opt.map(|(user_id, session_version)| PasswordResetUser { user_id, session_version }))
}

pub fn authenticate_password_login(
    pool: &PgRwPool,
    email: &str,
    password: &str,
) -> Result<PasswordLoginOutcome, PgRwError> {
    let normalized_email = normalize_email(email);
    if normalized_email.is_empty() || !is_password_verification_bounded(password) {
        return Ok(PasswordLoginOutcome::InvalidInput);
    }
    let Some(row) = fetch_login_candidate(pool, &normalized_email)? else {
        let _ = verify_dummy_password(password);
        return Ok(PasswordLoginOutcome::InvalidCredentials);
    };
    let Some(stored_hash) = row.password_hash.as_deref().filter(|s| !s.is_empty()) else {
        let _ = verify_dummy_password(password);
        return Ok(PasswordLoginOutcome::InvalidCredentials);
    };
    let check = verify_password(password, Some(stored_hash));
    if !check.valid { return Ok(PasswordLoginOutcome::InvalidCredentials); }
    if let Some(message) = user_auth_block_message(&row.user.status) {
        return Ok(PasswordLoginOutcome::Blocked { message });
    }
    if !row.email_verified { return Ok(PasswordLoginOutcome::EmailVerificationRequired); }
    if has_require_sso_for_password_login(pool, &row.user.id)? {
        return Ok(PasswordLoginOutcome::SsoRequired);
    }
    let mut rehashed = false;
    if check.needs_rehash {
        let upgraded_hash = hash_password(password)
            .map_err(|_| PgRwError::Unavailable(ENTROPY_UNAVAILABLE_MSG.to_string()))?;
        let (user_id, expected_old) = (row.user.id.clone(), stored_hash.to_string());
        let updated = pool.with_rw_tx(move |tx| {
            Box::pin(async move {
                tx.execute(CAS_REHASH_PASSWORD_SQL, &[&upgraded_hash, &user_id, &expected_old]).await
                    .map_err(|e| row_err("auth.login.rehash", e))
            })
        })?;
        rehashed = updated > 0;
    }
    Ok(PasswordLoginOutcome::Authenticated { user: row.user, rehashed })
}

fn fetch_login_candidate(pool: &PgRwPool, normalized_email: &str) -> Result<Option<LoginCandidateRow>, PgRwError> {
    let email_owned = normalized_email.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client.query_opt(FIND_USER_FOR_LOGIN_SQL, &[&email_owned]).await
                .map_err(|e| row_err("auth.login.lookup", e))?
            else { return Ok(None); };
            let role_raw: Option<String> = row.try_get(4).map_err(|e| row_err("auth.login.decode", e))?;
            let sv_raw: i32 = row.try_get(6).map_err(|e| row_err("auth.login.decode", e))?;
            Ok(Some(LoginCandidateRow {
                user: AuthUserRecord {
                    id: row.try_get(0).map_err(|e| row_err("auth.login.decode", e))?,
                    name: row.try_get(1).map_err(|e| row_err("auth.login.decode", e))?,
                    email: row.try_get(2).map_err(|e| row_err("auth.login.decode", e))?,
                    image: row.try_get(3).map_err(|e| row_err("auth.login.decode", e))?,
                    role: normalize_user_role(role_raw.as_deref()),
                    status: row.try_get(5).map_err(|e| row_err("auth.login.decode", e))?,
                    session_version: normalize_session_version(sv_raw),
                },
                password_hash: row.try_get(7).map_err(|e| row_err("auth.login.decode", e))?,
                email_verified: row.try_get(8).map_err(|e| row_err("auth.login.decode", e))?,
            }))
        })
    })
}

/// `"sessionVersion"` 증가를 먼저 커밋하고 보조 `"session"` 테이블 삭제 실패는 허용한다
/// (`user-lifecycle.ts:116-125` 패리티 — 동일 트랜잭션 롤백 방지).
pub fn revoke_user_sessions(pool: &PgRwPool, user_id: &str) -> Result<RevokeSessionsResult, PgRwError> {
    if user_id.trim().is_empty() { return Ok(RevokeSessionsResult { ok: false, session_version: None }); }
    if user_id.starts_with("demo-") { return Ok(RevokeSessionsResult { ok: true, session_version: Some(1) }); }
    let uid = user_id.to_string();
    let bumped = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(row) = tx.query_opt(BUMP_SESSION_VERSION_SQL, &[&uid]).await
                .map_err(|e| row_err("auth.revoke_sessions.bump", e))?
            else { return Ok(None); };
            let sv_raw: i32 = row.try_get(0).map_err(|e| row_err("auth.revoke_sessions.decode", e))?;
            Ok(Some(normalize_session_version(sv_raw)))
        })
    })?;
    let Some(session_version) = bumped else { return Ok(RevokeSessionsResult { ok: false, session_version: None }); };
    let cleanup_uid = user_id.to_string();
    let _ = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            tx.execute(DELETE_USER_SESSIONS_SQL, &[&cleanup_uid]).await
                .map_err(|e| row_err("auth.revoke_sessions.delete_sessions", e))
        })
    });
    Ok(RevokeSessionsResult { ok: true, session_version: Some(session_version) })
}

pub fn unlink_oauth_account(
    pool: &PgRwPool,
    user_id: &str,
    provider: &str,
) -> Result<UnlinkAccountResult, PgRwError> {
    if user_id.trim().is_empty() { return Err(PgRwError::Unauthorized(REAUTH_REQUIRED_MSG.to_string())); }
    if !is_oauth_provider(provider) { return Err(PgRwError::BadRequest(UNSUPPORTED_PROVIDER_MSG.to_string())); }
    let (uid, prov) = (user_id.to_string(), provider.to_string());

    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let Some(user_row) = tx.query_opt(LOCK_USER_FOR_UNLINK_SQL, &[&uid]).await
                .map_err(|e| row_err("auth.unlink.lock_user", e))?
            else { return Err(PgRwError::Unauthorized(REAUTH_REQUIRED_MSG.to_string())); };
            let password_hash: Option<String> = user_row.try_get(0).map_err(|e| row_err("auth.unlink.decode", e))?;
            let status: String = user_row.try_get(1).map_err(|e| row_err("auth.unlink.decode", e))?;
            let current_sv = normalize_session_version(user_row.try_get(2).map_err(|e| row_err("auth.unlink.decode", e))?);
            if user_auth_block_message(&status).is_some() {
                return Err(PgRwError::Unauthorized(REAUTH_REQUIRED_MSG.to_string()));
            }
            let account_rows = tx.query(LIST_USER_ACCOUNT_PROVIDERS_SQL, &[&uid]).await
                .map_err(|e| row_err("auth.unlink.list_accounts", e))?;
            let (mut has_target, mut has_other) = (false, false);
            for row in account_rows {
                let linked: String = row.try_get(0).map_err(|e| row_err("auth.unlink.decode_account", e))?;
                if linked == prov { has_target = true; } else { has_other = true; }
            }
            if !has_target { return Ok(UnlinkAccountResult { changed: false, session_version: current_sv }); }
            if !password_hash.as_deref().is_some_and(|s| !s.is_empty()) && !has_other {
                return Err(PgRwError::Conflict {
                    code: Some("LAST_LOGIN_METHOD".to_string()),
                    message: LAST_LOGIN_METHOD_MSG.to_string(),
                    details: None,
                });
            }
            tx.execute(DELETE_USER_OAUTH_ACCOUNT_SQL, &[&uid, &prov]).await
                .map_err(|e| row_err("auth.unlink.delete_account", e))?;
            let updated_row = tx.query_opt(BUMP_SESSION_VERSION_SQL, &[&uid]).await
                .map_err(|e| row_err("auth.unlink.bump_session", e))?
                .ok_or_else(|| PgRwError::Unauthorized(REAUTH_REQUIRED_MSG.to_string()))?;
            let next_sv = normalize_session_version(updated_row.try_get(0).map_err(|e| row_err("auth.unlink.decode", e))?);
            tx.execute(DELETE_USER_SESSIONS_SQL, &[&uid]).await
                .map_err(|e| row_err("auth.unlink.delete_sessions", e))?;
            Ok(UnlinkAccountResult { changed: true, session_version: next_sv })
        })
    })
}

fn find_user_for_email_dispatch(
    pool: &PgRwPool,
    email: &str,
    require_verified: bool,
) -> Result<Option<EmailDispatchTarget>, PgRwError> {
    let normalized_email = normalize_email(email);
    if !is_valid_email_basic(&normalized_email) { return Ok(None); }
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let Some(row) = client.query_opt(FIND_USER_FOR_EMAIL_DISPATCH_SQL, &[&normalized_email]).await
                .map_err(|e| row_err("auth.email_dispatch.lookup", e))?
            else { return Ok(None); };
            let user_id: String = row.try_get(0).map_err(|e| row_err("auth.email_dispatch.decode", e))?;
            let saved_email: Option<String> = row.try_get(1).map_err(|e| row_err("auth.email_dispatch.decode", e))?;
            let verified: bool = row.try_get(2).map_err(|e| row_err("auth.email_dispatch.decode", e))?;
            let has_pw: bool = row.try_get(3).map_err(|e| row_err("auth.email_dispatch.decode", e))?;
            let status: String = row.try_get(4).map_err(|e| row_err("auth.email_dispatch.decode", e))?;
            let matches_state = if require_verified { verified } else { !verified };
            Ok(saved_email
                .filter(|_| has_pw && matches_state && status.eq_ignore_ascii_case("active"))
                .map(|email| EmailDispatchTarget { user_id, email }))
        })
    })
}

pub fn find_user_for_verification_resend(pool: &PgRwPool, email: &str) -> Result<Option<EmailDispatchTarget>, PgRwError> {
    find_user_for_email_dispatch(pool, email, false)
}

pub fn find_user_for_password_reset(pool: &PgRwPool, email: &str) -> Result<Option<EmailDispatchTarget>, PgRwError> {
    find_user_for_email_dispatch(pool, email, true)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: &[&str] = &[
        AUTH_PROVIDERS_CONFIG_SQL, REQUIRE_SSO_PASSWORD_LOGIN_SQL, INSERT_PENDING_SIGNUP_USER_SQL,
        FIND_USER_FOR_EMAIL_DISPATCH_SQL, VERIFY_EMAIL_UPDATE_USER_SQL, CONFIRM_PASSWORD_RESET_UPDATE_USER_SQL,
        DELETE_USER_SESSIONS_SQL, FIND_USER_FOR_LOGIN_SQL, CAS_REHASH_PASSWORD_SQL,
        BUMP_SESSION_VERSION_SQL, LOCK_USER_FOR_UNLINK_SQL, LIST_USER_ACCOUNT_PROVIDERS_SQL,
        DELETE_USER_OAUTH_ACCOUNT_SQL,
    ];

    #[test]
    fn all_credentials_sql_statements_forbid_runtime_ddl_and_bind_safely() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("CREATE ") && !upper.contains("ALTER ") && !upper.contains("DROP ") && !upper.contains("TRUNCATE "), "{sql}");
        }
        assert!(AUTH_PROVIDERS_CONFIG_SQL.contains(r#"public."app_setting""#) && AUTH_PROVIDERS_CONFIG_SQL.contains("'config'"));
        assert!(INSERT_PENDING_SIGNUP_USER_SQL.contains(r#"ON CONFLICT ("email") DO NOTHING"#));
        assert!(INSERT_PENDING_SIGNUP_USER_SQL.contains("now() AT TIME ZONE 'UTC'"));
        assert!(VERIFY_EMAIL_UPDATE_USER_SQL.contains(r#""emailVerified" = (now() AT TIME ZONE 'UTC')"#));
        assert!(VERIFY_EMAIL_UPDATE_USER_SQL.contains(r#""status" = 'active'"#));
        assert!(CONFIRM_PASSWORD_RESET_UPDATE_USER_SQL.contains(r#""emailVerified" = (now() AT TIME ZONE 'UTC')"#));
        assert!(FIND_USER_FOR_LOGIN_SQL.contains(r#"lower(btrim("email"::text)) = $1::text"#));
        assert!(CAS_REHASH_PASSWORD_SQL.contains(r#"AND "passwordHash" = $3::text"#));
        assert!(LOCK_USER_FOR_UNLINK_SQL.contains("FOR UPDATE") && LIST_USER_ACCOUNT_PROVIDERS_SQL.contains("FOR UPDATE"));
        assert!(DELETE_USER_SESSIONS_SQL.contains(r#"public."session""#) && DELETE_USER_OAUTH_ACCOUNT_SQL.contains(r#"public."account""#));
    }

    #[test]
    fn require_sso_query_shape_matches_pg17_schema_without_active_column() {
        for needle in [
            "public.production_organization_member m", "public.organization_sso_provider p",
            "p.organization_id = m.organization_id", "m.user_id = $1::text",
            "p.enabled = TRUE", "p.require_sso = TRUE", "m.role <> 'owner'", "LIMIT 1",
        ] {
            assert!(REQUIRE_SSO_PASSWORD_LOGIN_SQL.contains(needle), "missing {needle}");
        }
        assert!(!REQUIRE_SSO_PASSWORD_LOGIN_SQL.contains(".active"));
    }

    #[test]
    fn helpers_preserve_nestjs_error_avatar_and_v2_profile_contracts() {
        assert_eq!(user_auth_block_message("active"), None);
        assert_eq!(user_auth_block_message("  ACTIVE "), None);
        assert_eq!(user_auth_block_message("deleted"), Some(DELETED_ACCOUNT_MSG));
        assert_eq!(user_auth_block_message("merged"), Some(MERGED_ACCOUNT_MSG));
        assert_eq!(user_auth_block_message("suspended"), Some(SUSPENDED_ACCOUNT_MSG));
        assert_eq!(user_auth_block_message("unknown"), Some(UNSUPPORTED_ACCOUNT_MSG));
        assert_eq!((normalize_session_version(-5), normalize_session_version(0), normalize_session_version(4)), (1, 1, 4));
        assert_eq!(resolve_signup_name(Some("  Kim  "), "a@b.com"), "Kim");
        assert_eq!(resolve_signup_name(Some("   "), "creator@toonstudio.cloud"), "creator");
        assert_eq!(resolve_signup_name(Some(&"가".repeat(100)), "a@b.com").chars().count(), 80);
        assert_eq!(resolve_signup_avatar(Some("mint-signal")), "oklch(0.76 0.14 166)");
        assert_eq!(resolve_signup_avatar(Some("#22b8a6")), "#22b8a6");
        assert_eq!(resolve_signup_avatar(Some("not-valid")), DEFAULT_SIGNUP_AVATAR);

        let png = "data:image/png;base64,iVBORw0KGgo=";
        assert_eq!(resolve_signup_avatar_image(Some(png)).as_deref(), Some(png));
        assert_eq!(resolve_signup_avatar_image(Some("data:image/svg+xml;base64,AAAA")), None);
        assert_eq!(resolve_signup_avatar_image(Some("data:image/png;base64,AAAA")), None);
        assert_eq!(resolve_signup_avatar_image(Some("data:image/png;base64,iVB=Rw0KGgo=")), None);
        assert!(VALID_OAUTH_PROVIDERS.into_iter().all(is_oauth_provider));
        assert!(!is_oauth_provider("discord"));

        let profile = empty_creator_role_profile_v2();
        assert_eq!((profile["version"].as_i64(), profile["roleVisibility"].as_bool()), (Some(2), Some(false)));
        assert_eq!(profile["visibility"]["roles"], false);
        assert_eq!((profile["defaultNotificationLevel"].as_str(), profile["onboarding"]["status"].as_str(), profile["onboarding"]["step"].as_i64()), (Some("standard"), Some("not-started"), Some(1)));
    }
}
