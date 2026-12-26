//! `creator-resources` 공개 창작 레퍼런스 연합 검색 엔진 (`GET /api/creator-resources/{providers,search}`).

use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::Duration;

use super::creator_resources_contract::{find_spec, search_result_json, SearchOutcome, PROVIDERS};
use super::creator_resources_locale::localize_museum_query;
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::outbound_http::{OutboundError, OutboundHttpClient, OutboundRequest};
use crate::security_middleware::{extract_client_ip, ApiError};

pub(super) const PAGE_SIZE: usize = 12;
const MAX_BODY: usize = 2 * 1024 * 1024;
const MAX_CACHE: usize = 256;
const MAX_CACHE_BYTES: usize = 8 * 1024 * 1024;
const CLIENT_LIMIT: usize = 20;
const USER_AGENT: &str = "ToonStudio/1.0 (+https://www.toonstudio.cloud/about/crawler)";

pub struct ResourceEngineState {
    inner: Mutex<EngineInner>,
}

#[derive(Clone)]
pub(super) enum UpstreamVal {
    Json(Value),
    Xml(String),
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum UpstreamBody {
    Json,
    Xml,
}

#[derive(Debug, Clone, Copy)]
pub(super) enum UpstreamErr {
    HttpStatus(u16),
    Other(&'static str),
}

impl UpstreamErr {
    pub(super) fn tag(self) -> &'static str {
        match self {
            Self::HttpStatus(_) => "http_status",
            Self::Other(tag) => tag,
        }
    }
}

struct CachedResourcePayload {
    until_ms: u64,
    fetched_at: String,
    bytes: usize,
    value: UpstreamVal,
}

#[derive(Default)]
struct EngineInner {
    cache: HashMap<String, CachedResourcePayload>,
    cache_order: VecDeque<String>,
    cache_bytes: usize,
    cooldowns: HashMap<String, u64>,
    host_next_at: HashMap<String, u64>,
    museum_budgets: HashMap<String, (u64, usize)>,
    clients: HashMap<String, (u64, usize)>,
    active: usize,
    budget_start: u64,
    budget: usize,
}

impl ResourceEngineState {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(EngineInner::default()),
        }
    }
}

impl Default for ResourceEngineState {
    fn default() -> Self {
        Self::new()
    }
}

use super::creator_resources_contract::ProviderSpec;

const MUSEUM_RATE_HOSTS: &[&str] = &[
    "api.artic.edu", "openaccess-api.clevelandart.org", "api.polyhaven.com", "ambientcg.com",
    "images-api.nasa.gov", "api.vam.ac.uk", "data.rijksmuseum.nl", "api.gbif.org",
    "musicbrainz.org", "archive.org", "api.met.no", "khs.go.kr", "open.neis.go.kr",
    "apis.data.go.kr", "stdict.korean.go.kr", "api.si.edu", "api.europeana.eu", "api.dp.la",
    "wikimedia.org",
];

const MET_DEPARTMENT_IDS: &[&str] = &[
    "1", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18",
    "19", "21",
];

const MUSEUM_LOCALIZED_PROVIDERS: &[&str] =
    &["met", "aic", "cleveland", "nasa", "vam", "rijksmuseum"];

#[derive(Clone, Default)]
pub(super) struct MetSearchFilters {
    pub field: String,
    pub department_id: String,
    pub medium: String,
    pub geo_location: String,
    pub date_begin: Option<i32>,
    pub date_end: Option<i32>,
    pub is_highlight: bool,
}

fn key_for_provider(spec: &ProviderSpec) -> String {
    if spec.env_key.is_empty() {
        return String::new();
    }
    if spec.id == "tourapi" {
        return std::env::var("TOUR_API_SERVICE_KEY")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .or_else(|| std::env::var("TOUR_API_KEY").ok())
            .map(|v| v.trim().to_string())
            .unwrap_or_default();
    }
    std::env::var(spec.env_key)
        .ok()
        .map(|v| v.trim().to_string())
        .unwrap_or_default()
}

const PROVIDERS_PUBLIC_CACHE_CONTROL: &str =
    "public, max-age=300, s-maxage=1800, stale-while-revalidate=3600, stale-if-error=604800";

fn has_provider_request_credentials(req: &HttpRequest) -> bool {
    req.headers.iter().any(|(name, _)| {
        name.eq_ignore_ascii_case("cookie")
            || name.eq_ignore_ascii_case("authorization")
            || name.eq_ignore_ascii_case("x-user-id")
    })
}

