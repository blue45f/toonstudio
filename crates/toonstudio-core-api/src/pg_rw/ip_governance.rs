//! `public.ip_governance_issued_trust_seals`, `public.ip_governance_title_revocations`
//! PostgreSQL 17 직접 읽기/쓰기 쿼리 (NestJS `IpGovernanceRepository` 패리티).
//!
//! 최소 권한 ACL 계약 (`scripts/ip-governance-database-contract.mjs`, `0154_ip_governance_persistence.sql`):
//! - `public.ip_governance_issued_trust_seals`: `SELECT` 테이블,
//!   `INSERT (slug, payload, updated_at)` 전용(`superseded_seal_digest_hash` 금지),
//!   `UPDATE (payload, superseded_seal_digest_hash, updated_at)` 전용(`slug` 금지).
//! - `public.ip_governance_title_revocations`: `SELECT` 테이블,
//!   `INSERT (seal_digest_hash, slug, payload, revoked_at)`,
//!   `UPDATE (payload, revoked_at)` 전용(`slug`, `seal_digest_hash` 금지).
//! - `DELETE`, `TRUNCATE`, 런타임 DDL(`CREATE`/`ALTER`/`DROP`) 금지.

#![forbid(unsafe_code)]

use serde_json::Value;

use crate::pg_read_queries::normalize_user_role;
use crate::pg_rw::studio_project_library::parse_iso8601_offset_ms;
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const OPERATOR_REQUIRED_MESSAGE: &str = "운영자 권한이 필요해요.";
pub const ADMIN_REQUIRED_MESSAGE: &str = "이 고위험 변경은 관리자만 실행할 수 있어요.";
pub const SEAL_CONFLICT_CODE: &str = "TRUST_SEAL_CONFLICT";
pub const SEAL_CONFLICT_MESSAGE: &str =
    "인증이 변경됐어요. 최신 인증 상태를 확인한 뒤 다시 시도해 주세요.";
pub const INVALID_REQUEST_MESSAGE: &str = "인증·정산 요청 형식과 확인 항목을 확인해 주세요.";
pub const INVALID_TIMESTAMP_MESSAGE: &str = "철회 시각 형식을 확인해 주세요.";

const CHECK_ACTIVE_USER_SQL: &str =
    r#"SELECT "role"::text FROM "user" WHERE "id" = $1 AND "status" = 'active' LIMIT 1"#;
const CHECK_ACTIVE_USER_FOR_SHARE_SQL: &str =
    r#"SELECT "role"::text FROM "user" WHERE "id" = $1 AND "status" = 'active' FOR SHARE"#;

const SELECT_SEAL_BY_SLUG_SQL: &str =
    r#"SELECT payload FROM public.ip_governance_issued_trust_seals WHERE slug = $1"#;
const SELECT_SUPERSEDED_SEAL_HASH_SQL: &str = r#"SELECT superseded_seal_digest_hash FROM public.ip_governance_issued_trust_seals WHERE slug = $1"#;
const SELECT_TITLE_REVOCATION_SQL: &str = r#"SELECT payload FROM public.ip_governance_title_revocations WHERE slug = $1 AND seal_digest_hash = $2"#;

const UPSERT_SEAL_SQL: &str = r#"INSERT INTO public.ip_governance_issued_trust_seals (slug, payload, updated_at)
VALUES ($1, $2::jsonb, now())
ON CONFLICT (slug) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()"#;

const UPSERT_REVOCATION_SQL: &str = r#"INSERT INTO public.ip_governance_title_revocations (seal_digest_hash, slug, payload, revoked_at)
VALUES ($1, $2, $3::jsonb, $4::text::timestamptz)
ON CONFLICT (slug, seal_digest_hash) DO UPDATE SET payload = EXCLUDED.payload, revoked_at = EXCLUDED.revoked_at"#;

