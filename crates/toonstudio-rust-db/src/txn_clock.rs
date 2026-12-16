#![forbid(unsafe_code)]
//! 결정적 트랜잭션 타임스탬프(`TxnClock`), `now()` / `DEFAULT (now())` 고정 및 WAL 재시작 단조성 보장.

use std::time::{SystemTime, UNIX_EPOCH};

/// 트랜잭션 시작 시각을 결정적으로 발급하고 WAL 재시작 이후에도 단조 증가를 유지하는 시계.
#[derive(Debug, Clone)]
pub struct TxnClock {
    last_issued_ms: u64,
    override_wall_ms: Option<u64>,
}

impl TxnClock {
    pub fn new(persisted_last_ms: u64) -> Self {
        Self {
            last_issued_ms: persisted_last_ms,
            override_wall_ms: None,
        }
    }

    pub fn last_issued_ms(&self) -> u64 {
        self.last_issued_ms
    }

    pub fn set_persisted_floor(&mut self, floor_ms: u64) {
        self.last_issued_ms = self.last_issued_ms.max(floor_ms);
    }

    pub fn set_override_wall_ms(&mut self, wall_ms: Option<u64>) {
        self.override_wall_ms = wall_ms;
    }

    /// 현재 OS 시각(또는 테스트 오버라이드)과 이전 발급 상한을 비교해 엄격한 단조 타임스탬프를 발급한다.
    pub fn next_begin_ts_ms(&mut self) -> u64 {
        let wall = self.override_wall_ms.unwrap_or_else(current_wall_epoch_ms);
        let floor = self.last_issued_ms.saturating_add(1);
        let issued = wall.max(floor).max(1);
        self.last_issued_ms = issued;
        issued
    }
}

pub fn current_wall_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
        .unwrap_or(1)
        .max(1)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UtcDateTime {
    pub year: i64,
    pub month: u32,
    pub day: u32,
    pub hour: u32,
    pub minute: u32,
    pub second: u32,
    pub millis: u32,
}

pub fn decompose_utc_epoch_ms(epoch_ms: u64) -> UtcDateTime {
    let total_secs = epoch_ms / 1_000;
    let millis = (epoch_ms % 1_000) as u32;
    let days = (total_secs / 86_400) as i64;
    let secs_of_day = (total_secs % 86_400) as u32;
    let hour = secs_of_day / 3_600;
    let minute = (secs_of_day % 3_600) / 60;
    let second = secs_of_day % 60;

    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = y + if month <= 2 { 1 } else { 0 };
    UtcDateTime {
        year,
        month,
        day,
        hour,
        minute,
        second,
        millis,
    }
}

/// 밀리초 UTC 에포크를 사전순과 시각순이 일치하는 ISO-8601(`YYYY-MM-DDTHH:MM:SS.mmmZ`)로 직렬화한다.
pub fn format_utc_iso8601_ms(epoch_ms: u64) -> String {
    let dt = decompose_utc_epoch_ms(epoch_ms);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
        dt.year, dt.month, dt.day, dt.hour, dt.minute, dt.second, dt.millis
    )
}

/// 결정적 `STRFTIME(fmt, ['now' | iso_or_epoch])` 포맷터.
pub fn format_strftime(fmt: &str, epoch_ms: u64) -> String {
    let dt = decompose_utc_epoch_ms(epoch_ms);
    let unix_secs = epoch_ms / 1_000;
    let mut out = String::with_capacity(fmt.len() + 16);
    let mut chars = fmt.chars();
    while let Some(ch) = chars.next() {
        if ch != '%' {
            out.push(ch);
            continue;
        }
        match chars.next() {
            Some('Y') => out.push_str(&format!("{:04}", dt.year)),
            Some('m') => out.push_str(&format!("{:02}", dt.month)),
            Some('d') => out.push_str(&format!("{:02}", dt.day)),
            Some('H') => out.push_str(&format!("{:02}", dt.hour)),
            Some('M') => out.push_str(&format!("{:02}", dt.minute)),
            Some('S') => out.push_str(&format!("{:02}", dt.second)),
            Some('f') => out.push_str(&format!("{:02}.{:03}", dt.second, dt.millis)),
            Some('s') => out.push_str(&unix_secs.to_string()),
            Some('%') => out.push('%'),
            Some(other) => {
                out.push('%');
                out.push(other);
            }
            None => out.push('%'),
        }
    }
    out
}

