#![forbid(unsafe_code)]
//! `catalog_kmas_book` 단위 테스트.

use super::*;
use crate::aes_gcm::VerifiedSession;
use crate::catalog_store::CatalogTitle;
use crate::config::ServerConfig;
use crate::http_types::{parse_request_target, ResponseBody};
use crate::outbound_http::OutboundResponse;
use crate::storage::{CoreStorage, InMemoryStorage};
use crate::storage_types::UserRecord;
use bytes::Bytes;
use std::collections::BTreeSet;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc};

fn make_req(method: HttpMethod, target: &str, headers: Vec<(&str, &str)>) -> HttpRequest {
    let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
    HttpRequest {
        method,
        raw_target: target.into(),
        path,
        normalized_lower_path,
        raw_query,
        query,
        headers: headers
            .into_iter()
            .map(|(k, v)| (k.into(), v.into()))
            .collect(),
        body: Bytes::new(),
    }
}

fn hdr<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
    res.headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case(name))
        .map(|(_, v)| v.as_ref())
}

fn body_json(res: &HttpResponse) -> Value {
    let ResponseBody::Bytes(ref b) = res.body else {
        panic!("bytes");
    };
    serde_json::from_slice(b).unwrap()
}

fn anon_ctx() -> RequestContext {
    RequestContext {
        request_id: "kmas-req".into(),
        auth_user: None,
        auth_source: None,
    }
}

fn user_ctx(uid: &str) -> RequestContext {
    RequestContext {
        request_id: "kmas-req".into(),
        auth_user: Some(VerifiedSession {
            user_id: uid.into(),
            session_version: 1,
            expires_at_ms: u64::MAX,
        }),
        auth_source: None,
    }
}

struct StaticKmasOutbound {
    calls: AtomicUsize,
}

impl OutboundHttpClient for StaticKmasOutbound {
    fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        Ok(OutboundResponse {
            status: 200,
            headers: vec![("Content-Type".into(), "application/json".into())],
            body: Bytes::from(
                json!({
                    "result": { "resultState": "success" },
                    "itemList": [{
                        "prdctNm": "은하 웹툰",
                        "imageDownloadUrl": "https://www.kmas.or.kr/img/cover.png"
                    }]
                })
                .to_string(),
            ),
        })
    }
}

#[test]
fn m1_normalize_kmas_image_url_and_base_origin_reject_authority_tricks() {
    assert_eq!(
        normalize_kmas_image_url("https://kmas.or.kr/a.png").as_deref(),
        Some("https://kmas.or.kr/a.png")
    );
    assert_eq!(
        normalize_kmas_image_url("https://www.kmas.or.kr/a.png?v=1").as_deref(),
        Some("https://www.kmas.or.kr/a.png?v=1")
    );
    assert_eq!(
        normalize_kmas_image_url("https://cdn-1.sub.kmas.or.kr/img.jpg").as_deref(),
        Some("https://cdn-1.sub.kmas.or.kr/img.jpg")
    );
    for bad in [
        r"https://evil.com\.kmas.or.kr/x.png",
        "https://evil.com@www.kmas.or.kr/x.png",
        "https://www.kmas.or.kr:8443/x.png",
        "https://.kmas.or.kr/x.png",
        "https://-bad.kmas.or.kr/x.png",
        "https://bad-.kmas.or.kr/x.png",
        "https://a..kmas.or.kr/x.png",
        "https://www.kmas.or.kr /x.png",
        "https://www.kmas.or.kr\n/x.png",
        "https://notkmas.or.kr/x.png",
        "http://www.kmas.or.kr/x.png",
    ] {
        assert_eq!(normalize_kmas_image_url(bad), None, "must reject {bad:?}");
    }

    let stripped = resolve_kmas_base_origin(&|k| {
        (k == "KMAS_BASE_URL")
            .then(|| "https://www.kmas.or.kr/evil/path?foo=bar#frag".to_string())
    })
    .expect("allowlisted host");
    assert_eq!(stripped, "https://www.kmas.or.kr");

    assert!(resolve_kmas_base_origin(&|k| {
        (k == "KMAS_BASE_URL").then(|| "https://evil.com/x".to_string())
    })
    .is_err());
}

