//! `me` 확장 자료실(`GET/PUT /api/me/canon-characters`, `GET/PUT /api/me/comic-world`) 핸들러 및 검증.

use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};

use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::me as pg_me;
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::routes::me::{map_pg_rw_error, private_no_store_err};
use crate::routes::me_validation::is_valid_base64;
use crate::security_middleware::{ApiError, RequestContext};
use crate::storage::CoreStorage;
use crate::storage_types::StorageError;

const CANON_DOCUMENT_MAX_BYTES: usize = 8 * 1024 * 1024;
const CANON_REFERENCE_MAX_CHARS: usize = 2 * 1024 * 1024;
const CANON_SHEETS_MAX: usize = 1000;
const CANON_USAGE_MAX: usize = 200;
const COMIC_WORLD_PLACES_MAX: usize = 64;
const COMIC_WORLD_RULES_MAX: usize = 32;

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = crate::routes::native_dispatch::collapsed_lower_path(&req.normalized_lower_path);
    match (&req.method, path.as_ref()) {
        (HttpMethod::Get | HttpMethod::Head, "/api/me/canon-characters") => {
            get_canon(ctx, storage).map(Some)
        }
        (HttpMethod::Put, "/api/me/canon-characters") => put_canon(req, ctx, storage).map(Some),
        (HttpMethod::Get | HttpMethod::Head, "/api/me/comic-world") => {
            get_comic_world(ctx, storage).map(Some)
        }
        (HttpMethod::Put, "/api/me/comic-world") => put_comic_world(req, ctx, storage).map(Some),
        _ => Ok(None),
    }
    .map_err(private_no_store_err)
}

pub fn handle_pg17(
    req: &HttpRequest,
    ctx: &RequestContext,
    pool: &PgRwPool,
) -> Result<Option<HttpResponse>, ApiError> {
    let path = crate::routes::native_dispatch::collapsed_lower_path(&req.normalized_lower_path);
    match (&req.method, path.as_ref()) {
        (HttpMethod::Get | HttpMethod::Head, "/api/me/canon-characters") => {
            get_canon_pg17(ctx, pool).map(Some)
        }
        (HttpMethod::Put, "/api/me/canon-characters") => put_canon_pg17(req, ctx, pool).map(Some),
        (HttpMethod::Get | HttpMethod::Head, "/api/me/comic-world") => {
            get_comic_world_pg17(ctx, pool).map(Some)
        }
        (HttpMethod::Put, "/api/me/comic-world") => put_comic_world_pg17(req, ctx, pool).map(Some),
        _ => Ok(None),
    }
    .map_err(private_no_store_err)
}

fn private_no_store(status: u16, body: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, body);
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}
fn require_canon_owner<'a>(ctx: &'a RequestContext, msg: &str) -> Result<&'a str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.trim())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| private_no_store_err(ApiError::unauthorized(None, msg)))
}

fn map_storage_error(err: StorageError) -> ApiError {
    let mapped = match err {
        StorageError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(&code, &message, details),
        StorageError::BadRequest(m) => ApiError::bad_request(&m),
        StorageError::Forbidden(m) => ApiError::forbidden(&m),
        other => ApiError::new(500, json!({ "error": other.to_string() })),
    };
    private_no_store_err(mapped)
}

const INVALID_WORLD_MSG: &str =
    "세계관 자료실의 형식·권리 설정·이미지 크기를 확인해 주세요. 임시 blob 주소는 동기화할 수 없어요.";

fn bad_canon_error() -> ApiError {
    private_no_store_err(ApiError::new(
        400,
        json!({
            "statusCode": 400,
            "error": "Bad Request",
            "code": "invalid_canon_document",
            "message": "캐릭터 자료실 형식이나 이미지 크기를 확인해 주세요. 임시 blob 주소는 동기화할 수 없어요."
        }),
    ))
}

