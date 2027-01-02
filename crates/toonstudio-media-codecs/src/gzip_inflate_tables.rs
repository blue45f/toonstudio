//! RFC 1952 (gzip) / RFC 1951 (DEFLATE) 상수 테이블·slicing-by-8 CRC32·`BitReader`·`HuffmanTable`.

use std::io::{self, Read};

pub(super) const LEN_BASE: [u16; 29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
pub(super) const LEN_EXTRA: [u8; 29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
pub(super) const DIST_BASE: [u16; 30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
pub(super) const DIST_EXTRA: [u8; 30] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CL_ORDER: [usize; 19] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const MAX_HLIT_CODES: usize = 288;
const MAX_HDIST_CODES: usize = 32;
pub(super) const MAX_DYNAMIC_CODE_LENGTHS: usize = MAX_HLIT_CODES + MAX_HDIST_CODES;
pub(super) const WINDOW_SIZE: usize = 32_768;
const INPUT_BUF_SIZE: usize = 8_192;
const LUT_BITS: u8 = 10;
const LUT_SIZE: usize = 1 << LUT_BITS;
pub(super) const MAX_DECOMPRESSED_BYTES: usize = 64 * 1024 * 1024;
/// 최대 16 MP RGBA PNG 스캔라인(`4096×4096` / `1024×16384` Adam7 + 필터 바이트)까지 허용하는 상한.
pub const MAX_BOUNDED_DEFLATE_BYTES: usize = 64 * 1024 * 1024 + 32_768;

// `static` keeps the 8 KiB LUT in `.rodata` instead of materializing a stack copy per call in debug builds.
pub(super) static CRC32_TABLES: [[u32; 256]; 8] = {
    let (mut tables, mut i) = ([[0_u32; 256]; 8], 0);
    while i < 256 {
        let (mut c, mut j) = (i as u32, 0);
        while j < 8 { c = if c & 1 != 0 { 0xedb8_8320 ^ (c >> 1) } else { c >> 1 }; j += 1; }
        tables[0][i] = c;
        i += 1;
    }
    let mut t = 1;
    while t < 8 {
        let mut idx = 0;
        while idx < 256 {
            let prev = tables[t - 1][idx];
            tables[t][idx] = (prev >> 8) ^ tables[0][(prev & 0xff) as usize];
            idx += 1;
        }
        t += 1;
    }
    tables
};

/// IEEE 802.3 CRC32 (slicing-by-8, 8 KiB const LUT).
pub(super) fn crc32_update(mut crc: u32, data: &[u8]) -> u32 {
    let (chunks, rem) = data.as_chunks::<8>();
    for chunk in chunks {
        let lo = u32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]) ^ crc;
        let hi = u32::from_le_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]);
        crc = CRC32_TABLES[7][(lo & 0xff) as usize]
            ^ CRC32_TABLES[6][((lo >> 8) & 0xff) as usize]
            ^ CRC32_TABLES[5][((lo >> 16) & 0xff) as usize]
            ^ CRC32_TABLES[4][(lo >> 24) as usize]
            ^ CRC32_TABLES[3][(hi & 0xff) as usize]
            ^ CRC32_TABLES[2][((hi >> 8) & 0xff) as usize]
            ^ CRC32_TABLES[1][((hi >> 16) & 0xff) as usize]
            ^ CRC32_TABLES[0][(hi >> 24) as usize];
    }
    for &b in rem {
        crc = CRC32_TABLES[0][((crc ^ u32::from(b)) & 0xff) as usize] ^ (crc >> 8);
    }
    crc
}

/// IEEE 802.3 CRC32 체크섬을 계산한다 (slicing-by-8).
pub fn crc32_ieee(data: &[u8]) -> u32 {
    !crc32_update(!0, data)
}

pub(super) struct BitReader<R> {
    inner: R,
    input: Box<[u8; INPUT_BUF_SIZE]>,
    pos: usize,
    len: usize,
    buf: u64,
    bits: u8,
    total_read: usize,
}

