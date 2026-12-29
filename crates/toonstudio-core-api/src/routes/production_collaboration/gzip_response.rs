#![forbid(unsafe_code)]
//! 순수 안전 Rust RFC 1952 Gzip + RFC 1951 Fixed-Huffman LZ77 응답 압축기(`GET >= 1024 B`).

use bytes::Bytes;
use serde_json::Value;
use std::cell::RefCell;
use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use crate::http_types::{HttpMethod, HttpRequest, HttpResponse, ResponseBody};

pub const MIN_GZIP_BYTES: usize = 1024;
const LZ77_HASH_SIZE: usize = 1 << 14;
const LZ77_HASH_MASK: usize = LZ77_HASH_SIZE - 1;

struct Lz77Scratch {
    gen: u32,
    head: Vec<u64>,
}

impl Lz77Scratch {
    fn new() -> Self {
        Self {
            gen: 0,
            head: vec![0_u64; LZ77_HASH_SIZE],
        }
    }

    #[inline]
    fn next_generation(&mut self) -> u64 {
        if self.gen == u32::MAX {
            self.head.fill(0);
            self.gen = 1;
        } else {
            self.gen += 1;
        }
        u64::from(self.gen) << 32
    }
}

thread_local! {
    // 워커 스레드별 세대 태그 LZ77 해시 테이블을 재사용해 응답당 64 KiB memset과 힙 할당을 제거한다.
    static LZ77_HEAD_SCRATCH: RefCell<Lz77Scratch> =
        RefCell::new(Lz77Scratch::new());
}

#[inline]
fn match_len_u64(a: &[u8], b: &[u8]) -> usize {
    let limit = a.len().min(b.len());
    let mut l = 0usize;
    for (ca, cb) in a[..limit]
        .as_chunks::<8>()
        .0
        .iter()
        .zip(b[..limit].as_chunks::<8>().0.iter())
    {
        let va = u64::from_ne_bytes(*ca);
        let vb = u64::from_ne_bytes(*cb);
        if va != vb {
            let diff = va ^ vb;
            #[cfg(target_endian = "little")]
            let common = (diff.trailing_zeros() / 8) as usize;
            #[cfg(target_endian = "big")]
            let common = (diff.leading_zeros() / 8) as usize;
            return l + common;
        }
        l += 8;
    }
    while l < limit && a[l] == b[l] {
        l += 1;
    }
    l
}

/// `Accept-Encoding` 헤더의 `q`-가중치를 파싱해 클라이언트가 `gzip`을 수락하는지 판정한다.
pub fn accepts_gzip(req: &HttpRequest) -> bool {
    let mut gzip_q: Option<f32> = None;
    let mut star_q: Option<f32> = None;
    for (k, v) in &req.headers {
        if !k.eq_ignore_ascii_case("accept-encoding") {
            continue;
        }
        for part in v.split(',') {
            let mut segs = part.split(';');
            let coding = segs.next().unwrap_or("").trim().to_ascii_lowercase();
            if coding.is_empty() {
                continue;
            }
            let mut q = 1.0_f32;
            for param in segs {
                let trimmed = param.trim();
                if let Some(raw_q) = trimmed.strip_prefix("q=").or_else(|| trimmed.strip_prefix("Q=")) {
                    if let Ok(parsed) = raw_q.trim().parse::<f32>() {
                        if parsed.is_finite() && (0.0..=1.0).contains(&parsed) {
                            q = parsed;
                        } else {
                            q = 0.0;
                        }
                    } else {
                        q = 0.0;
                    }
                }
            }
            if coding == "gzip" || coding == "x-gzip" {
                gzip_q = Some(q);
            } else if coding == "*" {
                star_q = Some(q);
            }
        }
    }
    gzip_q.or(star_q).unwrap_or(0.0) > 0.0
}

struct BitWriter {
    out: Vec<u8>,
    bit_buf: u32,
    bit_count: u8,
}

impl BitWriter {
    fn new(cap: usize) -> Self {
        Self {
            out: Vec::with_capacity(cap),
            bit_buf: 0,
            bit_count: 0,
        }
    }

    fn write_bits(&mut self, value: u32, count: u8) {
        self.bit_buf |= value << self.bit_count;
        self.bit_count += count;
        while self.bit_count >= 8 {
            self.out.push((self.bit_buf & 0xff) as u8);
            self.bit_buf >>= 8;
            self.bit_count -= 8;
        }
    }

    fn write_bits_msb(&mut self, value: u32, count: u8) {
        let mut rev = 0_u32;
        for i in 0..count {
            if (value >> (count - 1 - i)) & 1 != 0 {
                rev |= 1 << i;
            }
        }
        self.write_bits(rev, count);
    }

    fn write_fixed_lit(&mut self, sym: u16) {
        match sym {
            0..=143 => self.write_bits_msb(0x30 + u32::from(sym), 8),
            144..=255 => self.write_bits_msb(0x190 + u32::from(sym - 144), 9),
            256..=279 => self.write_bits_msb(u32::from(sym - 256), 7),
            280..=287 => self.write_bits_msb(0xc0 + u32::from(sym - 280), 8),
            _ => {}
        }
    }

