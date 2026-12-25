#![forbid(unsafe_code)]
//! 순수 안전 Rust JPEG 가드·Baseline/Progressive(`SOF0`/`SOF1`/`SOF2`) 디코더·Baseline `q=82` 인코더.

use super::transcode::COVER_MAX_DECODE_PIXELS;
use crate::routes::production_collaboration::cover_png_codec::RgbaImage;

const MAX_DECODE_BLOCKS: usize = 2_097_152; // 256 MiB 계수 버퍼 상한
const MAX_JPEG_PROGRESSIVE_SCANS: usize = 64;

#[rustfmt::skip]
const ZIGZAG: [usize; 64] = [
     0, 1, 8,16, 9, 2, 3,10,17,24,32,25,18,11, 4, 5,12,19,26,33,40,48,41,34,27,20,13, 6, 7,14,21,28,
    35,42,49,56,57,50,43,36,29,22,15,23,30,37,44,51,58,59,52,45,38,31,39,46,53,60,61,54,47,55,62,63,
];
#[rustfmt::skip]
const STD_LUMA_QUANT: [u8; 64] = [
    16,11,10,16,24,40,51,61,12,12,14,19,26,58,60,55,14,13,16,24,40,57,69,56,14,17,22,29,51,87,80,62,
    18,22,37,56,68,109,103,77,24,35,55,64,81,104,113,92,49,64,78,87,103,121,120,101,72,92,95,98,112,100,103,99,
];
#[rustfmt::skip]
const STD_CHROMA_QUANT: [u8; 64] = [
    17,18,24,47,99,99,99,99,18,21,26,66,99,99,99,99,24,26,56,99,99,99,99,99,47,66,99,99,99,99,99,99,
    99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,
];
const STD_DC_LUMA_BITS: [u8; 16] = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const STD_DC_CHROMA_BITS: [u8; 16] = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const STD_DC_VALS: [u8; 12] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const STD_AC_LUMA_BITS: [u8; 16] = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const STD_AC_CHROMA_BITS: [u8; 16] = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
#[rustfmt::skip]
const STD_AC_LUMA_VALS: [u8; 162] = [
    0x01,0x02,0x03,0x00,0x04,0x11,0x05,0x12,0x21,0x31,0x41,0x06,0x13,0x51,0x61,0x07,0x22,0x71,0x14,0x32,0x81,0x91,0xa1,0x08,0x23,0x42,0xb1,
    0xc1,0x15,0x52,0xd1,0xf0,0x24,0x33,0x62,0x72,0x82,0x09,0x0a,0x16,0x17,0x18,0x19,0x1a,0x25,0x26,0x27,0x28,0x29,0x2a,0x34,0x35,0x36,0x37,
    0x38,0x39,0x3a,0x43,0x44,0x45,0x46,0x47,0x48,0x49,0x4a,0x53,0x54,0x55,0x56,0x57,0x58,0x59,0x5a,0x63,0x64,0x65,0x66,0x67,0x68,0x69,0x6a,
    0x73,0x74,0x75,0x76,0x77,0x78,0x79,0x7a,0x83,0x84,0x85,0x86,0x87,0x88,0x89,0x8a,0x92,0x93,0x94,0x95,0x96,0x97,0x98,0x99,0x9a,0xa2,0xa3,
    0xa4,0xa5,0xa6,0xa7,0xa8,0xa9,0xaa,0xb2,0xb3,0xb4,0xb5,0xb6,0xb7,0xb8,0xb9,0xba,0xc2,0xc3,0xc4,0xc5,0xc6,0xc7,0xc8,0xc9,0xca,0xd2,0xd3,
    0xd4,0xd5,0xd6,0xd7,0xd8,0xd9,0xda,0xe1,0xe2,0xe3,0xe4,0xe5,0xe6,0xe7,0xe8,0xe9,0xea,0xf1,0xf2,0xf3,0xf4,0xf5,0xf6,0xf7,0xf8,0xf9,0xfa,
];
#[rustfmt::skip]
const STD_AC_CHROMA_VALS: [u8; 162] = [
    0x00,0x01,0x02,0x03,0x11,0x04,0x05,0x21,0x31,0x06,0x12,0x41,0x51,0x07,0x61,0x71,0x13,0x22,0x32,0x81,0x08,0x14,0x42,0x91,0xa1,0xb1,0xc1,
    0x09,0x23,0x33,0x52,0xf0,0x15,0x62,0x72,0xd1,0x0a,0x16,0x24,0x34,0xe1,0x25,0xf1,0x17,0x18,0x19,0x1a,0x26,0x27,0x28,0x29,0x2a,0x35,0x36,
    0x37,0x38,0x39,0x3a,0x43,0x44,0x45,0x46,0x47,0x48,0x49,0x4a,0x53,0x54,0x55,0x56,0x57,0x58,0x59,0x5a,0x63,0x64,0x65,0x66,0x67,0x68,0x69,
    0x6a,0x73,0x74,0x75,0x76,0x77,0x78,0x79,0x7a,0x82,0x83,0x84,0x85,0x86,0x87,0x88,0x89,0x8a,0x92,0x93,0x94,0x95,0x96,0x97,0x98,0x99,0x9a,
    0xa2,0xa3,0xa4,0xa5,0xa6,0xa7,0xa8,0xa9,0xaa,0xb2,0xb3,0xb4,0xb5,0xb6,0xb7,0xb8,0xb9,0xba,0xc2,0xc3,0xc4,0xc5,0xc6,0xc7,0xc8,0xc9,0xca,
    0xd2,0xd3,0xd4,0xd5,0xd6,0xd7,0xd8,0xd9,0xda,0xe2,0xe3,0xe4,0xe5,0xe6,0xe7,0xe8,0xe9,0xea,0xf2,0xf3,0xf4,0xf5,0xf6,0xf7,0xf8,0xf9,0xfa,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GuardedJpeg {
    pub width: u32,
    pub height: u32,
    pub components: u8,
}

/// 엄격 JPEG 사전 검사: 첫 `EOI(FF D9)` 이전 정확히 하나의 `SOF0`/`SOF1`/`SOF2`,
/// 성분 1·3·4개, 화소 수 `<= 16_000_000`(단변 4096 상한 없음)만 통과한다.
pub fn guard_jpeg(body: &[u8]) -> Option<GuardedJpeg> {
    if body.len() < 4 || body[0] != 0xff || body[1] != 0xd8 { return None; }
    let (mut frame, mut offset) = (None::<GuardedJpeg>, 2usize);
    while offset + 2 <= body.len() {
        if body[offset] != 0xff { offset += 1; continue; }
        let marker = body[offset + 1];
        if marker == 0xff { offset += 1; continue; }
        if matches!(marker, 0x00 | 0x01 | 0xd0..=0xd8) { offset += 2; continue; }
        if marker == 0xd9 || offset + 4 > body.len() { break; }
        let length = u16::from_be_bytes([body[offset + 2], body[offset + 3]]) as usize;
        if length < 2 { return None; }
        if matches!(marker, 0xc0..=0xc2) {
            if frame.is_some() || offset + 10 > body.len() { return None; }
            let height = u32::from(u16::from_be_bytes([body[offset + 5], body[offset + 6]]));
            let width = u32::from(u16::from_be_bytes([body[offset + 7], body[offset + 8]]));
            let components = body[offset + 9];
            if width < 1 || height < 1 || u64::from(width) * u64::from(height) > COVER_MAX_DECODE_PIXELS || !matches!(components, 1 | 3 | 4) {
                return None;
            }
            frame = Some(GuardedJpeg { width, height, components });
        } else if matches!(marker, 0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf) {
            return None;
        }
        offset = offset.saturating_add(2 + length);
    }
    frame
}

#[derive(Clone)]
struct HuffmanTable {
    lut: [u16; 256],
    min_code: [i32; 17],
    max_code: [i32; 17],
    val_ptr: [usize; 17],
    symbols: Vec<u8>,
}

impl HuffmanTable {
    fn build(counts: &[u8; 16], symbols: &[u8]) -> Result<Self, &'static str> {
        let (mut lut, mut min_code, mut max_code, mut val_ptr) = ([0u16; 256], [0i32; 17], [-1i32; 17], [0usize; 17]);
        let (mut code, mut idx) = (0i32, 0usize);
        for bits in 1..=16usize {
            let count = usize::from(counts[bits - 1]);
            if count > 0 {
                if code + (count as i32) > (1i32 << bits) { return Err("oversubscribed jpeg huffman table"); }
                if idx + count > symbols.len() { return Err("invalid DHT symbols"); }
                (val_ptr[bits], min_code[bits], max_code[bits]) = (idx, code, code + count as i32 - 1);
                if bits <= 8 {
                    let shift = 8 - bits;
                    for c in 0..count {
                        let base = ((code + c as i32) as usize) << shift;
                        lut[base..base + (1usize << shift)].fill((u16::from(symbols[idx + c]) << 4) | (bits as u16));
                    }
                }
                (idx, code) = (idx + count, code + count as i32);
            }
            code <<= 1;
        }
        Ok(Self { lut, min_code, max_code, val_ptr, symbols: symbols.to_vec() })
    }
}

