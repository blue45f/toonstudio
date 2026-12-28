#![forbid(unsafe_code)]
//! 순수 안전 Rust RFC 1952 (gzip) / RFC 1951 (DEFLATE) 압축 해제기.

const LEN_BASE: [u16; 29] = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
    163, 195, 227, 258,
];
const LEN_EXTRA: [u8; 29] = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DIST_BASE: [u16; 30] = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
    2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA: [u8; 30] = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13,
    13,
];
const CL_ORDER: [usize; 19] = [
    16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
];

struct BitReader<'a> {
    data: &'a [u8],
    pos: usize,
    buf: u64,
    bits: u8,
}

impl<'a> BitReader<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self {
            data,
            pos: 0,
            buf: 0,
            bits: 0,
        }
    }

    fn ensure(&mut self, n: u8) -> Result<(), &'static str> {
        while self.bits < n {
            if self.pos >= self.data.len() {
                return Err("unexpected end of deflate stream");
            }
            self.buf |= u64::from(self.data[self.pos]) << self.bits;
            self.pos += 1;
            self.bits += 8;
        }
        Ok(())
    }

    fn read_bits(&mut self, n: u8) -> Result<u32, &'static str> {
        if n == 0 {
            return Ok(0);
        }
        self.ensure(n)?;
        let val = (self.buf & ((1_u64 << n) - 1)) as u32;
        self.buf >>= n;
        self.bits -= n;
        Ok(val)
    }

    fn align_byte(&mut self) {
        let drop = self.bits % 8;
        self.buf >>= drop;
        self.bits -= drop;
    }

    fn read_aligned_bytes(&mut self, n: usize) -> Result<&'a [u8], &'static str> {
        self.align_byte();
        let buffered_bytes = (self.bits / 8) as usize;
        self.pos -= buffered_bytes;
        self.buf = 0;
        self.bits = 0;
        if self.pos + n > self.data.len() {
            return Err("unexpected end of stored block");
        }
        let slice = &self.data[self.pos..self.pos + n];
        self.pos += n;
        Ok(slice)
    }
}
const LUT_BITS: u8 = 10;
const LUT_SIZE: usize = 1 << LUT_BITS;

struct HuffmanTable {
    lut: Vec<u32>, // (symbol << 5) | len, or 0 if > LUT_BITS / invalid
    counts: [u16; 16],
    symbols: Vec<u16>,
    max_bits: u8,
}

impl HuffmanTable {
    fn build(lengths: &[u8]) -> Result<Self, &'static str> {
        let mut counts = [0_u16; 16];
        let mut max_bits = 0_u8;
        for &len in lengths {
            if len > 15 {
                return Err("huffman code length > 15");
            }
            if len > 0 {
                counts[len as usize] += 1;
                max_bits = max_bits.max(len);
            }
        }
        let mut offsets = [0_u16; 16];
        let mut total = 0_u16;
        for bits in 1..=15 {
            offsets[bits] = total;
            total += counts[bits];
        }
        let mut symbols = vec![0_u16; total as usize];
        for (sym, &len) in lengths.iter().enumerate() {
            if len > 0 {
                let idx = offsets[len as usize] as usize;
                offsets[len as usize] += 1;
                symbols[idx] = sym as u16;
            }
        }

        let mut lut = vec![0_u32; LUT_SIZE];
        let mut code = 0_u32;
        let mut sym_idx = 0_usize;
        for bits in 1..=LUT_BITS.min(max_bits) {
            code <<= 1;
            let count = counts[bits as usize] as usize;
            for _ in 0..count {
                let sym = symbols[sym_idx];
                sym_idx += 1;
                let rev = reverse_bits(code, bits);
                let step = 1_usize << bits;
                let entry = (u32::from(sym) << 5) | u32::from(bits);
                let mut idx = rev as usize;
                while idx < LUT_SIZE {
                    lut[idx] = entry;
                    idx += step;
                }
                code += 1;
            }
        }
        Ok(Self {
            lut,
            counts,
            symbols,
            max_bits,
        })
    }
}
fn reverse_bits(mut code: u32, bits: u8) -> u32 {
    let mut out = 0_u32;
    for _ in 0..bits {
        out = (out << 1) | (code & 1);
        code >>= 1;
    }
    out
}

