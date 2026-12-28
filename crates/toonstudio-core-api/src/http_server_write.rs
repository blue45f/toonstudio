#![forbid(unsafe_code)]
//! HTTP/1.1 응답 단일 버퍼 헤드 직렬화 및 chunked 본문 기록.

use crate::http_types::{reason_phrase, write_pair, HttpResponse, ResponseBody};
use bytes::Bytes;
use std::borrow::Cow;
use std::io::Write;
use std::net::TcpStream;

#[inline]
pub(crate) fn expected_head_capacity(header_count: usize) -> usize {
    256_usize.saturating_add(header_count.saturating_mul(48))
}

pub(crate) fn serialize_response_head(
    head: &mut Vec<u8>,
    status: u16,
    headers: &[(Cow<'static, str>, Cow<'static, str>)],
    keep_alive: bool,
    content_length: Option<usize>,
    chunked: bool,
) {
    head.clear();
    let needed = expected_head_capacity(headers.len());
    if head.capacity() < needed {
        head.reserve(needed - head.capacity());
    }

    let mut ibuf = itoa::Buffer::new();
    head.extend_from_slice(b"HTTP/1.1 ");
    head.extend_from_slice(ibuf.format(status).as_bytes());
    head.push(b' ');
    head.extend_from_slice(reason_phrase(status).as_bytes());
    head.extend_from_slice(b"\r\n");

    for (k, v) in headers {
        if k.eq_ignore_ascii_case("content-length")
            || k.eq_ignore_ascii_case("connection")
            || k.eq_ignore_ascii_case("transfer-encoding")
        {
            continue;
        }
        head.extend_from_slice(k.as_bytes());
        head.extend_from_slice(b": ");
        head.extend_from_slice(v.as_bytes());
        head.extend_from_slice(b"\r\n");
    }

    head.extend_from_slice(if keep_alive {
        b"Connection: keep-alive\r\n"
    } else {
        b"Connection: close\r\n"
    });

    if chunked {
        head.extend_from_slice(b"Transfer-Encoding: chunked\r\n\r\n");
    } else {
        if let Some(len) = content_length {
            let mut lbuf = itoa::Buffer::new();
            head.extend_from_slice(b"Content-Length: ");
            head.extend_from_slice(lbuf.format(len).as_bytes());
            head.extend_from_slice(b"\r\n");
        }
        head.extend_from_slice(b"\r\n");
    }
}

pub(crate) fn write_http_response_with_buf(
    writer: &mut TcpStream,
    is_head: bool,
    mut res: HttpResponse,
    keep_alive: bool,
    head: &mut Vec<u8>,
) -> std::io::Result<bool> {
    match std::mem::replace(&mut res.body, ResponseBody::Bytes(Bytes::new())) {
        ResponseBody::Bytes(body) => {
            let emit_len = res.status != 204
                && res.status != 304
                && !(100..200).contains(&res.status);
            serialize_response_head(
                head,
                res.status,
                &res.headers,
                keep_alive,
                emit_len.then_some(body.len()),
                false,
            );
            let payload = if is_head || res.status == 204 || res.status == 304 {
                &[][..]
            } else {
                &body
            };
            write_pair(writer, head, payload)?;
            writer.flush()?;
        }
        ResponseBody::SseFrames(frames) => {
            serialize_response_head(head, res.status, &res.headers, keep_alive, None, true);
            writer.write_all(head)?;
            writer.flush()?;
            if !is_head {
                for frame in frames {
                    write_chunk(writer, frame.as_bytes())?;
                    crate::http_metrics::streamed(frame.len());
                }
                writer.write_all(b"0\r\n\r\n")?;
                writer.flush()?;
            }
        }
        ResponseBody::SseChannel(rx, _guard) => {
            serialize_response_head(head, res.status, &res.headers, keep_alive, None, true);
            writer.write_all(head)?;
            writer.flush()?;
            if !is_head {
                crate::http_types::stream_sse_channel(writer, rx)?;
            }
        }
    }
    Ok(keep_alive)
}

pub(crate) fn write_chunk(writer: &mut TcpStream, data: &[u8]) -> std::io::Result<()> {
    if data.is_empty() {
        return Ok(());
    }
    crate::http_types::write_chunk_vectored(writer, data)?;
    writer.flush()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serialize_response_head_prereserves_single_buffer_and_deduplicates_framing_headers() {
        let headers = vec![
            (
                Cow::Borrowed("Content-Type"),
                Cow::Borrowed("application/json; charset=utf-8"),
            ),
            (Cow::Borrowed("Content-Length"), Cow::Borrowed("9999")),
            (Cow::Borrowed("Connection"), Cow::Borrowed("close")),
            (Cow::Borrowed("Transfer-Encoding"), Cow::Borrowed("chunked")),
            (Cow::Borrowed("X-Request-Id"), Cow::Borrowed("req-1")),
        ];
        let mut buf = Vec::with_capacity(expected_head_capacity(headers.len()));
        assert!(buf.capacity() >= 256 + headers.len() * 48);

        serialize_response_head(&mut buf, 200, &headers, true, Some(42), false);
        assert_eq!(
            std::str::from_utf8(&buf).unwrap(),
            "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nX-Request-Id: req-1\r\nConnection: keep-alive\r\nContent-Length: 42\r\n\r\n"
        );

        serialize_response_head(&mut buf, 204, &headers, false, None, false);
        assert_eq!(
            std::str::from_utf8(&buf).unwrap(),
            "HTTP/1.1 204 No Content\r\nContent-Type: application/json; charset=utf-8\r\nX-Request-Id: req-1\r\nConnection: close\r\n\r\n"
        );

        serialize_response_head(&mut buf, 200, &headers, true, None, true);
        assert_eq!(
            std::str::from_utf8(&buf).unwrap(),
            "HTTP/1.1 200 OK\r\nContent-Type: application/json; charset=utf-8\r\nX-Request-Id: req-1\r\nConnection: keep-alive\r\nTransfer-Encoding: chunked\r\n\r\n"
        );
    }
}
