#![forbid(unsafe_code)]
//! `creator-ecosystem` 17개 엔드포인트(DB 16개 PG17 직접 쿼리 + 외부 도서관 소장 XML 1개) 디스패치.

use std::net::IpAddr;

use serde_json::{json, Value};

use super::{dto, holdings};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::{creator_ecosystem as pg_eco, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;
use crate::routes::creator_studio_store::{no_store_json, parse_json};
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

const DOMAIN: &str = "creator-ecosystem";
const PRIVATE_NO_STORE: &str = "private, no-store, max-age=0";
const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const VALID_SESSION_REQUIRED_MSG: &str = "유효한 로그인 세션이 필요해요.";
const OPERATOR_REQUIRED_MSG: &str = "운영자 권한이 필요해요.";
const CHECK_ACTIVE_USER_SQL: &str =
    r#"SELECT 1 FROM public."user" WHERE "id" = $1::text AND "status" = 'active' LIMIT 1"#;
const CHECK_OPERATOR_SQL: &str = r#"SELECT 1 FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND LOWER("role") IN ('admin', 'operator') LIMIT 1"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Route<'a> {
    LibraryHoldings,
    AdminVerificationQueue,
    AdminReviewVerification { user_id: &'a str },
    PublicCreators,
    GetPreferences,
    PutPreferences,
    GetBusinessProfile,
    PutBusinessProfile,
    SubmitBusinessVerification,
    CreateProposal,
    ProposalInbox,
    ProposalSent,
    UpdateProposalStatus { proposal_id: &'a str },
    ListCollection,
    AddCollectionItem,
    UpdateCollectionItem { item_id: &'a str },
    DeleteCollectionItem { item_id: &'a str },
    Unmatched { admin: bool },
}

fn private_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), PRIVATE_NO_STORE.into()));
    err
}

fn private_no_store_json(status: u16, value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(status, value);
    res.set_header("Cache-Control", PRIVATE_NO_STORE);
    res
}

fn require_pool(state: &CoreState) -> Result<&PgRwPool, ApiError> {
    state
        .pg_rw
        .as_deref()
        .ok_or_else(|| private_no_store_err(database_unavailable_503(DOMAIN)))
}

fn log_pg_rw_error(kind: &str) {
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_creator_ecosystem_unavailable",
            "domain": DOMAIN,
            "kind": kind,
        })
    );
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => match code {
            Some(c) => ApiError::conflict(&c, &message, details),
            None => {
                let mut body = json!({
                    "statusCode": 409,
                    "error": "Conflict",
                    "message": message,
                });
                if let (Some(map), Some(Value::Object(extra))) = (body.as_object_mut(), details) {
                    for (k, v) in extra {
                        map.insert(k, v);
                    }
                }
                ApiError::new(409, body)
            }
        },
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "message": m,
            }),
        ),
        PgRwError::Unavailable(_) => {
            log_pg_rw_error("unavailable");
            database_unavailable_503(DOMAIN)
        }
        PgRwError::InvalidConfig(_) => {
            log_pg_rw_error("invalid_config");
            database_unavailable_503(DOMAIN)
        }
    };
    private_no_store_err(mapped)
}

fn require_actor_id(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .filter(|id| !id.trim().is_empty() && !id.contains('\0'))
        .ok_or_else(|| private_no_store_err(ApiError::forbidden(LOGIN_REQUIRED_MSG)))
}

fn preflight_access(pool: &PgRwPool, actor_id: &str, admin: bool) -> Result<(), ApiError> {
    let uid = dto::line(actor_id, 200);
    let (sql, denied_msg) = if admin {
        (CHECK_OPERATOR_SQL, OPERATOR_REQUIRED_MSG)
    } else {
        (CHECK_ACTIVE_USER_SQL, VALID_SESSION_REQUIRED_MSG)
    };
    if uid.is_empty() || uid.contains('\0') {
        return Err(private_no_store_err(ApiError::forbidden(denied_msg)));
    }
    pool.with_query_client(move |client| {
        Box::pin(async move {
            if client
                .query_opt(sql, &[&uid])
                .await
                .map_err(|e| PgRwError::Unavailable(redact_pg_error_text(&e.to_string(), "")))?
                .is_none()
            {
                return Err(PgRwError::Forbidden(denied_msg.into()));
            }
            Ok(())
        })
    })
    .map_err(map_pg_rw_error)
}

