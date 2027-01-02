//! PNG 헤더 검증, zlib 바운디드 해제, 언필터링 및 RGBA 확장 보조 모듈.

use crate::cover_png_codec::{adler32, PNG_SIGNATURE};
use crate::gzip_inflate::inflate_deflate_bounded;
use super::{
    GuardedPngHeader, ADAM7_PASSES, COVER_MAX_DECODE_PIXELS, COVER_MAX_DECODE_RAW_BYTES,
    PNG_IHDR_END,
};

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

pub(super) fn inflate_zlib_bounded(zlib: &[u8], header: &GuardedPngHeader) -> Option<Vec<u8>> {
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

pub(super) fn unfilter_pass(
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
pub(super) fn expand_pass_to_rgba(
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
