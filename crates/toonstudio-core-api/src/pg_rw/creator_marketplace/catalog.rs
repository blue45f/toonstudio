#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 카탈로그 7개 라우트 PG17 직접 읽기 구현(`with_query_client`, 잠금 0건).
//!
//! 1. `list_public_resources` (`GET /creator/marketplace/resources`)
//! 2. `list_mine_resources` (`GET /creator/marketplace/resources/mine`)
//! 3. `list_owned_heads` (`GET /creator/marketplace/resources/mine/heads`)
//! 4. `get_resource_by_id` (`GET /creator/marketplace/resources/:id`)
//! 5. `get_resource_identity` (`GET /creator/marketplace/resources/identity/:id`)
//! 6. `get_public_history` (`GET /creator/marketplace/resources/history/:id`)
//! 7. `list_owned_history` (`GET /creator/marketplace/resources/mine/history`)

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

use serde_json::{json, Map, Value};
use tokio_postgres::types::ToSql;
use tokio_postgres::Row;

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, sha256_hex};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::routes::creator_marketplace::starter_catalog::{starter_records, OFFICIAL_STARTER_ACCOUNT_ID, VERIFIED_CC0_STARTER_ACCOUNT_ID};
use crate::routes::creator_marketplace::types::{is_catalog_sort, is_name_sort, is_price_sort, ResourceReleaseRecord};

pub use super::catalog_cursor::{cursor_query_hash, decode_list_cursor, encode_list_cursor, DecodedListCursor};
use super::sql;
use super::{
    ascii_lower_name_key, bad_request_code, canonicalize_json, decode_err,
    escape_like_pattern, is_valid_package_id, map_market_pg_error,
    matches_license_filter, normalize_license_filter, parse_limit_clamped, require_active_actor,
    CREATOR_MARKETPLACE_KINDS, CREATOR_MARKETPLACE_LICENSES, MAX_CATALOG_PRICE_KRW,
    MAX_PAGE_SIZE, MAX_RELEASE_ORDINAL, PROVENANCE_ORIGINS, RESOURCE_ENGINES,
    RESOURCE_SORTS,
};