fn match_route<'a>(method: &HttpMethod, path: &'a str) -> Option<Route<'a>> {
    use HttpMethod::{Delete, Get, Head, Patch, Post, Put};
    if !path.starts_with('/') {
        return None;
    }
    let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    let (admin, rest) = if segs.len() >= 4
        && segs[0].eq_ignore_ascii_case("api")
        && segs[1].eq_ignore_ascii_case("admin")
        && segs[2].eq_ignore_ascii_case("creator-ecosystem")
    {
        (true, &segs[3..])
    } else if segs.len() >= 3
        && segs[0].eq_ignore_ascii_case("api")
        && segs[1].eq_ignore_ascii_case("creator-ecosystem")
    {
        (false, &segs[2..])
    } else {
        return None;
    };
    let lower: Vec<String> = rest.iter().map(|s| s.to_ascii_lowercase()).collect();
    let lower_refs: Vec<&str> = lower.iter().map(String::as_str).collect();
    let route = match (admin, method, lower_refs.as_slice()) {
        (false, Get | Head, ["library", "holdings"]) => Route::LibraryHoldings,
        (true, Get | Head, ["business-verifications"]) => Route::AdminVerificationQueue,
        (true, Patch, ["business-verifications", _]) => {
            Route::AdminReviewVerification { user_id: rest[1] }
        }
        (false, Get | Head, ["collaboration", "creators"]) => Route::PublicCreators,
        (false, Get | Head, ["collaboration", "me", "preferences"]) => Route::GetPreferences,
        (false, Put, ["collaboration", "me", "preferences"]) => Route::PutPreferences,
        (false, Get | Head, ["collaboration", "me", "business-profile"]) => {
            Route::GetBusinessProfile
        }
        (false, Put, ["collaboration", "me", "business-profile"]) => Route::PutBusinessProfile,
        (
            false,
            Post,
            ["collaboration", "me", "business-profile", "submit-verification"],
        ) => Route::SubmitBusinessVerification,
        (false, Post, ["collaboration", "proposals"]) => Route::CreateProposal,
        (false, Get | Head, ["collaboration", "me", "inbox"]) => Route::ProposalInbox,
        (false, Get | Head, ["collaboration", "me", "sent"]) => Route::ProposalSent,
        (false, Patch, ["collaboration", "proposals", _, "status"]) => {
            Route::UpdateProposalStatus {
                proposal_id: rest[2],
            }
        }
        (false, Get | Head, ["library", "me"]) => Route::ListCollection,
        (false, Post, ["library", "me", "items"]) => Route::AddCollectionItem,
        (false, Patch, ["library", "me", "items", _]) => {
            Route::UpdateCollectionItem { item_id: rest[3] }
        }
        (false, Delete, ["library", "me", "items", _]) => {
            Route::DeleteCollectionItem { item_id: rest[3] }
        }
        _ => Route::Unmatched { admin },
    };
    Some(route)
}

pub(super) fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &CoreState,
    peer: Option<IpAddr>,
) -> Result<Option<HttpResponse>, ApiError> {
    let Some(route) = match_route(&req.method, &req.path) else {
        return Ok(None);
    };
    if matches!(route, Route::LibraryHoldings) {
        return holdings::fetch(req, state, peer).map(Some);
    }
    let pool = require_pool(state)?;
    if matches!(route, Route::PublicCreators) {
        let data = pg_eco::list_discoverable_creators(
            pool,
            &pg_eco::DiscoverableCreatorsFilter::default(),
        )
        .map_err(map_pg_rw_error)?;
        return Ok(Some(no_store_json(200, &data)));
    }
    let (status, data) = dispatch_authenticated(pool, req, ctx, route)?;
    Ok(Some(private_no_store_json(status, &data)))
}