impl HuffmanTable {
    fn decode(&self, reader: &mut BitReader<'_>) -> Result<u16, &'static str> {
        if self.max_bits == 0 {
            return Err("empty huffman table");
        }
        let _ = reader.ensure(self.max_bits.min(LUT_BITS));
        let peek = (reader.buf & ((LUT_SIZE - 1) as u64)) as usize;
        let lut_entry = self.lut[peek];
        if lut_entry != 0 {
            let len = (lut_entry & 0x1f) as u8;
            if reader.bits >= len {
                reader.buf >>= len;
                reader.bits -= len;
                return Ok((lut_entry >> 5) as u16);
            }
        }
        let mut code = 0_i32;
        let mut first = 0_i32;
        let mut index = 0_i32;
        for len in 1..=15 {
            code |= reader.read_bits(1)? as i32;
            let count = self.counts[len] as i32;
            if let Some(offset) = code.checked_sub(first) {
                if offset >= 0 && offset < count {
                    let sym_idx = index
                        .checked_add(offset)
                        .and_then(|v| usize::try_from(v).ok())
                        .ok_or("invalid huffman symbol index")?;
                    return self
                        .symbols
                        .get(sym_idx)
                        .copied()
                        .ok_or("invalid huffman symbol");
                }
            }
            index += count;
            first = (first + count) << 1;
            code <<= 1;
        }
        Err("invalid huffman symbol")
    }
}
fn fixed_tables() -> Result<(HuffmanTable, HuffmanTable), &'static str> {
    let mut lit_len = [0_u8; 288];
    lit_len[0..144].fill(8);
    lit_len[144..256].fill(9);
    lit_len[256..280].fill(7);
    lit_len[280..288].fill(8);
    let dist = [5_u8; 32];
    Ok((HuffmanTable::build(&lit_len)?, HuffmanTable::build(&dist)?))
}

fn dynamic_tables(
    reader: &mut BitReader<'_>,
) -> Result<(HuffmanTable, HuffmanTable), &'static str> {
    let hlit = reader.read_bits(5)? as usize + 257;
    let hdist = reader.read_bits(5)? as usize + 1;
    let hclen = reader.read_bits(4)? as usize + 4;
    let mut cl_lens = [0_u8; 19];
    for i in 0..hclen {
        cl_lens[CL_ORDER[i]] = reader.read_bits(3)? as u8;
    }
    let cl_table = HuffmanTable::build(&cl_lens)?;
    let total = hlit + hdist;
    let mut lens = Vec::with_capacity(total);
    while lens.len() < total {
        let sym = cl_table.decode(reader)?;
        match sym {
            0..=15 => lens.push(sym as u8),
            16 => {
                let prev = *lens.last().ok_or("invalid repeat code 16")?;
                let rep = reader.read_bits(2)? as usize + 3;
                lens.resize((lens.len() + rep).min(total), prev);
            }
            17 => {
                let rep = reader.read_bits(3)? as usize + 3;
                lens.resize((lens.len() + rep).min(total), 0);
            }
            18 => {
                let rep = reader.read_bits(7)? as usize + 11;
                lens.resize((lens.len() + rep).min(total), 0);
            }
            _ => return Err("invalid code length symbol"),
        }
    }
    Ok((
        HuffmanTable::build(&lens[..hlit])?,
        HuffmanTable::build(&lens[hlit..])?,
    ))
}
const MAX_DECOMPRESSED_BYTES: usize = 64 * 1024 * 1024;
/// 최대 16 MP RGBA PNG 스캔라인(`4096×4096` / `1024×16384` + 필터 바이트)까지 허용하는 상한.
pub const MAX_BOUNDED_DEFLATE_BYTES: usize = 64 * 1024 * 1024 + 16_384;

pub fn inflate_gzip(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    if input.len() < 18 || input[0] != 0x1f || input[1] != 0x8b || input[2] != 0x08 {
        return Err("not a valid gzip stream");
    }
    let flags = input[3];
    let mut pos = 10_usize;
    if flags & 0x04 != 0 {
        let xlen = u16::from_le_bytes([
            *input.get(pos).ok_or("bad fextra")?,
            *input.get(pos + 1).ok_or("bad fextra")?,
        ]) as usize;
        pos = pos.checked_add(2 + xlen).ok_or("bad fextra")?;
    }
    for flag in [0x08_u8, 0x10_u8] {
        if flags & flag != 0 {
            while *input.get(pos).ok_or("unterminated gzip header string")? != 0 {
                pos += 1;
            }
            pos += 1;
        }
    }
    if flags & 0x02 != 0 {
        pos = pos.checked_add(2).ok_or("bad fhcrc")?;
    }
    if pos.checked_add(8).is_none_or(|end| end > input.len()) {
        return Err("truncated gzip stream");
    }
    inflate_deflate_with_limit(&input[pos..input.len() - 8], MAX_DECOMPRESSED_BYTES)
        .map(|(out, _)| out)
}

/// 원시 RFC 1951 DEFLATE 스트림을 `max_bytes`(최대 `64 MiB + 16 KiB`) 상한 안에서 안전하게 해제한다.
pub fn inflate_deflate_bounded(input: &[u8], max_bytes: usize) -> Result<Vec<u8>, &'static str> {
    let limit = max_bytes.min(MAX_BOUNDED_DEFLATE_BYTES);
    inflate_deflate_with_limit(input, limit).map(|(out, _)| out)
}

