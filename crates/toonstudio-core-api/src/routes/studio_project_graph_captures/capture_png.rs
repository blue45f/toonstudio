#![forbid(unsafe_code)]
//! 검수 프리뷰 캡처 전용 엄격 PNG 검증·순수 픽셀 재인코드기(`sRGB(0)` + `tEXt StudioReviewPage`).

use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use crate::crypto::sha256_hex;
use crate::gzip_inflate::{inflate_deflate_bounded, MAX_BOUNDED_DEFLATE_BYTES};
use crate::routes::production_collaboration::cover_png_codec::{adler32, PNG_SIGNATURE};
use crate::routes::production_collaboration::gzip_response::deflate_fixed_huffman;
use crate::security_middleware::ApiError;

use super::{err_code, is_sha256_hex};

pub(super) const STUDIO_REVIEW_PREVIEW_MAX_BYTES: usize = 8 * 1024 * 1024;
pub(super) const STUDIO_REVIEW_PREVIEW_MAX_DIM: u32 = 16_384;
pub(super) const STUDIO_REVIEW_PREVIEW_MAX_PIXELS: u64 = 16_777_216;
pub(super) const STUDIO_REVIEW_PREVIEW_VALIDATOR: &str = "server-srgb-png-reconstruction-v1";

const SRGB_CHRM: [u32; 8] = [31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000];

pub(super) struct CanonicalPreviewPng {
    pub bytes: Vec<u8>,
    pub sha256: String,
    pub width: u32,
    pub height: u32,
}

fn validation_err(code: &str) -> ApiError {
    err_code(422, code, "프리뷰 PNG 구조 또는 색상 규격을 검증할 수 없어요.")
}

fn valid_page_identity(identity: &str) -> bool {
    let Some((hex, ord)) = identity.split_once(':') else {
        return false;
    };
    is_sha256_hex(hex)
        && (1..=6).contains(&ord.len())
        && ord.bytes().all(|b| b.is_ascii_digit())
}

fn paeth(a: u8, b: u8, c: u8) -> u8 {
    let (ia, ib, ic) = (i32::from(a), i32::from(b), i32::from(c));
    let p = ia + ib - ic;
    let (pa, pb, pc) = ((p - ia).abs(), (p - ib).abs(), (p - ic).abs());
    if pa <= pb && pa <= pc {
        a
    } else if pb <= pc {
        b
    } else {
        c
    }
}

fn inflate_zlib_exact(zlib: &[u8], expected_len: usize) -> Result<Vec<u8>, ApiError> {
    if zlib.len() < 6 || expected_len > MAX_BOUNDED_DEFLATE_BYTES {
        return Err(validation_err("preview-png-invalid"));
    }
    let (cmf, flg) = (zlib[0], zlib[1]);
    if (cmf & 0x0f) != 8
        || (cmf >> 4) > 7
        || !((u16::from(cmf) << 8) | u16::from(flg)).is_multiple_of(31)
        || (flg & 0x20) != 0
    {
        return Err(validation_err("preview-png-invalid"));
    }
    let expected_adler = u32::from_be_bytes([
        zlib[zlib.len() - 4],
        zlib[zlib.len() - 3],
        zlib[zlib.len() - 2],
        zlib[zlib.len() - 1],
    ]);
    let deflate = &zlib[2..zlib.len() - 4];
    let raw = inflate_deflate_bounded(deflate, expected_len)
        .map_err(|_| validation_err("preview-png-invalid"))?;
    if raw.len() != expected_len || adler32(&raw) != expected_adler {
        return Err(validation_err("preview-png-invalid"));
    }
    Ok(raw)
}

