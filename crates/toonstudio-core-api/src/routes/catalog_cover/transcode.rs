#![forbid(unsafe_code)]
//! 순수 안전 Rust 표지 이미지 사전 검사·디코드(PNG/JPEG)·이중선형 축소·재인코드 파이프라인.

use super::jpeg::{decode_jpeg, encode_jpeg_rgba};
use crate::gzip_inflate::inflate_deflate_bounded;
use crate::routes::production_collaboration::cover_png_codec::{
    adler32, encode_png_rgba, RgbaImage, PNG_SIGNATURE,
};

pub const COVER_MAX_DECODE_PIXELS: u64 = 16_000_000;
pub const COVER_MAX_DECODE_RAW_BYTES: usize = 64 * 1024 * 1024;
pub const COVER_JPEG_QUALITY: u8 = 82;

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

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CoverTranscodeResult {
    pub body: Vec<u8>,
    pub content_type: &'static str,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CoverFormat {
    Png,
    Jpeg,
}

struct DecodedCover {
    image: RgbaImage,
    has_alpha: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GuardedPngHeader {
    pub width: u32,
    pub height: u32,
    pub bit_depth: u8,
    pub color_type: u8,
    pub interlace: u8,
    pub channels: usize,
    pub raw_bytes_bound: usize,
    pub exact_raw_bytes: usize,
}

fn is_eligible_content_type(content_type: &str) -> bool {
    let base = content_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    matches!(base.as_str(), "image/jpeg" | "image/jpg" | "image/png")
}

fn sniff_cover_format(body: &[u8]) -> Option<CoverFormat> {
    if body.len() >= PNG_SIGNATURE.len() && body[..PNG_SIGNATURE.len()] == PNG_SIGNATURE {
        return Some(CoverFormat::Png);
    }
    if body.len() >= 3 && body[0] == 0xff && body[1] == 0xd8 && body[2] == 0xff {
        return Some(CoverFormat::Jpeg);
    }
    None
}

fn channels_for_png(color_type: u8, bit_depth: u8) -> Option<usize> {
    let valid = match color_type {
        0 => matches!(bit_depth, 1 | 2 | 4 | 8 | 16),
        2 => matches!(bit_depth, 8 | 16),
        3 => matches!(bit_depth, 1 | 2 | 4 | 8),
        4 => matches!(bit_depth, 8 | 16),
        6 => matches!(bit_depth, 8 | 16),
        _ => false,
    };
    if !valid {
        return None;
    }
    Some(match color_type {
        0 | 3 => 1,
        2 => 3,
        4 => 2,
        6 => 4,
        _ => unreachable!(),
    })
}

pub fn read_png_header(body: &[u8]) -> Option<GuardedPngHeader> {
    if body.len() < PNG_IHDR_END
        || body[..8] != PNG_SIGNATURE
        || u32::from_be_bytes([body[8], body[9], body[10], body[11]]) != 13
        || &body[12..16] != b"IHDR"
    {
        return None;
    }
    let width = u32::from_be_bytes([body[16], body[17], body[18], body[19]]);
    let height = u32::from_be_bytes([body[20], body[21], body[22], body[23]]);
    let bit_depth = body[24];
    let color_type = body[25];
    let compression = body[26];
    let filter_method = body[27];
    let interlace = body[28];
    if width < 1
        || height < 1
        || u64::from(width).checked_mul(u64::from(height))? > COVER_MAX_DECODE_PIXELS
        || compression != 0
        || filter_method != 0
        || (interlace != 0 && interlace != 1)
    {
        return None;
    }
    let channels = channels_for_png(color_type, bit_depth)?;
    let bpp_bits = (channels as u64) * u64::from(bit_depth);
    let row_bytes = u64::from(width).checked_mul(bpp_bits)?.div_ceil(8);
    let rows = if interlace == 1 {
        2u64.checked_mul(u64::from(height))?.checked_add(7)?
    } else {
        u64::from(height)
    };
    let raw_bytes_bound_u64 = rows.checked_mul(row_bytes.checked_add(1)?)?;
    if raw_bytes_bound_u64 > COVER_MAX_DECODE_RAW_BYTES as u64 {
        return None;
    }
    let exact_raw_bytes_u64 = if interlace == 0 {
        raw_bytes_bound_u64
    } else {
        let mut total = 0u64;
        for (x0, y0, dx, dy) in ADAM7_PASSES {
            if width > x0 && height > y0 {
                let pw = u64::from((width - x0).div_ceil(dx));
                let ph = u64::from((height - y0).div_ceil(dy));
                let prb = pw.checked_mul(bpp_bits)?.div_ceil(8);
                total = total.checked_add(ph.checked_mul(prb.checked_add(1)?)?)?;
            }
        }
        total
    };
    if exact_raw_bytes_u64 > raw_bytes_bound_u64 {
        return None;
    }
    Some(GuardedPngHeader {
        width,
        height,
        bit_depth,
        color_type,
        interlace,
        channels,
        raw_bytes_bound: raw_bytes_bound_u64 as usize,
        exact_raw_bytes: exact_raw_bytes_u64 as usize,
    })
}

fn inflate_zlib_bounded(zlib: &[u8], header: &GuardedPngHeader) -> Option<Vec<u8>> {
    if zlib.len() < 6 {
        return None;
    }
    let (cmf, flg) = (zlib[0], zlib[1]);
    if (cmf & 0x0f) != 8
        || (cmf >> 4) > 7
        || !((u16::from(cmf) << 8) | u16::from(flg)).is_multiple_of(31)
        || (flg & 0x20) != 0
    {
        return None;
    }
    let expected_adler = u32::from_be_bytes([
        zlib[zlib.len() - 4],
        zlib[zlib.len() - 3],
        zlib[zlib.len() - 2],
        zlib[zlib.len() - 1],
    ]);
    let raw = inflate_deflate_bounded(&zlib[2..zlib.len() - 4], header.raw_bytes_bound).ok()?;
    if raw.len() != header.exact_raw_bytes || adler32(&raw) != expected_adler {
        return None;
    }
    Some(raw)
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

fn unfilter_pass(
    raw: &[u8],
    offset: &mut usize,
    pass_h: usize,
    bpp: usize,
    row_bytes: usize,
) -> Option<Vec<u8>> {
    let mut out = vec![0u8; pass_h.checked_mul(row_bytes)?];
    for y in 0..pass_h {
        let filter = *raw.get(*offset)?;
        *offset += 1;
        let src = raw.get(*offset..(*offset).checked_add(row_bytes)?)?;
        *offset += row_bytes;
        let dst_start = y * row_bytes;
        for x in 0..row_bytes {
            let left = if x >= bpp { out[dst_start + x - bpp] } else { 0 };
            let up = if y > 0 { out[(y - 1) * row_bytes + x] } else { 0 };
            let up_left = if y > 0 && x >= bpp {
                out[(y - 1) * row_bytes + x - bpp]
            } else {
                0
            };
            out[dst_start + x] = match filter {
                0 => src[x],
                1 => src[x].wrapping_add(left),
                2 => src[x].wrapping_add(up),
                3 => src[x].wrapping_add(((u16::from(left) + u16::from(up)) >> 1) as u8),
                4 => src[x].wrapping_add(paeth(left, up, up_left)),
                _ => return None,
            };
        }
    }
    Some(out)
}

fn unpack_sample(row: &[u8], idx: usize, bit_depth: u8) -> u16 {
    match bit_depth {
        1 => u16::from((row[idx / 8] >> (7 - (idx % 8))) & 0x01),
        2 => u16::from((row[idx / 4] >> (6 - (idx % 4) * 2)) & 0x03),
        4 => u16::from((row[idx / 2] >> (4 - (idx % 2) * 4)) & 0x0f),
        8 => u16::from(row[idx]),
        16 => u16::from_be_bytes([row[idx * 2], row[idx * 2 + 1]]),
        _ => 0,
    }
}

fn scale_to_u8(sample: u16, bit_depth: u8) -> u8 {
    match bit_depth {
        1 => if sample != 0 { 255 } else { 0 },
        2 => (sample * 85) as u8,
        4 => (sample * 17) as u8,
        8 => sample as u8,
        16 => (sample >> 8) as u8,
        _ => 0,
    }
}

#[allow(clippy::too_many_arguments)]
fn expand_pass_to_rgba(
    scanlines: &[u8],
    row_bytes: usize,
    pass_w: u32,
    pass_h: u32,
    pass: (u32, u32, u32, u32),
    header: &GuardedPngHeader,
    palette: Option<&[u8]>,
    trns: Option<&[u8]>,
    rgba: &mut [u8],
) -> Option<()> {
    let (x0, y0, dx, dy) = pass;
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
    for py in 0..pass_h {
        let row = &scanlines[(py as usize) * row_bytes..(py as usize + 1) * row_bytes];
        let oy = y0 + py * dy;
        for px in 0..pass_w {
            let ox = x0 + px * dx;
            let x = px as usize;
            let px_rgba = match header.color_type {
                0 => {
                    let raw = unpack_sample(row, x, header.bit_depth);
                    let g = scale_to_u8(raw, header.bit_depth);
                    let a = if trns_gray == Some(raw) { 0 } else { 255 };
                    [g, g, g, a]
                }
                2 => {
                    let r = unpack_sample(row, x * 3, header.bit_depth);
                    let g = unpack_sample(row, x * 3 + 1, header.bit_depth);
                    let b = unpack_sample(row, x * 3 + 2, header.bit_depth);
                    let a = if trns_rgb == Some((r, g, b)) { 0 } else { 255 };
                    [
                        scale_to_u8(r, header.bit_depth),
                        scale_to_u8(g, header.bit_depth),
                        scale_to_u8(b, header.bit_depth),
                        a,
                    ]
                }
                3 => {
                    let idx = unpack_sample(row, x, header.bit_depth) as usize;
                    let pal = palette?;
                    if idx * 3 + 2 >= pal.len() {
                        return None;
                    }
                    let a = trns.and_then(|t| t.get(idx).copied()).unwrap_or(255);
                    [pal[idx * 3], pal[idx * 3 + 1], pal[idx * 3 + 2], a]
                }
                4 => {
                    let g = scale_to_u8(unpack_sample(row, x * 2, header.bit_depth), header.bit_depth);
                    let a = scale_to_u8(unpack_sample(row, x * 2 + 1, header.bit_depth), header.bit_depth);
                    [g, g, g, a]
                }
                6 => [
                    scale_to_u8(unpack_sample(row, x * 4, header.bit_depth), header.bit_depth),
                    scale_to_u8(unpack_sample(row, x * 4 + 1, header.bit_depth), header.bit_depth),
                    scale_to_u8(unpack_sample(row, x * 4 + 2, header.bit_depth), header.bit_depth),
                    scale_to_u8(unpack_sample(row, x * 4 + 3, header.bit_depth), header.bit_depth),
                ],
                _ => return None,
            };
            let dst = ((oy as usize) * (header.width as usize) + (ox as usize)) * 4;
            rgba[dst..dst + 4].copy_from_slice(&px_rgba);
        }
    }
    Some(())
}

/// 엄격 PNG 사전 검사 및 상한 bounded inflate 후 RGBA8로 디코드한다.
/// 보조 청크(`iCCP`, `tEXt`, `zTXt`, `iTXt`, `eXIf`, `gAMA` 등)는 해제하지 않고 건너뛴다.
pub fn decode_guarded_png(body: &[u8]) -> Option<(RgbaImage, bool)> {
    let header = read_png_header(body)?;
    let mut idat_ranges: Vec<(usize, usize)> = Vec::new();
    let mut idat_len = 0usize;
    let mut saw_idat = false;
    let mut palette: Option<&[u8]> = None;
    let mut trns: Option<&[u8]> = None;
    let mut ended = false;
    let mut offset = PNG_IHDR_END;

    while !ended && offset + 12 <= body.len() {
        let len = u32::from_be_bytes([
            body[offset],
            body[offset + 1],
            body[offset + 2],
            body[offset + 3],
        ]) as usize;
        let data_start = offset + 8;
        if len > body.len() - data_start - 4 {
            return None;
        }
        let ctype = &body[offset + 4..data_start];
        let chunk_end = data_start + len + 4;
        match ctype {
            b"IHDR" | b"acTL" | b"fcTL" | b"fdAT" => return None,
            b"IDAT" => {
                saw_idat = true;
                if len > 0 {
                    idat_ranges.push((data_start, data_start + len));
                    idat_len = idat_len.checked_add(len)?;
                }
            }
            b"PLTE" => {
                if palette.is_some()
                    || len == 0
                    || !len.is_multiple_of(3)
                    || len > PNG_MAX_PALETTE_BYTES
                {
                    return None;
                }
                palette = Some(&body[data_start..data_start + len]);
            }
            b"tRNS" => {
                if trns.is_some() || len > PNG_MAX_TRANSPARENCY_BYTES {
                    return None;
                }
                trns = Some(&body[data_start..data_start + len]);
            }
            b"IEND" => {
                if len != 0 {
                    return None;
                }
                ended = true;
            }
            _ => {}
        }
        offset = chunk_end;
    }

    if !ended || !saw_idat || idat_len == 0 {
        return None;
    }
    if header.color_type == 3 && palette.is_none() {
        return None;
    }
    let mut idat = Vec::with_capacity(idat_len);
    for (s, e) in idat_ranges {
        idat.extend_from_slice(&body[s..e]);
    }
    let raw = inflate_zlib_bounded(&idat, &header)?;
    let bpp = (header.channels * usize::from(header.bit_depth) / 8).max(1);
    let mut rgba = vec![0u8; (header.width as usize) * (header.height as usize) * 4];
    let mut cursor = 0usize;

    if header.interlace == 0 {
        let row_bytes = ((header.width as usize) * header.channels * usize::from(header.bit_depth))
            .div_ceil(8);
        let scanlines = unfilter_pass(&raw, &mut cursor, header.height as usize, bpp, row_bytes)?;
        expand_pass_to_rgba(
            &scanlines,
            row_bytes,
            header.width,
            header.height,
            (0, 0, 1, 1),
            &header,
            palette,
            trns,
            &mut rgba,
        )?;
    } else {
        for pass @ (x0, y0, dx, dy) in ADAM7_PASSES {
            if header.width > x0 && header.height > y0 {
                let pw = (header.width - x0).div_ceil(dx);
                let ph = (header.height - y0).div_ceil(dy);
                let row_bytes = ((pw as usize) * header.channels * usize::from(header.bit_depth))
                    .div_ceil(8);
                let scanlines = unfilter_pass(&raw, &mut cursor, ph as usize, bpp, row_bytes)?;
                expand_pass_to_rgba(
                    &scanlines, row_bytes, pw, ph, pass, &header, palette, trns, &mut rgba,
                )?;
            }
        }
    }

    let has_alpha = matches!(header.color_type, 4 | 6)
        || (header.color_type == 3 && trns.is_some())
        || (header.color_type == 0 && trns.is_some_and(|t| t.len() == 2))
        || (header.color_type == 2 && trns.is_some_and(|t| t.len() == 6));
    Some((
        RgbaImage {
            width: header.width,
            height: header.height,
            data: rgba,
        },
        has_alpha,
    ))
}

fn decode_guarded(body: &[u8], format: CoverFormat) -> Option<DecodedCover> {
    match format {
        CoverFormat::Png => decode_guarded_png(body).map(|(image, has_alpha)| DecodedCover {
            image,
            has_alpha,
        }),
        CoverFormat::Jpeg => decode_jpeg(body).ok().map(|image| DecodedCover {
            image,
            has_alpha: false,
        }),
    }
}

fn resize_to_width(img: &RgbaImage, target_width: u32) -> RgbaImage {
    let dst_w = target_width;
    let dst_h = ((u64::from(img.height) * u64::from(target_width) + u64::from(img.width) / 2)
        / u64::from(img.width))
    .max(1) as u32;
    let (sw, sh) = (img.width as usize, img.height as usize);
    let (dw, dh) = (dst_w as usize, dst_h as usize);
    let mut out = vec![0u8; dw * dh * 4];
    for dy in 0..dh {
        let sy = (((dy as f64) + 0.5) * (sh as f64) / (dh as f64) - 0.5)
            .clamp(0.0, (sh - 1) as f64);
        let y0 = sy.floor() as usize;
        let y1 = (y0 + 1).min(sh - 1);
        let fy = sy - (y0 as f64);
        let fy0 = 1.0 - fy;
        for dx in 0..dw {
            let sx = (((dx as f64) + 0.5) * (sw as f64) / (dw as f64) - 0.5)
                .clamp(0.0, (sw - 1) as f64);
            let x0 = sx.floor() as usize;
            let x1 = (x0 + 1).min(sw - 1);
            let fx = sx - (x0 as f64);
            let fx0 = 1.0 - fx;

            let i00 = (y0 * sw + x0) * 4;
            let i10 = (y0 * sw + x1) * 4;
            let i01 = (y1 * sw + x0) * 4;
            let i11 = (y1 * sw + x1) * 4;
            let dst = (dy * dw + dx) * 4;
            for c in 0..4 {
                let top = f64::from(img.data[i00 + c]) * fx0 + f64::from(img.data[i10 + c]) * fx;
                let bot = f64::from(img.data[i01 + c]) * fx0 + f64::from(img.data[i11 + c]) * fx;
                out[dst + c] = (top * fy0 + bot * fy).round().clamp(0.0, 255.0) as u8;
            }
        }
    }
    RgbaImage {
        width: dst_w,
        height: dst_h,
        data: out,
    }
}

fn has_visible_transparency(img: &RgbaImage) -> bool {
    let pixel_count = (img.width as usize).saturating_mul(img.height as usize);
    if pixel_count == 0 {
        return false;
    }
    let step = (pixel_count / 4096).max(1);
    let mut pixel = 0usize;
    while pixel < pixel_count {
        if img.data[pixel * 4 + 3] < 255 {
            return true;
        }
        pixel += step;
    }
    false
}

fn encode_cover(img: &RgbaImage, keep_png: bool) -> Option<CoverTranscodeResult> {
    if keep_png {
        return Some(CoverTranscodeResult {
            body: encode_png_rgba(img),
            content_type: "image/png",
            width: img.width,
            height: img.height,
        });
    }
    let body = encode_jpeg_rgba(img, COVER_JPEG_QUALITY)?;
    Some(CoverTranscodeResult {
        body,
        content_type: "image/jpeg",
        width: img.width,
        height: img.height,
    })
}

/// 폭 지정 표지를 목표 폭으로 축소·재인코드한다(원본 폭 `<= target_width` 또는 미지원 포맷은 `None`).
pub fn transcode_cover_to_width(
    body: &[u8],
    content_type: &str,
    target_width: u32,
) -> Option<CoverTranscodeResult> {
    if !is_eligible_content_type(content_type) || target_width < 1 {
        return None;
    }
    let format = sniff_cover_format(body)?;
    let decoded = decode_guarded(body, format)?;
    if decoded.image.width <= target_width {
        return None;
    }
    let keep_png =
        format == CoverFormat::Png && decoded.has_alpha && has_visible_transparency(&decoded.image);
    let resized = resize_to_width(&decoded.image, target_width);
    encode_cover(&resized, keep_png)
}

/// 폭 축소(선택) 또는 동일 크기 재압축으로 바이트를 줄이며, 원본보다 작아질 때만 결과를 반환한다.
pub fn optimize_cover_bytes(
    body: &[u8],
    content_type: &str,
    target_width: Option<u32>,
) -> Option<CoverTranscodeResult> {
    if !is_eligible_content_type(content_type) {
        return None;
    }
    let format = sniff_cover_format(body)?;
    let decoded = decode_guarded(body, format)?;
    let keep_png =
        format == CoverFormat::Png && decoded.has_alpha && has_visible_transparency(&decoded.image);
    let resized;
    let output = match target_width {
        Some(tw) if tw >= 1 && decoded.image.width > tw => {
            resized = resize_to_width(&decoded.image, tw);
            &resized
        }
        _ => &decoded.image,
    };
    let encoded = encode_cover(output, keep_png)?;
    if encoded.body.len() < body.len() {
        Some(encoded)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::production_collaboration::gzip_response::deflate_fixed_huffman;
    use toonstudio_rust_db::checksum_crypto::crc32_ieee;

    fn png_chunk(ctype: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(12 + data.len());
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(ctype);
        out.extend_from_slice(data);
        out.extend_from_slice(&crc32_ieee(&out[4..]).to_be_bytes());
        out
    }

    fn zlib_compress(raw: &[u8]) -> Vec<u8> {
        let deflated = deflate_fixed_huffman(raw);
        let mut z = Vec::with_capacity(6 + deflated.len());
        z.extend_from_slice(&[0x78, 0x01]);
        z.extend_from_slice(&deflated);
        z.extend_from_slice(&adler32(raw).to_be_bytes());
        z
    }

    fn make_png(w: u32, h: u32, depth: u8, ctype: u8, interlace: u8, extra: &[Vec<u8>], raw: &[u8]) -> Vec<u8> {
        let mut ihdr = [0u8; 13];
        ihdr[0..4].copy_from_slice(&w.to_be_bytes());
        ihdr[4..8].copy_from_slice(&h.to_be_bytes());
        (ihdr[8], ihdr[9], ihdr[12]) = (depth, ctype, interlace);
        let mut out = PNG_SIGNATURE.to_vec();
        out.extend_from_slice(&png_chunk(b"IHDR", &ihdr));
        for c in extra { out.extend_from_slice(c); }
        out.extend_from_slice(&png_chunk(b"IDAT", &zlib_compress(raw)));
        out.extend_from_slice(&png_chunk(b"IEND", &[]));
        out
    }

    #[test]
    fn decodes_palette_trns_adam7_and_rejects_png_bombs_and_lied_mime() {
        // Indexed color_type=3 + PLTE + tRNS alpha preserved -> clean PNG output
        let plte = png_chunk(b"PLTE", &[255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30]);
        let trns = png_chunk(b"tRNS", &[255, 100]);
        let mut raw = Vec::new();
        for y in 0..32u8 {
            raw.push(0); // None filter
            for x in 0..64u8 { raw.push((x + y) & 3); }
        }
        let indexed = make_png(64, 32, 8, 3, 0, &[plte, trns], &raw);
        let out = transcode_cover_to_width(&indexed, "image/png", 32).expect("palette trns");
        assert_eq!(out.content_type, "image/png");
        assert_eq!((out.width, out.height), (32, 16));
        let (dec, has_alpha) = decode_guarded_png(&out.body).expect("re-decode");
        assert!(has_alpha);
        assert!(dec.data.as_chunks::<4>().0.iter().any(|px| px[3] < 255));

        // Adam7 interlaced 8-bit grayscale (17x13)
        let mut adam7_raw = Vec::new();
        for (x0, y0, dx, dy) in ADAM7_PASSES {
            if 17 > x0 && 13 > y0 {
                let (pw, ph) = ((17 - x0).div_ceil(dx), (13 - y0).div_ceil(dy));
                for _ in 0..ph {
                    adam7_raw.push(0);
                    adam7_raw.extend(std::iter::repeat_n(180u8, pw as usize));
                }
            }
        }
        let interlaced = make_png(17, 13, 8, 0, 1, &[], &adam7_raw);
        let (i_img, i_alpha) = decode_guarded_png(&interlaced).expect("adam7");
        assert!(!i_alpha);
        assert_eq!((i_img.width, i_img.height), (17, 13));
        assert_eq!(&i_img.data[0..4], &[180, 180, 180, 255]);

        // 16MP / 64MiB PNG header bounds
        let header_only = |w: u32, h: u32, depth: u8, ctype: u8| {
            let mut b = PNG_SIGNATURE.to_vec();
            let mut ihdr = [0u8; 13];
            ihdr[0..4].copy_from_slice(&w.to_be_bytes());
            ihdr[4..8].copy_from_slice(&h.to_be_bytes());
            (ihdr[8], ihdr[9]) = (depth, ctype);
            b.extend_from_slice(&png_chunk(b"IHDR", &ihdr));
            b
        };
        assert!(read_png_header(&header_only(65_535, 244, 8, 6)).is_some());
        assert!(read_png_header(&header_only(4_001, 4_000, 8, 0)).is_none());
        assert!(read_png_header(&header_only(65_535, 245, 8, 0)).is_none());
        assert!(read_png_header(&header_only(2_047, 4_096, 16, 6)).is_some());
        assert!(read_png_header(&header_only(2_048, 4_096, 16, 6)).is_none());

        // IDAT bomb (1x1 header claiming 2 raw bytes, actually inflates 16 KiB) rejected
        let bomb = make_png(1, 1, 8, 0, 0, &[], &vec![0u8; 16_384]);
        assert!(decode_guarded_png(&bomb).is_none());

        // Lied Content-Type: TIFF with fake IHDR rejected; WebP/AVIF/GIF return None
        let mut fake_tiff = vec![b'I', b'I', 42, 0, 32, 0, 0, 0];
        fake_tiff.extend_from_slice(&png_chunk(b"IHDR", &[0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]));
        assert!(transcode_cover_to_width(&fake_tiff, "image/png", 160).is_none());
        let webp = b"RIFF\x00\x00\x00\x00WEBP";
        assert!(transcode_cover_to_width(webp, "image/webp", 160).is_none());
        assert!(optimize_cover_bytes(webp, "image/avif", None).is_none());
        assert!(optimize_cover_bytes(webp, "image/gif", None).is_none());
    }

    #[test]
    fn jpeg_encode_roundtrip_preserves_colors_and_never_upscales() {
        let mut data = Vec::with_capacity(64 * 48 * 4);
        for y in 0..48u32 {
            for x in 0..64u32 {
                data.extend_from_slice(&[((x * 4) as u8), ((y * 5) as u8), 120, 255]);
            }
        }
        let img = RgbaImage { width: 64, height: 48, data };
        let jpg_q100 = encode_jpeg_rgba(&img, 100).expect("q100");
        let jpg_q82 = encode_jpeg_rgba(&img, COVER_JPEG_QUALITY).expect("q82");
        assert!(jpg_q82.len() < jpg_q100.len());

        // Never upscale when target_width >= width
        assert!(transcode_cover_to_width(&jpg_q82, "image/jpeg", 64).is_none());
        assert!(transcode_cover_to_width(&jpg_q82, "image/jpeg", 320).is_none());

        // optimize_cover_bytes shrinks q100 -> q82 at same size and ignores upscaling target_width
        let opt = optimize_cover_bytes(&jpg_q100, "image/jpeg", Some(320)).expect("shrink q100");
        assert_eq!((opt.width, opt.height), (64, 48));
        assert!(opt.body.len() < jpg_q100.len());

        // JPEG sent with lied Content-Type: image/png is still decoded by magic bytes
        let resized = transcode_cover_to_width(&jpg_q82, "image/png", 32).expect("magic sniff");
        assert_eq!(resized.content_type, "image/jpeg");
        assert_eq!((resized.width, resized.height), (32, 24));

        // Pixel fidelity check on encode -> decode roundtrip
        let dec = decode_jpeg(&jpg_q82).expect("decode q82");
        assert_eq!((dec.width, dec.height), (64, 48));
        let mean_abs_err: f64 = img
            .data
            .as_chunks::<4>()
            .0
            .iter()
            .zip(dec.data.as_chunks::<4>().0.iter())
            .map(|(a, b)| {
                f64::from(a[0].abs_diff(b[0]))
                    + f64::from(a[1].abs_diff(b[1]))
                    + f64::from(a[2].abs_diff(b[2]))
            })
            .sum::<f64>()
            / (64.0 * 48.0 * 3.0);
        assert!(mean_abs_err < 5.0, "unexpected JPEG roundtrip error: {mean_abs_err}");
    }
}
