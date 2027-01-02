//! Base64/Base64URL, CSPRNG(`urandom`), UUID v4, ISO-8601 UTC 시간 유틸리티.

use std::cell::RefCell;
use std::fs::File;
use std::io::Read;
use std::time::{SystemTime, UNIX_EPOCH};

use super::sha256;

thread_local! {
    static URANDOM_FILE: RefCell<Option<File>> = const { RefCell::new(None) };
}

const B64URL_ALPHABET: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

pub fn base64url_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = *chunk.get(1).unwrap_or(&0) as usize;
        let b2 = *chunk.get(2).unwrap_or(&0) as usize;
        out.push(B64URL_ALPHABET[b0 >> 2] as char);
        out.push(B64URL_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)] as char);
        if chunk.len() > 1 {
            out.push(B64URL_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] as char);
        }
        if chunk.len() > 2 {
            out.push(B64URL_ALPHABET[b2 & 0x3f] as char);
        }
    }
    out
}

pub fn base64_encode(input: &[u8]) -> String {
    let mut out = base64url_encode(input).replace('-', "+").replace('_', "/");
    while !out.len().is_multiple_of(4) {
        out.push('=')
    }
    out
}
pub fn base64url_decode(input: &str) -> Option<Vec<u8>> {
    if input.len() % 4 == 1 {
        return None;
    }
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity((bytes.len() * 3) / 4);
    for chunk in bytes.chunks(4) {
        let v0 = b64val(chunk[0])?;
        let v1 = b64val(chunk[1])?;
        out.push((v0 << 2) | (v1 >> 4));
        match chunk.len() {
            2 => {
                // 정본 무패딩 base64url: 마지막 4개의 미사용 하위 비트는 반드시 0이어야 한다.
                if (v1 & 0x0f) != 0 {
                    return None;
                }
            }
            3 => {
                let v2 = b64val(chunk[2])?;
                // 정본 무패딩 base64url: 마지막 2개의 미사용 하위 비트는 반드시 0이어야 한다.
                if (v2 & 0x03) != 0 {
                    return None;
                }
                out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
            }
            4 => {
                let v2 = b64val(chunk[2])?;
                let v3 = b64val(chunk[3])?;
                out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
                out.push(((v2 & 0x03) << 6) | v3);
            }
            _ => return None,
        }
    }
    Some(out)
}

fn b64val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'-' => Some(62),
        b'_' => Some(63),
        _ => None,
    }
}
fn with_urandom<T>(f: impl FnOnce(&mut File) -> std::io::Result<T>) -> std::io::Result<T> {
    URANDOM_FILE.with(|slot| {
        let mut guard = slot.borrow_mut();
        if guard.is_none() {
            *guard = Some(File::open("/dev/urandom")?);
        }
        let file = guard
            .as_mut()
            .ok_or_else(|| std::io::Error::other("/dev/urandom handle missing"))?;
        match f(file) {
            Ok(val) => Ok(val),
            Err(err) => {
                *guard = None;
                Err(err)
            }
        }
    })
}

pub fn random_bytes_into(dst: &mut [u8]) -> std::io::Result<()> {
    if dst.is_empty() {
        return Ok(());
    }
    with_urandom(|file| file.read_exact(dst))
}

pub fn random_bytes(len: usize) -> std::io::Result<Vec<u8>> {
    if len == 0 {
        return Ok(Vec::new());
    }
    with_urandom(|file| {
        let mut buf = Vec::with_capacity(len);
        let read = file.by_ref().take(len as u64).read_to_end(&mut buf)?;
        if read != len || buf.len() != len {
            return Err(std::io::Error::new(
                std::io::ErrorKind::UnexpectedEof,
                "failed to fill whole buffer",
            ));
        }
        Ok(buf)
    })
}

#[inline]
pub fn write_uuid_v4_bytes(out: &mut [u8; 36]) {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut bytes = [0_u8; 16];
    if random_bytes_into(&mut bytes).is_err() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        bytes = sha256(&nanos.to_le_bytes())[..16]
            .try_into()
            .unwrap_or([0; 16]);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    let mut pos = 0;
    for (i, &b) in bytes.iter().enumerate() {
        if matches!(i, 4 | 6 | 8 | 10) {
            out[pos] = b'-';
            pos += 1;
        }
        out[pos] = HEX[(b >> 4) as usize];
        out[pos + 1] = HEX[(b & 0x0f) as usize];
        pos += 2;
    }
}

pub fn random_uuid_v4() -> String {
    let mut out = [0_u8; 36];
    write_uuid_v4_bytes(&mut out);
    // HEX와 '-'만 쓰므로 항상 유효한 ASCII UTF-8이다.
    String::from_utf8(out.to_vec()).unwrap_or_default()
}
pub fn unix_timestamp_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    (year, m as u32, d as u32)
}

fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let y = y - if m <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = m as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + (d as u64) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + (doe as i64) - 719_468
}
pub fn format_iso8601_utc(ms: u64) -> String {
    let total_secs = (ms / 1000) as i64;
    let millis = ms % 1000;
    let days = total_secs.div_euclid(86_400);
    let rem = total_secs.rem_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    let hour = rem / 3600;
    let min = (rem % 3600) / 60;
    let sec = rem % 60;
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{min:02}:{sec:02}.{millis:03}Z")
}

pub fn utc_day_key(ms: u64) -> String {
    format_iso8601_utc(ms)[..10].to_string()
}

pub fn utc_month_key(ms: u64) -> String {
    format_iso8601_utc(ms)[..7].to_string()
}

pub fn next_utc_midnight_ms(ms: u64) -> u64 {
    const DAY_MS: u64 = 86_400_000;
    ((ms / DAY_MS) + 1) * DAY_MS
}

// 다음 달 같은 날짜로 옮기되, 그 날짜가 없는 달(1월 31일 → 2월)은 말일로 맞춘다.
// 현재 달 일수를 그대로 더하면 1월 31일이 3월 3일로 넘어가 2월 청구가 사라진다.
pub fn next_month_ms(ms: u64) -> u64 {
    const DAY_MS: u64 = 86_400_000;
    let (year, month, day) = civil_from_days((ms / DAY_MS) as i64);
    let (next_year, next_month) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let (after_year, after_month) = if next_month == 12 {
        (next_year + 1, 1)
    } else {
        (next_year, next_month + 1)
    };
    let days_in_next_month =
        (days_from_civil(after_year, after_month, 1) - days_from_civil(next_year, next_month, 1))
            as u32;
    let clamped_day = day.min(days_in_next_month);
    let next_days = days_from_civil(next_year, next_month, clamped_day);
    (next_days as u64) * DAY_MS + (ms % DAY_MS)
}
pub fn next_utc_month_reset_iso(ms: u64) -> String {
    let days = (ms / 86_400_000) as i64;
    let (year, month, _) = civil_from_days(days);
    let (ny, nm) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let next_days = days_from_civil(ny, nm, 1);
    format_iso8601_utc((next_days as u64) * 86_400_000)
}
pub fn parse_iso8601_ms(raw: &str) -> Option<i64> {
    let bytes = raw.as_bytes();
    if bytes.len() < 20 || bytes[4] != b'-' || bytes[7] != b'-' || bytes[10] != b'T' {
        return None;
    }
    let year: i64 = raw.get(0..4)?.parse().ok()?;
    let month: u32 = raw.get(5..7)?.parse().ok()?;
    let day: u32 = raw.get(8..10)?.parse().ok()?;
    if bytes[13] != b':' || bytes[16] != b':' {
        return None;
    }
    let hour: i64 = raw.get(11..13)?.parse().ok()?;
    let min: i64 = raw.get(14..16)?.parse().ok()?;
    let sec: i64 = raw.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || min > 59 || sec > 59 {
        return None;
    }
    let mut idx = 19;
    let mut millis: i64 = 0;
    if bytes.get(idx) == Some(&b'.') {
        idx += 1;
        let start = idx;
        while idx < bytes.len() && bytes[idx].is_ascii_digit() {
            idx += 1;
        }
        if idx == start {
            return None;
        }
        let frac = &raw[start..idx];
        let padded = format!("{frac:0<3}");
        millis = padded.get(0..3)?.parse().ok()?;
    }
    let offset_secs = parse_tz_offset(raw.get(idx..)?)?;
    let days = days_from_civil(year, month, day);
    let secs = days * 86_400 + hour * 3_600 + min * 60 + sec - offset_secs;
    Some(secs * 1_000 + millis)
}

fn parse_tz_offset(tz: &str) -> Option<i64> {
    if tz == "Z" {
        return Some(0);
    }
    let bytes = tz.as_bytes();
    if bytes.len() != 6 || (bytes[0] != b'+' && bytes[0] != b'-') || bytes[3] != b':' {
        return None;
    }
    let sign = if bytes[0] == b'-' { -1 } else { 1 };
    let oh: i64 = tz.get(1..3)?.parse().ok()?;
    let om: i64 = tz.get(4..6)?.parse().ok()?;
    if oh > 23 || om > 59 {
        return None;
    }
    Some(sign * (oh * 3_600 + om * 60))
}
fn decode_test_hex_nibble(b: u8) -> u8 {
    match b {
        b'0'..=b'9' => b - b'0',
        b'a'..=b'f' => b - b'a' + 10,
        b'A'..=b'F' => b - b'A' + 10,
        _ => panic!("invalid test hex byte: {b}"),
    }
}

pub fn decode_test_hex(hex: &str) -> Vec<u8> {
    assert!(hex.len().is_multiple_of(2), "odd test hex length");
    hex.as_bytes()
        .as_chunks::<2>()
        .0
        .iter()
        .map(|pair| (decode_test_hex_nibble(pair[0]) << 4) | decode_test_hex_nibble(pair[1]))
        .collect()
}