struct JpegBitReader<'a> { data: &'a [u8], pos: usize, buf: u32, bits: u8, pending_marker: Option<u8> }

impl<'a> JpegBitReader<'a> {
    fn new(data: &'a [u8], start: usize) -> Self { Self { data, pos: start, buf: 0, bits: 0, pending_marker: None } }

    fn refill(&mut self) -> Result<(), &'static str> {
        while self.bits <= 24 && self.pending_marker.is_none() && self.pos < self.data.len() {
            let b = self.data[self.pos];
            self.pos += 1;
            if b == 0xff {
                while self.pos < self.data.len() && self.data[self.pos] == 0xff { self.pos += 1; }
                if self.pos >= self.data.len() { return Err("truncated jpeg entropy stream"); }
                let next = self.data[self.pos];
                self.pos += 1;
                if next == 0x00 { (self.buf, self.bits) = ((self.buf << 8) | 0xff, self.bits + 8); }
                else { self.pending_marker = Some(next); break; }
            } else {
                (self.buf, self.bits) = ((self.buf << 8) | u32::from(b), self.bits + 8);
            }
        }
        Ok(())
    }

    fn read_bits(&mut self, n: u8) -> Result<u32, &'static str> {
        if n == 0 { return Ok(0); }
        if self.bits < n { self.refill()?; }
        if self.bits < n { return Err("unexpected end of jpeg bitstream"); }
        self.bits -= n;
        Ok((self.buf >> self.bits) & ((1u32 << n) - 1))
    }

    fn decode_huffman(&mut self, table: &HuffmanTable) -> Result<u8, &'static str> {
        if self.bits < 16 { self.refill()?; }
        if self.bits >= 8 {
            let entry = table.lut[((self.buf >> (self.bits - 8)) & 0xff) as usize];
            if entry != 0 { self.bits -= (entry & 0x0f) as u8; return Ok((entry >> 4) as u8); }
        }
        let mut code = 0i32;
        for bits in 1..=16usize {
            code = (code << 1) | (self.read_bits(1)? as i32);
            if table.max_code[bits] >= 0 && code <= table.max_code[bits] {
                return table.symbols.get(table.val_ptr[bits] + (code - table.min_code[bits]) as usize).copied().ok_or("bad huff");
            }
        }
        Err("invalid jpeg huffman code")
    }

    fn consume_restart(&mut self, expected_rst: u8) -> Result<(), &'static str> {
        (self.bits, self.buf) = (0, 0);
        let marker = if let Some(m) = self.pending_marker.take() { m } else {
            while self.pos < self.data.len() && self.data[self.pos] != 0xff { self.pos += 1; }
            while self.pos < self.data.len() && self.data[self.pos] == 0xff { self.pos += 1; }
            if self.pos >= self.data.len() { return Err("missing jpeg restart marker"); }
            let m = self.data[self.pos];
            self.pos += 1;
            m
        };
        if marker != expected_rst { return Err("unexpected jpeg restart marker"); }
        Ok(())
    }

    fn finish_scan(&mut self) -> usize {
        if let Some(m) = self.pending_marker.take() {
            if !(0xd0..=0xd7).contains(&m) && self.pos >= 2 && self.data[self.pos - 1] == m {
                let mut back = self.pos - 1;
                while back > 0 && self.data[back - 1] == 0xff { back -= 1; }
                return back;
            }
        }
        while self.pos < self.data.len() {
            if self.data[self.pos] == 0xff {
                let (start, mut p) = (self.pos, self.pos + 1);
                while p < self.data.len() && self.data[p] == 0xff { p += 1; }
                if p >= self.data.len() { return self.data.len(); }
                if self.data[p] == 0x00 || (0xd0..=0xd7).contains(&self.data[p]) { self.pos = p + 1; continue; }
                return start;
            }
            self.pos += 1;
        }
        self.data.len()
    }
}

