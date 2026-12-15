#![forbid(unsafe_code)]
//! SQLite/libSQL 방언 토크나이저.

use crate::storage_traits::ToonDbError;

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Token {
    Ident(String),
    StringLit(String),
    IntLit(i64),
    FloatLit(f64),
    BlobLit(Vec<u8>),
    Param(usize),
    PositionalParam,
    Star,
    Comma,
    Dot,
    Semicolon,
    LParen,
    RParen,
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
    Plus,
    Minus,
    Slash,
    Concat,
    DoubleColon,
}
pub(crate) fn tokenize(input: &str) -> Result<Vec<Token>, ToonDbError> {
    let bytes = input.as_bytes();
    let mut tokens = Vec::new();
    let mut i = 0usize;
    while i < bytes.len() {
        let ch = bytes[i];
        if ch.is_ascii_whitespace() {
            i += 1;
            continue;
        }
        if ch == b'-' && bytes.get(i + 1) == Some(&b'-') {
            i += 2;
            while i < bytes.len() && bytes[i] != b'\n' {
                i += 1;
            }
            continue;
        }
        if ch == b'/' && bytes.get(i + 1) == Some(&b'*') {
            i += 2;
            while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i = (i + 2).min(bytes.len());
            continue;
        }
        let (tok, next) = read_next_token(input, bytes, i)?;
        tokens.push(tok);
        i = next;
    }
    Ok(tokens)
}

fn read_next_token(input: &str, bytes: &[u8], i: usize) -> Result<(Token, usize), ToonDbError> {
    let ch = bytes[i];
    if ch == b'\'' {
        return read_string_literal(input, bytes, i);
    }
    if ch == b'"' || ch == b'`' {
        return read_quoted_ident(input, bytes, i, ch);
    }
    if (ch == b'x' || ch == b'X') && bytes.get(i + 1) == Some(&b'\'') {
        return read_hex_blob(bytes, i);
    }
    if ch == b'$' {
        return read_numbered_param(bytes, i);
    }
    if ch == b'?' {
        return read_question_param(bytes, i);
    }
    if ch.is_ascii_digit() {
        return read_number_literal(bytes, i);
    }
    if is_ident_start(ch) {
        return read_ident_token(bytes, i);
    }
    read_operator_token(bytes, i)
}

fn is_ident_start(b: u8) -> bool {
    b.is_ascii_alphabetic() || b == b'_'
}

fn is_ident_cont(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}
fn read_string_literal(
    input: &str,
    bytes: &[u8],
    start: usize,
) -> Result<(Token, usize), ToonDbError> {
    let mut i = start + 1;
    let mut out = String::new();
    while i < bytes.len() {
        if bytes[i] == b'\'' {
            if bytes.get(i + 1) == Some(&b'\'') {
                out.push('\'');
                i += 2;
                continue;
            }
            return Ok((Token::StringLit(out), i + 1));
        }
        let rest = &input[i..];
        let ch = rest
            .chars()
            .next()
            .ok_or_else(|| ToonDbError::SqlSyntax("잘린 문자열 리터럴".into()))?;
        out.push(ch);
        i += ch.len_utf8();
    }
    Err(ToonDbError::SqlSyntax("닫히지 않은 문자열 리터럴".into()))
}

fn read_quoted_ident(
    input: &str,
    bytes: &[u8],
    start: usize,
    quote: u8,
) -> Result<(Token, usize), ToonDbError> {
    let mut i = start + 1;
    let mut out = String::new();
    while i < bytes.len() {
        if bytes[i] == quote {
            return Ok((Token::Ident(out), i + 1));
        }
        let ch = input[i..]
            .chars()
            .next()
            .ok_or_else(|| ToonDbError::SqlSyntax("잘린 식별자".into()))?;
        out.push(ch);
        i += ch.len_utf8();
    }
    Err(ToonDbError::SqlSyntax("닫히지 않은 따옴표 식별자".into()))
}

fn read_hex_blob(bytes: &[u8], start: usize) -> Result<(Token, usize), ToonDbError> {
    let mut i = start + 2;
    let hex_start = i;
    while i < bytes.len() && bytes[i] != b'\'' {
        i += 1;
    }
    if i >= bytes.len() {
        return Err(ToonDbError::SqlSyntax("닫히지 않은 HEX BLOB 리터럴".into()));
    }
    let hex_str = std::str::from_utf8(&bytes[hex_start..i])
        .map_err(|_| ToonDbError::SqlSyntax("HEX BLOB UTF-8 오류".into()))?;
    let raw = crate::checksum_crypto::hex_to_bytes(hex_str)?;
    Ok((Token::BlobLit(raw), i + 1))
}

