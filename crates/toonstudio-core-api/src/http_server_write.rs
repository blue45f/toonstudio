//! HTTP/1.1 응답 직렬화와 chunked 본문 기록.

use crate::http_types::{reason_phrase, write_pair, HttpResponse, ResponseBody};
use bytes::Bytes;
use std::io::Write;
use std::net::TcpStream;

pub(crate) fn write_http_response(
    writer: &mut TcpStream,
    is_head: bool,
    mut res: HttpResponse,
    keep_alive: bool,
) -> std::io::Result<bool> {
    let mut ibuf = itoa::Buffer::new();
    let status_str = ibuf.format(res.status);
    let reason = reason_phrase(res.status);
    let mut head = String::with_capacity(512);
    head.push_str("HTTP/1.1 ");
    head.push_str(status_str);
    head.push(' ');
    head.push_str(reason);
    head.push_str("\r\n");

    for (k, v) in &res.headers {
        if k.eq_ignore_ascii_case("content-length")
            || k.eq_ignore_ascii_case("connection")
            || k.eq_ignore_ascii_case("transfer-encoding")
        {
            continue;
        }
        head.push_str(k);
        head.push_str(": ");
        head.push_str(v);
        head.push_str("\r\n");
    }
    head.push_str(if keep_alive {
        "Connection: keep-alive\r\n"
    } else {
        "Connection: close\r\n"
    });

    match std::mem::replace(&mut res.body, ResponseBody::Bytes(Bytes::new())) {
        ResponseBody::Bytes(body) => {
            if res.status != 204 && res.status != 304 && !(100..200).contains(&res.status) {
                let mut lbuf = itoa::Buffer::new();
                head.push_str("Content-Length: ");
                head.push_str(lbuf.format(body.len()));
                head.push_str("\r\n");
            }
            head.push_str("\r\n");
            let payload = if is_head || res.status == 204 || res.status == 304 {
                &[][..]
            } else {
                &body
            };
            write_pair(writer, head.as_bytes(), payload)?;
            writer.flush()?;
        }
        ResponseBody::SseFrames(frames) => {
            head.push_str("Transfer-Encoding: chunked\r\n\r\n");
            writer.write_all(head.as_bytes())?;
            writer.flush()?;
            if !is_head {
                for frame in frames {
                    write_chunk(writer, frame.as_bytes())?;
                }
                writer.write_all(b"0\r\n\r\n")?;
                writer.flush()?;
            }
        }
        ResponseBody::SseChannel(rx, _guard) => {
            head.push_str("Transfer-Encoding: chunked\r\n\r\n");
            writer.write_all(head.as_bytes())?;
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
    let header = format!("{:x}\r\n", data.len());
    writer.write_all(header.as_bytes())?;
    writer.write_all(data)?;
    writer.write_all(b"\r\n")?;
    writer.flush()
}