fn unfilter_scanlines(
    raw: &[u8],
    height: usize,
    row_bytes: usize,
    bpp: usize,
) -> Result<Vec<u8>, ApiError> {
    let mut pixels = vec![0u8; height * row_bytes];
    let mut offset = 0usize;
    for y in 0..height {
        let filter = *raw.get(offset).ok_or_else(|| validation_err("preview-png-invalid"))?;
        offset += 1;
        let src = raw
            .get(offset..offset + row_bytes)
            .ok_or_else(|| validation_err("preview-png-invalid"))?;
        offset += row_bytes;
        let dst_row = y * row_bytes;
        for x in 0..row_bytes {
            let left = if x >= bpp { pixels[dst_row + x - bpp] } else { 0 };
            let up = if y > 0 { pixels[(y - 1) * row_bytes + x] } else { 0 };
            let up_left = if y > 0 && x >= bpp {
                pixels[(y - 1) * row_bytes + x - bpp]
            } else {
                0
            };
            pixels[dst_row + x] = match filter {
                0 => src[x],
                1 => src[x].wrapping_add(left),
                2 => src[x].wrapping_add(up),
                3 => src[x].wrapping_add(((u16::from(left) + u16::from(up)) >> 1) as u8),
                4 => src[x].wrapping_add(paeth(left, up, up_left)),
                _ => return Err(validation_err("preview-png-invalid")),
            };
        }
    }
    Ok(pixels)
}

fn push_chunk(out: &mut Vec<u8>, ctype: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let crc_start = out.len();
    out.extend_from_slice(ctype);
    out.extend_from_slice(data);
    let crc = crc32_ieee(&out[crc_start..]);
    out.extend_from_slice(&crc.to_be_bytes());
}

fn encode_clean_png(
    width: u32,
    height: u32,
    channels: usize,
    pixels: &[u8],
    page_identity: &str,
) -> Vec<u8> {
    let w = width as usize;
    let h = height as usize;
    let row_bytes = w * channels;
    let mut raw = Vec::with_capacity(h * (row_bytes + 1));
    for y in 0..h {
        let row = &pixels[y * row_bytes..(y + 1) * row_bytes];
        raw.push(1u8); // Sub filter
        for x in 0..row_bytes {
            let left = if x >= channels { row[x - channels] } else { 0 };
            raw.push(row[x].wrapping_sub(left));
        }
    }
    let deflated = deflate_fixed_huffman(&raw);
    let mut zlib = Vec::with_capacity(2 + deflated.len() + 4);
    zlib.extend_from_slice(&[0x78, 0x01]);
    zlib.extend_from_slice(&deflated);
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&width.to_be_bytes());
    ihdr[4..8].copy_from_slice(&height.to_be_bytes());
    ihdr[8] = 8;
    ihdr[9] = if channels == 4 { 6 } else { 2 };

    let mut text_data = Vec::with_capacity(17 + page_identity.len());
    text_data.extend_from_slice(b"StudioReviewPage\0");
    text_data.extend_from_slice(page_identity.as_bytes());

    let mut out = Vec::with_capacity(8 + 25 + 13 + 12 + text_data.len() + 12 + zlib.len() + 12);
    out.extend_from_slice(&PNG_SIGNATURE);
    push_chunk(&mut out, b"IHDR", &ihdr);
    push_chunk(&mut out, b"sRGB", &[0]);
    push_chunk(&mut out, b"tEXt", &text_data);
    push_chunk(&mut out, b"IDAT", &zlib);
    push_chunk(&mut out, b"IEND", &[]);
    out
}