fn bad_world_error(message: &str) -> ApiError {
    private_no_store_err(ApiError::new(
        400,
        json!({
            "statusCode": 400,
            "error": "Bad Request",
            "code": "invalid_world_document",
            "message": message
        }),
    ))
}

fn map_world_pg_rw_error(err: PgRwError) -> ApiError {
    match err {
        PgRwError::BadRequest(msg) => bad_world_error(&msg),
        other => map_pg_rw_error(other),
    }
}

fn parse_canon_put_body(req: &HttpRequest, owner: &str) -> Result<(i64, Value), ApiError> {
    let body: Value = serde_json::from_slice(&req.body).map_err(|_| bad_canon_error())?;
    let obj = body.as_object().ok_or_else(bad_canon_error)?;
    if obj.len() != 3 {
        return Err(bad_canon_error());
    }
    let expected_owner = obj
        .get("expectedOwnerId")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty() && s.len() <= 160)
        .ok_or_else(bad_canon_error)?;
    let base_rev = obj
        .get("baseRevision")
        .and_then(Value::as_i64)
        .filter(|r| (0..=2_147_483_646).contains(r))
        .ok_or_else(bad_canon_error)?;
    let doc = validate_canon_document(obj.get("document").unwrap_or(&Value::Null))
        .map_err(|_| bad_canon_error())?;
    if expected_owner != owner {
        return Err(private_no_store_err(ApiError::new(
            403,
            json!({
                "statusCode": 403,
                "error": "Forbidden",
                "code": "canon_owner_changed",
                "message": "로그인 계정이 변경됐어요. 자료실을 다시 열어 주세요."
            }),
        )));
    }
    Ok((base_rev, doc))
}

fn parse_world_put_body(req: &HttpRequest, owner: &str) -> Result<(i64, Value), ApiError> {
    let bad_world = || bad_world_error(INVALID_WORLD_MSG);
    let body: Value = serde_json::from_slice(&req.body).map_err(|_| bad_world())?;
    let obj = body.as_object().ok_or_else(bad_world)?;
    if obj.len() != 3 {
        return Err(bad_world());
    }
    let expected_owner = obj
        .get("expectedOwnerId")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty() && s.len() <= 160)
        .ok_or_else(bad_world)?;
    let base_rev = obj
        .get("baseRevision")
        .and_then(Value::as_i64)
        .filter(|r| (0..=2_147_483_646).contains(r))
        .ok_or_else(bad_world)?;
    let doc = validate_world_document(obj.get("document").unwrap_or(&Value::Null))
        .map_err(|_| bad_world())?;
    if expected_owner != owner {
        return Err(private_no_store_err(ApiError::new(
            403,
            json!({
                "statusCode": 403,
                "error": "Forbidden",
                "code": "world_owner_changed",
                "message": "로그인 계정이 변경됐어요. 자료실을 다시 열어 주세요."
            }),
        )));
    }
    Ok((base_rev, doc))
}

fn get_canon(ctx: &RequestContext, storage: &dyn CoreStorage) -> Result<HttpResponse, ApiError> {
    let owner = require_canon_owner(ctx, "로그인하면 캐릭터 자료실을 동기화할 수 있어요.")?;
    let snap = storage
        .get_canon_characters(owner)
        .map_err(map_storage_error)?;
    Ok(private_no_store(200, &json!(snap)))
}

fn get_canon_pg17(ctx: &RequestContext, pool: &PgRwPool) -> Result<HttpResponse, ApiError> {
    let owner = require_canon_owner(ctx, "로그인하면 캐릭터 자료실을 동기화할 수 있어요.")?;
    let snap = pg_me::get_canon_characters(pool, owner).map_err(map_pg_rw_error)?;
    Ok(private_no_store(200, &json!(snap)))
}

