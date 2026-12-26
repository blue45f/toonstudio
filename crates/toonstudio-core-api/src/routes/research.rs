//! `research` 모듈 순수 Rust 핸들러 (`GET /api/research/status`, `POST /api/research/{brief,existence-check,trend-digest}`).

use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;

pub use super::research_provider::ResearchState;
use super::research_provider::{
    active_cfg_and_codes, provider_fetch_page, provider_search, resolve_config, resolve_pricing,
    resolve_provider_name, truncate_chars, ErrorCodes, SearchResult,
};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::OutboundHttpClient;
use crate::security_middleware::{ApiError, RequestContext};

const OVERVIEW_SOURCE_CHARS: usize = 300;
const FETCH_EXCERPT_CHARS: usize = 500;
const EXISTENCE_CHECK_DISCLAIMER: &str =
    "이 결과는 공개 웹 검색에 걸린 자료의 나열일 뿐이며, 상표 등록 가능성이나 저작권 침해 여부를 판단한 법적 의견이 아니에요. 권리 판단이 필요하면 변리사나 변호사에게 확인하세요.";

pub fn handle(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &ResearchState,
    outbound: &dyn OutboundHttpClient,
) -> Result<Option<HttpResponse>, ApiError> {
    handle_with_env(req, ctx, state, outbound, &|k| std::env::var(k).ok())
}

pub fn handle_with_env(
    req: &HttpRequest,
    ctx: &RequestContext,
    state: &ResearchState,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.path.as_str()) {
        (HttpMethod::Get, "/api/research/status") => {
            let cfg = resolve_config(env);
            let (per_search, per_fetch) = resolve_pricing(env);
            let provider = cfg
                .as_ref()
                .map(|c| c.provider.clone())
                .unwrap_or_else(|| resolve_provider_name(env));
            let mut res = HttpResponse::json(
                200,
                &json!({
                    "configured": cfg.is_some(),
                    "provider": provider,
                    "maxQueryLength": 128,
                    "creditsPerSearch": per_search,
                    "creditsPerFetch": per_fetch,
                }),
            );
            res.set_header(
                "Cache-Control",
                if ctx.auth_user.is_none() {
                    "public, max-age=15, s-maxage=30, stale-while-revalidate=120"
                } else {
                    "private, no-store, max-age=0"
                },
            );
            Ok(Some(res))
        }
        (HttpMethod::Post, "/api/research/brief") => {
            let uid = require_research_user(ctx)?;
            state.check_user_rate_limit(uid, unix_timestamp_ms())?;
            run_brief(req, state, outbound, env).map(Some)
        }
        (HttpMethod::Post, "/api/research/existence-check") => {
            let uid = require_research_user(ctx)?;
            state.check_user_rate_limit(uid, unix_timestamp_ms())?;
            run_existence_check(req, state, outbound, env).map(Some)
        }
        (HttpMethod::Post, "/api/research/trend-digest") => {
            let uid = require_research_user(ctx)?;
            state.check_user_rate_limit(uid, unix_timestamp_ms())?;
            run_trend_digest(req, state, outbound, env).map(Some)
        }
        _ => Ok(None),
    }
}