fn extend_sign(val: u32, bits: u8) -> i32 {
    if bits == 0 { 0 } else if val < (1u32 << (bits - 1)) { (val as i32) - ((1i32 << bits) - 1) } else { val as i32 }
}

fn build_dct_basis() -> [[f32; 8]; 8] {
    let (mut basis, pi_16) = ([[0.0_f32; 8]; 8], std::f32::consts::PI / 16.0);
    for (u, row) in basis.iter_mut().enumerate() {
        let cu = if u == 0 { std::f32::consts::FRAC_1_SQRT_2 } else { 1.0 };
        for (x, slot) in row.iter_mut().enumerate() {
            *slot = 0.5 * cu * (((2 * x + 1) * u) as f32 * pi_16).cos();
        }
    }
    basis
}

fn dct_2d(src: &[f32; 64], basis: &[[f32; 8]; 8], forward: bool) -> [f32; 64] {
    let (mut tmp, mut out) = ([0.0_f32; 64], [0.0_f32; 64]);
    for r in 0..8 {
        let row = r * 8;
        for c in 0..8 {
            let mut sum = 0.0_f32;
            for k in 0..8 {
                let v = src[row + k];
                if v != 0.0 { sum += v * if forward { basis[c][k] } else { basis[k][c] }; }
            }
            tmp[row + c] = sum;
        }
    }
    for c in 0..8 {
        for r in 0..8 {
            let mut sum = 0.0_f32;
            for k in 0..8 { sum += tmp[k * 8 + c] * if forward { basis[r][k] } else { basis[k][r] }; }
            out[r * 8 + c] = sum;
        }
    }
    out
}

struct FrameComponent {
    id: u8, h_samp: usize, v_samp: usize, quant_id: usize,
    blocks_x_stride: usize, blocks_per_line: usize, blocks_per_col: usize,
    blocks: Vec<[i16; 64]>, plane_w: usize, plane: Vec<u8>,
}

struct ScanDecoder<'a> {
    progressive: bool, ss: usize, se: usize, ah: u8, al: u8, restart_interval: usize,
    dc_tables: &'a [Option<HuffmanTable>; 4], ac_tables: &'a [Option<HuffmanTable>; 4],
    reader: JpegBitReader<'a>, dc_pred: [i32; 4], eobrun: usize, mcu_idx: usize, rst_num: u8,
}

