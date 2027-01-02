#![forbid(unsafe_code)]
//! 순수 안전 Rust RFC 1952 (gzip) / RFC 1951 (DEFLATE) 압축 해제기 및 스트리밍 `Read` 어댑터.

#[path = "gzip_inflate_tables.rs"]
mod tables;

use std::io::{self, Cursor, Read};

pub use tables::{crc32_ieee, MAX_BOUNDED_DEFLATE_BYTES};
use tables::{
    crc32_update, dynamic_tables, fixed_tables, BitReader, HuffmanTable, DIST_BASE, DIST_EXTRA,
    LEN_BASE, LEN_EXTRA, MAX_DECOMPRESSED_BYTES, WINDOW_SIZE,
};
#[cfg(test)]
use tables::{CRC32_TABLES, MAX_DYNAMIC_CODE_LENGTHS};

struct ZeroizeVecGuard<'a> { buf: &'a mut Vec<u8>, armed: bool }
impl<'a> ZeroizeVecGuard<'a> {
    fn new(buf: &'a mut Vec<u8>) -> Self { Self { buf, armed: true } }
    fn disarm(mut self) { self.armed = false; }
}
impl Drop for ZeroizeVecGuard<'_> {
    fn drop(&mut self) {
        if self.armed { self.buf.fill(0); std::hint::black_box(self.buf.as_slice()); self.buf.clear(); }
    }
}

enum StreamState {
    NeedHeader,
    InBlockHeader,
    InStored { remaining: usize },
    InHuffman { lit: HuffmanTable, dist: HuffmanTable },
    NeedTrailer,
    Done,
}

/// 32 KiB 슬라이딩 윈도우 기반 스트리밍 RFC 1952 gzip 해제기 (`serde_json::from_reader` 직결).
pub struct GzipStreamReader<R> {
    reader: BitReader<R>,
    window: Box<[u8; WINDOW_SIZE]>,
    win_pos: usize,
    win_filled: usize,
    state: StreamState,
    bfinal: bool,
    pending_copy: Option<(usize, usize)>,
    crc: u32,
    member_out: u32,
    total_out: usize,
    max_bytes: usize,
    members_done: usize,
}

impl<R: Read> GzipStreamReader<R> {
    pub fn new(inner: R) -> Self { Self::with_limit(inner, MAX_DECOMPRESSED_BYTES) }

    pub fn with_limit(inner: R, max_bytes: usize) -> Self {
        Self {
            reader: BitReader::new(inner),
            window: Box::new([0_u8; WINDOW_SIZE]),
            win_pos: 0, win_filled: 0, state: StreamState::NeedHeader,
            bfinal: false, pending_copy: None, crc: !0_u32, member_out: 0,
            total_out: 0, max_bytes, members_done: 0,
        }
    }

    /// `serde_json::from_reader` 직후 남은 트레일러(CRC32·ISIZE)·멀티멤버·상한을 끝까지 검증한다.
    pub fn verify_eof(&mut self) -> io::Result<()> {
        let mut sink = [0_u8; 256];
        while self.read(&mut sink)? != 0 {}
        Ok(())
    }

    #[inline]
    fn push_window_slice(&mut self, src: &[u8]) {
        if src.is_empty() { return; }
        if src.len() >= WINDOW_SIZE {
            self.window.copy_from_slice(&src[src.len() - WINDOW_SIZE..]);
            self.win_pos = 0;
            self.win_filled = WINDOW_SIZE;
            return;
        }
        let first = (WINDOW_SIZE - self.win_pos).min(src.len());
        self.window[self.win_pos..self.win_pos + first].copy_from_slice(&src[..first]);
        let rest = src.len() - first;
        if rest > 0 { self.window[..rest].copy_from_slice(&src[first..]); }
        self.win_pos = (self.win_pos + src.len()) & (WINDOW_SIZE - 1);
        self.win_filled = (self.win_filled + src.len()).min(WINDOW_SIZE);
    }

    #[inline]
    fn copy_from_window(&self, dist: usize, dst: &mut [u8]) {
        let src = (self.win_pos + WINDOW_SIZE - dist) & (WINDOW_SIZE - 1);
        let first = (WINDOW_SIZE - src).min(dst.len());
        dst[..first].copy_from_slice(&self.window[src..src + first]);
        let rest = dst.len() - first;
        if rest > 0 { dst[first..].copy_from_slice(&self.window[..rest]); }
    }