impl<R: Read> BitReader<R> {
    pub(super) fn new(inner: R) -> Self {
        Self { inner, input: Box::new([0_u8; INPUT_BUF_SIZE]), pos: 0, len: 0, buf: 0, bits: 0, total_read: 0 }
    }
    #[cold]
    #[inline(never)]
    fn refill_input(&mut self) -> Result<bool, &'static str> {
        loop {
            match self.inner.read(&mut self.input[..]) {
                Ok(0) => { self.pos = 0; self.len = 0; return Ok(false); }
                Ok(n) => { self.pos = 0; self.len = n; self.total_read = self.total_read.saturating_add(n); return Ok(true); }
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(_) => return Err("gzip input read error"),
            }
        }
    }
    #[inline]
    pub(super) fn next_byte(&mut self) -> Result<Option<u8>, &'static str> {
        if self.pos >= self.len && !self.refill_input()? { return Ok(None); }
        let b = self.input[self.pos];
        self.pos += 1;
        Ok(Some(b))
    }
    #[inline]
    fn ensure(&mut self, n: u8) -> Result<(), &'static str> {
        if self.bits <= 32 && self.len - self.pos >= 4 {
            let p = self.pos;
            let word = u32::from_le_bytes([self.input[p], self.input[p + 1], self.input[p + 2], self.input[p + 3]]);
            self.buf |= u64::from(word) << self.bits;
            self.pos = p + 4;
            self.bits += 32;
            if self.bits >= n { return Ok(()); }
        }
        while self.bits < n {
            let b = self.next_byte()?.ok_or("unexpected end of deflate stream")?;
            self.buf |= u64::from(b) << self.bits;
            self.bits += 8;
        }
        Ok(())
    }
    #[inline]
    pub(super) fn read_bits(&mut self, n: u8) -> Result<u32, &'static str> {
        if n == 0 { return Ok(0); }
        self.ensure(n)?;
        let val = (self.buf & ((1_u64 << n) - 1)) as u32;
        self.buf >>= n;
        self.bits -= n;
        Ok(val)
    }
    #[inline]
    pub(super) fn align_byte(&mut self) {
        let drop = self.bits % 8;
        self.buf >>= drop;
        self.bits -= drop;
    }
    pub(super) fn read_aligned_into(&mut self, dst: &mut [u8], eof_err: &'static str) -> Result<(), &'static str> {
        self.align_byte();
        let mut copied = 0_usize;
        while copied < dst.len() && self.bits >= 8 {
            dst[copied] = (self.buf & 0xff) as u8;
            self.buf >>= 8;
            self.bits -= 8;
            copied += 1;
        }
        while copied < dst.len() {
            if self.pos >= self.len && !self.refill_input()? { return Err(eof_err); }
            let take = (dst.len() - copied).min(self.len - self.pos);
            dst[copied..copied + take].copy_from_slice(&self.input[self.pos..self.pos + take]);
            self.pos += take;
            copied += take;
        }
        Ok(())
    }
    pub(super) fn bytes_consumed(&self) -> usize {
        self.total_read.saturating_sub((self.len - self.pos) + (self.bits / 8) as usize)
    }
}

pub(super) struct HuffmanTable {
    lut: Vec<u32>,
    #[cfg(test)]
    pub(super) counts: [u16; 16],
    #[cfg(not(test))]
    counts: [u16; 16],
    symbols: Vec<u16>,
    max_bits: u8,
}

