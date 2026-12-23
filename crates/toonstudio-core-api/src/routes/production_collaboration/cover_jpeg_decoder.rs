#![forbid(unsafe_code)]
//! 순수 안전 Rust Baseline JPEG(`SOF0`/`SOF1`) 디코더 + EXIF `APP1` TIFF `0x0112` 방향 보정(1..=8).

use std::collections::HashSet;

use super::cover_png_codec::{RgbaImage, MAX_COVER_DIMENSION, MAX_COVER_PIXELS};

const MAX_JPEG_SEGMENTS: usize = 4_096;

#[rustfmt::skip]
const ZIGZAG: [usize; 64] = [
     0,  1,  8, 16,  9,  2,  3, 10, 17, 24, 32, 25, 18, 11,  4,  5,
    12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13,  6,  7, 14, 21, 28,
    35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
    58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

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
        let (mut lut, mut min_code, mut max_code, mut val_ptr) =
            ([0u16; 256], [0i32; 17], [-1i32; 17], [0usize; 17]);
        let (mut code, mut idx) = (0i32, 0usize);
        for bits in 1..=16usize {
            let count = usize::from(counts[bits - 1]);
            if count > 0 {
                val_ptr[bits] = idx;
                min_code[bits] = code;
                max_code[bits] = code + (count as i32) - 1;
                if bits <= 8 {
                    let shift = 8 - bits;
                    for c in 0..count {
                        let base = ((code + c as i32) as usize) << shift;
                        let entry = (u16::from(symbols[idx + c]) << 4) | (bits as u16);
                        lut[base..base + (1usize << shift)].fill(entry);
                    }
                }
                idx += count;
                code += count as i32;
            }
            if code > (1 << bits) {
                return Err("oversubscribed jpeg huffman table");
            }
            code <<= 1;
        }
        Ok(Self { lut, min_code, max_code, val_ptr, symbols: symbols.to_vec() })
    }
}

struct JpegBitReader<'a> {
    data: &'a [u8],
    pos: usize,
    buf: u32,
    bits: u8,
    pending_marker: Option<u8>,
}

impl<'a> JpegBitReader<'a> {
    fn new(data: &'a [u8], start: usize) -> Self {
        Self { data, pos: start, buf: 0, bits: 0, pending_marker: None }
    }

    fn refill(&mut self) -> Result<(), &'static str> {
        while self.bits <= 24 && self.pending_marker.is_none() && self.pos < self.data.len() {
            let b = self.data[self.pos];
            self.pos += 1;
            if b == 0xff {
                while self.pos < self.data.len() && self.data[self.pos] == 0xff {
                    self.pos += 1;
                }
                if self.pos >= self.data.len() {
                    return Err("truncated jpeg entropy stream");
                }
                let next = self.data[self.pos];
                self.pos += 1;
                if next == 0x00 {
                    self.buf = (self.buf << 8) | 0xff;
                    self.bits += 8;
                } else {
                    self.pending_marker = Some(next);
                    break;
                }
            } else {
                self.buf = (self.buf << 8) | u32::from(b);
                self.bits += 8;
            }
        }
        Ok(())
    }

    fn read_bits(&mut self, n: u8) -> Result<u32, &'static str> {
        if n == 0 {
            return Ok(0);
        }
        if self.bits < n {
            self.refill()?;
        }
        if self.bits < n {
            return Err("unexpected end of jpeg bitstream");
        }
        self.bits -= n;
        Ok((self.buf >> self.bits) & ((1u32 << n) - 1))
    }

    fn decode_huffman(&mut self, table: &HuffmanTable) -> Result<u8, &'static str> {
        if self.bits < 16 {
            self.refill()?;
        }
        if self.bits >= 8 {
            let entry = table.lut[((self.buf >> (self.bits - 8)) & 0xff) as usize];
            if entry != 0 {
                self.bits -= (entry & 0x0f) as u8;
                return Ok((entry >> 4) as u8);
            }
        }
        let mut code = 0i32;
        for bits in 1..=16usize {
            code = (code << 1) | (self.read_bits(1)? as i32);
            if table.max_code[bits] >= 0 && code <= table.max_code[bits] {
                let offset = (code - table.min_code[bits]) as usize;
                return table.symbols.get(table.val_ptr[bits] + offset).copied().ok_or("bad huff sym");
            }
        }
        Err("invalid jpeg huffman code")
    }

    fn consume_restart(&mut self, expected_rst: u8) -> Result<(), &'static str> {
        self.bits = 0;
        self.buf = 0;
        let marker = if let Some(m) = self.pending_marker.take() {
            m
        } else {
            while self.pos < self.data.len() && self.data[self.pos] != 0xff {
                self.pos += 1;
            }
            while self.pos < self.data.len() && self.data[self.pos] == 0xff {
                self.pos += 1;
            }
            if self.pos >= self.data.len() {
                return Err("missing jpeg restart marker");
            }
            let m = self.data[self.pos];
            self.pos += 1;
            m
        };
        if marker != expected_rst {
            return Err("unexpected jpeg restart marker");
        }
        Ok(())
    }

    fn finish_scan(&mut self) -> Result<usize, &'static str> {
        if let Some(m) = self.pending_marker.take() {
            if self.pos >= 2 && self.data[self.pos - 1] == m {
                let mut back = self.pos - 1;
                while back > 0 && self.data[back - 1] == 0xff {
                    back -= 1;
                }
                return Ok(back);
            }
        }
        while self.pos < self.data.len() {
            if self.data[self.pos] == 0xff {
                let start = self.pos;
                let mut p = self.pos + 1;
                while p < self.data.len() && self.data[p] == 0xff {
                    p += 1;
                }
                if p >= self.data.len() {
                    return Err("truncated jpeg scan");
                }
                let next = self.data[p];
                if next == 0x00 || (0xd0..=0xd7).contains(&next) {
                    self.pos = p + 1;
                    continue;
                }
                return Ok(start);
            }
            self.pos += 1;
        }
        Err("missing jpeg EOI")
    }
}

