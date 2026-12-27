//! 작품 팀 권한과 예약·대기열·갤러리를 같은 원장에 넣어 권한 변경과 예약 커밋을 직렬화한다.
use super::{
    creator_studio_store::{no_store_json, parse_json, CreatorStudioInner},
    CoreState,
};
use crate::{
    crypto::unix_timestamp_ms,
    http_types::{percent_decode_str, HttpMethod, HttpRequest, HttpResponse},
    security_middleware::{database_unavailable_503, ApiError, RequestContext},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
#[derive(Default, Serialize, Deserialize)]
pub(super) struct Spaces {
    bookings: BTreeMap<String, Booking>,
    waitlist: BTreeMap<String, Waiting>,
    likes: BTreeMap<String, BTreeMap<String, Vec<String>>>,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Slot {
    id: String,
    space_id: String,
    space_name: String,
    capacity: u64,
    equipment_tags: Vec<String>,
    starts_at: i64,
    ends_at: i64,
    booker_names: Vec<String>,
    note: String,
    created_by_user_id: String,
}
#[derive(Serialize, Deserialize)]
struct Booking {
    scope: String,
    slot: Slot,
    cancelled: bool,
}
#[derive(Serialize, Deserialize)]
struct Waiting {
    scope: String,
    slot: Slot,
    requested_at: i64,
}
struct Scope<'a> {
    key: &'a str,
    storage: String,
    actor: &'a str,
}
impl<'a> Scope<'a> {
    fn resolve(
        key: &'a str,
        actor: &'a str,
        studio: &CreatorStudioInner,
    ) -> Result<Self, ApiError> {
        let key = text(key, 512).ok_or_else(|| ApiError::not_found("알 수 없는 공간 범위예요."))?;
        let parsed = serde_json::from_str::<Value>(key).ok();
        let work = parsed
            .as_ref()
            .and_then(|v| v[0].as_str())
            .filter(|s| {
                !s.is_empty()
                    && s.encode_utf16().count() <= 128
                    && *s != "virtual-demo:personal-home"
            })
            .and_then(|id| studio.works.get(id));
        let storage = if let Some(work) = work {
            // 공개 작품도 예약 명단은 소유자와 수락한 팀원에게만 보인다.
            if work.author_id != actor
                && !studio.team_members.get(&work.id).is_some_and(|list| {
                    list.iter()
                        .any(|m| m.user_id == actor && m.status == "accepted")
                })
            {
                return Err(ApiError::forbidden(
                    "이 공간의 예약과 좋아요를 볼 권한이 없어요.",
                ));
            }
            key.to_owned()
        } else {
            format!("private:{}:{actor}{key}", actor.len())
        };
        Ok(Self {
            key,
            storage,
            actor,
        })
    }
}
fn text(raw: &str, max: usize) -> Option<&str> {
    let t = raw.trim();
    (!t.is_empty() && t.encode_utf16().count() <= max).then_some(t)
}
fn list(v: &Value, count: usize, limit: usize) -> Option<Vec<String>> {
    let array = v.as_array().filter(|a| a.len() <= count)?;
    let mut out = Vec::new();
    for item in array {
        let mut len = 0;
        let s: String = item
            .as_str()?
            .trim()
            .chars()
            .take_while(|c| {
                len += c.len_utf16();
                len <= limit
            })
            .collect();
        if !s.is_empty() && !out.contains(&s) {
            out.push(s)
        }
    }
    Some(out)
}
fn epoch(v: &Value) -> Option<i64> {
    let n = v.as_f64()?.floor();
    (n.abs() <= 9_007_199_254_740_991.).then_some(n as i64)
}
impl Slot {
    fn parse(v: &Value, actor: &str) -> Result<Self, ApiError> {
        let invalid = || ApiError::bad_request("예약 정보가 올바르지 않아요.");
        let field = |name: &str, max| {
            v[name]
                .as_str()
                .and_then(|s| text(s, max))
                .map(str::to_owned)
                .ok_or_else(invalid)
        };
        let capacity = v["capacity"]
            .as_f64()
            .filter(|n| n.fract() == 0. && (1.0..=1000.).contains(n))
            .ok_or_else(invalid)? as u64;
        let booker_names = list(&v["bookerNames"], 30, 80)
            .filter(|a| !a.is_empty())
            .ok_or_else(invalid)?;
        let equipment_tags = if v["equipmentTags"].is_null() {
            vec![]
        } else {
            list(&v["equipmentTags"], 10, 30).ok_or_else(invalid)?
        };
        let note = if v["note"].is_null() {
            ""
        } else {
            v["note"]
                .as_str()
                .filter(|s| s.encode_utf16().count() <= 200)
                .ok_or_else(invalid)?
        };
        let starts_at = epoch(&v["startsAt"]).ok_or_else(invalid)?;
        let ends_at = epoch(&v["endsAt"]).ok_or_else(invalid)?;
        if booker_names.len() as u64 > capacity {
            return Err(ApiError::bad_request("예약자 수가 수용 인원을 초과했어요."));
        }
        if !(1..=31 * 86_400_000).contains(&(ends_at - starts_at)) {
            return Err(ApiError::bad_request("예약 시간 범위가 올바르지 않아요."));
        }
        if starts_at < unix_timestamp_ms() as i64 - 600000 {
            return Err(ApiError::bad_request("과거 시간에는 예약할 수 없어요."));
        }
        Ok(Self {
            id: field("id", 128)?,
            space_id: field("spaceId", 128)?,
            space_name: field("spaceName", 80)?,
            capacity,
            equipment_tags,
            starts_at,
            ends_at,
            booker_names,
            note: note.trim().into(),
            created_by_user_id: actor.into(),
        })
    }
    fn overlaps(&self, other: &Self) -> bool {
        self.starts_at < other.ends_at && other.starts_at < self.ends_at
    }
}
fn conflict(msg: &str) -> ApiError {
    ApiError::new(
        409,
        json!({"message":msg,"statusCode":409,"error":"Conflict"}),
    )
}
impl Spaces {
    fn queue(&self, s: &Scope) -> Vec<&Waiting> {
        let mut q: Vec<_> = self
            .waitlist
            .values()
            .filter(|w| w.scope == s.storage)
            .collect();
        q.sort_by_key(|w| (w.requested_at, &w.slot.id));
        q
    }
    fn snapshot(&self, s: &Scope) -> Value {
        let mut slots: Vec<_> = self
            .bookings
            .values()
            .filter(|b| b.scope == s.storage)
            .collect();
        slots.sort_by_key(|b| b.slot.starts_at);
        let bookings: Vec<_> = slots
            .into_iter()
            .map(|b| {
                let mut row = json!(b.slot);
                row["status"] = json!(if b.cancelled {
                    "cancelled"
                } else {
                    "confirmed"
                });
                row
            })
            .collect();
        let waitlist: Vec<_> = self
            .queue(s)
            .into_iter()
            .map(|w| {
                let mut row = json!(w.slot);
                row["requestedAt"] = json!(w.requested_at);
                row
            })
            .collect();
        json!({"scopeKey":s.key,"bookings":bookings,"waitlist":waitlist})
    }
    fn insert(&mut self, s: &Scope, v: Value, wait: bool) -> Result<(), ApiError> {
        let slot = Slot::parse(&v, s.actor)?;
        if wait {
            if let Some(w) = self.waitlist.get(&slot.id) {
                if w.scope == s.storage && w.slot.created_by_user_id == s.actor {
                    return Ok(());
                }
                return Err(conflict("이미 처리된 대기 신청이에요."));
            }
            if self
                .bookings
                .get(&slot.id)
                .is_some_and(|b| b.scope == s.storage)
            {
                return Ok(());
            }
            let requested_at =
                epoch(&v["requestedAt"]).unwrap_or_else(|| unix_timestamp_ms() as i64);
            self.waitlist.insert(
                slot.id.clone(),
                Waiting {
                    scope: s.storage.clone(),
                    slot,
                    requested_at,
                },
            );
        } else {
            if let Some(b) = self.bookings.get(&slot.id) {
                if b.scope == s.storage && b.slot.created_by_user_id == s.actor {
                    return Ok(());
                }
                return Err(conflict("이미 처리된 예약이에요."));
            }
            if self.bookings.values().any(|b| {
                b.scope == s.storage
                    && !b.cancelled
                    && b.slot.space_id == slot.space_id
                    && slot.overlaps(&b.slot)
            }) {
                return Err(conflict("선택한 시간대에 이미 예약이 있어요."));
            }
            self.bookings.insert(
                slot.id.clone(),
                Booking {
                    scope: s.storage.clone(),
                    slot,
                    cancelled: false,
                },
            );
        }
        Ok(())
    }
    fn cancel(&mut self, s: &Scope, id: &str) -> Result<(), ApiError> {
        let b = text(id, 128)
            .and_then(|id| self.bookings.get_mut(id))
            .filter(|b| b.scope == s.storage)
            .ok_or_else(|| ApiError::not_found("예약을 찾을 수 없어요."))?;
        if b.slot.created_by_user_id != s.actor {
            return Err(ApiError::forbidden(
                "다른 사용자의 예약은 취소할 수 없어요.",
            ));
        }
        if b.cancelled {
            return Ok(());
        }
        let space = b.slot.space_id.clone();
        // 서비스와 동일하게 승격 후보는 해당 공간에서 고르되 다른 공간의 확정 시간과도 비교한다.
        let candidate = self
            .queue(s)
            .into_iter()
            .find(|w| {
                w.slot.space_id == space
                    && !self.bookings.values().any(|other| {
                        other.scope == s.storage
                            && !other.cancelled
                            && other.slot.id != id.trim()
                            && other.slot.overlaps(&w.slot)
                    })
            })
            .map(|w| w.slot.id.clone());
        if candidate
            .as_ref()
            .is_some_and(|id| self.bookings.contains_key(id))
        {
            return Err(conflict("이미 처리된 예약이에요."));
        }
        if let Some(b) = self.bookings.get_mut(id.trim()) {
            b.cancelled = true;
        }
        if let Some(w) = candidate.and_then(|id| self.waitlist.remove(&id)) {
            self.bookings.insert(
                w.slot.id.clone(),
                Booking {
                    scope: w.scope,
                    slot: w.slot,
                    cancelled: false,
                },
            );
        }
        Ok(())
    }
    fn leave(&mut self, s: &Scope, id: &str) -> Result<(), ApiError> {
        let w = text(id, 128)
            .and_then(|id| self.waitlist.get(id))
            .filter(|w| w.scope == s.storage)
            .ok_or_else(|| ApiError::not_found("대기 신청을 찾을 수 없어요."))?;
        if w.slot.created_by_user_id != s.actor {
            return Err(ApiError::forbidden(
                "다른 사용자의 대기 신청은 취소할 수 없어요.",
            ));
        }
        self.waitlist.remove(id.trim());
        Ok(())
    }
    fn gallery(&self, s: &Scope) -> Value {
        let mut frames = json!({});
        if let Some(map) = self.likes.get(&s.storage) {
            for (frame, users) in map {
                frames[frame] = json!({"likes":users.len(),"likedBy":users.iter().take(500).collect::<Vec<_>>()})
            }
        }
        json!({"scopeKey":s.key,"frames":frames})
    }
    fn toggle(&mut self, s: &Scope, v: Value) -> Result<Value, ApiError> {
        let frame = v["frameId"]
            .as_str()
            .and_then(|id| text(id, 128))
            .ok_or_else(|| ApiError::bad_request("프레임 정보가 올바르지 않아요."))?;
        let frames = self.likes.entry(s.storage.clone()).or_default();
        let users = frames.entry(frame.into()).or_default();
        let liked_by = if let Some(i) = users.iter().position(|id| id == s.actor) {
            users.remove(i);
            users.iter().take(500).cloned().collect::<Vec<_>>()
        } else {
            let mut ids = users.iter().take(499).cloned().collect::<Vec<_>>();
            ids.push(s.actor.into());
            users.push(s.actor.into());
            ids
        };
        let count = users.len();
        if count == 0 {
            frames.remove(frame);
            if frames.is_empty() {
                self.likes.remove(&s.storage);
            }
        }
        Ok(json!({"frameId":frame,"likes":count,"likedBy":liked_by}))
    }
}
const ROOT: &str = "/api/studio/space/";
pub(super) fn matches(path: &str) -> bool {
    matches!(
        path.strip_prefix(ROOT).and_then(|p| p.split('/').next()),
        Some("bookings" | "waitlist" | "gallery-likes")
    )
}
pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
) -> Result<HttpResponse, ApiError> {
    use HttpMethod::*;
    let unavailable = || database_unavailable_503("studio-virtual-space-booking");
    if !state.storage.is_ready() {
        return Err(unavailable());
    }
    let user = state
        .domain_actor(ctx)?
        .ok_or_else(|| ApiError::forbidden("로그인이 필요해요."))?;
    let not_found = || ApiError::not_found("알 수 없는 공간 범위예요.");
    // 디코딩 전에 경계를 나눠 범위 키 안의 %2F와 대소문자를 그대로 보존한다.
    let raw = req
        .raw_target
        .split(['?', '#'])
        .next()
        .ok_or_else(not_found)?
        .trim_end_matches('/');
    let parts: Vec<_> = raw.split('/').skip(4).collect();
    let decode = |i: usize| {
        parts
            .get(i)
            .and_then(|s| percent_decode_str(s))
            .ok_or_else(not_found)
    };
    let key = decode(1)?;
    let key = percent_decode_str(&key).unwrap_or(key);
    let kind = parts.first().ok_or_else(not_found)?.to_ascii_lowercase();
    let mut studio = state
        .creator_studio
        .inner
        .write()
        .map_err(|_| unavailable())?;
    let scope = Scope::resolve(&key, &user.id, &studio)?;
    let spaces = &mut studio.spaces;
    let result = match (&req.method, kind.as_str(), parts.as_slice()) {
        (Get | Head, "bookings", [_, _]) => spaces.snapshot(&scope),
        (Post, "bookings" | "waitlist", [_, _]) => {
            spaces.insert(&scope, parse_json(req)?, kind == "waitlist")?;
            spaces.snapshot(&scope)
        }
        (Post, "bookings", [_, _, _, action]) if action.eq_ignore_ascii_case("cancel") => {
            spaces.cancel(&scope, &decode(2)?)?;
            spaces.snapshot(&scope)
        }
        (Delete, "waitlist", [_, _, _]) => {
            spaces.leave(&scope, &decode(2)?)?;
            spaces.snapshot(&scope)
        }
        (Get | Head, "gallery-likes", [_, _]) => spaces.gallery(&scope),
        (Post, "gallery-likes", [_, _, action]) if action.eq_ignore_ascii_case("toggle") => {
            spaces.toggle(&scope, parse_json(req)?)?
        }
        _ => return Err(not_found()),
    };
    Ok(no_store_json(
        if req.method == Post { 201 } else { 200 },
        &result,
    ))
}