    fn finish(mut self) -> Vec<u8> {
        if self.bit_count > 0 {
            self.out.push((self.bit_buf & 0xff) as u8);
        }
        self.out
    }
}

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

fn encode_length_symbol(len: usize) -> (u16, u32, u8) {
    let l = len as u16;
    for i in (0..29).rev() {
        if l >= LEN_BASE[i] {
            return (257 + i as u16, u32::from(l - LEN_BASE[i]), LEN_EXTRA[i]);
        }
    }
    (257, 0, 0)
}

fn encode_dist_symbol(dist: usize) -> (u16, u32, u8) {
    let d = dist as u16;
    for i in (0..30).rev() {
        if d >= DIST_BASE[i] {
            return (i as u16, u32::from(d - DIST_BASE[i]), DIST_EXTRA[i]);
        }
    }
    (0, 0, 0)
}

/// 순수 Rust RFC 1951 Fixed-Huffman LZ77 압축 블록을 생성한다(zlib/gzip 공용).
pub fn deflate_fixed_huffman(input: &[u8]) -> Vec<u8> {
    let mut bw = BitWriter::new(input.len() / 2 + 16);
    bw.write_bits(1, 1); // BFINAL = 1
    bw.write_bits(1, 2); // BTYPE = 01 (Fixed Huffman)

    LZ77_HEAD_SCRATCH.with_borrow_mut(|scratch| {
        let gen_tag = scratch.next_generation();
        let head = &mut scratch.head;
        let mut pos = 0usize;
        let n = input.len();
        while pos < n {
            let mut best_len = 0usize;
            let mut best_dist = 0usize;
            if pos + 3 <= n && pos < u32::MAX as usize {
                let h = ((usize::from(input[pos]) << 10)
                    ^ (usize::from(input[pos + 1]) << 5)
                    ^ usize::from(input[pos + 2]))
                    & LZ77_HASH_MASK;
                let prev = head[h];
                head[h] = gen_tag | (pos as u64);
                if (prev & 0xffff_ffff_0000_0000) == gen_tag {
                    let p = (prev & 0xffff_ffff) as usize;
                    let dist = pos - p;
                    if (1..=32_768).contains(&dist) {
                        let max_l = (n - pos).min(258);
                        let l = match_len_u64(&input[p..p + max_l], &input[pos..pos + max_l]);
                        if l >= 3 {
                            best_len = l;
                            best_dist = dist;
                        }
                    }
                }
            }
            if best_len >= 3 {
                let (lsym, lextra, lbits) = encode_length_symbol(best_len);
                bw.write_fixed_lit(lsym);
                if lbits > 0 {
                    bw.write_bits(lextra, lbits);
                }
                let (dsym, dextra, dbits) = encode_dist_symbol(best_dist);
                bw.write_bits_msb(u32::from(dsym), 5);
                if dbits > 0 {
                    bw.write_bits(dextra, dbits);
                }
                let end = (pos + best_len).min(n).min(u32::MAX as usize);
                for k in (pos + 1)..end {
                    if k + 3 <= n {
                        let h = ((usize::from(input[k]) << 10)
                            ^ (usize::from(input[k + 1]) << 5)
                            ^ usize::from(input[k + 2]))
                            & LZ77_HASH_MASK;
                        head[h] = gen_tag | (k as u64);
                    }
                }
                pos += best_len;
            } else {
                bw.write_fixed_lit(u16::from(input[pos]));
                pos += 1;
            }
        }
    });
    bw.write_fixed_lit(256); // End-of-block
    bw.finish()
}

/// 순수 Rust RFC 1952 Gzip 바이트 스트림을 생성한다.
pub fn gzip_compress(input: &[u8]) -> Vec<u8> {
    let deflated = deflate_fixed_huffman(input);
    let mut out = Vec::with_capacity(18 + deflated.len());
    out.extend_from_slice(&[0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0x00, 0xff]);
    out.extend_from_slice(&deflated);
    out.extend_from_slice(&crc32_ieee(input).to_le_bytes());
    out.extend_from_slice(&(input.len() as u32).to_le_bytes());
    out
}