const REPLACE_SEAL_SQL: &str = r#"UPDATE public.ip_governance_issued_trust_seals
SET payload = $2::jsonb, superseded_seal_digest_hash = $3, updated_at = now()
WHERE slug = $1 AND payload->>'sealDigestHash' = $3"#;

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(db_err) = err.as_db_error() {
        match db_err.code().code() {
            "23514" | "22P02" | "22021" | "22P05" => {
                return PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into());
            }
            "22007" | "22008" => {
                return PgRwError::BadRequest(INVALID_TIMESTAMP_MESSAGE.into());
            }
            _ => {}
        }
    }
    PgRwError::Unavailable(redact_pg_error_text(&err.to_string(), ""))
}

fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(
        &format!("row decode error: {err}"),
        "",
    ))
}

fn validate_actor_id(actor_id: &str, forbidden_message: &str) -> Result<(), PgRwError> {
    if actor_id.trim().is_empty() || actor_id.contains('\0') {
        return Err(PgRwError::Forbidden(forbidden_message.into()));
    }
    Ok(())
}

fn validate_slug(slug: &str) -> Result<(), PgRwError> {
    if slug.trim().is_empty() || slug.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into()));
    }
    Ok(())
}

fn validate_seal_digest_hash(seal_digest_hash: &str) -> Result<(), PgRwError> {
    if seal_digest_hash.trim().is_empty() || seal_digest_hash.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into()));
    }
    Ok(())
}

fn validate_payload_object(payload: &Value) -> Result<&serde_json::Map<String, Value>, PgRwError> {
    payload
        .as_object()
        .ok_or_else(|| PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into()))
}

fn validate_seal_payload(payload: &Value, slug: &str) -> Result<(), PgRwError> {
    let obj = validate_payload_object(payload)?;
    if let Some(payload_slug) = obj.get("slug") {
        if payload_slug.as_str() != Some(slug) {
            return Err(PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into()));
        }
    }
    if let Some(payload_hash) = obj.get("sealDigestHash") {
        let Some(s) = payload_hash.as_str() else {
            return Err(PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into()));
        };
        validate_seal_digest_hash(s)?;
    }
    Ok(())
}

fn validate_revocation_payload(
    payload: &Value,
    slug: &str,
    seal_digest_hash: &str,
) -> Result<(), PgRwError> {
    let obj = validate_payload_object(payload)?;
    if let Some(payload_slug) = obj.get("slug") {
        if payload_slug.as_str() != Some(slug) {
            return Err(PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into()));
        }
    }
    if let Some(payload_hash) = obj.get("sealDigestHash") {
        if payload_hash.as_str() != Some(seal_digest_hash) {
            return Err(PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into()));
        }
    }
    Ok(())
}

fn validate_revoked_at_iso(revoked_at_iso: &str) -> Result<(), PgRwError> {
    if revoked_at_iso.contains('\0') || parse_iso8601_offset_ms(revoked_at_iso).is_none() {
        return Err(PgRwError::BadRequest(INVALID_TIMESTAMP_MESSAGE.into()));
    }
    Ok(())
}

fn check_operator_role(role: Option<&str>) -> Result<(), PgRwError> {
    if matches!(normalize_user_role(role).as_str(), "admin" | "operator") {
        Ok(())
    } else {
        Err(PgRwError::Forbidden(OPERATOR_REQUIRED_MESSAGE.into()))
    }
}

fn check_admin_role(role: Option<&str>) -> Result<(), PgRwError> {
    if normalize_user_role(role).as_str() == "admin" {
        Ok(())
    } else {
        Err(PgRwError::Forbidden(ADMIN_REQUIRED_MESSAGE.into()))
    }
}

fn ensure_single_row_updated(updated_rows: u64) -> Result<(), PgRwError> {
    match updated_rows {
        1 => Ok(()),
        0 => Err(PgRwError::Conflict {
            code: Some(SEAL_CONFLICT_CODE.into()),
            message: SEAL_CONFLICT_MESSAGE.into(),
            details: None,
        }),
        _ => Err(PgRwError::Unavailable(format!(
            "unexpected trust seal update row count: {updated_rows}"
        ))),
    }
}