fn put_canon(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let owner = require_canon_owner(ctx, "로그인하면 캐릭터 자료실을 동기화할 수 있어요.")?;
    let (base_rev, doc) = parse_canon_put_body(req, owner)?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let saved = storage
        .save_canon_characters(owner, base_rev, doc, &now_iso)
        .map_err(map_storage_error)?;
    Ok(private_no_store(200, &json!(saved)))
}

fn put_canon_pg17(
    req: &HttpRequest,
    ctx: &RequestContext,
    pool: &PgRwPool,
) -> Result<HttpResponse, ApiError> {
    let owner = require_canon_owner(ctx, "로그인하면 캐릭터 자료실을 동기화할 수 있어요.")?;
    let (base_rev, doc) = parse_canon_put_body(req, owner)?;
    let saved = pg_me::put_canon_characters(pool, owner, base_rev, doc).map_err(map_pg_rw_error)?;
    Ok(private_no_store(200, &json!(saved)))
}

fn get_comic_world(
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let owner = require_canon_owner(ctx, "로그인하면 세계관 자료실을 동기화할 수 있어요.")?;
    let snap = storage.get_comic_world(owner).map_err(map_storage_error)?;
    Ok(private_no_store(200, &json!(snap)))
}

fn get_comic_world_pg17(ctx: &RequestContext, pool: &PgRwPool) -> Result<HttpResponse, ApiError> {
    let owner = require_canon_owner(ctx, "로그인하면 세계관 자료실을 동기화할 수 있어요.")?;
    let snap = pg_me::get_comic_world(pool, owner).map_err(map_pg_rw_error)?;
    Ok(private_no_store(200, &json!(snap)))
}

fn put_comic_world(
    req: &HttpRequest,
    ctx: &RequestContext,
    storage: &dyn CoreStorage,
) -> Result<HttpResponse, ApiError> {
    let owner = require_canon_owner(ctx, "로그인하면 세계관 자료실을 동기화할 수 있어요.")?;
    let (base_rev, doc) = parse_world_put_body(req, owner)?;
    let now_iso = format_iso8601_utc(unix_timestamp_ms());
    let saved = storage
        .save_comic_world(owner, base_rev, doc, &now_iso)
        .map_err(map_storage_error)?;
    Ok(private_no_store(200, &json!(saved)))
}

fn put_comic_world_pg17(
    req: &HttpRequest,
    ctx: &RequestContext,
    pool: &PgRwPool,
) -> Result<HttpResponse, ApiError> {
    let owner = require_canon_owner(ctx, "로그인하면 세계관 자료실을 동기화할 수 있어요.")?;
    let (base_rev, doc) = parse_world_put_body(req, owner)?;
    let saved =
        pg_me::put_comic_world(pool, owner, base_rev, doc).map_err(map_world_pg_rw_error)?;
    Ok(private_no_store(200, &json!(saved)))
}

fn is_portable_reference(raw: &str) -> bool {
    if raw.starts_with('/') && !raw.starts_with("//") && !raw.contains('\\') {
        return true;
    }
    let lower = raw.to_ascii_lowercase();
    if let Some((hdr, b64)) = lower.split_once(";base64,") {
        if matches!(
            hdr,
            "data:image/apng"
                | "data:image/avif"
                | "data:image/bmp"
                | "data:image/gif"
                | "data:image/jpeg"
                | "data:image/png"
                | "data:image/webp"
        ) {
            let orig_b64 = &raw[hdr.len() + ";base64,".len()..];
            return is_valid_base64(orig_b64) && !b64.is_empty();
        }
        return false;
    }
    if let Some(rest) = lower
        .strip_prefix("https://")
        .or_else(|| lower.strip_prefix("http://"))
    {
        let host = rest.split('/').next().unwrap_or("");
        return !rest.is_empty() && !rest.chars().any(char::is_whitespace) && !host.contains('@');
    }
    false
}

fn non_empty_id(val: Option<&Value>) -> Option<&str> {
    val.and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty() && s.len() <= 160)
}