impl<'a> ScanDecoder<'a> {
    fn refine_ac(&mut self, coeff: &mut i16, p1: i16, m1: i16) -> Result<(), &'static str> {
        if self.reader.read_bits(1)? != 0 {
            if *coeff > 0 && (*coeff & p1) == 0 { *coeff = coeff.saturating_add(p1); }
            else if *coeff < 0 && (coeff.wrapping_neg() & p1) == 0 { *coeff = coeff.saturating_add(m1); }
        }
        Ok(())
    }

    fn step_restart(&mut self, total_mcus: usize) -> Result<(), &'static str> {
        self.mcu_idx += 1;
        if self.restart_interval > 0 && self.mcu_idx.is_multiple_of(self.restart_interval) && self.mcu_idx < total_mcus {
            self.reader.consume_restart(0xd0 + (self.rst_num & 7))?;
            self.rst_num = self.rst_num.wrapping_add(1);
            (self.dc_pred, self.eobrun) = ([0; 4], 0);
        }
        Ok(())
    }

    fn decode_dc_first(&mut self, block: &mut [i16; 64], ci: usize, dc_id: usize) -> Result<(), &'static str> {
        let dc_t = self.dc_tables[dc_id].as_ref().ok_or("missing DC table")?;
        let s = self.reader.decode_huffman(dc_t)?;
        if s > 11 { return Err("invalid DC category"); }
        self.dc_pred[ci] = self.dc_pred[ci].wrapping_add(extend_sign(self.reader.read_bits(s)?, s));
        block[0] = self.dc_pred[ci].wrapping_shl(u32::from(self.al)) as i16;
        Ok(())
    }

    fn decode_ac_first(&mut self, block: &mut [i16; 64], ac_id: usize, start: usize, end: usize) -> Result<(), &'static str> {
        let ac_t = self.ac_tables[ac_id].as_ref().ok_or("missing AC table")?;
        if self.eobrun > 0 { self.eobrun -= 1; return Ok(()); }
        let mut k = start;
        while k <= end {
            let rs = self.reader.decode_huffman(ac_t)?;
            let (run, size) = (usize::from(rs >> 4), rs & 0x0f);
            if size == 0 {
                if run == 15 { k += 16; continue; }
                if !self.progressive && run != 0 { return Err("invalid baseline AC code"); }
                self.eobrun = (1usize << run) + (self.reader.read_bits(run as u8)? as usize) - 1;
                break;
            }
            k += run;
            if k > end || size > 10 { return Err("AC out of bounds"); }
            block[k] = extend_sign(self.reader.read_bits(size)?, size).wrapping_shl(u32::from(self.al)) as i16;
            k += 1;
        }
        Ok(())
    }

    fn decode_block(&mut self, block: &mut [i16; 64], ci: usize, dc_id: usize, ac_id: usize) -> Result<(), &'static str> {
        if !self.progressive {
            self.decode_dc_first(block, ci, dc_id)?;
            return self.decode_ac_first(block, ac_id, 1, 63);
        }
        if self.ss == 0 {
            if self.ah == 0 { return self.decode_dc_first(block, ci, dc_id); }
            if self.reader.read_bits(1)? != 0 { block[0] |= 1i16 << self.al; }
            return Ok(());
        }
        if self.ah == 0 { return self.decode_ac_first(block, ac_id, self.ss, self.se); }
        let ac_t = self.ac_tables[ac_id].as_ref().ok_or("missing AC table")?;
        let (p1, m1, mut k) = (1i16 << self.al, (-1i16) << self.al, self.ss);
        if self.eobrun == 0 {
            while k <= self.se {
                let rs = self.reader.decode_huffman(ac_t)?;
                let (mut run, size) = (usize::from(rs >> 4), rs & 0x0f);
                let new_val = if size == 0 {
                    if run != 15 {
                        self.eobrun = (1usize << run) + (self.reader.read_bits(run as u8)? as usize);
                        break;
                    }
                    0i16
                } else if size != 1 { return Err("invalid progressive AC refinement size"); }
                else if self.reader.read_bits(1)? != 0 { p1 } else { m1 };
                loop {
                    if block[k] != 0 { self.refine_ac(&mut block[k], p1, m1)?; }
                    else if run == 0 { break; } else { run -= 1; }
                    k += 1;
                    if k > self.se { return Err("progressive AC refinement out of bounds"); }
                }
                if new_val != 0 { block[k] = new_val; }
                k += 1;
            }
        }
        if self.eobrun > 0 {
            while k <= self.se {
                if block[k] != 0 { self.refine_ac(&mut block[k], p1, m1)?; }
                k += 1;
            }
            self.eobrun -= 1;
        }
        Ok(())
    }
}

fn parse_dqt(seg: &[u8], qtables: &mut [Option<[i32; 64]>; 4]) -> Result<(), &'static str> {
    let mut p = 0usize;
    while p < seg.len() {
        let (prec, tid) = (seg[p] >> 4, usize::from(seg[p] & 0x0f));
        p += 1;
        let need = if prec == 0 { 64 } else { 128 };
        if tid > 3 || prec > 1 || p + need > seg.len() { return Err("invalid DQT"); }
        let mut qt = [0i32; 64];
        for (i, slot) in qt.iter_mut().enumerate() {
            *slot = if prec == 0 { i32::from(seg[p + i]) } else { i32::from(u16::from_be_bytes([seg[p + i * 2], seg[p + i * 2 + 1]])) };
        }
        p += need;
        qtables[tid] = Some(qt);
    }
    Ok(())
}

fn parse_dht(
    seg: &[u8], dc_tables: &mut [Option<HuffmanTable>; 4], ac_tables: &mut [Option<HuffmanTable>; 4],
) -> Result<(), &'static str> {
    let mut p = 0usize;
    while p < seg.len() {
        if p + 17 > seg.len() { return Err("truncated DHT"); }
        let (tc, th) = (seg[p] >> 4, usize::from(seg[p] & 0x0f));
        if tc > 1 || th > 3 { return Err("invalid DHT"); }
        let mut counts = [0u8; 16];
        counts.copy_from_slice(&seg[p + 1..p + 17]);
        p += 17;
        let total: usize = counts.iter().map(|&c| usize::from(c)).sum();
        if total > 256 || p + total > seg.len() { return Err("invalid DHT symbols"); }
        let tbl = HuffmanTable::build(&counts, &seg[p..p + total])?;
        p += total;
        if tc == 0 { dc_tables[th] = Some(tbl); } else { ac_tables[th] = Some(tbl); }
    }
    Ok(())
}