async fn fetch_active_role_client(
    client: &PgRwClient<'_>,
    actor_id: &str,
    forbidden_message: &str,
) -> Result<Option<String>, PgRwError> {
    let Some(row) = client
        .query_opt(CHECK_ACTIVE_USER_SQL, &[&actor_id])
        .await
        .map_err(map_pg_error)?
    else {
        return Err(PgRwError::Forbidden(forbidden_message.into()));
    };
    row.try_get::<_, Option<String>>(0).map_err(decode_err)
}

async fn fetch_active_role_for_share_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_id: &str,
    forbidden_message: &str,
) -> Result<Option<String>, PgRwError> {
    let Some(row) = tx
        .query_opt(CHECK_ACTIVE_USER_FOR_SHARE_SQL, &[&actor_id])
        .await
        .map_err(map_pg_error)?
    else {
        return Err(PgRwError::Forbidden(forbidden_message.into()));
    };
    row.try_get::<_, Option<String>>(0).map_err(decode_err)
}

pub async fn require_operator_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_id: &str,
) -> Result<(), PgRwError> {
    validate_actor_id(actor_id, OPERATOR_REQUIRED_MESSAGE)?;
    let role = fetch_active_role_for_share_tx(tx, actor_id, OPERATOR_REQUIRED_MESSAGE).await?;
    check_operator_role(role.as_deref())
}

pub async fn require_admin_tx(
    tx: &deadpool_postgres::Transaction<'_>,
    actor_id: &str,
) -> Result<(), PgRwError> {
    validate_actor_id(actor_id, ADMIN_REQUIRED_MESSAGE)?;
    let role = fetch_active_role_for_share_tx(tx, actor_id, ADMIN_REQUIRED_MESSAGE).await?;
    check_admin_role(role.as_deref())
}

pub fn require_operator(pool: &PgRwPool, actor_id: &str) -> Result<(), PgRwError> {
    validate_actor_id(actor_id, OPERATOR_REQUIRED_MESSAGE)?;
    let actor = actor_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let role =
                fetch_active_role_client(&client, &actor, OPERATOR_REQUIRED_MESSAGE).await?;
            check_operator_role(role.as_deref())
        })
    })
}

pub fn require_admin(pool: &PgRwPool, actor_id: &str) -> Result<(), PgRwError> {
    validate_actor_id(actor_id, ADMIN_REQUIRED_MESSAGE)?;
    let actor = actor_id.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let role = fetch_active_role_client(&client, &actor, ADMIN_REQUIRED_MESSAGE).await?;
            check_admin_role(role.as_deref())
        })
    })
}

pub fn find_seal_by_slug(pool: &PgRwPool, slug: &str) -> Result<Option<Value>, PgRwError> {
    validate_slug(slug)?;
    let slug = slug.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_SEAL_BY_SLUG_SQL, &[&slug])
                .await
                .map_err(map_pg_error)?;
            match row {
                None => Ok(None),
                Some(r) => r.try_get::<_, Value>(0).map(Some).map_err(decode_err),
            }
        })
    })
}

pub fn find_superseded_seal_hash(pool: &PgRwPool, slug: &str) -> Result<Option<String>, PgRwError> {
    validate_slug(slug)?;
    let slug = slug.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_SUPERSEDED_SEAL_HASH_SQL, &[&slug])
                .await
                .map_err(map_pg_error)?;
            match row {
                None => Ok(None),
                Some(r) => r.try_get::<_, Option<String>>(0).map_err(decode_err),
            }
        })
    })
}

pub fn find_title_revocation(
    pool: &PgRwPool,
    slug: &str,
    seal_digest_hash: &str,
) -> Result<Option<Value>, PgRwError> {
    validate_slug(slug)?;
    validate_seal_digest_hash(seal_digest_hash)?;
    let slug = slug.to_string();
    let hash = seal_digest_hash.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let row = client
                .query_opt(SELECT_TITLE_REVOCATION_SQL, &[&slug, &hash])
                .await
                .map_err(map_pg_error)?;
            match row {
                None => Ok(None),
                Some(r) => r.try_get::<_, Value>(0).map(Some).map_err(decode_err),
            }
        })
    })
}

