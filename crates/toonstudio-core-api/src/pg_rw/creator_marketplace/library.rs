#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 클라우드 라이브러리 5개 라우트 PG17 직접 구현(`0033`/`0034`/`0037`/`0073`).
//!
//! 1. `list_library` (`GET /creator/marketplace/library`)
//! 2. `resolve_acquisition_target` (`GET /creator/marketplace/library/acquisition-target/:id`)
//! 3. `acquire_resource` (`POST /creator/marketplace/library/acquisitions/:id`)
//! 4. `confirm_studio_install` (`POST /creator/marketplace/library/install-confirmations/:id`)
//! 5. `set_library_archived` (`PATCH /creator/marketplace/library/:id`)
//!
//! - 전역 락 순서(0034 정본): `release:v1:`(advisory) -> `package_moderation(FOR UPDATE)`
//!   -> `"user"(ORDER BY id FOR UPDATE)` -> `resource(FOR UPDATE)`
//!   -> `library:v1:`(advisory) -> `creator_marketplace_library_item(FOR UPDATE)`.

use std::collections::HashMap;

use deadpool_postgres::Transaction;
use serde_json::{json, Value};
use tokio_postgres::Row;

use crate::crypto::{
    base64url_decode, base64url_encode, format_iso8601_utc, parse_iso8601_ms, random_uuid_v4,
    sha256_hex,
};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::creator_marketplace::starter_catalog::starter_records;
use crate::routes::creator_marketplace::types::ResourceReleaseRecord;
use crate::routes::me_validation::is_valid_uuid;

use super::sql;
use super::{
    bad_request_code, conflict_code, decode_err, decode_hex_bytes, is_confirmable_kind,
    is_valid_hex64_lower, logical_pack_id_from_hex, map_market_pg_error, not_found_code,
    package_identity_hash, parse_limit_clamped, payment_required_err, require_active_actor,
    require_user_id_403, MAX_CATALOG_PRICE_KRW, MAX_CURSOR_CHARS, MAX_LIBRARY_PAGE_SIZE,
};

const DEFAULT_MARKET_PRICE_KRW: i64 = 4_900;

#[derive(Debug, Clone, Default)]
pub struct LibraryListInput {
    pub view: Option<String>,
    pub logical_pack_id: Option<String>,
    pub limit: Option<usize>,
    pub cursor: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ConfirmStudioInstallInput {
    pub release_id: String,
    pub logical_pack_id: String,
    pub package_fingerprint: String,
}

struct LibraryRow {
    id: String,
    package_key_hash: Vec<u8>,
    publisher_id: Option<String>,
    package_id: String,
    kind: String,
    name_snapshot: String,
    added_from_release_id: Option<String>,
    added_from_resource_version: String,
    added_from_release_ordinal: i32,
    added_from_manifest_hash: String,
    added_at: String,
    archived_at: Option<String>,
    last_confirmed_release_id: Option<String>,
    last_confirmed_resource_version: Option<String>,
    last_confirmed_release_ordinal: Option<i32>,
    last_confirmed_manifest_hash: Option<String>,
    first_confirmed_at: Option<String>,
    last_confirmed_at: Option<String>,
    updated_at: String,
}

impl LibraryRow {
    fn from_row(row: &Row) -> Result<Self, PgRwError> {
        Ok(Self {
            id: row.try_get(0).map_err(decode_err)?,
            package_key_hash: row.try_get(2).map_err(decode_err)?,
            publisher_id: row.try_get(3).map_err(decode_err)?,
            package_id: row.try_get(4).map_err(decode_err)?,
            kind: row.try_get(5).map_err(decode_err)?,
            name_snapshot: row.try_get(6).map_err(decode_err)?,
            added_from_release_id: row.try_get(7).map_err(decode_err)?,
            added_from_resource_version: row.try_get(8).map_err(decode_err)?,
            added_from_release_ordinal: row.try_get(9).map_err(decode_err)?,
            added_from_manifest_hash: row.try_get(10).map_err(decode_err)?,
            added_at: row.try_get(11).map_err(decode_err)?,
            archived_at: row.try_get(12).map_err(decode_err)?,
            last_confirmed_release_id: row.try_get(13).map_err(decode_err)?,
            last_confirmed_resource_version: row.try_get(14).map_err(decode_err)?,
            last_confirmed_release_ordinal: row.try_get(15).map_err(decode_err)?,
            last_confirmed_manifest_hash: row.try_get(16).map_err(decode_err)?,
            first_confirmed_at: row.try_get(17).map_err(decode_err)?,
            last_confirmed_at: row.try_get(18).map_err(decode_err)?,
            updated_at: row.try_get(19).map_err(decode_err)?,
        })
    }

    fn logical_pack_id(&self) -> String {
        logical_pack_id_from_hex(&crate::crypto::hex_encode(&self.package_key_hash))
    }

    fn membership(&self) -> &'static str {
        if self.archived_at.is_none() { "active" } else { "archived" }
    }
}

struct CatalogHeadRow {
    id: String,
    name: String,
    kind: String,
    resource_version: String,
    minimum_studio_version: String,
    release_ordinal: i32,
    manifest_hash: String,
    hidden: bool,
    delisted: bool,
    publisher_status: Option<String>,
}

pub fn is_valid_logical_pack_id(raw: &str) -> bool {
    raw.strip_prefix("community:").is_some_and(is_valid_hex64_lower)
}