fn extend_sign(val: u32, bits: u8) -> i32 {
    if bits == 0 {
        0
    } else if val < (1u32 << (bits - 1)) {
        (val as i32) - ((1i32 << bits) - 1)
    } else {
        val as i32
    }
}

fn build_idct_basis() -> [[f32; 8]; 8] {
    let mut basis = [[0.0_f32; 8]; 8];
    let pi_16 = std::f32::consts::PI / 16.0;
    for (u, row) in basis.iter_mut().enumerate() {
        let cu = if u == 0 { std::f32::consts::FRAC_1_SQRT_2 } else { 1.0 };
        for (x, slot) in row.iter_mut().enumerate() {
            *slot = 0.5 * cu * (((2 * x + 1) * u) as f32 * pi_16).cos();
        }
    }
    basis
}

fn idct_8x8(coeffs: &[i32; 64], basis: &[[f32; 8]; 8]) -> [u8; 64] {
    let mut tmp = [0.0_f32; 64];
    for y in 0..8 {
        let row = y * 8;
        for x in 0..8 {
            let mut sum = 0.0_f32;
            for u in 0..8 {
                let c = coeffs[row + u];
                if c != 0 {
                    sum += (c as f32) * basis[u][x];
                }
            }
            tmp[row + x] = sum;
        }
    }
    let mut out = [0u8; 64];
    for x in 0..8 {
        for y in 0..8 {
            let mut sum = 0.0_f32;
            for v in 0..8 {
                sum += tmp[v * 8 + x] * basis[v][y];
            }
            out[y * 8 + x] = (sum + 128.0).round().clamp(0.0, 255.0) as u8;
        }
    }
    out
}

fn is_sof_marker(m: u8) -> bool {
    matches!(m, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf)
}