fn read_numbered_param(bytes: &[u8], start: usize) -> Result<(Token, usize), ToonDbError> {
    let mut i = start + 1;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    if i == start + 1 {
        return Err(ToonDbError::SqlSyntax(
            "'$' 파라미터 번호가 없습니다".into(),
        ));
    }
    let s = std::str::from_utf8(&bytes[start + 1..i]).unwrap_or("");
    let idx: usize = s
        .parse()
        .map_err(|_| ToonDbError::SqlSyntax("유효하지 않은 파라미터 인덱스".into()))?;
    if idx == 0 {
        return Err(ToonDbError::SqlSyntax(
            "'$' 파라미터는 1부터 시작해야 합니다".into(),
        ));
    }
    Ok((Token::Param(idx), i))
}

fn read_question_param(bytes: &[u8], start: usize) -> Result<(Token, usize), ToonDbError> {
    let mut i = start + 1;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    if i == start + 1 {
        return Ok((Token::PositionalParam, i));
    }
    let s = std::str::from_utf8(&bytes[start + 1..i]).unwrap_or("");
    let idx: usize = s
        .parse()
        .map_err(|_| ToonDbError::SqlSyntax("유효하지 않은 '?' 파라미터 인덱스".into()))?;
    Ok((Token::Param(idx.max(1)), i))
}

fn read_number_literal(bytes: &[u8], start: usize) -> Result<(Token, usize), ToonDbError> {
    let mut i = start;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    let mut is_float = false;
    if bytes.get(i) == Some(&b'.') && bytes.get(i + 1).is_some_and(u8::is_ascii_digit) {
        is_float = true;
        i += 1;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
    }
    if matches!(bytes.get(i), Some(&b'e') | Some(&b'E')) {
        is_float = true;
        i += 1;
        if matches!(bytes.get(i), Some(&b'+') | Some(&b'-')) {
            i += 1;
        }
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
    }
    let raw = std::str::from_utf8(&bytes[start..i]).unwrap_or("");
    if is_float {
        let f: f64 = raw
            .parse()
            .map_err(|_| ToonDbError::SqlSyntax(format!("잘못된 실수 리터럴: {raw}")))?;
        Ok((Token::FloatLit(f), i))
    } else {
        let n: i64 = raw
            .parse()
            .map_err(|_| ToonDbError::SqlSyntax(format!("잘못된 정수 리터럴: {raw}")))?;
        Ok((Token::IntLit(n), i))
    }
}

fn read_ident_token(bytes: &[u8], start: usize) -> Result<(Token, usize), ToonDbError> {
    let mut i = start + 1;
    while i < bytes.len() && is_ident_cont(bytes[i]) {
        i += 1;
    }
    let raw = std::str::from_utf8(&bytes[start..i])
        .map_err(|_| ToonDbError::SqlSyntax("식별자 UTF-8 오류".into()))?;
    Ok((Token::Ident(raw.to_string()), i))
}

fn read_operator_token(bytes: &[u8], start: usize) -> Result<(Token, usize), ToonDbError> {
    let ch = bytes[start];
    let next = bytes.get(start + 1).copied();
    match (ch, next) {
        (b'!', Some(b'=')) | (b'<', Some(b'>')) => Ok((Token::Ne, start + 2)),
        (b'<', Some(b'=')) => Ok((Token::Le, start + 2)),
        (b'>', Some(b'=')) => Ok((Token::Ge, start + 2)),
        (b'|', Some(b'|')) => Ok((Token::Concat, start + 2)),
        (b':', Some(b':')) => Ok((Token::DoubleColon, start + 2)),
        (b'*', _) => Ok((Token::Star, start + 1)),
        (b',', _) => Ok((Token::Comma, start + 1)),
        (b'.', _) => Ok((Token::Dot, start + 1)),
        (b';', _) => Ok((Token::Semicolon, start + 1)),
        (b'(', _) => Ok((Token::LParen, start + 1)),
        (b')', _) => Ok((Token::RParen, start + 1)),
        (b'=', _) => Ok((Token::Eq, start + 1)),
        (b'<', _) => Ok((Token::Lt, start + 1)),
        (b'>', _) => Ok((Token::Gt, start + 1)),
        (b'+', _) => Ok((Token::Plus, start + 1)),
        (b'-', _) => Ok((Token::Minus, start + 1)),
        (b'/', _) => Ok((Token::Slash, start + 1)),
        _ => Err(ToonDbError::SqlSyntax(format!(
            "지원하지 않는 SQL 문자: '{}'",
            ch as char
        ))),
    }
}