fn char_bounded_str(val: Option<&Value>, max: usize, require_nonempty: bool) -> Option<&str> {
    let s = val.and_then(Value::as_str)?;
    if s.chars().count() > max || (require_nonempty && s.trim().is_empty()) {
        return None;
    }
    Some(s)
}

fn is_portable_guide_text(s: &str, max: usize) -> bool {
    s.chars().count() <= max && !s.chars().any(|c| c == '\0')
}

fn validate_canon_document(doc: &Value) -> Result<Value, ()> {
    let obj = doc.as_object().ok_or(())?;
    if obj.len() != 3 || obj.get("version").and_then(Value::as_i64) != Some(1) {
        return Err(());
    }
    let sheets = obj.get("sheets").and_then(Value::as_array).ok_or(())?;
    let usage = obj.get("usage").and_then(Value::as_array).ok_or(())?;
    if sheets.len() > CANON_SHEETS_MAX || usage.len() > CANON_USAGE_MAX {
        return Err(());
    }
    let mut sheet_ids = HashSet::new();
    for s in sheets {
        let sobj = s.as_object().ok_or(())?;
        let allowed = [
            "id",
            "name",
            "appearance",
            "outfit",
            "tags",
            "referenceImage",
            "referenceSource",
            "referenceLabel",
            "writingGuide",
            "createdAt",
            "updatedAt",
        ];
        if sobj.keys().any(|k| !allowed.contains(&k.as_str())) {
            return Err(());
        }
        let sid = non_empty_id(sobj.get("id")).ok_or(())?;
        if !sheet_ids.insert(sid.to_string()) {
            return Err(());
        }
        char_bounded_str(sobj.get("name"), 40, true).ok_or(())?;
        char_bounded_str(sobj.get("appearance"), 800, true).ok_or(())?;
        char_bounded_str(sobj.get("outfit"), 400, false).ok_or(())?;
        let tags = sobj.get("tags").and_then(Value::as_array).ok_or(())?;
        if tags.len() > 12
            || tags
                .iter()
                .any(|t| char_bounded_str(Some(t), 24, false).is_none())
        {
            return Err(());
        }
        match sobj.get("referenceImage") {
            Some(Value::Null) => {}
            Some(Value::String(r))
                if r.chars().count() <= CANON_REFERENCE_MAX_CHARS && is_portable_reference(r) => {}
            _ => return Err(()),
        }
        match sobj.get("referenceSource") {
            Some(Value::Null) => {}
            Some(Value::String(rs))
                if matches!(rs.as_str(), "upload" | "avatar" | "shaper" | "url") => {}
            _ => return Err(()),
        }
        match sobj.get("referenceLabel") {
            Some(Value::Null) => {}
            Some(v) if char_bounded_str(Some(v), 60, false).is_some() => {}
            _ => return Err(()),
        }
        if let Some(wg) = sobj.get("writingGuide") {
            let wobj = wg.as_object().ok_or(())?;
            if wobj.len() != 6 {
                return Err(());
            }
            let src_id = non_empty_id(wobj.get("sourceId"))
                .filter(|s| !s.contains('\0'))
                .ok_or(())?;
            let _ = src_id;
            let lbl = wobj
                .get("label")
                .and_then(Value::as_str)
                .filter(|s| is_portable_guide_text(s, 120) && !s.trim().is_empty())
                .ok_or(())?;
            let _ = lbl;
            for k in ["speechEndings", "sampleLines", "forbiddenLines"] {
                let arr = wobj.get(k).and_then(Value::as_array).ok_or(())?;
                if arr.len() > 8
                    || arr
                        .iter()
                        .any(|x| x.as_str().is_none_or(|t| !is_portable_guide_text(t, 1000)))
                {
                    return Err(());
                }
            }
            wobj.get("visualDirection")
                .and_then(Value::as_str)
                .filter(|s| is_portable_guide_text(s, 1000))
                .ok_or(())?;
        }
        for ts_k in ["createdAt", "updatedAt"] {
            let ts = sobj.get(ts_k).and_then(Value::as_str).ok_or(())?;
            if parse_iso8601_ms(ts).is_none() {
                return Err(());
            }
        }
    }
    let mut usage_ids = HashSet::new();
    for u in usage {
        let uobj = u.as_object().ok_or(())?;
        if uobj.len() != 7 {
            return Err(());
        }
        let uid = non_empty_id(uobj.get("id")).ok_or(())?;
        if !usage_ids.insert(uid.to_string()) {
            return Err(());
        }
        let cid = non_empty_id(uobj.get("characterId")).ok_or(())?;
        if !sheet_ids.contains(cid) {
            return Err(());
        }
        uobj.get("sessionId")
            .and_then(Value::as_str)
            .filter(|s| s.chars().count() <= 160)
            .ok_or(())?;
        char_bounded_str(uobj.get("sessionLabel"), 500, false).ok_or(())?;
        uobj.get("panelIndex")
            .and_then(Value::as_i64)
            .filter(|n| (0..=100_000).contains(n))
            .ok_or(())?;
        char_bounded_str(uobj.get("panelSummary"), 10_000, false).ok_or(())?;
        let ts = uobj.get("injectedAt").and_then(Value::as_str).ok_or(())?;
        if parse_iso8601_ms(ts).is_none() {
            return Err(());
        }
    }
    let bytes = serde_json::to_vec(doc)
        .map(|v| v.len())
        .unwrap_or(usize::MAX);
    if bytes > CANON_DOCUMENT_MAX_BYTES {
        return Err(());
    }
    Ok(doc.clone())
}
fn validate_world_document(doc: &Value) -> Result<Value, ()> {
    let obj = doc.as_object().ok_or(())?;
    if obj.len() != 3 || obj.get("version").and_then(Value::as_i64) != Some(1) {
        return Err(());
    }
    let places = obj.get("places").and_then(Value::as_array).ok_or(())?;
    let rules = obj.get("rules").and_then(Value::as_array).ok_or(())?;
    if places.len() > COMIC_WORLD_PLACES_MAX || rules.len() > COMIC_WORLD_RULES_MAX {
        return Err(());
    }
    let mut place_ids = HashSet::new();
    let mut inst_ids = HashSet::new();
    let mut out_places = Vec::with_capacity(places.len());
    for p in places {
        let pobj = p.as_object().ok_or(())?;
        let allowed = [
            "id",
            "instanceId",
            "name",
            "aliases",
            "description",
            "visualAnchors",
            "referenceImage",
            "rightsStatus",
            "canSendToExternalProvider",
            "active",
            "locked",
            "revision",
            "createdAt",
            "updatedAt",
        ];
        if pobj.keys().any(|k| !allowed.contains(&k.as_str())) {
            return Err(());
        }
        let pid = non_empty_id(pobj.get("id")).ok_or(())?;
        let iid = non_empty_id(pobj.get("instanceId")).ok_or(())?;
        if !place_ids.insert(pid.to_string()) || !inst_ids.insert(iid.to_string()) {
            return Err(());
        }
        let name = char_bounded_str(pobj.get("name"), 80, true).ok_or(())?;
        let desc = char_bounded_str(pobj.get("description"), 4000, false).ok_or(())?;
        let aliases_arr = pobj.get("aliases").and_then(Value::as_array);
        let mut alias_seen = HashSet::new();
        let mut clean_aliases = Vec::new();
        if let Some(arr) = aliases_arr {
            if arr.len() > 8 {
                return Err(());
            }
            for a in arr {
                let s = char_bounded_str(Some(a), 80, true).ok_or(())?;
                let norm = s.trim().to_ascii_lowercase();
                if !alias_seen.insert(norm) {
                    return Err(());
                }
                clean_aliases.push(Value::String(s.to_string()));
            }
        }
        let mut clean_anchors = Vec::new();
        if let Some(arr) = pobj.get("visualAnchors").and_then(Value::as_array) {
            if arr.len() > 16 {
                return Err(());
            }
            for v in arr {
                let s = char_bounded_str(Some(v), 160, true).ok_or(())?;
                clean_anchors.push(Value::String(s.to_string()));
            }
        }
        let ref_img = match pobj.get("referenceImage") {
            None | Some(Value::Null) => Value::Null,
            Some(Value::String(r))
                if r.chars().count() <= CANON_REFERENCE_MAX_CHARS && is_portable_reference(r) =>
            {
                Value::String(r.clone())
            }
            _ => return Err(()),
        };
        let rights = pobj
            .get("rightsStatus")
            .and_then(Value::as_str)
            .filter(|s| matches!(*s, "allowed" | "review_required" | "blocked"))
            .ok_or(())?;
        let can_send = pobj
            .get("canSendToExternalProvider")
            .and_then(Value::as_bool)
            .ok_or(())?;
        if rights != "allowed" && can_send {
            return Err(());
        }
        let active = pobj.get("active").and_then(Value::as_bool).unwrap_or(true);
        let locked = pobj.get("locked").and_then(Value::as_bool).unwrap_or(false);
        let rev = pobj
            .get("revision")
            .and_then(Value::as_i64)
            .filter(|r| (1..=2_147_483_647).contains(r))
            .ok_or(())?;
        let created = pobj
            .get("createdAt")
            .and_then(Value::as_str)
            .filter(|t| parse_iso8601_ms(t).is_some())
            .ok_or(())?;
        let updated = pobj
            .get("updatedAt")
            .and_then(Value::as_str)
            .filter(|t| parse_iso8601_ms(t).is_some())
            .ok_or(())?;
        out_places.push(json!({
            "id": pid, "instanceId": iid, "name": name, "aliases": clean_aliases,
            "description": desc, "visualAnchors": clean_anchors, "referenceImage": ref_img,
            "rightsStatus": rights, "canSendToExternalProvider": can_send,
            "active": active, "locked": locked, "revision": rev,
            "createdAt": created, "updatedAt": updated,
        }));
    }
    let mut rule_ids = HashSet::new();
    let mut out_rules = Vec::with_capacity(rules.len());
    for r in rules {
        let robj = r.as_object().ok_or(())?;
        if robj
            .keys()
            .any(|k| !matches!(k.as_str(), "id" | "text" | "active"))
        {
            return Err(());
        }
        let rid = non_empty_id(robj.get("id")).ok_or(())?;
        if !rule_ids.insert(rid.to_string()) {
            return Err(());
        }
        let rtext = char_bounded_str(robj.get("text"), 1000, true).ok_or(())?;
        let active = robj.get("active").and_then(Value::as_bool).unwrap_or(true);
        out_rules.push(json!({ "id": rid, "text": rtext, "active": active }));
    }
    let normalized = json!({ "version": 1, "places": out_places, "rules": out_rules });
    let bytes = serde_json::to_vec(&normalized)
        .map(|v| v.len())
        .unwrap_or(usize::MAX);
    if bytes > CANON_DOCUMENT_MAX_BYTES {
        return Err(());
    }
    Ok(normalized)
}

