#![forbid(unsafe_code)]
//! `public.personal_cloud_connection` PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS `PersonalCloudRepository` 패리티).
//! - 정본 스키마: `apps/api/src/platform/database/migrations/0051_personal_cloud_connections.sql`
//! - 런타임 DDL 금지, 모든 시각은 UTC ISO-8601 밀리초 문자열, 공개 `PgRwPool` 함수는 모두 동기 인터페이스다.

use std::fmt;

use serde::{Deserialize, Serialize};
use tokio_postgres::Row;

use super::studio_project_library::parse_iso8601_offset_ms;
use super::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const PERSONAL_CLOUD_PROVIDERS: [&str; 3] = ["google-drive", "dropbox", "onedrive"];
pub const MIN_TOKEN_ENVELOPE_LEN: usize = 32;
pub const MAX_TOKEN_ENVELOPE_LEN: usize = 32_768;
pub const MAX_ACCOUNT_FIELD_LEN: usize = 512;
pub const MAX_TOKEN_TYPE_LEN: usize = 64;
pub const MAX_SCOPE_LEN: usize = 4_096;

pub const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
pub const INVALID_PROVIDER_MSG: &str = "지원하지 않는 개인 저장소예요.";
pub const INVALID_INPUT_MSG: &str = "개인 저장소 연결 정보 형식을 확인해 주세요.";
pub const INVALID_TOKEN_ENVELOPE_MSG: &str = "개인 저장소 토큰 형식을 확인해 주세요.";
pub const INVALID_TIMESTAMP_MSG: &str = "개인 저장소 시각 형식을 확인해 주세요.";
pub const UPSERT_FAILED_MSG: &str = "개인 저장소 연결 정보를 저장하지 못했어요.";

macro_rules! connection_sql {
    ($prefix:literal, $suffix:literal) => {
        concat!(
            $prefix,
            r#""userId", "provider", "providerAccountId", "accountLabel", "#,
            r#""encryptedAccessToken", "encryptedRefreshToken", "tokenType", "scope", "#,
            r#"to_char(("accessTokenExpiresAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "#,
            r#"to_char(("createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "#,
            r#"to_char(("updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), "#,
            r#"CASE WHEN "lastUsedAt" IS NULL THEN NULL ELSE to_char(("lastUsedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END"#,
            $suffix,
        )
    };
}

pub const SELECT_COLS: &str = connection_sql!("", "");

const LIST_CONNECTIONS_SQL: &str = connection_sql!(
    "SELECT ",
    r#" FROM public.personal_cloud_connection WHERE "userId" = $1::text ORDER BY "provider" ASC"#
);
const FIND_CONNECTION_SQL: &str = connection_sql!(
    "SELECT ",
    r#" FROM public.personal_cloud_connection WHERE "userId" = $1::text AND "provider" = $2::text LIMIT 1"#
);
const UPSERT_CONNECTION_SQL: &str = connection_sql!(
    r#"INSERT INTO public.personal_cloud_connection ("userId", "provider", "providerAccountId", "accountLabel", "encryptedAccessToken", "encryptedRefreshToken", "tokenType", "scope", "accessTokenExpiresAt", "createdAt", "updatedAt", "lastUsedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text::timestamptz, $10::text::timestamptz, $11::text::timestamptz, $12::text::timestamptz) ON CONFLICT ("userId", "provider") DO UPDATE SET "providerAccountId" = EXCLUDED."providerAccountId", "accountLabel" = EXCLUDED."accountLabel", "encryptedAccessToken" = EXCLUDED."encryptedAccessToken", "encryptedRefreshToken" = EXCLUDED."encryptedRefreshToken", "tokenType" = EXCLUDED."tokenType", "scope" = EXCLUDED."scope", "accessTokenExpiresAt" = EXCLUDED."accessTokenExpiresAt", "updatedAt" = EXCLUDED."updatedAt" RETURNING "#,
    ""
);
const UPDATE_TOKENS_SQL: &str = connection_sql!(
    r#"UPDATE public.personal_cloud_connection SET "encryptedAccessToken" = $3::text, "encryptedRefreshToken" = $4::text, "tokenType" = $5::text, "scope" = $6::text, "accessTokenExpiresAt" = $7::text::timestamptz, "updatedAt" = $8::text::timestamptz, "lastUsedAt" = $9::text::timestamptz WHERE "userId" = $1::text AND "provider" = $2::text RETURNING "#,
    ""
);
const TOUCH_CONNECTION_SQL: &str = r#"UPDATE public.personal_cloud_connection SET "lastUsedAt" = $3::text::timestamptz, "updatedAt" = $4::text::timestamptz WHERE "userId" = $1::text AND "provider" = $2::text"#;
const REMOVE_CONNECTION_SQL: &str =
    r#"DELETE FROM public.personal_cloud_connection WHERE "userId" = $1::text AND "provider" = $2::text"#;

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonalCloudConnectionRow {
    pub user_id: String,
    pub provider: String,
    pub provider_account_id: String,
    pub account_label: String,
    pub encrypted_access_token: String,
    pub encrypted_refresh_token: String,
    pub token_type: String,
    pub scope: String,
    pub access_token_expires_at: String,
    pub created_at: String,
    pub updated_at: String,
    pub last_used_at: Option<String>,
}

