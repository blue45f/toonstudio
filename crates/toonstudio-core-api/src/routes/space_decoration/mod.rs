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
    let raw = req
        .raw_target
        .split(['?', '#'])
        .next()
        .unwrap_or_default()
        .trim_end_matches('/');
    let parts = raw.split('/').skip(4).collect::<Vec<_>>();
    let path = parts.as_slice();
    let get_store = || {
        state
            .config
            .furniture_storage
            .as_ref()
            .ok_or_else(furniture::unavailable)
    };
    let upload = if matches!((&req.method, path), (Post, ["furniture"])) {
        state.furniture_limits.take(&owner)?;
        Some(get_store()?.upload(state, parse_json(req)?)?)
    } else {
        None
    };
    let result = run_ledger(state, &state.decoration, req.method.is_read_only(), |d| {
        let empty = Room::default();
        let room = d.owners.get(&owner).unwrap_or(&empty);
        match (&req.method, path) {
            (Get | Head | Put, ["decoration", key, place]) => {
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
            (Get | Head, ["furniture"]) => Ok(Value::Array(
                room.assets
                    .iter()
                    .rev()
                    .take(60)
                    .map(Asset::summary)
                    .collect(),
            )),
            (Post, ["furniture"]) => {
                let a = upload.ok_or_else(furniture::unavailable)?;
                let summary = a.summary();
                d.owners.entry(owner).or_default().assets.push(a);
                Ok(summary)
            }
            (Get | Head, ["furniture", id, "read-url"]) => {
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