pub fn library_cursor_query_hash(user_id: &str, view: &str, logical_pack_id: Option<&str>) -> String {
    let user_hash = sha256_hex(user_id.as_bytes());
    let lpid_json = logical_pack_id
        .map(|s| serde_json::to_string(s).unwrap_or_default())
        .unwrap_or_else(|| "null".into());
    sha256_hex(
        format!(r#"{{"version":1,"scope":"account","userHash":"{user_hash}","view":"{view}","logicalPackId":{lpid_json}}}"#)
            .as_bytes(),
    )
}

fn invalid_cursor() -> PgRwError {
    bad_request_code(
        "creator_marketplace_library_cursor_invalid",
        "라이브러리 목록 커서가 현재 계정과 필터에 맞지 않아요.",
    )
}

fn parse_cursor(raw: Option<&str>, expected_hash: &str) -> Result<Option<(String, String)>, PgRwError> {
    let Some(token) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if token.len() > MAX_CURSOR_CHARS {
        return Err(invalid_cursor());
    }
    let bytes = base64url_decode(token).ok_or_else(invalid_cursor)?;
    if bytes.is_empty() || bytes.len() > MAX_CURSOR_CHARS {
        return Err(invalid_cursor());
    }
    let val: Value = serde_json::from_slice(&bytes).map_err(|_| invalid_cursor())?;
    let obj = val.as_object().ok_or_else(invalid_cursor)?;
    if obj.len() != 4
        || obj.get("version").and_then(Value::as_u64) != Some(1)
        || obj.get("queryHash").and_then(Value::as_str) != Some(expected_hash)
    {
        return Err(invalid_cursor());
    }
    let added_str = obj.get("addedAt").and_then(Value::as_str).ok_or_else(invalid_cursor)?;
    let added_ms = parse_iso8601_ms(added_str).and_then(|v| u64::try_from(v).ok()).ok_or_else(invalid_cursor)?;
    if format_iso8601_utc(added_ms) != added_str {
        return Err(invalid_cursor());
    }
    let id = obj.get("id").and_then(Value::as_str).filter(|s| is_valid_uuid(s)).ok_or_else(invalid_cursor)?.to_string();
    Ok(Some((added_str.to_string(), id)))
}

fn encode_cursor(row: &LibraryRow, qhash: &str) -> String {
    base64url_encode(json!({ "version": 1, "queryHash": qhash, "addedAt": row.added_at, "id": row.id }).to_string().as_bytes())
}

fn project_library_item(row: &LibraryRow, head: Option<&CatalogHeadRow>) -> Result<Value, PgRwError> {
    let confirmation = match row.last_confirmed_release_ordinal {
        None => json!({ "state": "none" }),
        Some(ord) => json!({
            "state": "confirmed",
            "scope": "account-ever",
            "releaseId": row.last_confirmed_release_id,
            "resourceVersion": row.last_confirmed_resource_version,
            "releaseOrdinal": ord,
            "manifestHash": row.last_confirmed_manifest_hash,
            "firstConfirmedAt": row.first_confirmed_at,
            "lastConfirmedAt": row.last_confirmed_at,
        }),
    };
    let catalog = if row.publisher_id.is_none() {
        json!({ "state": "unavailable", "reason": "publisher-unavailable" })
    } else if let Some(h) = head {
        if h.publisher_status.as_deref() != Some("active") {
            json!({ "state": "unavailable", "reason": "publisher-unavailable" })
        } else if h.hidden {
            json!({ "state": "unavailable", "reason": "moderated" })
        } else if h.delisted {
            json!({ "state": "unavailable", "reason": "owner-delisted" })
        } else {
            json!({
                "state": "available",
                "head": {
                    "id": h.id, "name": h.name, "kind": h.kind,
                    "resourceVersion": h.resource_version, "minimumStudioVersion": h.minimum_studio_version,
                    "releaseOrdinal": h.release_ordinal, "manifestHash": h.manifest_hash,
                },
            })
        }
    } else {
        json!({ "state": "unavailable", "reason": "removed" })
    };
    let update_state = if catalog["state"] != "available" {
        "catalog-unavailable"
    } else if let Some(conf_ord) = row.last_confirmed_release_ordinal {
        let h = head.ok_or_else(|| PgRwError::Unavailable("library head projection error".into()))?;
        if conf_ord < h.release_ordinal {
            "account-confirmed-update-available"
        } else if conf_ord > h.release_ordinal
            || row.last_confirmed_resource_version.as_deref() != Some(h.resource_version.as_str())
            || row.last_confirmed_manifest_hash.as_deref() != Some(h.manifest_hash.as_str())
            || (row.last_confirmed_release_id.is_some() && row.last_confirmed_release_id.as_deref() != Some(h.id.as_str()))
            || h.kind != row.kind
        {
            return Err(PgRwError::Unavailable("creator marketplace library integrity mismatch".into()));
        } else {
            "account-confirmed-current-head"
        }
    } else {
        "no-account-confirmation"
    };
    Ok(json!({
        "id": row.id,
        "logicalPackId": row.logical_pack_id(),
        "packageId": row.package_id,
        "name": row.name_snapshot,
        "kind": row.kind,
        "membership": row.membership(),
        "addedFrom": {
            "releaseId": row.added_from_release_id,
            "resourceVersion": row.added_from_resource_version,
            "releaseOrdinal": row.added_from_release_ordinal,
            "manifestHash": row.added_from_manifest_hash,
        },
        "addedAt": row.added_at,
        "archivedAt": row.archived_at,
        "confirmation": confirmation,
        "catalog": catalog,
        "updateState": update_state,
    }))
}

fn confirm_receipt_json(row: &LibraryRow, release_id: &str, fingerprint: &str, changed: bool) -> Value {
    json!({
        "operation": "confirm-studio-install",
        "changed": changed,
        "membership": row.membership(),
        "libraryScope": "account",
        "libraryItemId": row.id,
        "logicalPackId": row.logical_pack_id(),
        "updatedAt": row.updated_at,
        "acknowledgement": { "releaseId": release_id, "manifestHash": fingerprint },
        "confirmation": {
            "scope": "account-ever",
            "releaseId": row.last_confirmed_release_id,
            "resourceVersion": row.last_confirmed_resource_version,
            "releaseOrdinal": row.last_confirmed_release_ordinal,
            "manifestHash": row.last_confirmed_manifest_hash,
            "confirmedAt": row.last_confirmed_at,
        },
    })
}

fn assert_raw_identity(stored: &LibraryRow, publisher_id: &str, package_id: &str, kind: &str) -> Result<(), PgRwError> {
    if stored.publisher_id.as_deref() != Some(publisher_id) || stored.package_id != package_id || stored.kind != kind {
        return Err(conflict_code("creator_marketplace_library_package_identity_collision", "마켓 라이브러리 패키지 식별자가 기존 항목과 충돌해요."));
    }
    Ok(())
}

async fn check_commerce_acquisition_gate_tx(
    tx: &Transaction<'_>,
    user_id: &str,
    publisher_id: &str,
    package_id: &str,
    resource_id: &str,
) -> Result<(), PgRwError> {
    let key = "commerce_config";
    let cfg_row = tx.query_opt(sql::SELECT_APP_SETTING_SQL, &[&key]).await.map_err(map_market_pg_error)?;
    let cfg_val: Option<Value> = match cfg_row {
        Some(r) => r.try_get(0).map_err(decode_err)?,
        None => None,
    };
    if cfg_val.as_ref().and_then(|v| v.get("operationMode")).and_then(Value::as_str) != Some("paid") {
        return Ok(());
    }
    if user_id == publisher_id {
        return Ok(());
    }
    let product_id = format!("{publisher_id}/{package_id}");
    if tx.query_opt(sql::SELECT_ACTIVE_COMMERCE_ENTITLEMENT_SQL, &[&user_id, &product_id]).await.map_err(map_market_pg_error)?.is_some() {
        return Ok(());
    }
    let legacy = tx.query_opt(sql::SELECT_LEGACY_LIBRARY_MEMBERSHIP_SQL, &[&user_id, &publisher_id, &package_id]).await.map_err(map_market_pg_error)?.is_some();
    let canceled = tx.query_opt(sql::SELECT_CANCELED_COMMERCE_ORDER_SQL, &[&user_id, &product_id, &resource_id]).await.map_err(map_market_pg_error)?.is_some();
    if legacy && !canceled {
        return Ok(());
    }
    let default_price = cfg_val
        .as_ref()
        .and_then(|v| v.get("defaultMarketPriceKrw"))
        .and_then(Value::as_i64)
        .filter(|&p| p >= 0)
        .unwrap_or(DEFAULT_MARKET_PRICE_KRW)
        .min(MAX_CATALOG_PRICE_KRW as i64);
    let price_row = tx.query_opt(sql::SELECT_COMMERCE_PRICE_OVERRIDE_SQL, &[&product_id]).await.map_err(map_market_pg_error)?;
    let price = match price_row {
        Some(r) => r.try_get::<_, i64>(0).map_err(decode_err)?,
        None => default_price,
    };
    if price <= 0 {
        return Ok(());
    }
    Err(payment_required_err(price, resource_id))
}

async fn materialize_starter_tx(tx: &Transaction<'_>, starter: &ResourceReleaseRecord) -> Result<(String, String), PgRwError> {
    let email = format!("starter-{}@system.toonstudio.invalid", starter.publisher_id);
    let name = if starter.publisher_id.ends_with("00c0") { "ToonStudio 검수 CC0" } else { "ToonStudio 공식" };
    let avatar = if starter.publisher_id.ends_with("00c0") { "#3b82f6" } else { "#b4532a" };
    tx.execute(sql::MATERIALIZE_STARTER_USER_SQL, &[&starter.publisher_id, &name, &email, &avatar]).await.map_err(map_market_pg_error)?;
    let mut manifest = starter.manifest.clone();
    if let Value::Object(ref mut map) = manifest {
        map.insert("rightsConfirmed".into(), Value::Bool(true));
    }
    let tags_json = Value::Array(starter.tags.iter().cloned().map(Value::String).collect());
    let byte_size = starter.manifest_byte_size as i32;
    let created = format_iso8601_utc(starter.created_at_ms);
    let updated = format_iso8601_utc(starter.updated_at_ms);
    tx.execute(sql::UPSERT_PACKAGE_MODERATION_ACTIVE_SQL, &[&starter.publisher_id, &starter.package_id]).await.map_err(map_market_pg_error)?;
    tx.execute(
        sql::MATERIALIZE_STARTER_RESOURCE_SQL,
        &[
            &starter.id, &starter.publisher_id, &starter.package_id, &starter.name, &starter.description,
            &tags_json, &starter.kind, &starter.resource_version, &starter.minimum_studio_version,
            &starter.license, &starter.provenance_origin, &manifest, &starter.manifest_hash,
            &byte_size, &created, &updated,
        ],
    ).await.map_err(map_market_pg_error)?;
    Ok((starter.publisher_id.clone(), starter.package_id.clone()))
}

async fn lock_accounts_status_tx(tx: &Transaction<'_>, actor_id: &str, publisher_id: &str) -> Result<(bool, bool), PgRwError> {
    let rows = tx.query(sql::LOCK_ACCOUNTS_ORDERED_FOR_UPDATE_SQL, &[&actor_id, &publisher_id]).await.map_err(map_market_pg_error)?;
    let mut actor_active = false;
    let mut pub_active = false;
    for row in rows {
        let id: String = row.try_get(0).map_err(decode_err)?;
        let status: String = row.try_get(1).map_err(decode_err)?;
        if id == actor_id { actor_active = status == "active"; }
        if id == publisher_id { pub_active = status == "active"; }
    }
    Ok((actor_active, pub_active))
}

/// 1. `GET /creator/marketplace/library` — 내 클라우드 라이브러리 목록 (비잠금 읽기).
pub fn list_library(pool: &PgRwPool, actor_id: &str, input: &LibraryListInput) -> Result<Value, PgRwError> {
    let view = input.view.as_deref().unwrap_or("active").to_string();
    if !matches!(view.as_str(), "active" | "archived" | "all") {
        return Err(PgRwError::BadRequest("지원하지 않는 view 값이에요.".into()));
    }
    if input.logical_pack_id.as_deref().is_some_and(|s| !is_valid_logical_pack_id(s)) {
        return Err(PgRwError::BadRequest("logicalPackId 형식이 올바르지 않아요.".into()));
    }
    let limit = parse_limit_clamped(input.limit, MAX_LIBRARY_PAGE_SIZE, MAX_LIBRARY_PAGE_SIZE);
    let actor = actor_id.to_string();
    let lpid = input.logical_pack_id.clone();
    let raw_cursor = input.cursor.clone();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let uid = require_active_actor(&client, &actor).await?;
            let qhash = library_cursor_query_hash(&uid, &view, lpid.as_deref());
            let cursor = parse_cursor(raw_cursor.as_deref(), &qhash)?;
            let pkg_hash: Option<Vec<u8>> = lpid
                .as_deref()
                .and_then(|s| s.strip_prefix("community:"))
                .and_then(decode_hex_bytes);
            let (cur_added, cur_id) = cursor.unwrap_or_default();
            let fetch = (limit + 1) as i32;
            let raw_rows = client.query(
                sql::SELECT_LIBRARY_LIST_SQL,
                &[&uid, &view, &pkg_hash, &cur_added, &cur_id, &fetch],
            ).await.map_err(map_market_pg_error)?;
            let has_more = raw_rows.len() > limit;
            let mut rows = Vec::with_capacity(limit);
            for r in raw_rows.into_iter().take(limit) {
                rows.push(LibraryRow::from_row(&r)?);
            }
            let (mut pub_ids, mut pkg_ids) = (Vec::new(), Vec::new());
            for row in &rows {
                if let Some(ref pid) = row.publisher_id {
                    pub_ids.push(pid.clone());
                    pkg_ids.push(row.package_id.clone());
                }
            }
            let mut heads: HashMap<(String, String), CatalogHeadRow> = HashMap::new();
            if !pub_ids.is_empty() {
                let hrows = client.query(sql::SELECT_LIBRARY_CATALOG_HEADS_SQL, &[&pub_ids, &pkg_ids]).await.map_err(map_market_pg_error)?;
                for hr in hrows {
                    let pub_id: String = hr.try_get(1).map_err(decode_err)?;
                    let pkg_id: String = hr.try_get(2).map_err(decode_err)?;
                    heads.insert((pub_id, pkg_id), CatalogHeadRow {
                        id: hr.try_get(0).map_err(decode_err)?,
                        name: hr.try_get(3).map_err(decode_err)?,
                        kind: hr.try_get(4).map_err(decode_err)?,
                        resource_version: hr.try_get(5).map_err(decode_err)?,
                        minimum_studio_version: hr.try_get(6).map_err(decode_err)?,
                        release_ordinal: hr.try_get(7).map_err(decode_err)?,
                        manifest_hash: hr.try_get(8).map_err(decode_err)?,
                        hidden: hr.try_get(9).map_err(decode_err)?,
                        delisted: hr.try_get(10).map_err(decode_err)?,
                        publisher_status: hr.try_get(11).map_err(decode_err)?,
                    });
                }
            }
            let mut items = Vec::with_capacity(rows.len());
            for row in &rows {
                let head = row.publisher_id.as_ref().and_then(|pid| heads.get(&(pid.clone(), row.package_id.clone())));
                items.push(project_library_item(row, head)?);
            }
            let next_cursor = if has_more { rows.last().map(|r| encode_cursor(r, &qhash)) } else { None };
            Ok(json!({ "items": items, "limit": limit, "hasMore": has_more, "nextCursor": next_cursor }))
        })
    })
}