impl fmt::Debug for PersonalCloudConnectionRow {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PersonalCloudConnectionRow")
            .field("user_id", &self.user_id)
            .field("provider", &self.provider)
            .field("provider_account_id", &self.provider_account_id)
            .field("account_label", &self.account_label)
            .field("encrypted_access_token", &"[REDACTED]")
            .field("encrypted_refresh_token", &"[REDACTED]")
            .field("token_type", &self.token_type)
            .field("scope", &self.scope)
            .field("access_token_expires_at", &self.access_token_expires_at)
            .field("created_at", &self.created_at)
            .field("updated_at", &self.updated_at)
            .field("last_used_at", &self.last_used_at)
            .finish()
    }
}

fn redact_pg_error(raw: &str) -> String { redact_pg_error_text(raw, "") }
fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error(&format!("row decode error: {err}")))
}

fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "23503" => PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into()),
        "23514" | "22P02" | "22P05" | "22021" | "22007" | "22008" => {
            PgRwError::BadRequest(INVALID_INPUT_MSG.into())
        }
        _ => PgRwError::Unavailable(redacted_msg),
    }
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    let redacted = redact_pg_error(&err.to_string());
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code(), redacted);
    }
    PgRwError::Unavailable(redacted)
}

fn reject_nul(value: &str, msg: &'static str) -> Result<(), PgRwError> {
    if value.contains('\0') { Err(PgRwError::BadRequest(msg.into())) } else { Ok(()) }
}

fn validate_user_id(user_id: &str) -> Result<String, PgRwError> {
    reject_nul(user_id, INVALID_INPUT_MSG)?;
    if user_id.trim().is_empty() { return Err(PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into())); }
    Ok(user_id.to_string())
}

pub fn parse_provider(provider: &str) -> Result<&'static str, PgRwError> {
    reject_nul(provider, INVALID_PROVIDER_MSG)?;
    PERSONAL_CLOUD_PROVIDERS
        .iter()
        .copied()
        .find(|cand| *cand == provider)
        .ok_or_else(|| PgRwError::BadRequest(INVALID_PROVIDER_MSG.into()))
}

fn validate_text_len(value: &str, min: usize, max: usize, msg: &'static str) -> Result<String, PgRwError> {
    reject_nul(value, msg)?;
    let len = value.chars().count();
    if value.trim().is_empty() || !(min..=max).contains(&len) {
        return Err(PgRwError::BadRequest(msg.into()));
    }
    Ok(value.to_string())
}

fn validate_token_envelope(raw: &str) -> Result<String, PgRwError> {
    validate_text_len(raw, MIN_TOKEN_ENVELOPE_LEN, MAX_TOKEN_ENVELOPE_LEN, INVALID_TOKEN_ENVELOPE_MSG)
}

fn validate_iso_timestamp(raw: &str) -> Result<(String, i64), PgRwError> {
    reject_nul(raw, INVALID_TIMESTAMP_MSG)?;
    let ms = parse_iso8601_offset_ms(raw).ok_or_else(|| PgRwError::BadRequest(INVALID_TIMESTAMP_MSG.into()))?;
    Ok((raw.to_string(), ms))
}