fn dispatch_authenticated(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    route: Route<'_>,
) -> Result<(u16, Value), ApiError> {
    let actor = require_actor_id(ctx)?;
    match route {
        Route::AdminVerificationQueue => {
            let data = pg_eco::list_business_verifications(pool, actor, req.query_first("status"))
                .map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::AdminReviewVerification { user_id } => {
            preflight_access(pool, actor, true)?;
            let body = parse_json(req).map_err(private_no_store_err)?;
            let status = body.get("status").and_then(Value::as_str).unwrap_or("");
            let note = body.get("reviewNote").and_then(Value::as_str).unwrap_or("");
            let data = pg_eco::review_business_verification(pool, actor, user_id, status, note)
                .map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::GetPreferences => {
            let data = pg_eco::get_preferences(pool, actor).map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::PutPreferences => {
            preflight_access(pool, actor, false)?;
            let body = parse_json(req).map_err(private_no_store_err)?;
            let data = pg_eco::put_preferences(pool, actor, &body).map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::GetBusinessProfile => {
            let data = pg_eco::get_business_profile(pool, actor).map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::PutBusinessProfile => {
            preflight_access(pool, actor, false)?;
            let body = parse_json(req).map_err(private_no_store_err)?;
            let data = pg_eco::put_business_profile(pool, actor, &body).map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::SubmitBusinessVerification => {
            let data =
                pg_eco::submit_business_verification(pool, actor).map_err(map_pg_rw_error)?;
            Ok((201, data))
        }
        Route::CreateProposal => {
            preflight_access(pool, actor, false)?;
            let body = parse_json(req).map_err(private_no_store_err)?;
            let data = pg_eco::create_proposal(pool, actor, &body).map_err(map_pg_rw_error)?;
            Ok((201, data))
        }
        Route::ProposalInbox => {
            let data = pg_eco::list_inbox_proposals(pool, actor).map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::ProposalSent => {
            let data = pg_eco::list_sent_proposals(pool, actor).map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::UpdateProposalStatus { proposal_id } => {
            preflight_access(pool, actor, false)?;
            let body = parse_json(req).map_err(private_no_store_err)?;
            let status = body.get("status").and_then(Value::as_str).unwrap_or("");
            let data = pg_eco::update_proposal_status(pool, actor, proposal_id, status)
                .map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::ListCollection => {
            let data = pg_eco::list_collection_items(pool, actor).map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::AddCollectionItem => {
            preflight_access(pool, actor, false)?;
            let body = parse_json(req).map_err(private_no_store_err)?;
            let data = pg_eco::add_collection_item(pool, actor, &body).map_err(map_pg_rw_error)?;
            Ok((201, data))
        }
        Route::UpdateCollectionItem { item_id } => {
            preflight_access(pool, actor, false)?;
            let body = parse_json(req).map_err(private_no_store_err)?;
            let data = pg_eco::update_collection_item(pool, actor, item_id, &body)
                .map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::DeleteCollectionItem { item_id } => {
            let data =
                pg_eco::delete_collection_item(pool, actor, item_id).map_err(map_pg_rw_error)?;
            Ok((200, data))
        }
        Route::Unmatched { admin } => {
            preflight_access(pool, actor, admin)?;
            Err(private_no_store_err(ApiError::not_found(
                "Cannot handle route",
            )))
        }
        Route::LibraryHoldings | Route::PublicCreators => {
            unreachable!("public creator-ecosystem route handled before auth")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::storage::InMemoryStorage;
    use std::collections::HashMap;
    use std::net::TcpListener;
    use std::sync::Arc;

    fn make_req(method: HttpMethod, path: &str, query: &[(&str, &str)], body: &[u8]) -> HttpRequest {
        let mut query_map: HashMap<String, Vec<String>> = HashMap::new();
        for (k, v) in query {
            query_map.entry((*k).into()).or_default().push((*v).into());
        }
        HttpRequest {
            method,
            raw_target: path.into(),
            path: path.into(),
            normalized_lower_path: path.to_ascii_lowercase(),
            raw_query: String::new(),
            query: query_map,
            headers: Vec::new(),
            body: bytes::Bytes::copy_from_slice(body),
        }
    }

    fn header_value<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
        headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_str())
    }

    fn response_header_value<'a>(res: &'a HttpResponse, name: &str) -> Option<&'a str> {
        res.headers
            .iter()
            .find(|(k, _)| k.eq_ignore_ascii_case(name))
            .map(|(_, v)| v.as_ref())
    }

    fn anon_ctx() -> RequestContext {
        RequestContext {
            request_id: "req-eco-test".into(),
            auth_user: None,
            auth_source: None,
        }
    }

    fn session_ctx(user_id: &str) -> RequestContext {
        RequestContext {
            request_id: "req-eco-auth".into(),
            auth_user: Some(VerifiedSession {
                user_id: user_id.into(),
                session_version: 1,
                expires_at_ms: 9_999_999_999,
            }),
            auth_source: None,
        }
    }

    fn test_state() -> CoreState {
        let cfg = ServerConfig::from_env_map(|_| None).unwrap();
        CoreState::with_storage(cfg, Arc::new(InMemoryStorage::new()), "in-memory")
    }

    #[test]
    fn collapses_double_slashes_matches_ascii_case_insensitively_and_preserves_ids() {
        use HttpMethod::{Delete, Get, Head, Patch, Post, Put};
        let cases = [
            (
                Get,
                "/api//Creator-Ecosystem///Library//Holdings/",
                Some(Route::LibraryHoldings),
            ),
            (
                Head,
                "/API/creator-ecosystem/library/holdings",
                Some(Route::LibraryHoldings),
            ),
            (
                Get,
                "/api//ADMIN//Creator-Ecosystem//Business-Verifications/",
                Some(Route::AdminVerificationQueue),
            ),
            (
                Patch,
                "/api//admin///CREATOR-ECOSYSTEM//business-verifications//UserAbC_01",
                Some(Route::AdminReviewVerification {
                    user_id: "UserAbC_01",
                }),
            ),
            (
                Get,
                "/api//creator-ecosystem//Collaboration//Creators",
                Some(Route::PublicCreators),
            ),
            (
                Head,
                "/api/creator-ecosystem//collaboration/me/preferences",
                Some(Route::GetPreferences),
            ),
            (
                Put,
                "/api/creator-ecosystem//collaboration//ME//Preferences",
                Some(Route::PutPreferences),
            ),
            (
                Get,
                "/api/creator-ecosystem/collaboration/me//business-profile",
                Some(Route::GetBusinessProfile),
            ),
            (
                Put,
                "/api//creator-ecosystem/collaboration/me/Business-Profile",
                Some(Route::PutBusinessProfile),
            ),
            (
                Post,
                "/api/creator-ecosystem//collaboration/me/business-profile//Submit-Verification",
                Some(Route::SubmitBusinessVerification),
            ),
            (
                Post,
                "/api//creator-ecosystem//collaboration//Proposals",
                Some(Route::CreateProposal),
            ),
            (
                Get,
                "/api/creator-ecosystem//collaboration/me//Inbox",
                Some(Route::ProposalInbox),
            ),
            (
                Get,
                "/api/creator-ecosystem//collaboration/me//Sent",
                Some(Route::ProposalSent),
            ),
            (
                Patch,
                "/api//creator-ecosystem//collaboration//Proposals//PropXyZ_99//STATUS",
                Some(Route::UpdateProposalStatus {
                    proposal_id: "PropXyZ_99",
                }),
            ),
            (
                Get,
                "/api/creator-ecosystem//Library//Me",
                Some(Route::ListCollection),
            ),
            (
                Post,
                "/api/creator-ecosystem//library/me//Items",
                Some(Route::AddCollectionItem),
            ),
            (
                Patch,
                "/api//creator-ecosystem//library//me//items//ItemQrs_42",
                Some(Route::UpdateCollectionItem {
                    item_id: "ItemQrs_42",
                }),
            ),
            (
                Delete,
                "/api//creator-ecosystem//library//me//items//ItemDel_77",
                Some(Route::DeleteCollectionItem {
                    item_id: "ItemDel_77",
                }),
            ),
            (
                Patch,
                "/api/creator-ecosystem/collaboration/proposals//status",
                Some(Route::Unmatched { admin: false }),
            ),
            (
                Patch,
                "/api/admin/creator-ecosystem/business-verifications//",
                Some(Route::Unmatched { admin: true }),
            ),
            (
                Post,
                "/api/creator-ecosystem/library/holdings",
                Some(Route::Unmatched { admin: false }),
            ),
            (Get, "/api/creator-ecosystem", None),
            (Get, "/api/admin/creator-ecosystem", None),
            (Get, "api/creator-ecosystem/library/me", None),
            (Get, "/api/other/creator-ecosystem/library/me", None),
        ];
        for (method, path, expected) in cases {
            assert_eq!(match_route(&method, path), expected, "{method:?} {path}");
        }
    }

    #[test]
    fn maps_pg_rw_errors_and_enforces_private_no_store_headers() {
        let mut preexisting = ApiError::bad_request("invalid");
        preexisting
            .headers
            .push(("cache-control".into(), "public, max-age=60".into()));
        let replaced = private_no_store_err(preexisting);
        assert_eq!(
            replaced
                .headers
                .iter()
                .filter(|(k, _)| k.eq_ignore_ascii_case("cache-control"))
                .count(),
            1
        );
        assert_eq!(
            header_value(&replaced.headers, "cache-control"),
            Some(PRIVATE_NO_STORE)
        );

        let err_cases = [
            (PgRwError::Unauthorized("unauth".into()), 401),
            (PgRwError::Forbidden("forbidden".into()), 403),
            (PgRwError::NotFound("missing".into()), 404),
            (PgRwError::BadRequest("bad".into()), 400),
            (PgRwError::RateLimited("slow down".into()), 429),
            (
                PgRwError::Unavailable("postgres://user:secret@host/db".into()),
                503,
            ),
            (PgRwError::InvalidConfig("bad-secret-dsn".into()), 503),
        ];
        for (err, expected_status) in err_cases {
            let mapped = map_pg_rw_error(err);
            assert_eq!(mapped.status, expected_status);
            assert_eq!(
                header_value(&mapped.headers, "cache-control"),
                Some(PRIVATE_NO_STORE)
            );
            if expected_status == 503 {
                assert_eq!(mapped.body["code"], json!("DATABASE_UNAVAILABLE"));
                assert_eq!(mapped.body["capability"], json!(DOMAIN));
                assert!(!mapped.body.to_string().contains("secret"));
            }
        }

        let coded_conflict = map_pg_rw_error(PgRwError::Conflict {
            code: Some("eco_conflict".into()),
            message: "conflict".into(),
            details: Some(json!({ "field": "isbn13" })),
        });
        assert_eq!(coded_conflict.status, 409);
        assert_eq!(coded_conflict.body["code"], json!("eco_conflict"));
        assert_eq!(coded_conflict.body["field"], json!("isbn13"));
        assert_eq!(
            header_value(&coded_conflict.headers, "cache-control"),
            Some(PRIVATE_NO_STORE)
        );

        let plain_conflict = map_pg_rw_error(PgRwError::Conflict {
            code: None,
            message: "plain".into(),
            details: Some(json!({ "extra": true })),
        });
        assert_eq!(plain_conflict.status, 409);
        assert_eq!(plain_conflict.body["extra"], json!(true));
        assert_eq!(
            header_value(&plain_conflict.headers, "cache-control"),
            Some(PRIVATE_NO_STORE)
        );

        let private_res = private_no_store_json(201, &json!({}));
        assert_eq!(private_res.status, 201);
        assert_eq!(
            response_header_value(&private_res, "cache-control"),
            Some(PRIVATE_NO_STORE)
        );
        let public_res = no_store_json(200, &json!({}));
        assert_eq!(public_res.status, 200);
        assert_eq!(
            response_header_value(&public_res, "cache-control"),
            Some("no-store, max-age=0")
        );
    }

    #[test]
    fn fails_closed_503_for_all_db_routes_and_skips_pg_rw_for_holdings() {
        let state = test_state();
        assert!(state.pg_rw.is_none());

        let holdings_req = make_req(
            HttpMethod::Get,
            "/api//Creator-Ecosystem//library//holdings",
            &[("isbn", "invalid")],
            b"",
        );
        let Err(holdings_err) = handle(&holdings_req, &anon_ctx(), &state, None) else {
            panic!("invalid isbn returns 400 without pg_rw");
        };
        assert_eq!(holdings_err.status, 400);

        let db_routes = [
            (HttpMethod::Get, "/api/admin/creator-ecosystem/business-verifications"),
            (HttpMethod::Patch, "/api/admin/creator-ecosystem/business-verifications/User1"),
            (HttpMethod::Get, "/api/creator-ecosystem/collaboration/creators"),
            (HttpMethod::Get, "/api/creator-ecosystem/collaboration/me/preferences"),
            (HttpMethod::Put, "/api/creator-ecosystem/collaboration/me/preferences"),
            (HttpMethod::Get, "/api/creator-ecosystem/collaboration/me/business-profile"),
            (HttpMethod::Put, "/api/creator-ecosystem/collaboration/me/business-profile"),
            (HttpMethod::Post, "/api/creator-ecosystem/collaboration/me/business-profile/submit-verification"),
            (HttpMethod::Post, "/api/creator-ecosystem/collaboration/proposals"),
            (HttpMethod::Get, "/api/creator-ecosystem/collaboration/me/inbox"),
            (HttpMethod::Get, "/api/creator-ecosystem/collaboration/me/sent"),
            (HttpMethod::Patch, "/api/creator-ecosystem/collaboration/proposals/P1/status"),
            (HttpMethod::Get, "/api/creator-ecosystem/library/me"),
            (HttpMethod::Post, "/api/creator-ecosystem/library/me/items"),
            (HttpMethod::Patch, "/api/creator-ecosystem/library/me/items/I1"),
            (HttpMethod::Delete, "/api/creator-ecosystem/library/me/items/I1"),
        ];
        for (method, path) in db_routes {
            let req = make_req(method, path, &[], b"{invalid");
            let Err(err) = handle(&req, &anon_ctx(), &state, None) else {
                panic!("expected 503 for {path}");
            };
            assert_eq!(err.status, 503, "{path}");
            assert_eq!(err.body["code"], json!("DATABASE_UNAVAILABLE"));
            assert_eq!(err.body["capability"], json!(DOMAIN));
            assert_eq!(
                header_value(&err.headers, "cache-control"),
                Some(PRIVATE_NO_STORE)
            );
        }
    }

    #[test]
    fn rejects_missing_or_blank_session_before_body_parse() {
        for bad_ctx in [anon_ctx(), session_ctx("   "), session_ctx("u\0bad")] {
            let err = require_actor_id(&bad_ctx).expect_err("must reject");
            assert_eq!(err.status, 403);
            assert_eq!(
                header_value(&err.headers, "cache-control"),
                Some(PRIVATE_NO_STORE)
            );
        }
        assert_eq!(require_actor_id(&session_ctx("UserAbC")).unwrap(), "UserAbC");

        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);
        let pool = PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("postgres://u:pw@127.0.0.1:{port}/app?sslmode=disable"),
            max_size: 1,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .unwrap();
        let bad_json = make_req(
            HttpMethod::Put,
            "/api/creator-ecosystem/collaboration/me/preferences",
            &[],
            b"{not-json",
        );
        let err = dispatch_authenticated(&pool, &bad_json, &anon_ctx(), Route::PutPreferences)
            .expect_err("auth must run before JSON parse");
        assert_eq!(err.status, 403);
        assert_eq!(
            header_value(&err.headers, "cache-control"),
            Some(PRIVATE_NO_STORE)
        );
    }
}