/// 엄격 사전 검사 후 Baseline(`SOF0`/`SOF1`) 및 Progressive(`SOF2`) JPEG를 RGBA8로 디코드한다.
/// EXIF `APP1`은 읽지 않으며 회전 보정을 적용하지 않고 첫 `EOI` 이후 바이트(MPF 등)는 무시한다.
pub fn decode_jpeg(bytes: &[u8]) -> Result<RgbaImage, &'static str> {
    let guarded = guard_jpeg(bytes).ok_or("jpeg guard rejected")?;
    let mut qtables: [Option<[i32; 64]>; 4] = [None; 4];
    let mut dc_tables: [Option<HuffmanTable>; 4] = [None, None, None, None];
    let mut ac_tables: [Option<HuffmanTable>; 4] = [None, None, None, None];
    let (mut restart_interval, mut adobe_transform) = (0usize, None::<u8>);
    let (mut progressive, mut scan_count, mut max_h, mut max_v, mut mcus_x, mut mcus_y) = (false, 0usize, 1, 1, 0, 0);
    let mut comps: Vec<FrameComponent> = Vec::new();
    let mut offset = 2usize;

    while offset < bytes.len() {
        if bytes[offset] != 0xff { return Err("expected jpeg marker prefix"); }
        while offset < bytes.len() && bytes[offset] == 0xff { offset += 1; }
        if offset >= bytes.len() { break; }
        let marker = bytes[offset];
        offset += 1;
        if marker == 0xd9 { break; }
        if matches!(marker, 0x00 | 0x01 | 0xd0..=0xd8) { continue; }
        if offset + 2 > bytes.len() { return Err("truncated jpeg segment length"); }
        let seg_len = u16::from_be_bytes([bytes[offset], bytes[offset + 1]]) as usize;
        if seg_len < 2 || offset + seg_len > bytes.len() { return Err("invalid jpeg segment length"); }
        let seg = &bytes[offset + 2..offset + seg_len];

        match marker {
            0xdb => parse_dqt(seg, &mut qtables)?,
            0xc4 => parse_dht(seg, &mut dc_tables, &mut ac_tables)?,
            0xdd => {
                if seg.len() != 2 { return Err("invalid DRI"); }
                restart_interval = usize::from(u16::from_be_bytes([seg[0], seg[1]]));
            }
            0xee if seg.len() >= 12 && &seg[..5] == b"Adobe" => adobe_transform = Some(seg[11]),
            0xc0..=0xc2 => {
                progressive = marker == 0xc2;
                let n = if seg.len() >= 6 && seg[0] == 8 { usize::from(seg[5]) } else { return Err("invalid SOF"); };
                if n != usize::from(guarded.components) || seg.len() != 6 + 3 * n { return Err("invalid SOF length"); }
                let mut specs = Vec::with_capacity(n);
                for c in 0..n {
                    let (id, samp, q) = (seg[6 + c * 3], seg[7 + c * 3], usize::from(seg[8 + c * 3]));
                    let (h, v) = (usize::from(samp >> 4), usize::from(samp & 0x0f));
                    if !(1..=4).contains(&h) || !(1..=4).contains(&v) || q > 3 || specs.iter().any(|&(sid, _, _, _)| sid == id) {
                        return Err("invalid SOF component");
                    }
                    (max_h, max_v) = (max_h.max(h), max_v.max(v));
                    specs.push((id, h, v, q));
                }
                (mcus_x, mcus_y) = ((guarded.width as usize).div_ceil(max_h * 8), (guarded.height as usize).div_ceil(max_v * 8));
                let mut total_blocks = 0usize;
                for &(id, h, v, q) in &specs {
                    let (bx, by) = (mcus_x.checked_mul(h).ok_or("overflow")?, mcus_y.checked_mul(v).ok_or("overflow")?);
                    let count = bx.checked_mul(by).ok_or("overflow")?;
                    total_blocks = total_blocks.checked_add(count).ok_or("overflow")?;
                    if total_blocks > MAX_DECODE_BLOCKS { return Err("jpeg blocks exceed budget"); }
                    comps.push(FrameComponent {
                        id, h_samp: h, v_samp: v, quant_id: q, blocks_x_stride: bx,
                        blocks_per_line: ((guarded.width as usize) * h).div_ceil(max_h).div_ceil(8),
                        blocks_per_col: ((guarded.height as usize) * v).div_ceil(max_v).div_ceil(8),
                        blocks: vec![[0i16; 64]; count], plane_w: bx * 8, plane: Vec::new(),
                    });
                }
            }
            0xda => {
                if comps.is_empty() || seg.is_empty() { return Err("SOS before SOF"); }
                scan_count += 1;
                let max_scans = if progressive { MAX_JPEG_PROGRESSIVE_SCANS } else { comps.len().max(1) };
                if scan_count > max_scans { return Err("too many jpeg scans"); }
                let sc = usize::from(seg[0]);
                if !(1..=4).contains(&sc) || seg.len() != 4 + 2 * sc { return Err("invalid SOS length"); }
                let (ss, se, ah, al) = (
                    usize::from(seg[1 + sc * 2]), usize::from(seg[2 + sc * 2]),
                    seg[3 + sc * 2] >> 4, seg[3 + sc * 2] & 0x0f,
                );
                if (!progressive && (ss != 0 || se != 63 || ah != 0 || al != 0))
                    || (progressive && (ss > se || se >= 64 || ah > 13 || al > 13 || (ss == 0 && se != 0) || (ss > 0 && sc != 1) || (ah != 0 && ah != al + 1)))
                {
                    return Err("invalid SOS spectral parameters");
                }
                let mut scan_specs = Vec::with_capacity(sc);
                for i in 0..sc {
                    let (cid, sel) = (seg[1 + i * 2], seg[2 + i * 2]);
                    let (dc_id, ac_id) = (usize::from(sel >> 4), usize::from(sel & 0x0f));
                    let ci = comps.iter().position(|c| c.id == cid).ok_or("unknown scan comp")?;
                    if dc_id > 3 || ac_id > 3 || scan_specs.iter().any(|&(e, _, _)| e == ci) { return Err("invalid SOS selector"); }
                    scan_specs.push((ci, dc_id, ac_id));
                }
                let mut sd = ScanDecoder {
                    progressive, ss, se, ah, al, restart_interval, dc_tables: &dc_tables, ac_tables: &ac_tables,
                    reader: JpegBitReader::new(bytes, offset + seg_len), dc_pred: [0; 4], eobrun: 0, mcu_idx: 0, rst_num: 0,
                };
                if sc == 1 {
                    let (ci, dc_id, ac_id) = scan_specs[0];
                    let (bw, bh, stride) = (comps[ci].blocks_per_line, comps[ci].blocks_per_col, comps[ci].blocks_x_stride);
                    for by in 0..bh {
                        for bx in 0..bw {
                            sd.decode_block(&mut comps[ci].blocks[by * stride + bx], ci, dc_id, ac_id)?;
                            sd.step_restart(bw * bh)?;
                        }
                    }
                } else {
                    for my in 0..mcus_y {
                        for mx in 0..mcus_x {
                            for &(ci, dc_id, ac_id) in &scan_specs {
                                let (hb, vb, stride) = (comps[ci].h_samp, comps[ci].v_samp, comps[ci].blocks_x_stride);
                                for bv in 0..vb {
                                    for bh in 0..hb {
                                        let bidx = (my * vb + bv) * stride + (mx * hb + bh);
                                        sd.decode_block(&mut comps[ci].blocks[bidx], ci, dc_id, ac_id)?;
                                    }
                                }
                            }
                            sd.step_restart(mcus_x * mcus_y)?;
                        }
                    }
                }
                offset = sd.reader.finish_scan();
                continue;
            }
            _ => {}
        }
        offset += seg_len;
    }

    if scan_count == 0 || comps.is_empty() { return Err("missing jpeg scan data"); }
    let basis = build_dct_basis();
    for c in &mut comps {
        let qt = qtables[c.quant_id].as_ref().ok_or("missing DQT")?;
        let pw = c.plane_w;
        c.plane = vec![128u8; pw * c.blocks_per_col * 8];
        for by in 0..c.blocks_per_col {
            for bx in 0..c.blocks_per_line {
                let zz = &c.blocks[by * c.blocks_x_stride + bx];
                let mut dequant = [0.0_f32; 64];
                for k in 0..64 {
                    if zz[k] != 0 { dequant[ZIGZAG[k]] = (i32::from(zz[k]).wrapping_mul(qt[k])) as f32; }
                }
                let spatial = dct_2d(&dequant, &basis, false);
                for r in 0..8 {
                    let dst = (by * 8 + r) * pw + bx * 8;
                    for col in 0..8 {
                        c.plane[dst + col] = (spatial[r * 8 + col] + 128.0).round().clamp(0.0, 255.0) as u8;
                    }
                }
            }
        }
        c.blocks = Vec::new();
    }
    Ok(compose_rgba(guarded.width, guarded.height, max_h, max_v, adobe_transform, &comps))
}