pub fn handle(
    req: &HttpRequest,
    outbound: &dyn OutboundHttpClient,
    engine: &ResourceEngineState,
) -> Result<Option<HttpResponse>, ApiError> {
    match (&req.method, req.path.as_str()) {
        (HttpMethod::Get, "/api/creator-resources/providers") => Ok(Some(handle_providers(req))),
        (HttpMethod::Get, "/api/creator-resources/search") => {
            Ok(Some(handle_search(req, outbound, engine)?))
        }
        _ => Ok(None),
    }
}

fn handle_providers(req: &HttpRequest) -> HttpResponse {
    let list: Vec<Value> = PROVIDERS
        .iter()
        .map(|spec| {
            let availability = if spec.env_key.is_empty() {
                "keyless"
            } else if !key_for_provider(spec).is_empty() {
                "configured"
            } else {
                "not_configured"
            };
            json!({ "provider": spec.id, "availability": availability })
        })
        .collect();
    let mut res = HttpResponse::json(200, &Value::Array(list));
    res.set_header(
        "Cache-Control",
        if has_provider_request_credentials(req) {
            "private, no-store"
        } else {
            PROVIDERS_PUBLIC_CACHE_CONTROL
        },
    );
    res
}

fn handle_search(
    req: &HttpRequest,
    outbound: &dyn OutboundHttpClient,
    engine: &ResourceEngineState,
) -> Result<HttpResponse, ApiError> {
    let raw_provider = req.query_first("provider").unwrap_or("");
    let Some(spec) = find_spec(raw_provider) else {
        return Err(ApiError::bad_request("지원하지 않는 데이터 제공처예요."));
    };
    let raw_q = req.query_first("q").unwrap_or("");
    let localized_q = if MUSEUM_LOCALIZED_PROVIDERS.contains(&spec.id) {
        localize_museum_query(spec.id, raw_q)
    } else {
        raw_q.to_string()
    };
    let trimmed_q = localized_q.trim();
    if trimmed_q.chars().count() < 2
        || localized_q.chars().count() > 80
        || localized_q
            .chars()
            .any(|c| (c as u32) <= 0x1f || (c as u32) == 0x7f)
    {
        return Err(ApiError::bad_request("검색어는 2~80자로 입력하세요."));
    }
    let page = match req.query_first("page") {
        None | Some("") => 1usize,
        Some(raw) => match raw.parse::<usize>() {
            Ok(n) if (1..=20).contains(&n) => n,
            _ => return Err(ApiError::bad_request("페이지는 1~20 범위여야 해요.")),
        },
    };
    let met_filters = if spec.id == "met" {
        Some(parse_met_filters(req)?)
    } else {
        None
    };

    let now_ms = unix_timestamp_ms();
    take_client_budget(engine, &extract_client_ip(req), now_ms)?;

    let api_key = key_for_provider(spec);
    if !spec.env_key.is_empty() && api_key.is_empty() {
        return Ok(private_no_store_json(search_result_json(SearchOutcome {
            provider: spec.id,
            status: "not_configured",
            items: Vec::new(),
            page,
            has_more: false,
            fetched_at: None,
            message: "서버 API 인증키가 등록되지 않았어요. 공식 사이트에서 직접 확인할 수 있어요."
                .into(),
            total: None,
        })));
    }

    let client = UpstreamClient {
        engine,
        outbound,
        now_ms,
    };
    let result = dispatch_provider(
        spec.id,
        trimmed_q,
        page,
        &api_key,
        met_filters.as_ref(),
        &client,
    );
    let body = match result {
        Ok(val) => val,
        Err(err) => {
            let _ = err.tag();
            search_result_json(SearchOutcome {
                provider: spec.id,
                status: "unavailable",
                items: Vec::new(),
                page,
                has_more: false,
                fetched_at: None,
                message: "제공처 응답을 확인하지 못했어요. 잠시 후 다시 검색하거나 공식 사이트를 이용하세요."
                    .into(),
                total: None,
            })
        }
    };
    Ok(private_no_store_json(body))
}

fn private_no_store_json(body: Value) -> HttpResponse {
    let mut res = HttpResponse::json(200, &body);
    res.set_header("Cache-Control", "private, no-store");
    res
}

