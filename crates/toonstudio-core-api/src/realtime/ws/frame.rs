#![forbid(unsafe_code)]
//! RFC 6455 WebSocket 바이너리 프레임 코덱 · 마스킹 · 단편 재조립기.

use std::io::{self, Read, Write};

pub const MAX_WS_CONTROL_BYTES: usize = 125;
pub const MAX_WS_MESSAGE_BYTES: usize = 16 * 1024 * 1024 + 256;

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpCode {
    Continuation = 0x0,
    Text = 0x1,
    Binary = 0x2,
    Close = 0x8,
    Ping = 0x9,
    Pong = 0xA,
}

impl OpCode {
    pub fn from_u8(raw: u8) -> Result<Self, WsCodecError> {
        match raw {
            0x0 => Ok(Self::Continuation),
            0x1 => Ok(Self::Text),
            0x2 => Ok(Self::Binary),
            0x8 => Ok(Self::Close),
            0x9 => Ok(Self::Ping),
            0xA => Ok(Self::Pong),
            _ => Err(WsCodecError::Protocol("Unsupported WebSocket opcode")),
        }
    }

    pub fn is_control(self) -> bool {
        matches!(self, Self::Close | Self::Ping | Self::Pong)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WsFrame {
    pub fin: bool,
    pub opcode: OpCode,
    pub payload: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WsMessage {
    Text(String),
    Binary(Vec<u8>),
    Ping(Vec<u8>),
    Pong(Vec<u8>),
    Close(Option<(u16, String)>),
}

#[derive(Debug)]
pub enum WsCodecError {
    Eof,
    Io(io::Error),
    Protocol(&'static str),
    TooLarge,
    InvalidUtf8,
}

impl From<io::Error> for WsCodecError {
    fn from(err: io::Error) -> Self {
        if err.kind() == io::ErrorKind::UnexpectedEof {
            Self::Eof
        } else {
            Self::Io(err)
        }
    }
}

pub fn encode_server_frame(opcode: OpCode, payload: &[u8]) -> Vec<u8> {
    encode_frame_with_mask(true, opcode, payload, None)
}

pub fn encode_client_frame(opcode: OpCode, payload: &[u8], mask_key: [u8; 4]) -> Vec<u8> {
    encode_frame_with_mask(true, opcode, payload, Some(mask_key))
}

pub fn encode_frame_with_mask(
    fin: bool,
    opcode: OpCode,
    payload: &[u8],
    mask: Option<[u8; 4]>,
) -> Vec<u8> {
    let mut out = Vec::with_capacity(14 + payload.len());
    let first = (if fin { 0x80 } else { 0 }) | (opcode as u8);
    out.push(first);
    let mask_bit = if mask.is_some() { 0x80 } else { 0 };
    let len = payload.len();
    if len <= 125 {
        out.push(mask_bit | (len as u8));
    } else if len <= u16::MAX as usize {
        out.push(mask_bit | 126);
        out.extend_from_slice(&(len as u16).to_be_bytes());
    } else {
        out.push(mask_bit | 127);
        out.extend_from_slice(&(len as u64).to_be_bytes());
    }
    if let Some(key) = mask {
        out.extend_from_slice(&key);
        for (i, &b) in payload.iter().enumerate() {
            out.push(b ^ key[i % 4]);
        }
    } else {
        out.extend_from_slice(payload);
    }
    out
}

pub fn write_server_frame(
    writer: &mut impl Write,
    opcode: OpCode,
    payload: &[u8],
) -> io::Result<()> {
    let bytes = encode_server_frame(opcode, payload);
    writer.write_all(&bytes)?;
    writer.flush()
}

pub fn encode_close_payload(code: u16, reason: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(2 + reason.len().min(123));
    out.extend_from_slice(&code.to_be_bytes());
    for ch in reason.chars() {
        if out.len() + ch.len_utf8() > MAX_WS_CONTROL_BYTES {
            break;
        }
        let mut buf = [0u8; 4];
        out.extend_from_slice(ch.encode_utf8(&mut buf).as_bytes());
    }
    out
}

pub fn unmask_payload(payload: &mut [u8], key: [u8; 4]) {
    let mask_u64 = u64::from_ne_bytes([
        key[0], key[1], key[2], key[3], key[0], key[1], key[2], key[3],
    ]);
    let (chunks, rem) = payload.as_chunks_mut::<8>();
    for chunk in chunks {
        *chunk = (u64::from_ne_bytes(*chunk) ^ mask_u64).to_ne_bytes();
    }
    for (i, b) in rem.iter_mut().enumerate() {
        *b ^= key[i & 3];
    }
}

pub struct BufferedWsReader<R: Read> {
    inner: R,
    buf: Vec<u8>,
    buf_pos: usize,
    buf_len: usize,
    require_client_mask: bool,
    frag_opcode: Option<OpCode>,
    frag_buf: Vec<u8>,
}

const WS_READ_BUF_BYTES: usize = 16 * 1024;

impl<R: Read> BufferedWsReader<R> {
    pub fn new(inner: R, initial_prefix: &[u8], require_client_mask: bool) -> Self {
        let cap = WS_READ_BUF_BYTES.max(initial_prefix.len());
        let mut buf = vec![0_u8; cap];
        let buf_len = initial_prefix.len();
        if buf_len > 0 {
            buf[..buf_len].copy_from_slice(initial_prefix);
        }
        Self {
            inner,
            buf,
            buf_pos: 0,
            buf_len,
            require_client_mask,
            frag_opcode: None,
            frag_buf: Vec::new(),
        }
    }

    fn read_exact_buf(&mut self, mut dst: &mut [u8]) -> Result<(), WsCodecError> {
        while !dst.is_empty() {
            if self.buf_pos < self.buf_len {
                let avail = self.buf_len - self.buf_pos;
                let take = avail.min(dst.len());
                dst[..take].copy_from_slice(&self.buf[self.buf_pos..self.buf_pos + take]);
                self.buf_pos += take;
                dst = &mut dst[take..];
                continue;
            }
            if dst.len() >= self.buf.len() {
                let n = self.inner.read(dst)?;
                if n == 0 {
                    return Err(WsCodecError::Eof);
                }
                dst = &mut dst[n..];
                continue;
            }
            let n = self.inner.read(&mut self.buf)?;
            if n == 0 {
                return Err(WsCodecError::Eof);
            }
            self.buf_pos = 0;
            self.buf_len = n;
        }
        Ok(())
    }

    pub fn read_frame(&mut self) -> Result<WsFrame, WsCodecError> {
        let mut hdr = [0u8; 2];
        self.read_exact_buf(&mut hdr)?;
        if hdr[0] & 0x70 != 0 {
            return Err(WsCodecError::Protocol("Non-zero WebSocket RSV bits"));
        }
        let fin = hdr[0] & 0x80 != 0;
        let opcode = OpCode::from_u8(hdr[0] & 0x0F)?;
        let masked = hdr[1] & 0x80 != 0;
        if self.require_client_mask && !masked {
            return Err(WsCodecError::Protocol(
                "Client WebSocket frames must be masked",
            ));
        }
        if !self.require_client_mask && masked {
            return Err(WsCodecError::Protocol(
                "Server WebSocket frames must not be masked",
            ));
        }
        let len7 = hdr[1] & 0x7F;
        let payload_len: usize = match len7 {
            0..=125 => len7 as usize,
            126 => {
                let mut b = [0u8; 2];
                self.read_exact_buf(&mut b)?;
                u16::from_be_bytes(b) as usize
            }
            _ => {
                let mut b = [0u8; 8];
                self.read_exact_buf(&mut b)?;
                let v = u64::from_be_bytes(b);
                if v & (1u64 << 63) != 0 {
                    return Err(WsCodecError::Protocol(
                        "Invalid WebSocket 64-bit length MSB",
                    ));
                }
                usize::try_from(v).map_err(|_| WsCodecError::TooLarge)?
            }
        };
        if opcode.is_control() && (!fin || payload_len > MAX_WS_CONTROL_BYTES) {
            return Err(WsCodecError::Protocol(
                "Control frames cannot be fragmented or exceed 125 bytes",
            ));
        }
        if payload_len > MAX_WS_MESSAGE_BYTES {
            return Err(WsCodecError::TooLarge);
        }
        let mask_key = if masked {
            let mut key = [0u8; 4];
            self.read_exact_buf(&mut key)?;
            Some(key)
        } else {
            None
        };
        let mut payload = vec![0u8; payload_len];
        if payload_len > 0 {
            self.read_exact_buf(&mut payload)?;
        }
        if let Some(key) = mask_key {
            unmask_payload(&mut payload, key);
        }
        Ok(WsFrame {
            fin,
            opcode,
            payload,
        })
    }

    pub fn read_message(&mut self) -> Result<WsMessage, WsCodecError> {
        loop {
            let frame = self.read_frame()?;
            match frame.opcode {
                OpCode::Ping => return Ok(WsMessage::Ping(frame.payload)),
                OpCode::Pong => return Ok(WsMessage::Pong(frame.payload)),
                OpCode::Close => return Ok(WsMessage::Close(parse_close_payload(&frame.payload)?)),
                OpCode::Text | OpCode::Binary => {
                    if self.frag_opcode.is_some() {
                        return Err(WsCodecError::Protocol(
                            "New data frame started before fragmented message finished",
                        ));
                    }
                    if frame.fin {
                        return finalize_data_message(frame.opcode, frame.payload);
                    }
                    self.frag_opcode = Some(frame.opcode);
                    self.frag_buf = frame.payload;
                }
                OpCode::Continuation => {
                    let Some(op) = self.frag_opcode else {
                        return Err(WsCodecError::Protocol("Unexpected continuation frame"));
                    };
                    if self.frag_buf.len().saturating_add(frame.payload.len())
                        > MAX_WS_MESSAGE_BYTES
                    {
                        self.frag_opcode = None;
                        self.frag_buf.clear();
                        return Err(WsCodecError::TooLarge);
                    }
                    self.frag_buf.extend_from_slice(&frame.payload);
                    if frame.fin {
                        self.frag_opcode = None;
                        let completed = std::mem::take(&mut self.frag_buf);
                        return finalize_data_message(op, completed);
                    }
                }
            }
        }
    }
}

fn finalize_data_message(opcode: OpCode, payload: Vec<u8>) -> Result<WsMessage, WsCodecError> {
    match opcode {
        OpCode::Text => {
            let text = String::from_utf8(payload).map_err(|_| WsCodecError::InvalidUtf8)?;
            Ok(WsMessage::Text(text))
        }
        OpCode::Binary => Ok(WsMessage::Binary(payload)),
        _ => Err(WsCodecError::Protocol("Unexpected opcode in data frame")),
    }
}

fn parse_close_payload(payload: &[u8]) -> Result<Option<(u16, String)>, WsCodecError> {
    if payload.is_empty() {
        return Ok(None);
    }
    if payload.len() < 2 {
        return Err(WsCodecError::Protocol("Truncated WebSocket close code"));
    }
    let code = u16::from_be_bytes([payload[0], payload[1]]);
    let reason = String::from_utf8(payload[2..].to_vec()).map_err(|_| WsCodecError::InvalidUtf8)?;
    Ok(Some((code, reason)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn fragmented_masked_client_message_and_interleaved_ping_decode_cleanly() {
        let mut wire = Vec::new();
        wire.extend_from_slice(&encode_frame_with_mask(
            false,
            OpCode::Text,
            b"hello ",
            Some([1, 2, 3, 4]),
        ));
        wire.extend_from_slice(&encode_frame_with_mask(
            true,
            OpCode::Ping,
            b"hb",
            Some([5, 6, 7, 8]),
        ));
        wire.extend_from_slice(&encode_frame_with_mask(
            true,
            OpCode::Continuation,
            b"world",
            Some([9, 10, 11, 12]),
        ));
        let mut reader = BufferedWsReader::new(Cursor::new(wire), &[], true);
        assert_eq!(
            reader.read_message().unwrap(),
            WsMessage::Ping(b"hb".to_vec())
        );
        assert_eq!(
            reader.read_message().unwrap(),
            WsMessage::Text("hello world".into())
        );

        let unmasked = encode_server_frame(OpCode::Text, b"bad");
        let mut strict = BufferedWsReader::new(Cursor::new(unmasked), &[], true);
        assert!(matches!(
            strict.read_message(),
            Err(WsCodecError::Protocol(_))
        ));
    }

    #[test]
    fn u64_unmask_matches_byte_loop_for_all_lengths_and_unaligned_offsets() {
        let key = [0xDE, 0xAD, 0xBE, 0xEF];
        for len in [0_usize, 1, 2, 3, 4, 5, 7, 8, 9, 15, 16, 17, 31, 64, 129] {
            for offset in 0..8_usize {
                let original: Vec<u8> = (0..(len + offset)).map(|i| (i * 37 + 13) as u8).collect();
                let mut expected = original.clone();
                for (i, b) in expected[offset..].iter_mut().enumerate() {
                    *b ^= key[i % 4];
                }
                let mut actual = original;
                unmask_payload(&mut actual[offset..], key);
                assert_eq!(actual, expected, "mismatch for len={len}, offset={offset}");
            }
        }
    }

    #[test]
    fn buffered_ws_reader_coalesces_multiple_frames_into_single_read() {
        struct CountingReader {
            data: Cursor<Vec<u8>>,
            reads: usize,
        }
        impl Read for CountingReader {
            fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
                self.reads += 1;
                self.data.read(buf)
            }
        }
        let mut wire = Vec::new();
        for i in 0..10_u8 {
            wire.extend_from_slice(&encode_client_frame(
                OpCode::Binary,
                &[i; 16],
                [1, 2, 3, i.wrapping_add(1)],
            ));
        }
        let mut reader = BufferedWsReader::new(
            CountingReader {
                data: Cursor::new(wire),
                reads: 0,
            },
            &[],
            true,
        );
        for i in 0..10_u8 {
            assert_eq!(reader.read_message().unwrap(), WsMessage::Binary(vec![i; 16]));
        }
        assert_eq!(reader.inner.reads, 1, "10 small frames should fit in one buffered read");
    }
}
