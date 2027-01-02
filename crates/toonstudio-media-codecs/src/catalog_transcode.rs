#![forbid(unsafe_code)]
//! 순수 안전 Rust 표지 이미지 사전 검사·디코드(PNG/JPEG)·이중선형 축소·재인코드 파이프라인.

use crate::catalog_jpeg::{decode_jpeg, encode_jpeg_rgba};
use crate::cover_png_codec::{encode_png_rgba, RgbaImage, PNG_SIGNATURE};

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

#[path = "catalog_transcode_png.rs"]
mod png_decode;
pub use png_decode::read_png_header;
use png_decode::{expand_pass_to_rgba, inflate_zlib_bounded, unfilter_pass};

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
#[path = "catalog_transcode_tests.rs"]
mod tests;
