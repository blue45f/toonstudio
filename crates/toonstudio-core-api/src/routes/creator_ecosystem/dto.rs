use super::*;
use url::Url;

const TYPES: &[&str] = &[
    "goods",
    "video",
    "brand",
    "advertising",
    "publishing",
    "animation",
    "game",
    "popup_event",
    "overseas_license",
    "adaptation",
    "other",
];
fn bounded(s: &str, max: usize) -> String {
    let mut length = 0;
    s.chars()
        .take_while(|c| {
            length += c.len_utf16();
            length <= max
        })
        .collect()
}
pub(super) fn line(s: &str, max: usize) -> String {
    bounded(&s.split_whitespace().collect::<Vec<_>>().join(" "), max)
}
fn clean(v: &Value, max: usize) -> String {
    line(v.as_str().unwrap_or_default(), max)
}
fn multiline(v: &Value, max: usize) -> String {
    let mut text = String::new();
    for c in v
        .as_str()
        .unwrap_or_default()
        .replace("\r\n", "\n")
        .replace('\r', "\n")
        .trim()
        .chars()
    {
        if c == '\n' {
            if !text.ends_with("\n\n") {
                text.push(c)
            }
        } else if c.is_whitespace() {
            if !text.ends_with(' ') {
                text.push(' ')
            }
        } else {
            text.push(c)
        }
    }
    bounded(&text, max)
}
fn https(v: &Value, required: bool) -> Result<String, ApiError> {
    let raw = clean(v, 600);
    if raw.is_empty() && !required {
        return Ok(raw);
    }
    Url::parse(&raw)
        .ok()
        .filter(|u| {
            u.scheme() == "https"
                && u.username().is_empty()
                && u.password().is_none()
                && u.has_host()
        })
        .map(String::from)
        .ok_or_else(|| bad("안전한 HTTPS 주소를 입력해 주세요."))
}
fn list(v: &Value, max: usize) -> Vec<String> {
    let mut out = Vec::new();
    for item in v.as_array().into_iter().flatten() {
        let t = clean(item, max);
        if !t.is_empty() && !out.contains(&t) {
            out.push(t);
            if out.len() == 12 {
                break;
            }
        }
    }
    out
}
pub(super) fn isbn(s: &str) -> String {
    let code: String = line(s, 30)
        .chars()
        .filter(|c| c.is_ascii_digit() || matches!(c, 'x' | 'X'))
        .collect();
    if code.len() == 13 && code.bytes().all(|b| b.is_ascii_digit()) {
        code
    } else {
        String::new()
    }
}
fn choice<'a>(v: &'a Value, options: &'a [&str]) -> &'a str {
    v.as_str()
        .filter(|s| options.contains(s))
        .unwrap_or(options[0])
}
pub(super) fn preferences(v: &Value) -> Result<Value, ApiError> {
    if !v.is_object() {
        return Err(bad("제안 수신 설정을 확인해 주세요."));
    }
    let mut types = Vec::new();
    for t in v["acceptedTypes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
    {
        if TYPES.contains(&t) && !types.contains(&t) {
            types.push(t)
        }
    }
    Ok(
        json!({"discoverable":v["discoverable"]==true,"acceptedTypes":types,"acceptUnverified":v["acceptUnverified"]==true,"note":multiline(&v["note"],500)}),
    )
}
pub(super) fn business(v: &Value) -> Result<Value, ApiError> {
    let org = clean(&v["organization"], 120);
    let email = clean(&v["contactEmail"], 254).to_lowercase();
    let note = multiline(&v["evidenceNote"], 1200);
    if org.encode_utf16().count() < 2 {
        return Err(bad("기업·단체명을 2자 이상 입력해 주세요."));
    }
    let website = https(&v["website"], true)?;
    if email.contains(char::is_whitespace)
        || !email.split_once('@').is_some_and(|(local, host)| {
            !local.is_empty()
                && !host.contains('@')
                && host
                    .match_indices('.')
                    .any(|(i, _)| i > 0 && i + 1 < host.len())
        })
    {
        return Err(bad("업무용 연락 이메일을 확인해 주세요."));
    }
    if note.encode_utf16().count() < 5 {
        return Err(bad("기업 확인에 참고할 설명을 5자 이상 입력해 주세요."));
    }
    if v["consentAccepted"] != true {
        return Err(bad(
            "기업 확인 및 제안 전달을 위한 정보 처리에 동의해 주세요.",
        ));
    }
    Ok(json!({"organization":org,"website":website,"contactEmail":email,"evidenceNote":note}))
}
fn amount(v: &Value) -> Option<u64> {
    let n = match v {
        Value::Null => 0.,
        Value::Bool(b) => u8::from(*b) as f64,
        Value::String(s) if s.trim().is_empty() => 0.,
        Value::String(s) => s.trim().parse().ok()?,
        _ => v.as_f64()?,
    };
    ((0.0..=10_000_000_000.).contains(&n) && n.fract() == 0.).then_some(n as u64)
}
pub(super) fn proposal(v: &Value) -> Result<Value, ApiError> {
    let target = clean(&v["targetCreatorId"], 200);
    if target.is_empty() {
        return Err(bad("제안을 받을 작가를 선택해 주세요."));
    }
    let kind = v["type"]
        .as_str()
        .filter(|s| TYPES.contains(s))
        .ok_or_else(|| bad("협업 제안 유형을 확인해 주세요."))?;
    let title = clean(&v["title"], 120);
    let summary = multiline(&v["summary"], 4000);
    if title.encode_utf16().count() < 3 || summary.encode_utf16().count() < 20 {
        return Err(bad("제목과 제안 내용을 충분히 입력해 주세요."));
    }
    let (low, high) = amount(&v["budgetMinWon"])
        .zip(amount(&v["budgetMaxWon"]))
        .filter(|(l, h)| l <= h)
        .ok_or_else(|| bad("예산 범위를 확인해 주세요."))?;
    let duration = amount(&v["durationMonths"])
        .filter(|n| *n <= 120)
        .ok_or_else(|| bad("계약 기간은 0~120개월 범위로 입력해 주세요."))?;
    let url = https(&v["projectUrl"], false)?;
    if v["consentAccepted"] != true {
        return Err(bad("제안 전달 및 연락 정보 공유에 동의해 주세요."));
    }
    Ok(json!({
        "targetCreatorId": target, "type": kind, "title": title, "summary": summary,
        "budgetMinWon": low, "budgetMaxWon": high,
        "currency": choice(&v["currency"], &["KRW", "USD", "JPY", "EUR"]),
        "territories": list(&v["territories"], 50), "exclusive": v["exclusive"] == true,
        "durationMonths": duration, "projectUrl": url,
        "rightsRequested": list(&v["rightsRequested"], 80)
    }))
}
pub(super) fn book(v: &Value) -> Result<Value, ApiError> {
    let title = clean(&v["title"], 300);
    if title.is_empty() {
        return Err(bad("도서 제목을 입력해 주세요."));
    }
    let raw = clean(&v["isbn13"], 30);
    let code = isbn(&raw);
    if !raw.is_empty() && code.is_empty() {
        return Err(bad("ISBN-13 형식을 확인해 주세요."));
    }
    Ok(json!({
        "isbn13": code, "title": title, "creator": clean(&v["creator"], 300),
        "publisher": clean(&v["publisher"], 200), "volumeLabel": clean(&v["volumeLabel"], 80),
        "coverUrl": https(&v["coverUrl"], false)?,
        "ownershipStatus": choice(&v["ownershipStatus"], &["owned", "wanted", "borrowed", "lent", "sold", "lost"]),
        "readStatus": choice(&v["readStatus"], &["unread", "reading", "read"]),
        "editionType": choice(&v["editionType"], &["standard", "limited", "first", "signed", "digital"]),
        "lentTo": clean(&v["lentTo"], 100), "notes": multiline(&v["notes"], 1200),
        "sourceProvider": clean(&v["sourceProvider"], 80), "sourceUrl": https(&v["sourceUrl"], false)?
    }))
}
