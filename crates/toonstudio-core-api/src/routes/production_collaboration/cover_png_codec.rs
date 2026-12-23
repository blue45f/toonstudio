#![forbid(unsafe_code)]
//! 순수 안전 Rust PNG 디코더(엄격 청크/CRC/APNG 차단)·이중선형 리사이저·8비트 RGBA PNG 인코더.

use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use crate::gzip_inflate::inflate_gzip;

use super::gzip_response::deflate_fixed_huffman;

pub const PNG_SIGNATURE: [u8; 8] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
pub const MAX_COVER_DIMENSION: u32 = 4_096;
pub const MAX_COVER_PIXELS: u64 = 12_000_000;
pub const MAX_DECODE_RAW_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_COVER_EDGE: u32 = 512;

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
pub struct RgbaImage {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
}

pub fn adler32(data: &[u8]) -> u32 {
    const MOD: u32 = 65_521;
    let mut s1: u32 = 1;
    let mut s2: u32 = 0;
    for chunk in data.chunks(5_552) {
        for &b in chunk {
            s1 += u32::from(b);
            s2 += s1;
        }
        s1 %= MOD;
        s2 %= MOD;
    }
    (s2 << 16) | s1
}

fn channels_for_color_type(color_type: u8, bit_depth: u8) -> Result<usize, &'static str> {
    let valid = match color_type {
        0 => matches!(bit_depth, 1 | 2 | 4 | 8 | 16),
        2 => matches!(bit_depth, 8 | 16),
        3 => matches!(bit_depth, 1 | 2 | 4 | 8),
        4 => matches!(bit_depth, 8 | 16),
        6 => matches!(bit_depth, 8 | 16),
        _ => false,
    };
    if !valid {
        return Err("invalid png color type or bit depth");
    }
    Ok(match color_type {
        0 | 3 => 1,
        2 => 3,
        4 => 2,
        6 => 4,
        _ => unreachable!(),
    })
}

fn expected_raw_len(
    width: u32,
    height: u32,
    channels: usize,
    bit_depth: u8,
    interlace: u8,
) -> Result<usize, &'static str> {
    let bits_per_pixel = channels * usize::from(bit_depth);
    let mut total = 0usize;
    if interlace == 0 {
        let row_bytes = (width as usize)
            .checked_mul(bits_per_pixel)
            .ok_or("row overflow")?
            .div_ceil(8);
        total = (height as usize)
            .checked_mul(row_bytes + 1)
            .ok_or("raw size overflow")?;
    } else {
        for (x0, y0, dx, dy) in ADAM7_PASSES {
            if width > x0 && height > y0 {
                let pw = (width - x0).div_ceil(dx) as usize;
                let ph = (height - y0).div_ceil(dy) as usize;
                let row_bytes = pw
                    .checked_mul(bits_per_pixel)
                    .ok_or("row overflow")?
                    .div_ceil(8);
                let pass_bytes = ph.checked_mul(row_bytes + 1).ok_or("raw size overflow")?;
                total = total.checked_add(pass_bytes).ok_or("raw size overflow")?;
            }
        }
    }
    if total > MAX_DECODE_RAW_BYTES {
        return Err("png raw bytes exceed limit");
    }
    Ok(total)
}

fn inflate_zlib_checked(zlib: &[u8], expected_len: usize) -> Result<Vec<u8>, &'static str> {
    if zlib.len() < 6 {
        return Err("zlib stream too short");
    }
    let cmf = zlib[0];
    let flg = zlib[1];
    if (cmf & 0x0f) != 8 || (cmf >> 4) > 7 {
        return Err("unsupported zlib compression method");
    }
    if !((u16::from(cmf) << 8) | u16::from(flg)).is_multiple_of(31) {
        return Err("invalid zlib header checksum");
    }
    if (flg & 0x20) != 0 {
        return Err("preset zlib dictionary not allowed");
    }
    let expected_adler = u32::from_be_bytes([
        zlib[zlib.len() - 4],
        zlib[zlib.len() - 3],
        zlib[zlib.len() - 2],
        zlib[zlib.len() - 1],
    ]);
    let deflate = &zlib[2..zlib.len() - 4];
    let mut gz = Vec::with_capacity(deflate.len() + 18);
    gz.extend_from_slice(&[0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0x00, 0xff]);
    gz.extend_from_slice(deflate);
    gz.extend_from_slice(&[0u8; 8]);
    let raw = inflate_gzip(&gz)?;
    if raw.len() != expected_len {
        return Err("png inflated length mismatch");
    }
    if adler32(&raw) != expected_adler {
        return Err("png zlib adler32 mismatch");
    }
    Ok(raw)
}

