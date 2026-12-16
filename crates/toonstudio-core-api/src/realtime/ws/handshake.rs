#![forbid(unsafe_code)]
//! RFC 6455 WebSocket HTTP/1.1 업그레이드 핸드셰이크 (`Sec-WebSocket-Accept`, Origin 검사, 순수 RFC 3174 SHA-1).

use crate::http_types::{HttpMethod, HttpRequest};
use std::collections::BTreeSet;

const WS_GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const B64_STD: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WsHandshakeError {
    BadRequest(&'static str),
    ForbiddenOrigin,
}

impl WsHandshakeError {
    pub fn status(&self) -> u16 {
        match self {
            Self::BadRequest(_) => 400,
            Self::ForbiddenOrigin => 403,
        }
    }

    pub fn message(&self) -> &'static str {
        match self {
            Self::BadRequest(msg) => msg,
            Self::ForbiddenOrigin => "WebSocket Origin is not allowed",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WsUpgradeAccept {
    pub accept_key: String,
}

pub fn validate_ws_upgrade_request(
    req: &HttpRequest,
    allowed_origins: &BTreeSet<String>,
) -> Result<WsUpgradeAccept, WsHandshakeError> {
    if req.method != HttpMethod::Get {
        return Err(WsHandshakeError::BadRequest(
            "WebSocket upgrade requires GET",
        ));
    }
    let has_ws_upgrade = req
        .single_header("upgrade")
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("websocket"));
    if !has_ws_upgrade {
        return Err(WsHandshakeError::BadRequest(
            "Missing or invalid Upgrade: websocket header",
        ));
    }
    let has_conn_upgrade = req.headers.iter().any(|(k, v)| {
        k == "connection"
            && v.split(',')
                .any(|tok| tok.trim().eq_ignore_ascii_case("upgrade"))
    });
    if !has_conn_upgrade {
        return Err(WsHandshakeError::BadRequest(
            "Missing Connection: upgrade header",
        ));
    }
    let version = req
        .single_header("sec-websocket-version")
        .map(str::trim)
        .unwrap_or("");
    if version != "13" {
        return Err(WsHandshakeError::BadRequest(
            "Sec-WebSocket-Version must be 13",
        ));
    }
    if let Some(origin) = req.single_header("origin") {
        let trimmed = origin.trim().trim_end_matches('/');
        if !allowed_origins.is_empty() && !allowed_origins.contains(trimmed) {
            return Err(WsHandshakeError::ForbiddenOrigin);
        }
    }
    let sec_key = req
        .single_header("sec-websocket-key")
        .map(str::trim)
        .unwrap_or("");
    let accept_key = compute_websocket_accept(sec_key)?;
    Ok(WsUpgradeAccept { accept_key })
}

pub fn compute_websocket_accept(sec_key: &str) -> Result<String, WsHandshakeError> {
    let raw = base64_std_decode(sec_key).ok_or(WsHandshakeError::BadRequest(
        "Sec-WebSocket-Key must be canonical base64",
    ))?;
    if raw.len() != 16 {
        return Err(WsHandshakeError::BadRequest(
            "Sec-WebSocket-Key must decode to 16 bytes",
        ));
    }
    let mut input = Vec::with_capacity(sec_key.len() + WS_GUID.len());
    input.extend_from_slice(sec_key.as_bytes());
    input.extend_from_slice(WS_GUID.as_bytes());
    let digest = sha1_digest(&input);
    Ok(base64_std_encode(&digest))
}

pub fn format_ws_switching_protocols(accept_key: &str) -> Vec<u8> {
    format!(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept_key}\r\n\r\n"
    )
    .into_bytes()
}

/// 순수 안전 Rust RFC 3174 SHA-1 해시 (RFC 6455 `Sec-WebSocket-Accept` 파생 전용).
pub fn sha1_digest(data: &[u8]) -> [u8; 20] {
    let mut h0: u32 = 0x6745_2301;
    let mut h1: u32 = 0xEFCD_AB89;
    let mut h2: u32 = 0x98BA_DCFE;
    let mut h3: u32 = 0x1032_5476;
    let mut h4: u32 = 0xC3D2_E1F0;

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = Vec::with_capacity((data.len() + 9).div_ceil(64) * 64);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for block in padded.as_chunks::<64>().0 {
        let mut w = [0u32; 80];
        for (i, chunk) in block.as_chunks::<4>().0.iter().enumerate() {
            w[i] = u32::from_be_bytes(*chunk);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let (mut a, mut b, mut c, mut d, mut e) = (h0, h1, h2, h3, h4);
        for (i, &wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | ((!b) & d), 0x5A82_7999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9_EBA1u32),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1B_BCDCu32),
                _ => (b ^ c ^ d, 0xCA62_C1D6u32),
            };
            let temp_sum = a
                .rotate_left(5)
                .wrapping_add(f)
                .wrapping_add(e)
                .wrapping_add(k)
                .wrapping_add(wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = temp_sum;
        }
        h0 = h0.wrapping_add(a);
        h1 = h1.wrapping_add(b);
        h2 = h2.wrapping_add(c);
        h3 = h3.wrapping_add(d);
        h4 = h4.wrapping_add(e);
    }

    let mut out = [0u8; 20];
    out[0..4].copy_from_slice(&h0.to_be_bytes());
    out[4..8].copy_from_slice(&h1.to_be_bytes());
    out[8..12].copy_from_slice(&h2.to_be_bytes());
    out[12..16].copy_from_slice(&h3.to_be_bytes());
    out[16..20].copy_from_slice(&h4.to_be_bytes());
    out
}

