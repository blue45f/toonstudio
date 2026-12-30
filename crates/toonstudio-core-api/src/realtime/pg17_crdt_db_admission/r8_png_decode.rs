#![forbid(unsafe_code)]
//! R8 브러시 텍스처 그레인 PNG 엄격 검증·디코더(`guardPng` + `extractR8` 1:1 순수 Rust 포트).
//!
//! - 외부 크레이트 0, `unsafe` 금지.
//! - `guardPng` 청크 화이트리스트(`IHDR`, `PLTE`, `tRNS`, `IDAT`, `IEND`), 중복 `IHDR`·애니메이션
//!   청크(`acTL`/`fcTL`/`fdAT`)·초과 `PLTE`/`tRNS` 차단, `iCCP`/`tEXt` 등 보조 청크 무시.
//! - 8-bit `GREY`/`GREYA`/`RGB`/`RGBA` 및 `PLTE`(+`tRNS`) 비인터레이스/Adam7 디코드 지원.
//! - `alpha` 채널 추출 또는 브라우저 하이드레이터와 바이트 동일 고정정수 BT.709 `luminance`
//!   `((54 * r + 183 * g + 19 * b + 128) >> 8)` 추출.
//! - 모든 임시/결과 버퍼는 `ZeroizeBuf`로 감싸 성공·실패 전 경로에서 0으로 소거한다.

use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use crate::crypto::sha256_hex;
use crate::gzip_inflate::{inflate_deflate_exact_bounded, MAX_BOUNDED_DEFLATE_BYTES};
use crate::routes::production_collaboration::cover_png_codec::{adler32, PNG_SIGNATURE};

pub(crate) const STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_ENCODED_BYTES: usize = 64 * 1024 * 1024;
pub(crate) const STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_DECODED_BYTES: usize = 64 * 1024 * 1024;
pub(crate) const STUDIO_R8_GRAIN_MAX_DIMENSION: u32 = 16_384;

const PNG_IHDR_END: usize = 33;
const PNG_MAX_PALETTE_BYTES: usize = 256 * 3;
const PNG_MAX_TRANSPARENCY_BYTES: usize = 256;
const ADAM7_PASSES: [(u32, u32, u32, u32); 7] = [
    (0, 0, 8, 8),
    (4, 0, 8, 8),
    (0, 4, 4, 8),
    (2, 0, 4, 4),
    (0, 2, 2, 4),
    (1, 0, 2, 2),
    (0, 1, 1, 2),
];

/// 성공·오류 전 경로에서 소멸 시 바이트를 0으로 소거하는 버퍼 래퍼.
#[derive(Debug)]
pub(crate) struct ZeroizeBuf(pub(crate) Vec<u8>);

impl ZeroizeBuf {
    pub(crate) fn new(buf: Vec<u8>) -> Self {
        Self(buf)
    }

    pub(crate) fn as_slice(&self) -> &[u8] {
        &self.0
    }
}

