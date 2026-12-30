#![forbid(unsafe_code)]
//! WebSocket 및 Engine.IO 폴링 클라이언트 송신 싱크 추상화.

use bytes::Bytes;
use std::collections::VecDeque;
use std::io::Write;
use std::net::TcpStream;
use std::sync::{Arc, Mutex};

use crate::realtime::ws::frame::{encode_server_frame, OpCode};
use crate::realtime::ws::handshake::base64_std_encode;

#[derive(Debug, Clone)]
pub enum OutboundFrame {
    TextPacket(String),
    RawBinary(Vec<u8>),
    BinaryEventWithAttachment {
        header_sio_text: String,
        binary: Vec<u8>,
    },
    PreencodedText {
        ws_wire: Bytes,
        sio_text: Arc<str>,
    },
    PreencodedBinaryEvent {
        head_ws: Bytes,
        bin_ws: Bytes,
        header_sio_text: Arc<str>,
        binary: Bytes,
    },
    BinaryPacket {
        header_sio_text: String,
        binaries: Vec<Vec<u8>>,
    },
}

#[derive(Clone)]
pub enum ClientSink {
    WebSocket(Arc<Mutex<TcpStream>>),
    Polling(Arc<Mutex<VecDeque<OutboundFrame>>>),
}

impl ClientSink {
    /// 서버→클라이언트 사전 인코딩 RFC 6455 바이너리 프레임을 O(1) 무재인코딩으로 전송한다.
    pub fn send_preencoded_binary(&self, ws_wire: &Bytes, raw_payload: &Bytes) -> bool {
        match self {
            Self::WebSocket(stream_mtx) => {
                let Ok(mut stream) = stream_mtx.lock() else {
                    return false;
                };
                stream.write_all(ws_wire).is_ok() && stream.flush().is_ok()
            }
            Self::Polling(queue_mtx) => {
                let Ok(mut queue) = queue_mtx.lock() else {
                    return false;
                };
                if queue.len() >= 256 {
                    queue.pop_front();
                }
                queue.push_back(OutboundFrame::RawBinary(raw_payload.to_vec()));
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
                        OutboundFrame::BinaryEventWithAttachment {
                            header_sio_text,
                            binary,
                        } => {
                            let head_eio = format!("4{header_sio_text}");
                            let head_ws = encode_server_frame(OpCode::Text, head_eio.as_bytes());
                            let bin_ws = encode_server_frame(OpCode::Binary, binary);
                            if stream.write_all(&head_ws).is_err()
                                || stream.write_all(&bin_ws).is_err()
                            {
                                return false;
                            }
                        }
                        OutboundFrame::PreencodedText { ws_wire, .. } => {
                            if stream.write_all(ws_wire).is_err() {
                                return false;
                            }
                        }
                        OutboundFrame::PreencodedBinaryEvent {
                            head_ws, bin_ws, ..
                        } => {
                            if stream.write_all(head_ws).is_err()
                                || stream.write_all(bin_ws).is_err()
                            {
                                return false;
                            }
                        }
                        OutboundFrame::BinaryPacket {
                            header_sio_text,
                            binaries,
                        } => {
                            let head_eio = format!("4{header_sio_text}");
                            let head_ws = encode_server_frame(OpCode::Text, head_eio.as_bytes());
                            if stream.write_all(&head_ws).is_err() {
                                return false;
                            }
                            for binary in binaries {
                                let bin_ws = encode_server_frame(OpCode::Binary, binary);
                                if stream.write_all(&bin_ws).is_err() {
                                    return false;
                                }
                            }
                        }
                    }
                }
                stream.flush().is_ok()
            }
            Self::Polling(queue_mtx) => {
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

    pub fn drain_polling_frames(&self) -> Option<Vec<String>> {
        let Self::Polling(queue_mtx) = self else {
            return None;
        };
        let mut queue = queue_mtx.lock().ok()?;
        let mut parts = Vec::with_capacity(queue.len() * 2);
        while let Some(frame) = queue.pop_front() {
            match frame {
                OutboundFrame::TextPacket(txt) => parts.push(txt),
                OutboundFrame::PreencodedText { sio_text, .. } => {
                    parts.push(sio_text.to_string());
                }
                OutboundFrame::RawBinary(binary) => {
                    parts.push(format!("b{}", base64_std_encode(&binary)));
                }
                OutboundFrame::BinaryEventWithAttachment {
                    header_sio_text,
                    binary,
                } => {
                    parts.push(format!("4{header_sio_text}"));
                    parts.push(format!("b{}", base64_std_encode(&binary)));
                }
                OutboundFrame::PreencodedBinaryEvent {
                    header_sio_text,
                    binary,
                    ..
                } => {
                    parts.push(format!("4{header_sio_text}"));
                    parts.push(format!("b{}", base64_std_encode(&binary)));
                }
                OutboundFrame::BinaryPacket {
                    header_sio_text,
                    binaries,
                } => {
                    parts.push(format!("4{header_sio_text}"));
                    for binary in binaries {
                        parts.push(format!("b{}", base64_std_encode(&binary)));
                    }
                }
            }
        }
        Some(parts)
    }

    pub fn drain_raw_binary_frames(&self) -> Option<Vec<Vec<u8>>> {
        let Self::Polling(queue_mtx) = self else {
            return None;
        };
        let mut queue = queue_mtx.lock().ok()?;
        let mut out = Vec::new();
        let mut kept = VecDeque::new();
        while let Some(frame) = queue.pop_front() {
            match frame {
                OutboundFrame::RawBinary(bin) => out.push(bin),
                OutboundFrame::BinaryEventWithAttachment { binary, .. } => out.push(binary),
                OutboundFrame::PreencodedBinaryEvent { binary, .. } => out.push(binary.to_vec()),
                OutboundFrame::BinaryPacket { binaries, .. } => out.extend(binaries),
                other => kept.push_back(other),
            }
        }
        *queue = kept;
        Some(out)
    }
}