fn dispatch_provider(
    provider: &'static str,
    query: &str,
    page: usize,
    api_key: &str,
    met_filters: Option<&MetSearchFilters>,
    client: &UpstreamClient<'_>,
) -> Result<Value, UpstreamErr> {
    if matches!(
        provider,
        "kheritage"
            | "neis"
            | "tourapi"
            | "korean"
            | "smithsonian"
            | "wikimedia"
            | "europeana"
            | "dpla"
    ) {
        return super::creator_resources_intl_kr::search(provider, query, page, api_key, client);
    }
    super::creator_resources_providers::search(provider, query, page, api_key, met_filters, client)
}

fn take_client_budget(
    engine: &ResourceEngineState,
    client_ip: &str,
    now_ms: u64,
) -> Result<(), ApiError> {
    let mut guard = engine.inner.lock().unwrap_or_else(|e| e.into_inner());
    guard.clients.retain(|_, (until, _)| *until > now_ms);
    let key: String = client_ip.chars().take(100).collect();
    if let Some((_, count)) = guard.clients.get_mut(&key) {
        if *count >= CLIENT_LIMIT {
            return Err(ApiError::new(
                429,
                json!({
                    "statusCode": 429,
                    "error": "Too Many Requests",
                    "code": "RATE_LIMITED",
                    "message": "요청이 많아요. 1분 후 다시 검색하세요.",
                }),
            ));
        }
        *count += 1;
        return Ok(());
    }
    if guard.clients.len() >= 500 {
        return Err(ApiError::new(
            429,
            json!({
                "statusCode": 429,
                "error": "Too Many Requests",
                "code": "RATE_LIMITED",
                "message": "검색이 혼잡해요. 잠시 후 다시 검색하세요.",
            }),
        ));
    }
    guard
        .clients
        .insert(key, (now_ms.saturating_add(60_000), 1));
    Ok(())
}

fn optional_input_text(req: &HttpRequest, key: &str) -> Result<String, ApiError> {
    let Some(raw) = req.query_first(key) else {
        return Ok(String::new());
    };
    if raw.is_empty() {
        return Ok(String::new());
    }
    if raw.chars().count() > 80
        || raw
            .chars()
            .any(|c| (c as u32) <= 0x1f || (c as u32) == 0x7f)
    {
        return Err(ApiError::bad_request("검색 필터 형식이 올바르지 않아요."));
    }
    let trimmed = raw.trim();
    if trimmed.chars().count() < 2 {
        return Err(ApiError::bad_request("검색 필터는 2자 이상 입력하세요."));
    }
    Ok(trimmed.to_string())
}

fn optional_input_year(req: &HttpRequest, key: &str) -> Result<Option<i32>, ApiError> {
    let Some(raw) = req.query_first(key) else {
        return Ok(None);
    };
    if raw.is_empty() {
        return Ok(None);
    }
    if raw.len() > 6 {
        return Err(ApiError::bad_request("연대 필터 형식이 올바르지 않아요."));
    }
    match raw.parse::<i32>() {
        Ok(y) if (-10000..=3000).contains(&y) => Ok(Some(y)),
        _ => Err(ApiError::bad_request(
            "연대는 기원전 10000년부터 서기 3000년 사이의 정수로 입력하세요.",
        )),
    }
}

fn parse_met_filters(req: &HttpRequest) -> Result<MetSearchFilters, ApiError> {
    let field = req.query_first("field").unwrap_or("all");
    if !matches!(field, "all" | "title" | "tags" | "artistCulture") {
        return Err(ApiError::bad_request("지원하지 않는 검색 범위예요."));
    }
    let dept = req.query_first("departmentId").unwrap_or("").trim();
    if !dept.is_empty() && !MET_DEPARTMENT_IDS.contains(&dept) {
        return Err(ApiError::bad_request("지원하지 않는 Met 부서예요."));
    }
    let date_begin = optional_input_year(req, "dateBegin")?;
    let date_end = optional_input_year(req, "dateEnd")?;
    if date_begin.is_some() != date_end.is_some() {
        return Err(ApiError::bad_request(
            "연대 범위는 시작 연도와 종료 연도를 함께 입력하세요.",
        ));
    }
    if let (Some(b), Some(e)) = (date_begin, date_end) {
        if b > e {
            return Err(ApiError::bad_request(
                "시작 연도는 종료 연도보다 늦을 수 없어요.",
            ));
        }
    }
    let raw_highlight = req.query_first("isHighlight");
    if let Some(h) = raw_highlight {
        if !matches!(h, "" | "true" | "false") {
            return Err(ApiError::bad_request("대표작 필터 형식이 올바르지 않아요."));
        }
    }
    Ok(MetSearchFilters {
        field: field.to_string(),
        department_id: dept.to_string(),
        medium: optional_input_text(req, "medium")?,
        geo_location: optional_input_text(req, "geoLocation")?,
        date_begin,
        date_end,
        is_highlight: raw_highlight == Some("true"),
    })
}