/// 원시 RFC 1951 DEFLATE 스트림을 해제하고 입력 끝까지 정확히 소비됐는지 검증한다(후행 쓰레기 바이트 차단).
pub fn inflate_deflate_exact_bounded(
    input: &[u8],
    max_bytes: usize,
) -> Result<Vec<u8>, &'static str> {
    let limit = max_bytes.min(MAX_BOUNDED_DEFLATE_BYTES);
    let (out, consumed) = inflate_deflate_with_limit(input, limit)?;
    if consumed != input.len() {
        return Err("trailing deflate input bytes");
    }
    Ok(out)
}

fn inflate_deflate_with_limit(
    deflate_bytes: &[u8],
    max_bytes: usize,
) -> Result<(Vec<u8>, usize), &'static str> {
    let mut reader = BitReader::new(deflate_bytes);
    let mut out = Vec::with_capacity(
        deflate_bytes
            .len()
            .saturating_mul(4)
            .min(1024 * 1024)
            .min(max_bytes),
    );
    loop {
        let bfinal = reader.read_bits(1)?;
        let btype = reader.read_bits(2)?;
        match btype {
            0 => {
                let hdr = reader.read_aligned_bytes(4)?;
                let len = u16::from_le_bytes([hdr[0], hdr[1]]);
                let nlen = u16::from_le_bytes([hdr[2], hdr[3]]);
                if len != !nlen {
                    return Err("invalid stored block length");
                }
                if out
                    .len()
                    .checked_add(len as usize)
                    .is_none_or(|n| n > max_bytes)
                {
                    return Err("deflate output exceeds bounded limit");
                }
                let raw = reader.read_aligned_bytes(len as usize)?;
                out.extend_from_slice(raw);
            }
            1 | 2 => {
                let (lit, dist) = if btype == 1 {
                    fixed_tables()?
                } else {
                    dynamic_tables(&mut reader)?
                };
                decode_huffman_block(&mut reader, &lit, &dist, &mut out, max_bytes)?;
            }
            _ => return Err("reserved deflate block type"),
        }
        if bfinal == 1 {
            break;
        }
    }
    reader.align_byte();
    let buffered_bytes = (reader.bits / 8) as usize;
    let consumed = reader.pos.saturating_sub(buffered_bytes);
    Ok((out, consumed))
}
fn decode_huffman_block(
    reader: &mut BitReader<'_>,
    lit_table: &HuffmanTable,
    dist_table: &HuffmanTable,
    out: &mut Vec<u8>,
    max_bytes: usize,
) -> Result<(), &'static str> {
    loop {
        let sym = lit_table.decode(reader)?;
        match sym {
            0..=255 => {
                if out.len() >= max_bytes {
                    return Err("deflate output exceeds bounded limit");
                }
                out.push(sym as u8);
            }
            256 => return Ok(()),
            257..=285 => {
                let l_idx = (sym - 257) as usize;
                let len = LEN_BASE[l_idx] as usize + reader.read_bits(LEN_EXTRA[l_idx])? as usize;
                let d_sym = dist_table.decode(reader)? as usize;
                if d_sym >= DIST_BASE.len() {
                    return Err("invalid distance symbol");
                }
                let dist =
                    DIST_BASE[d_sym] as usize + reader.read_bits(DIST_EXTRA[d_sym])? as usize;
                if dist == 0 || dist > out.len() {
                    return Err("invalid back-reference distance");
                }
                if out.len().checked_add(len).is_none_or(|n| n > max_bytes) {
                    return Err("deflate output exceeds bounded limit");
                }
                for _ in 0..len {
                    let b = out[out.len() - dist];
                    out.push(b);
                }
            }
            _ => return Err("invalid literal/length symbol"),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inflates_standard_gzip_fixture() {
        // gzip of b"toonstudio-core-api-ok\n"
        let gz: [u8; 43] = [
            0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02, 0x03, 0x2b, 0xc9, 0xcf, 0xcf,
            0x2b, 0x2e, 0x29, 0x4d, 0xc9, 0xcc, 0xd7, 0x4d, 0xce, 0x2f, 0x4a, 0xd5, 0x4d, 0x2c,
            0xc8, 0xd4, 0xcd, 0xcf, 0xe6, 0x02, 0x00, 0x81, 0x3f, 0xd8, 0x3b, 0x17, 0x00, 0x00,
            0x00,
        ];
        let out = inflate_gzip(&gz).unwrap();
        assert_eq!(out, b"toonstudio-core-api-ok\n");
        let deflate = &gz[10..gz.len() - 8];
        assert_eq!(
            inflate_deflate_bounded(deflate, 64).unwrap(),
            b"toonstudio-core-api-ok\n"
        );
        assert!(inflate_deflate_bounded(deflate, 8).is_err());
    }
}
