//! Baseline JPEG(`SOF0`/`SOF1`) 디코더 지그재그 테이블·`HuffmanTable`·`JpegBitReader`·IDCT.

pub(super) const ZIGZAG: [usize; 64] = [
     0,  1,  8, 16,  9,  2,  3, 10, 17, 24, 32, 25, 18, 11,  4,  5,
    12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13,  6,  7, 14, 21, 28,
    35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51,
    58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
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

pub(super) struct JpegBitReader<'a> {
    data: &'a [u8],
    pos: usize,
    buf: u32,
    bits: u8,
    pending_marker: Option<u8>,
}

impl<'a> JpegBitReader<'a> {
    pub(super) fn new(data: &'a [u8], start: usize) -> Self {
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

    pub(super) fn read_bits(&mut self, n: u8) -> Result<u32, &'static str> {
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

    pub(super) fn decode_huffman(&mut self, table: &HuffmanTable) -> Result<u8, &'static str> {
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

    pub(super) fn consume_restart(&mut self, expected_rst: u8) -> Result<(), &'static str> {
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

    pub(super) fn finish_scan(&mut self) -> Result<usize, &'static str> {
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

pub(super) fn extend_sign(val: u32, bits: u8) -> i32 {
    if bits == 0 {
        0
    } else if val < (1u32 << (bits - 1)) {
        (val as i32) - ((1i32 << bits) - 1)
    } else {
        val as i32
    }
}

pub(super) fn build_idct_basis() -> [[f32; 8]; 8] {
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

pub(super) fn idct_8x8(coeffs: &[i32; 64], basis: &[[f32; 8]; 8]) -> [u8; 64] {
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