#[test]
fn l1_book_webtoons_requires_no_auth_user_and_no_sensitive_headers_for_public_cache() {
    let outbound = StaticKmasOutbound {
        calls: AtomicUsize::new(0),
    };
    let env = |k: &str| (k == "KMAS_PRV_KEY").then(|| "test-key".to_string());

    let pub_res = handle_book_webtoons_with_env(
        &make_req(HttpMethod::Get, "/API/KMAS/Book-Webtoons/?title=galaxy", vec![]),
        &anon_ctx(),
        &outbound,
        &env,
    )
    .unwrap()
    .unwrap();
    assert_eq!(hdr(&pub_res, "Cache-Control"), Some(KMAS_PUBLIC_CACHE));

    // Authenticated ctx.auth_user with NO headers must still be private, no-store!
    let ctx_authed = handle_book_webtoons_with_env(
        &make_req(HttpMethod::Get, "/api/kmas/book-webtoons?title=galaxy", vec![]),
        &user_ctx("u-1"),
        &outbound,
        &env,
    )
    .unwrap()
    .unwrap();
    assert_eq!(hdr(&ctx_authed, "Cache-Control"), Some(KMAS_PRIVATE_NO_STORE));

    // Anonymous ctx with sensitive header must be private, no-store!
    let hdr_authed = handle_book_webtoons_with_env(
        &make_req(
            HttpMethod::Get,
            "/api/kmas/book-webtoons?title=galaxy",
            vec![("Authorization", "Bearer tok")],
        ),
        &anon_ctx(),
        &outbound,
        &env,
    )
    .unwrap()
    .unwrap();
    assert_eq!(hdr(&hdr_authed, "Cache-Control"), Some(KMAS_PRIVATE_NO_STORE));
}

fn seed_user(storage: &InMemoryStorage, id: &str, role: &str) {
    storage.create_user(UserRecord {
        id: id.into(), email: format!("{id}@test.local"), name: Some(id.into()), image: None,
        avatar: "a".into(), role: role.into(), password_hash: None, email_verified_at: None,
        status: "active".into(), session_version: 1, linked_providers: BTreeSet::new(),
        created_at: "2026-01-01T00:00:00Z".into(), bio: None, creator_role_profile: None,
        region_settings: None, deleted_at: None,
    }).unwrap();
}

#[test]
fn m2_merge_in_flight_prevents_stampede_resets_on_error_and_reports_truthful_updated_zero() {
    struct BlockingOutbound {
        calls: AtomicUsize,
        entered_tx: Mutex<Option<mpsc::Sender<()>>>,
        release_rx: Mutex<mpsc::Receiver<()>>,
    }
    impl OutboundHttpClient for BlockingOutbound {
        fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            if let Some(tx) = self.entered_tx.lock().unwrap().take() {
                let _ = tx.send(());
            }
            let _ = self.release_rx.lock().unwrap().recv();
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from(
                    json!({
                        "result": { "resultState": "success" },
                        "itemList": [{ "prdctNm": "은하 웹툰" }]
                    })
                    .to_string(),
                ),
            })
        }
    }

    let (entered_tx, entered_rx) = mpsc::channel();
    let (release_tx, release_rx) = mpsc::channel();
    let outbound = Arc::new(BlockingOutbound {
        calls: AtomicUsize::new(0),
        entered_tx: Mutex::new(Some(entered_tx)),
        release_rx: Mutex::new(release_rx),
    });
    let storage = Arc::new(InMemoryStorage::new());
    seed_user(&storage, "adm-1", "admin");
    let state = Arc::new(
        CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            storage,
            "in-memory",
        )
        .with_outbound(outbound.clone()),
    );
    let sample: CatalogTitle = serde_json::from_value(json!({
        "id": "t-1", "slug": "t-1", "type": "webtoon", "title": "은하 웹툰",
        "author": "작가", "genres": ["판타지"], "tags": ["판타지"], "synopsis": "s",
        "releaseYear": 2026, "updateDays": ["월"],
        "availability": [{ "platformId": "naver", "pricing": "free" }],
        "stats": { "views": 100.0, "likes": 1.0, "bookmarks": 1.0, "ratingAvg": 5.0, "ratingCount": 1.0, "trendingScore": 1.0 },
        "featured": true
    }))
    .unwrap();
    state.catalog.seed_for_test(vec![sample]);

    // 1. Error path (invalid KMAS_BASE_URL) must reset in_flight via InFlightResetGuard!
    let err = handle_merge_on_access_with_env(
        &make_req(HttpMethod::Post, "/API/KMAS/Merge-On-Access/", vec![]),
        &anon_ctx(),
        &state,
        &|k| match k {
            "KMAS_PRV_KEY" => Some("key".into()),
            "KMAS_BASE_URL" => Some("https://evil.com".into()),
            _ => None,
        },
    )
    .err()
    .expect("invalid base url must fail");
    assert_eq!(err.status, 503);
    assert!(!state.kmas_merge.state.lock().unwrap().in_flight);

    // 2. Concurrent caller while merge is in_flight immediately returns 200 cached:true (0 extra outbound calls)!
    let state_bg = state.clone();
    let bg = std::thread::spawn(move || {
        handle_merge_on_access_with_env(
            &make_req(HttpMethod::Post, "/api/kmas/merge-on-access", vec![]),
            &anon_ctx(),
            &state_bg,
            &|k| (k == "KMAS_PRV_KEY").then(|| "key".into()),
        )
        .unwrap()
        .unwrap()
    });
    entered_rx.recv().expect("worker entered outbound");

    let concurrent = handle_merge_on_access_with_env(
        &make_req(HttpMethod::Post, "/api/kmas/merge-on-access?force=1", vec![]),
        &user_ctx("adm-1"),
        &state,
        &|k| (k == "KMAS_PRV_KEY").then(|| "key".into()),
    )
    .unwrap()
    .unwrap();
    assert_eq!(concurrent.status, 200);
    let cj = body_json(&concurrent);
    assert_eq!(cj["cached"], json!(true));
    assert_eq!(cj["updated"], json!(0));
    assert_eq!(outbound.calls.load(Ordering::SeqCst), 1);

    let _ = release_tx.send(());
    let first = bg.join().expect("worker join");
    let fj = body_json(&first);
    assert_eq!(fj["cached"], json!(false));
    assert_eq!(fj["attempted"], json!(1));
    assert_eq!(fj["matched"], json!(1));
    assert_eq!(fj["updated"], json!(0));
    assert!(!state.kmas_merge.state.lock().unwrap().in_flight);
}