pub(super) struct UpstreamClient<'a> {
    engine: &'a ResourceEngineState,
    outbound: &'a dyn OutboundHttpClient,
    pub now_ms: u64,
}

impl<'a> UpstreamClient<'a> {
    pub fn fetch(
        &self,
        url: &str,
        headers: &[(&str, &str)],
        body_type: UpstreamBody,
    ) -> Result<(UpstreamVal, String), UpstreamErr> {
        let (host, path, raw_q) =
            parse_host_path_query(url).ok_or(UpstreamErr::Other("bad_url"))?;
        let identity = cache_identity(body_type, &host, &path, &raw_q);
        let now = self.now_ms;

        let sleep_ms = {
            let mut g = self.engine.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(hit) = g.cache.get(&identity) {
                if hit.until_ms > now {
                    return Ok((hit.value.clone(), hit.fetched_at.clone()));
                }
            }
            remove_cache_entry(&mut g, &identity);

            if g.cooldowns.get(&host).copied().unwrap_or(0) > now {
                return Err(UpstreamErr::Other("upstream_cooldown"));
            }
            if g.active >= 6 {
                return Err(UpstreamErr::Other("upstream_busy"));
            }
            if now.saturating_sub(g.budget_start) >= 60_000 {
                g.budget_start = now;
                g.budget = 0;
            }
            if g.budget >= 120 {
                return Err(UpstreamErr::Other("upstream_budget"));
            }
            if MUSEUM_RATE_HOSTS.contains(&host.as_str()) {
                let entry = g
                    .museum_budgets
                    .entry(host.clone())
                    .or_insert((now + 60_000, 0));
                if entry.0 <= now {
                    *entry = (now + 60_000, 0);
                }
                if entry.1 >= 30 {
                    return Err(UpstreamErr::Other("upstream_budget"));
                }
                entry.1 += 1;
            }
            g.budget += 1;
            g.active += 1;
            if host == "musicbrainz.org" {
                let scheduled = now.max(g.host_next_at.get(&host).copied().unwrap_or(0));
                g.host_next_at
                    .insert(host.clone(), scheduled.saturating_add(1100));
                scheduled.saturating_sub(now)
            } else {
                0
            }
        };

        if sleep_ms > 0 {
            std::thread::sleep(Duration::from_millis(sleep_ms));
        }

        let res = self.execute_uncached(url, &host, &path, &identity, headers, body_type);
        let mut g = self.engine.inner.lock().unwrap_or_else(|e| e.into_inner());
        g.active = g.active.saturating_sub(1);
        res
    }

