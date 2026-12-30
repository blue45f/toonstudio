#![forbid(unsafe_code)]
//! 네이티브 WebSocket 클라이언트 송신 싱크 추상화.

use bytes::Bytes;
#[cfg(test)]
use std::collections::VecDeque;
use std::io::Write;
use std::net::TcpStream;
use std::sync::{Arc, Mutex};

use crate::realtime::ws::frame::{encode_server_frame, OpCode};

#[derive(Debug, Clone)]
pub enum OutboundFrame {
    TextPacket(String),
    RawBinary(Vec<u8>),
    PreencodedText {
        ws_wire: Bytes,
        wire_text: Arc<str>,
    },
    PreencodedBinary {
        ws_wire: Bytes,
        header_json: Arc<str>,
        payload: Bytes,
    },
    BinaryPacket {
        ws_payload: Bytes,
    },
}

#[derive(Clone)]
pub enum ClientSink {
    WebSocket(Arc<Mutex<TcpStream>>),
    #[cfg(test)]
    Capture(Arc<Mutex<VecDeque<OutboundFrame>>>),
}

impl ClientSink {
    #[cfg(test)]
    pub fn new_capture() -> Self {
        Self::Capture(Arc::new(Mutex::new(VecDeque::new())))
    }

    /// 서버→클라이언트 사전 인코딩 RFC 6455 바이너리 프레임을 O(1) 무재인코딩으로 전송한다.
    pub fn send_preencoded_binary(&self, ws_wire: &Bytes, _raw_payload: &Bytes) -> bool {
        match self {
            Self::WebSocket(stream_mtx) => {
                let Ok(mut stream) = stream_mtx.lock() else {
                    return false;
                };
                stream.write_all(ws_wire).is_ok() && stream.flush().is_ok()
            }
            #[cfg(test)]
            Self::Capture(queue_mtx) => {
                let Ok(mut queue) = queue_mtx.lock() else {
                    return false;
                };
                if queue.len() >= 256 {
                    queue.pop_front();
                }
                queue.push_back(OutboundFrame::RawBinary(_raw_payload.to_vec()));
                true
            }
        }
    }

    pub fn send_frames(&self, frames: &[OutboundFrame]) -> bool {
        match self {
            Self::WebSocket(stream_mtx) => {
                let Ok(mut stream) = stream_mtx.lock() else {
                    return false;
                };
                for frame in frames {
                    match frame {
                        OutboundFrame::TextPacket(txt) => {
                            let bytes = encode_server_frame(OpCode::Text, txt.as_bytes());
                            if stream.write_all(&bytes).is_err() {
                                return false;
                            }
                        }
                        OutboundFrame::RawBinary(binary) => {
                            let bin_ws = encode_server_frame(OpCode::Binary, binary);
                            if stream.write_all(&bin_ws).is_err() {
                                return false;
                            }
                        }
                        OutboundFrame::PreencodedText { ws_wire, .. } => {
                            if stream.write_all(ws_wire).is_err() {
                                return false;
                            }
                        }
                        OutboundFrame::PreencodedBinary { ws_wire, .. } => {
                            if stream.write_all(ws_wire).is_err() {
                                return false;
                            }
                        }
                        OutboundFrame::BinaryPacket { ws_payload } => {
                            let bin_ws = encode_server_frame(OpCode::Binary, ws_payload);
                            if stream.write_all(&bin_ws).is_err() {
                                return false;
                            }
                        }
                    }
                }
                stream.flush().is_ok()
            }
            #[cfg(test)]
            Self::Capture(queue_mtx) => {
                let Ok(mut queue) = queue_mtx.lock() else {
                    return false;
                };
                for frame in frames {
                    if queue.len() >= 256 {
                        queue.pop_front();
                    }
                    queue.push_back(frame.clone());
                }
                true
            }
        }
    }

    #[cfg(test)]
    pub fn drain_captured_texts(&self) -> Option<Vec<String>> {
        let Self::Capture(queue_mtx) = self else {
            return None;
        };
        let mut queue = queue_mtx.lock().ok()?;
        let mut parts = Vec::with_capacity(queue.len());
        while let Some(frame) = queue.pop_front() {
            match frame {
                OutboundFrame::TextPacket(txt) => parts.push(txt),
                OutboundFrame::PreencodedText { wire_text, .. } => parts.push(wire_text.to_string()),
                OutboundFrame::PreencodedBinary { header_json, .. } => {
                    parts.push(header_json.to_string());
                }
                OutboundFrame::BinaryPacket { ws_payload } => {
                    if let Ok((pkt, _)) =
                        crate::realtime::native_wire::NativePacket::decode_binary(&ws_payload)
                    {
                        parts.push(pkt.encode_text());
                    }
                }
                OutboundFrame::RawBinary(_) => {}
            }
        }
        Some(parts)
    }

    #[cfg(test)]
    pub fn drain_captured_frames(&self) -> Option<Vec<OutboundFrame>> {
        let Self::Capture(queue_mtx) = self else {
            return None;
        };
        let mut queue = queue_mtx.lock().ok()?;
        Some(queue.drain(..).collect())
    }

    #[cfg(test)]
    pub fn drain_raw_binary_frames(&self) -> Option<Vec<Vec<u8>>> {
        let Self::Capture(queue_mtx) = self else {
            return None;
        };
        let mut queue = queue_mtx.lock().ok()?;
        let mut out = Vec::new();
        let mut kept = VecDeque::new();
        while let Some(frame) = queue.pop_front() {
            match frame {
                OutboundFrame::RawBinary(bin) => out.push(bin),
                OutboundFrame::PreencodedBinary { payload, .. } => out.push(payload.to_vec()),
                OutboundFrame::BinaryPacket { ws_payload } => {
                    if let Ok((_, bins)) =
                        crate::realtime::native_wire::NativePacket::decode_binary(&ws_payload)
                    {
                        out.extend(bins);
                    }
                }
                other => kept.push_back(other),
            }
        }
        *queue = kept;
        Some(out)
    }
}
