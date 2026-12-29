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
/// 최대 16 MP RGBA PNG 스캔라인(`4096×4096` / `1024×16384` Adam7 + 필터 바이트)까지 허용하는 상한.
pub const MAX_BOUNDED_DEFLATE_BYTES: usize = 64 * 1024 * 1024 + 32_768;

struct ZeroizeVecGuard<'a> {
    buf: &'a mut Vec<u8>,
    armed: bool,
}

impl<'a> ZeroizeVecGuard<'a> {
    fn new(buf: &'a mut Vec<u8>) -> Self {
        Self { buf, armed: true }
    }

    fn disarm(mut self) {
        self.armed = false;
    }
}

impl Drop for ZeroizeVecGuard<'_> {
    fn drop(&mut self) {
        if self.armed {
            self.buf.fill(0);
            std::hint::black_box(self.buf.as_slice());
            self.buf.clear();
        }
    }
}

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
    inflate_deflate_with_limit(&input[pos..input.len() - 8], MAX_DECOMPRESSED_BYTES, false)
        .map(|(out, _)| out)
}

/// 원시 RFC 1951 DEFLATE 스트림을 `max_bytes`(최대 `64 MiB + 32 KiB`) 상한 안에서 안전하게 해제한다.
pub fn inflate_deflate_bounded(input: &[u8], max_bytes: usize) -> Result<Vec<u8>, &'static str> {
    let limit = max_bytes.min(MAX_BOUNDED_DEFLATE_BYTES);
    inflate_deflate_with_limit(input, limit, false).map(|(out, _)| out)
}

/// 원시 RFC 1951 DEFLATE 스트림을 해제하고 입력 끝까지 정확히 소비됐는지 검증한다(후행 쓰레기 바이트 차단).
pub fn inflate_deflate_exact_bounded(
    input: &[u8],
    max_bytes: usize,
) -> Result<Vec<u8>, &'static str> {
    let limit = max_bytes.min(MAX_BOUNDED_DEFLATE_BYTES);
    inflate_deflate_with_limit(input, limit, true).map(|(out, _)| out)
}

fn inflate_deflate_with_limit(
    deflate_bytes: &[u8],
    max_bytes: usize,
    require_exact: bool,
) -> Result<(Vec<u8>, usize), &'static str> {
    let mut out = Vec::with_capacity(
        deflate_bytes
            .len()
            .saturating_mul(4)
            .min(1024 * 1024)
            .min(max_bytes),
    );
    let consumed = inflate_deflate_into(deflate_bytes, max_bytes, &mut out, require_exact)?;
    Ok((out, consumed))
}

