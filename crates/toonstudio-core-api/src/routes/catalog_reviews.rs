#![forbid(unsafe_code)]
//! Standalone(Rust WAL/인메모리) 작품별 리뷰 조회(`/api/titles/:id/reviews`, `/api/titles/:id`, `/api/home`).

use std::collections::{HashMap, HashSet};

use super::admin_console::AdminConsoleLedger;
use super::community::CommunityLedger;
use super::domain_store::Ledger;
use super::messaging::MessagingLedger;
use super::CoreState;
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms};
use crate::pg_read_queries::PgReviewRow;
use crate::security_middleware::{database_unavailable_503, ApiError};

const MARKET_PREFIX: &str = "toonspectrum:market-package:";
const MAX_TITLE_REVIEWS: usize = 200;

fn is_market_reserved(title_id: &str) -> bool {
    title_id.trim().starts_with(MARKET_PREFIX)
}

/// 락 순서 규칙: `community` 원장 전에 `messaging` 차단 집합을 먼저 복사하고 즉시 해제한다.
fn snapshot_blocked_users(state: &CoreState, viewer_id: Option<&str>) -> Result<HashSet<String>, ApiError> {
    let Some(viewer) = viewer_id.filter(|v| !v.trim().is_empty()) else {
        return Ok(HashSet::new());
    };
    state.journal.run(state, &state.messaging, true, || {
        let guard = state.messaging.lock().map_err(|_| database_unavailable_503(MessagingLedger::NAME))?;
        let mut blocked = HashSet::new();
        for blk in &guard.blocks {
            if blk.blocker_id == viewer {
                blocked.insert(blk.blocked_user_id.clone());
            } else if blk.blocked_user_id == viewer {
                blocked.insert(blk.blocker_id.clone());
            }
        }
        Ok(blocked)
    })
}

fn snapshot_hidden_review_overrides(state: &CoreState) -> Result<HashSet<String>, ApiError> {
    state.journal.run(state, &state.admin_console, true, || {
        let guard = state.admin_console.lock().map_err(|_| database_unavailable_503(AdminConsoleLedger::NAME))?;
        Ok(guard
            .content_visibility_overrides
            .iter()
            .filter_map(|(k, &h)| h.then(|| k.strip_prefix("review:").map(str::to_string)).flatten())
            .collect())
    })
}

struct CandidateReview {
    id: String,
    user_id: String,
    rating_x10: i32,
    text: String,
    tags: Vec<String>,
    spoiler: bool,
    created_at_ms: u64,
    created_at: String,
    likers: HashSet<String>,
}

