//! packages/core/src/promotion.ts. These URLs are never fetched by the API.
use crate::{
    crypto::{format_iso8601_utc, parse_iso8601_ms},
    http_types::HttpRequest,
    security_middleware::ApiError,
};
use serde_json::{json, Value};
use url::Url;

const KINDS: &[&str] = &["series", "trailer", "process", "feedback"];
const STAGES: &[&str] = &["amateur", "debut", "serializing"];
const GENRES: &[&str] = &[
    "판타지",
    "로맨스",
    "드라마",
    "액션",
    "일상",
    "코미디",
    "스릴러",
    "SF",
    "무협",
    "기타",
];

pub fn text(v: &Value) -> String {
    v.as_str()
        .unwrap_or_default()
        .trim()
        .replace("\r\n", "\n")
        .replace('\r', "\n")
}
fn safe_url(raw: &str) -> Option<Url> {
    if raw.encode_utf16().count() > 1000 || raw.bytes().any(|b| b <= 32 || b == 127) {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    let host = url.host_str()?;
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || !host.contains('.')
        || [
            "localhost",
            "127.",
            "0.",
            "10.",
            "192.168.",
            "169.254.",
            "[",
        ]
        .iter()
        .any(|s| host.starts_with(s))
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host
            .strip_prefix("172.")
            .and_then(|s| s.split_once('.'))
            .and_then(|(octet, _)| octet.parse::<u8>().ok())
            .is_some_and(|v| (16..=31).contains(&v))
    {
        return None;
    }
    Some(url)
}
fn video(raw: &str) -> Option<String> {
    let u = safe_url(raw)?;
    let parts: Vec<_> = u.path_segments()?.filter(|v| !v.is_empty()).collect();
    let id = match (u.host_str()?, parts.as_slice()) {
        ("vimeo.com" | "www.vimeo.com", [n])
            if (6..=12).contains(&n.len()) && n.bytes().all(|b| b.is_ascii_digit()) =>
        {
            return Some(format!("https://vimeo.com/{n}"))
        }
        ("youtu.be", [id])
        | ("youtube.com" | "www.youtube.com" | "m.youtube.com", ["shorts" | "embed", id]) => {
            id.to_string()
        }
        ("youtube.com" | "www.youtube.com" | "m.youtube.com", _) if u.path() == "/watch" => {
            u.query_pairs().find(|(k, _)| k == "v")?.1.into_owned()
        }
        _ => return None,
    };
    (id.len() == 11
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b)))
    .then(|| format!("https://www.youtube.com/watch?v={id}"))
}
fn cover(raw: &str) -> bool {
    if raw.is_empty() {
        return true;
    }
    let Some(data) = raw.strip_prefix("data:image/jpeg;base64,") else {
        return false;
    };
    let encoded = data.trim_end_matches('=');
    let padding = data.len() - encoded.len();
    encoded.starts_with("/9j/")
        && data.len().is_multiple_of(4)
        && padding <= 2
        && data.len() / 4 * 3 - padding <= 128 * 1024
        && encoded
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"+/".contains(&b))
}
pub fn payload(v: &Value) -> Result<Value, ApiError> {
    for (key, choices) in [("kind", KINDS), ("genre", GENRES), ("stage", STAGES)] {
        if !v[key].as_str().is_some_and(|s| choices.contains(&s)) {
            return Err(ApiError::bad_request(
                "게시물 유형·활동 단계·장르를 선택해 주세요.",
            ));
        }
    }
    let mut data =
        json!({"kind":v["kind"],"stage":v["stage"],"genre":v["genre"],"rightsConfirmed":true});
    for (key, min, max) in [
        ("title", 3, 100),
        ("seriesTitle", 2, 100),
        ("description", 20, 4000),
        ("contentWarning", 0, 150),
    ] {
        let s = text(&v[key]);
        if !(min..=max).contains(&s.encode_utf16().count()) {
            return Err(ApiError::bad_request(&format!(
                "{key}: {min}~{max}자로 입력해 주세요."
            )));
        }
        data[key] = Value::String(s);
    }
    let link = text(&v["readingUrl"]);
    data["readingUrl"] = Value::String(if link.is_empty() {
        link
    } else {
        safe_url(&link)
            .ok_or_else(|| ApiError::bad_request("작품 링크는 공개된 https 주소로 입력해 주세요."))?
            .to_string()
    });
    let raw = text(&v["videoUrl"]);
    data["videoUrl"] = Value::String(if raw.is_empty() && v["kind"] != "trailer" {
        raw
    } else {
        video(&raw).ok_or_else(|| {
            ApiError::bad_request("YouTube 영상·Shorts 또는 공개 Vimeo 영상 주소를 입력해 주세요.")
        })?
    });
    if !v["cover"].as_str().is_some_and(cover) {
        return Err(ApiError::bad_request(
            "표지는 128KB 이하의 변환된 JPEG 이미지여야 해요.",
        ));
    }
    data["cover"] = v["cover"].clone();
    let bad = || ApiError::bad_request("태그는 24자 이내로 최대 8개까지 입력해 주세요.");
    let mut tags = vec![];
    for t in v["tags"]
        .as_array()
        .filter(|a| a.len() <= 8)
        .ok_or_else(bad)?
    {
        let tag = t
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.encode_utf16().count() <= 24)
            .ok_or_else(bad)?;
        let tag = tag.strip_prefix('#').unwrap_or(tag);
        if !tag.is_empty() && !tags.contains(&tag) {
            tags.push(tag);
        }
    }
    data["tags"] = json!(tags);
    if v["rightsConfirmed"] != true {
        return Err(ApiError::bad_request(
            "작품·이미지·영상·음원의 게시 권한을 확인해 주세요.",
        ));
    }
    Ok(data)
}
pub fn filters(req: &HttpRequest) -> Result<Vec<(&'static str, &str)>, ApiError> {
    let mut out = vec![];
    for (key, values) in [("kind", KINDS), ("stage", STAGES), ("genre", GENRES)] {
        if let Some(s) = req.query_first(key).filter(|s| !matches!(*s, "" | "all")) {
            if !values.contains(&s) {
                return Err(ApiError::bad_request(
                    "게시물 유형·활동 단계·장르를 확인해 주세요.",
                ));
            }
            out.push((key, s));
        }
    }
    Ok(out)
}
pub fn cursor(s: &str) -> Option<(u64, &str)> {
    let (stamp, id) = s.split_once('|')?;
    let ms = u64::try_from(parse_iso8601_ms(stamp)?).ok()?;
    (format_iso8601_utc(ms) == stamp
        && super::super::me_validation::is_valid_uuid(id)
        && matches!(id.as_bytes()[14], b'1'..=b'5')
        && b"89abAB".contains(&id.as_bytes()[19]))
    .then_some((ms, id))
}