/// 엄격 JPEG 구조·마커·크기 사전 검사.
pub fn inspect_strict_jpeg(bytes: &[u8]) -> Result<(u32, u32), &'static str> {
    if bytes.len() < 12 || bytes[0] != 0xff || bytes[1] != 0xd8
        || bytes[bytes.len() - 2] != 0xff || bytes[bytes.len() - 1] != 0xd9
    {
        return Err("invalid jpeg boundaries");
    }
    let (mut dims, mut offset, mut segments, mut saw_scan, mut in_entropy) =
        (None::<(u32, u32)>, 2usize, 0usize, false, false);
    let mut frame_comps: HashSet<u8> = HashSet::new();

    while offset < bytes.len() {
        let marker = if in_entropy {
            let mut found = None;
            while offset < bytes.len() {
                let b = bytes[offset];
                offset += 1;
                if b != 0xff {
                    continue;
                }
                while offset < bytes.len() && bytes[offset] == 0xff {
                    offset += 1;
                }
                if offset >= bytes.len() {
                    return Err("truncated jpeg entropy");
                }
                let m = bytes[offset];
                offset += 1;
                if m != 0x00 && !(0xd0..=0xd7).contains(&m) {
                    found = Some(m);
                    break;
                }
            }
            in_entropy = false;
            found.ok_or("missing marker after entropy")?
        } else {
            if bytes[offset] != 0xff {
                return Err("expected jpeg marker prefix");
            }
            while offset < bytes.len() && bytes[offset] == 0xff {
                offset += 1;
            }
            if offset >= bytes.len() {
                return Err("truncated jpeg marker");
            }
            let m = bytes[offset];
            offset += 1;
            m
        };

        segments += 1;
        if segments > MAX_JPEG_SEGMENTS {
            return Err("jpeg structure too complex");
        }
        if matches!(marker, 0x00 | 0xd8 | 0xdc | 0xd0..=0xd7) {
            return Err("invalid jpeg marker");
        }
        if marker == 0xd9 {
            return if offset == bytes.len() && saw_scan { dims.ok_or("missing SOF") } else { Err("bad EOI") };
        }
        if marker == 0x01 {
            continue;
        }
        if offset + 2 > bytes.len() {
            return Err("truncated segment length");
        }
        let seg_len = u16::from_be_bytes([bytes[offset], bytes[offset + 1]]) as usize;
        if seg_len < 2 || offset + seg_len > bytes.len() {
            return Err("invalid segment length");
        }
        if is_sof_marker(marker) {
            let comp_count = usize::from(bytes[offset + 7]);
            if dims.is_some() || bytes[offset + 2] != 8 || !(1..=4).contains(&comp_count) || seg_len != 8 + 3 * comp_count {
                return Err("invalid jpeg SOF");
            }
            let height = u32::from(u16::from_be_bytes([bytes[offset + 3], bytes[offset + 4]]));
            let width = u32::from(u16::from_be_bytes([bytes[offset + 5], bytes[offset + 6]]));
            if width < 1 || height < 1 || width > MAX_COVER_DIMENSION || height > MAX_COVER_DIMENSION
                || u64::from(width) * u64::from(height) > MAX_COVER_PIXELS
            {
                return Err("jpeg dimensions exceed bounds");
            }
            for c in 0..comp_count {
                let base = offset + 8 + c * 3;
                let (id, samp, q) = (bytes[base], bytes[base + 1], bytes[base + 2]);
                if !frame_comps.insert(id) || !(1..=4).contains(&(samp >> 4)) || !(1..=4).contains(&(samp & 0x0f)) || q > 3 {
                    return Err("invalid jpeg component");
                }
            }
            dims = Some((width, height));
        } else if marker == 0xda {
            let scan_comps = usize::from(bytes[offset + 2]);
            if dims.is_none() || !(1..=4).contains(&scan_comps) || seg_len != 6 + 2 * scan_comps {
                return Err("invalid jpeg SOS");
            }
            let mut seen = HashSet::new();
            for c in 0..scan_comps {
                let base = offset + 3 + c * 2;
                let (id, sel) = (bytes[base], bytes[base + 1]);
                if !frame_comps.contains(&id) || !seen.insert(id) || (sel >> 4) > 3 || (sel & 0x0f) > 3 {
                    return Err("invalid jpeg SOS selector");
                }
            }
            saw_scan = true;
            offset += seg_len;
            in_entropy = true;
            continue;
        }
        offset += seg_len;
    }
    Err("unterminated jpeg")
}