pub(crate) fn collect_standalone_title_reviews(
    state: &CoreState,
    title_id: &str,
    viewer_id: Option<&str>,
) -> Result<Vec<PgReviewRow>, ApiError> {
    if is_market_reserved(title_id) {
        return Ok(Vec::new());
    }
    let blocked = snapshot_blocked_users(state, viewer_id)?;
    let hidden_overrides = snapshot_hidden_review_overrides(state)?;
    let (community_reviews, community_hidden, community_likes) =
        state.journal.run(state, &state.community, true, || {
            let guard = state.community.lock().map_err(|_| database_unavailable_503(CommunityLedger::NAME))?;
            let (mut revs, mut hidden_ids) = (Vec::new(), HashSet::new());
            for r in &guard.reviews {
                if r.title_id != title_id || is_market_reserved(&r.title_id) {
                    continue;
                }
                if r.hidden { hidden_ids.insert(r.id.clone()); } else { revs.push(r.clone()); }
            }
            let likes: Vec<(String, String)> = guard
                .review_likes
                .iter()
                .filter(|lk| !blocked.contains(&lk.user_id))
                .map(|lk| (lk.review_id.clone(), lk.user_id.clone()))
                .collect();
            Ok((revs, hidden_ids, likes))
        })?;

    let mut merged: HashMap<String, CandidateReview> = HashMap::new();
    for (rv, likers) in state.storage.list_me_reviews_for_title(title_id) {
        if rv.hidden
            || is_market_reserved(&rv.title_id)
            || hidden_overrides.contains(&rv.id)
            || community_hidden.contains(&rv.id)
            || blocked.contains(&rv.user_id)
        {
            continue;
        }
        let created_at_ms = parse_iso8601_ms(&rv.created_at).map(|ms| ms.max(0) as u64).unwrap_or(0);
        let liker_set: HashSet<String> = likers.into_iter().filter(|uid| !blocked.contains(uid)).collect();
        merged.insert(rv.id.clone(), CandidateReview {
            id: rv.id, user_id: rv.user_id, rating_x10: rv.rating_x10, text: rv.text,
            tags: rv.tags, spoiler: rv.spoiler, created_at_ms, created_at: rv.created_at, likers: liker_set,
        });
    }
    for r in community_reviews {
        if hidden_overrides.contains(&r.id) || blocked.contains(&r.user_id) {
            continue;
        }
        merged.entry(r.id.clone()).or_insert_with(|| CandidateReview {
            id: r.id, user_id: r.user_id, rating_x10: r.rating_x10, text: r.text,
            tags: r.tags, spoiler: r.spoiler, created_at_ms: r.created_at_ms,
            created_at: format_iso8601_utc(r.created_at_ms), likers: HashSet::new(),
        });
    }
    for (review_id, liker_id) in community_likes {
        if let Some(entry) = merged.get_mut(&review_id) {
            entry.likers.insert(liker_id);
        }
    }

    let mut list: Vec<CandidateReview> = merged.into_values().collect();
    list.sort_by(|a, b| {
        b.created_at_ms.cmp(&a.created_at_ms).then_with(|| b.created_at.cmp(&a.created_at)).then_with(|| b.id.cmp(&a.id))
    });
    list.truncate(MAX_TITLE_REVIEWS);

    let author_ids: Vec<&str> = list.iter().map(|r| r.user_id.as_str()).collect();
    let profiles = state.domain_profiles(author_ids, false)?;
    Ok(list.into_iter().map(|r| {
        let prof = profiles.get(&r.user_id);
        let author = prof.and_then(|p| p.name.as_deref()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("익명").to_string();
        let avatar = prof.and_then(|p| p.avatar.as_deref()).map(str::trim).filter(|s| !s.is_empty()).unwrap_or("#7c5cfc").to_string();
        PgReviewRow {
            id: r.id, user_id: r.user_id, author, avatar, rating_x10: r.rating_x10,
            text: r.text, tags: r.tags, spoiler: r.spoiler, likes: r.likers.len() as u64, created_at: r.created_at,
        }
    }).collect())
}

pub(crate) fn count_standalone_public_reviews(state: &CoreState) -> u64 {
    let hidden_overrides = snapshot_hidden_review_overrides(state).unwrap_or_default();
    let (community_public, community_hidden) = state
        .journal
        .run(state, &state.community, true, || {
            let guard = state
                .community
                .lock()
                .map_err(|_| database_unavailable_503(CommunityLedger::NAME))?;
            let (mut public_ids, mut hidden_ids) = (Vec::new(), HashSet::new());
            for r in &guard.reviews {
                if is_market_reserved(&r.title_id) {
                    continue;
                }
                if r.hidden {
                    hidden_ids.insert(r.id.clone());
                } else {
                    public_ids.push(r.id.clone());
                }
            }
            Ok((public_ids, hidden_ids))
        })
        .unwrap_or_default();
    let mut visible: HashSet<String> = state.storage.list_public_me_review_ids().into_iter().collect();
    visible.extend(community_public);
    visible.retain(|id| !hidden_overrides.contains(id) && !community_hidden.contains(id));
    visible.len() as u64
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::sign_session_jwt;
    use crate::catalog_store::CatalogTitle;
    use crate::config::ServerConfig;
    use crate::crypto::unix_timestamp_ms;
    use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, ResponseBody};
    use crate::routes::community::types::{CommunityReviewLikeRecord, CommunityReviewRecord};
    use crate::routes::dispatch_request;
    use crate::routes::messaging::MessageBlockRecord;
    use crate::storage::InMemoryStorage;
    use crate::storage_domain_types::MeReviewInput;
    use crate::storage_types::UserRecord;
    use bytes::Bytes;
    use serde_json::{json, Value};
    use std::collections::BTreeSet;
    use std::sync::Arc;

    fn seed_user(state: &CoreState, id: &str, name: &str, avatar: &str) {
        let _ = state.storage.create_user(UserRecord {
            id: id.into(), email: format!("{id}@example.test"), name: Some(name.into()),
            image: None, avatar: avatar.into(), role: "user".into(), password_hash: None,
            email_verified_at: Some("2026-01-01T00:00:00.000Z".into()), status: "active".into(),
            session_version: 1, linked_providers: BTreeSet::new(), created_at: "2026-01-01T00:00:00.000Z".into(),
            bio: None, creator_role_profile: None, region_settings: None, deleted_at: None,
        });
    }

    fn send(state: &CoreState, method: HttpMethod, path: &str, viewer: Option<&str>) -> (u16, Vec<(String, String)>, Value) {
        let (p, lower, rq, q) = parse_request_target(path);
        let headers = viewer.map(|uid| {
            vec![("x-user-id".into(), sign_session_jwt(uid, 1, &state.config.auth_session_secret, unix_timestamp_ms()))]
        }).unwrap_or_default();
        let req = HttpRequest { method, raw_target: path.into(), path: p, normalized_lower_path: lower, raw_query: rq, query: q, headers, body: Bytes::new() };
        let res = dispatch_request(&req, state);
        let body = match res.body { ResponseBody::Bytes(b) => serde_json::from_slice(&b).unwrap_or(Value::Null), _ => Value::Null };
        let headers = res.headers.into_iter().map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
        (res.status, headers, body)
    }

    #[test]
    fn standalone_reviews_merge_dedup_bidirectional_block_override_head_detail_and_home() {
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        let state = CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory");
        let titles: Vec<CatalogTitle> = serde_json::from_value(json!([
            { "id": "t-1", "slug": "t-1", "type": "webtoon", "title": "작품1", "stats": { "ratingAvg": 4.2 } },
            { "id": "t-empty", "slug": "t-empty", "type": "webtoon", "title": "빈작품", "stats": { "ratingAvg": 4.8 } }
        ])).unwrap();
        state.catalog.seed_for_test(titles);
        for (id, n, av) in [("u1", "작가1", "#111"), ("u2", "독자2", "#222"), ("u3", "차단됨1", "#333"), ("u4", "숨김작가", "#444"), ("u5", "차단됨2", "#555"), ("v1", "뷰어", "#666")] {
            seed_user(&state, id, n, av);
        }
        state.storage.upsert_me_review("u1", MeReviewInput { title_id: "t-1".into(), rating_x10: 45, text: "스토리지 리뷰".into(), tags: vec!["작화".into()], spoiler: false, created_at: "2026-12-20T10:00:00.000Z".into() }).unwrap();
        state.storage.upsert_me_review("u1", MeReviewInput { title_id: "toonspectrum:market-package:pkg1".into(), rating_x10: 50, text: "마켓".into(), tags: vec![], spoiler: false, created_at: "2026-12-21T10:00:00.000Z".into() }).unwrap();
        let me_rev_id = state.storage.list_me_reviews_for_title("t-1")[0].0.id.clone();
        state.storage.toggle_me_review_like("u2", &me_rev_id).unwrap();
        state.storage.toggle_me_review_like("u3", &me_rev_id).unwrap();
        {
            let mut comm = state.community.lock().unwrap();
            comm.reviews.push(CommunityReviewRecord { id: me_rev_id.clone(), user_id: "u1".into(), title_id: "t-1".into(), rating_x10: 45, text: "중복".into(), tags: vec![], spoiler: false, hidden: false, created_at_ms: 1_797_760_800_000 });
            comm.reviews.push(CommunityReviewRecord { id: "c-new".into(), user_id: "u2".into(), title_id: "t-1".into(), rating_x10: 50, text: "커뮤니티 최신".into(), tags: vec!["몰입".into()], spoiler: true, hidden: false, created_at_ms: 1_797_847_200_000 });
            comm.reviews.push(CommunityReviewRecord { id: "c-blk1".into(), user_id: "u3".into(), title_id: "t-1".into(), rating_x10: 30, text: "차단 대상1".into(), tags: vec![], spoiler: false, hidden: false, created_at_ms: 1_797_900_000_000 });
            comm.reviews.push(CommunityReviewRecord { id: "c-blk2".into(), user_id: "u5".into(), title_id: "t-1".into(), rating_x10: 30, text: "차단 대상2".into(), tags: vec![], spoiler: false, hidden: false, created_at_ms: 1_797_905_000_000 });
            comm.reviews.push(CommunityReviewRecord { id: "c-ov".into(), user_id: "u4".into(), title_id: "t-1".into(), rating_x10: 20, text: "관리자 숨김".into(), tags: vec![], spoiler: false, hidden: false, created_at_ms: 1_797_910_000_000 });
            comm.reviews.push(CommunityReviewRecord { id: "c-mkt".into(), user_id: "u2".into(), title_id: "toonspectrum:market-package:pkg2".into(), rating_x10: 50, text: "마켓2".into(), tags: vec![], spoiler: false, hidden: false, created_at_ms: 1_797_920_000_000 });
            comm.review_likes.push(CommunityReviewLikeRecord { review_id: me_rev_id.clone(), user_id: "u2".into(), created_at_ms: 1_797_847_200_000 });
            comm.review_likes.push(CommunityReviewLikeRecord { review_id: "c-new".into(), user_id: "u3".into(), created_at_ms: 1_797_847_200_000 });
            comm.review_likes.push(CommunityReviewLikeRecord { review_id: "c-new".into(), user_id: "u5".into(), created_at_ms: 1_797_847_200_000 });
        }
        state.admin_console.lock().unwrap().content_visibility_overrides.insert("review:c-ov".into(), true);
        {
            let mut msg = state.messaging.lock().unwrap();
            msg.blocks.push(MessageBlockRecord { blocker_id: "u3".into(), blocked_user_id: "v1".into(), created_at_ms: 1_797_000_000_000 });
            msg.blocks.push(MessageBlockRecord { blocker_id: "v1".into(), blocked_user_id: "u5".into(), created_at_ms: 1_797_000_000_000 });
        }

        let (st, hdrs, list) = send(&state, HttpMethod::Get, "/api/titles/t-1/reviews", Some("v1"));
        assert_eq!(st, 200);
        assert!(hdrs.iter().any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == "private, no-store, max-age=0"));
        assert!(hdrs.iter().any(|(k, v)| k.eq_ignore_ascii_case("vary") && v.contains("Cookie") && v.contains("X-User-Id")));
        let arr = list.as_array().unwrap();
        assert_eq!(arr.len(), 2);
        assert_eq!(arr[0]["id"], json!("c-new"));
        assert_eq!(arr[0]["likes"], json!(0));
        assert_eq!(arr[0].get("progress"), None);
        assert_eq!(arr[0].get("titleId"), None);
        assert_eq!(arr[1]["id"], json!(me_rev_id));
        assert_eq!(arr[1]["likes"], json!(1));
        assert_eq!(arr[1]["author"], json!("작가1"));

        assert_eq!(send(&state, HttpMethod::Head, "/api/titles/t-1/reviews", None).0, 200);
        assert_eq!(send(&state, HttpMethod::Get, "/api/titles/toonspectrum:market-package:pkg1/reviews", None).2, json!([]));

        let (_, _, detail) = send(&state, HttpMethod::Get, "/api/titles/t-1", Some("v1"));
        assert_eq!(detail["reviewCount"], json!(2));
        assert_eq!(detail["reviewAvg"], json!(4.8));
        assert_eq!(detail["reviews"][0]["progress"], json!("정주행중"));
        let (_, _, empty_detail) = send(&state, HttpMethod::Get, "/api/titles/t-empty", None);
        assert_eq!(empty_detail["reviewCount"], json!(0));
        assert_eq!(empty_detail["reviewAvg"], json!(4.8));
        let (_, _, home) = send(&state, HttpMethod::Get, "/api/home", None);
        assert_eq!(home["stats"]["reviews"], json!(4));

        // 관리자 숨김 override가 me_reviews 단독 리뷰도 /api/home stats.reviews에서 제외해야 한다.
        state.storage.upsert_me_review("u2", MeReviewInput {
            title_id: "t-empty".into(), rating_x10: 40, text: "단독 me 리뷰".into(),
            tags: vec![], spoiler: false, created_at: "2026-12-22T10:00:00.000Z".into(),
        }).unwrap();
        let solo_me_id = state.storage.list_me_reviews_for_title("t-empty")[0].0.id.clone();
        assert_eq!(send(&state, HttpMethod::Get, "/api/home", None).2["stats"]["reviews"], json!(5));
        state.admin_console.lock().unwrap().content_visibility_overrides.insert(format!("review:{solo_me_id}"), true);
        assert_eq!(send(&state, HttpMethod::Get, "/api/home", None).2["stats"]["reviews"], json!(4));

        // community 원장에서 hidden=true로 표시된 중복 ID도 me_reviews 집계에서 제외해야 한다.
        {
            let mut comm = state.community.lock().unwrap();
            for r in &mut comm.reviews {
                if r.id == me_rev_id {
                    r.hidden = true;
                }
            }
        }
        assert_eq!(send(&state, HttpMethod::Get, "/api/home", None).2["stats"]["reviews"], json!(3));
    }
}