/// ISO-8601(`YYYY-MM-DD[THH:MM:SS[.mmm][Z]]`) 문자열을 UTC 에포크 밀리초로 파싱한다.
pub fn parse_utc_iso8601_ms(input: &str) -> Option<u64> {
    let s = input.trim();
    if !s.is_ascii() || s.len() < 10 {
        return None;
    }
    let bytes = s.as_bytes();
    if bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    if !bytes[0..4].iter().all(u8::is_ascii_digit)
        || !bytes[5..7].iter().all(u8::is_ascii_digit)
        || !bytes[8..10].iter().all(u8::is_ascii_digit)
    {
        return None;
    }
    let year: i64 = s[0..4].parse().ok()?;
    let month: u32 = s[5..7].parse().ok()?;
    let day: u32 = s[8..10].parse().ok()?;
    let max_day = days_in_month(year, month)?;
    if day == 0 || day > max_day {
        return None;
    }
    let (mut hour, mut minute, mut second, mut millis) = (0u64, 0u64, 0u64, 0u64);
    if s.len() > 10 {
        let sep = bytes[10];
        if sep != b'T' && sep != b' ' {
            return None;
        }
        let rest = s[11..].trim_end_matches('Z');
        if rest.len() < 8 || rest.as_bytes()[2] != b':' || rest.as_bytes()[5] != b':' {
            return None;
        }
        let rb = rest.as_bytes();
        if !rb[0..2].iter().all(u8::is_ascii_digit)
            || !rb[3..5].iter().all(u8::is_ascii_digit)
            || !rb[6..8].iter().all(u8::is_ascii_digit)
        {
            return None;
        }
        hour = rest[0..2].parse().ok()?;
        minute = rest[3..5].parse().ok()?;
        second = rest[6..8].parse().ok()?;
        if hour > 23 || minute > 59 || second > 59 {
            return None;
        }
        if rest.len() > 8 {
            let digits = rest[8..].strip_prefix('.')?;
            if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            let padded = format!("{digits:0<3}");
            millis = padded[0..3].parse().ok()?;
        }
    }
    let days = days_from_civil(year, month, day);
    if days < 0 {
        return None;
    }
    let total_secs = (days as u64) * 86_400 + hour * 3_600 + minute * 60 + second;
    Some(total_secs * 1_000 + millis)
}

fn is_leap_year(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

fn days_in_month(year: i64, month: u32) -> Option<u32> {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => Some(31),
        4 | 6 | 9 | 11 => Some(30),
        2 => Some(if is_leap_year(year) { 29 } else { 28 }),
        _ => None,
    }
}

fn days_from_civil(y: i64, m: u32, d: u32) -> i64 {
    let adj_y = y - if m <= 2 { 1 } else { 0 };
    let era = if adj_y >= 0 { adj_y } else { adj_y - 399 } / 400;
    let yoe = (adj_y - era * 400) as u64;
    let mp = u64::from(if m > 2 { m - 3 } else { m + 9 });
    let doy = (153 * mp + 2) / 5 + u64::from(d) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + (doe as i64) - 719_468
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_utc_iso8601_validates_exact_calendar_days_and_leap_years() {
        assert_eq!(parse_utc_iso8601_ms("2026-02-31"), None);
        assert_eq!(parse_utc_iso8601_ms("2026-02-29"), None);
        assert_eq!(parse_utc_iso8601_ms("2026-04-31T12:00:00Z"), None);
        assert_eq!(parse_utc_iso8601_ms("2100-02-29"), None);
        assert_eq!(parse_utc_iso8601_ms("2026-00-15"), None);
        assert_eq!(parse_utc_iso8601_ms("2026-02-00"), None);
        assert!(parse_utc_iso8601_ms("2026-02-28T23:59:59.999Z").is_some());
        assert!(parse_utc_iso8601_ms("2024-02-29T00:00:00Z").is_some());
        assert!(parse_utc_iso8601_ms("2000-02-29").is_some());
        assert!(parse_utc_iso8601_ms("2400-02-29").is_some());
    }
}