impl HuffmanTable {
    pub(super) fn build(lengths: &[u8]) -> Result<Self, &'static str> {
        let (mut counts, mut max_bits) = ([0_u16; 16], 0_u8);
        for &len in lengths {
            if len > 15 { return Err("huffman code length > 15"); }
            if len > 0 { counts[len as usize] += 1; max_bits = max_bits.max(len); }
        }
        let (mut offsets, mut total) = ([0_u16; 16], 0_u16);
        for bits in 1..=15 { offsets[bits] = total; total += counts[bits]; }
        if lengths.len() > MAX_HLIT_CODES || usize::from(total) > MAX_HLIT_CODES { return Err("huffman symbol count exceeds limit"); }
        let mut symbols = vec![0_u16; total as usize];
        for (sym, &len) in lengths.iter().enumerate() {
            if len > 0 {
                let idx = offsets[len as usize] as usize;
                offsets[len as usize] += 1;
                symbols[idx] = sym as u16;
            }
        }
        let (mut lut, mut code, mut sym_idx) = (vec![0_u32; LUT_SIZE], 0_u32, 0_usize);
        for bits in 1..=LUT_BITS.min(max_bits) {
            code <<= 1;
            for _ in 0..counts[bits as usize] {
                let entry = (u32::from(symbols[sym_idx]) << 5) | u32::from(bits);
                sym_idx += 1;
                let (step, mut idx) = (1_usize << bits, reverse_bits(code, bits) as usize);
                while idx < LUT_SIZE { lut[idx] = entry; idx += step; }
                code += 1;
            }
        }
        Ok(Self { lut, counts, symbols, max_bits })
    }
    #[inline]
    pub(super) fn decode<R: Read>(&self, reader: &mut BitReader<R>) -> Result<u16, &'static str> {
        if self.max_bits == 0 { return Err("empty huffman table"); }
        let _ = reader.ensure(self.max_bits.min(LUT_BITS));
        let entry = self.lut[(reader.buf & ((LUT_SIZE - 1) as u64)) as usize];
        if entry != 0 {
            let len = (entry & 0x1f) as u8;
            if reader.bits >= len { reader.buf >>= len; reader.bits -= len; return Ok((entry >> 5) as u16); }
        }
        let (mut code, mut first, mut index) = (0_i32, 0_i32, 0_i32);
        for len in 1..=15 {
            code |= reader.read_bits(1)? as i32;
            let count = self.counts[len] as i32;
            if let Some(offset) = code.checked_sub(first) {
                if offset >= 0 && offset < count {
                    let sym_idx = index.checked_add(offset).and_then(|v| usize::try_from(v).ok()).ok_or("invalid huffman symbol index")?;
                    return self.symbols.get(sym_idx).copied().ok_or("invalid huffman symbol");
                }
            }
            index += count; first = (first + count) << 1; code <<= 1;
        }
        Err("invalid huffman symbol")
    }
}

fn reverse_bits(mut code: u32, bits: u8) -> u32 {
    let mut out = 0_u32;
    for _ in 0..bits { out = (out << 1) | (code & 1); code >>= 1; }
    out
}

pub(super) fn fixed_tables() -> Result<(HuffmanTable, HuffmanTable), &'static str> {
    let mut lit_len = [0_u8; 288];
    lit_len[0..144].fill(8); lit_len[144..256].fill(9); lit_len[256..280].fill(7); lit_len[280..288].fill(8);
    Ok((HuffmanTable::build(&lit_len)?, HuffmanTable::build(&[5_u8; 32])?))
}

pub(super) fn dynamic_tables<R: Read>(reader: &mut BitReader<R>) -> Result<(HuffmanTable, HuffmanTable), &'static str> {
    let (hlit, hdist, hclen) = (reader.read_bits(5)? as usize + 257, reader.read_bits(5)? as usize + 1, reader.read_bits(4)? as usize + 4);
    let total = hlit + hdist;
    if hlit > MAX_HLIT_CODES || hdist > MAX_HDIST_CODES || hclen > CL_ORDER.len() || total > MAX_DYNAMIC_CODE_LENGTHS {
        return Err("invalid dynamic huffman header");
    }
    let mut cl_lens = [0_u8; 19];
    for i in 0..hclen { cl_lens[CL_ORDER[i]] = reader.read_bits(3)? as u8; }
    let cl_table = HuffmanTable::build(&cl_lens)?;
    let (mut lens, mut len_count) = ([0_u8; MAX_DYNAMIC_CODE_LENGTHS], 0_usize);
    while len_count < total {
        let (fill, rep) = match cl_table.decode(reader)? {
            sym @ 0..=15 => (sym as u8, 1_usize),
            16 => {
                if len_count == 0 { return Err("invalid repeat code 16"); }
                (lens[len_count - 1], reader.read_bits(2)? as usize + 3)
            }
            17 => (0, reader.read_bits(3)? as usize + 3),
            18 => (0, reader.read_bits(7)? as usize + 11),
            _ => return Err("invalid code length symbol"),
        };
        let end = len_count.checked_add(rep).map_or(total, |n| n.min(total));
        lens[len_count..end].fill(fill);
        len_count = end;
    }
    Ok((HuffmanTable::build(&lens[..hlit])?, HuffmanTable::build(&lens[hlit..total])?))
}