fn validate_connection_row(row: &PersonalCloudConnectionRow) -> Result<PersonalCloudConnectionRow, PgRwError> {
    let user_id = validate_user_id(&row.user_id)?;
    let provider = parse_provider(&row.provider)?.to_string();
    let provider_account_id = validate_text_len(&row.provider_account_id, 1, MAX_ACCOUNT_FIELD_LEN, INVALID_INPUT_MSG)?;
    let account_label = validate_text_len(&row.account_label, 1, MAX_ACCOUNT_FIELD_LEN, INVALID_INPUT_MSG)?;
    let encrypted_access_token = validate_token_envelope(&row.encrypted_access_token)?;
    let encrypted_refresh_token = validate_token_envelope(&row.encrypted_refresh_token)?;
    let token_type = validate_text_len(&row.token_type, 1, MAX_TOKEN_TYPE_LEN, INVALID_INPUT_MSG)?;
    let scope = validate_text_len(&row.scope, 1, MAX_SCOPE_LEN, INVALID_INPUT_MSG)?;
    let (access_token_expires_at, _) = validate_iso_timestamp(&row.access_token_expires_at)?;
    let (created_at, created_ms) = validate_iso_timestamp(&row.created_at)?;
    let (updated_at, updated_ms) = validate_iso_timestamp(&row.updated_at)?;
    if updated_ms < created_ms {
        return Err(PgRwError::BadRequest(INVALID_TIMESTAMP_MSG.into()));
    }
    let last_used_at = match row.last_used_at.as_deref() {
        Some(raw) => {
            let (ts, last_used_ms) = validate_iso_timestamp(raw)?;
            if last_used_ms < created_ms { return Err(PgRwError::BadRequest(INVALID_TIMESTAMP_MSG.into())); }
            Some(ts)
        }
        None => None,
    };
    Ok(PersonalCloudConnectionRow {
        user_id, provider, provider_account_id, account_label,
        encrypted_access_token, encrypted_refresh_token, token_type, scope,
        access_token_expires_at, created_at, updated_at, last_used_at,
    })
}

fn row_to_connection(row: &Row) -> Result<PersonalCloudConnectionRow, PgRwError> {
    let provider: String = row.try_get(1).map_err(decode_err)?;
    if !PERSONAL_CLOUD_PROVIDERS.contains(&provider.as_str()) {
        return Err(PgRwError::Unavailable("row decode error: invalid personal cloud provider".into()));
    }
    Ok(PersonalCloudConnectionRow {
        user_id: row.try_get(0).map_err(decode_err)?,
        provider,
        provider_account_id: row.try_get(2).map_err(decode_err)?,
        account_label: row.try_get(3).map_err(decode_err)?,
        encrypted_access_token: row.try_get(4).map_err(decode_err)?,
        encrypted_refresh_token: row.try_get(5).map_err(decode_err)?,
        token_type: row.try_get(6).map_err(decode_err)?,
        scope: row.try_get(7).map_err(decode_err)?,
        access_token_expires_at: row.try_get(8).map_err(decode_err)?,
        created_at: row.try_get(9).map_err(decode_err)?,
        updated_at: row.try_get(10).map_err(decode_err)?,
        last_used_at: row.try_get(11).map_err(decode_err)?,
    })
}

pub fn list_connections(pool: &PgRwPool, user_id: &str) -> Result<Vec<PersonalCloudConnectionRow>, PgRwError> {
    let uid = validate_user_id(user_id)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client.query(LIST_CONNECTIONS_SQL, &[&uid]).await.map_err(map_pg_error)?;
            rows.iter().map(row_to_connection).collect()
        })
    })
}

pub fn find_connection(pool: &PgRwPool, user_id: &str, provider: &str) -> Result<Option<PersonalCloudConnectionRow>, PgRwError> {
    let uid = validate_user_id(user_id)?;
    let prov = parse_provider(provider)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client.query_opt(FIND_CONNECTION_SQL, &[&uid, &prov]).await.map_err(map_pg_error)?;
            row.as_ref().map(row_to_connection).transpose()
        })
    })
}