fn paeth(a: u8, b: u8, c: u8) -> u8 {
    let ia = i32::from(a);
    let ib = i32::from(b);
    let ic = i32::from(c);
    let p = ia + ib - ic;
    let pa = (p - ia).abs();
    let pb = (p - ib).abs();
    let pc = (p - ic).abs();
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
    pass_w: usize,
    pass_h: usize,
    bpp: usize,
    row_bytes: usize,
) -> Result<Vec<u8>, &'static str> {
    let mut out = vec![0u8; pass_h * row_bytes];
    let _ = pass_w;
    for y in 0..pass_h {
        let filter = *raw.get(*offset).ok_or("truncated scanline")?;
        *offset += 1;
        let src = raw
            .get(*offset..*offset + row_bytes)
            .ok_or("truncated scanline")?;
        *offset += row_bytes;
        let dst_start = y * row_bytes;
        for x in 0..row_bytes {
            let left = if x >= bpp {
                out[dst_start + x - bpp]
            } else {
                0
            };
            let up = if y > 0 {
                out[(y - 1) * row_bytes + x]
            } else {
                0
            };
            let up_left = if y > 0 && x >= bpp {
                out[(y - 1) * row_bytes + x - bpp]
            } else {
                0
            };
            let recon = match filter {
                0 => src[x],
                1 => src[x].wrapping_add(left),
                2 => src[x].wrapping_add(up),
                3 => src[x].wrapping_add(((u16::from(left) + u16::from(up)) >> 1) as u8),
                4 => src[x].wrapping_add(paeth(left, up, up_left)),
                _ => return Err("invalid png scanline filter"),
            };
            out[dst_start + x] = recon;
        }
    }
    Ok(out)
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
        1 => {
            if sample != 0 {
                255
            } else {
                0
            }
        }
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
    x0: u32,
    y0: u32,
    dx: u32,
    dy: u32,
    full_w: u32,
    color_type: u8,
    bit_depth: u8,
    palette: Option<&[u8]>,
    trns: Option<&[u8]>,
    rgba: &mut [u8],
) -> Result<(), &'static str> {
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
            let pixel = match color_type {
                0 => {
                    let raw = unpack_sample(row, x, bit_depth);
                    let g = scale_to_u8(raw, bit_depth);
                    let a = if trns_gray == Some(raw) { 0 } else { 255 };
                    [g, g, g, a]
                }
                2 => {
                    let r_raw = unpack_sample(row, x * 3, bit_depth);
                    let g_raw = unpack_sample(row, x * 3 + 1, bit_depth);
                    let b_raw = unpack_sample(row, x * 3 + 2, bit_depth);
                    let a = if trns_rgb == Some((r_raw, g_raw, b_raw)) {
                        0
                    } else {
                        255
                    };
                    [
                        scale_to_u8(r_raw, bit_depth),
                        scale_to_u8(g_raw, bit_depth),
                        scale_to_u8(b_raw, bit_depth),
                        a,
                    ]
                }
                3 => {
                    let idx = unpack_sample(row, x, bit_depth) as usize;
                    let pal = palette.ok_or("missing PLTE")?;
                    if idx * 3 + 2 >= pal.len() {
                        return Err("palette index out of range");
                    }
                    let a = trns.and_then(|t| t.get(idx).copied()).unwrap_or(255);
                    [pal[idx * 3], pal[idx * 3 + 1], pal[idx * 3 + 2], a]
                }
                4 => {
                    let g = scale_to_u8(unpack_sample(row, x * 2, bit_depth), bit_depth);
                    let a = scale_to_u8(unpack_sample(row, x * 2 + 1, bit_depth), bit_depth);
                    [g, g, g, a]
                }
                6 => [
                    scale_to_u8(unpack_sample(row, x * 4, bit_depth), bit_depth),
                    scale_to_u8(unpack_sample(row, x * 4 + 1, bit_depth), bit_depth),
                    scale_to_u8(unpack_sample(row, x * 4 + 2, bit_depth), bit_depth),
                    scale_to_u8(unpack_sample(row, x * 4 + 3, bit_depth), bit_depth),
                ],
                _ => return Err("unsupported png color type"),
            };
            let dst = ((oy as usize) * (full_w as usize) + (ox as usize)) * 4;
            rgba[dst..dst + 4].copy_from_slice(&pixel);
        }
    }
    Ok(())
}