/// 2. `GET /creator/marketplace/library/acquisition-target/:id` — 획득 대상 최신 헤드 확인 (비잠금 읽기).
pub fn resolve_acquisition_target(pool: &PgRwPool, actor_id: &str, release_id: &str) -> Result<Value, PgRwError> {
    let actor = actor_id.to_string();
    let rid = release_id.trim().to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            require_active_actor(&client, &actor).await?;
            let Some(anchor) = client.query_opt(sql::SELECT_ACQUISITION_TARGET_ANCHOR_SQL, &[&rid]).await.map_err(map_market_pg_error)? else {
                let starter = starter_records().get(&rid).ok_or_else(|| not_found_code("creator_marketplace_library_acquisition_not-found", "획득할 마켓 릴리스를 찾을 수 없어요."))?;
                let lpid = logical_pack_id_from_hex(&crate::crypto::hex_encode(&package_identity_hash(&starter.publisher_id, &starter.package_id)));
                return Ok(json!({
                    "requestReleaseId": starter.id, "publisherId": starter.publisher_id, "packageId": starter.package_id,
                    "kind": starter.kind, "logicalPackId": lpid, "state": "available",
                    "currentHead": { "id": starter.id, "resourceVersion": starter.resource_version },
                }));
            };
            let pub_id: String = anchor.try_get(0).map_err(decode_err)?;
            let pkg_id: String = anchor.try_get(1).map_err(decode_err)?;
            let kind: String = anchor.try_get(2).map_err(decode_err)?;
            let req_delisted: bool = anchor.try_get(3).map_err(decode_err)?;
            let pkg_state: String = anchor.try_get(4).map_err(decode_err)?;
            let pub_status: Option<String> = anchor.try_get(5).map_err(decode_err)?;
            let head = client.query_opt(sql::SELECT_ACQUISITION_TARGET_HEAD_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?
                .ok_or_else(|| not_found_code("creator_marketplace_library_acquisition_not-found", "획득할 마켓 릴리스를 찾을 수 없어요."))?;
            let head_id: String = head.try_get(0).map_err(decode_err)?;
            let head_kind: String = head.try_get(1).map_err(decode_err)?;
            let head_ver: String = head.try_get(2).map_err(decode_err)?;
            let head_delisted: bool = head.try_get(3).map_err(decode_err)?;
            if head_kind != kind {
                return Err(conflict_code("creator_marketplace_resource_kind_immutable", "패키지 종류 연속성 오류가 감지되었어요."));
            }
            let lpid = logical_pack_id_from_hex(&crate::crypto::hex_encode(&package_identity_hash(&pub_id, &pkg_id)));
            if pkg_state == "hidden" {
                Ok(json!({ "requestReleaseId": rid, "publisherId": pub_id, "packageId": pkg_id, "kind": kind, "logicalPackId": lpid, "state": "unavailable", "reason": "moderated" }))
            } else if pub_status.as_deref() != Some("active") {
                Ok(json!({ "requestReleaseId": rid, "publisherId": pub_id, "packageId": pkg_id, "kind": kind, "logicalPackId": lpid, "state": "unavailable", "reason": "publisher-unavailable" }))
            } else if req_delisted || head_delisted {
                Ok(json!({ "requestReleaseId": rid, "publisherId": pub_id, "packageId": pkg_id, "kind": kind, "logicalPackId": lpid, "state": "unavailable", "reason": "owner-delisted" }))
            } else {
                Ok(json!({ "requestReleaseId": rid, "publisherId": pub_id, "packageId": pkg_id, "kind": kind, "logicalPackId": lpid, "state": "available", "currentHead": { "id": head_id, "resourceVersion": head_ver } }))
            }
        })
    })
}