fn compose_rgba(
    width: u32, height: u32, max_h: usize, max_v: usize, adobe_transform: Option<u8>, comps: &[FrameComponent],
) -> RgbaImage {
    let ((w, h), clamp8) = ((width as usize, height as usize), |v: f32| v.round().clamp(0.0, 255.0) as u8);
    let mut rgba = vec![255u8; w * h * 4];
    let sample = |c: &FrameComponent, x: usize, y: usize| c.plane[((y * c.v_samp) / max_v) * c.plane_w + ((x * c.h_samp) / max_h)];
    let ycc = |y: u8, cb: u8, cr: u8| {
        let (yy, cb, cr) = (f32::from(y), f32::from(cb) - 128.0, f32::from(cr) - 128.0);
        (yy + 1.402 * cr, yy - 0.344_136 * cb - 0.714_136 * cr, yy + 1.772 * cb)
    };
    for y in 0..h {
        for x in 0..w {
            let d = (y * w + x) * 4;
            match comps.len() {
                1 => { let g = sample(&comps[0], x, y); rgba[d..d + 4].copy_from_slice(&[g, g, g, 255]); }
                3 => {
                    let (s0, s1, s2) = (sample(&comps[0], x, y), sample(&comps[1], x, y), sample(&comps[2], x, y));
                    let (r, g, b) = if adobe_transform == Some(0) { (s0, s1, s2) } else {
                        let (rf, gf, bf) = ycc(s0, s1, s2);
                        (clamp8(rf), clamp8(gf), clamp8(bf))
                    };
                    rgba[d..d + 4].copy_from_slice(&[r, g, b, 255]);
                }
                _ => {
                    let (s0, s1, s2) = (sample(&comps[0], x, y), sample(&comps[1], x, y), sample(&comps[2], x, y));
                    let k = f32::from(sample(&comps[3], x, y)) / 255.0;
                    let (ci, mi, yi) = if adobe_transform == Some(2) {
                        let (rf, gf, bf) = ycc(s0, s1, s2);
                        ((255.0 - rf).clamp(0.0, 255.0), (255.0 - gf).clamp(0.0, 255.0), (255.0 - bf).clamp(0.0, 255.0))
                    } else { (f32::from(s0), f32::from(s1), f32::from(s2)) };
                    rgba[d..d + 4].copy_from_slice(&[clamp8(ci * k), clamp8(mi * k), clamp8(yi * k), 255]);
                }
            }
        }
    }
    RgbaImage { width, height, data: rgba }
}

fn scale_quant_table_zz(base: &[u8; 64], quality: u8) -> [u8; 64] {
    let q = u32::from(quality.clamp(1, 100));
    let scale = if q < 50 { 5000 / q } else { 200 - q * 2 };
    let mut out = [0u8; 64];
    for k in 0..64 { out[k] = ((u32::from(base[ZIGZAG[k]]) * scale + 50) / 100).clamp(1, 255) as u8; }
    out
}

fn build_huff_encode(bits: &[u8; 16], vals: &[u8]) -> [(u16, u8); 256] {
    let (mut table, mut code, mut idx) = ([(0u16, 0u8); 256], 0u32, 0usize);
    for (len_idx, &count) in bits.iter().enumerate() {
        for _ in 0..count {
            table[usize::from(vals[idx])] = (code as u16, (len_idx + 1) as u8);
            (code, idx) = (code + 1, idx + 1);
        }
        code <<= 1;
    }
    table
}

fn encode_category(v: i32) -> (u8, u16) {
    if v == 0 { return (0, 0); }
    let cat = (32 - v.unsigned_abs().leading_zeros()) as u8;
    (cat, if v > 0 { v as u16 } else { (v + ((1i32 << cat) - 1)) as u16 })
}

struct JpegBitWriter { out: Vec<u8>, buf: u32, bits: u8 }

impl JpegBitWriter {
    fn write_bits(&mut self, value: u16, count: u8) {
        if count == 0 { return; }
        self.buf = (self.buf << count) | u32::from(value & ((1u32 << count) - 1) as u16);
        self.bits += count;
        while self.bits >= 8 {
            self.bits -= 8;
            let b = ((self.buf >> self.bits) & 0xff) as u8;
            self.out.push(b);
            if b == 0xff { self.out.push(0x00); }
        }
    }