pub fn base64_std_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = *chunk.get(1).unwrap_or(&0) as usize;
        let b2 = *chunk.get(2).unwrap_or(&0) as usize;
        out.push(B64_STD[b0 >> 2] as char);
        out.push(B64_STD[((b0 & 0x03) << 4) | (b1 >> 4)] as char);
        out.push(if chunk.len() > 1 {
            B64_STD[((b1 & 0x0F) << 2) | (b2 >> 6)] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            B64_STD[b2 & 0x3F] as char
        } else {
            '='
        });
    }
    out
}

pub fn base64_std_decode(input: &str) -> Option<Vec<u8>> {
    if input.is_empty() || !input.len().is_multiple_of(4) {
        return None;
    }
    let bytes = input.as_bytes();
    let pad = if bytes.ends_with(b"==") {
        2
    } else if bytes.ends_with(b"=") {
        1
    } else {
        0
    };
    let mut out = Vec::with_capacity((input.len() / 4) * 3 - pad);
    for (idx, chunk) in bytes.as_chunks::<4>().0.iter().enumerate() {
        let is_last = idx + 1 == bytes.len() / 4;
        let v0 = b64_std_val(chunk[0])?;
        let v1 = b64_std_val(chunk[1])?;
        out.push((v0 << 2) | (v1 >> 4));
        if chunk[2] == b'=' {
            if !is_last || chunk[3] != b'=' {
                return None;
            }
            continue;
        }
        let v2 = b64_std_val(chunk[2])?;
        out.push(((v1 & 0x0F) << 4) | (v2 >> 2));
        if chunk[3] == b'=' {
            if !is_last {
                return None;
            }
            continue;
        }
        let v3 = b64_std_val(chunk[3])?;
        out.push(((v2 & 0x03) << 6) | v3);
    }
    if base64_std_encode(&out) != input {
        return None;
    }
    Some(out)
}

fn b64_std_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha1_and_rfc6455_accept_match_standard_vectors() {
        let d_abc = sha1_digest(b"abc");
        assert_eq!(hex(&d_abc), "a9993e364706816aba3e25717850c26c9cd0d89d");
        let d_empty = sha1_digest(b"");
        assert_eq!(hex(&d_empty), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
        let accept = compute_websocket_accept("dGhlIHNhbXBsZSBub25jZQ==").unwrap();
        assert_eq!(accept, "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=");
    }

    fn hex(b: &[u8]) -> String {
        b.iter().map(|x| format!("{x:02x}")).collect()
    }
}