/// 3. `POST /creator/marketplace/library/acquisitions/:id` — 유료 권한 검사 + 0034 락 순서 라이브러리 획득.
pub fn acquire_resource(pool: &PgRwPool, actor_id: &str, release_id: &str) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let rid = release_id.trim().to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (pub_id, pkg_id, starter_opt) = match tx.query_opt(sql::OBSERVE_RELEASE_ANCHOR_SQL, &[&rid]).await.map_err(map_market_pg_error)? {
                Some(row) => (row.try_get::<_, String>(0).map_err(decode_err)?, row.try_get::<_, String>(1).map_err(decode_err)?, None),
                None => {
                    let starter = starter_records().get(&rid).ok_or_else(|| not_found_code("creator_marketplace_library_acquisition_not-found", "획득할 마켓 릴리스를 찾을 수 없어요."))?;
                    (starter.publisher_id.clone(), starter.package_id.clone(), Some(starter))
                }
            };
            tx.execute(sql::ADVISORY_LOCK_RELEASE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?;
            if let Some(starter) = starter_opt {
                if tx.query_opt(sql::OBSERVE_RELEASE_ANCHOR_SQL, &[&rid]).await.map_err(map_market_pg_error)?.is_none() {
                    materialize_starter_tx(tx, starter).await?;
                }
            }
            let mod_row = tx.query_opt(sql::LOCK_PACKAGE_MODERATION_FOR_UPDATE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?;
            let mod_state: Option<String> = match mod_row {
                Some(r) => Some(r.try_get(0).map_err(decode_err)?),
                None => None,
            };
            if mod_state.as_deref() != Some("active") {
                return Err(not_found_code("creator_marketplace_library_acquisition_moderated", "이 마켓 릴리스는 현재 획득할 수 없어요."));
            }
            let (actor_active, pub_active) = lock_accounts_status_tx(tx, &actor, &pub_id).await?;
            if !actor_active {
                return Err(PgRwError::Forbidden("활성화된 계정으로만 마켓 라이브러리를 사용할 수 있어요.".into()));
            }
            if !pub_active {
                return Err(not_found_code("creator_marketplace_library_acquisition_publisher-unavailable", "현재 활동 중인 배급자의 릴리스만 획득할 수 있어요."));
            }
            let head = tx.query_opt(sql::LOCK_LATEST_RELEASE_HEAD_FOR_UPDATE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?
                .ok_or_else(|| not_found_code("creator_marketplace_library_acquisition_not-found", "획득할 마켓 릴리스를 찾을 수 없어요."))?;
            let head_id: String = head.try_get(0).map_err(decode_err)?;
            let head_name: String = head.try_get(3).map_err(decode_err)?;
            let head_kind: String = head.try_get(4).map_err(decode_err)?;
            let head_ver: String = head.try_get(5).map_err(decode_err)?;
            let head_ord: i32 = head.try_get(7).map_err(decode_err)?;
            let head_hash: String = head.try_get(8).map_err(decode_err)?;
            let head_delisted: Option<String> = head.try_get(9).map_err(decode_err)?;
            if head_id != rid {
                return Err(not_found_code("creator_marketplace_library_acquisition_superseded", "이전 릴리스 대신 현재 패키지 버전을 라이브러리에 추가해 주세요."));
            }
            if head_delisted.is_some() {
                return Err(not_found_code("creator_marketplace_library_acquisition_owner-delisted", "배급자가 내린 마켓 릴리스는 새로 획득할 수 없어요."));
            }
            check_commerce_acquisition_gate_tx(tx, &actor, &pub_id, &pkg_id, &head_id).await?;

            let digest = package_identity_hash(&pub_id, &pkg_id);
            let digest_bytes: &[u8] = &digest;
            tx.execute(sql::ADVISORY_LOCK_LIBRARY_SQL, &[&actor, &digest_bytes]).await.map_err(map_market_pg_error)?;
            let new_id = random_uuid_v4();
            let inserted = tx.query_opt(
                sql::INSERT_LIBRARY_ITEM_ACQUIRE_SQL,
                &[&new_id, &actor, &digest_bytes, &pub_id, &pkg_id, &head_kind, &head_name, &head_id, &head_ver, &head_ord, &head_hash],
            ).await.map_err(map_market_pg_error)?;
            let (row, changed) = if let Some(r) = inserted {
                (LibraryRow::from_row(&r)?, true)
            } else {
                let existing = tx.query_opt(sql::LOCK_LIBRARY_ITEM_BY_KEY_FOR_UPDATE_SQL, &[&actor, &digest_bytes]).await.map_err(map_market_pg_error)?
                    .ok_or_else(|| conflict_code("creator_marketplace_library_integrity_failure", "라이브러리 항목 상태를 확인할 수 없어요."))?;
                let stored = LibraryRow::from_row(&existing)?;
                assert_raw_identity(&stored, &pub_id, &pkg_id, &head_kind)?;
                if stored.archived_at.is_none() {
                    (stored, false)
                } else {
                    let unarchived = tx.query_opt(sql::UNARCHIVE_LIBRARY_ITEM_SQL, &[&stored.id]).await.map_err(map_market_pg_error)?
                        .ok_or_else(|| conflict_code("creator_marketplace_library_integrity_failure", "라이브러리 보관 해제에 실패했어요."))?;
                    (LibraryRow::from_row(&unarchived)?, true)
                }
            };
            Ok(json!({
                "operation": "acquire", "changed": changed, "membership": row.membership(),
                "libraryScope": "account", "libraryItemId": row.id,
                "logicalPackId": row.logical_pack_id(), "updatedAt": row.updated_at,
            }))
        })
    })
}