/// 비신뢰 입력 PNG를 엄격 검증·디코드한 뒤 메타데이터 없는 clean RGB/RGBA PNG로 재구성한다.
pub(super) fn canonicalize_review_preview_png(
    input: &[u8],
    page_identity: &str,
) -> Result<CanonicalPreviewPng, ApiError> {
    if !valid_page_identity(page_identity) {
        return Err(validation_err("preview-page-identity-invalid"));
    }
    if input.is_empty() || input.len() > STUDIO_REVIEW_PREVIEW_MAX_BYTES {
        return Err(validation_err("preview-byte-budget-exceeded"));
    }
    if input.len() < 45 || input[..8] != PNG_SIGNATURE {
        return Err(validation_err("preview-png-required"));
    }

    let mut offset = 8usize;
    let mut width = 0u32;
    let mut height = 0u32;
    let mut channels = 0usize;
    let mut seen_data = false;
    let mut idat_ended = false;
    let mut ended = false;
    let mut idat = Vec::new();

    while offset < input.len() {
        if input.len() - offset < 12 {
            return Err(validation_err("preview-png-invalid"));
        }
        let len = u32::from_be_bytes([
            input[offset],
            input[offset + 1],
            input[offset + 2],
            input[offset + 3],
        ]) as usize;
        let end = offset
            .checked_add(12)
            .and_then(|v| v.checked_add(len))
            .ok_or_else(|| validation_err("preview-png-invalid"))?;
        if end > input.len() {
            return Err(validation_err("preview-png-invalid"));
        }
        let ctype = &input[offset + 4..offset + 8];
        if !ctype.iter().all(u8::is_ascii_alphabetic) {
            return Err(validation_err("preview-png-invalid"));
        }
        let stored_crc = u32::from_be_bytes([
            input[end - 4],
            input[end - 3],
            input[end - 2],
            input[end - 1],
        ]);
        if crc32_ieee(&input[offset + 4..end - 4]) != stored_crc {
            return Err(validation_err("preview-png-invalid"));
        }
        let data = &input[offset + 8..offset + 8 + len];
        if ctype == b"IHDR" {
            if offset != 8 || len != 13 {
                return Err(validation_err("preview-png-invalid"));
            }
            width = u32::from_be_bytes([data[0], data[1], data[2], data[3]]);
            height = u32::from_be_bytes([data[4], data[5], data[6], data[7]]);
            channels = match data[9] {
                6 => 4,
                2 => 3,
                _ => 0,
            };
            if width == 0
                || height == 0
                || width > STUDIO_REVIEW_PREVIEW_MAX_DIM
                || height > STUDIO_REVIEW_PREVIEW_MAX_DIM
                || u64::from(width) * u64::from(height) > STUDIO_REVIEW_PREVIEW_MAX_PIXELS
            {
                return Err(validation_err("preview-pixel-budget-exceeded"));
            }
            if data[8] != 8 || channels == 0 || data[10] != 0 || data[11] != 0 || data[12] != 0 {
                return Err(validation_err("preview-pixel-format-unsupported"));
            }
        } else if width == 0 {
            return Err(validation_err("preview-png-invalid"));
        } else if ctype == b"IDAT" {
            if idat_ended {
                return Err(validation_err("preview-png-invalid"));
            }
            seen_data = true;
            idat.extend_from_slice(data);
        } else if ctype == b"IEND" {
            if len != 0 || !seen_data || end != input.len() {
                return Err(validation_err("preview-png-invalid"));
            }
            ended = true;
        } else {
            if seen_data {
                idat_ended = true;
            }
            match ctype {
                b"sRGB" => {
                    if len != 1 || data[0] > 3 {
                        return Err(validation_err("preview-color-profile-unsupported"));
                    }
                }
                b"gAMA" => {
                    if len != 4 || u32::from_be_bytes([data[0], data[1], data[2], data[3]]) != 45455 {
                        return Err(validation_err("preview-color-profile-unsupported"));
                    }
                }
                b"cHRM" => {
                    if len != 32 {
                        return Err(validation_err("preview-color-profile-unsupported"));
                    }
                    for (i, &expected) in SRGB_CHRM.iter().enumerate() {
                        let got = u32::from_be_bytes([
                            data[i * 4],
                            data[i * 4 + 1],
                            data[i * 4 + 2],
                            data[i * 4 + 3],
                        ]);
                        if got != expected {
                            return Err(validation_err("preview-color-profile-unsupported"));
                        }
                    }
                }
                b"iCCP" | b"cICP" | b"mDCV" | b"cLLI" | b"tRNS" => {
                    return Err(validation_err("preview-color-profile-unsupported"));
                }
                b"acTL" | b"fcTL" | b"fdAT" => {
                    return Err(validation_err("preview-animation-unsupported"));
                }
                _ if ctype[0].is_ascii_uppercase() => {
                    return Err(validation_err("preview-png-invalid"));
                }
                _ => {}
            }
        }
        offset = end;
    }

    if !ended {
        return Err(validation_err("preview-png-invalid"));
    }
    let row_bytes = (width as usize)
        .checked_mul(channels)
        .ok_or_else(|| validation_err("preview-pixel-budget-exceeded"))?;
    let expected_raw = (row_bytes + 1)
        .checked_mul(height as usize)
        .ok_or_else(|| validation_err("preview-pixel-budget-exceeded"))?;
    let raw = inflate_zlib_exact(&idat, expected_raw)?;
    let pixels = unfilter_scanlines(&raw, height as usize, row_bytes, channels)?;
    let output = encode_clean_png(width, height, channels, &pixels, page_identity);
    if output.len() > STUDIO_REVIEW_PREVIEW_MAX_BYTES {
        return Err(validation_err("preview-byte-budget-exceeded"));
    }
    let sha256 = sha256_hex(&output);
    Ok(CanonicalPreviewPng {
        bytes: output,
        sha256,
        width,
        height,
    })
}

