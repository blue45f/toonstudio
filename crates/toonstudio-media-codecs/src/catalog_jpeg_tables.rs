//! JPEG 표준 양자화/허프만 테이블, `HuffmanTable`, `JpegBitReader`, 2D DCT 보조 모듈.

#[rustfmt::skip]
pub(super) const ZIGZAG: [usize; 64] = [
     0, 1, 8,16, 9, 2, 3,10,17,24,32,25,18,11, 4, 5,12,19,26,33,40,48,41,34,27,20,13, 6, 7,14,21,28,
    35,42,49,56,57,50,43,36,29,22,15,23,30,37,44,51,58,59,52,45,38,31,39,46,53,60,61,54,47,55,62,63,
];
#[rustfmt::skip]
pub(super) const STD_LUMA_QUANT: [u8; 64] = [
    16,11,10,16,24,40,51,61,12,12,14,19,26,58,60,55,14,13,16,24,40,57,69,56,14,17,22,29,51,87,80,62,
    18,22,37,56,68,109,103,77,24,35,55,64,81,104,113,92,49,64,78,87,103,121,120,101,72,92,95,98,112,100,103,99,
];
#[rustfmt::skip]
pub(super) const STD_CHROMA_QUANT: [u8; 64] = [
    17,18,24,47,99,99,99,99,18,21,26,66,99,99,99,99,24,26,56,99,99,99,99,99,47,66,99,99,99,99,99,99,
    99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,
];
pub(super) const STD_DC_LUMA_BITS: [u8; 16] = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
pub(super) const STD_DC_CHROMA_BITS: [u8; 16] = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
pub(super) const STD_DC_VALS: [u8; 12] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
pub(super) const STD_AC_LUMA_BITS: [u8; 16] = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
pub(super) const STD_AC_CHROMA_BITS: [u8; 16] = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
#[rustfmt::skip]
pub(super) const STD_AC_LUMA_VALS: [u8; 162] = [
    0x01,0x02,0x03,0x00,0x04,0x11,0x05,0x12,0x21,0x31,0x41,0x06,0x13,0x51,0x61,0x07,0x22,0x71,0x14,0x32,0x81,0x91,0xa1,0x08,0x23,0x42,0xb1,
    0xc1,0x15,0x52,0xd1,0xf0,0x24,0x33,0x62,0x72,0x82,0x09,0x0a,0x16,0x17,0x18,0x19,0x1a,0x25,0x26,0x27,0x28,0x29,0x2a,0x34,0x35,0x36,0x37,
    0x38,0x39,0x3a,0x43,0x44,0x45,0x46,0x47,0x48,0x49,0x4a,0x53,0x54,0x55,0x56,0x57,0x58,0x59,0x5a,0x63,0x64,0x65,0x66,0x67,0x68,0x69,0x6a,
    0x73,0x74,0x75,0x76,0x77,0x78,0x79,0x7a,0x83,0x84,0x85,0x86,0x87,0x88,0x89,0x8a,0x92,0x93,0x94,0x95,0x96,0x97,0x98,0x99,0x9a,0xa2,0xa3,
    0xa4,0xa5,0xa6,0xa7,0xa8,0xa9,0xaa,0xb2,0xb3,0xb4,0xb5,0xb6,0xb7,0xb8,0xb9,0xba,0xc2,0xc3,0xc4,0xc5,0xc6,0xc7,0xc8,0xc9,0xca,0xd2,0xd3,
    0xd4,0xd5,0xd6,0xd7,0xd8,0xd9,0xda,0xe1,0xe2,0xe3,0xe4,0xe5,0xe6,0xe7,0xe8,0xe9,0xea,0xf1,0xf2,0xf3,0xf4,0xf5,0xf6,0xf7,0xf8,0xf9,0xfa,
];
#[rustfmt::skip]
pub(super) const STD_AC_CHROMA_VALS: [u8; 162] = [
    0x00,0x01,0x02,0x03,0x11,0x04,0x05,0x21,0x31,0x06,0x12,0x41,0x51,0x07,0x61,0x71,0x13,0x22,0x32,0x81,0x08,0x14,0x42,0x91,0xa1,0xb1,0xc1,
    0x09,0x23,0x33,0x52,0xf0,0x15,0x62,0x72,0xd1,0x0a,0x16,0x24,0x34,0xe1,0x25,0xf1,0x17,0x18,0x19,0x1a,0x26,0x27,0x28,0x29,0x2a,0x35,0x36,
    0x37,0x38,0x39,0x3a,0x43,0x44,0x45,0x46,0x47,0x48,0x49,0x4a,0x53,0x54,0x55,0x56,0x57,0x58,0x59,0x5a,0x63,0x64,0x65,0x66,0x67,0x68,0x69,0x6a,
    0x73,0x74,0x75,0x76,0x77,0x78,0x79,0x7a,0x82,0x83,0x84,0x85,0x86,0x87,0x88,0x89,0x8a,0x92,0x93,0x94,0x95,0x96,0x97,0x98,0x99,0x9a,0xa2,0xa3,
    0xa4,0xa5,0xa6,0xa7,0xa8,0xa9,0xaa,0xb2,0xb3,0xb4,0xb5,0xb6,0xb7,0xb8,0xb9,0xba,0xc2,0xc3,0xc4,0xc5,0xc6,0xc7,0xc8,0xc9,0xca,0xd2,0xd3,
    0xd4,0xd5,0xd6,0xd7,0xd8,0xd9,0xda,0xe2,0xe3,0xe4,0xe5,0xe6,0xe7,0xe8,0xe9,0xea,0xf2,0xf3,0xf4,0xf5,0xf6,0xf7,0xf8,0xf9,0xfa,
];