/// 4. `POST /creator/marketplace/library/install-confirmations/:id` — Studio 설치 확인 (단조 증가 증거).
pub fn confirm_studio_install(pool: &PgRwPool, actor_id: &str, input: &ConfirmStudioInstallInput) -> Result<Value, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    if !is_valid_logical_pack_id(&input.logical_pack_id) || !is_valid_hex64_lower(&input.package_fingerprint) {
        return Err(PgRwError::BadRequest("설치 확인 요청 형식이 올바르지 않아요.".into()));
    }
    let data = input.clone();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let (pub_id, pkg_id, starter_opt) = match tx.query_opt(sql::OBSERVE_RELEASE_ANCHOR_SQL, &[&data.release_id]).await.map_err(map_market_pg_error)? {
                Some(row) => (row.try_get::<_, String>(0).map_err(decode_err)?, row.try_get::<_, String>(1).map_err(decode_err)?, None),
                None => {
                    let starter = starter_records().get(&data.release_id).ok_or_else(|| not_found_code("creator_marketplace_library_confirmation_release_not_found", "설치 확인 대상 마켓 릴리스를 찾을 수 없어요."))?;
                    (starter.publisher_id.clone(), starter.package_id.clone(), Some(starter))
                }
            };
            tx.execute(sql::ADVISORY_LOCK_RELEASE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?;
            if let Some(starter) = starter_opt {
                if tx.query_opt(sql::OBSERVE_RELEASE_ANCHOR_SQL, &[&data.release_id]).await.map_err(map_market_pg_error)?.is_none() {
                    materialize_starter_tx(tx, starter).await?;
                }
            }
            let mod_row = tx.query_opt(sql::LOCK_PACKAGE_MODERATION_FOR_UPDATE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?
                .ok_or_else(|| not_found_code("creator_marketplace_library_confirmation_release_not_found", "설치 확인 대상 마켓 릴리스를 찾을 수 없어요."))?;
            let pkg_state: String = mod_row.try_get(0).map_err(decode_err)?;
            let (actor_active, pub_active) = lock_accounts_status_tx(tx, &actor, &pub_id).await?;
            if !actor_active {
                return Err(PgRwError::Forbidden("활성화된 계정으로만 마켓 라이브러리를 사용할 수 있어요.".into()));
            }
            let head = tx.query_opt(sql::LOCK_LATEST_RELEASE_HEAD_FOR_UPDATE_SQL, &[&pub_id, &pkg_id]).await.map_err(map_market_pg_error)?
                .ok_or_else(|| not_found_code("creator_marketplace_library_confirmation_release_not_found", "설치 확인 대상 마켓 릴리스를 찾을 수 없어요."))?;
            let head_delisted = head.try_get::<_, Option<String>>(9).map_err(decode_err)?.is_some();
            let rel = tx.query_opt(sql::LOCK_RELEASE_BY_ID_FOR_UPDATE_SQL, &[&data.release_id]).await.map_err(map_market_pg_error)?
                .ok_or_else(|| not_found_code("creator_marketplace_library_confirmation_release_not_found", "설치 확인 대상 마켓 릴리스를 찾을 수 없어요."))?;
            let rel_id: String = rel.try_get(0).map_err(decode_err)?;
            let rel_name: String = rel.try_get(3).map_err(decode_err)?;
            let rel_kind: String = rel.try_get(4).map_err(decode_err)?;
            let rel_ver: String = rel.try_get(5).map_err(decode_err)?;
            let rel_ord: i32 = rel.try_get(7).map_err(decode_err)?;
            let rel_hash: String = rel.try_get(9).map_err(decode_err)?;
            let rel_delisted = rel.try_get::<_, Option<String>>(11).map_err(decode_err)?.is_some();
            if !is_confirmable_kind(&rel_kind) {
                return Err(bad_request_code("creator_marketplace_library_studio_kind_unsupported", "Studio 설치 확인은 브러시, 필터, 팔레트에만 지원돼요."));
            }
            let digest = package_identity_hash(&pub_id, &pkg_id);
            let digest_bytes: &[u8] = &digest;
            let expected_lpid = logical_pack_id_from_hex(&crate::crypto::hex_encode(&digest));
            if data.logical_pack_id != expected_lpid {
                return Err(conflict_code("creator_marketplace_library_logical_pack_id_mismatch", "설치된 Studio 팩 식별자가 마켓 패키지와 일치하지 않아요."));
            }
            if data.package_fingerprint != rel_hash {
                return Err(conflict_code("creator_marketplace_library_manifest_hash_mismatch", "설치된 패키지 지문이 마켓 릴리스와 일치하지 않아요."));
            }
            check_commerce_acquisition_gate_tx(tx, &actor, &pub_id, &pkg_id, &rel_id).await?;

            tx.execute(sql::ADVISORY_LOCK_LIBRARY_SQL, &[&actor, &digest_bytes]).await.map_err(map_market_pg_error)?;
            let unavailable = if pkg_state == "hidden" {
                Some(("creator_marketplace_library_acquisition_moderated", "이 마켓 릴리스는 현재 획득할 수 없어요."))
            } else if !pub_active {
                Some(("creator_marketplace_library_acquisition_publisher-unavailable", "현재 활동 중인 배급자의 릴리스만 획득할 수 있어요."))
            } else if rel_delisted || head_delisted {
                Some(("creator_marketplace_library_acquisition_owner-delisted", "배급자가 내린 마켓 릴리스는 새로 획득할 수 없어요."))
            } else {
                None
            };
            if let Some((code, msg)) = unavailable {
                if let Some(ex) = tx.query_opt(sql::LOCK_LIBRARY_ITEM_BY_KEY_FOR_UPDATE_SQL, &[&actor, &digest_bytes]).await.map_err(map_market_pg_error)? {
                    let stored = LibraryRow::from_row(&ex)?;
                    assert_raw_identity(&stored, &pub_id, &pkg_id, &rel_kind)?;
                    if stored.last_confirmed_release_ordinal == Some(rel_ord)
                        && stored.last_confirmed_release_id.as_deref() == Some(rel_id.as_str())
                        && stored.last_confirmed_resource_version.as_deref() == Some(rel_ver.as_str())
                        && stored.last_confirmed_manifest_hash.as_deref() == Some(rel_hash.as_str())
                    {
                        return Ok(confirm_receipt_json(&stored, &data.release_id, &data.package_fingerprint, false));
                    }
                }
                return Err(not_found_code(code, msg));
            }

            let new_id = random_uuid_v4();
            let inserted = tx.query_opt(
                sql::INSERT_LIBRARY_ITEM_CONFIRM_SQL,
                &[&new_id, &actor, &digest_bytes, &pub_id, &pkg_id, &rel_kind, &rel_name, &rel_id, &rel_ver, &rel_ord, &rel_hash],
            ).await.map_err(map_market_pg_error)?;
            let (row, changed) = if let Some(r) = inserted {
                (LibraryRow::from_row(&r)?, true)
            } else {
                let ex = tx.query_opt(sql::LOCK_LIBRARY_ITEM_BY_KEY_FOR_UPDATE_SQL, &[&actor, &digest_bytes]).await.map_err(map_market_pg_error)?
                    .ok_or_else(|| conflict_code("creator_marketplace_library_integrity_failure", "라이브러리 항목 상태를 확인할 수 없어요."))?;
                let stored = LibraryRow::from_row(&ex)?;
                assert_raw_identity(&stored, &pub_id, &pkg_id, &rel_kind)?;
                if stored.last_confirmed_release_ordinal.is_some_and(|prev| rel_ord < prev) {
                    (stored, false)
                } else if stored.last_confirmed_release_ordinal == Some(rel_ord) {
                    if stored.last_confirmed_release_id.as_deref() != Some(rel_id.as_str())
                        || stored.last_confirmed_resource_version.as_deref() != Some(rel_ver.as_str())
                        || stored.last_confirmed_manifest_hash.as_deref() != Some(rel_hash.as_str())
                    {
                        return Err(conflict_code("creator_marketplace_library_confirmation_equivocation", "동일 순번의 설치 확인 증거가 서로 일치하지 않아요."));
                    }
                    (stored, false)
                } else {
                    let adv = tx.query_opt(sql::ADVANCE_LIBRARY_CONFIRMATION_SQL, &[&stored.id, &rel_id, &rel_ver, &rel_ord, &rel_hash]).await.map_err(map_market_pg_error)?
                        .ok_or_else(|| conflict_code("creator_marketplace_library_integrity_failure", "설치 확인 갱신에 실패했어요."))?;
                    (LibraryRow::from_row(&adv)?, true)
                }
            };
            Ok(confirm_receipt_json(&row, &data.release_id, &data.package_fingerprint, changed))
        })
    })
}

