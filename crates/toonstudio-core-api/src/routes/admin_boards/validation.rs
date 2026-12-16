use crate::crypto::{parse_iso8601_ms, sha256_hex};
use serde_json::Value;
use std::collections::HashSet;
use url::Url;

pub fn require(condition: bool) -> Option<()> {
    condition.then_some(())
}
pub fn text(v: &Value, max: usize, required: bool) -> Option<&str> {
    let s = v.as_str()?;
    require(s.encode_utf16().count() <= max && (!required || !s.trim().is_empty()))?;
    Some(s)
}
pub fn strings(v: &Value, fields: &str, max: usize, required: bool) -> Option<()> {
    for key in fields.split_whitespace() {
        text(&v[key], max, required)?;
    }
    Some(())
}
pub fn exact(v: &Value, fields: &str) -> Option<()> {
    let obj = v.as_object()?;
    let mut keys = fields.split_whitespace();
    require(obj.len() == keys.clone().count() && keys.all(|k| obj.contains_key(k)))
}
pub fn list(v: &Value, max: usize) -> Option<&[Value]> {
    let a = v.as_array()?;
    require(a.len() <= max)?;
    Some(a)
}
pub fn rows(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], Vec::as_slice)
}
pub fn find<'a>(v: &'a Value, id: &Value) -> Option<&'a Value> {
    rows(v).iter().find(|r| r["id"] == *id)
}
pub fn unique(v: &Value, key: &str) -> Option<()> {
    let mut ids = HashSet::new();
    require(v.as_array()?.iter().all(|r| ids.insert(&r[key])))
}
pub fn one_of(v: &Value, choices: &[&str]) -> Option<()> {
    require(choices.contains(&v.as_str()?))
}
pub fn http_url(v: &Value) -> Option<Url> {
    let u = Url::parse(text(v, 4096, true)?).ok()?;
    require(
        matches!(u.scheme(), "https" | "http")
            && u.host().is_some()
            && u.username().is_empty()
            && u.password().is_none(),
    )?;
    Some(u)
}
pub fn hex(s: &str, len: usize) -> bool {
    s.len() == len && s.bytes().all(|b| b.is_ascii_hexdigit())
}
pub fn integer(v: &Value) -> Option<u64> {
    v.as_u64().filter(|n| *n <= 9_007_199_254_740_991)
}
pub fn digest(v: &Value) -> String {
    sha256_hex(v.to_string().as_bytes())
}
pub fn bounded(v: &Value, depth: usize, nodes: usize, bytes: usize) -> Option<()> {
    fn visit(v: &Value, depth: usize, left: &mut usize) -> Option<()> {
        *left = left.checked_sub(1)?;
        match v {
            Value::Array(a) => {
                for child in a {
                    visit(child, depth.checked_sub(1)?, left)?;
                }
            }
            Value::Object(o) => {
                for (k, child) in o {
                    require(
                        !matches!(k.as_str(), "__proto__" | "constructor" | "prototype")
                            && !k.contains('\0'),
                    )?;
                    visit(child, depth.checked_sub(1)?, left)?;
                }
            }
            Value::String(s) => require(!s.contains('\0'))?,
            _ => (),
        }
        Some(())
    }
    let mut left = nodes;
    visit(v, depth, &mut left)?;
    require(v.to_string().len() <= bytes)
}

// Validate the calendar before parsing offsets: the core timestamp converter
// intentionally accepts overflow days. Loose dates are allowed only for the
// personal submission ledger (minute precision, optional zone, compact offset).
pub fn timestamp(s: &str, loose: bool) -> Option<i64> {
    require(s.is_ascii())?;
    let day = s.get(..10)?;
    let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
    require(
        digits(&day[..4])
            && digits(&day[5..7])
            && digits(&day[8..])
            && &day[4..5] == "-"
            && &day[7..8] == "-",
    )?;
    let y = day[..4].parse::<u32>().ok()?;
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let max = match &day[5..7] {
        "02" => 28 + u32::from(leap),
        "04" | "06" | "09" | "11" => 30,
        _ => 31,
    };
    require(day[8..].parse::<u32>().ok()? <= max)?;
    if s.len() == 10 {
        return parse_iso8601_ms(&format!("{day}T00:00:00Z"));
    }
    require(s.get(10..11) == Some("T") || (loose && s.get(10..11) == Some(" ")))?;
    let tail = s.get(11..)?;
    let split = tail.find(['Z', '+', '-']).unwrap_or(tail.len());
    let (time, zone) = tail.split_at(split);
    let zone = if loose && zone.is_empty() {
        "Z".to_string()
    } else if loose && zone.len() == 5 {
        format!("{}:{}", &zone[..3], &zone[3..])
    } else {
        zone.to_owned()
    };
    require(zone == "Z" || (zone.len() == 6 && digits(&zone[1..3]) && digits(&zone[4..])))?;
    let time = if loose && time.len() == 5 {
        format!("{time}:00")
    } else {
        time.to_owned()
    };
    require(digits(time.get(..2)?) && digits(time.get(3..5)?) && digits(time.get(6..8)?))?;
    require(
        time.len() == 8
            || ((10..=12).contains(&time.len()) && &time[8..9] == "." && digits(&time[9..])),
    )?;
    parse_iso8601_ms(&format!("{day}T{time}{zone}"))
}

pub fn uuid(v: &Value) -> Option<&str> {
    let id = v.as_str()?;
    require(
        super::super::me_validation::is_valid_uuid(id)
            && ((matches!(id.as_bytes()[14], b'1'..=b'8')
                && b"89aAbB".contains(&id.as_bytes()[19]))
                || id == "00000000-0000-0000-0000-000000000000"
                || id.eq_ignore_ascii_case("ffffffff-ffff-ffff-ffff-ffffffffffff")),
    )?;
    Some(id)
}
pub fn dates(v: &Value, fields: &str) -> Option<()> {
    for key in fields.split_whitespace() {
        let s = v[key].as_str()?;
        if !s.is_empty() {
            timestamp(s, true)?;
        }
    }
    Some(())
}
pub fn trim_id(v: &mut Value) -> Option<()> {
    let id = v.as_str()?.trim();
    require(!id.is_empty() && id.encode_utf16().count() <= 120)?;
    *v = Value::String(id.to_owned());
    Some(())
}
pub fn links(v: &Value) -> Option<()> {
    for link in list(v, 30)? {
        exact(link, "label url")?;
        text(&link["label"], 12000, true)?;
        http_url(&link["url"])?;
    }
    Some(())
}
pub fn changed(v: &Value, old: &Value, keys: &str) -> bool {
    keys.split_whitespace().any(|k| v[k] != old[k])
}
pub fn same_task(t: &Value, old: &Value) -> bool {
    let mut copy = t.clone();
    copy["updatedAt"] = old["updatedAt"].clone();
    copy == *old
}