pub fn upsert_connection(pool: &PgRwPool, row: &PersonalCloudConnectionRow) -> Result<PersonalCloudConnectionRow, PgRwError> {
    let valid = validate_connection_row(row)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(
                    UPSERT_CONNECTION_SQL,
                    &[
                        &valid.user_id, &valid.provider, &valid.provider_account_id, &valid.account_label,
                        &valid.encrypted_access_token, &valid.encrypted_refresh_token, &valid.token_type,
                        &valid.scope, &valid.access_token_expires_at, &valid.created_at, &valid.updated_at,
                        &valid.last_used_at,
                    ],
                )
                .await
                .map_err(map_pg_error)?;
            let Some(row) = row else { return Err(PgRwError::Unavailable(UPSERT_FAILED_MSG.into())); };
            row_to_connection(&row)
        })
    })
}

#[allow(clippy::too_many_arguments)]
pub fn update_tokens(
    pool: &PgRwPool,
    user_id: &str,
    provider: &str,
    enc_access: &str,
    enc_refresh: &str,
    token_type: &str,
    scope: &str,
    expires_at_iso: &str,
    updated_at_iso: &str,
    last_used_at_iso: &str,
) -> Result<Option<PersonalCloudConnectionRow>, PgRwError> {
    let uid = validate_user_id(user_id)?;
    let prov = parse_provider(provider)?;
    let enc_access = validate_token_envelope(enc_access)?;
    let enc_refresh = validate_token_envelope(enc_refresh)?;
    let token_type = validate_text_len(token_type, 1, MAX_TOKEN_TYPE_LEN, INVALID_INPUT_MSG)?;
    let scope = validate_text_len(scope, 1, MAX_SCOPE_LEN, INVALID_INPUT_MSG)?;
    let (expires_at, _) = validate_iso_timestamp(expires_at_iso)?;
    let (updated_at, _) = validate_iso_timestamp(updated_at_iso)?;
    let (last_used_at, _) = validate_iso_timestamp(last_used_at_iso)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let row = tx
                .query_opt(
                    UPDATE_TOKENS_SQL,
                    &[&uid, &prov, &enc_access, &enc_refresh, &token_type, &scope, &expires_at, &updated_at, &last_used_at],
                )
                .await
                .map_err(map_pg_error)?;
            row.as_ref().map(row_to_connection).transpose()
        })
    })
}

pub fn touch_connection(
    pool: &PgRwPool,
    user_id: &str,
    provider: &str,
    last_used_at_iso: &str,
    updated_at_iso: &str,
) -> Result<bool, PgRwError> {
    let uid = validate_user_id(user_id)?;
    let prov = parse_provider(provider)?;
    let (last_used_at, _) = validate_iso_timestamp(last_used_at_iso)?;
    let (updated_at, _) = validate_iso_timestamp(updated_at_iso)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let affected = tx
                .execute(TOUCH_CONNECTION_SQL, &[&uid, &prov, &last_used_at, &updated_at])
                .await
                .map_err(map_pg_error)?;
            Ok(affected > 0)
        })
    })
}

