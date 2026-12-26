#![forbid(unsafe_code)]
//! Cloudflare R2 HTTPS 전송용 HTTP/1.1 응답 파서, 청크 디코더, XML/SigV4 보조 함수 (`r2-tls` 피처 전용).

use crate::storage_traits::ToonDbError;
use crate::txn_clock::format_utc_iso8601_ms;
use std::collections::BTreeMap;
use std::io::Read;

const MAX_HTTP_HEAD_BYTES: usize = 64 * 1024;
const INITIAL_BODY_CAPACITY_CAP: usize = 64 * 1024;
pub(crate) const MAX_OBJECT_BYTES: usize = 128 * 1024 * 1024;

pub(crate) struct HttpResp {
    pub(crate) status: u16,
    pub(crate) headers: BTreeMap<String, String>,
    pub(crate) body: Vec<u8>,
}

pub(crate) fn read_http_response(
    reader: &mut dyn Read,
    is_head: bool,
) -> Result<HttpResp, ToonDbError> {
    read_http_response_with_limit(reader, is_head, MAX_OBJECT_BYTES)
}

pub(crate) fn read_http_response_with_limit(
    reader: &mut dyn Read,
    is_head: bool,
    max_object_bytes: usize,
) -> Result<HttpResp, ToonDbError> {
    let mut raw = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let head_end;
    loop {
        let n = reader.read(&mut chunk)?;
        if n == 0 {
            return Err(ToonDbError::Io(
                "R2 HTTP 응답 헤더가 조기 종료되었습니다".into(),
            ));
        }
        raw.extend_from_slice(&chunk[..n]);
        if raw.len() > MAX_HTTP_HEAD_BYTES {
            return Err(ToonDbError::Io("R2 HTTP 응답 헤더가 너무 큽니다".into()));
        }
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            head_end = pos + 4;
            break;
        }
    }
    let head_str = std::str::from_utf8(&raw[..head_end])
        .map_err(|_| ToonDbError::Io("R2 HTTP 응답 헤더가 유효한 UTF-8이 아닙니다".into()))?;
    let mut lines = head_str.split("\r\n");
    let status_line = lines.next().unwrap_or("");
    let status = status_line
        .split_whitespace()
        .nth(1)
        .and_then(|s| s.parse::<u16>().ok())
        .ok_or_else(|| ToonDbError::Io(format!("잘못된 R2 상태 줄: {status_line}")))?;
    let mut headers = BTreeMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
    }
    if is_head || status == 204 || status == 304 {
        return Ok(HttpResp {
            status,
            headers,
            body: Vec::new(),
        });
    }
    let is_chunked = headers
        .get("transfer-encoding")
        .is_some_and(|v| v.to_ascii_lowercase().contains("chunked"));
    let declared_cl = match headers.get("content-length") {
        Some(v) => Some(v.parse::<usize>().map_err(|_| {
            ToonDbError::Io(format!("잘못된 R2 Content-Length 헤더: {v}"))
        })?),
        None => None,
    };
    if let Some(cl) = declared_cl {
        if cl > max_object_bytes {
            return Err(ToonDbError::Io(format!(
                "R2 HTTP 본문 크기({cl})가 최대 허용치({max_object_bytes})를 초과했습니다"
            )));
        }
    }
    let read_cap = max_object_bytes.saturating_add(1);
    let body = if is_chunked {
        decode_chunked_body(&read_bounded_tail(
            reader,
            &raw[head_end..],
            &mut chunk,
            read_cap,
            max_object_bytes,
        )?)?
    } else if let Some(cl) = declared_cl {
        let mut rest = Vec::with_capacity(cl.min(INITIAL_BODY_CAPACITY_CAP));
        let initial = raw.len().saturating_sub(head_end).min(cl);
        rest.extend_from_slice(&raw[head_end..head_end + initial]);
        while rest.len() < cl {
            let need = (cl - rest.len()).min(chunk.len());
            let n = reader.read(&mut chunk[..need])?;
            if n == 0 {
                return Err(ToonDbError::Io(
                    "R2 HTTP 본문이 Content-Length보다 짧습니다".into(),
                ));
            }
            rest.extend_from_slice(&chunk[..n]);
        }
        rest
    } else {
        read_bounded_tail(reader, &raw[head_end..], &mut chunk, read_cap, max_object_bytes)?
    };
    Ok(HttpResp {
        status,
        headers,
        body,
    })
}

fn read_bounded_tail(
    reader: &mut dyn Read,
    initial: &[u8],
    chunk: &mut [u8],
    read_cap: usize,
    max_object_bytes: usize,
) -> Result<Vec<u8>, ToonDbError> {
    let mut rest = initial.to_vec();
    while rest.len() < read_cap {
        let n = reader.read(chunk)?;
        if n == 0 {
            break;
        }
        let take = n.min(read_cap - rest.len());
        rest.extend_from_slice(&chunk[..take]);
    }
    if rest.len() > max_object_bytes {
        return Err(ToonDbError::Io(format!(
            "R2 HTTP 본문이 최대 허용치({max_object_bytes} 바이트)를 초과했습니다"
        )));
    }
    Ok(rest)
}