    fn check_and_add_out(&mut self, n: usize) -> Result<(), &'static str> {
        let next = self.total_out.checked_add(n).ok_or("deflate output exceeds bounded limit")?;
        if next > self.max_bytes { return Err("deflate output exceeds bounded limit"); }
        self.total_out = next;
        self.member_out = self.member_out.wrapping_add(n as u32);
        Ok(())
    }

    fn read_header(&mut self) -> Result<bool, &'static str> {
        let Some(first) = self.reader.next_byte()? else {
            return if self.members_done > 0 { Ok(false) } else { Err("not a valid gzip stream") };
        };
        let mut hdr = [first, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        self.reader.read_aligned_into(&mut hdr[1..], "truncated gzip stream")?;
        if hdr[0] != 0x1f || hdr[1] != 0x8b || hdr[2] != 0x08 { return Err("not a valid gzip stream"); }
        let (flags, mut hcrc) = (hdr[3], crc32_update(!0_u32, &hdr));
        if flags & 0x04 != 0 {
            let mut xlen_buf = [0_u8; 2];
            self.reader.read_aligned_into(&mut xlen_buf, "bad fextra")?;
            hcrc = crc32_update(hcrc, &xlen_buf);
            let (mut rem, mut scratch) = (u16::from_le_bytes(xlen_buf) as usize, [0_u8; 64]);
            while rem > 0 {
                let take = rem.min(scratch.len());
                self.reader.read_aligned_into(&mut scratch[..take], "bad fextra")?;
                hcrc = crc32_update(hcrc, &scratch[..take]);
                rem -= take;
            }
        }
        for flag in [0x08_u8, 0x10_u8] {
            if flags & flag != 0 {
                loop {
                    let b = self.reader.next_byte()?.ok_or("unterminated gzip header string")?;
                    hcrc = crc32_update(hcrc, &[b]);
                    if b == 0 { break; }
                }
            }
        }
        if flags & 0x02 != 0 {
            let mut crc16 = [0_u8; 2];
            self.reader.read_aligned_into(&mut crc16, "bad fhcrc")?;
            if u16::from_le_bytes(crc16) != ((!hcrc) & 0xffff) as u16 { return Err("gzip header crc mismatch"); }
        }
        self.crc = !0_u32; self.member_out = 0; self.win_pos = 0; self.win_filled = 0;
        Ok(true)
    }

    fn verify_trailer(&mut self) -> Result<(), &'static str> {
        let mut t = [0_u8; 8];
        self.reader.read_aligned_into(&mut t, "truncated gzip stream")?;
        if !self.crc != u32::from_le_bytes([t[0], t[1], t[2], t[3]]) { return Err("gzip crc32 mismatch"); }
        if self.member_out != u32::from_le_bytes([t[4], t[5], t[6], t[7]]) { return Err("gzip isize mismatch"); }
        self.members_done += 1;
        Ok(())
    }

    #[inline]
    fn drain_pending_copy(&mut self, dst: &mut [u8], written: &mut usize) -> Result<(), &'static str> {
        let Some((dist, mut rem)) = self.pending_copy else { return Ok(()); };
        if dist == 0 || dist > self.win_filled { return Err("invalid back-reference distance"); }
        let take = rem.min(dst.len() - *written);
        self.check_and_add_out(take)?;
        let start = *written;
        if dist >= take {
            self.copy_from_window(dist, &mut dst[start..start + take]);
        } else if dist == 1 {
            let byte = self.window[(self.win_pos + WINDOW_SIZE - 1) & (WINDOW_SIZE - 1)];
            dst[start..start + take].fill(byte);
        } else {
            self.copy_from_window(dist, &mut dst[start..start + dist]);
            let mut filled = dist;
            while filled < take {
                let copy = filled.min(take - filled);
                dst.copy_within(start..start + copy, start + filled);
                filled += copy;
            }
        }
        self.push_window_slice(&dst[start..start + take]);
        *written = start + take;
        rem -= take;
        self.pending_copy = (rem > 0).then_some((dist, rem));
        Ok(())
    }

    fn read_step(&mut self, buf: &mut [u8]) -> Result<usize, &'static str> {
        let mut written = 0_usize;
        while written < buf.len() {
            match &self.state {
                StreamState::Done => break,
                StreamState::NeedHeader => {
                    self.state = if self.read_header()? { StreamState::InBlockHeader } else { StreamState::Done };
                }
                StreamState::InBlockHeader => {
                    self.bfinal = self.reader.read_bits(1)? == 1;
                    self.state = match self.reader.read_bits(2)? {
                        0 => {
                            let mut hdr = [0_u8; 4];
                            self.reader.read_aligned_into(&mut hdr, "unexpected end of stored block")?;
                            let (len, nlen) = (u16::from_le_bytes([hdr[0], hdr[1]]), u16::from_le_bytes([hdr[2], hdr[3]]));
                            if len != !nlen { return Err("invalid stored block length"); }
                            StreamState::InStored { remaining: len as usize }
                        }
                        1 => { let (lit, dist) = fixed_tables()?; StreamState::InHuffman { lit, dist } }
                        2 => { let (lit, dist) = dynamic_tables(&mut self.reader)?; StreamState::InHuffman { lit, dist } }
                        _ => return Err("reserved deflate block type"),
                    };
                }
                StreamState::InStored { remaining } => {
                    let remaining = *remaining;
                    if remaining == 0 {
                        self.state = if self.bfinal { StreamState::NeedTrailer } else { StreamState::InBlockHeader };
                        continue;
                    }
                    let take = remaining.min(buf.len() - written);
                    self.check_and_add_out(take)?;
                    self.reader.read_aligned_into(&mut buf[written..written + take], "unexpected end of stored block")?;
                    self.crc = crc32_update(self.crc, &buf[written..written + take]);
                    self.push_window_slice(&buf[written..written + take]);
                    written += take;
                    let left = remaining - take;
                    self.state = if left > 0 { StreamState::InStored { remaining: left } }
                        else if self.bfinal { StreamState::NeedTrailer } else { StreamState::InBlockHeader };
                }
                StreamState::InHuffman { .. } => {
                    let batch_start = written;
                    let res = self.decode_huffman_step(buf, &mut written);
                    self.crc = crc32_update(self.crc, &buf[batch_start..written]);
                    if res? {
                        self.state = if self.bfinal { StreamState::NeedTrailer } else { StreamState::InBlockHeader };
                    }
                }
                StreamState::NeedTrailer => { self.verify_trailer()?; self.state = StreamState::NeedHeader; }
            }
        }
        Ok(written)
    }

    fn decode_huffman_step(&mut self, buf: &mut [u8], written: &mut usize) -> Result<bool, &'static str> {
        self.drain_pending_copy(buf, written)?;
        let mut lit_start = *written;
        while *written < buf.len() && self.pending_copy.is_none() {
            let sym = match &self.state {
                StreamState::InHuffman { lit, .. } => lit.decode(&mut self.reader)?,
                _ => unreachable!(),
            };
            match sym {
                0..=255 => {
                    self.check_and_add_out(1)?;
                    buf[*written] = sym as u8;
                    *written += 1;
                }
                256 => {
                    self.push_window_slice(&buf[lit_start..*written]);
                    return Ok(true);
                }
                257..=285 => {
                    let l_idx = (sym - 257) as usize;
                    let len = LEN_BASE[l_idx] as usize + self.reader.read_bits(LEN_EXTRA[l_idx])? as usize;
                    let d_sym = match &self.state {
                        StreamState::InHuffman { dist, .. } => dist.decode(&mut self.reader)? as usize,
                        _ => unreachable!(),
                    };
                    if d_sym >= DIST_BASE.len() { return Err("invalid distance symbol"); }
                    let dist = DIST_BASE[d_sym] as usize + self.reader.read_bits(DIST_EXTRA[d_sym])? as usize;
                    self.push_window_slice(&buf[lit_start..*written]);
                    self.pending_copy = Some((dist, len));
                    self.drain_pending_copy(buf, written)?;
                    lit_start = *written;
                }
                _ => return Err("invalid literal/length symbol"),
            }
        }
        self.push_window_slice(&buf[lit_start..*written]);
        Ok(false)
    }
}