/// JPEG `APP1` EXIF TIFF `0x0112` 방향 태그(1..=8)를 읽는다.
pub fn read_jpeg_orientation(bytes: &[u8]) -> u16 {
    let mut offset = 2usize;
    while offset + 4 <= bytes.len() {
        while offset < bytes.len() && bytes[offset] == 0xff {
            offset += 1;
        }
        if offset >= bytes.len() {
            break;
        }
        let marker = bytes[offset];
        offset += 1;
        if marker == 0xda || marker == 0xd9 {
            break;
        }
        if marker == 0x01 {
            continue;
        }
        if offset + 2 > bytes.len() {
            break;
        }
        let len = u16::from_be_bytes([bytes[offset], bytes[offset + 1]]) as usize;
        if len < 2 || offset + len > bytes.len() {
            break;
        }
        if marker == 0xe1 && len >= 16 && &bytes[offset + 2..offset + 8] == b"Exif\0\0" {
            let tiff = &bytes[offset + 8..offset + len];
            if tiff.len() < 8 {
                return 1;
            }
            let little = match [tiff[0], tiff[1]] {
                [0x49, 0x49] => true,
                [0x4d, 0x4d] => false,
                _ => return 1,
            };
            let u16_at = |o: usize| tiff.get(o..o + 2).map(|s| if little { u16::from_le_bytes([s[0], s[1]]) } else { u16::from_be_bytes([s[0], s[1]]) });
            let u32_at = |o: usize| tiff.get(o..o + 4).map(|s| if little { u32::from_le_bytes([s[0], s[1], s[2], s[3]]) } else { u32::from_be_bytes([s[0], s[1], s[2], s[3]]) });
            if u16_at(2) != Some(42) {
                return 1;
            }
            let Some(dir) = u32_at(4).map(|v| v as usize) else { return 1; };
            if dir < 8 || dir + 2 > tiff.len() {
                return 1;
            }
            let count = u16_at(dir).unwrap_or(0) as usize;
            if count > 1_024 || dir + 2 + count * 12 > tiff.len() {
                return 1;
            }
            for i in 0..count {
                let entry = dir + 2 + i * 12;
                if u16_at(entry) == Some(0x0112) && u16_at(entry + 2) == Some(3) && u32_at(entry + 4) == Some(1) {
                    let orient = u16_at(entry + 8).unwrap_or(1);
                    return if (1..=8).contains(&orient) { orient } else { 1 };
                }
            }
            return 1;
        }
        offset += len;
    }
    1
}

/// EXIF 방향(1..=8)에 따라 RGBA 픽셀을 회전·반전한다.
pub fn apply_exif_orientation(img: &RgbaImage, orientation: u16) -> RgbaImage {
    let (w, h) = (img.width as usize, img.height as usize);
    if !(2..=8).contains(&orientation) {
        return img.clone();
    }
    let (dst_w, dst_h) = if matches!(orientation, 5..=8) { (h, w) } else { (w, h) };
    let mut out = vec![0u8; dst_w * dst_h * 4];
    for y in 0..h {
        for x in 0..w {
            let (dx, dy) = match orientation {
                2 => (w - 1 - x, y),
                3 => (w - 1 - x, h - 1 - y),
                4 => (x, h - 1 - y),
                5 => (y, x),
                6 => (h - 1 - y, x),
                7 => (h - 1 - y, w - 1 - x),
                8 => (y, w - 1 - x),
                _ => (x, y),
            };
            let (src, dst) = ((y * w + x) * 4, (dy * dst_w + dx) * 4);
            out[dst..dst + 4].copy_from_slice(&img.data[src..src + 4]);
        }
    }
    RgbaImage { width: dst_w as u32, height: dst_h as u32, data: out }
}

struct FrameComponent {
    id: u8,
    h_samp: usize,
    v_samp: usize,
    quant_id: usize,
    plane_w: usize,
    plane: Vec<u8>,
}