    fn execute_uncached(
        &self,
        url: &str,
        host: &str,
        path: &str,
        identity: &str,
        headers: &[(&str, &str)],
        body_type: UpstreamBody,
    ) -> Result<(UpstreamVal, String), UpstreamErr> {
        let accept = match body_type {
            UpstreamBody::Json => "application/json",
            UpstreamBody::Xml => "application/xml,text/xml,text/plain;q=0.9",
        };
        let mut req_headers = vec![
            ("Accept".to_string(), accept.to_string()),
            ("User-Agent".to_string(), USER_AGENT.to_string()),
        ];
        for (k, v) in headers {
            if k.eq_ignore_ascii_case("accept") {
                req_headers[0].1 = (*v).to_string();
            } else if k.eq_ignore_ascii_case("user-agent") {
                req_headers[1].1 = (*v).to_string();
            } else {
                req_headers.push(((*k).to_string(), (*v).to_string()));
            }
        }
        let resp = self
            .outbound
            .execute(&OutboundRequest {
                method: "GET".into(),
                url: url.to_string(),
                headers: req_headers,
                body: None,
                timeout_ms: 6_000,
                max_response_bytes: MAX_BODY,
            })
            .map_err(|e| match e {
                OutboundError::TooLarge => UpstreamErr::Other("upstream_size"),
                _ => UpstreamErr::Other("upstream_network"),
            })?;

        if resp.status == 429 || resp.status == 503 {
            let secs = resp
                .header("retry-after")
                .and_then(|v| v.trim().parse::<u64>().ok())
                .unwrap_or(30)
                .clamp(1, 120);
            let mut g = self.engine.inner.lock().unwrap_or_else(|e| e.into_inner());
            g.cooldowns.insert(
                host.to_string(),
                unix_timestamp_ms().saturating_add(secs * 1000),
            );
            return Err(UpstreamErr::Other("upstream_cooldown"));
        }
        if !(200..300).contains(&resp.status) {
            return Err(UpstreamErr::HttpStatus(resp.status));
        }
        let ct = resp
            .header("content-type")
            .unwrap_or("")
            .to_ascii_lowercase();
        let ct_ok = match body_type {
            UpstreamBody::Json => ct.contains("json"),
            UpstreamBody::Xml => ct.contains("xml") || ct.contains("text/plain"),
        };
        if !ct_ok {
            return Err(UpstreamErr::Other("upstream_response"));
        }
        let bytes_len = resp.body.len();
        let val = match body_type {
            UpstreamBody::Json => {
                let parsed: Value = serde_json::from_slice(&resp.body)
                    .map_err(|_| UpstreamErr::Other("upstream_json"))?;
                if !valid_json_shape(host, path, &parsed) {
                    return Err(UpstreamErr::Other("upstream_schema"));
                }
                UpstreamVal::Json(parsed)
            }
            UpstreamBody::Xml => {
                let text = String::from_utf8(resp.body.into())
                    .map_err(|_| UpstreamErr::Other("upstream_utf8"))?;
                if !super::creator_resources_intl_kr::valid_xml_shape(host, path, &text) {
                    return Err(UpstreamErr::Other("upstream_schema"));
                }
                UpstreamVal::Xml(text)
            }
        };

        let fetched_at = format_iso8601_utc(self.now_ms);
        let ttl_ms = match host {
            "api.met.no" => 30 * 60_000,
            "musicbrainz.org"
            | "archive.org"
            | "api.gbif.org"
            | "khs.go.kr"
            | "open.neis.go.kr"
            | "apis.data.go.kr"
            | "stdict.korean.go.kr"
            | "api.si.edu"
            | "api.europeana.eu"
            | "api.dp.la"
            | "wikimedia.org" => 15 * 60_000,
            _ => 5 * 60_000,
        };
        let mut g = self.engine.inner.lock().unwrap_or_else(|e| e.into_inner());
        while !g.cache.is_empty()
            && (g.cache.len() >= MAX_CACHE || g.cache_bytes + bytes_len > MAX_CACHE_BYTES)
        {
            if let Some(oldest) = g.cache_order.pop_front() {
                remove_cache_entry(&mut g, &oldest);
            } else {
                break;
            }
        }
        g.cache_bytes += bytes_len;
        g.cache_order.push_back(identity.to_string());
        g.cache.insert(
            identity.to_string(),
            CachedResourcePayload {
                until_ms: self.now_ms.saturating_add(ttl_ms),
                fetched_at: fetched_at.clone(),
                bytes: bytes_len,
                value: val.clone(),
            },
        );
        Ok((val, fetched_at))
    }
}

fn remove_cache_entry(g: &mut EngineInner, key: &str) {
    if let Some(prev) = g.cache.remove(key) {
        g.cache_bytes = g.cache_bytes.saturating_sub(prev.bytes);
    }
}

fn cache_identity(body_type: UpstreamBody, host: &str, path: &str, raw_q: &str) -> String {
    let prefix = match body_type {
        UpstreamBody::Json => "json",
        UpstreamBody::Xml => "xml",
    };
    let filtered: Vec<&str> = raw_q
        .split('&')
        .filter(|kv| !kv.is_empty())
        .filter(|kv| {
            let k = kv
                .split_once('=')
                .map(|(a, _)| a)
                .unwrap_or(kv)
                .to_ascii_lowercase();
            !matches!(
                k.as_str(),
                "api_key" | "crtfckey" | "key" | "servicekey" | "wskey"
            )
        })
        .collect();
    format!("{prefix}:https://{host}{path}?{}", filtered.join("&"))
}

fn valid_json_shape(host: &str, path: &str, val: &Value) -> bool {
    if matches!(
        host,
        "open.neis.go.kr"
            | "apis.data.go.kr"
            | "stdict.korean.go.kr"
            | "api.si.edu"
            | "api.europeana.eu"
            | "api.dp.la"
            | "wikimedia.org"
    ) {
        return super::creator_resources_intl_kr::valid_json_shape(host, path, val);
    }
    super::creator_resources_providers::valid_json_shape(host, path, val)
}