impl Drop for ZeroizeBuf {
    fn drop(&mut self) {
        self.0.fill(0);
        let _ = std::hint::black_box(self.0.as_slice());
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum R8Channel {
    Alpha,
    Luminance,
}

impl R8Channel {
    pub(crate) fn parse(raw: &str) -> Option<Self> {
        match raw {
            "alpha" => Some(Self::Alpha),
            "luminance" => Some(Self::Luminance),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum R8PngDecodeError {
    InvalidSignatureOrHeader,
    DimensionMismatch,
    DuplicateIhdr,
    AnimationChunkRejected,
    InvalidChunkStructure,
    InvalidChunkCrc,
    UnsupportedColorOrBitDepth,
    InflateOrAdlerFailed,
    InvalidScanlineFilter,
    MissingAlphaChannel,
    InvalidPaletteIndex,
    BudgetExceeded,
    DecodedHashMismatch,
}

#[inline]
fn read_u32_be(bytes: &[u8], offset: usize) -> Option<u32> {
    let s = bytes.get(offset..offset + 4)?;
    Some(u32::from_be_bytes([s[0], s[1], s[2], s[3]]))
}

#[inline]
fn bt709_luminance(r: u8, g: u8, b: u8) -> u8 {
    ((54_u32 * u32::from(r) + 183_u32 * u32::from(g) + 19_u32 * u32::from(b) + 128_u32) >> 8) as u8
}

#[inline]
fn paeth(a: u8, b: u8, c: u8) -> u8 {
    let (ai, bi, ci) = (i32::from(a), i32::from(b), i32::from(c));
    let p = ai + bi - ci;
    let pa = (p - ai).abs();
    let pb = (p - bi).abs();
    let pc = (p - ci).abs();
    if pa <= pb && pa <= pc {
        a
    } else if pb <= pc {
        b
    } else {
        c
    }
}

fn unfilter_scanline(
    filter: u8,
    row: &mut [u8],
    prev: &[u8],
    bpp: usize,
) -> Result<(), R8PngDecodeError> {
    match filter {
        0 => Ok(()),
        1 => {
            for i in bpp..row.len() {
                row[i] = row[i].wrapping_add(row[i - bpp]);
            }
            Ok(())
        }
        2 => {
            for (px, &up) in row.iter_mut().zip(prev.iter()) {
                *px = px.wrapping_add(up);
            }
            Ok(())
        }
        3 => {
            for i in 0..row.len() {
                let left = if i >= bpp { u16::from(row[i - bpp]) } else { 0 };
                let up = u16::from(prev[i]);
                row[i] = row[i].wrapping_add(((left + up) >> 1) as u8);
            }
            Ok(())
        }
        4 => {
            for i in 0..row.len() {
                let left = if i >= bpp { row[i - bpp] } else { 0 };
                let up = prev[i];
                let up_left = if i >= bpp { prev[i - bpp] } else { 0 };
                row[i] = row[i].wrapping_add(paeth(left, up, up_left));
            }
            Ok(())
        }
        _ => Err(R8PngDecodeError::InvalidScanlineFilter),
    }
}

#[inline]
fn unpack_indexed_sample(row: &[u8], px: usize, bit_depth: u8) -> usize {
    match bit_depth {
        1 => usize::from((row[px / 8] >> (7 - (px % 8))) & 0x01),
        2 => usize::from((row[px / 4] >> (6 - (px % 4) * 2)) & 0x03),
        4 => usize::from((row[px / 2] >> (4 - (px % 2) * 4)) & 0x0f),
        8 => usize::from(row[px]),
        _ => usize::MAX,
    }
}

struct ParsedPngChunks<'a> {
    width: u32,
    height: u32,
    bit_depth: u8,
    color_type: u8,
    interlace: u8,
    channels: usize,
    palette: Option<&'a [u8]>,
    trns: Option<&'a [u8]>,
    idat: ZeroizeBuf,
}

fn parse_and_guard_png<'a>(
    bytes: &'a [u8],
    expected_width: u32,
    expected_height: u32,
) -> Result<ParsedPngChunks<'a>, R8PngDecodeError> {
    if bytes.len() < PNG_IHDR_END
        || bytes[..8] != PNG_SIGNATURE
        || read_u32_be(bytes, 8) != Some(13)
        || &bytes[12..16] != b"IHDR"
    {
        return Err(R8PngDecodeError::InvalidSignatureOrHeader);
    }
    if bytes.len() > STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_ENCODED_BYTES {
        return Err(R8PngDecodeError::BudgetExceeded);
    }
    let ihdr_crc = read_u32_be(bytes, 29).ok_or(R8PngDecodeError::InvalidSignatureOrHeader)?;
    if crc32_ieee(&bytes[12..29]) != ihdr_crc {
        return Err(R8PngDecodeError::InvalidChunkCrc);
    }
    let width = read_u32_be(bytes, 16).ok_or(R8PngDecodeError::InvalidSignatureOrHeader)?;
    let height = read_u32_be(bytes, 20).ok_or(R8PngDecodeError::InvalidSignatureOrHeader)?;
    let bit_depth = bytes[24];
    let color_type = bytes[25];
    let compression = bytes[26];
    let filter_method = bytes[27];
    let interlace = bytes[28];

    if width == 0
        || height == 0
        || width > STUDIO_R8_GRAIN_MAX_DIMENSION
        || height > STUDIO_R8_GRAIN_MAX_DIMENSION
        || u64::from(width) * u64::from(height)
            > STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_DECODED_BYTES as u64
    {
        return Err(R8PngDecodeError::BudgetExceeded);
    }
    if width != expected_width || height != expected_height {
        return Err(R8PngDecodeError::DimensionMismatch);
    }
    if compression != 0 || filter_method != 0 || (interlace != 0 && interlace != 1) {
        return Err(R8PngDecodeError::InvalidSignatureOrHeader);
    }
    let channels = match (color_type, bit_depth) {
        (0, 8) => 1,
        (2, 8) => 3,
        (3, 1 | 2 | 4 | 8) => 1,
        (4, 8) => 2,
        (6, 8) => 4,
        _ => return Err(R8PngDecodeError::UnsupportedColorOrBitDepth),
    };

    let mut offset = PNG_IHDR_END;
    let mut palette: Option<&'a [u8]> = None;
    let mut trns: Option<&'a [u8]> = None;
    let mut idat_ranges: Vec<(usize, usize)> = Vec::new();
    let mut total_idat_bytes: usize = 0;
    let mut saw_idat = false;
    let mut idat_ended = false;
    let mut saw_iend = false;

    while offset < bytes.len() {
        if bytes.len() - offset < 12 {
            return Err(R8PngDecodeError::InvalidChunkStructure);
        }
        let len = read_u32_be(bytes, offset).ok_or(R8PngDecodeError::InvalidChunkStructure)? as usize;
        let data_start = offset + 8;
        let data_end = data_start
            .checked_add(len)
            .ok_or(R8PngDecodeError::InvalidChunkStructure)?;
        let chunk_end = data_end
            .checked_add(4)
            .ok_or(R8PngDecodeError::InvalidChunkStructure)?;
        if chunk_end > bytes.len() {
            return Err(R8PngDecodeError::InvalidChunkStructure);
        }
        let ctype = &bytes[offset + 4..data_start];
        if !ctype.iter().all(u8::is_ascii_alphabetic) {
            return Err(R8PngDecodeError::InvalidChunkStructure);
        }
        let stored_crc =
            read_u32_be(bytes, data_end).ok_or(R8PngDecodeError::InvalidChunkStructure)?;
        if crc32_ieee(&bytes[offset + 4..data_end]) != stored_crc {
            return Err(R8PngDecodeError::InvalidChunkCrc);
        }
        let data = &bytes[data_start..data_end];
        if ctype == b"IHDR" {
            return Err(R8PngDecodeError::DuplicateIhdr);
        }
        if matches!(ctype, b"acTL" | b"fcTL" | b"fdAT") {
            return Err(R8PngDecodeError::AnimationChunkRejected);
        }
        if ctype == b"PLTE" {
            if saw_idat
                || palette.is_some()
                || len == 0
                || !len.is_multiple_of(3)
                || len > PNG_MAX_PALETTE_BYTES
                || matches!(color_type, 0 | 4)
            {
                return Err(R8PngDecodeError::InvalidChunkStructure);
            }
            palette = Some(data);
        } else if ctype == b"tRNS" {
            if saw_idat || trns.is_some() || len > PNG_MAX_TRANSPARENCY_BYTES {
                return Err(R8PngDecodeError::InvalidChunkStructure);
            }
            let valid_trns = match color_type {
                0 => len == 2,
                2 => len == 6,
                3 => palette.is_some() && len > 0,
                _ => false,
            };
            if !valid_trns {
                return Err(R8PngDecodeError::InvalidChunkStructure);
            }
            trns = Some(data);
        } else if ctype == b"IDAT" {
            if idat_ended || (color_type == 3 && palette.is_none()) {
                return Err(R8PngDecodeError::InvalidChunkStructure);
            }
            saw_idat = true;
            total_idat_bytes = total_idat_bytes
                .checked_add(len)
                .filter(|&n| n <= STUDIO_R8_GRAIN_ADMISSION_MAX_TOTAL_ENCODED_BYTES)
                .ok_or(R8PngDecodeError::BudgetExceeded)?;
            if len > 0 {
                idat_ranges.push((data_start, data_end));
            }
        } else if ctype == b"IEND" {
            if len != 0 || !saw_idat || total_idat_bytes == 0 || chunk_end != bytes.len() {
                return Err(R8PngDecodeError::InvalidChunkStructure);
            }
            saw_iend = true;
            break;
        } else {
            if saw_idat {
                idat_ended = true;
            }
            // 알 수 없는 필수 청크(첫 글자 대문자)는 fail-closed 차단, 보조 청크(iCCP/tEXt 등)는 무시한다.
            if ctype[0].is_ascii_uppercase() {
                return Err(R8PngDecodeError::InvalidChunkStructure);
            }
        }
        offset = chunk_end;
    }

    if !saw_iend {
        return Err(R8PngDecodeError::InvalidChunkStructure);
    }
    if color_type == 3 {
        let Some(pal) = palette else {
            return Err(R8PngDecodeError::InvalidChunkStructure);
        };
        if trns.is_some_and(|t| t.len() > pal.len() / 3) {
            return Err(R8PngDecodeError::InvalidChunkStructure);
        }
    }
    let mut idat = ZeroizeBuf::new(Vec::with_capacity(total_idat_bytes));
    for (start, end) in idat_ranges {
        idat.0.extend_from_slice(&bytes[start..end]);
    }
    Ok(ParsedPngChunks {
        width,
        height,
        bit_depth,
        color_type,
        interlace,
        channels,
        palette,
        trns,
        idat,
    })
}

fn inflate_png_idat(idat: &[u8], expected_raw_len: usize) -> Result<ZeroizeBuf, R8PngDecodeError> {
    if idat.len() < 6 {
        return Err(R8PngDecodeError::InflateOrAdlerFailed);
    }
    let (cmf, flg) = (idat[0], idat[1]);
    if (cmf & 0x0f) != 8
        || (cmf >> 4) > 7
        || !((u16::from(cmf) << 8) | u16::from(flg)).is_multiple_of(31)
        || (flg & 0x20) != 0
    {
        return Err(R8PngDecodeError::InflateOrAdlerFailed);
    }
    let expected_adler = read_u32_be(idat, idat.len() - 4)
        .ok_or(R8PngDecodeError::InflateOrAdlerFailed)?;
    let inflated = inflate_deflate_exact_bounded(&idat[2..idat.len() - 4], expected_raw_len)
        .map_err(|_| R8PngDecodeError::InflateOrAdlerFailed)?;
    let raw = ZeroizeBuf::new(inflated);
    if raw.0.len() != expected_raw_len || adler32(&raw.0) != expected_adler {
        return Err(R8PngDecodeError::InflateOrAdlerFailed);
    }
    Ok(raw)
}

#[allow(clippy::too_many_arguments)]
fn extract_pass_pixels(
    row: &[u8],
    pw: u32,
    ox0: u32,
    dx: u32,
    oy: u32,
    full_w: u32,
    color_type: u8,
    bit_depth: u8,
    palette: Option<&[u8]>,
    trns: Option<&[u8]>,
    channel: R8Channel,
    out: &mut [u8],
) -> Result<(), R8PngDecodeError> {
    let trns_gray = trns
        .filter(|t| t.len() == 2)
        .map(|t| u16::from_be_bytes([t[0], t[1]]));
    let trns_rgb = trns.filter(|t| t.len() == 6).map(|t| {
        (
            u16::from_be_bytes([t[0], t[1]]),
            u16::from_be_bytes([t[2], t[3]]),
            u16::from_be_bytes([t[4], t[5]]),
        )
    });
    let row_base = (oy as usize) * (full_w as usize);
    for px in 0..pw {
        let p = px as usize;
        let ox = (ox0 + px * dx) as usize;
        let sample = match (color_type, channel) {
            (0, R8Channel::Luminance) => row[p],
            (0, R8Channel::Alpha) => {
                if trns_gray == Some(u16::from(row[p])) {
                    0
                } else {
                    255
                }
            }
            (2, R8Channel::Luminance) => bt709_luminance(row[p * 3], row[p * 3 + 1], row[p * 3 + 2]),
            (2, R8Channel::Alpha) => {
                let rgb = (
                    u16::from(row[p * 3]),
                    u16::from(row[p * 3 + 1]),
                    u16::from(row[p * 3 + 2]),
                );
                if trns_rgb == Some(rgb) {
                    0
                } else {
                    255
                }
            }
            (3, ch) => {
                let idx = unpack_indexed_sample(row, p, bit_depth);
                let pal = palette.ok_or(R8PngDecodeError::InvalidPaletteIndex)?;
                if idx.checked_mul(3).and_then(|o| o.checked_add(2)).is_none_or(|e| e >= pal.len()) {
                    return Err(R8PngDecodeError::InvalidPaletteIndex);
                }
                match ch {
                    R8Channel::Alpha => trns.and_then(|t| t.get(idx).copied()).unwrap_or(255),
                    R8Channel::Luminance => {
                        bt709_luminance(pal[idx * 3], pal[idx * 3 + 1], pal[idx * 3 + 2])
                    }
                }
            }
            (4, R8Channel::Luminance) => row[p * 2],
            (4, R8Channel::Alpha) => row[p * 2 + 1],
            (6, R8Channel::Luminance) => bt709_luminance(row[p * 4], row[p * 4 + 1], row[p * 4 + 2]),
            (6, R8Channel::Alpha) => row[p * 4 + 3],
            _ => return Err(R8PngDecodeError::UnsupportedColorOrBitDepth),
        };
        out[row_base + ox] = sample;
    }
    Ok(())
}

/// PNG 바이트를 검증·디코드해 `width * height` 길이의 R8 평면을 반환한다.
pub(crate) fn decode_r8_grain_png(
    bytes: &[u8],
    expected_width: u32,
    expected_height: u32,
    channel: R8Channel,
) -> Result<ZeroizeBuf, R8PngDecodeError> {
    let parsed = parse_and_guard_png(bytes, expected_width, expected_height)?;
    let has_alpha = matches!(parsed.color_type, 4 | 6) || parsed.trns.is_some();
    if channel == R8Channel::Alpha && !has_alpha {
        return Err(R8PngDecodeError::MissingAlphaChannel);
    }

    let bpp_bits = parsed.channels * usize::from(parsed.bit_depth);
    let bpp = (bpp_bits / 8).max(1);
    let passes: &[(u32, u32, u32, u32)] = if parsed.interlace == 1 {
        &ADAM7_PASSES
    } else {
        &[(0, 0, 1, 1)]
    };

    let mut pass_plans: Vec<(u32, u32, u32, u32, u32, u32, usize)> = Vec::with_capacity(passes.len());
    let mut expected_raw_len = 0usize;
    for &(x0, y0, dx, dy) in passes {
        if parsed.width <= x0 || parsed.height <= y0 {
            continue;
        }
        let pw = (parsed.width - x0).div_ceil(dx);
        let ph = (parsed.height - y0).div_ceil(dy);
        let row_bytes = (pw as usize)
            .checked_mul(bpp_bits)
            .ok_or(R8PngDecodeError::BudgetExceeded)?
            .div_ceil(8);
        let pass_bytes = row_bytes
            .checked_add(1)
            .and_then(|r| r.checked_mul(ph as usize))
            .ok_or(R8PngDecodeError::BudgetExceeded)?;
        expected_raw_len = expected_raw_len
            .checked_add(pass_bytes)
            .ok_or(R8PngDecodeError::BudgetExceeded)?;
        pass_plans.push((x0, y0, dx, dy, pw, ph, row_bytes));
    }
    if expected_raw_len > MAX_BOUNDED_DEFLATE_BYTES {
        return Err(R8PngDecodeError::BudgetExceeded);
    }

    let raw = inflate_png_idat(parsed.idat.as_slice(), expected_raw_len)?;
    drop(parsed.idat);

    let pixel_count = (parsed.width as usize)
        .checked_mul(parsed.height as usize)
        .ok_or(R8PngDecodeError::BudgetExceeded)?;
    let mut output = ZeroizeBuf::new(vec![0u8; pixel_count]);
    let mut cursor = 0usize;

    for (x0, y0, dx, dy, pw, ph, row_bytes) in pass_plans {
        let mut prev = ZeroizeBuf::new(vec![0u8; row_bytes]);
        let mut curr = ZeroizeBuf::new(vec![0u8; row_bytes]);
        for py in 0..ph {
            let filter = *raw
                .0
                .get(cursor)
                .ok_or(R8PngDecodeError::InflateOrAdlerFailed)?;
            let slice = raw
                .0
                .get(cursor + 1..cursor + 1 + row_bytes)
                .ok_or(R8PngDecodeError::InflateOrAdlerFailed)?;
            cursor += 1 + row_bytes;
            curr.0.copy_from_slice(slice);
            unfilter_scanline(filter, &mut curr.0, &prev.0, bpp)?;
            extract_pass_pixels(
                &curr.0,
                pw,
                x0,
                dx,
                y0 + py * dy,
                parsed.width,
                parsed.color_type,
                parsed.bit_depth,
                parsed.palette,
                parsed.trns,
                channel,
                &mut output.0,
            )?;
            std::mem::swap(&mut prev, &mut curr);
        }
    }
    Ok(output)
}

/// PNG 바이트에서 R8 평면을 디코드하고 `expected_decoded_sha256_hex`(소문자 64자)와 일치하는지 검증한다.
pub(crate) fn verify_r8_grain_png_hash(
    payload: &[u8],
    expected_width: u32,
    expected_height: u32,
    channel: R8Channel,
    expected_decoded_sha256_hex: &str,
) -> Result<(), R8PngDecodeError> {
    let decoded = decode_r8_grain_png(payload, expected_width, expected_height, channel)?;
    let digest = sha256_hex(decoded.as_slice());
    drop(decoded);
    if digest != expected_decoded_sha256_hex {
        return Err(R8PngDecodeError::DecodedHashMismatch);
    }
    Ok(())
}