pub fn remove_connection(pool: &PgRwPool, user_id: &str, provider: &str) -> Result<bool, PgRwError> {
    let uid = validate_user_id(user_id)?;
    let prov = parse_provider(provider)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let affected = tx.execute(REMOVE_CONNECTION_SQL, &[&uid, &prov]).await.map_err(map_pg_error)?;
            Ok(affected > 0)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    fn count_top_level_expressions(sql: &str) -> usize {
        let (mut depth, mut count, mut in_quote) = (0usize, 1usize, false);
        for ch in sql.chars() {
            match ch {
                '\'' => in_quote = !in_quote,
                '(' if !in_quote => depth += 1,
                ')' if !in_quote => depth = depth.saturating_sub(1),
                ',' if !in_quote && depth == 0 => count += 1,
                _ => {}
            }
        }
        count
    }

    fn sample_row() -> PersonalCloudConnectionRow {
        PersonalCloudConnectionRow {
            user_id: "user-1".into(),
            provider: "google-drive".into(),
            provider_account_id: "acct-1".into(),
            account_label: "artist@example.test".into(),
            encrypted_access_token: "v1.iv-part-000.cipher-000.tag-0000".into(),
            encrypted_refresh_token: "v1.iv-part-111.cipher-111.tag-1111".into(),
            token_type: "Bearer".into(),
            scope: "openid email profile".into(),
            access_token_expires_at: "2026-12-27T10:00:00.000Z".into(),
            created_at: "2026-12-27T09:00:00.000Z".into(),
            updated_at: "2026-12-27T09:00:00.000Z".into(),
            last_used_at: None,
        }
    }

    #[test]
    fn enforces_zero_runtime_ddl_utc_formatting_and_upsert_touch_contracts() {
        for (sql, allow_delete) in [
            (LIST_CONNECTIONS_SQL, false),
            (FIND_CONNECTION_SQL, false),
            (UPSERT_CONNECTION_SQL, false),
            (UPDATE_TOKENS_SQL, false),
            (TOUCH_CONNECTION_SQL, false),
            (REMOVE_CONNECTION_SQL, true),
        ] {
            let tokens: Vec<String> = sql
                .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
                .filter(|t| !t.is_empty())
                .map(str::to_ascii_uppercase)
                .collect();
            for forbidden in ["CREATE", "ALTER", "DROP", "TRUNCATE", "GRANT", "REVOKE"] {
                assert!(!tokens.iter().any(|t| t == forbidden), "forbidden {forbidden} in {sql}");
            }
            if !allow_delete {
                assert!(!tokens.iter().any(|t| t == "DELETE"), "unexpected DELETE in {sql}");
            }
        }
        assert_eq!(count_top_level_expressions(SELECT_COLS), 12);
        for ts_col in ["accessTokenExpiresAt", "createdAt", "updatedAt", "lastUsedAt"] {
            let fmt = format!(r#"to_char(("{ts_col}" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#);
            assert!(SELECT_COLS.contains(&fmt), "missing UTC format for {ts_col}");
        }
        assert!(SELECT_COLS.contains(r#"CASE WHEN "lastUsedAt" IS NULL THEN NULL ELSE"#));
        assert!(LIST_CONNECTIONS_SQL.contains(r#"ORDER BY "provider" ASC"#));
        let (insert_part, after_conflict) = UPSERT_CONNECTION_SQL
            .split_once(r#"ON CONFLICT ("userId", "provider") DO UPDATE SET"#)
            .expect("upsert conflict clause");
        let (update_part, returning_part) = after_conflict.split_once("RETURNING").expect("upsert returning");
        assert!(insert_part.contains(r#""createdAt""#) && insert_part.contains(r#""lastUsedAt""#));
        assert!(!update_part.contains(r#""createdAt""#) && !update_part.contains(r#""lastUsedAt""#));
        assert!(update_part.contains(r#""updatedAt" = EXCLUDED."updatedAt""#));
        assert!(returning_part.contains(r#""createdAt""#) && returning_part.contains(r#""lastUsedAt""#));
        assert!(UPDATE_TOKENS_SQL.contains(r#""updatedAt" = $8::text::timestamptz"#));
        assert!(UPDATE_TOKENS_SQL.contains(r#""lastUsedAt" = $9::text::timestamptz"#));
        assert!(UPDATE_TOKENS_SQL.contains("RETURNING"));
        assert!(TOUCH_CONNECTION_SQL.contains(r#""lastUsedAt" = $3::text::timestamptz"#));
        assert!(TOUCH_CONNECTION_SQL.contains(r#""updatedAt" = $4::text::timestamptz"#));
        assert!(REMOVE_CONNECTION_SQL.starts_with(r#"DELETE FROM public.personal_cloud_connection WHERE"#));
    }

    #[test]
    fn validates_provider_lengths_token_envelopes_nul_and_timestamps() {
        for ok in PERSONAL_CLOUD_PROVIDERS { assert_eq!(parse_provider(ok).unwrap(), ok); }
        for bad in ["", "Google-Drive", "google-drive ", "icloud", "google\0drive"] {
            assert_eq!(parse_provider(bad).unwrap_err(), PgRwError::BadRequest(INVALID_PROVIDER_MSG.into()));
        }
        assert_eq!(validate_user_id("  ").unwrap_err(), PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into()));
        assert!(validate_user_id("user\x0001").is_err());

        let base = sample_row();
        assert!(validate_connection_row(&base).is_ok());
        assert!(validate_connection_row(&PersonalCloudConnectionRow {
            provider_account_id: "가".repeat(MAX_ACCOUNT_FIELD_LEN),
            account_label: "나".repeat(MAX_ACCOUNT_FIELD_LEN),
            encrypted_access_token: "a".repeat(MIN_TOKEN_ENVELOPE_LEN),
            encrypted_refresh_token: "r".repeat(MAX_TOKEN_ENVELOPE_LEN),
            token_type: "T".repeat(MAX_TOKEN_TYPE_LEN),
            scope: "s".repeat(MAX_SCOPE_LEN),
            created_at: "2026-12-27T18:00:00+09:00".into(),
            updated_at: "2026-12-27T09:00:00.000Z".into(),
            last_used_at: Some("2026-12-27T09:00:00.000Z".into()),
            ..base.clone()
        }).is_ok());

        for bad in [
            PersonalCloudConnectionRow { provider_account_id: String::new(), ..base.clone() },
            PersonalCloudConnectionRow { provider_account_id: "a".repeat(513), ..base.clone() },
            PersonalCloudConnectionRow { account_label: " ".into(), ..base.clone() },
            PersonalCloudConnectionRow { account_label: "라".repeat(513), ..base.clone() },
            PersonalCloudConnectionRow { account_label: "a\0b".into(), ..base.clone() },
            PersonalCloudConnectionRow { encrypted_access_token: "a".repeat(31), ..base.clone() },
            PersonalCloudConnectionRow { encrypted_access_token: "a".repeat(32_769), ..base.clone() },
            PersonalCloudConnectionRow { encrypted_access_token: " ".repeat(32), ..base.clone() },
            PersonalCloudConnectionRow { encrypted_refresh_token: "r".repeat(31), ..base.clone() },
            PersonalCloudConnectionRow { encrypted_refresh_token: format!("{}\0", "r".repeat(32)), ..base.clone() },
            PersonalCloudConnectionRow { token_type: String::new(), ..base.clone() },
            PersonalCloudConnectionRow { token_type: "t".repeat(65), ..base.clone() },
            PersonalCloudConnectionRow { scope: String::new(), ..base.clone() },
            PersonalCloudConnectionRow { scope: "s".repeat(4_097), ..base.clone() },
            PersonalCloudConnectionRow { access_token_expires_at: "2026-12-27T10:00:00".into(), ..base.clone() },
            PersonalCloudConnectionRow { updated_at: "2026-12-27T08:59:59.999Z".into(), ..base.clone() },
            PersonalCloudConnectionRow { last_used_at: Some("2026-12-27T08:59:59.999Z".into()), ..base },
        ] {
            assert!(matches!(validate_connection_row(&bad), Err(PgRwError::BadRequest(_))));
        }
    }

    #[test]
    fn redacts_tokens_and_errors_and_serializes_exact_camel_case_keys() {
        let row = sample_row();
        let dbg = format!("{row:?}");
        assert!(!dbg.contains("cipher-000") && !dbg.contains("cipher-111") && dbg.contains("[REDACTED]"));
        let keys: BTreeSet<String> = serde_json::to_value(&row).unwrap().as_object().unwrap().keys().cloned().collect();
        let expected: BTreeSet<String> = [
            "userId", "provider", "providerAccountId", "accountLabel",
            "encryptedAccessToken", "encryptedRefreshToken", "tokenType", "scope",
            "accessTokenExpiresAt", "createdAt", "updatedAt", "lastUsedAt",
        ].into_iter().map(String::from).collect();
        assert_eq!(keys, expected);

        assert_eq!(map_pg_sqlstate("23503", "fk".into()), PgRwError::Unauthorized(LOGIN_REQUIRED_MSG.into()));
        for code in ["23514", "22P02", "22P05", "22021", "22007", "22008"] {
            assert!(matches!(map_pg_sqlstate(code, "bad".into()), PgRwError::BadRequest(_)));
        }
        let redacted = redact_pg_error(concat!("connect postgres", "://", "u:s3cr3t@127.0.0.1:5432/app failed"));
        assert!(matches!(map_pg_sqlstate("08006", redacted), PgRwError::Unavailable(ref m) if !m.contains("s3cr3t")));
    }
}