fn parse_host_path_query(url: &str) -> Option<(String, String, String)> {
    let rest = url.strip_prefix("https://")?;
    let (auth, tail) = rest
        .split_once('/')
        .map(|(a, b)| (a, format!("/{b}")))
        .unwrap_or((rest, "/".to_string()));
    let (path, raw_q) = tail
        .split_once('?')
        .map(|(p, q)| (p.to_string(), q.to_string()))
        .unwrap_or((tail, String::new()));
    let host = auth.split(':').next().unwrap_or("").to_ascii_lowercase();
    if host.is_empty() {
        return None;
    }
    Some((host, path, raw_q))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outbound_http::OutboundResponse;

    struct StubOutbound;
    impl OutboundHttpClient for StubOutbound {
        fn execute(&self, _req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            Err(OutboundError::Network)
        }
    }

    fn req_get(path: &str, query: &[(&str, &str)]) -> HttpRequest {
        let mut q = HashMap::new();
        for (k, v) in query {
            q.entry((*k).to_string())
                .or_insert_with(Vec::new)
                .push((*v).to_string());
        }
        HttpRequest {
            method: HttpMethod::Get,
            raw_target: path.into(),
            path: path.into(),
            normalized_lower_path: path.to_ascii_lowercase(),
            raw_query: String::new(),
            query: q,
            headers: Vec::new(),
            body: Vec::new().into(),
        }
    }

    #[test]
    fn providers_endpoint_lists_all_26_and_search_validates_inputs() {
        let engine = ResourceEngineState::new();
        let p_res = handle(&req_get("/api/creator-resources/providers", &[]), &StubOutbound, &engine)
            .unwrap()
            .unwrap();
        assert_eq!(p_res.status, 200);
        let list: Value = match &p_res.body {
            crate::http_types::ResponseBody::Bytes(b) => serde_json::from_slice(b).unwrap(),
            _ => panic!("bytes"),
        };
        assert_eq!(list.as_array().unwrap().len(), 26);

        let bad_p = handle(
            &req_get("/api/creator-resources/search", &[("provider", "bogus"), ("q", "forest")]),
            &StubOutbound,
            &engine,
        );
        assert!(bad_p.is_err());

        let short_q = handle(
            &req_get("/api/creator-resources/search", &[("provider", "met"), ("q", "a")]),
            &StubOutbound,
            &engine,
        );
        assert!(short_q.is_err());

        let unconfigured = handle(
            &req_get("/api/creator-resources/search", &[("provider", "kakao"), ("q", "웹툰")]),
            &StubOutbound,
            &engine,
        )
        .unwrap()
        .unwrap();
        let v: Value = match &unconfigured.body {
            crate::http_types::ResponseBody::Bytes(b) => serde_json::from_slice(b).unwrap(),
            _ => panic!("bytes"),
        };
        assert_eq!(v["status"], "not_configured");
    }

    #[test]
    fn providers_endpoint_sets_public_shared_cache_for_anonymous_and_private_for_credentials() {
        fn cc(res: &HttpResponse) -> Option<&str> {
            res.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("cache-control")).map(|(_, v)| v.as_ref())
        }
        let engine = ResourceEngineState::new();
        let anon_res = handle(&req_get("/api/creator-resources/providers", &[]), &StubOutbound, &engine)
            .unwrap()
            .unwrap();
        assert_eq!(cc(&anon_res), Some(PROVIDERS_PUBLIC_CACHE_CONTROL));
        for (name, value) in [("cookie", "sid=member-1"), ("Authorization", "Bearer tok-1"), ("X-User-Id", "user-42")] {
            let mut cred_req = req_get("/api/creator-resources/providers", &[]);
            cred_req.headers.push((name.into(), value.into()));
            let cred_res = handle(&cred_req, &StubOutbound, &engine).unwrap().unwrap();
            assert_eq!(cc(&cred_res), Some("private, no-store"), "header={name}");
        }
    }

    #[test]
    fn cache_identity_strips_secret_query_keys() {
        let id = cache_identity(
            UpstreamBody::Json,
            "api.si.edu",
            "/openaccess/api/v1.0/search",
            "q=castle&api_key=SECRET123&rows=12&wskey=HIDE",
        );
        assert!(!id.contains("SECRET123"));
        assert!(!id.contains("HIDE"));
        assert!(id.contains("q=castle&rows=12"));
    }
}