impl<R: Read> Read for GzipStreamReader<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() { return Ok(0); }
        self.read_step(buf).map_err(|msg| io::Error::new(io::ErrorKind::InvalidData, msg))
    }
}

pub fn inflate_gzip(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    if input.len() < 18 || input[0] != 0x1f || input[1] != 0x8b || input[2] != 0x08 {
        return Err("not a valid gzip stream");
    }
    let (flags, mut pos) = (input[3], 10_usize);
    if flags & 0x04 != 0 {
        let xlen = u16::from_le_bytes([*input.get(pos).ok_or("bad fextra")?, *input.get(pos + 1).ok_or("bad fextra")?]) as usize;
        pos = pos.checked_add(2 + xlen).ok_or("bad fextra")?;
    }
    for flag in [0x08_u8, 0x10_u8] {
        if flags & flag != 0 {
            while *input.get(pos).ok_or("unterminated gzip header string")? != 0 { pos += 1; }
            pos += 1;
        }
    }
    if flags & 0x02 != 0 { pos = pos.checked_add(2).ok_or("bad fhcrc")?; }
    if pos.checked_add(8).is_none_or(|end| end > input.len()) { return Err("truncated gzip stream"); }
    inflate_deflate_with_limit(&input[pos..input.len() - 8], MAX_DECOMPRESSED_BYTES, false).map(|(out, _)| out)
}