/// Baseline JPEG(`SOF0`/`SOF1`)을 엄격 검증 후 디코드하고 EXIF 방향까지 반영한 RGBA8을 반환한다.
pub fn decode_jpeg_oriented(bytes: &[u8]) -> Result<RgbaImage, &'static str> {
    let (width, height) = inspect_strict_jpeg(bytes)?;
    let orientation = read_jpeg_orientation(bytes);
    let mut qtables: [Option<[i32; 64]>; 4] = [None; 4];
    let mut dc_tables: [Option<HuffmanTable>; 4] = [None, None, None, None];
    let mut ac_tables: [Option<HuffmanTable>; 4] = [None, None, None, None];
    let (mut restart_interval, mut adobe_transform, mut max_h, mut max_v) = (0usize, None, 1usize, 1usize);
    let mut comps: Vec<FrameComponent> = Vec::new();
    let basis = build_idct_basis();

    let mut offset = 2usize;
    while offset < bytes.len() {
        while offset < bytes.len() && bytes[offset] == 0xff {
            offset += 1;
        }
        if offset >= bytes.len() {
            return Err("unexpected end of jpeg");
        }
        let marker = bytes[offset];
        offset += 1;
        if marker == 0xd9 {
            break;
        }
        if marker == 0x01 {
            continue;
        }
        let seg_len = u16::from_be_bytes([bytes[offset], bytes[offset + 1]]) as usize;
        let seg = &bytes[offset + 2..offset + seg_len];

        match marker {
            0xdb => {
                let mut p = 0;
                while p < seg.len() {
                    let (prec, tid) = (seg[p] >> 4, usize::from(seg[p] & 0x0f));
                    p += 1;
                    if tid > 3 || prec > 1 {
                        return Err("invalid DQT");
                    }
                    let mut qt = [0i32; 64];
                    let need = if prec == 0 { 64 } else { 128 };
                    if p + need > seg.len() {
                        return Err("truncated DQT");
                    }
                    for (i, slot) in qt.iter_mut().enumerate() {
                        *slot = if prec == 0 {
                            i32::from(seg[p + i])
                        } else {
                            i32::from(u16::from_be_bytes([seg[p + i * 2], seg[p + i * 2 + 1]]))
                        };
                    }
                    p += need;
                    qtables[tid] = Some(qt);
                }
            }
            0xc4 => {
                let mut p = 0;
                while p < seg.len() {
                    if p + 17 > seg.len() {
                        return Err("truncated DHT");
                    }
                    let (tc, th) = (seg[p] >> 4, usize::from(seg[p] & 0x0f));
                    if tc > 1 || th > 3 {
                        return Err("invalid DHT");
                    }
                    let mut counts = [0u8; 16];
                    counts.copy_from_slice(&seg[p + 1..p + 17]);
                    p += 17;
                    let total: usize = counts.iter().map(|&c| usize::from(c)).sum();
                    if total > 256 || p + total > seg.len() {
                        return Err("invalid DHT symbols");
                    }
                    let tbl = HuffmanTable::build(&counts, &seg[p..p + total])?;
                    p += total;
                    if tc == 0 { dc_tables[th] = Some(tbl); } else { ac_tables[th] = Some(tbl); }
                }
            }
            0xdd => {
                if seg.len() != 2 {
                    return Err("invalid DRI");
                }
                restart_interval = usize::from(u16::from_be_bytes([seg[0], seg[1]]));
            }
            0xee if seg.len() >= 12 && &seg[..5] == b"Adobe" => adobe_transform = Some(seg[11]),
            0xc0 | 0xc1 => {
                let n = usize::from(seg[5]);
                let mut specs = Vec::with_capacity(n);
                for c in 0..n {
                    let (id, samp, q) = (seg[6 + c * 3], seg[7 + c * 3], usize::from(seg[8 + c * 3]));
                    let (h, v) = (usize::from(samp >> 4), usize::from(samp & 0x0f));
                    max_h = max_h.max(h);
                    max_v = max_v.max(v);
                    specs.push((id, h, v, q));
                }
                let (mx, my) = ((width as usize).div_ceil(max_h * 8), (height as usize).div_ceil(max_v * 8));
                for (id, h, v, q) in specs {
                    let (pw, ph) = (mx * h * 8, my * v * 8);
                    comps.push(FrameComponent { id, h_samp: h, v_samp: v, quant_id: q, plane_w: pw, plane: vec![128; pw * ph] });
                }
            }
            m if is_sof_marker(m) => return Err("unsupported non-baseline jpeg SOF"),
            0xda => {
                let sc = usize::from(seg[0]);
                if seg[1 + sc * 2] != 0 || seg[2 + sc * 2] != 63 || seg[3 + sc * 2] != 0 {
                    return Err("unsupported progressive/spectral SOS");
                }
                let mut scan_specs = Vec::with_capacity(sc);
                for i in 0..sc {
                    let cid = seg[1 + i * 2];
                    let sel = seg[2 + i * 2];
                    let ci = comps.iter().position(|c| c.id == cid).ok_or("unknown scan comp")?;
                    scan_specs.push((ci, usize::from(sel >> 4), usize::from(sel & 0x0f)));
                }
                let mut reader = JpegBitReader::new(bytes, offset + seg_len);
                let mut dc_pred = [0i32; 4];
                let (mcus_x, mcus_y) = if sc == 1 {
                    let c = &comps[scan_specs[0].0];
                    (
                        (width as usize * c.h_samp).div_ceil(max_h).div_ceil(8),
                        (height as usize * c.v_samp).div_ceil(max_v).div_ceil(8),
                    )
                } else {
                    ((width as usize).div_ceil(max_h * 8), (height as usize).div_ceil(max_v * 8))
                };
                let (total_mcus, mut mcu_idx, mut rst_num) = (mcus_x * mcus_y, 0usize, 0u8);
                for my in 0..mcus_y {
                    for mx in 0..mcus_x {
                        for &(ci, dc_id, ac_id) in &scan_specs {
                            let dc_t = dc_tables[dc_id].as_ref().ok_or("missing DC table")?;
                            let ac_t = ac_tables[ac_id].as_ref().ok_or("missing AC table")?;
                            let qt = qtables[comps[ci].quant_id].as_ref().ok_or("missing DQT")?;
                            let (hb, vb) = if sc == 1 { (1, 1) } else { (comps[ci].h_samp, comps[ci].v_samp) };
                            let pw = comps[ci].plane_w;
                            for bv in 0..vb {
                                for bh in 0..hb {
                                    let mut coeffs = [0i32; 64];
                                    let s = reader.decode_huffman(dc_t)?;
                                    if s > 11 {
                                        return Err("invalid DC category");
                                    }
                                    dc_pred[ci] = dc_pred[ci].wrapping_add(extend_sign(reader.read_bits(s)?, s));
                                    coeffs[0] = dc_pred[ci].wrapping_mul(qt[0]);
                                    let mut k = 1usize;
                                    while k < 64 {
                                        let rs = reader.decode_huffman(ac_t)?;
                                        let (run, size) = (usize::from(rs >> 4), rs & 0x0f);
                                        if size == 0 {
                                            if run == 0 { break; }
                                            if run == 15 { k += 16; continue; }
                                            return Err("invalid AC code");
                                        }
                                        k += run;
                                        if k >= 64 || size > 10 {
                                            return Err("AC out of bounds");
                                        }
                                        coeffs[ZIGZAG[k]] = extend_sign(reader.read_bits(size)?, size).wrapping_mul(qt[k]);
                                        k += 1;
                                    }
                                    let block = idct_8x8(&coeffs, &basis);
                                    let (bx, by) = ((mx * hb + bh) * 8, (my * vb + bv) * 8);
                                    for r in 0..8 {
                                        let dst = (by + r) * pw + bx;
                                        if dst + 8 <= comps[ci].plane.len() {
                                            comps[ci].plane[dst..dst + 8].copy_from_slice(&block[r * 8..r * 8 + 8]);
                                        }
                                    }
                                }
                            }
                        }
                        mcu_idx += 1;
                        if restart_interval > 0 && mcu_idx.is_multiple_of(restart_interval) && mcu_idx < total_mcus {
                            reader.consume_restart(0xd0 + (rst_num & 7))?;
                            rst_num = rst_num.wrapping_add(1);
                            dc_pred = [0; 4];
                        }
                    }
                }
                offset = reader.finish_scan()?;
                continue;
            }
            _ => {}
        }
        offset += seg_len;
    }

    if comps.is_empty() {
        return Err("missing jpeg frame");
    }
    let (w, h) = (width as usize, height as usize);
    let mut rgba = vec![255u8; w * h * 4];
    let sample = |c: &FrameComponent, x: usize, y: usize| c.plane[((y * c.v_samp) / max_v) * c.plane_w + ((x * c.h_samp) / max_h)];
    let ycc_to_rgb = |y: u8, cb: u8, cr: u8| -> (f32, f32, f32) {
        let (yy, cb, cr) = (f32::from(y), f32::from(cb) - 128.0, f32::from(cr) - 128.0);
        (yy + 1.402 * cr, yy - 0.344_136 * cb - 0.714_136 * cr, yy + 1.772 * cb)
    };
    for y in 0..h {
        for x in 0..w {
            let d = (y * w + x) * 4;
            match comps.len() {
                1 => {
                    let g = sample(&comps[0], x, y);
                    rgba[d..d + 4].copy_from_slice(&[g, g, g, 255]);
                }
                3 => {
                    let (s0, s1, s2) = (sample(&comps[0], x, y), sample(&comps[1], x, y), sample(&comps[2], x, y));
                    let (r, g, b) = if adobe_transform == Some(0) {
                        (s0, s1, s2)
                    } else {
                        let (rf, gf, bf) = ycc_to_rgb(s0, s1, s2);
                        (rf.round().clamp(0.0, 255.0) as u8, gf.round().clamp(0.0, 255.0) as u8, bf.round().clamp(0.0, 255.0) as u8)
                    };
                    rgba[d..d + 4].copy_from_slice(&[r, g, b, 255]);
                }
                4 => {
                    let (s0, s1, s2) = (sample(&comps[0], x, y), sample(&comps[1], x, y), sample(&comps[2], x, y));
                    let k = f32::from(sample(&comps[3], x, y)) / 255.0;
                    let (ci, mi, yi) = if adobe_transform == Some(2) {
                        let (rf, gf, bf) = ycc_to_rgb(s0, s1, s2);
                        ((255.0 - rf).clamp(0.0, 255.0), (255.0 - gf).clamp(0.0, 255.0), (255.0 - bf).clamp(0.0, 255.0))
                    } else {
                        (f32::from(s0), f32::from(s1), f32::from(s2))
                    };
                    rgba[d..d + 4].copy_from_slice(&[
                        (ci * k).round().clamp(0.0, 255.0) as u8,
                        (mi * k).round().clamp(0.0, 255.0) as u8,
                        (yi * k).round().clamp(0.0, 255.0) as u8,
                        255,
                    ]);
                }
                _ => return Err("unsupported jpeg components"),
            }
        }
    }
    Ok(apply_exif_orientation(&RgbaImage { width, height, data: rgba }, orientation))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn minimal_gray_jpeg(width: u16, height: u16, orient: Option<u16>) -> Vec<u8> {
        let mut out = vec![0xff, 0xd8];
        if let Some(o) = orient {
            let mut exif = vec![0u8; 32];
            exif[0..4].copy_from_slice(b"Exif");
            exif[6..8].copy_from_slice(b"II");
            exif[8..10].copy_from_slice(&42u16.to_le_bytes());
            exif[10..14].copy_from_slice(&8u32.to_le_bytes());
            exif[14..16].copy_from_slice(&1u16.to_le_bytes());
            exif[16..18].copy_from_slice(&0x0112u16.to_le_bytes());
            exif[18..20].copy_from_slice(&3u16.to_le_bytes());
            exif[20..24].copy_from_slice(&1u32.to_le_bytes());
            exif[24..26].copy_from_slice(&o.to_le_bytes());
            out.extend_from_slice(&[0xff, 0xe1]);
            out.extend_from_slice(&((exif.len() + 2) as u16).to_be_bytes());
            out.extend_from_slice(&exif);
        }
        out.extend_from_slice(&[0xff, 0xdb, 0x00, 0x43, 0x00]);
        out.extend_from_slice(&[1u8; 64]);
        out.extend_from_slice(&[0xff, 0xc0, 0x00, 0x0b, 0x08]);
        out.extend_from_slice(&height.to_be_bytes());
        out.extend_from_slice(&width.to_be_bytes());
        out.extend_from_slice(&[0x01, 0x01, 0x11, 0x00]);
        out.extend_from_slice(&[0xff, 0xc4, 0x00, 0x14, 0x00, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x00]);
        out.extend_from_slice(&[0xff, 0xc4, 0x00, 0x14, 0x10, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x00]);
        out.extend_from_slice(&[0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]);
        let blocks = usize::from(width).div_ceil(8) * usize::from(height).div_ceil(8);
        out.resize(out.len() + (blocks * 2).div_ceil(8), 0x00);
        out.extend_from_slice(&[0xff, 0xd9]);
        out
    }

    #[test]
    fn decodes_baseline_jpeg_and_applies_exif_rotation() {
        let img = decode_jpeg_oriented(&minimal_gray_jpeg(8, 4, Some(6))).expect("decode jpeg");
        assert_eq!((img.width, img.height), (4, 8));
        assert_eq!(&img.data[0..4], &[128, 128, 128, 255]);
    }
}