pub fn save_seal_as_admin(
    pool: &PgRwPool,
    actor_id: &str,
    slug: &str,
    payload: Value,
) -> Result<(), PgRwError> {
    validate_actor_id(actor_id, ADMIN_REQUIRED_MESSAGE)?;
    validate_slug(slug)?;
    validate_seal_payload(&payload, slug)?;
    let actor = actor_id.to_string();
    let slug = slug.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_admin_tx(tx, &actor).await?;
            tx.execute(UPSERT_SEAL_SQL, &[&slug, &payload])
                .await
                .map_err(map_pg_error)?;
            Ok(())
        })
    })
}

pub fn save_revocation_as_operator(
    pool: &PgRwPool,
    actor_id: &str,
    slug: &str,
    seal_digest_hash: &str,
    payload: Value,
    revoked_at_iso: &str,
) -> Result<(), PgRwError> {
    validate_actor_id(actor_id, OPERATOR_REQUIRED_MESSAGE)?;
    validate_slug(slug)?;
    validate_seal_digest_hash(seal_digest_hash)?;
    validate_revocation_payload(&payload, slug, seal_digest_hash)?;
    validate_revoked_at_iso(revoked_at_iso)?;
    let actor = actor_id.to_string();
    let slug = slug.to_string();
    let hash = seal_digest_hash.to_string();
    let revoked_at = revoked_at_iso.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_operator_tx(tx, &actor).await?;
            tx.execute(UPSERT_REVOCATION_SQL, &[&hash, &slug, &payload, &revoked_at])
                .await
                .map_err(map_pg_error)?;
            Ok(())
        })
    })
}