/// 원시 RFC 1951 DEFLATE 스트림을 `max_bytes`(최대 `64 MiB + 32 KiB`) 상한 안에서 안전하게 해제한다.
pub fn inflate_deflate_bounded(input: &[u8], max_bytes: usize) -> Result<Vec<u8>, &'static str> {
    inflate_deflate_with_limit(input, max_bytes.min(MAX_BOUNDED_DEFLATE_BYTES), false).map(|(o, _)| o)
}

/// 원시 RFC 1951 DEFLATE 스트림을 해제하고 입력 끝까지 정확히 소비됐는지 검증한다(후행 쓰레기 바이트 차단).
pub fn inflate_deflate_exact_bounded(input: &[u8], max_bytes: usize) -> Result<Vec<u8>, &'static str> {
    inflate_deflate_with_limit(input, max_bytes.min(MAX_BOUNDED_DEFLATE_BYTES), true).map(|(o, _)| o)
}

fn inflate_deflate_with_limit(deflate_bytes: &[u8], max_bytes: usize, require_exact: bool) -> Result<(Vec<u8>, usize), &'static str> {
    let mut out = Vec::with_capacity(deflate_bytes.len().saturating_mul(4).min(1024 * 1024).min(max_bytes));
    let consumed = inflate_deflate_into(deflate_bytes, max_bytes, &mut out, require_exact)?;
    Ok((out, consumed))
}

fn inflate_deflate_into(deflate_bytes: &[u8], max_bytes: usize, out: &mut Vec<u8>, require_exact: bool) -> Result<usize, &'static str> {
    let mut reader = BitReader::new(Cursor::new(deflate_bytes));
    let guard = ZeroizeVecGuard::new(out);
    loop {
        let bfinal = reader.read_bits(1)?;
        match reader.read_bits(2)? {
            0 => {
                let mut hdr = [0_u8; 4];
                reader.read_aligned_into(&mut hdr, "unexpected end of stored block")?;
                let (len, nlen) = (u16::from_le_bytes([hdr[0], hdr[1]]), u16::from_le_bytes([hdr[2], hdr[3]]));
                if len != !nlen { return Err("invalid stored block length"); }
                let start = guard.buf.len();
                let next = start.checked_add(len as usize).ok_or("deflate output exceeds bounded limit")?;
                if next > max_bytes { return Err("deflate output exceeds bounded limit"); }
                guard.buf.resize(next, 0);
                reader.read_aligned_into(&mut guard.buf[start..next], "unexpected end of stored block")?;
            }
            btype @ (1 | 2) => {
                let (lit, dist) = if btype == 1 { fixed_tables()? } else { dynamic_tables(&mut reader)? };
                decode_huffman_block(&mut reader, &lit, &dist, guard.buf, max_bytes)?;
            }
            _ => return Err("reserved deflate block type"),
        }
        if bfinal == 1 { break; }
    }
    reader.align_byte();
    let consumed = reader.bytes_consumed();
    if require_exact && consumed != deflate_bytes.len() { return Err("trailing deflate input bytes"); }
    guard.disarm();
    Ok(consumed)
}