const MAX_RELEVANCE_SCORE: i64 = 2_147_483_647;
const DEFAULT_MARKET_PRICE_KRW: i64 = 4_900;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CatalogListInput {
    pub limit: Option<usize>,
    pub cursor: Option<String>,
    pub search: Option<String>,
    pub tag: Option<String>,
    pub kind: Option<String>,
    pub license: Option<String>,
    pub publisher_id: Option<String>,
    pub contains_ai: Option<bool>,
    pub engine: Option<String>,
    pub commercial: Option<bool>,
    pub origin: Option<String>,
    pub sort: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CatalogPricePolicy {
    pub operation_mode: &'static str,
    pub default_market_price_krw: u64,
}

impl CatalogPricePolicy {
    pub fn policy_key_json(&self) -> String {
        format!(r#"{{"operationMode":"{}","defaultMarketPriceKrw":{}}}"#, self.operation_mode, self.default_market_price_krw)
    }
}

enum SqlParam { Text(String), Int4(i32), Int8(i64), Json(Value) }
impl SqlParam {
    fn as_sql(&self) -> &(dyn ToSql + Sync) {
        match self { Self::Text(v) => v, Self::Int4(v) => v, Self::Int8(v) => v, Self::Json(v) => v }
    }
}

struct SqlBuilder { params: Vec<SqlParam> }
impl SqlBuilder {
    fn new() -> Self { Self { params: Vec::new() } }
    fn bind_text(&mut self, v: impl Into<String>) -> String { self.params.push(SqlParam::Text(v.into())); format!("${}::text", self.params.len()) }
    fn bind_i32(&mut self, v: i32) -> String { self.params.push(SqlParam::Int4(v)); format!("${}::int4", self.params.len()) }
    fn bind_i64(&mut self, v: i64) -> String { self.params.push(SqlParam::Int8(v)); format!("${}::int8", self.params.len()) }
    fn bind_json(&mut self, v: Value) -> String { self.params.push(SqlParam::Json(v)); format!("${}::jsonb", self.params.len()) }
    fn refs(&self) -> Vec<&(dyn ToSql + Sync)> { self.params.iter().map(SqlParam::as_sql).collect() }
}

fn validate_list_input(input: &CatalogListInput) -> Result<(usize, String), PgRwError> {
    let limit = parse_limit_clamped(input.limit, MAX_PAGE_SIZE, MAX_PAGE_SIZE);
    if input.kind.as_deref().is_some_and(|k| !CREATOR_MARKETPLACE_KINDS.contains(&k)) {
        return Err(PgRwError::BadRequest("지원하지 않는 리소스 종류예요.".into()));
    }
    if input.license.as_deref().is_some_and(|l| !CREATOR_MARKETPLACE_LICENSES.contains(&l)) {
        return Err(PgRwError::BadRequest("지원하지 않는 라이선스예요.".into()));
    }
    if input.engine.as_deref().is_some_and(|e| !RESOURCE_ENGINES.contains(&e)) {
        return Err(PgRwError::BadRequest("지원하지 않는 엔진 필터예요.".into()));
    }
    if input.origin.as_deref().is_some_and(|o| !PROVENANCE_ORIGINS.contains(&o)) {
        return Err(PgRwError::BadRequest("지원하지 않는 출처 필터예요.".into()));
    }
    let has_search = input.search.as_deref().is_some_and(|s| !s.trim().is_empty());
    let sort = match input.sort.as_deref() {
        None if has_search => "relevance",
        None => "newest",
        Some(s) if RESOURCE_SORTS.contains(&s) => s,
        Some(_) => return Err(PgRwError::BadRequest("지원하지 않는 정렬 기준이에요.".into())),
    };
    if sort == "relevance" && !has_search {
        return Err(bad_request_code("creator_marketplace_relevance_requires_search", "관련도순 정렬에는 검색어가 필요해요."));
    }
    Ok((limit, sort.to_string()))
}

fn parse_search_tokens(raw: &str) -> (Vec<String>, Vec<String>) {
    let (mut inc, mut exc) = (Vec::new(), Vec::new());
    for part in raw.trim().to_lowercase().split_whitespace() {
        if (part.starts_with('-') || part.starts_with('!')) && part.len() > 1 {
            let term = part[1..].trim_start_matches('#').trim();
            if !term.is_empty() && exc.len() < 5 { exc.push(term.to_string()); }
        } else {
            let term = part.trim_start_matches(['+', '#']).trim();
            if !term.is_empty() && inc.len() < 6 { inc.push(term.to_string()); }
        }
    }
    (inc, exc)
}

fn append_facet_filters(sb: &mut SqlBuilder, clauses: &mut Vec<String>, input: &CatalogListInput) {
    if let Some(ref kind) = input.kind {
        let p = sb.bind_text(kind.clone());
        clauses.push(format!(r#"r."kind" = {p}"#));
    }
    if let Some(ref license) = input.license {
        let list = normalize_license_filter(license);
        if list.len() > 1 {
            let ps: Vec<String> = list.iter().map(|l| sb.bind_text(*l)).collect();
            clauses.push(format!(r#"r."license" IN ({})"#, ps.join(", ")));
        } else if let Some(single) = list.first() {
            let p = sb.bind_text(*single);
            clauses.push(format!(r#"r."license" = {p}"#));
        }
    }
    if let Some(ai) = input.contains_ai {
        let p = sb.bind_json(json!({ "containsAi": ai }));
        clauses.push(format!(r#"r."manifest" @> {p}"#));
    }
    if let Some(ref engine) = input.engine {
        let p = sb.bind_json(json!([engine]));
        clauses.push(format!(r#"r."manifest"->'compatibility'->'engines' @> {p}"#));
    }
    if let Some(commercial) = input.commercial {
        clauses.push(if commercial { r#"r."license" <> 'cc-by-nc-4.0'"# } else { r#"r."license" = 'cc-by-nc-4.0'"# }.to_string());
    }
    if let Some(ref origin) = input.origin {
        let p = sb.bind_text(origin.clone());
        clauses.push(format!(r#"r."provenanceOrigin" = {p}"#));
    }
    if let Some(tag) = input.tag.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let p = sb.bind_json(json!([tag]));
        clauses.push(format!(r#"r."tags" @> {p}"#));
    }
    if let Some(search) = input.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let (inc, exc) = parse_search_tokens(search);
        if inc.is_empty() && exc.is_empty() {
            let p = sb.bind_text(format!("%{}%", escape_like_pattern(search)));
            clauses.push(format!(r#"r."searchText" LIKE lower({p}) ESCAPE '\'"#));
        } else {
            for t in inc { let p = sb.bind_text(format!("%{}%", escape_like_pattern(&t))); clauses.push(format!(r#"r."searchText" LIKE lower({p}) ESCAPE '\'"#)); }
            for t in exc { let p = sb.bind_text(format!("%{}%", escape_like_pattern(&t))); clauses.push(format!(r#"NOT (r."searchText" LIKE lower({p}) ESCAPE '\')"#)); }
        }
    }
}

fn relevance_sql(sb: &mut SqlBuilder, search: &str) -> String {
    let exact = sb.bind_text(search);
    let prefix = sb.bind_text(format!("{}%", escape_like_pattern(search)));
    let contains = sb.bind_text(format!("%{}%", escape_like_pattern(search)));
    format!(
        concat!(
            r#"(CASE WHEN lower(r."name") = lower({exact}) THEN 1200 ELSE 0 END"#,
            r#" + CASE WHEN lower(r."packageId") = lower({exact}) THEN 1000 ELSE 0 END"#,
            r#" + CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements_text(r."tags") AS mt(value) WHERE lower(mt.value) = lower({exact})) THEN 800 ELSE 0 END"#,
            r#" + CASE WHEN lower(r."name") LIKE lower({prefix}) ESCAPE '\' THEN 600 ELSE 0 END"#,
            r#" + CASE WHEN lower(r."packageId") LIKE lower({prefix}) ESCAPE '\' THEN 500 ELSE 0 END"#,
            r#" + CASE WHEN lower(r."name") LIKE lower({contains}) ESCAPE '\' THEN 400 ELSE 0 END"#,
            r#" + CASE WHEN lower(r."packageId") LIKE lower({contains}) ESCAPE '\' THEN 300 ELSE 0 END"#,
            r#" + CASE WHEN lower(r."description") LIKE lower({contains}) ESCAPE '\' THEN 160 ELSE 0 END"#,
            r#" + CASE WHEN lower(r."tags"::text) LIKE lower({contains}) ESCAPE '\' THEN 80 ELSE 0 END)::int8"#
        ),
        exact = exact,
        prefix = prefix,
        contains = contains
    )
}

fn sort_value_sql(sb: &mut SqlBuilder, sort: &str, policy: &CatalogPricePolicy) -> String {
    match sort {
        "priceAsc" | "priceDesc" if policy.operation_mode == "paid" => {
            let def = sb.bind_i64(policy.default_market_price_krw as i64);
            format!(r#"COALESCE((SELECT p."amount"::int8 FROM public."commerce_product_price" AS p WHERE p."productType" = 'market-resource' AND p."productId" = (r."publisherId" || '/' || r."packageId") AND p."active" = true LIMIT 1), {def})"#)
        }
        "reviewCount" => {
            let trim_p = sb.bind_text(sql::IDENTITY_TRIM_CHARS);
            format!(r#"(SELECT count(*)::int8 FROM public."review" AS rev WHERE rev."titleId" = ('toonspectrum:market-package:' || pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.btrim(r."publisherId", {trim_p}), 'UTF8') || pg_catalog.decode('00', 'hex') || pg_catalog.convert_to(pg_catalog.btrim(r."packageId", {trim_p}), 'UTF8')), 'hex')) AND rev."hidden" = false)"#)
        }
        "helpfulCount" => {
            let trim_p = sb.bind_text(sql::IDENTITY_TRIM_CHARS);
            format!(r#"(SELECT count(*)::int8 FROM public."review_like" AS rl INNER JOIN public."review" AS rev ON rev."id" = rl."reviewId" WHERE rev."titleId" = ('toonspectrum:market-package:' || pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.btrim(r."publisherId", {trim_p}), 'UTF8') || pg_catalog.decode('00', 'hex') || pg_catalog.convert_to(pg_catalog.btrim(r."packageId", {trim_p}), 'UTF8')), 'hex')) AND rev."hidden" = false)"#)
        }
        _ => "0::int8".to_string(),
    }
}

fn build_catalog_query(
    owned_heads: bool,
    publisher_id: Option<&str>,
    input: &CatalogListInput,
    sort: &str,
    cursor: Option<&DecodedListCursor>,
    policy: &CatalogPricePolicy,
    fetch_limit: usize,
) -> (String, SqlBuilder) {
    let mut sb = SqlBuilder::new();
    let rel_expr = if sort == "relevance" { relevance_sql(&mut sb, input.search.as_deref().unwrap_or("").trim()) } else { "0::int8".into() };
    let sv_expr = sort_value_sql(&mut sb, sort, policy);
    let name_expr = r#"translate(r."name", 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') COLLATE "C""#;
    let mut where_clauses = vec![r#"NOT EXISTS (SELECT 1 FROM public."creator_marketplace_resource" AS nr WHERE nr."publisherId" = r."publisherId" AND nr."packageId" = r."packageId" AND nr."releaseOrdinal" > r."releaseOrdinal")"#.to_string()];
    if !owned_heads {
        where_clauses.extend([r#"m."state" = 'active'"#.into(), r#"u."status" = 'active'"#.into(), r#"u."deletedAt" IS NULL"#.into(), r#"u."mergedIntoUserId" IS NULL"#.into(), r#"r."delistedAt" IS NULL"#.into()]);
    }
    if let Some(pid) = publisher_id {
        let p = sb.bind_text(pid);
        where_clauses.push(format!(r#"r."publisherId" = {p}"#));
    }
    append_facet_filters(&mut sb, &mut where_clauses, input);
    if let Some(cur) = cursor {
        let (ts_ms, cid) = match cur {
            DecodedListCursor::Newest { created_at_ms, id }
            | DecodedListCursor::Relevance { created_at_ms, id, .. }
            | DecodedListCursor::Name { created_at_ms, id, .. }
            | DecodedListCursor::CatalogNumeric { created_at_ms, id, .. } => (*created_at_ms, id.as_str()),
        };
        let ts_p = sb.bind_text(format_iso8601_utc(ts_ms));
        let id_p = sb.bind_text(cid);
        let newest = format!(r#"(r."createdAt" < {ts_p}::timestamptz OR (r."createdAt" = {ts_p}::timestamptz AND r."id" < {id_p}))"#);
        where_clauses.push(match cur {
            DecodedListCursor::Newest { .. } => newest,
            DecodedListCursor::Relevance { relevance_score, .. } => {
                let s_p = sb.bind_i64(*relevance_score);
                format!(r#"({rel_expr} < {s_p} OR ({rel_expr} = {s_p} AND {newest}))"#)
            }
            DecodedListCursor::Name { asc, name_key, .. } => {
                let n_p = sb.bind_text(name_key.clone());
                let op = if *asc { ">" } else { "<" };
                format!(r#"({name_expr} {op} {n_p} COLLATE "C" OR ({name_expr} = {n_p} COLLATE "C" AND {newest}))"#)
            }
            DecodedListCursor::CatalogNumeric { sort: csort, sort_value, .. } => {
                let v_p = sb.bind_i64(*sort_value as i64);
                let op = if csort == "priceAsc" { ">" } else { "<" };
                format!(r#"({sv_expr} {op} {v_p} OR ({sv_expr} = {v_p} AND {newest}))"#)
            }
        });
    }
    let mut order_parts = vec![r#"r."createdAt" DESC"#.to_string(), r#"r."id" DESC"#.to_string()];
    if sort == "relevance" { order_parts.insert(0, format!("{rel_expr} DESC")); }
    else if is_catalog_sort(sort) { order_parts.insert(0, format!("{sv_expr} {}", if sort == "priceAsc" { "ASC" } else { "DESC" })); }
    else if is_name_sort(sort) { order_parts.insert(0, format!("{name_expr} {}", if sort == "nameAsc" { "ASC" } else { "DESC" })); }
    let lim_p = sb.bind_i32((fetch_limit + 1).min(1_000) as i32);
    let extra = if owned_heads {
        r#", r."releaseOrdinal", to_char((r."delistedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), m."state"::text, m."revision", to_char((m."hiddenAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#
    } else { "" };
    let sql_text = format!(
        r#"SELECT r."id"::text, r."publisherId"::text, u."name"::text, u."avatar"::text, r."manifest", r."manifestHash"::text, r."manifestByteSize", to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((r."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), {rel_expr}, {sv_expr}{extra} FROM public."creator_marketplace_resource" AS r INNER JOIN public."creator_marketplace_package_moderation" AS m ON m."publisherId" = r."publisherId" AND m."packageId" = r."packageId" LEFT JOIN public."user" AS u ON u."id" = r."publisherId" WHERE {} ORDER BY {} LIMIT {lim_p}"#,
        where_clauses.join(" AND "),
        order_parts.join(", ")
    );
    (sql_text, sb)
}

async fn load_price_policy_client(client: &PgRwClient<'_>) -> Result<CatalogPricePolicy, PgRwError> {
    let key = "commerce_config";
    let raw: Option<Value> = match client.query_opt(sql::SELECT_APP_SETTING_SQL, &[&key]).await.map_err(map_market_pg_error)? {
        Some(r) => r.try_get(0).map_err(decode_err)?,
        None => None,
    };
    if raw.as_ref().and_then(|v| v.get("operationMode")).and_then(Value::as_str) == Some("paid") {
        let def = raw.as_ref().and_then(|v| v.get("defaultMarketPriceKrw")).and_then(Value::as_i64)
            .filter(|&p| p >= 0).unwrap_or(DEFAULT_MARKET_PRICE_KRW).min(MAX_CATALOG_PRICE_KRW as i64) as u64;
        Ok(CatalogPricePolicy { operation_mode: "paid", default_market_price_krw: def })
    } else {
        Ok(CatalogPricePolicy { operation_mode: "free", default_market_price_krw: 0 })
    }
}

pub(crate) struct DbResourceBase {
    pub id: String,
    pub pub_id: String,
    pub pub_name: Option<String>,
    pub pub_avatar: Option<String>,
    pub manifest: Value,
    pub manifest_hash: String,
    pub manifest_byte_size: i32,
    pub created_at: String,
    pub updated_at: String,
}

type DecodedOwnedRelease = (Value, String, u64, String, i64, Option<u64>);

pub(crate) fn project_db_record(
    base: DbResourceBase,
    viewer_id: Option<&str>,
    catalog_summary: Option<Value>,
) -> Result<Value, PgRwError> {
    let DbResourceBase {
        id, pub_id, pub_name, pub_avatar, manifest, manifest_hash,
        manifest_byte_size, created_at, updated_at,
    } = base;
    let canonical = canonicalize_json(&manifest).map_err(|_| PgRwError::Unavailable("creator marketplace manifest integrity error".into()))?;
    if sha256_hex(canonical.as_bytes()) != manifest_hash || canonical.len() as i32 != manifest_byte_size {
        return Err(PgRwError::Unavailable("creator marketplace manifest integrity mismatch".into()));
    }
    let Value::Object(mut map) = manifest else { return Err(PgRwError::Unavailable("creator marketplace manifest shape error".into())); };
    map.remove("rightsConfirmed");
    let name = pub_name.as_deref().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("창작자");
    map.insert("id".into(), json!(id));
    map.insert("manifestHash".into(), json!(manifest_hash));
    map.insert("manifestByteSize".into(), json!(manifest_byte_size));
    map.insert("publisher".into(), json!({ "id": pub_id, "name": name, "avatar": pub_avatar }));
    map.insert("createdAt".into(), json!(created_at));
    map.insert("updatedAt".into(), json!(updated_at));
    map.insert("isOwner".into(), json!(viewer_id.is_some_and(|v| v == pub_id)));
    map.insert("access".into(), json!("free"));
    if let Some(s) = catalog_summary { map.insert("catalog".into(), s); }
    Ok(Value::Object(map))
}

fn project_starter_record(rec: &ResourceReleaseRecord, viewer_id: Option<&str>, summary: Option<Value>) -> Value {
    let mut map = match rec.manifest.clone() { Value::Object(m) => m, _ => Map::new() };
    map.remove("rightsConfirmed");
    let (pub_name, pub_avatar) = if rec.publisher_id == OFFICIAL_STARTER_ACCOUNT_ID { ("ToonStudio 공식", "#b4532a") }
        else if rec.publisher_id == VERIFIED_CC0_STARTER_ACCOUNT_ID { ("ToonStudio 검수 CC0", "#3b82f6") }
        else { ("창작자", "#7c5cfc") };
    map.insert("id".into(), json!(rec.id));
    map.insert("manifestHash".into(), json!(rec.manifest_hash));
    map.insert("manifestByteSize".into(), json!(rec.manifest_byte_size));
    map.insert("publisher".into(), json!({ "id": rec.publisher_id, "name": pub_name, "avatar": pub_avatar }));
    map.insert("createdAt".into(), json!(format_iso8601_utc(rec.created_at_ms)));
    map.insert("updatedAt".into(), json!(format_iso8601_utc(rec.updated_at_ms)));
    map.insert("isOwner".into(), json!(viewer_id.is_some_and(|v| v == rec.publisher_id)));
    map.insert("access".into(), json!("free"));
    if let Some(s) = summary { map.insert("catalog".into(), s); }
    Value::Object(map)
}

fn catalog_summary_json(sort: &str, value: u64) -> Value {
    match sort { "helpfulCount" => json!({ "helpfulCount": value }), "reviewCount" => json!({ "reviewCount": value }), _ => json!({ "priceKrw": value }) }
}

struct MergedCandidate { record: Value, name: String, created_at_ms: u64, id: String, id_lower: String, relevance_score: i64, sort_value: Option<u64> }

fn starter_matches(rec: &ResourceReleaseRecord, input: &CatalogListInput, publisher_id: Option<&str>) -> bool {
    if rec.delisted_at_ms.is_some()
        || publisher_id.is_some_and(|pid| rec.publisher_id != pid)
        || input.kind.as_deref().is_some_and(|k| rec.kind != k)
        || input.license.as_deref().is_some_and(|l| !matches_license_filter(&rec.license, l))
        || input.contains_ai.is_some_and(|ai| rec.contains_ai != ai)
        || input.engine.as_deref().is_some_and(|eng| !rec.engines.iter().any(|e| e == eng))
        || input.commercial.is_some_and(|c| (rec.license != "cc-by-nc-4.0") != c)
        || input.origin.as_deref().is_some_and(|o| rec.provenance_origin != o)
    {
        return false;
    }
    if let Some(tag) = input.tag.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if !rec.tags.iter().any(|t| t.eq_ignore_ascii_case(tag)) { return false; }
    }
    if let Some(search) = input.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let hay = format!("{} {} {} {}", rec.name, rec.description, rec.package_id, rec.tags.join(" ")).to_lowercase();
        let (inc, exc) = parse_search_tokens(search);
        if exc.iter().any(|t| hay.contains(t.as_str())) || inc.iter().any(|t| !hay.contains(t.as_str())) { return false; }
    }
    true
}

fn starter_relevance(rec: &ResourceReleaseRecord, search: &str) -> i64 {
    let (n, nm, pk, ds) = (search.trim().to_lowercase(), rec.name.to_lowercase(), rec.package_id.to_lowercase(), rec.description.to_lowercase());
    let mut s = 0i64;
    if nm == n { s += 1200; }
    if pk == n { s += 1000; }
    if rec.tags.iter().any(|t| t.to_lowercase() == n) { s += 800; }
    if nm.starts_with(&n) { s += 600; }
    if pk.starts_with(&n) { s += 500; }
    if nm.contains(&n) { s += 400; }
    if pk.contains(&n) { s += 300; }
    if ds.contains(&n) { s += 160; }
    if rec.tags.iter().any(|t| t.to_lowercase().contains(&n)) { s += 80; }
    s.min(MAX_RELEVANCE_SCORE)
}

fn is_after_cursor(cand: &MergedCandidate, cursor: Option<&DecodedListCursor>) -> bool {
    let Some(cur) = cursor else { return true };
    let newest_ok = |c_ms: u64, c_id: &str| cand.created_at_ms < c_ms || (cand.created_at_ms == c_ms && cand.id_lower.as_str() < c_id);
    match cur {
        DecodedListCursor::Newest { created_at_ms, id } => newest_ok(*created_at_ms, &id.to_ascii_lowercase()),
        DecodedListCursor::Relevance { relevance_score, created_at_ms, id } => cand.relevance_score < *relevance_score || (cand.relevance_score == *relevance_score && newest_ok(*created_at_ms, &id.to_ascii_lowercase())),
        DecodedListCursor::Name { asc, name_key, created_at_ms, id } => {
            let ord = ascii_lower_name_key(&cand.name).as_bytes().cmp(name_key.as_bytes());
            if ord != Ordering::Equal { if *asc { ord == Ordering::Greater } else { ord == Ordering::Less } } else { newest_ok(*created_at_ms, &id.to_ascii_lowercase()) }
        }
        DecodedListCursor::CatalogNumeric { sort, sort_value, created_at_ms, id } => {
            let v = cand.sort_value.unwrap_or(0);
            if v != *sort_value { if sort == "priceAsc" { v > *sort_value } else { v < *sort_value } } else { newest_ok(*created_at_ms, &id.to_ascii_lowercase()) }
        }
    }
}

fn cmp_candidates(a: &MergedCandidate, b: &MergedCandidate, sort: &str) -> Ordering {
    if is_catalog_sort(sort) {
        let (av, bv) = (a.sort_value.unwrap_or(0), b.sort_value.unwrap_or(0));
        if av != bv { return if sort == "priceAsc" { av.cmp(&bv) } else { bv.cmp(&av) }; }
    }
    if is_name_sort(sort) {
        let ord = ascii_lower_name_key(&a.name).as_bytes().cmp(ascii_lower_name_key(&b.name).as_bytes());
        if ord != Ordering::Equal { return if sort == "nameAsc" { ord } else { ord.reverse() }; }
    }
    if sort == "relevance" && a.relevance_score != b.relevance_score { return b.relevance_score.cmp(&a.relevance_score); }
    b.created_at_ms.cmp(&a.created_at_ms).then_with(|| b.id_lower.cmp(&a.id_lower))
}

async fn load_starter_metrics_client(client: &PgRwClient<'_>, starters: &[&ResourceReleaseRecord], sort: &str, policy: &CatalogPricePolicy) -> Result<HashMap<String, u64>, PgRwError> {
    if starters.is_empty() || !is_catalog_sort(sort) { return Ok(HashMap::new()); }
    if is_price_sort(sort) && policy.operation_mode == "free" { return Ok(starters.iter().map(|s| (s.id.clone(), 0)).collect()); }
    let ids: Vec<String> = starters.iter().map(|s| s.id.clone()).collect();
    let pubs: Vec<String> = starters.iter().map(|s| s.publisher_id.clone()).collect();
    let pkgs: Vec<String> = starters.iter().map(|s| s.package_id.clone()).collect();
    let rows = if is_price_sort(sort) {
        let is_paid = policy.operation_mode == "paid";
        let def = policy.default_market_price_krw as i64;
        client.query(sql::SELECT_CATALOG_PRICE_METRICS_BATCH_SQL, &[&ids, &pubs, &pkgs, &is_paid, &def]).await.map_err(map_market_pg_error)?
    } else {
        let trim_chars = sql::IDENTITY_TRIM_CHARS;
        client.query(sql::SELECT_CATALOG_SOCIAL_METRICS_BATCH_SQL, &[&ids, &pubs, &pkgs, &sort, &trim_chars]).await.map_err(map_market_pg_error)?
    };
    let mut map = HashMap::with_capacity(rows.len());
    for r in rows { map.insert(r.try_get::<_, String>(0).map_err(decode_err)?, r.try_get::<_, i64>(1).map_err(decode_err)?.max(0) as u64); }
    Ok(map)
}

fn decode_resource_base(row: &Row) -> Result<DbResourceBase, PgRwError> {
    Ok(DbResourceBase {
        id: row.try_get(0).map_err(decode_err)?,
        pub_id: row.try_get(1).map_err(decode_err)?,
        pub_name: row.try_get(2).map_err(decode_err)?,
        pub_avatar: row.try_get(3).map_err(decode_err)?,
        manifest: row.try_get(4).map_err(decode_err)?,
        manifest_hash: row.try_get(5).map_err(decode_err)?,
        manifest_byte_size: row.try_get(6).map_err(decode_err)?,
        created_at: row.try_get(7).map_err(decode_err)?,
        updated_at: row.try_get(8).map_err(decode_err)?,
    })
}

fn decode_owned_release_row(row: &Row, col_offset: usize, sort: Option<&str>) -> Result<DecodedOwnedRelease, PgRwError> {
    let base = decode_resource_base(row)?;
    let (rel, sv) = if sort.is_some() { (row.try_get::<_, i64>(9).map_err(decode_err)?, Some(row.try_get::<_, i64>(10).map_err(decode_err)?.max(0) as u64)) } else { (0, None) };
    let ord: i32 = row.try_get(col_offset).map_err(decode_err)?;
    let delisted_at: Option<String> = row.try_get(col_offset + 1).map_err(decode_err)?;
    let pkg_state: String = row.try_get(col_offset + 2).map_err(decode_err)?;
    let pkg_rev: i32 = row.try_get(col_offset + 3).map_err(decode_err)?;
    let pkg_hidden_at: Option<String> = row.try_get(col_offset + 4).map_err(decode_err)?;
    let summary = sort.filter(|s| is_catalog_sort(s)).and_then(|s| sv.map(|v| catalog_summary_json(s, v)));
    let name = base.manifest.get("name").and_then(Value::as_str).unwrap_or("").to_string();
    let ts_ms = parse_iso8601_ms(&base.created_at).unwrap_or(0).max(0) as u64;
    let id = base.id.clone();
    let viewer = base.pub_id.clone();
    let resource = project_db_record(base, Some(&viewer), summary)?;
    Ok((json!({ "resource": resource, "releaseOrdinal": ord, "hidden": pkg_state == "hidden", "delistedAt": delisted_at, "packageModeration": { "state": pkg_state, "revision": pkg_rev, "hiddenAt": pkg_hidden_at } }), name, ts_ms, id, rel, sv))
}

async fn list_public_inner(client: &PgRwClient<'_>, input: &CatalogListInput, forced_publisher: Option<&str>, viewer_id: Option<&str>) -> Result<Value, PgRwError> {
    let (limit, sort) = validate_list_input(input)?;
    let publisher_id = forced_publisher.or(input.publisher_id.as_deref());
    let policy = if is_catalog_sort(&sort) { load_price_policy_client(client).await? } else { CatalogPricePolicy { operation_mode: "free", default_market_price_krw: 0 } };
    let policy_key = is_price_sort(&sort).then(|| policy.policy_key_json());
    let qhash = cursor_query_hash("public-heads", &sort, publisher_id, input, policy_key.as_deref());
    let cursor = decode_list_cursor(input.cursor.as_deref(), &sort, &qhash)?;
    let starters: Vec<&ResourceReleaseRecord> = starter_records().values().filter(|r| starter_matches(r, input, publisher_id)).collect();
    let starter_ids: Vec<String> = starters.iter().map(|s| s.id.clone()).collect();
    let listed_db_ids: HashSet<String> = if starter_ids.is_empty() { HashSet::new() } else {
        client.query(sql::FIND_LISTED_RESOURCE_IDS_SQL, &[&starter_ids]).await.map_err(map_market_pg_error)?
            .into_iter().filter_map(|r| r.try_get::<_, String>(0).ok().map(|id| id.to_ascii_lowercase())).collect()
    };
    let starter_metrics = load_starter_metrics_client(client, &starters, &sort, &policy).await?;
    let fetch_window = limit + starters.len();
    let (query_sql, sb) = build_catalog_query(false, publisher_id, input, &sort, cursor.as_ref(), &policy, fetch_window);
    let refs = sb.refs();
    let rows = client.query(&query_sql, &refs).await.map_err(map_market_pg_error)?;
    let db_has_more = rows.len() > fetch_window;
    let mut candidates = Vec::with_capacity(rows.len() + starters.len());
    for row in rows {
        let base = decode_resource_base(&row)?;
        let rel: i64 = row.try_get(9).map_err(decode_err)?;
        let raw_sv: i64 = row.try_get(10).map_err(decode_err)?;
        let sv = is_catalog_sort(&sort).then_some(raw_sv.max(0) as u64);
        let name = base.manifest.get("name").and_then(Value::as_str).unwrap_or("").to_string();
        let ts_ms = parse_iso8601_ms(&base.created_at).unwrap_or(0).max(0) as u64;
        let id = base.id.clone();
        let record = project_db_record(base, viewer_id, sv.map(|v| catalog_summary_json(&sort, v)))?;
        let id_lower = id.to_ascii_lowercase();
        candidates.push(MergedCandidate { record, name, created_at_ms: ts_ms, id, id_lower, relevance_score: rel, sort_value: sv });
    }
    for s in starters {
        if listed_db_ids.contains(&s.id.to_ascii_lowercase()) { continue; }
        let sv = is_catalog_sort(&sort).then(|| *starter_metrics.get(&s.id).unwrap_or(&0));
        let rel = if sort == "relevance" { starter_relevance(s, input.search.as_deref().unwrap_or("")) } else { 0 };
        candidates.push(MergedCandidate { record: project_starter_record(s, viewer_id, sv.map(|v| catalog_summary_json(&sort, v))), name: s.name.clone(), created_at_ms: s.created_at_ms, id: s.id.clone(), id_lower: s.id.to_ascii_lowercase(), relevance_score: rel, sort_value: sv });
    }
    candidates.retain(|c| is_after_cursor(c, cursor.as_ref()));
    candidates.sort_by(|a, b| cmp_candidates(a, b, &sort));
    let has_more = candidates.len() > limit || db_has_more;
    let page: Vec<MergedCandidate> = candidates.into_iter().take(limit).collect();
    let next_cursor = if has_more { page.last().map(|c| encode_list_cursor(&c.name, c.created_at_ms, &c.id, c.relevance_score, c.sort_value, &sort, &qhash)) } else { None };
    Ok(json!({ "items": page.into_iter().map(|c| c.record).collect::<Vec<_>>(), "limit": limit, "hasMore": has_more, "nextCursor": next_cursor }))
}

/// 1. `GET /creator/marketplace/resources` — 공개 카탈로그 목록 (비잠금 읽기 + 스타터 병합).
pub fn list_public_resources(pool: &PgRwPool, input: &CatalogListInput, viewer_id: Option<&str>) -> Result<Value, PgRwError> {
    let (input, viewer) = (input.clone(), viewer_id.map(str::to_string));
    pool.with_query_client(move |client| Box::pin(async move { list_public_inner(&client, &input, None, viewer.as_deref()).await }))
}

/// 2. `GET /creator/marketplace/resources/mine` — 내 공개 패키지 목록 (비잠금 읽기).
pub fn list_mine_resources(pool: &PgRwPool, actor_id: &str, input: &CatalogListInput) -> Result<Value, PgRwError> {
    let (actor, input) = (actor_id.to_string(), input.clone());
    pool.with_query_client(move |client| Box::pin(async move {
        let uid = require_active_actor(&client, &actor).await?;
        list_public_inner(&client, &input, Some(&uid), Some(&uid)).await
    }))
}

/// 3. `GET /creator/marketplace/resources/mine/heads` — 내 패키지 최신 헤드(내림·숨김 포함, 비잠금).
pub fn list_owned_heads(pool: &PgRwPool, actor_id: &str, input: &CatalogListInput) -> Result<Value, PgRwError> {
    let (actor, input) = (actor_id.to_string(), input.clone());
    pool.with_query_client(move |client| Box::pin(async move {
        let uid = require_active_actor(&client, &actor).await?;
        let (limit, sort) = validate_list_input(&input)?;
        let policy = if is_catalog_sort(&sort) { load_price_policy_client(&client).await? } else { CatalogPricePolicy { operation_mode: "free", default_market_price_krw: 0 } };
        let policy_key = is_price_sort(&sort).then(|| policy.policy_key_json());
        let qhash = cursor_query_hash("owned-heads", &sort, Some(&uid), &input, policy_key.as_deref());
        let cursor = decode_list_cursor(input.cursor.as_deref(), &sort, &qhash)?;
        let (query_sql, sb) = build_catalog_query(true, Some(&uid), &input, &sort, cursor.as_ref(), &policy, limit);
        let refs = sb.refs();
        let rows = client.query(&query_sql, &refs).await.map_err(map_market_pg_error)?;
        let has_more = rows.len() > limit;
        let (mut items, mut last) = (Vec::with_capacity(limit), None);
        for row in rows.into_iter().take(limit) {
            let (val, name, ts_ms, id, rel, sv) = decode_owned_release_row(&row, 11, Some(&sort))?;
            last = Some((name, ts_ms, id, rel, sv));
            items.push(val);
        }
        let next_cursor = if has_more { last.map(|(n, ts, id, rel, sv)| encode_list_cursor(&n, ts, &id, rel, sv, &sort, &qhash)) } else { None };
        Ok(json!({ "items": items, "limit": limit, "hasMore": has_more, "nextCursor": next_cursor }))
    }))
}

/// 4. `GET /creator/marketplace/resources/:id` — 공개 단건 상세 (스타터 폴백, 숨김·내림 부활 방지).
pub fn get_resource_by_id(pool: &PgRwPool, id: &str, viewer_id: Option<&str>) -> Result<Option<Value>, PgRwError> {
    let (rid, viewer) = (id.trim().to_string(), viewer_id.map(str::to_string));
    pool.with_query_client(move |client| Box::pin(async move {
        if let Some(row) = client.query_opt(sql::FIND_RESOURCE_BY_ID_SQL, &[&rid]).await.map_err(map_market_pg_error)? {
            let base = decode_resource_base(&row)?;
            return project_db_record(base, viewer.as_deref(), None).map(Some);
        }
        if let Some(starter) = starter_records().get(&rid) {
            if client.query_opt(sql::FIND_RESOURCE_IDENTITY_BY_ID_SQL, &[&rid]).await.map_err(map_market_pg_error)?.is_none() && starter.delisted_at_ms.is_none() {
                return Ok(Some(project_starter_record(starter, viewer.as_deref(), None)));
            }
        }
        Ok(None)
    }))
}

/// 5. `GET /creator/marketplace/resources/identity/:id` — 단일 쿼리 최소 식별자·가용성 조회.
pub fn get_resource_identity(pool: &PgRwPool, id: &str) -> Result<Option<Value>, PgRwError> {
    let rid = id.trim().to_string();
    pool.with_query_client(move |client| Box::pin(async move {
        if let Some(row) = client.query_opt(sql::FIND_RESOURCE_IDENTITY_BY_ID_SQL, &[&rid]).await.map_err(map_market_pg_error)? {
            let release_delisted: bool = row.try_get(4).map_err(decode_err)?;
            let head_delisted: Option<bool> = row.try_get(5).map_err(decode_err)?;
            let pkg_state: String = row.try_get(6).map_err(decode_err)?;
            let pub_status: Option<String> = row.try_get(7).map_err(decode_err)?;
            let availability = if pkg_state == "hidden" { "moderator-hidden" }
                else if pub_status.as_deref() != Some("active") { "publisher-unavailable" }
                else if !release_delisted && head_delisted == Some(false) { "listed" }
                else { "owner-delisted" };
            return Ok(Some(json!({
                "id": row.try_get::<_, String>(0).map_err(decode_err)?,
                "publisherId": row.try_get::<_, String>(1).map_err(decode_err)?,
                "packageId": row.try_get::<_, String>(2).map_err(decode_err)?,
                "kind": row.try_get::<_, String>(3).map_err(decode_err)?,
                "availability": availability,
            })));
        }
        Ok(starter_records().get(&rid).map(|s| json!({ "id": s.id, "publisherId": s.publisher_id, "packageId": s.package_id, "kind": s.kind, "availability": "listed" })))
    }))
}

/// 6. `GET /creator/marketplace/resources/history/:id` — 공개 릴리스 이력 (`releaseOrdinal` 키셋).
pub fn get_public_history(pool: &PgRwPool, id: &str, limit: usize, cursor: Option<i32>) -> Result<Option<Value>, PgRwError> {
    let (rid, lim) = (id.trim().to_string(), parse_limit_clamped(Some(limit), MAX_PAGE_SIZE, MAX_PAGE_SIZE));
    if cursor.is_some_and(|c| !(1..=MAX_RELEASE_ORDINAL).contains(&c)) { return Err(PgRwError::BadRequest("cursor 범위를 벗어났어요.".into())); }
    pool.with_query_client(move |client| Box::pin(async move {
        let Some(anchor) = client.query_opt(sql::FIND_HISTORY_ANCHOR_SQL, &[&rid]).await.map_err(map_market_pg_error)? else {
            if let Some(s) = starter_records().get(&rid) {
                if client.query_opt(sql::FIND_RESOURCE_IDENTITY_BY_ID_SQL, &[&rid]).await.map_err(map_market_pg_error)?.is_none() && s.delisted_at_ms.is_none() {
                    let mut item = json!({ "id": s.id, "releaseOrdinal": 1, "name": s.name, "resourceVersion": s.resource_version, "minimumStudioVersion": s.minimum_studio_version, "manifestHash": s.manifest_hash, "createdAt": format_iso8601_utc(s.created_at_ms), "selected": true });
                    if let Some(n) = s.manifest.get("releaseNotes").and_then(Value::as_str) { item["releaseNotes"] = json!(n); }
                    return Ok(Some(json!({ "packageId": s.package_id, "anchor": { "id": s.id, "resourceVersion": s.resource_version, "listed": true }, "items": [item], "limit": lim, "hasMore": false, "nextCursor": null })));
                }
            }
            return Ok(None);
        };
        let (anchor_id, pub_id, pkg_id, anchor_ver, anchor_listed): (String, String, String, String, bool) = (
            anchor.try_get(0).map_err(decode_err)?, anchor.try_get(1).map_err(decode_err)?,
            anchor.try_get(2).map_err(decode_err)?, anchor.try_get(3).map_err(decode_err)?,
            anchor.try_get(5).map_err(decode_err)?,
        );
        let fetch = (lim + 1) as i32;
        let rows = client.query(sql::LIST_PUBLIC_HISTORY_SQL, &[&pub_id, &pkg_id, &cursor, &fetch]).await.map_err(map_market_pg_error)?;
        let has_more = rows.len() > lim;
        let (mut items, mut last_ord) = (Vec::with_capacity(lim), None);
        for row in rows.into_iter().take(lim) {
            let id: String = row.try_get(0).map_err(decode_err)?;
            let ord: i32 = row.try_get(1).map_err(decode_err)?;
            let mut obj = json!({
                "id": id, "releaseOrdinal": ord,
                "name": row.try_get::<_, String>(2).map_err(decode_err)?,
                "resourceVersion": row.try_get::<_, String>(3).map_err(decode_err)?,
                "minimumStudioVersion": row.try_get::<_, String>(4).map_err(decode_err)?,
                "manifestHash": row.try_get::<_, String>(6).map_err(decode_err)?,
                "createdAt": row.try_get::<_, String>(7).map_err(decode_err)?,
                "selected": id == anchor_id,
            });
            if let Some(n) = row.try_get::<_, Option<String>>(5).map_err(decode_err)? { obj["releaseNotes"] = json!(n); }
            last_ord = Some(ord);
            items.push(obj);
        }
        Ok(Some(json!({ "packageId": pkg_id, "anchor": { "id": anchor_id, "resourceVersion": anchor_ver, "listed": anchor_listed }, "items": items, "limit": lim, "hasMore": has_more, "nextCursor": if has_more { last_ord } else { None } })))
    }))
}

/// 7. `GET /creator/marketplace/resources/mine/history` — 내 패키지 전체 릴리스 이력 (비잠금).
pub fn list_owned_history(pool: &PgRwPool, actor_id: &str, package_id: &str, limit: usize, cursor: Option<i32>) -> Result<Option<Value>, PgRwError> {
    let (actor, pkg) = (actor_id.to_string(), package_id.trim().to_string());
    if !is_valid_package_id(&pkg) { return Err(PgRwError::BadRequest("packageId가 올바르지 않아요.".into())); }
    if cursor.is_some_and(|c| !(1..=MAX_RELEASE_ORDINAL).contains(&c)) { return Err(PgRwError::BadRequest("cursor 범위를 벗어났어요.".into())); }
    let lim = parse_limit_clamped(Some(limit), MAX_PAGE_SIZE, MAX_PAGE_SIZE);
    pool.with_query_client(move |client| Box::pin(async move {
        let uid = require_active_actor(&client, &actor).await?;
        if client.query_opt(sql::FIND_OWNED_PACKAGE_HEAD_SQL, &[&uid, &pkg]).await.map_err(map_market_pg_error)?.is_none() { return Ok(None); }
        let fetch = (lim + 1) as i32;
        let rows = client.query(sql::LIST_OWNED_PACKAGE_HISTORY_SQL, &[&uid, &pkg, &cursor, &fetch]).await.map_err(map_market_pg_error)?;
        let has_more = rows.len() > lim;
        let (mut items, mut last_ord) = (Vec::with_capacity(lim), None);
        for row in rows.into_iter().take(lim) {
            let ord: i32 = row.try_get(9).map_err(decode_err)?;
            let (val, _, _, _, _, _) = decode_owned_release_row(&row, 9, None)?;
            last_ord = Some(ord);
            items.push(val);
        }
        Ok(Some(json!({ "packageId": pkg, "items": items, "limit": lim, "hasMore": has_more, "nextCursor": if has_more { last_ord } else { None } })))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::creator_marketplace::{assert_lock_free_read_sql, assert_no_runtime_ddl, assert_sequential_placeholders};

    #[test]
    fn catalog_sql_is_lock_free_sequential_and_enforces_0170_license_parity() {
        let input = CatalogListInput { license: Some("toonstudio-standard".into()), search: Some("G펜 -중복".into()), kind: Some("3d-asset".into()), ..Default::default() };
        let policy = CatalogPricePolicy { operation_mode: "paid", default_market_price_krw: 4_900 };
        let (q, sb) = build_catalog_query(false, None, &input, "relevance", None, &policy, 20);
        assert_no_runtime_ddl(&q);
        assert_lock_free_read_sql(&q);
        assert_sequential_placeholders(&q, sb.params.len());
        assert!(!q.contains("\\\n"));
        assert!(q.contains(r#"r."license" IN ($4::text, $5::text)"#) || q.contains(r#"r."license" IN ("#));
        assert!(sb.params.iter().any(|p| matches!(p, SqlParam::Text(s) if s == "toonstudio-standard")));
        assert!(sb.params.iter().any(|p| matches!(p, SqlParam::Text(s) if s == "toonspectrum-standard")));
        assert!(q.contains(r#"m."state" = 'active'"#) && q.contains(r#"r."delistedAt" IS NULL"#));
    }

    #[test]
    fn relevance_sort_requires_search_and_license_filter_is_symmetric() {
        assert!(matches!(validate_list_input(&CatalogListInput { sort: Some("relevance".into()), ..Default::default() }), Err(PgRwError::BadRequest(m)) if m.contains("creator_marketplace_relevance_requires_search")));
        let q_studio = build_catalog_query(false, None, &CatalogListInput { license: Some("toonstudio-standard".into()), ..Default::default() }, "newest", None, &CatalogPricePolicy { operation_mode: "free", default_market_price_krw: 0 }, 20);
        let q_spec = build_catalog_query(false, None, &CatalogListInput { license: Some("toonspectrum-standard".into()), ..Default::default() }, "newest", None, &CatalogPricePolicy { operation_mode: "free", default_market_price_krw: 0 }, 20);
        assert_eq!(q_studio.0, q_spec.0);
    }
}