/// 엄격 PNG 검증(시그니처·CRC·청크 순서·APNG 차단·해상도/화소 상한) 후 RGBA8로 디코드한다.
pub fn decode_png(bytes: &[u8]) -> Result<RgbaImage, &'static str> {
    if bytes.len() < 57 || bytes[..8] != PNG_SIGNATURE {
        return Err("invalid png signature or length");
    }
    let mut offset = 8usize;
    let mut width = 0u32;
    let mut height = 0u32;
    let mut bit_depth = 0u8;
    let mut color_type = 0u8;
    let mut interlace = 0u8;
    let mut channels = 0usize;
    let mut palette: Option<&[u8]> = None;
    let mut trns: Option<&[u8]> = None;
    let mut idat = Vec::new();
    let mut saw_idat = false;
    let mut idat_ended = false;
    let mut saw_iend = false;

    while offset < bytes.len() {
        if bytes.len() - offset < 12 {
            return Err("truncated png chunk");
        }
        let len = u32::from_be_bytes([
            bytes[offset],
            bytes[offset + 1],
            bytes[offset + 2],
            bytes[offset + 3],
        ]) as usize;
        let end = offset
            .checked_add(12)
            .and_then(|v| v.checked_add(len))
            .ok_or("png chunk length overflow")?;
        if end > bytes.len() {
            return Err("png chunk exceeds buffer");
        }
        let ctype = &bytes[offset + 4..offset + 8];
        if !ctype.iter().all(u8::is_ascii_alphabetic) {
            return Err("invalid png chunk name");
        }
        let stored_crc = u32::from_be_bytes([
            bytes[end - 4],
            bytes[end - 3],
            bytes[end - 2],
            bytes[end - 1],
        ]);
        if crc32_ieee(&bytes[offset + 4..end - 4]) != stored_crc {
            return Err("png chunk crc mismatch");
        }
        let data = &bytes[offset + 8..offset + 8 + len];
        if offset == 8 {
            if ctype != b"IHDR" || len != 13 {
                return Err("missing or invalid IHDR");
            }
            width = u32::from_be_bytes([data[0], data[1], data[2], data[3]]);
            height = u32::from_be_bytes([data[4], data[5], data[6], data[7]]);
            bit_depth = data[8];
            color_type = data[9];
            let compression = data[10];
            let filter_method = data[11];
            interlace = data[12];
            if width < 1
                || height < 1
                || width > MAX_COVER_DIMENSION
                || height > MAX_COVER_DIMENSION
                || u64::from(width) * u64::from(height) > MAX_COVER_PIXELS
                || compression != 0
                || filter_method != 0
                || (interlace != 0 && interlace != 1)
            {
                return Err("invalid png header bounds");
            }
            channels = channels_for_color_type(color_type, bit_depth)?;
        } else if ctype == b"IHDR" {
            return Err("duplicate IHDR");
        } else if matches!(ctype, b"acTL" | b"fcTL" | b"fdAT") {
            return Err("animated png rejected");
        } else if ctype == b"PLTE" {
            if saw_idat || palette.is_some() || !(3..=768).contains(&len) || !len.is_multiple_of(3) {
                return Err("invalid PLTE chunk");
            }
            palette = Some(data);
        } else if ctype == b"tRNS" {
            if saw_idat || trns.is_some() || len > 256 {
                return Err("invalid tRNS chunk");
            }
            trns = Some(data);
        } else if ctype == b"IDAT" {
            if idat_ended || (color_type == 3 && palette.is_none()) {
                return Err("invalid IDAT placement");
            }
            saw_idat = true;
            idat.extend_from_slice(data);
        } else if ctype == b"IEND" {
            if len != 0 || !saw_idat || idat.is_empty() || end != bytes.len() {
                return Err("invalid IEND chunk");
            }
            saw_iend = true;
            break;
        } else {
            if saw_idat {
                idat_ended = true;
            }
            if ctype[0].is_ascii_uppercase() {
                return Err("unknown critical png chunk");
            }
        }
        offset = end;
    }

    if !saw_iend {
        return Err("missing IEND chunk");
    }

    let expected_len = expected_raw_len(width, height, channels, bit_depth, interlace)?;
    let raw = inflate_zlib_checked(&idat, expected_len)?;
    let bpp = (channels * usize::from(bit_depth) / 8).max(1);
    let mut rgba = vec![0u8; (width as usize) * (height as usize) * 4];
    let mut cursor = 0usize;

    if interlace == 0 {
        let row_bytes = ((width as usize) * channels * usize::from(bit_depth)).div_ceil(8);
        let scanlines = unfilter_pass(
            &raw,
            &mut cursor,
            width as usize,
            height as usize,
            bpp,
            row_bytes,
        )?;
        expand_pass_to_rgba(
            &scanlines, row_bytes, width, height, 0, 0, 1, 1, width, color_type, bit_depth,
            palette, trns, &mut rgba,
        )?;
    } else {
        for (x0, y0, dx, dy) in ADAM7_PASSES {
            if width > x0 && height > y0 {
                let pw = (width - x0).div_ceil(dx);
                let ph = (height - y0).div_ceil(dy);
                let row_bytes = ((pw as usize) * channels * usize::from(bit_depth)).div_ceil(8);
                let scanlines = unfilter_pass(
                    &raw,
                    &mut cursor,
                    pw as usize,
                    ph as usize,
                    bpp,
                    row_bytes,
                )?;
                expand_pass_to_rgba(
                    &scanlines, row_bytes, pw, ph, x0, y0, dx, dy, width, color_type, bit_depth,
                    palette, trns, &mut rgba,
                )?;
            }
        }
    }

    Ok(RgbaImage {
        width,
        height,
        data: rgba,
    })
}

