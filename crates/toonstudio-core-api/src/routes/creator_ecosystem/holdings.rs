use super::*;
use crate::outbound_http::{OutboundError, OutboundRequest};
use std::{collections::HashMap, sync::Mutex};
use url::Url;
const LIMIT: usize = 2 * 1024 * 1024;
const SOURCE: &str = "https://www.data4library.kr/";
#[derive(Default)]
pub(in crate::routes) struct LibraryLimits(Mutex<HashMap<Option<IpAddr>, (u64, u8)>>);
fn ip(s: &str) -> Option<IpAddr> {
    s.trim()
        .parse::<IpAddr>()
        .ok()
        .map(|addr| addr.to_canonical())
}
// 에지 인증을 통과했거나 직접 연결한 프록시가 허용 목록에 있을 때만 전달 주소를 신뢰한다.
fn forwarded(req: &HttpRequest, state: &CoreState, peer: Option<IpAddr>) -> Option<IpAddr> {
    let env = |k| std::env::var(k).unwrap_or_default();
    if state.config.edge_origin_secret.is_some() && env("AUTH_EDGE_CLIENT_IP_ENABLED") == "true" {
        if let Some(addr) = req.single_header("x-toonstudio-client-ip").and_then(ip) {
            return Some(addr);
        }
    }
    if env("AUTH_TRUSTED_PROXY_ENABLED") != "true" {
        return None;
    }
    let trusted = env("AUTH_TRUSTED_PROXY_IPS")
        .split(',')
        .map(ip)
        .collect::<Option<HashSet<_>>>()?;
    if !trusted.contains(&peer?.to_canonical()) {
        return None;
    }
    let header = env("AUTH_TRUSTED_CLIENT_IP_HEADER");
    let raw = req.single_header(&header)?;
    match header.as_str() {
        "cf-connecting-ip" | "x-real-ip" => ip(raw),
        "x-forwarded-for" => {
            let limit = std::env::var("AUTH_TRUSTED_PROXY_MAX_FORWARDED_HOPS")
                .unwrap_or_else(|_| "8".into())
                .parse::<usize>()
                .ok()?;
            if !(1..=32).contains(&limit) || raw.split(',').count() > limit {
                return None;
            }
            let hops = raw.split(',').map(ip).collect::<Option<Vec<_>>>()?;
            hops.iter()
                .rev()
                .find(|x| !trusted.contains(x))
                .or(hops.first())
                .copied()
        }
        _ => None,
    }
}
impl LibraryLimits {
    fn check(&self, addr: Option<IpAddr>) -> Result<(), ApiError> {
        let now = unix_timestamp_ms();
        let mut limits = self
            .0
            .lock()
            .map_err(|_| database_unavailable_503("library.limit"))?;
        let reject = |retry: u64| {
            ApiError::new(
                429,
                json!({"code":"rate_limited","message":"요청이 너무 많아요. 잠시 후 다시 시도해 주세요.","retryAfterSeconds":retry}),
            )
        };
        if limits.len() >= 5000 {
            limits.retain(|_, (until, _)| *until > now);
            if limits.len() >= 5000 && !limits.contains_key(&addr) {
                return Err(reject(60));
            }
        }
        let window = limits.entry(addr).or_default();
        if window.0 <= now {
            *window = (now + 60000, 0)
        }
        if window.1 >= 20 {
            return Err(reject((window.0 - now).div_ceil(1000)));
        }
        window.1 += 1;
        Ok(())
    }
}
pub(super) fn fetch(
    req: &HttpRequest,
    state: &CoreState,
    peer: Option<IpAddr>,
) -> Result<HttpResponse, ApiError> {
    state
        .library_limits
        .check(forwarded(req, state, peer).or(peer))?;
    let isbn = dto::isbn(req.query_first("isbn").unwrap_or_default());
    if isbn.is_empty() {
        return Err(bad("ISBN-13을 확인해 주세요."));
    }
    let region = dto::line(req.query_first("region").unwrap_or_default(), 12);
    if !region.is_empty() && (region.len() < 2 || !region.bytes().all(|b| b.is_ascii_digit())) {
        return Err(bad("도서관 지역 코드를 확인해 주세요."));
    }
    let key = std::env::var("DATA4LIBRARY_AUTH_KEY").unwrap_or_default();
    let data = lookup(state.outbound.as_ref(), key.trim(), &isbn, &region);
    let mut res = HttpResponse::json(200, &data);
    res.set_header("Cache-Control", "private, max-age=300");
    Ok(res)
}
fn lookup(
    client: &dyn crate::outbound_http::OutboundHttpClient,
    key: &str,
    isbn: &str,
    region: &str,
) -> Value {
    let fallback = |status: &str, message: &str| json!({"status":status,"items":[],"sourceUrl":SOURCE,"message":message});
    if key.is_empty() {
        return fallback(
            "not_configured",
            "도서관 정보나루 API 인증키가 없어 공식 사이트 연결만 제공해요.",
        );
    }
    let mut query = url::form_urlencoded::Serializer::new(String::new());
    query.append_pair("authKey", key).append_pair("isbn", isbn);
    if !region.is_empty() {
        query.append_pair("region", region);
    }
    let result = client.execute(&OutboundRequest {
        method: "GET".into(),
        url: format!(
            "https://data4library.kr/api/libSrchByBook?{}",
            query.finish()
        ),
        headers: vec![("Accept".into(), "application/xml,text/xml".into())],
        body: None,
        timeout_ms: 10000,
        max_response_bytes: LIMIT,
    });
    let too_large = || {
        fallback(
            "unavailable",
            "도서관 정보나루 응답 크기가 허용 범위를 초과했어요.",
        )
    };
    let response = match result {
        Ok(r) if (200..300).contains(&r.status) => r,
        Ok(_) => return fallback("unavailable", "도서관 정보나루 응답을 확인하지 못했어요."),
        Err(OutboundError::TooLarge) => return too_large(),
        Err(_) => {
            return fallback(
                "unavailable",
                "도서관 정보나루에 연결하지 못했어요. 공식 사이트에서 확인해 주세요.",
            )
        }
    };
    if response.body.len() > LIMIT
        || response
            .header("content-length")
            .and_then(|n| n.parse::<usize>().ok())
            .is_some_and(|n| n > LIMIT)
    {
        return too_large();
    }
    match std::str::from_utf8(&response.body).ok().and_then(parse) {
        Some(items) => {
            json!({
                "status":"ready",
                "items": items,
                "sourceUrl": SOURCE,
                "fetchedAt": stamp(),
                "message": "소장 정보는 제공기관 수집 시점 기준이에요. 실제 대출 가능 여부는 해당 도서관에서 확인해 주세요."
            })
        }
        None => fallback(
            "unavailable",
            "도서관 정보나루 응답 형식을 확인하지 못했어요.",
        ),
    }
}
fn holding(fields: &HashMap<&str, String>) -> Option<Value> {
    let text = |key: &str, max| {
        fields
            .get(key)
            .filter(|s| !s.contains(['<', '>']))
            .map(|s| dto::line(s, max))
            .unwrap_or_default()
    };
    let code = text("libCode", 64);
    let name = text("libName", 240);
    if code.is_empty() || name.is_empty() {
        return None;
    }
    let coordinate = |key, max| {
        let s = text(key, 32);
        if s.parse::<f64>().is_ok_and(|n| n.abs() <= max) {
            s
        } else {
            String::new()
        }
    };
    let homepage = Url::parse(&text("homepage", 2048))
        .ok()
        .filter(|u| {
            matches!(u.scheme(), "http" | "https")
                && u.has_host()
                && u.username().is_empty()
                && u.password().is_none()
        })
        .map(String::from)
        .unwrap_or_default();
    Some(json!({
        "libraryCode":code,
        "name": name,
        "address": text("address",500),
        "telephone": text("tel",80),
        "homepage": homepage,
        "latitude": coordinate("latitude",90.),
        "longitude": coordinate("longitude",180.)
    }))
}
// 제공기관 XML의 닫힌 태그와 CDATA만 읽고 엔티티는 확장하지 않는다. 결과 상한 뒤에도 문서 끝을 검증한다.
fn parse(xml: &str) -> Option<Vec<Value>> {
    if xml.len() > LIMIT
        || xml.to_ascii_lowercase().contains("<!doctype")
        || xml.to_ascii_lowercase().contains("<!entity")
    {
        return None;
    }
    let mut input = xml.trim_start_matches('\u{feff}');
    let mut stack: Vec<&str> = vec![];
    let mut root = false;
    let mut fields = HashMap::new();
    let mut out = vec![];
    let mut count = 0;
    let mut text = String::new();
    let mut leaf = true;
    while !input.is_empty() {
        if let Some(s) = input.strip_prefix("<?") {
            input = s.split_once("?>")?.1;
            continue;
        }
        if let Some(s) = input.strip_prefix("<!--") {
            input = s.split_once("-->")?.1;
            continue;
        }
        if let Some(s) = input.strip_prefix("<![CDATA[") {
            if stack.is_empty() {
                return None;
            }
            let (v, rest) = s.split_once("]]>")?;
            text.push_str(v);
            input = rest;
            continue;
        }
        if let Some(s) = input.strip_prefix('<') {
            let (tag, rest) = s.split_once('>')?;
            input = rest;
            if let Some(end) = tag.strip_prefix('/') {
                let end = end.trim_end();
                if stack.pop()? != end {
                    return None;
                }
                if stack.last() == Some(&"lib")
                    && leaf
                    && count <= 100
                    && matches!(
                        end,
                        "libCode"
                            | "libName"
                            | "address"
                            | "tel"
                            | "homepage"
                            | "latitude"
                            | "longitude"
                    )
                {
                    fields
                        .entry(end)
                        .and_modify(String::clear)
                        .or_insert_with(|| std::mem::take(&mut text));
                }
                if end == "lib" && count <= 100 {
                    if let Some(v) = holding(&fields) {
                        out.push(v)
                    }
                }
                leaf = false;
            } else {
                if stack.is_empty() {
                    if root {
                        return None;
                    }
                    root = true
                }
                let tag_body = tag.strip_suffix('/').unwrap_or(tag);
                let name = tag_body.split_whitespace().next()?;
                if !tag_body.starts_with(name)
                    || !name.starts_with(|c: char| c.is_alphabetic() || c == '_')
                    || !name
                        .chars()
                        .all(|c| c.is_alphanumeric() || "._:-".contains(c))
                    || stack.len() >= 16
                {
                    return None;
                }
                let mut attrs = tag_body[name.len()..].trim();
                while !attrs.is_empty() {
                    let (key, value) = attrs.split_once('=')?;
                    if key.trim().is_empty() || key.trim().contains(char::is_whitespace) {
                        return None;
                    }
                    let v = value.trim_start();
                    let quote = v.chars().next()?;
                    if !matches!(quote, '\'' | '"') {
                        return None;
                    }
                    attrs = v[1..].split_once(quote)?.1.trim_start();
                }
                leaf = !tag.ends_with('/');
                if leaf {
                    if name == "lib" {
                        if stack.contains(&"lib") {
                            return None;
                        }
                        count += 1;
                        fields.clear();
                    }
                    stack.push(name)
                }
            }
            text.clear();
        } else {
            let n = input.find('<').unwrap_or(input.len());
            let v = &input[..n];
            if stack.is_empty() && !v.trim().is_empty() {
                return None;
            }
            text.push_str(v);
            input = &input[n..];
        }
    }
    (root && stack.is_empty()).then_some(out)
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::outbound_http::{OutboundHttpClient, OutboundResponse};

    struct Library;
    impl OutboundHttpClient for Library {
        fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
            assert_eq!(req.url, "https://data4library.kr/api/libSrchByBook?authKey=A%2BB&isbn=9781234567890&region=11");
            assert_eq!(req.max_response_bytes, LIMIT);
            assert_eq!(req.timeout_ms, 10_000);
            Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: bytes::Bytes::from_static(b"<response><lib><libCode>01</libCode><libName>Library</libName></lib></response>"),
            })
        }
    }
    #[test]
    fn configured_and_offline_provider() {
        let response = lookup(&Library, "A+B", "9781234567890", "11");
        assert_eq!(response["items"][0]["libraryCode"], "01");
        assert_eq!(response["status"], "ready");
        assert_eq!(
            lookup(&Library, "", "9781234567890", "")["status"],
            "not_configured"
        );
    }
    #[test]
    fn bounded_xml() {
        let row="<lib><libCode>007</libCode><libName><![CDATA[ 서울   도서관 ]]></libName><homepage>javascript:x</homepage><latitude>100</latitude><longitude>127</longitude></lib>";
        let body = format!(
            "<?xml version=\"1.0\"?><response><libs>{}</libs></response>",
            row.repeat(120)
        );
        let items = parse(&body).expect("소장 정보");
        assert_eq!(items.len(), 100);
        assert_eq!(
            items[0],
            json!({"libraryCode":"007","name":"서울 도서관","address":"","telephone":"","homepage":"","latitude":"","longitude":"127"})
        );
        for invalid in [
            "<a><b></a>",
            "<a>",
            "<!DOCTYPE a><a/>",
            "<a><!ENTITY a></a>",
            "<a/><b/>",
        ] {
            assert!(parse(invalid).is_none())
        }
        assert!(parse(&"x".repeat(LIMIT + 1)).is_none());
        assert!(parse(&format!("{}{}", "<a>".repeat(17), "</a>".repeat(17))).is_none());
    }
}
