#![forbid(unsafe_code)]
//! WebSocket 및 Engine.IO 폴링 클라이언트 송신 싱크 추상화.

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
}

#[derive(Clone)]
pub enum ClientSink {
    WebSocket(Arc<Mutex<TcpStream>>),
    Polling(Arc<Mutex<VecDeque<OutboundFrame>>>),
}

impl ClientSink {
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
                other => kept.push_back(other),
            }
        }
        *queue = kept;
        Some(out)
    }
}