pub fn replace_seal_as_admin(
    pool: &PgRwPool,
    actor_id: &str,
    slug: &str,
    new_payload: Value,
    expected_digest_hash: &str,
) -> Result<(), PgRwError> {
    validate_actor_id(actor_id, ADMIN_REQUIRED_MESSAGE)?;
    validate_slug(slug)?;
    validate_seal_digest_hash(expected_digest_hash)?;
    validate_seal_payload(&new_payload, slug)?;
    let actor = actor_id.to_string();
    let slug = slug.to_string();
    let expected_hash = expected_digest_hash.to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            require_admin_tx(tx, &actor).await?;
            let updated = tx
                .execute(REPLACE_SEAL_SQL, &[&slug, &new_payload, &expected_hash])
                .await
                .map_err(map_pg_error)?;
            ensure_single_row_updated(updated)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const ALL_SQL: [&str; 8] = [
        CHECK_ACTIVE_USER_SQL,
        CHECK_ACTIVE_USER_FOR_SHARE_SQL,
        SELECT_SEAL_BY_SLUG_SQL,
        SELECT_SUPERSEDED_SEAL_HASH_SQL,
        SELECT_TITLE_REVOCATION_SQL,
        UPSERT_SEAL_SQL,
        UPSERT_REVOCATION_SQL,
        REPLACE_SEAL_SQL,
    ];

    fn extract_between<'a>(haystack: &'a str, start: &str, end: &str) -> &'a str {
        let after_start = haystack
            .split_once(start)
            .unwrap_or_else(|| panic!("missing start marker `{start}` in SQL: {haystack}"))
            .1;
        after_start
            .split_once(end)
            .unwrap_or_else(|| panic!("missing end marker `{end}` in SQL: {haystack}"))
            .0
    }

    fn parse_col_list(csv: &str) -> Vec<&str> {
        csv.split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect()
    }

    fn parse_set_targets(set_clause: &str) -> Vec<&str> {
        set_clause
            .split(',')
            .map(|assign| {
                assign
                    .split_once('=')
                    .unwrap_or_else(|| panic!("invalid assignment `{assign}`"))
                    .0
                    .trim()
            })
            .collect()
    }

    #[test]
    fn enforces_strict_column_level_acl_and_zero_runtime_ddl() {
        let forbidden = [
            "CREATE ",
            "ALTER ",
            "DROP ",
            "TRUNCATE ",
            "DELETE ",
            "REFERENCES",
            "GRANT ",
            "REVOKE ",
            "TRIGGER",
            "EXECUTE ",
            ";",
        ];
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            for token in forbidden {
                assert!(!upper.contains(token), "forbidden SQL token `{token}` in: {sql}");
            }
        }

        for read_sql in [
            SELECT_SEAL_BY_SLUG_SQL,
            SELECT_SUPERSEDED_SEAL_HASH_SQL,
            SELECT_TITLE_REVOCATION_SQL,
        ] {
            let upper = read_sql.to_ascii_uppercase();
            assert!(upper.starts_with("SELECT "));
            assert!(!upper.contains("INSERT "));
            assert!(!upper.contains("UPDATE "));
        }

        let seal_insert_cols = parse_col_list(extract_between(
            UPSERT_SEAL_SQL,
            "public.ip_governance_issued_trust_seals (",
            ")",
        ));
        assert_eq!(seal_insert_cols, vec!["slug", "payload", "updated_at"]);
        assert!(!seal_insert_cols.contains(&"superseded_seal_digest_hash"));
        assert!(UPSERT_SEAL_SQL.contains("$2::jsonb"));

        let seal_upsert_update_cols =
            parse_set_targets(UPSERT_SEAL_SQL.split_once("DO UPDATE SET ").unwrap().1);
        assert_eq!(seal_upsert_update_cols, vec!["payload", "updated_at"]);
        assert!(!seal_upsert_update_cols.contains(&"slug"));

        let replace_update_cols =
            parse_set_targets(extract_between(REPLACE_SEAL_SQL, "SET ", "\nWHERE "));
        assert_eq!(
            replace_update_cols,
            vec!["payload", "superseded_seal_digest_hash", "updated_at"]
        );
        assert!(!replace_update_cols.contains(&"slug"));
        assert!(REPLACE_SEAL_SQL.contains("$2::jsonb"));
        assert!(
            REPLACE_SEAL_SQL.contains("WHERE slug = $1 AND payload->>'sealDigestHash' = $3")
        );

        let rev_insert_cols = parse_col_list(extract_between(
            UPSERT_REVOCATION_SQL,
            "public.ip_governance_title_revocations (",
            ")",
        ));
        assert_eq!(
            rev_insert_cols,
            vec!["seal_digest_hash", "slug", "payload", "revoked_at"]
        );
        assert!(UPSERT_REVOCATION_SQL.contains("$3::jsonb"));
        assert!(UPSERT_REVOCATION_SQL.contains("$4::text::timestamptz"));

        let rev_upsert_update_cols =
            parse_set_targets(UPSERT_REVOCATION_SQL.split_once("DO UPDATE SET ").unwrap().1);
        assert_eq!(rev_upsert_update_cols, vec!["payload", "revoked_at"]);
        assert!(!rev_upsert_update_cols.contains(&"slug"));
        assert!(!rev_upsert_update_cols.contains(&"seal_digest_hash"));

        assert!(CHECK_ACTIVE_USER_SQL.contains(r#""status" = 'active'"#));
        assert!(CHECK_ACTIVE_USER_SQL.contains("LIMIT 1"));
        assert!(!CHECK_ACTIVE_USER_SQL.contains("FOR SHARE"));
        assert!(CHECK_ACTIVE_USER_FOR_SHARE_SQL.contains(r#""status" = 'active'"#));
        assert!(CHECK_ACTIVE_USER_FOR_SHARE_SQL.contains("FOR SHARE"));
    }

    #[test]
    fn enforces_operator_and_admin_role_gates() {
        for allowed in [Some("admin"), Some("ADMIN"), Some("operator"), Some(" Operator ")] {
            assert!(check_operator_role(allowed).is_ok());
        }
        for denied in [None, Some("creator"), Some("user"), Some("guest")] {
            assert_eq!(
                check_operator_role(denied).unwrap_err(),
                PgRwError::Forbidden(OPERATOR_REQUIRED_MESSAGE.into())
            );
        }

        for allowed in [Some("admin"), Some(" ADMIN ")] {
            assert!(check_admin_role(allowed).is_ok());
        }
        for denied in [None, Some("operator"), Some("creator"), Some("user")] {
            assert_eq!(
                check_admin_role(denied).unwrap_err(),
                PgRwError::Forbidden(ADMIN_REQUIRED_MESSAGE.into())
            );
        }

        assert_eq!(
            validate_actor_id("", OPERATOR_REQUIRED_MESSAGE).unwrap_err(),
            PgRwError::Forbidden(OPERATOR_REQUIRED_MESSAGE.into())
        );
        assert_eq!(
            validate_actor_id("admin\0x", ADMIN_REQUIRED_MESSAGE).unwrap_err(),
            PgRwError::Forbidden(ADMIN_REQUIRED_MESSAGE.into())
        );
    }

    #[test]
    fn rejects_nul_bytes_invalid_timestamps_and_mismatched_payloads() {
        assert!(validate_slug("toon-hero").is_ok());
        assert!(validate_slug("").is_err());
        assert!(validate_slug("   ").is_err());
        assert_eq!(
            validate_slug("toon\0hero").unwrap_err(),
            PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into())
        );

        assert!(validate_seal_digest_hash("fnv1a-deadbeef").is_ok());
        assert!(validate_seal_digest_hash("  ").is_err());
        assert_eq!(
            validate_seal_digest_hash("fnv1a-\0beef").unwrap_err(),
            PgRwError::BadRequest(INVALID_REQUEST_MESSAGE.into())
        );

        assert!(validate_revoked_at_iso("2026-12-27T09:03:48.123Z").is_ok());
        assert!(validate_revoked_at_iso("2026-12-27T18:03:48+09:00").is_ok());
        assert!(validate_revoked_at_iso("2026-12-27T09:03:48").is_err());
        assert!(validate_revoked_at_iso("2026-02-29T00:00:00Z").is_err());
        assert_eq!(
            validate_revoked_at_iso("2026-12-27T09:03:48Z\0").unwrap_err(),
            PgRwError::BadRequest(INVALID_TIMESTAMP_MESSAGE.into())
        );

        assert!(validate_seal_payload(&json!({ "slug": "s1", "sealDigestHash": "fnv1a-00000001" }), "s1").is_ok());
        assert!(validate_seal_payload(&json!({ "slug": "other" }), "s1").is_err());
        assert!(validate_seal_payload(&json!({ "sealDigestHash": "fnv1a-\x0001" }), "s1").is_err());
        assert!(validate_seal_payload(&json!(["not-an-object"]), "s1").is_err());

        assert!(
            validate_revocation_payload(
                &json!({ "slug": "s1", "sealDigestHash": "fnv1a-00000001" }),
                "s1",
                "fnv1a-00000001",
            )
            .is_ok()
        );
        assert!(
            validate_revocation_payload(&json!({ "slug": "s2" }), "s1", "fnv1a-00000001").is_err()
        );
        assert!(
            validate_revocation_payload(
                &json!({ "sealDigestHash": "fnv1a-other" }),
                "s1",
                "fnv1a-00000001",
            )
            .is_err()
        );
    }

    #[test]
    fn maps_replace_seal_cas_row_counts_and_redacts_errors() {
        assert!(ensure_single_row_updated(1).is_ok());
        assert_eq!(
            ensure_single_row_updated(0).unwrap_err(),
            PgRwError::Conflict {
                code: Some(SEAL_CONFLICT_CODE.into()),
                message: SEAL_CONFLICT_MESSAGE.into(),
                details: None,
            }
        );
        assert!(matches!(
            ensure_single_row_updated(2).unwrap_err(),
            PgRwError::Unavailable(_)
        ));

        let redacted =
            redact_pg_error_text(concat!("connect postgres", "://", "api:s3cr3t@db.local:5432/app failed"), "");
        assert!(!redacted.contains("s3cr3t"));
        assert!(redacted.contains("[REDACTED]@db.local:5432/app"));
    }
}