#[derive(Clone)]
pub(super) struct HuffmanTable {
    lut: [u16; 256],
    min_code: [i32; 17],
    max_code: [i32; 17],
    val_ptr: [usize; 17],
    symbols: Vec<u8>,
}

impl HuffmanTable {
    pub(super) fn build(counts: &[u8; 16], symbols: &[u8]) -> Result<Self, &'static str> {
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

pub(super) struct JpegBitReader<'a> {
    data: &'a [u8],
    pos: usize,
    buf: u32,
    bits: u8,
    pending_marker: Option<u8>,
}

impl<'a> JpegBitReader<'a> {
    pub(super) fn new(data: &'a [u8], start: usize) -> Self { Self { data, pos: start, buf: 0, bits: 0, pending_marker: None } }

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

    pub(super) fn read_bits(&mut self, n: u8) -> Result<u32, &'static str> {
        if n == 0 { return Ok(0); }
        if self.bits < n { self.refill()?; }
        if self.bits < n { return Err("unexpected end of jpeg bitstream"); }
        self.bits -= n;
        Ok((self.buf >> self.bits) & ((1u32 << n) - 1))
    }

    pub(super) fn decode_huffman(&mut self, table: &HuffmanTable) -> Result<u8, &'static str> {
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

    pub(super) fn consume_restart(&mut self, expected_rst: u8) -> Result<(), &'static str> {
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

    pub(super) fn finish_scan(&mut self) -> usize {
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

pub(super) fn extend_sign(val: u32, bits: u8) -> i32 {
    if bits == 0 { 0 } else if val < (1u32 << (bits - 1)) { (val as i32) - ((1i32 << bits) - 1) } else { val as i32 }
}

pub(super) fn build_dct_basis() -> [[f32; 8]; 8] {
    let (mut basis, pi_16) = ([[0.0_f32; 8]; 8], std::f32::consts::PI / 16.0);
    for (u, row) in basis.iter_mut().enumerate() {
        let cu = if u == 0 { std::f32::consts::FRAC_1_SQRT_2 } else { 1.0 };
        for (x, slot) in row.iter_mut().enumerate() {
            *slot = 0.5 * cu * (((2 * x + 1) * u) as f32 * pi_16).cos();
        }
    }
    basis
}

pub(super) fn dct_2d(src: &[f32; 64], basis: &[[f32; 8]; 8], forward: bool) -> [f32; 64] {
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
