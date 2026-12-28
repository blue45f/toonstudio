//! 배치 버전은 장소가 아닌 사용자·범위 단위다. WAL에는 이미지 대신 참조만 저장한다.
mod furniture;
use super::{
    creator_studio_store::{no_store_json, parse_json},
    domain_store::{run_ledger, Ledger},
    CoreState,
};
use crate::{
    crypto::unix_timestamp_ms,
    http_types::{percent_decode_str, HttpMethod, HttpRequest, HttpResponse},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
use furniture::Asset;
pub use furniture::Storage;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, HashSet},
    sync::Mutex,
};
#[derive(Default, Serialize, Deserialize)]
pub(super) struct Decoration {
    owners: BTreeMap<String, Room>,
}

#[derive(Default, Serialize, Deserialize)]
struct Room {
    layouts: BTreeMap<String, Value>,
    assets: Vec<Asset>,
}

impl Ledger for Decoration {
    const NAME: &'static str = "space_decoration";
    fn valid(&self) -> bool {
        self.owners.iter().all(|(id, room)| {
            !id.is_empty()
                && room.assets.iter().all(Asset::valid)
                && room.layouts.len() <= 1000
                && room.layouts.iter().all(|(scope, v)| {
                    v["scopeKey"] == *scope
                        && v["revision"].as_u64().is_some_and(|n| n > 0)
                        && v["placements"].as_array().is_some_and(|a| a.len() <= 36)
                        && district(&v["districtKey"])
                })
        })
    }
}

#[derive(Default)]
pub(super) struct Limits(Mutex<BTreeMap<String, (u64, u8)>>);
impl Limits {
    fn take(&self, owner: &str) -> Result<(), ApiError> {
        let now = unix_timestamp_ms();
        let mut map = self
            .0
            .lock()
            .map_err(|_| database_unavailable_503(Decoration::NAME))?;
        map.retain(|_, (expires, _)| *expires > now);
        let (_, n) = map.entry(owner.to_owned()).or_insert((now + 3600000, 0));
        if *n >= 30 {
            return Err(ApiError::new(
                429,
                json!({"statusCode":429,"message":"가구 업로드 한도에 도달했어요. 잠시 후 다시 시도해 주세요."}),
            ));
        }
        *n += 1;
        Ok(())
    }
}

fn conflict(msg: &str) -> ApiError {
    ApiError::new(
        409,
        json!({"statusCode":409,"error":"Conflict","message":msg}),
    )
}

fn district(v: &Value) -> bool {
    matches!(
        v.as_str(),
        Some(
            "archive-grove"
                | "story-terrace"
                | "production-heights"
                | "atelier-gardens"
                | "review-falls"
                | "commons-market"
                | "sky-port"
        )
    )
}

fn identifier(v: &Value) -> bool {
    v.as_str().is_some_and(|s| {
        !s.is_empty()
            && s.len() <= 64
            && s.bytes().enumerate().all(|(i, b)| {
                b.is_ascii_lowercase() || b.is_ascii_digit() || i > 0 && b"_-".contains(&b)
            })
    })
}

fn placement(v: &Value) -> Result<Value, ApiError> {
    let custom = v["type"] == "custom";
    let valid_asset = if custom {
        identifier(&v["assetId"])
    } else {
        v.get("assetId").is_none()
    };
    let known = matches!(
        v["type"].as_str(),
        Some(
            "tree"
                | "flower-bed"
                | "bench"
                | "lamp"
                | "banner"
                | "market-stall"
                | "fountain"
                | "portal"
                | "rug"
                | "sign"
                | "parasol"
                | "pet"
                | "drawing-desk"
                | "bookshelf"
                | "review-board"
                | "sofa"
                | "custom"
        )
    );
    if !known
        || !identifier(&v["id"])
        || !matches!(v["rotation"].as_f64(), Some(0. | 90. | 180. | 270.))
        || !v["x"].is_number()
        || !v["y"].is_number()
        || !v["scale"].as_f64().is_some_and(|n| (0.5..=2.).contains(&n))
        || !valid_asset
    {
        return Err(conflict("가구 배치 값이 올바르지 않아요."));
    }
    let mut result = json!({"id":v["id"],"type":v["type"],"x":v["x"],"y":v["y"],"rotation":v["rotation"],"scale":v["scale"]});
    if custom {
        result["assetId"] = v["assetId"].clone()
    }
    Ok(result)
}