fn inflate_deflate_into(
    deflate_bytes: &[u8],
    max_bytes: usize,
    out: &mut Vec<u8>,
    require_exact: bool,
) -> Result<usize, &'static str> {
    let mut reader = BitReader::new(deflate_bytes);
    let guard = ZeroizeVecGuard::new(out);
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
                if guard
                    .buf
                    .len()
                    .checked_add(len as usize)
                    .is_none_or(|n| n > max_bytes)
                {
                    return Err("deflate output exceeds bounded limit");
                }
                let raw = reader.read_aligned_bytes(len as usize)?;
                guard.buf.extend_from_slice(raw);
            }
            1 | 2 => {
                let (lit, dist) = if btype == 1 {
                    fixed_tables()?
                } else {
                    dynamic_tables(&mut reader)?
                };
                decode_huffman_block(&mut reader, &lit, &dist, guard.buf, max_bytes)?;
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
    if require_exact && consumed != deflate_bytes.len() {
        return Err("trailing deflate input bytes");
    }
    guard.disarm();
    Ok(consumed)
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
                let start = out.len() - dist;
                if dist >= len {
                    out.extend_from_within(start..start + len);
                } else if dist == 1 {
                    let byte = out[start];
                    out.resize(out.len() + len, byte);
                } else {
                    out.reserve(len);
                    let mut rem = len;
                    while rem > 0 {
                        let avail = out.len() - start;
                        let chunk = rem.min(avail);
                        out.extend_from_within(start..start + chunk);
                        rem -= chunk;
                    }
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

    #[test]
    fn bounded_limit_covers_adam7_16mp_png_scanlines() {
        assert_eq!(MAX_BOUNDED_DEFLATE_BYTES, 64 * 1024 * 1024 + 32_768);
        // Adam7 worst-case 1024x16384 RGBA = 64 MiB pixels + 30,720 pass filter bytes.
        let adam7_scanlines = 1024 * 16_384 * 4 + 2_048 * 3 + 4_096 * 2 + 8_192 * 2;
        assert!(adam7_scanlines <= MAX_BOUNDED_DEFLATE_BYTES);
    }

    #[test]
    fn back_reference_copies_handle_dist_one_overlap_and_non_overlap() {
        struct TestBits {
            out: Vec<u8>,
            buf: u32,
            bits: u8,
        }
        impl TestBits {
            fn push_lsb(&mut self, val: u32, n: u8) {
                self.buf |= val << self.bits;
                self.bits += n;
                while self.bits >= 8 {
                    self.out.push((self.buf & 0xff) as u8);
                    self.buf >>= 8;
                    self.bits -= 8;
                }
            }
            fn push_msb(&mut self, val: u32, n: u8) {
                let mut rev = 0;
                for i in 0..n {
                    if (val >> (n - 1 - i)) & 1 != 0 {
                        rev |= 1 << i;
                    }
                }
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
                let l_idx = LEN_BASE
                    .iter()
                    .rposition(|&b| usize::from(b) <= len)
                    .unwrap();
                self.lit(257 + l_idx as u16);
                self.push_lsb((len - usize::from(LEN_BASE[l_idx])) as u32, LEN_EXTRA[l_idx]);
                let d_idx = DIST_BASE
                    .iter()
                    .rposition(|&b| usize::from(b) <= dist)
                    .unwrap();
                self.push_msb(d_idx as u32, 5);
                self.push_lsb((dist - usize::from(DIST_BASE[d_idx])) as u32, DIST_EXTRA[d_idx]);
            }
            fn finish(mut self) -> Vec<u8> {
                self.lit(256);
                if self.bits > 0 {
                    self.out.push((self.buf & 0xff) as u8);
                }
                self.out
            }
        }

        // Case 1: dist == 1 (RLE repeat of 'A').
        let mut b1 = TestBits { out: Vec::new(), buf: 0, bits: 0 };
        b1.push_lsb(1, 1);
        b1.push_lsb(1, 2);
        b1.lit(u16::from(b'A'));
        b1.back_ref(200, 1);
        assert_eq!(inflate_deflate_exact_bounded(&b1.finish(), 512).unwrap(), vec![b'A'; 201]);

        // Case 2: dist < len (overlapping slice-doubling copy, dist=3, len=10).
        let mut b2 = TestBits { out: Vec::new(), buf: 0, bits: 0 };
        b2.push_lsb(1, 1);
        b2.push_lsb(1, 2);
        for ch in b"XYZ" {
            b2.lit(u16::from(*ch));
        }
        b2.back_ref(10, 3);
        let expected2 = b"XYZXYZXYZXYZX";
        assert_eq!(inflate_deflate_exact_bounded(&b2.finish(), 512).unwrap(), expected2);

        // Case 3: dist >= len (non-overlapping extend_from_within, dist=10, len=10 and dist=12, len=5).
        let mut b3 = TestBits { out: Vec::new(), buf: 0, bits: 0 };
        b3.push_lsb(1, 1);
        b3.push_lsb(1, 2);
        for ch in b"0123456789" {
            b3.lit(u16::from(*ch));
        }
        b3.back_ref(10, 10);
        b3.back_ref(5, 12);
        assert_eq!(
            inflate_deflate_exact_bounded(&b3.finish(), 512).unwrap(),
            b"0123456789012345678989012"
        );
    }

    #[test]
    fn zeroize_vec_guard_clears_output_on_mid_stream_error_and_preserves_on_ok() {
        let mut ok_buf = b"keep-me".to_vec();
        {
            let guard = ZeroizeVecGuard::new(&mut ok_buf);
            guard.disarm();
        }
        assert_eq!(ok_buf, b"keep-me");

        let mut secret_buf = b"partial-secret".to_vec();
        {
            let _guard = ZeroizeVecGuard::new(&mut secret_buf);
        }
        assert!(secret_buf.is_empty());

        // Mid-stream error after emitting literals clears `out` via ZeroizeVecGuard.
        let mut out = Vec::new();
        let gz_prefix = [
            0x01, 0x05, 0x00, 0xfa, 0xff, b'h', b'e', b'l', b'l', b'o', // stored block (BFINAL=1, len=5)
        ];
        // Truncate stored block payload mid-stream (only 3 bytes available instead of 5).
        assert!(inflate_deflate_into(&gz_prefix[..8], 64, &mut out, false).is_err());
        assert!(out.is_empty());
        // Over-limit stored block after an earlier valid block clears earlier emitted bytes.
        let two_blocks = [
            0x00, 0x03, 0x00, 0xfc, 0xff, b'a', b'b', b'c', // BFINAL=0, len=3
            0x01, 0x05, 0x00, 0xfa, 0xff, b'1', b'2', b'3', b'4', b'5', // BFINAL=1, len=5
        ];
        assert!(inflate_deflate_into(&two_blocks, 4, &mut out, false).is_err());
        assert!(out.is_empty());
        // Trailing bytes rejected under require_exact=true still clear emitted output.
        let mut with_trailing = gz_prefix.to_vec();
        with_trailing.extend_from_slice(&[0xde, 0xad]);
        assert!(inflate_deflate_into(&with_trailing, 64, &mut out, true).is_err());
        assert!(out.is_empty());
    }
}