/// 프로젝트 단건 조회(`GET`, `>= 1024 B`, `Accept-Encoding: gzip`) 조건부 Gzip JSON 응답을 생성한다.
pub fn conditional_gzip_json(req: &HttpRequest, status: u16, value: &Value) -> HttpResponse {
    let raw = serde_json::to_vec(value).unwrap_or_else(|_| b"{}".to_vec());
    let mut res = if req.method == HttpMethod::Get
        && raw.len() >= MIN_GZIP_BYTES
        && accepts_gzip(req)
    {
        let gz = gzip_compress(&raw);
        if gz.len() < raw.len() {
            let mut r = HttpResponse {
                status,
                headers: vec![
                    (
                        "Content-Type".into(),
                        "application/json; charset=utf-8".into(),
                    ),
                    ("Content-Encoding".into(), "gzip".into()),
                ],
                body: ResponseBody::Bytes(Bytes::from(gz)),
            };
            r.set_header("Vary", "Accept-Encoding");
            r
        } else {
            let mut r = HttpResponse {
                status,
                headers: vec![(
                    "Content-Type".into(),
                    "application/json; charset=utf-8".into(),
                )],
                body: ResponseBody::Bytes(Bytes::from(raw)),
            };
            r.set_header("Vary", "Accept-Encoding");
            r
        }
    } else {
        let mut r = HttpResponse {
            status,
            headers: vec![(
                "Content-Type".into(),
                "application/json; charset=utf-8".into(),
            )],
            body: ResponseBody::Bytes(Bytes::from(raw)),
        };
        r.set_header("Vary", "Accept-Encoding");
        r
    };
    res.set_header("Cache-Control", "private, no-store, max-age=0");
    res
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gzip_inflate::inflate_gzip;

    #[test]
    fn gzip_roundtrip_compresses_json_payload_and_inflates_cleanly() {
        let sample = format!(
            "{{\"aggregate\":{{\"title\":\"웹툰 프로젝트\",\"tasks\":[{}]}}}}",
            (0..80)
                .map(|i| format!("{{\"id\":\"t-{i}\",\"status\":\"in-progress\",\"title\":\"컷 배경 선화 작업 {i}\"}}"))
                .collect::<Vec<_>>()
                .join(",")
        );
        let compressed = gzip_compress(sample.as_bytes());
        assert!(compressed.len() < sample.len());
        let inflated = inflate_gzip(&compressed).expect("inflate");
        assert_eq!(inflated, sample.as_bytes());
    }

    #[test]
    fn gzip_compress_reuses_scratch_table_deterministically_across_calls() {
        let first_payload = "{\"section\":\"alpha\",\"items\":[".to_string()
            + &(0..48)
                .map(|i| format!("\"alpha-{i}\""))
                .collect::<Vec<_>>()
                .join(",")
            + "]}";
        let noise_payload = (0..2048)
            .map(|i| ((i * 73 + 19) % 251) as u8)
            .collect::<Vec<u8>>();

        let gz_first = gzip_compress(first_payload.as_bytes());
        let gz_noise = gzip_compress(&noise_payload);
        let gz_repeat = gzip_compress(first_payload.as_bytes());
        let gz_empty = gzip_compress(&[]);

        assert_eq!(gz_first, gz_repeat);
        assert_eq!(
            inflate_gzip(&gz_first).expect("inflate first"),
            first_payload.as_bytes()
        );
        assert_eq!(
            inflate_gzip(&gz_noise).expect("inflate noise"),
            noise_payload
        );
        assert!(inflate_gzip(&gz_empty).expect("inflate empty").is_empty());
    }

    #[test]
    fn gzip_generation_scratch_and_u64_matcher_roundtrip_all_shapes() {
        // Generation wrap resets table cleanly instead of colliding with stale gen=1 entries.
        let mut scratch = Lz77Scratch::new();
        let g1 = scratch.next_generation();
        scratch.head[42] = g1 | 99;
        scratch.gen = u32::MAX;
        let g_wrap = scratch.next_generation();
        assert_eq!(g_wrap, 1_u64 << 32);
        assert_eq!(scratch.head[42], 0);

        // Exact 8-byte word boundaries in match_len_u64.
        assert_eq!(match_len_u64(b"abcdefghijkl", b"abcdefghijkl"), 12);
        assert_eq!(match_len_u64(b"abcdefghijkl", b"abcdefgXijkl"), 7);
        assert_eq!(match_len_u64(b"abcdefghijkl", b"abcdefghXklm"), 8);
        assert_eq!(match_len_u64(b"abcd", b"abce"), 3);

        // Empty, tiny, repetitive, pseudo-random, and >64 KiB payloads.
        let mut cases: Vec<Vec<u8>> = vec![
            vec![],
            vec![b'x'],
            b"ab".to_vec(),
            b"abc".to_vec(),
            b"short-17-byte-msg".to_vec(),
            vec![b'A'; 4_096],
            b"01234567".repeat(512),
            b"pattern-9".repeat(700),
            (0..4_096_u32)
                .map(|i| ((i.wrapping_mul(1_664_525).wrapping_add(1_013_904_223)) >> 24) as u8)
                .collect(),
        ];
        let mut large = Vec::with_capacity(96 * 1024);
        large.extend_from_slice(&b"toonstudio-lz77-block-".repeat(2_000));
        for i in 0..(48 * 1024_u32) {
            large.push(((i.wrapping_mul(2_246_822_519).wrapping_add(326_648_991)) >> 23) as u8);
        }
        large.extend_from_slice(&b"toonstudio-lz77-block-".repeat(200));
        assert!(large.len() > 64 * 1024);
        cases.push(large);

        for (idx, payload) in cases.iter().enumerate() {
            let gz = gzip_compress(payload);
            let roundtrip = inflate_gzip(&gz).unwrap_or_else(|e| panic!("case {idx} failed: {e}"));
            assert_eq!(&roundtrip, payload, "case {idx} mismatch");
        }
    }
}