impl Room {
    fn current(&self, scope: &str, place: &str) -> Value {
        self.layouts.get(scope).cloned().unwrap_or_else(|| {
            json!({
                "scopeKey": scope,
                "districtKey": place,
                "presetKey": "minimal",
                "presentationMode": "minimal",
                "placements": [],
                "revision": 0,
                "layoutWidth": 1280,
                "layoutHeight": 960,
            })
        })
    }

    fn save(&mut self, scope: &str, place: &str, b: Value) -> Result<Value, ApiError> {
        if !b.is_object() {
            return Err(conflict("배치 정보를 확인해 주세요."));
        }
        if !b["scopeKey"].as_str().is_some_and(|s| {
            !s.is_empty() && s.encode_utf16().count() <= 240 && !s.chars().any(char::is_control)
        }) {
            return Err(conflict("배치 범위를 확인해 주세요."));
        }
        if !district(&b["districtKey"]) {
            return Err(conflict("알 수 없는 장소예요."));
        }
        if !matches!(
            b["presetKey"].as_str(),
            Some("minimal" | "creator-garden" | "festival" | "night-market")
        ) {
            return Err(conflict("알 수 없는 미리보기예요."));
        }
        if !matches!(
            b["presentationMode"].as_str(),
            Some("minimal" | "decorated" | "festival")
        ) {
            return Err(conflict("알 수 없는 연출 방식이에요."));
        }
        let expected = b["expectedRevision"]
            .as_f64()
            .filter(|n| *n >= 0. && n.fract() == 0.)
            .ok_or_else(|| conflict("저장 버전이 올바르지 않아요."))? as u64;
        let size = |k: &str, default: i32| {
            if !b[k].is_number() {
                Ok(json!(default))
            } else if b[k].as_f64().is_some_and(|n| n > 0. && n <= 8192.) {
                Ok(b[k].clone())
            } else {
                Err(conflict("월드 크기가 허용 범위를 벗어났어요."))
            }
        };
        let width = size("layoutWidth", 1280)?;
        let height = size("layoutHeight", 960)?;
        let list = b["placements"]
            .as_array()
            .ok_or_else(|| conflict("가구 목록이 올바르지 않아요."))?;
        if list.len() > 36 {
            return Err(conflict("가구 수는 36개를 넘을 수 없어요."));
        }
        let mut seen = HashSet::new();
        let mut placements = vec![];
        for item in list {
            let v = placement(item)?;
            if !seen.insert(&item["id"]) {
                return Err(conflict("같은 가구가 두 번 포함되어 있어요."));
            }
            if let Some(id) = v.get("assetId") {
                if !b["assetIds"].as_array().is_some_and(|a| a.contains(id))
                    || !self.assets.iter().any(|a| id == &a.id)
                {
                    return Err(conflict("사용자가 올리지 않은 가구는 배치할 수 없어요."));
                }
            }
            placements.push(v)
        }
        if b["districtKey"] != place {
            return Err(conflict("요청 경로와 본문의 장소가 달라요."));
        }
        if b["scopeKey"] != scope {
            return Err(conflict("요청 경로와 본문의 범위가 달라요."));
        }
        if expected == 0 && self.layouts.len() >= 1000 {
            return Err(ApiError::new(
                413,
                json!({"statusCode":413,"error":"Payload Too Large","message":"저장할 수 있는 공간 배치는 계정당 1000개까지예요. 쓰지 않는 배치를 정리한 뒤 다시 시도해 주세요."}),
            ));
        }
        let current = self.current(scope, place);
        if current["revision"] != expected {
            let msg = "다른 기기가 먼저 저장했어요.";
            return Err(if expected == 0 {
                conflict(msg)
            } else {
                ApiError::new(409, json!({"message":msg,"current":current}))
            });
        }
        let revision = expected
            .checked_add(1)
            .ok_or_else(|| conflict("저장 버전이 올바르지 않아요."))?;
        let result = json!({
            "scopeKey": scope,
            "districtKey": place,
            "presetKey": b["presetKey"],
            "presentationMode": b["presentationMode"],
            "layoutWidth": width,
            "layoutHeight": height,
            "placements": placements,
            "revision": revision,
        });
        self.layouts.insert(scope.into(), result.clone());
        Ok(result)
    }
}