    fn flush_and_finish(mut self) -> Vec<u8> {
        if self.bits > 0 {
            let pad = 8 - self.bits;
            self.write_bits((1u16 << pad) - 1, pad);
        }
        self.out.extend_from_slice(&[0xff, 0xd9]);
        self.out
    }
}

struct ChannelEnc<'a> { basis: &'a [[f32; 8]; 8], q_zz: &'a [u8; 64], dc: &'a [(u16, u8); 256], ac: &'a [(u16, u8); 256] }

fn encode_block(samples: &[f32; 64], enc: &ChannelEnc<'_>, dc_pred: &mut i32, bw: &mut JpegBitWriter) {
    let dct = dct_2d(samples, enc.basis, true);
    let mut zz = [0i32; 64];
    for k in 0..64 { zz[k] = (dct[ZIGZAG[k]] / f32::from(enc.q_zz[k])).round().clamp(-1023.0, 1023.0) as i32; }
    let (diff, mut last_nz, mut zeros) = (zz[0] - *dc_pred, 63usize, 0usize);
    *dc_pred = zz[0];
    let (dc_cat, dc_bits) = encode_category(diff);
    let (code, len) = enc.dc[usize::from(dc_cat)];
    bw.write_bits(code, len);
    bw.write_bits(dc_bits, dc_cat);
    while last_nz > 0 && zz[last_nz] == 0 { last_nz -= 1; }
    for &coeff in &zz[1..=last_nz] {
        if coeff == 0 { zeros += 1; continue; }
        while zeros >= 16 { let (zc, zl) = enc.ac[0xf0]; bw.write_bits(zc, zl); zeros -= 16; }
        let (ac_cat, ac_bits) = encode_category(coeff);
        let (acode, alen) = enc.ac[usize::from(((zeros as u8) << 4) | ac_cat)];
        bw.write_bits(acode, alen);
        bw.write_bits(ac_bits, ac_cat);
        zeros = 0;
    }
    if last_nz < 63 { let (ec, el) = enc.ac[0x00]; bw.write_bits(ec, el); }
}

fn push_dht(out: &mut Vec<u8>, tc_th: u8, bits: &[u8; 16], vals: &[u8]) {
    out.extend_from_slice(&[0xff, 0xc4]);
    out.extend_from_slice(&((19 + vals.len()) as u16).to_be_bytes());
    out.push(tc_th);
    out.extend_from_slice(bits);
    out.extend_from_slice(vals);
}