/// 웹툰 세로 스크롤 PNG(최대 16,384px 변 · 16.7M 화소)를 RGBA8 버퍼로 디코드한다.
pub(super) fn decode_wide_rgb_rgba_png(
    input: &[u8],
) -> Result<crate::routes::production_collaboration::cover_png_codec::RgbaImage, &'static str> {
    if input.len() < 45 || input[..8] != PNG_SIGNATURE {
        return Err("invalid png signature");
    }
    let mut offset = 8usize;
    let (mut width, mut height, mut channels) = (0u32, 0u32, 0usize);
    let (mut seen_data, mut idat_ended, mut ended) = (false, false, false);
    let mut idat = Vec::new();
    while offset < input.len() {
        if input.len() - offset < 12 {
            return Err("truncated chunk");
        }
        let len = u32::from_be_bytes([
            input[offset],
            input[offset + 1],
            input[offset + 2],
            input[offset + 3],
        ]) as usize;
        let end = offset.checked_add(12).and_then(|v| v.checked_add(len)).ok_or("overflow")?;
        if end > input.len() {
            return Err("chunk bounds");
        }
        let ctype = &input[offset + 4..offset + 8];
        let stored_crc = u32::from_be_bytes([input[end - 4], input[end - 3], input[end - 2], input[end - 1]]);
        if crc32_ieee(&input[offset + 4..end - 4]) != stored_crc {
            return Err("crc mismatch");
        }
        let data = &input[offset + 8..offset + 8 + len];
        if ctype == b"IHDR" {
            if offset != 8 || len != 13 {
                return Err("bad ihdr");
            }
            width = u32::from_be_bytes([data[0], data[1], data[2], data[3]]);
            height = u32::from_be_bytes([data[4], data[5], data[6], data[7]]);
            channels = match data[9] { 6 => 4, 2 => 3, _ => 0 };
            if width == 0 || height == 0 || width > STUDIO_REVIEW_PREVIEW_MAX_DIM || height > STUDIO_REVIEW_PREVIEW_MAX_DIM
                || u64::from(width) * u64::from(height) > STUDIO_REVIEW_PREVIEW_MAX_PIXELS
                || data[8] != 8 || channels == 0 || data[10] != 0 || data[11] != 0 || data[12] != 0
            {
                return Err("unsupported wide png");
            }
        } else if matches!(ctype, b"acTL" | b"fcTL" | b"fdAT") {
            return Err("apng rejected");
        } else if ctype == b"IDAT" {
            if idat_ended || width == 0 {
                return Err("bad idat");
            }
            seen_data = true;
            idat.extend_from_slice(data);
        } else if ctype == b"IEND" {
            if len != 0 || !seen_data || end != input.len() {
                return Err("bad iend");
            }
            ended = true;
        } else {
            if seen_data {
                idat_ended = true;
            }
            if ctype[0].is_ascii_uppercase() {
                return Err("unknown critical chunk");
            }
        }
        offset = end;
    }
    if !ended {
        return Err("missing iend");
    }
    let row_bytes = (width as usize).checked_mul(channels).ok_or("overflow")?;
    let expected_raw = (row_bytes + 1).checked_mul(height as usize).ok_or("overflow")?;
    let raw = inflate_zlib_exact(&idat, expected_raw).map_err(|_| "zlib error")?;
    let pixels = unfilter_scanlines(&raw, height as usize, row_bytes, channels).map_err(|_| "unfilter error")?;
    let rgba = if channels == 4 {
        pixels
    } else {
        let mut out = Vec::with_capacity((width as usize) * (height as usize) * 4);
        for rgb in pixels.as_chunks::<3>().0 {
            out.extend_from_slice(&[rgb[0], rgb[1], rgb[2], 255]);
        }
        out
    };
    Ok(crate::routes::production_collaboration::cover_png_codec::RgbaImage {
        width,
        height,
        data: rgba,
    })
}