fn require_research_user(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|u| u.user_id.as_str())
        .ok_or_else(|| {
            ApiError::new(
                401,
                json!({
                    "code": "RESEARCH_LOGIN_REQUIRED",
                    "message": "리서치 기능을 사용하려면 로그인하세요.",
                }),
            )
        })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BriefBody {
    question: String,
    #[serde(default)]
    fetch_sources: Option<bool>,
    #[serde(default)]
    max_fetch_sources: Option<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExistenceBody {
    title: String,
    #[serde(default)]
    max_results: Option<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TrendBody {
    queries: Vec<String>,
    #[serde(default)]
    fetch_sources: Option<bool>,
}

fn normalize_query(raw: &str, label: &str, codes: &ErrorCodes) -> Result<String, ApiError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len == 0 {
        return Err(ApiError::new(
            400,
            json!({ "code": codes.invalid_query, "message": format!("{label}이 비어 있어요.") }),
        ));
    }
    if len > 128 {
        return Err(ApiError::new(
            400,
            json!({ "code": codes.invalid_query, "message": format!("{label}은 128자 이하여야 해요.") }),
        ));
    }
    Ok(trimmed.to_string())
}

fn overview_from(results: &[SearchResult]) -> String {
    results
        .iter()
        .take(3)
        .filter_map(|r| {
            let txt = if r.summary.is_empty() {
                r.snippet.trim()
            } else {
                r.summary.trim()
            };
            (!txt.is_empty()).then(|| truncate_chars(txt, OVERVIEW_SOURCE_CHARS))
        })
        .collect::<Vec<_>>()
        .join("\n\n")
}

fn run_brief(
    req: &HttpRequest,
    state: &ResearchState,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<HttpResponse, ApiError> {
    let body: BriefBody = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("리서치 요청 본문을 확인해 주세요."))?;
    let (cfg, codes, (per_search, per_fetch)) = active_cfg_and_codes(env)?;
    let question = normalize_query(&body.question, "리서치 질문", codes)?;
    let max_fetch = match body.max_fetch_sources {
        Some(n) if !(0..=3).contains(&n) => {
            return Err(ApiError::bad_request("출처 조회 개수는 0~3 범위여야 해요."));
        }
        Some(n) => n as usize,
        None => 2,
    };
    let fetch_sources = body.fetch_sources.unwrap_or(false);
    let sorted = provider_search(&cfg, codes, &question, 5, state, outbound)?;
    let mut fetched_excerpts = Vec::new();
    let mut fetches = 0u64;
    if fetch_sources && max_fetch > 0 {
        for r in sorted.iter().take(max_fetch) {
            let page = provider_fetch_page(&cfg, codes, &r.url, state, outbound)?;
            fetches += 1;
            let title = if page.title.is_empty() {
                r.title.clone()
            } else {
                page.title
            };
            fetched_excerpts.push(json!({
                "title": title,
                "url": r.url,
                "excerpt": truncate_chars(page.content.trim(), FETCH_EXCERPT_CHARS),
            }));
        }
    }
    let sources: Vec<Value> = sorted
        .iter()
        .map(|r| {
            json!({
                "title": r.title,
                "url": r.url,
                "snippet": r.snippet,
                "siteName": r.site_name,
                "relevanceScore": r.relevance_score,
                "authority": r.authority,
            })
        })
        .collect();
    let credits = per_search + fetches * per_fetch;
    Ok(HttpResponse::json(
        200,
        &json!({
            "result": {
                "question": question,
                "overview": overview_from(&sorted),
                "sources": sources,
                "fetchedExcerpts": fetched_excerpts,
                "usage": { "searches": 1, "fetches": fetches },
            },
            "usage": { "searches": 1, "fetches": fetches },
            "credits": credits,
            "charged": false,
        }),
    ))
}

fn run_existence_check(
    req: &HttpRequest,
    state: &ResearchState,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<HttpResponse, ApiError> {
    let body: ExistenceBody = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("존재 확인 요청 본문을 확인해 주세요."))?;
    let (cfg, codes, (per_search, _)) = active_cfg_and_codes(env)?;
    let query = normalize_query(&body.title, "작품 제목 또는 소재 키워드", codes)?;
    let max_results = match body.max_results {
        Some(n) if !(1..=10).contains(&n) => {
            return Err(ApiError::bad_request("검색 결과 수는 1~10 범위여야 해요."));
        }
        Some(n) => n as usize,
        None => 10,
    };
    let sorted = provider_search(&cfg, codes, &query, max_results, state, outbound)?;
    let matches: Vec<Value> = sorted
        .into_iter()
        .map(|r| {
            json!({
                "title": r.title,
                "url": r.url,
                "snippet": r.snippet,
                "siteName": r.site_name,
            })
        })
        .collect();
    Ok(HttpResponse::json(
        200,
        &json!({
            "result": {
                "query": query,
                "matches": matches,
                "disclaimer": EXISTENCE_CHECK_DISCLAIMER,
                "usage": { "searches": 1, "fetches": 0 },
            },
            "usage": { "searches": 1, "fetches": 0 },
            "credits": per_search,
            "charged": false,
        }),
    ))
}

fn esc_md(text: &str) -> String {
    text.replace('[', "(").replace(']', ")")
}

fn run_trend_digest(
    req: &HttpRequest,
    state: &ResearchState,
    outbound: &dyn OutboundHttpClient,
    env: &dyn Fn(&str) -> Option<String>,
) -> Result<HttpResponse, ApiError> {
    let body: TrendBody = serde_json::from_slice(&req.body)
        .map_err(|_| ApiError::bad_request("트렌드 다이제스트 요청 본문을 확인해 주세요."))?;
    let (cfg, codes, (per_search, per_fetch)) = active_cfg_and_codes(env)?;
    if body.queries.is_empty() || body.queries.len() > 10 {
        return Err(ApiError::bad_request(
            "트렌드 다이제스트 질의는 1~10건이어야 해요.",
        ));
    }
    let mut queries = Vec::with_capacity(body.queries.len());
    let mut seen = HashSet::new();
    for raw_q in &body.queries {
        let q = normalize_query(raw_q, "트렌드 질의", codes)?;
        if !seen.insert(q.clone()) {
            return Err(ApiError::bad_request("트렌드 질의에 중복 항목이 있어요."));
        }
        queries.push(q);
    }
    let fetch_sources = body.fetch_sources.unwrap_or(false);
    let generated_at: String = format_iso8601_utc(unix_timestamp_ms())
        .chars()
        .take(10)
        .collect();
    let mut sections_json = Vec::new();
    let mut md_lines = vec![
        format!("# 트렌드 다이제스트 ({generated_at})"),
        String::new(),
    ];
    let (mut searches, mut fetches) = (0u64, 0u64);

    for q in &queries {
        let sorted = provider_search(&cfg, codes, q, 5, state, outbound)?;
        searches += 1;
        md_lines.push(format!("## {}", esc_md(q)));
        md_lines.push(String::new());
        let mut section_obj = json!({
            "query": q,
            "items": sorted.iter().map(|r| json!({
                "title": r.title,
                "url": r.url,
                "snippet": r.snippet,
                "siteName": r.site_name,
            })).collect::<Vec<_>>(),
        });
        if fetch_sources && !sorted.is_empty() {
            let page = provider_fetch_page(&cfg, codes, &sorted[0].url, state, outbound)?;
            fetches += 1;
            let f_title = if page.title.is_empty() {
                sorted[0].title.clone()
            } else {
                page.title
            };
            let excerpt = truncate_chars(page.content.trim(), FETCH_EXCERPT_CHARS);
            md_lines.push(format!("> {} — {excerpt}", esc_md(&f_title)));
            md_lines.push(String::new());
            if let Some(map) = section_obj.as_object_mut() {
                map.insert(
                    "featuredExcerpt".into(),
                    json!({ "title": f_title, "url": sorted[0].url, "excerpt": excerpt }),
                );
            }
        }
        if sorted.is_empty() {
            md_lines.push("- 검색 결과가 없어요.".to_string());
        } else {
            for r in &sorted {
                let label = if r.title.is_empty() { &r.url } else { &r.title };
                let safe_url = r
                    .url
                    .trim()
                    .replace(' ', "%20")
                    .replace('(', "%28")
                    .replace(')', "%29")
                    .replace('<', "%3C")
                    .replace('>', "%3E");
                md_lines.push(format!(
                    "- [{}]({}) — {}",
                    esc_md(label),
                    safe_url,
                    esc_md(&r.snippet)
                ));
            }
        }
        md_lines.push(String::new());
        sections_json.push(section_obj);
    }

    let credits = searches * per_search + fetches * per_fetch;
    Ok(HttpResponse::json(
        200,
        &json!({
            "result": {
                "generatedAt": generated_at,
                "sections": sections_json,
                "markdown": md_lines.join("\n"),
                "usage": { "searches": searches, "fetches": fetches },
            },
            "usage": { "searches": searches, "fetches": fetches },
            "credits": credits,
            "charged": false,
        }),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outbound_http::{OutboundError, OutboundRequest, OutboundResponse};

    struct MockSearchClient;
    impl OutboundHttpClient for MockSearchClient {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert_eq!(req.method, "POST");
            assert!(req.url.ends_with("/v1/tools/search"));
            let body = serde_json::to_vec(&json!({
                "results": [{
                    "title": "웹툰 제작 가이드",
                    "url": "https://example.com/guide",
                    "snippet": "연출 스니펫",
                    "summary": "연출 요약",
                    "site_name": "Example",
                    "rerank_score": 2.4,
                    "authority": 3
                }]
            }))
            .unwrap();
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: body.into(),
            })
        }
    }

    #[test]
    fn brief_and_status_match_contract_and_require_auth() {
        let state = ResearchState::new();
        let client = MockSearchClient;
        let anon = RequestContext {
            request_id: "r1".into(),
            auth_user: None,
            auth_source: None,
        };
        let post_req = HttpRequest {
            method: HttpMethod::Post,
            raw_target: "/api/research/brief".into(),
            path: "/api/research/brief".into(),
            normalized_lower_path: "/api/research/brief".into(),
            raw_query: String::new(),
            query: Default::default(),
            headers: vec![],
            body: "{\"question\":\"한국 웹툰 연출\"}"
                .as_bytes()
                .to_vec()
                .into(),
        };
        let Err(err) = handle_with_env(&post_req, &anon, &state, &client, &|_| None) else {
            panic!("expected 401");
        };
        assert_eq!(err.status, 401);
        assert_eq!(err.body["code"], json!("RESEARCH_LOGIN_REQUIRED"));

        let authed = RequestContext {
            request_id: "r2".into(),
            auth_user: Some(crate::aes_gcm::VerifiedSession {
                user_id: "u1".into(),
                session_version: 1,
                expires_at_ms: u64::MAX,
            }),
            auth_source: None,
        };
        let env = |k: &str| (k == "RESEARCH_SEARCH_API_KEY").then(|| "secret-key".into());
        let ok = handle_with_env(&post_req, &authed, &state, &client, &env)
            .unwrap()
            .unwrap();
        assert_eq!(ok.status, 200);
        let crate::http_types::ResponseBody::Bytes(raw) = ok.body else {
            panic!("expected bytes");
        };
        let val: Value = serde_json::from_slice(&raw).unwrap();
        assert_eq!(val["credits"], json!(1));
        assert_eq!(val["charged"], json!(false));
        assert_eq!(val["result"]["overview"], json!("연출 요약"));

        let status_req = HttpRequest {
            method: HttpMethod::Get,
            raw_target: "/api/research/status".into(),
            path: "/api/research/status".into(),
            normalized_lower_path: "/api/research/status".into(),
            raw_query: String::new(),
            query: Default::default(),
            headers: vec![],
            body: Vec::new().into(),
        };
        fn cc(r: &HttpResponse) -> Option<&str> { r.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("cache-control")).map(|(_, v)| v.as_ref()) }
        let anon_res = handle_with_env(&status_req, &anon, &state, &client, &env).unwrap().unwrap();
        assert_eq!(cc(&anon_res), Some("public, max-age=15, s-maxage=30, stale-while-revalidate=120"));
        let authed_res = handle_with_env(&status_req, &authed, &state, &client, &env).unwrap().unwrap();
        assert_eq!(cc(&authed_res), Some("private, no-store, max-age=0"));
    }
}
