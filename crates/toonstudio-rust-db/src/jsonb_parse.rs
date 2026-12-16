#![forbid(unsafe_code)]
//! 재귀 깊이 제한을 갖춘 JSON 파서 (`JsonbValue`, PostgreSQL JSONB 정규화 전처리).

use crate::decimal::Decimal;
use crate::storage_traits::ToonDbError;
use std::collections::BTreeMap;

const MAX_JSONB_DEPTH: usize = 64;
const MAX_JSONB_INPUT_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq)]
pub enum JsonbValue {
    Null,
    Bool(bool),
    Number(JsonbNumber),
    String(String),
    Array(Vec<JsonbValue>),
    Object(BTreeMap<String, JsonbValue>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum JsonbNumber {
    Int64(i64),
    Decimal(Decimal),
    RawFloat(String),
}

impl JsonbValue {
    pub fn type_name(&self) -> &'static str {
        match self {
            Self::Null => "null",
            Self::Bool(_) => "boolean",
            Self::Number(_) => "number",
            Self::String(_) => "string",
            Self::Array(_) => "array",
            Self::Object(_) => "object",
        }
    }
}

pub fn parse_jsonb(raw: &str) -> Result<JsonbValue, ToonDbError> {
    if raw.len() > MAX_JSONB_INPUT_BYTES {
        return Err(ToonDbError::Serialization(
            "JSONB 입력 크기가 상한(16MiB)을 초과했습니다".into(),
        ));
    }
    let mut parser = JsonbParser {
        bytes: raw.as_bytes(),
        pos: 0,
    };
    parser.skip_ws();
    let val = parser.parse_value(0)?;
    parser.skip_ws();
    if parser.pos != parser.bytes.len() {
        return Err(ToonDbError::Serialization(
            "JSONB 값 뒤에 예상치 않은 문자가 있습니다".into(),
        ));
    }
    Ok(val)
}

struct JsonbParser<'a> {
    bytes: &'a [u8],
    pos: usize,
}