pub fn decode_chunked_body(raw: &[u8]) -> Result<Vec<u8>, ToonDbError> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    loop {
        let Some(rel_end) = raw[pos..].windows(2).position(|w| w == b"\r\n") else {
            return Err(ToonDbError::Io("chunked 응답 크기 줄 누락".into()));
        };
        let line = std::str::from_utf8(&raw[pos..pos + rel_end])
            .map_err(|_| ToonDbError::Io("chunked 크기 UTF-8 오류".into()))?;
        let hex_part = line.split(';').next().unwrap_or("").trim();
        let size = usize::from_str_radix(hex_part, 16)
            .map_err(|_| ToonDbError::Io(format!("chunked 크기 파싱 실패: {hex_part}")))?;
        pos = pos
            .checked_add(rel_end)
            .and_then(|v| v.checked_add(2))
            .ok_or_else(|| ToonDbError::Io("chunked 오프셋 오버플로".into()))?;
        if size == 0 {
            break;
        }
        let chunk_end = pos
            .checked_add(size)
            .ok_or_else(|| ToonDbError::Io("chunked 본문 오프셋 오버플로".into()))?;
        let next_pos = chunk_end
            .checked_add(2)
            .ok_or_else(|| ToonDbError::Io("chunked 본문 오프셋 오버플로".into()))?;
        if next_pos > raw.len() {
            return Err(ToonDbError::Io("chunked 본문이 잘렸습니다".into()));
        }
        out.extend_from_slice(&raw[pos..chunk_end]);
        pos = next_pos;
    }
    Ok(out)
}

pub fn extract_xml_tags(xml: &str, tag: &str) -> Vec<String> {
    let (open, close) = (format!("<{tag}>"), format!("</{tag}>"));
    let (mut out, mut cursor) = (Vec::new(), 0usize);
    while let Some(s) = xml[cursor..].find(&open) {
        let start = cursor + s + open.len();
        let Some(e) = xml[start..].find(&close) else {
            break;
        };
        out.push(unescape_xml_entities(xml[start..start + e].trim()));
        cursor = start + e + close.len();
    }
    out
}

fn unescape_xml_entities(raw: &str) -> String {
    raw.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

pub fn format_sigv4_amz_date(epoch_ms: u64) -> String {
    let iso = format_utc_iso8601_ms(epoch_ms);
    if iso.len() >= 19 {
        format!(
            "{}{}{}T{}{}{}Z",
            &iso[0..4],
            &iso[5..7],
            &iso[8..10],
            &iso[11..13],
            &iso[14..16],
            &iso[17..19]
        )
    } else {
        "19700101T000000Z".into()
    }
}

pub(crate) fn encode_s3_uri_path(raw: &str) -> String {
    raw.split('/')
        .map(encode_s3_component)
        .collect::<Vec<_>>()
        .join("/")
}

pub(crate) fn encode_s3_component(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for b in raw.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            use std::fmt::Write as _;
            let _ = write!(&mut out, "%{b:02X}");
        }
    }
    out
}

pub(crate) fn assemble_http_head(
    method: &str,
    canonical_uri: &str,
    canonical_query: &str,
    headers: &[(String, String)],
    body_len: usize,
) -> Vec<u8> {
    let target = if canonical_query.is_empty() {
        canonical_uri.to_string()
    } else {
        format!("{canonical_uri}?{canonical_query}")
    };
    let (mut has_cl, mut has_conn) = (false, false);
    let mut head = Vec::with_capacity(512);
    head.extend_from_slice(format!("{method} {target} HTTP/1.1\r\n").as_bytes());
    for (name, val) in headers {
        if name.eq_ignore_ascii_case("content-length") {
            if has_cl {
                continue;
            }
            has_cl = true;
        } else if name.eq_ignore_ascii_case("connection") {
            if has_conn {
                continue;
            }
            has_conn = true;
        }
        head.extend_from_slice(format!("{name}: {val}\r\n").as_bytes());
    }
    if !has_cl {
        head.extend_from_slice(format!("content-length: {body_len}\r\n").as_bytes());
    }
    if !has_conn {
        head.extend_from_slice(b"connection: close\r\n");
    }
    head.extend_from_slice(b"\r\n");
    head
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_and_oversized_content_length_without_huge_preallocation() {
        for bad in ["abc", "-1", "12 34", ""] {
            let raw = format!("HTTP/1.1 200 OK\r\nContent-Length: {bad}\r\n\r\nhi");
            let mut cur = std::io::Cursor::new(raw.as_bytes());
            let err = read_http_response_with_limit(&mut cur, false, 64)
                .err()
                .expect("invalid content-length must fail");
            assert!(matches!(err, ToonDbError::Io(_)));
        }

        let huge_over = b"HTTP/1.1 200 OK\r\nContent-Length: 999999999999\r\n\r\n";
        let mut cur = std::io::Cursor::new(&huge_over[..]);
        assert!(matches!(
            read_http_response_with_limit(&mut cur, false, 1024),
            Err(ToonDbError::Io(_))
        ));

        // Capped initial capacity ensures short EOF on a large declared length fails fast without OOM.
        let large_short = b"HTTP/1.1 200 OK\r\nContent-Length: 100000000\r\n\r\npartial";
        let mut cur = std::io::Cursor::new(&large_short[..]);
        assert!(matches!(
            read_http_response_with_limit(&mut cur, false, MAX_OBJECT_BYTES),
            Err(ToonDbError::Io(_))
        ));
    }

    #[test]
    fn decode_chunked_body_rejects_offset_overflow_and_decodes_valid_frames() {
        let max_hex = format!("{:x}\r\nab\r\n", usize::MAX);
        assert!(matches!(
            decode_chunked_body(max_hex.as_bytes()),
            Err(ToonDbError::Io(_))
        ));
        let near_max_hex = format!("{:x}\r\nab\r\n", usize::MAX - 1);
        assert!(matches!(
            decode_chunked_body(near_max_hex.as_bytes()),
            Err(ToonDbError::Io(_))
        ));
        assert_eq!(decode_chunked_body(b"5\r\nhello\r\n0\r\n\r\n").unwrap(), b"hello");
        assert!(matches!(
            decode_chunked_body(b"5\r\nhel\r\n"),
            Err(ToonDbError::Io(_))
        ));
    }
}