/// 5. `PATCH /creator/marketplace/library/:id` — 라이브러리 항목 보관/복구.
pub fn set_library_archived(pool: &PgRwPool, actor_id: &str, library_item_id: &str, archived: bool) -> Result<Option<Value>, PgRwError> {
    let actor = require_user_id_403(actor_id)?;
    let item_id = library_item_id.trim().to_string();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let user_row = tx.query_opt(sql::LOCK_ACTIVE_USER_FOR_UPDATE_SQL, &[&actor]).await.map_err(map_market_pg_error)?;
            let actor_status: Option<String> = match user_row {
                Some(r) => Some(r.try_get(1).map_err(decode_err)?),
                None => None,
            };
            if actor_status.as_deref() != Some("active") {
                return Err(PgRwError::Forbidden("활성화된 계정으로만 마켓 라이브러리를 사용할 수 있어요.".into()));
            }
            let Some(ex) = tx.query_opt(sql::LOCK_LIBRARY_ITEM_BY_ID_FOR_UPDATE_SQL, &[&item_id, &actor]).await.map_err(map_market_pg_error)? else {
                return Ok(None);
            };
            let stored = LibraryRow::from_row(&ex)?;
            let (row, changed) = if archived == stored.archived_at.is_some() {
                (stored, false)
            } else {
                let upd = tx.query_opt(sql::SET_LIBRARY_ARCHIVED_SQL, &[&stored.id, &archived]).await.map_err(map_market_pg_error)?
                    .ok_or_else(|| conflict_code("creator_marketplace_library_integrity_failure", "라이브러리 보관 상태 변경에 실패했어요."))?;
                (LibraryRow::from_row(&upd)?, true)
            };
            Ok(Some(json!({
                "operation": "set-archive", "changed": changed, "membership": row.membership(),
                "libraryScope": "account", "libraryItemId": row.id,
                "logicalPackId": row.logical_pack_id(), "updatedAt": row.updated_at,
            })))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator_marketplace::{assert_lock_free_read_sql, assert_no_runtime_ddl};

    #[test]
    fn library_read_sql_is_lock_free_and_cursor_is_account_scoped() {
        for s in [
            sql::SELECT_LIBRARY_LIST_SQL,
            sql::SELECT_LIBRARY_CATALOG_HEADS_SQL,
            sql::SELECT_ACQUISITION_TARGET_ANCHOR_SQL,
            sql::SELECT_ACQUISITION_TARGET_HEAD_SQL,
            sql::SELECT_ACTIVE_COMMERCE_ENTITLEMENT_SQL,
            sql::SELECT_CANCELED_COMMERCE_ORDER_SQL,
        ] {
            assert_no_runtime_ddl(s);
            assert_lock_free_read_sql(s);
        }
        assert!(sql::ADVISORY_LOCK_LIBRARY_SQL.contains("toonspectrum:creator-marketplace-library:v1:"));
        let qh_a = library_cursor_query_hash("user-a", "active", None);
        let qh_b = library_cursor_query_hash("user-b", "active", None);
        assert_ne!(qh_a, qh_b);
        let tok = base64url_encode(json!({
            "version": 1, "queryHash": qh_a,
            "addedAt": "2026-12-01T00:00:00.000Z", "id": "11111111-1111-4111-8111-111111111111",
        }).to_string().as_bytes());
        assert!(parse_cursor(Some(&tok), &qh_a).unwrap().is_some());
        assert!(parse_cursor(Some(&tok), &qh_b).is_err());
    }

    #[test]
    fn payment_required_err_preserves_402_contract_without_editing_pg_rw() {
        match payment_required_err(4_900, "res-1") {
            PgRwError::Conflict { code, details, .. } => {
                assert_eq!(code.as_deref(), Some("commerce_payment_required"));
                let d = details.unwrap();
                assert_eq!(d["statusCode"], json!(402));
                assert_eq!(d["amount"], json!(4_900));
                assert_eq!(d["currency"], json!("KRW"));
            }
            other => panic!("unexpected error: {other:?}"),
        }
    }
}