/// RGBA8 이미지를 4:2:0 Baseline JPEG(`SOI+APP0+DQT+SOF0+DHT+SOS+scan+EOI`)로 인코드한다.
pub fn encode_jpeg_rgba(img: &RgbaImage, quality: u8) -> Option<Vec<u8>> {
    let (w16, h16) = (u16::try_from(img.width).ok()?, u16::try_from(img.height).ok()?);
    let (w, h) = (img.width as usize, img.height as usize);
    if w16 == 0 || h16 == 0 || img.data.len() < w.checked_mul(h)?.checked_mul(4)? { return None; }
    let (q_luma, q_chroma) = (scale_quant_table_zz(&STD_LUMA_QUANT, quality), scale_quant_table_zz(&STD_CHROMA_QUANT, quality));
    let (dc_luma, ac_luma) = (build_huff_encode(&STD_DC_LUMA_BITS, &STD_DC_VALS), build_huff_encode(&STD_AC_LUMA_BITS, &STD_AC_LUMA_VALS));
    let (dc_chroma, ac_chroma) = (build_huff_encode(&STD_DC_CHROMA_BITS, &STD_DC_VALS), build_huff_encode(&STD_AC_CHROMA_BITS, &STD_AC_CHROMA_VALS));
    let basis = build_dct_basis();
    let luma_enc = ChannelEnc { basis: &basis, q_zz: &q_luma, dc: &dc_luma, ac: &ac_luma };
    let chroma_enc = ChannelEnc { basis: &basis, q_zz: &q_chroma, dc: &dc_chroma, ac: &ac_chroma };

    let mut out = Vec::with_capacity((w * h / 4).max(1024));
    out.extend_from_slice(&[
        0xff,0xd8, 0xff,0xe0,0x00,0x10,b'J',b'F',b'I',b'F',0x00,0x01,0x01,0x00,0x00,0x01,0x00,0x01,0x00,0x00,
        0xff,0xdb,0x00,0x43,0x00,
    ]);
    out.extend_from_slice(&q_luma);
    out.extend_from_slice(&[0xff, 0xdb, 0x00, 0x43, 0x01]);
    out.extend_from_slice(&q_chroma);
    out.extend_from_slice(&[0xff, 0xc0, 0x00, 0x11, 0x08]);
    out.extend_from_slice(&h16.to_be_bytes());
    out.extend_from_slice(&w16.to_be_bytes());
    out.extend_from_slice(&[3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
    push_dht(&mut out, 0x00, &STD_DC_LUMA_BITS, &STD_DC_VALS);
    push_dht(&mut out, 0x10, &STD_AC_LUMA_BITS, &STD_AC_LUMA_VALS);
    push_dht(&mut out, 0x01, &STD_DC_CHROMA_BITS, &STD_DC_VALS);
    push_dht(&mut out, 0x11, &STD_AC_CHROMA_BITS, &STD_AC_CHROMA_VALS);
    out.extend_from_slice(&[0xff, 0xda, 0x00, 0x0c, 3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);

    let mut bw = JpegBitWriter { out, buf: 0, bits: 0 };
    let (mut dc_y, mut dc_cb, mut dc_cr) = (0i32, 0i32, 0i32);
    let (mcus_x, mcus_y) = (w.div_ceil(16), h.div_ceil(16));
    let (mut y_blocks, mut cb_block, mut cr_block) = ([[0.0_f32; 64]; 4], [0.0_f32; 64], [0.0_f32; 64]);
    for my in 0..mcus_y {
        let base_y = my * 16;
        for mx in 0..mcus_x {
            let base_x = mx * 16;
            for cy in 0..8 {
                for cx in 0..8 {
                    let (mut cb_sum, mut cr_sum) = (0.0_f32, 0.0_f32);
                    for dy in 0..2 {
                        let (py, ly) = ((base_y + cy * 2 + dy).min(h - 1), cy * 2 + dy);
                        let row_off = py * w;
                        for dx in 0..2 {
                            let (px, lx) = ((base_x + cx * 2 + dx).min(w - 1), cx * 2 + dx);
                            let idx = (row_off + px) * 4;
                            let (r, g, b) = (f32::from(img.data[idx]), f32::from(img.data[idx + 1]), f32::from(img.data[idx + 2]));
                            y_blocks[(ly / 8) * 2 + (lx / 8)][(ly % 8) * 8 + (lx % 8)] = 0.299 * r + 0.587 * g + 0.114 * b - 128.0;
                            cb_sum += -0.168_736 * r - 0.331_264 * g + 0.5 * b;
                            cr_sum += 0.5 * r - 0.418_688 * g - 0.081_312 * b;
                        }
                    }
                    (cb_block[cy * 8 + cx], cr_block[cy * 8 + cx]) = (cb_sum * 0.25, cr_sum * 0.25);
                }
            }
            for yb in &y_blocks { encode_block(yb, &luma_enc, &mut dc_y, &mut bw); }
            encode_block(&cb_block, &chroma_enc, &mut dc_cb, &mut bw);
            encode_block(&cr_block, &chroma_enc, &mut dc_cr, &mut bw);
        }
    }
    Some(bw.flush_and_finish())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::catalog_cover::transcode::transcode_cover_to_width;

    fn push_seg(out: &mut Vec<u8>, marker: u8, payload: &[u8]) {
        out.extend_from_slice(&[0xff, marker]);
        out.extend_from_slice(&((payload.len() + 2) as u16).to_be_bytes());
        out.extend_from_slice(payload);
    }

    fn minimal_sof_dht_jpeg(counts: &[u8; 16], symbols: &[u8]) -> Vec<u8> {
        let mut bytes = vec![0xff, 0xd8];
        push_seg(&mut bytes, 0xc0, &[8, 0, 1, 0, 1, 1, 1, 0x11, 0]);
        push_dht(&mut bytes, 0x00, counts, symbols);
        bytes.extend_from_slice(&[0xff, 0xd9]);
        bytes
    }

    #[test]
    fn rejects_oversubscribed_dht_without_panicking() {
        let syms: Vec<u8> = (0u8..=255).collect();
        let cases: [([u8; 16], usize); 4] = [
            ([3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 3),
            ([0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 5),
            ([1, 0, 0, 0, 0, 0, 0, 129, 0, 0, 0, 0, 0, 0, 0, 0], 130),
            ([0, 0, 0, 0, 0, 0, 1, 255, 0, 0, 0, 0, 0, 0, 0, 0], 256),
        ];
        for (counts, n) in cases {
            let bad = minimal_sof_dht_jpeg(&counts, &syms[..n]);
            assert_eq!(decode_jpeg(&bad).unwrap_err(), "oversubscribed jpeg huffman table");
            assert!(transcode_cover_to_width(&bad, "image/jpeg", 1).is_none());
        }
        let c8_exact = [1, 0, 0, 0, 0, 0, 0, 128, 0, 0, 0, 0, 0, 0, 0, 0];
        assert!(HuffmanTable::build(&c8_exact, &syms[..129]).is_ok());
    }

    fn build_gray_jpeg(sof_marker: u8, scans: &[(u8, u8, u8, &[u8])]) -> Vec<u8> {
        let mut out = vec![0xff, 0xd8];
        let mut dqt = [80u8; 65];
        dqt[0] = 0x00;
        push_seg(&mut out, 0xdb, &dqt);
        push_seg(&mut out, sof_marker, &[8, 0, 8, 0, 8, 1, 1, 0x11, 0]);
        let dc_bits = [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        let ac_bits = [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        push_dht(&mut out, 0x00, &dc_bits, &[0, 1]);
        push_dht(&mut out, 0x10, &ac_bits, &[0x00]);
        for &(ss, se, ahal, entropy) in scans {
            push_seg(&mut out, 0xda, &[1, 1, 0x00, ss, se, ahal]);
            out.extend_from_slice(entropy);
        }
        out.extend_from_slice(&[0xff, 0xd9]);
        out
    }

    #[test]
    fn enforces_scan_count_cap_for_progressive_and_baseline() {
        let mut scans: Vec<(u8, u8, u8, &[u8])> = vec![
            (0, 0, 0x01, &[0xc0]), (0, 0, 0x10, &[0x80]),
            (1, 1, 0x01, &[0x00]), (1, 1, 0x10, &[0x00]),
        ];
        for k in 2u8..=61 { scans.push((k, k, 0x00, &[0x00])); }
        assert_eq!(scans.len(), MAX_JPEG_PROGRESSIVE_SCANS);
        let img = decode_jpeg(&build_gray_jpeg(0xc2, &scans)).expect("64 scans allowed");
        assert_eq!((img.width, img.height), (8, 8));
        assert_eq!(&img.data[0..4], &[158, 158, 158, 255]);

        scans.push((62, 63, 0x00, &[0x00]));
        assert_eq!(decode_jpeg(&build_gray_jpeg(0xc2, &scans)).unwrap_err(), "too many jpeg scans");

        assert!(decode_jpeg(&build_gray_jpeg(0xc0, &[(0, 63, 0x00, &[0x00])])).is_ok());
        let base_over = build_gray_jpeg(0xc0, &[(0, 63, 0x00, &[0x00]), (0, 63, 0x00, &[0x00])]);
        assert_eq!(decode_jpeg(&base_over).unwrap_err(), "too many jpeg scans");
    }
}