impl<'a> JsonbParser<'a> {
    fn skip_ws(&mut self) {
        while self.pos < self.bytes.len()
            && matches!(self.bytes[self.pos], b' ' | b'\t' | b'\r' | b'\n')
        {
            self.pos += 1;
        }
    }

    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.pos).copied()
    }

    fn parse_value(&mut self, depth: usize) -> Result<JsonbValue, ToonDbError> {
        if depth > MAX_JSONB_DEPTH {
            return Err(ToonDbError::Serialization(
                "JSONB 중첩 깊이 상한(64)을 초과했습니다".into(),
            ));
        }
        self.skip_ws();
        let Some(b) = self.peek() else {
            return Err(ToonDbError::Serialization("예기치 않은 JSONB 끝".into()));
        };
        match b {
            b'n' => self.parse_lit(b"null", JsonbValue::Null),
            b't' => self.parse_lit(b"true", JsonbValue::Bool(true)),
            b'f' => self.parse_lit(b"false", JsonbValue::Bool(false)),
            b'"' => Ok(JsonbValue::String(self.parse_string()?)),
            b'[' => self.parse_array(depth),
            b'{' => self.parse_object(depth),
            b'-' | b'0'..=b'9' => Ok(JsonbValue::Number(self.parse_number()?)),
            other => Err(ToonDbError::Serialization(format!(
                "유효하지 않은 JSONB 토큰 바이트: 0x{other:02x}"
            ))),
        }
    }

    fn parse_lit(&mut self, lit: &[u8], val: JsonbValue) -> Result<JsonbValue, ToonDbError> {
        if self.bytes[self.pos..].starts_with(lit) {
            self.pos += lit.len();
            Ok(val)
        } else {
            Err(ToonDbError::Serialization("잘못된 JSONB 리터럴".into()))
        }
    }

    fn parse_array(&mut self, depth: usize) -> Result<JsonbValue, ToonDbError> {
        self.pos += 1;
        self.skip_ws();
        let mut items = Vec::new();
        if self.peek() == Some(b']') {
            self.pos += 1;
            return Ok(JsonbValue::Array(items));
        }
        loop {
            items.push(self.parse_value(depth + 1)?);
            self.skip_ws();
            match self.peek() {
                Some(b',') => {
                    self.pos += 1;
                }
                Some(b']') => {
                    self.pos += 1;
                    return Ok(JsonbValue::Array(items));
                }
                _ => {
                    return Err(ToonDbError::Serialization(
                        "JSONB 배열 ',' 또는 ']' 누락".into(),
                    ));
                }
            }
        }
    }

    fn parse_object(&mut self, depth: usize) -> Result<JsonbValue, ToonDbError> {
        self.pos += 1;
        self.skip_ws();
        let mut map = BTreeMap::new();
        if self.peek() == Some(b'}') {
            self.pos += 1;
            return Ok(JsonbValue::Object(map));
        }
        loop {
            self.skip_ws();
            if self.peek() != Some(b'"') {
                return Err(ToonDbError::Serialization(
                    "JSONB 객체 키 문자열이 필요합니다".into(),
                ));
            }
            let key = self.parse_string()?;
            self.skip_ws();
            if self.peek() != Some(b':') {
                return Err(ToonDbError::Serialization("JSONB 객체 ':' 누락".into()));
            }
            self.pos += 1;
            let val = self.parse_value(depth + 1)?;
            map.insert(key, val);
            self.skip_ws();
            match self.peek() {
                Some(b',') => self.pos += 1,
                Some(b'}') => {
                    self.pos += 1;
                    return Ok(JsonbValue::Object(map));
                }
                _ => {
                    return Err(ToonDbError::Serialization(
                        "JSONB 객체 ',' 또는 '}' 누락".into(),
                    ));
                }
            }
        }
    }

    fn parse_string(&mut self) -> Result<String, ToonDbError> {
        self.pos += 1;
        let mut out = String::new();
        while self.pos < self.bytes.len() {
            let b = self.bytes[self.pos];
            if b == b'"' {
                self.pos += 1;
                return Ok(out);
            }
            if b == b'\\' {
                self.pos += 1;
                let esc = *self
                    .bytes
                    .get(self.pos)
                    .ok_or_else(|| ToonDbError::Serialization("JSONB 이스케이프 끝".into()))?;
                self.pos += 1;
                match esc {
                    b'"' => out.push('"'),
                    b'\\' => out.push('\\'),
                    b'/' => out.push('/'),
                    b'b' => out.push('\u{0008}'),
                    b'f' => out.push('\u{000C}'),
                    b'n' => out.push('\n'),
                    b'r' => out.push('\r'),
                    b't' => out.push('\t'),
                    b'u' => {
                        let ch = self.parse_unicode_escape()?;
                        out.push(ch);
                    }
                    _ => return Err(ToonDbError::Serialization("잘못된 JSONB 이스케이프".into())),
                }
            } else if b < 0x20 {
                return Err(ToonDbError::Serialization(
                    "JSONB 제어 문자 포함 불가".into(),
                ));
            } else {
                let s = std::str::from_utf8(&self.bytes[self.pos..])
                    .map_err(|_| ToonDbError::Serialization("JSONB UTF-8 손상".into()))?;
                let ch = s
                    .chars()
                    .next()
                    .ok_or_else(|| ToonDbError::Serialization("JSONB 문자 읽기 실패".into()))?;
                out.push(ch);
                self.pos += ch.len_utf8();
            }
        }
        Err(ToonDbError::Serialization(
            "닫히지 않은 JSONB 문자열".into(),
        ))
    }

    fn parse_unicode_escape(&mut self) -> Result<char, ToonDbError> {
        let code = self.read_hex4()?;
        if (0xD800..=0xDBFF).contains(&code) {
            if !self.bytes[self.pos..].starts_with(b"\\u") {
                return Err(ToonDbError::Serialization(
                    "쌍 없는 UTF-16 서로게이트".into(),
                ));
            }
            self.pos += 2;
            let low = self.read_hex4()?;
            if !(0xDC00..=0xDFFF).contains(&low) {
                return Err(ToonDbError::Serialization(
                    "잘못된 UTF-16 하위 서로게이트".into(),
                ));
            }
            let cp = 0x10000 + (((u32::from(code) - 0xD800) << 10) | (u32::from(low) - 0xDC00));
            char::from_u32(cp).ok_or_else(|| {
                ToonDbError::Serialization("유효하지 않은 유니코드 코드포인트".into())
            })
        } else {
            char::from_u32(u32::from(code)).ok_or_else(|| {
                ToonDbError::Serialization("유효하지 않은 유니코드 코드포인트".into())
            })
        }
    }

    fn read_hex4(&mut self) -> Result<u16, ToonDbError> {
        if self.pos + 4 > self.bytes.len() {
            return Err(ToonDbError::Serialization("\\uXXXX 4자리 부족".into()));
        }
        let hex = std::str::from_utf8(&self.bytes[self.pos..self.pos + 4])
            .map_err(|_| ToonDbError::Serialization("\\uXXXX UTF-8 오류".into()))?;
        self.pos += 4;
        u16::from_str_radix(hex, 16)
            .map_err(|_| ToonDbError::Serialization("잘못된 \\uXXXX hex".into()))
    }

    fn parse_number(&mut self) -> Result<JsonbNumber, ToonDbError> {
        let start = self.pos;
        if self.peek() == Some(b'-') {
            self.pos += 1;
        }
        let digits_start = self.pos;
        while self.pos < self.bytes.len() && self.bytes[self.pos].is_ascii_digit() {
            self.pos += 1;
        }
        if self.pos == digits_start {
            return Err(ToonDbError::Serialization(
                "유효하지 않은 JSONB 숫자".into(),
            ));
        }
        let mut has_frac_or_exp = false;
        if self.peek() == Some(b'.') {
            has_frac_or_exp = true;
            self.pos += 1;
            let fstart = self.pos;
            while self.pos < self.bytes.len() && self.bytes[self.pos].is_ascii_digit() {
                self.pos += 1;
            }
            if self.pos == fstart {
                return Err(ToonDbError::Serialization("소수점 뒤 숫자 누락".into()));
            }
        }
        if matches!(self.peek(), Some(b'e' | b'E')) {
            has_frac_or_exp = true;
            self.pos += 1;
            if matches!(self.peek(), Some(b'+' | b'-')) {
                self.pos += 1;
            }
            let estart = self.pos;
            while self.pos < self.bytes.len() && self.bytes[self.pos].is_ascii_digit() {
                self.pos += 1;
            }
            if self.pos == estart {
                return Err(ToonDbError::Serialization("지수 뒤 숫자 누락".into()));
            }
        }
        let num_str = std::str::from_utf8(&self.bytes[start..self.pos])
            .map_err(|_| ToonDbError::Serialization("JSONB 숫자 UTF-8 오류".into()))?;
        if !has_frac_or_exp {
            if let Ok(iv) = num_str.parse::<i64>() {
                return Ok(JsonbNumber::Int64(iv));
            }
        }
        if let Ok(dec) = Decimal::parse(num_str) {
            return Ok(JsonbNumber::Decimal(dec));
        }
        let parsed_f64: f64 = num_str
            .parse()
            .map_err(|_| ToonDbError::Serialization("JSONB 부동소수 범위 초과".into()))?;
        if !parsed_f64.is_finite() {
            return Err(ToonDbError::Serialization(
                "JSONB 숫자가 유한하지 않습니다".into(),
            ));
        }
        Ok(JsonbNumber::RawFloat(num_str.to_string()))
    }
}