fn place_content_key(place: &Value) -> String {
    let Some(obj) = place.as_object() else {
        return String::new();
    };
    let mut stripped = Map::new();
    for (k, v) in obj {
        if !matches!(
            k.as_str(),
            "instanceId" | "revision" | "createdAt" | "updatedAt"
        ) {
            stripped.insert(k.clone(), v.clone());
        }
    }
    serde_json::to_string(&Value::Object(stripped)).unwrap_or_default()
}

pub(crate) fn normalize_comic_world_document(
    requested: &Value,
    previous: &Value,
    now_iso: &str,
) -> Result<Value, StorageError> {
    let empty = vec![];
    let prev_places = previous
        .get("places")
        .and_then(Value::as_array)
        .unwrap_or(&empty);
    let prev_map: HashMap<&str, &Value> = prev_places
        .iter()
        .filter_map(|p| p.get("id").and_then(Value::as_str).map(|id| (id, p)))
        .collect();
    let req_places = requested
        .get("places")
        .and_then(Value::as_array)
        .unwrap_or(&empty);
    let mut normalized_places = Vec::with_capacity(req_places.len());
    for place in req_places {
        let mut obj = place.as_object().cloned().unwrap_or_default();
        let pid = obj.get("id").and_then(Value::as_str).unwrap_or("");
        if let Some(prior) = prev_map.get(pid) {
            let changed = place_content_key(place) != place_content_key(prior);
            let prev_rev = prior.get("revision").and_then(Value::as_i64).unwrap_or(1);
            if changed && prev_rev >= 2_147_483_647 {
                return Err(StorageError::BadRequest(
                    "장소 버전 상한을 넘겨 저장할 수 없어요.".into(),
                ));
            }
            obj.insert(
                "instanceId".into(),
                prior
                    .get("instanceId")
                    .cloned()
                    .unwrap_or_else(|| json!(random_uuid_v4())),
            );
            obj.insert(
                "createdAt".into(),
                prior
                    .get("createdAt")
                    .cloned()
                    .unwrap_or_else(|| json!(now_iso)),
            );
            obj.insert(
                "revision".into(),
                json!(prev_rev + if changed { 1 } else { 0 }),
            );
            obj.insert(
                "updatedAt".into(),
                if changed {
                    json!(now_iso)
                } else {
                    prior
                        .get("updatedAt")
                        .cloned()
                        .unwrap_or_else(|| json!(now_iso))
                },
            );
        } else {
            obj.insert("instanceId".into(), json!(random_uuid_v4()));
            obj.insert("revision".into(), json!(1));
            obj.insert("createdAt".into(), json!(now_iso));
            obj.insert("updatedAt".into(), json!(now_iso));
        }
        normalized_places.push(Value::Object(obj));
    }
    let candidate = json!({
        "version": 1,
        "places": normalized_places,
        "rules": requested.get("rules").cloned().unwrap_or_else(|| json!([])),
    });
    let bytes = serde_json::to_vec(&candidate)
        .map(|v| v.len())
        .unwrap_or(usize::MAX);
    if bytes > CANON_DOCUMENT_MAX_BYTES {
        return Err(StorageError::BadRequest(
            "서버 기준을 반영한 자료실의 형식이나 크기를 확인해 주세요.".into(),
        ));
    }
    Ok(candidate)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn world_pg_rw_error_maps_bad_request_and_revision_conflict_contract() {
        let bad = map_world_pg_rw_error(PgRwError::BadRequest(
            "장소 버전 상한을 넘겨 저장할 수 없어요.".into(),
        ));
        assert_eq!(bad.status, 400);
        assert_eq!(bad.body["code"], "invalid_world_document");
        assert_eq!(bad.body["message"], "장소 버전 상한을 넘겨 저장할 수 없어요.");
        assert!(bad.headers.iter().any(|(k, v)| {
            k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"
        }));

        let conflict = map_world_pg_rw_error(PgRwError::Conflict {
            code: Some("world_revision_conflict".into()),
            message: "다른 화면에서 세계관 자료실이 변경됐어요. 보관할 버전을 선택해 주세요."
                .into(),
            details: Some(json!({ "latest": { "ownerId": "u-1", "revision": 3 } })),
        });
        assert_eq!(conflict.status, 409);
        assert_eq!(conflict.body["code"], "world_revision_conflict");
        assert_eq!(conflict.body["latest"]["revision"], 3);
        assert!(conflict.headers.iter().any(|(k, v)| {
            k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"
        }));
    }
}