/// 긴 변이 `max_edge` 이하가 되도록 비율 유지 이중선형 보간 축소한다(확대 금지).
pub fn resize_cover(img: &RgbaImage, max_edge: u32) -> RgbaImage {
    let longest = img.width.max(img.height);
    if longest <= max_edge {
        return img.clone();
    }
    let scale = f64::from(max_edge) / f64::from(longest);
    let dst_w = (f64::from(img.width) * scale).round().max(1.0) as u32;
    let dst_h = (f64::from(img.height) * scale).round().max(1.0) as u32;
    let sw = img.width as usize;
    let sh = img.height as usize;
    let dw = dst_w as usize;
    let dh = dst_h as usize;
    let mut out = vec![0u8; dw * dh * 4];

    for dy in 0..dh {
        let sy = (((dy as f64) + 0.5) * (sh as f64) / (dh as f64) - 0.5).clamp(0.0, (sh - 1) as f64);
        let y0 = sy.floor() as usize;
        let y1 = (y0 + 1).min(sh - 1);
        let fy = sy - (y0 as f64);
        for dx in 0..dw {
            let sx =
                (((dx as f64) + 0.5) * (sw as f64) / (dw as f64) - 0.5).clamp(0.0, (sw - 1) as f64);
            let x0 = sx.floor() as usize;
            let x1 = (x0 + 1).min(sw - 1);
            let fx = sx - (x0 as f64);

            let i00 = (y0 * sw + x0) * 4;
            let i10 = (y0 * sw + x1) * 4;
            let i01 = (y1 * sw + x0) * 4;
            let i11 = (y1 * sw + x1) * 4;
            let dst = (dy * dw + dx) * 4;
            for c in 0..4 {
                let top = f64::from(img.data[i00 + c]) * (1.0 - fx)
                    + f64::from(img.data[i10 + c]) * fx;
                let bot = f64::from(img.data[i01 + c]) * (1.0 - fx)
                    + f64::from(img.data[i11 + c]) * fx;
                let v = top * (1.0 - fy) + bot * fy;
                out[dst + c] = v.round().clamp(0.0, 255.0) as u8;
            }
        }
    }
    RgbaImage {
        width: dst_w,
        height: dst_h,
        data: out,
    }
}