fn scope(raw: &str) -> Result<String, ApiError> {
    let invalid = || ApiError::not_found("알 수 없는 배치 범위예요.");
    let first = percent_decode_str(raw).ok_or_else(invalid)?;
    if first.match_indices('%').any(|(i, _)| i + 2 >= first.len()) {
        return Err(invalid());
    }
    let second = percent_decode_str(&first).ok_or_else(invalid)?;
    let s = second.trim();
    if s.is_empty() || s.encode_utf16().count() > 240 {
        return Err(invalid());
    }
    Ok(s.into())
}

pub(super) fn matches(path: &str) -> bool {
    let mut segs = path.split('/').filter(|s| !s.is_empty());
    matches!(
        (segs.next(), segs.next(), segs.next(), segs.next()),
        (Some("api"), Some("studio"), Some("space"), Some("decoration" | "furniture"))
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SpaceRoute<'a> {
    Decoration { key: &'a str, place: &'a str },
    FurnitureListOrUpload,
    FurnitureReadUrl { id: &'a str },
}

fn raw_path_segments(raw_target: &str) -> Vec<&str> {
    let path_and_query = match raw_target.split_once("://") {
        Some((scheme, rest))
            if scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https") =>
        {
            rest.find('/').map_or("/", |idx| &rest[idx..])
        }
        _ => raw_target,
    };
    let path = path_and_query.split(['?', '#']).next().unwrap_or_default();
    path.split('/').filter(|seg| !seg.is_empty()).collect()
}

/// `//`와 대문자 경로 세그먼트를 정규화하되 `scopeKey`·`place`·`id` 원문 대소문자와 `%2F`는 보존한다.
fn parse_space_route(raw_target: &str) -> Option<SpaceRoute<'_>> {
    let segs = raw_path_segments(raw_target);
    if segs.len() < 4
        || !segs[0].eq_ignore_ascii_case("api")
        || !segs[1].eq_ignore_ascii_case("studio")
        || !segs[2].eq_ignore_ascii_case("space")
    {
        return None;
    }
    match &segs[3..] {
        [section, key, place] if section.eq_ignore_ascii_case("decoration") => {
            Some(SpaceRoute::Decoration {
                key,
                place,
            })
        }
        [section] if section.eq_ignore_ascii_case("furniture") => {
            Some(SpaceRoute::FurnitureListOrUpload)
        }
        [section, id, action]
            if section.eq_ignore_ascii_case("furniture")
                && action.eq_ignore_ascii_case("read-url") =>
        {
            Some(SpaceRoute::FurnitureReadUrl { id })
        }
        _ => None,
    }
}

fn pg17_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", "no-store, max-age=0");
    res
}

fn pg17_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), "no-store, max-age=0".into()));
    err
}

fn map_pg17_error(err: crate::pg_rw::PgRwError) -> ApiError {
    use crate::pg_rw::{space_decoration as pg_sd, PgRwError};
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict { code, message, details } => {
            if code.as_deref() == Some(pg_sd::PAYLOAD_TOO_LARGE_CODE) {
                let clean = message
                    .strip_prefix(pg_sd::PAYLOAD_TOO_LARGE_PREFIX)
                    .unwrap_or(&message);
                ApiError::new(
                    413,
                    json!({ "statusCode": 413, "error": "Payload Too Large", "message": clean }),
                )
            } else if let Some(c) = code {
                ApiError::conflict(&c, &message, details)
            } else {
                let mut body = json!({ "statusCode": 409, "error": "Conflict", "message": message });
                if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                    for (k, v) in extra {
                        map.insert(k, v);
                    }
                }
                ApiError::new(409, body)
            }
        }
        PgRwError::RateLimited(m) => ApiError::new(429, json!({ "statusCode": 429, "message": m })),
        PgRwError::Unavailable(_) | PgRwError::InvalidConfig(_) => {
            database_unavailable_503("studio-virtual-space-decoration")
        }
    };
    pg17_no_store_err(mapped)
}