#[test]
fn pg17_merge_force_fails_closed_without_pg_read_or_for_non_admin() {
    let storage = Arc::new(InMemoryStorage::new());
    seed_user(&storage, "adm-1", "admin");
    seed_user(&storage, "usr-1", "user");
    let outbound = Arc::new(StaticKmasOutbound { calls: AtomicUsize::new(0) });
    let mut state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(), storage.clone(), "pg17-direct",
    ).with_outbound(outbound.clone());
    state.config.runtime_mode = crate::config::CoreRuntimeMode::RustPg17Runtime;
    assert!(!is_admin_caller(&state, &anon_ctx()) && !is_admin_caller(&state, &user_ctx("usr-1")));
    assert!(!is_admin_caller(&state, &user_ctx("adm-1")));
    let mut mixed_cfg = ServerConfig::from_env_map(|_| None).unwrap();
    mixed_cfg.legacy_api_upstream_url = Some("http://127.0.0.1:49999".into());
    let mixed = CoreState::with_storage(mixed_cfg, storage, "in-memory");
    assert!(!mixed.rust_db_authoritative() && !is_admin_caller(&mixed, &user_ctx("adm-1")));
    let noop = handle_merge_on_access_with_env(
        &make_req(HttpMethod::Post, "/api/kmas/merge-on-access", vec![]), &anon_ctx(), &state, &|_| None,
    ).unwrap().unwrap();
    assert_eq!((noop.status, body_json(&noop)["enabled"].clone()), (200, json!(false)));
    state.kmas_merge.state.lock().unwrap().cache = Some(KmasMergeCacheEntry {
        completed_at_ms: unix_timestamp_ms(), attempted: 1, matched: 1, updated: 0,
    });
    let force_req = make_req(HttpMethod::Post, "/api/kmas/merge-on-access?force=1", vec![]);
    for ctx in [anon_ctx(), user_ctx("usr-1"), user_ctx("adm-1")] {
        let res = handle_merge_on_access_with_env(&force_req, &ctx, &state, &|k| (k == "KMAS_PRV_KEY").then(|| "key".into())).unwrap().unwrap();
        assert_eq!((res.status, body_json(&res)["cached"].clone()), (200, json!(true)));
    }
    assert_eq!(outbound.calls.load(Ordering::SeqCst), 0);
}