fn decode_huffman_block<R: Read>(reader: &mut BitReader<R>, lit_table: &HuffmanTable, dist_table: &HuffmanTable, out: &mut Vec<u8>, max_bytes: usize) -> Result<(), &'static str> {
    loop {
        match lit_table.decode(reader)? {
            sym @ 0..=255 => {
                if out.len() >= max_bytes { return Err("deflate output exceeds bounded limit"); }
                out.push(sym as u8);
            }
            256 => return Ok(()),
            sym @ 257..=285 => {
                let l_idx = (sym - 257) as usize;
                let len = LEN_BASE[l_idx] as usize + reader.read_bits(LEN_EXTRA[l_idx])? as usize;
                let d_sym = dist_table.decode(reader)? as usize;
                if d_sym >= DIST_BASE.len() { return Err("invalid distance symbol"); }
                let dist = DIST_BASE[d_sym] as usize + reader.read_bits(DIST_EXTRA[d_sym])? as usize;
                if dist == 0 || dist > out.len() { return Err("invalid back-reference distance"); }
                if out.len().checked_add(len).is_none_or(|n| n > max_bytes) { return Err("deflate output exceeds bounded limit"); }
                let start = out.len() - dist;
                if dist >= len { out.extend_from_within(start..start + len); }
                else if dist == 1 { out.resize(out.len() + len, out[start]); }
                else {
                    out.reserve(len);
                    let mut rem = len;
                    while rem > 0 { let chunk = rem.min(out.len() - start); out.extend_from_within(start..start + chunk); rem -= chunk; }
                }
            }
            _ => return Err("invalid literal/length symbol"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gzip_deflate::gzip_compress;

    fn read_chunked<R: Read>(mut r: R, step: usize) -> Vec<u8> {
        let (mut out, mut buf) = (Vec::new(), vec![0_u8; step]);
        loop { let n = r.read(&mut buf).unwrap(); if n == 0 { return out; } out.extend_from_slice(&buf[..n]); }
    }

    #[test]
    fn inflates_standard_gzip_fixture_and_streams_equivalently() {
        let gz: [u8; 43] = [
            0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02, 0x03, 0x2b, 0xc9, 0xcf, 0xcf,
            0x2b, 0x2e, 0x29, 0x4d, 0xc9, 0xcc, 0xd7, 0x4d, 0xce, 0x2f, 0x4a, 0xd5, 0x4d, 0x2c,
            0xc8, 0xd4, 0xcd, 0xcf, 0xe6, 0x02, 0x00, 0x81, 0x3f, 0xd8, 0x3b, 0x17, 0x00, 0x00, 0x00,
        ];
        assert_eq!(inflate_gzip(&gz).unwrap(), b"toonstudio-core-api-ok\n");
        let deflate = &gz[10..gz.len() - 8];
        assert_eq!(inflate_deflate_bounded(deflate, 64).unwrap(), b"toonstudio-core-api-ok\n");
        assert!(inflate_deflate_bounded(deflate, 8).is_err());

        // Legacy fixture has wrong CRC32 (0x3bd83f81 vs IEEE 0x525ae313): inflate_gzip ignores trailer, stream rejects it.
        assert!(GzipStreamReader::new(Cursor::new(&gz)).read_to_end(&mut Vec::new()).is_err());
        let mut fixed_gz = gz;
        fixed_gz[35..39].copy_from_slice(&0x525a_e313_u32.to_le_bytes());
        assert_eq!(read_chunked(GzipStreamReader::new(Cursor::new(&fixed_gz)), 4), b"toonstudio-core-api-ok\n");

        let mut stored = vec![0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0, 0x03, 0x01, 0x05, 0x00, 0xfa, 0xff];
        stored.extend_from_slice(b"hello");
        stored.extend_from_slice(&(!crc32_update(!0, b"hello")).to_le_bytes());
        stored.extend_from_slice(&5_u32.to_le_bytes());
        assert_eq!(read_chunked(GzipStreamReader::new(Cursor::new(&stored)), 2), b"hello");

        let mut multi = stored.clone();
        multi.extend_from_slice(&fixed_gz);
        assert_eq!(read_chunked(GzipStreamReader::new(Cursor::new(&multi)), 3), b"hellotoonstudio-core-api-ok\n");

        let mut bad_crc = stored.clone(); bad_crc[20] ^= 0xff;
        assert!(GzipStreamReader::new(Cursor::new(&bad_crc)).read_to_end(&mut Vec::new()).is_err());
        let mut bad_isize = stored.clone(); bad_isize[24] ^= 0x01;
        assert!(GzipStreamReader::new(Cursor::new(&bad_isize)).read_to_end(&mut Vec::new()).is_err());
        assert!(GzipStreamReader::with_limit(Cursor::new(&fixed_gz), 8).read_to_end(&mut Vec::new()).is_err());

        let dyn_src = b"toonstudio-streaming-dynamic-huffman-payload!".repeat(2_000);
        let dyn_gz = gzip_compress(&dyn_src);
        assert_eq!(read_chunked(GzipStreamReader::new(Cursor::new(&dyn_gz)), 17), dyn_src);
    }

    #[test]
    fn bounded_limit_covers_adam7_16mp_png_scanlines() {
        assert_eq!(MAX_BOUNDED_DEFLATE_BYTES, 64 * 1024 * 1024 + 32_768);
        const { assert!(1024 * 16_384 * 4 + 2_048 * 3 + 4_096 * 2 + 8_192 * 2 <= MAX_BOUNDED_DEFLATE_BYTES); }
    }

    #[test]
    fn back_reference_copies_and_streaming_match_reference() {
        struct TestBits { out: Vec<u8>, buf: u32, bits: u8 }
        impl TestBits {
            fn push_lsb(&mut self, val: u32, n: u8) {
                self.buf |= val << self.bits; self.bits += n;
                while self.bits >= 8 { self.out.push((self.buf & 0xff) as u8); self.buf >>= 8; self.bits -= 8; }
            }
            fn push_msb(&mut self, val: u32, n: u8) {
                let mut rev = 0;
                for i in 0..n { if (val >> (n - 1 - i)) & 1 != 0 { rev |= 1 << i; } }
                self.push_lsb(rev, n);
            }
            fn lit(&mut self, sym: u16) {
                match sym {
                    0..=143 => self.push_msb(0x30 + u32::from(sym), 8),
                    144..=255 => self.push_msb(0x190 + u32::from(sym - 144), 9),
                    256..=279 => self.push_msb(u32::from(sym - 256), 7),
                    280..=287 => self.push_msb(0xc0 + u32::from(sym - 280), 8),
                    _ => unreachable!(),
                }
            }
            fn back_ref(&mut self, len: usize, dist: usize) {
                let l_idx = LEN_BASE.iter().rposition(|&b| usize::from(b) <= len).unwrap();
                self.lit(257 + l_idx as u16);
                self.push_lsb((len - usize::from(LEN_BASE[l_idx])) as u32, LEN_EXTRA[l_idx]);
                let d_idx = DIST_BASE.iter().rposition(|&b| usize::from(b) <= dist).unwrap();
                self.push_msb(d_idx as u32, 5);
                self.push_lsb((dist - usize::from(DIST_BASE[d_idx])) as u32, DIST_EXTRA[d_idx]);
            }
            fn finish(mut self) -> Vec<u8> {
                self.lit(256); if self.bits > 0 { self.out.push((self.buf & 0xff) as u8); } self.out
            }
        }
        let mut b1 = TestBits { out: Vec::new(), buf: 0, bits: 0 };
        b1.push_lsb(1, 1); b1.push_lsb(1, 2); b1.lit(u16::from(b'A')); b1.back_ref(200, 1);
        assert_eq!(inflate_deflate_exact_bounded(&b1.finish(), 512).unwrap(), vec![b'A'; 201]);
        let mut b2 = TestBits { out: Vec::new(), buf: 0, bits: 0 };
        b2.push_lsb(1, 1); b2.push_lsb(1, 2); for ch in b"XYZ" { b2.lit(u16::from(*ch)); } b2.back_ref(10, 3);
        assert_eq!(inflate_deflate_exact_bounded(&b2.finish(), 512).unwrap(), b"XYZXYZXYZXYZX");
        let mut b3 = TestBits { out: Vec::new(), buf: 0, bits: 0 };
        b3.push_lsb(1, 1); b3.push_lsb(1, 2); for ch in b"0123456789" { b3.lit(u16::from(*ch)); }
        b3.back_ref(10, 10); b3.back_ref(5, 12);
        assert_eq!(inflate_deflate_exact_bounded(&b3.finish(), 512).unwrap(), b"0123456789012345678989012");

        let mut ok_buf = b"keep-me".to_vec();
        ZeroizeVecGuard::new(&mut ok_buf).disarm();
        assert_eq!(ok_buf, b"keep-me");
        let (mut out, gz_prefix) = (Vec::new(), [0x01, 0x05, 0x00, 0xfa, 0xff, b'h', b'e', b'l', b'l', b'o']);
        assert!(inflate_deflate_into(&gz_prefix[..8], 64, &mut out, false).is_err() && out.is_empty());
        let two = [0x00, 0x03, 0x00, 0xfc, 0xff, b'a', b'b', b'c', 0x01, 0x05, 0x00, 0xfa, 0xff, b'1', b'2', b'3', b'4', b'5'];
        assert!(inflate_deflate_into(&two, 4, &mut out, false).is_err() && out.is_empty());
        let mut trail = gz_prefix.to_vec(); trail.extend_from_slice(&[0xde, 0xad]);
        assert!(inflate_deflate_into(&trail, 64, &mut out, true).is_err() && out.is_empty());
    }

    #[test]
    fn real_catalog_gz_streaming_matches_inflate_gzip_byte_for_byte() {
        let mut dir = std::env::current_dir().unwrap();
        let path = (0..8).find_map(|_| {
            let cand = dir.join("data/catalog/catalog.json.gz");
            if cand.exists() { return Some(cand); }
            dir.pop().then_some(())?;
            None
        }).expect("data/catalog/catalog.json.gz missing");
        let expected = inflate_gzip(&std::fs::read(&path).unwrap()).unwrap();
        let mut streamed = Vec::new();
        GzipStreamReader::new(std::fs::File::open(&path).unwrap()).read_to_end(&mut streamed).unwrap();
        assert_eq!(streamed, expected);
    }

    #[test]
    fn slicing_by_8_crc32_and_window_wrap_bulk_copies_match_reference() {
        assert_eq!(!crc32_update(!0, b"123456789"), 0xcbf4_3926);
        assert_eq!(!crc32_update(!0, b"toonstudio-core-api-ok\n"), 0x525a_e313);
        let ref_crc = |data: &[u8]| data.iter().fold(!0_u32, |c, &b| CRC32_TABLES[0][((c ^ u32::from(b)) & 0xff) as usize] ^ (c >> 8));
        let sample: Vec<u8> = (0_u8..96).map(|i| i.wrapping_mul(37).wrapping_add(11)).collect();
        for start in 0..9 {
            for len in 0..65 {
                let slice = &sample[start..start + len];
                assert_eq!(crc32_update(!0, slice), ref_crc(slice));
            }
        }
        // Exercise RLE (dist=1), overlapping (dist=3), non-overlapping wrap across 32 KiB window, and caller chunk splits.
        let mut payload = Vec::with_capacity(48_000);
        payload.extend(std::iter::repeat_n(b'Z', 1_024));
        payload.extend(b"ABC".repeat(2_000));
        payload.extend((0..33_000).map(|i| b"0123456789abcdef"[i & 15]));
        payload.extend(std::iter::repeat_n(b'Q', 512));
        let gz = gzip_compress(&payload);
        for chunk in [13_usize, 70, 4096] {
            assert_eq!(read_chunked(GzipStreamReader::new(Cursor::new(&gz)), chunk), payload);
        }
    }

    #[test]
    fn dynamic_tables_are_bounded_and_handle_repeat_codes() {
        assert_eq!(MAX_DYNAMIC_CODE_LENGTHS, 320);
        assert!(HuffmanTable::build(&[8_u8; 289]).is_err());
        let pack = |fields: &[(u32, u8)]| {
            let (mut out, mut buf, mut bits) = (Vec::new(), 0_u64, 0_u8);
            for &(v, n) in fields {
                buf |= u64::from(v) << bits;
                bits += n;
                while bits >= 8 { out.push(buf as u8); buf >>= 8; bits -= 8; }
            }
            if bits > 0 { out.push(buf as u8); }
            out
        };
        let bad = pack(&[(0, 5), (0, 5), (0, 4), (1, 3), (0, 3), (0, 3), (0, 3), (0, 1)]);
        assert_eq!(dynamic_tables(&mut BitReader::new(Cursor::new(&bad))).err(), Some("invalid repeat code 16"));
        let ok = pack(&[
            (0, 5), (0, 5), (1, 4), (2, 3), (2, 3), (2, 3), (3, 3), (3, 3),
            (0b111, 3), (0b00, 2), (3, 2), (0b01, 2), (127, 7), (0b01, 2), (97, 7),
            (0b10, 2), (0, 3), (0b111, 3), (0b011, 3),
        ]);
        let (lit, _dist) = dynamic_tables(&mut BitReader::new(Cursor::new(&ok))).unwrap();
        assert_eq!(lit.counts[8], 8);
    }
}