pub(super) fn handle_with_state(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches(&req.normalized_lower_path) {
        return Ok(None);
    }
    if state
        .config
        .is_pg17_domain_enabled("studio-virtual-space-decoration")
    {
        let Some(pool) = state.pg_rw.as_deref() else {
            return Err(pg17_no_store_err(database_unavailable_503(
                "studio-virtual-space-decoration",
            )));
        };
        return handle_pg17(req, ctx, state, pool).map(Some);
    }
    handle(req, ctx, state).map(Some)
}

fn handle_pg17(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    pool: &crate::pg_rw::PgRwPool,
) -> Result<HttpResponse, ApiError> {
    use crate::crypto::{random_uuid_v4, sha256_hex};
    use crate::pg_rw::space_decoration as pg_sd;
    use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
    use HttpMethod::*;

    let owner = ctx
        .auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|id| !id.trim().is_empty() && !id.contains('\0'))
        .ok_or_else(|| pg17_no_store_err(ApiError::forbidden("로그인이 필요해요.")))?;
    let route = parse_space_route(&req.raw_target);
    let value = match (&req.method, route) {
        (Get | Head, Some(SpaceRoute::Decoration { key, place })) => {
            let place = percent_decode_str(place)
                .ok_or_else(|| pg17_no_store_err(ApiError::not_found("알 수 없는 장소예요.")))?;
            pg_sd::get_layout(pool, owner, key, &place).map_err(map_pg17_error)?
        }
        (Put, Some(SpaceRoute::Decoration { key, place })) => {
            let place = percent_decode_str(place)
                .ok_or_else(|| pg17_no_store_err(ApiError::not_found("알 수 없는 장소예요.")))?;
            let body = parse_json(req).map_err(pg17_no_store_err)?;
            pg_sd::save_layout(pool, owner, key, &place, &body).map_err(map_pg17_error)?
        }
        (Get | Head, Some(SpaceRoute::FurnitureListOrUpload)) => {
            pg_sd::list_furniture(pool, owner).map_err(map_pg17_error)?
        }
        (Post, Some(SpaceRoute::FurnitureListOrUpload)) => {
            // 비활성·미존재 계정이 레이트리밋 소모, 이미지 재인코딩, 오브젝트 저장소 쓰기까지 도달하지 못하게 먼저 막는다.
            pg_sd::verify_active_user(pool, owner).map_err(map_pg17_error)?;
            state.furniture_limits.take(owner).map_err(pg17_no_store_err)?;
            let backend = CaptureStorageBackend::from_env()
                .ok_or_else(|| pg17_no_store_err(furniture::unavailable()))?;
            let body = parse_json(req).map_err(pg17_no_store_err)?;
            let (name, png, w, h) = furniture::image(body).map_err(pg17_no_store_err)?;
            let id = random_uuid_v4();
            let opaque = |s: &str| format!("{s}:{}", sha256_hex(id.as_bytes()));
            let control = json!({
                "documentId": opaque("furniture"),
                "operationId": opaque("furniture-upload"),
                "labels": { "purpose": "source", "reference": opaque("ref") }
            })
            .to_string();
            let uploaded = backend
                .upload_immutable_v2(state, "source", &png, "image/png", &control)
                .map_err(|_| pg17_no_store_err(database_unavailable_503("furniture.storage")))?;
            let object_path = uploaded["objectPath"]
                .as_str()
                .unwrap_or("")
                .to_owned();
            let digest = uploaded["digest"].as_str().unwrap_or("").to_owned();
            pg_sd::insert_furniture(
                pool,
                owner,
                &pg_sd::NewFurnitureRecord {
                    id,
                    name,
                    mime_type: "image/png".into(),
                    object_path,
                    digest,
                    width: w as i32,
                    height: h as i32,
                    byte_length: png.len() as i32,
                },
            )
            .map_err(map_pg17_error)?
        }
        (Get | Head, Some(SpaceRoute::FurnitureReadUrl { id })) => {
            let backend = CaptureStorageBackend::from_env()
                .ok_or_else(|| pg17_no_store_err(furniture::unavailable()))?;
            let rec = pg_sd::get_furniture_for_read(pool, owner, id).map_err(map_pg17_error)?;
            let provider_id = backend
                .provider_id_for("source")
                .ok_or_else(|| pg17_no_store_err(furniture::unavailable()))?;
            let obj_ref = json!({
                "contractVersion": "toonspectrum.private-object-storage.v2",
                "providerId": provider_id,
                "purpose": "source",
                "digest": rec.digest,
                "objectPath": rec.object_path,
                "byteLength": rec.byte_length,
                "contentType": rec.mime_type,
            });
            let (url, _) = backend
                .signed_read_url_v2(state, &obj_ref, 900)
                .map_err(|_| pg17_no_store_err(database_unavailable_503("furniture.storage")))?;
            json!({ "url": url, "expiresInSeconds": 900 })
        }
        _ => {
            return Err(pg17_no_store_err(ApiError::not_found(
                "알 수 없는 배치 범위예요.",
            )));
        }
    };
    Ok(pg17_no_store_json(
        if req.method == Post { 201 } else { 200 },
        &value,
    ))
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    use HttpMethod::*;
    if !state.storage.is_ready() {
        return Err(database_unavailable_503(Decoration::NAME));
    }
    let owner = state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))?
        .id;
    let route = parse_space_route(&req.raw_target);
    let get_store = || {
        state
            .config
            .furniture_storage
            .as_ref()
            .ok_or_else(furniture::unavailable)
    };
    let upload = if matches!((&req.method, &route), (Post, Some(SpaceRoute::FurnitureListOrUpload)))
    {
        state.furniture_limits.take(&owner)?;
        Some(get_store()?.upload(state, parse_json(req)?)?)
    } else {
        None
    };
    let result = run_ledger(state, &state.decoration, req.method.is_read_only(), |d| {
        let empty = Room::default();
        let room = d.owners.get(&owner).unwrap_or(&empty);
        match (&req.method, &route) {
            (Get | Head | Put, Some(SpaceRoute::Decoration { key, place })) => {
                let place = percent_decode_str(place)
                    .filter(|s| district(&json!(s)))
                    .ok_or_else(|| ApiError::not_found("알 수 없는 장소예요."))?;
                let key = scope(key)?;
                if req.method == Put {
                    d.owners
                        .entry(owner)
                        .or_default()
                        .save(&key, &place, parse_json(req)?)
                } else {
                    Ok(room.current(&key, &place))
                }
            }
            (Get | Head, Some(SpaceRoute::FurnitureListOrUpload)) => Ok(Value::Array(
                room.assets
                    .iter()
                    .rev()
                    .take(60)
                    .map(Asset::summary)
                    .collect(),
            )),
            (Post, Some(SpaceRoute::FurnitureListOrUpload)) => {
                let a = upload.ok_or_else(furniture::unavailable)?;
                let summary = a.summary();
                d.owners.entry(owner).or_default().assets.push(a);
                Ok(summary)
            }
            (Get | Head, Some(SpaceRoute::FurnitureReadUrl { id })) => {
                let storage = get_store()?;
                let asset = room
                    .assets
                    .iter()
                    .find(|a| a.id == *id)
                    .ok_or_else(|| ApiError::not_found("가구를 찾을 수 없어요."))?;
                storage.sign(state, asset)
            }
            _ => Err(ApiError::not_found("알 수 없는 배치 범위예요.")),
        }
    })?;
    Ok(no_store_json(
        if req.method == Post { 201 } else { 200 },
        &result,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_and_parses_duplicate_slash_and_uppercase_space_routes() {
        assert!(matches("/api/studio/space/decoration/Scope/sky-port"));
        assert!(matches("//api/studio/space//furniture//abc//read-url"));
        assert!(!matches("/api/studio/space/decoration-extra/a/b"));
        assert!(!matches("/api/studio/space/furniture2"));
        assert_eq!(
            parse_space_route("/API/Studio/Space//Decoration/Scope%252FA/sky-port/?v=1#top"),
            Some(SpaceRoute::Decoration {
                key: "Scope%252FA",
                place: "sky-port",
            })
        );
        assert_eq!(
            parse_space_route("https://api.example.test//api/studio/space//FURNITURE/"),
            Some(SpaceRoute::FurnitureListOrUpload)
        );
        assert_eq!(
            parse_space_route("//api/studio/space/furniture//FurnABC//READ-URL"),
            Some(SpaceRoute::FurnitureReadUrl { id: "FurnABC" })
        );
        assert_eq!(
            parse_space_route("/api/studio/space/decoration/Scope/sky-port/extra"),
            None
        );
        assert_eq!(
            parse_space_route("/api/studio/space/decoration//sky-port"),
            None
        );
    }
}