fn push_chunk(out: &mut Vec<u8>, ctype: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let crc_start = out.len();
    out.extend_from_slice(ctype);
    out.extend_from_slice(data);
    let crc = crc32_ieee(&out[crc_start..]);
    out.extend_from_slice(&crc.to_be_bytes());
}

/// 8비트 RGBA 이미지를 유효한 PNG(IHDR + zlib Fixed-Huffman IDAT + IEND)로 인코드한다.
pub fn encode_png_rgba(img: &RgbaImage) -> Vec<u8> {
    let w = img.width as usize;
    let h = img.height as usize;
    let row_bytes = w * 4;
    let mut raw = Vec::with_capacity(h * (row_bytes + 1));
    for y in 0..h {
        let row = &img.data[y * row_bytes..(y + 1) * row_bytes];
        raw.push(1u8); // Sub filter
        for x in 0..row_bytes {
            let left = if x >= 4 { row[x - 4] } else { 0 };
            raw.push(row[x].wrapping_sub(left));
        }
    }
    let deflated = deflate_fixed_huffman(&raw);
    let mut zlib = Vec::with_capacity(2 + deflated.len() + 4);
    zlib.extend_from_slice(&[0x78, 0x01]);
    zlib.extend_from_slice(&deflated);
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&img.width.to_be_bytes());
    ihdr[4..8].copy_from_slice(&img.height.to_be_bytes());
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    let mut out = Vec::with_capacity(8 + 25 + 12 + zlib.len() + 12);
    out.extend_from_slice(&PNG_SIGNATURE);
    push_chunk(&mut out, b"IHDR", &ihdr);
    push_chunk(&mut out, b"IDAT", &zlib);
    push_chunk(&mut out, b"IEND", &[]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn png_roundtrip_resize_preserves_alpha_and_rejects_corrupt_or_apng() {
        let mut data = Vec::with_capacity(1024 * 256 * 4);
        for _ in 0..(1024 * 256) {
            data.extend_from_slice(&[200, 100, 50, 96]);
        }
        let encoded = encode_png_rgba(&RgbaImage {
            width: 1024,
            height: 256,
            data,
        });
        let decoded = decode_png(&encoded).expect("decode png");
        assert_eq!((decoded.width, decoded.height), (1024, 256));
        let resized = resize_cover(&decoded, MAX_COVER_EDGE);
        assert_eq!((resized.width, resized.height), (512, 128));
        assert_eq!(&resized.data[0..4], &[200, 100, 50, 96]);

        let mut corrupt = encoded.clone();
        corrupt[29] ^= 1;
        assert!(decode_png(&corrupt).is_err());

        // Inject valid-CRC acTL chunk before IDAT -> must be rejected.
        let mut apng = Vec::new();
        apng.extend_from_slice(&encoded[..33]);
        push_chunk(&mut apng, b"acTL", &[0, 0, 0, 2, 0, 0, 0, 0]);
        apng.extend_from_slice(&encoded[33..]);
        assert!(decode_png(&apng).is_err());
    }
}
