#![forbid(unsafe_code)]
//! 순수 Rust 엄격 PNG·JPEG·정지 WebP 래스터 검사기 및 표준 Base64 디코더.

use crate::crypto::base64_encode;

const MAX_RASTER_DIM: u32 = 16_384;
const MAX_RASTER_PIXELS: u64 = 16_777_216;
const MAX_JPEG_SEGMENTS: usize = 4_096;
const MAX_WEBP_CHUNKS: usize = 8_192;

pub(super) struct InspectedRaster {
    pub mime: &'static str,
    pub width: u32,
    pub height: u32,
}

pub(super) fn decode_canonical_base64(input: &str) -> Option<Vec<u8>> {
    let b = input.as_bytes();
    if b.is_empty() || !b.len().is_multiple_of(4) {
        return None;
    }
    let mut out = Vec::with_capacity((b.len() / 4) * 3);
    let val = |c: u8| match c {
        b'A'..=b'Z' => Some(c - b'A'),
        b'a'..=b'z' => Some(c - b'a' + 26),
        b'0'..=b'9' => Some(c - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    };
    for (idx, ch) in b.as_chunks::<4>().0.iter().enumerate() {
        let last = (idx + 1) * 4 == b.len();
        let (v0, v1) = (val(ch[0])?, val(ch[1])?);
        out.push((v0 << 2) | (v1 >> 4));
        if ch[2] == b'=' {
            if !last || ch[3] != b'=' { return None; }
            break;
        }
        let v2 = val(ch[2])?;
        out.push(((v1 & 0x0f) << 4) | (v2 >> 2));
        if ch[3] == b'=' {
            if !last { return None; }
            break;
        }
        let v3 = val(ch[3])?;
        out.push(((v2 & 0x03) << 6) | v3);
    }
    if base64_encode(&out) != input {
        return None;
    }
    Some(out)
}

fn crc32_ieee(data: &[u8]) -> u32 {
    let mut crc = 0xffff_ffffu32;
    for &byte in data {
        crc ^= u32::from(byte);
        for _ in 0..8 {
            crc = if crc & 1 != 0 { 0xedb8_8320 ^ (crc >> 1) } else { crc >> 1 };
        }
    }
    !crc
}

pub(super) fn inspect_comfy_input_raster_bytes(bytes: &[u8]) -> Result<InspectedRaster, &'static str> {
    if bytes.is_empty() || bytes.len() > 16_000_000 {
        return Err("업로드 이미지는 16MB 이하의 파일만 허용돼요.");
    }
    let (mime, width, height) = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        let (w, h) = inspect_strict_png(bytes)?;
        ("image/png", w, h)
    } else if bytes.len() >= 3 && bytes[0..3] == [0xff, 0xd8, 0xff] {
        let (w, h) = inspect_strict_jpeg(bytes)?;
        ("image/jpeg", w, h)
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        let (w, h) = inspect_strict_static_webp(bytes)?;
        ("image/webp", w, h)
    } else {
        return Err("PNG·JPEG·WebP 래스터 이미지만 ComfyUI 입력으로 업로드할 수 있어요.");
    };
    if width < 1 || height < 1 || width > MAX_RASTER_DIM || height > MAX_RASTER_DIM || u64::from(width) * u64::from(height) > MAX_RASTER_PIXELS {
        return Err("업로드 이미지 해상도가 허용 범위(최대 16,384px · 16MP)를 넘었어요.");
    }
    Ok(InspectedRaster { mime, width, height })
}

fn inspect_strict_png(bytes: &[u8]) -> Result<(u32, u32), &'static str> {
    if bytes.len() < 57 { return Err("PNG 파일 헤더가 손상되었어요."); }
    let (mut off, mut dims, mut idat, mut idat_bytes, mut idat_ended, mut pal, mut ct) = (8usize, None, false, 0usize, false, false, 255u8);
    while off < bytes.len() {
        if bytes.len() - off < 12 { return Err("PNG 블록이 잘렸어요."); }
        let len = u32::from_be_bytes(bytes[off..off + 4].try_into().unwrap()) as usize;
        let end = off.checked_add(12).and_then(|v| v.checked_add(len)).ok_or("PNG 경계 오류")?;
        if end > bytes.len() { return Err("PNG 블록 경계가 올바르지 않아요."); }
        let kind = &bytes[off + 4..off + 8];
        if !kind.iter().all(u8::is_ascii_alphabetic) { return Err("PNG 블록 이름이 올바르지 않아요."); }
        let crc = u32::from_be_bytes(bytes[end - 4..end].try_into().unwrap());
        if crc32_ieee(&bytes[off + 4..end - 4]) != crc { return Err("PNG CRC가 달라요."); }
        if off == 8 {
            if kind != b"IHDR" || len != 13 { return Err("PNG IHDR이 올바르지 않아요."); }
            let w = u32::from_be_bytes(bytes[16..20].try_into().unwrap());
            let h = u32::from_be_bytes(bytes[20..24].try_into().unwrap());
            let depth = bytes[24];
            ct = bytes[25];
            let ok_d = match ct { 0 => matches!(depth, 1|2|4|8|16), 2|4|6 => matches!(depth, 8|16), 3 => matches!(depth, 1|2|4|8), _ => false };
            if w == 0 || h == 0 || !ok_d || bytes[26] != 0 || bytes[27] != 0 || !matches!(bytes[28], 0|1) {
                return Err("PNG IHDR 형식이 올바르지 않아요.");
            }
            dims = Some((w, h));
        } else if kind == b"IHDR" {
            return Err("PNG IHDR가 중복됐어요.");
        }
        if matches!(kind, b"acTL" | b"fcTL" | b"fdAT") { return Err("움직이는 PNG는 업로드할 수 없어요."); }
        if kind == b"PLTE" {
            if idat || pal || !(3..=768).contains(&len) || !len.is_multiple_of(3) { return Err("PNG 팔레트가 올바르지 않아요."); }
            pal = true;
        }
        if kind == b"IDAT" {
            if idat_ended || (ct == 3 && !pal) { return Err("PNG IDAT 순서가 올바르지 않아요."); }
            idat = true;
            idat_bytes = idat_bytes.saturating_add(len);
        } else if idat { idat_ended = true; }
        if kind == b"IEND" {
            if len != 0 || !idat || idat_bytes == 0 || end != bytes.len() { return Err("PNG 종료 블록이 올바르지 않아요."); }
            return dims.ok_or("PNG IHDR 누락");
        }
        if !matches!(kind, b"IHDR" | b"PLTE" | b"IDAT") && kind[0].is_ascii_uppercase() {
            return Err("알 수 없는 필수 PNG 블록이에요.");
        }
        off = end;
    }
    Err("PNG 종료 블록이 없어요.")
}

fn inspect_strict_jpeg(bytes: &[u8]) -> Result<(u32, u32), &'static str> {
    if bytes.len() < 12 || bytes[0..2] != [0xff, 0xd8] || bytes[bytes.len() - 2..] != [0xff, 0xd9] {
        return Err("JPEG 이미지 구조가 올바르지 않아요.");
    }
    let (mut off, mut dims, mut segs, mut saw_scan, mut in_ent) = (2usize, None, 0usize, false, false);
    let mut frame_c = [false; 256];
    while off < bytes.len() {
        let marker = if in_ent {
            let mut found = None;
            while off < bytes.len() {
                if bytes[off] != 0xff { off += 1; continue; }
                while off < bytes.len() && bytes[off] == 0xff { off += 1; }
                if off >= bytes.len() { return Err("JPEG 이미지 구조가 올바르지 않아요."); }
                let m = bytes[off]; off += 1;
                if m == 0x00 || (0xd0..=0xd7).contains(&m) { continue; }
                found = Some(m); break;
            }
            in_ent = false;
            found.ok_or("JPEG 이미지 구조가 올바르지 않아요.")?
        } else {
            if bytes[off] != 0xff { return Err("JPEG 이미지 구조가 올바르지 않아요."); }
            while off < bytes.len() && bytes[off] == 0xff { off += 1; }
            if off >= bytes.len() { return Err("JPEG 이미지 구조가 올바르지 않아요."); }
            let m = bytes[off]; off += 1; m
        };
        segs += 1;
        if segs > MAX_JPEG_SEGMENTS { return Err("JPEG 구조가 허용 한도를 초과했어요."); }
        if marker == 0x00 || marker == 0xd8 || marker == 0xdc || (0xd0..=0xd7).contains(&marker) {
            return Err("JPEG 이미지 구조가 올바르지 않아요.");
        }
        if marker == 0x01 { continue; }
        if marker == 0xd9 {
            return if off == bytes.len() && saw_scan { dims.ok_or("JPEG 크기 누락") } else { Err("JPEG 이미지 구조가 올바르지 않아요.") };
        }
        if off + 2 > bytes.len() { return Err("JPEG 이미지 구조가 올바르지 않아요."); }
        let seg_len = u16::from_be_bytes([bytes[off], bytes[off + 1]]) as usize;
        if seg_len < 2 || bytes.len() - off < seg_len { return Err("JPEG 이미지 구조가 올바르지 않아요."); }
        if matches!(marker, 0xc0..=0xc3 | 0xc5..=0xc7 | 0xc9..=0xcb | 0xcd..=0xcf) {
            if seg_len < 8 || dims.is_some() || bytes[off + 2] != 8 {
                return Err("JPEG 프레임 헤더가 올바르지 않아요.");
            }
            let cnt = usize::from(bytes[off + 7]);
            if !(1..=4).contains(&cnt) || seg_len != 8 + 3 * cnt {
                return Err("JPEG 프레임 헤더가 올바르지 않아요.");
            }
            let h = u32::from(u16::from_be_bytes([bytes[off + 3], bytes[off + 4]]));
            let w = u32::from(u16::from_be_bytes([bytes[off + 5], bytes[off + 6]]));
            if w == 0 || h == 0 { return Err("JPEG 크기가 올바르지 않아요."); }
            for c in 0..cnt {
                let b = off + 8 + c * 3;
                let (id, hs, vs, qt) = (usize::from(bytes[b]), bytes[b + 1] >> 4, bytes[b + 1] & 0x0f, bytes[b + 2]);
                if frame_c[id] || !(1..=4).contains(&hs) || !(1..=4).contains(&vs) || qt > 3 {
                    return Err("JPEG 프레임 컴포넌트가 올바르지 않아요.");
                }
                frame_c[id] = true;
            }
            dims = Some((w, h));
        } else if marker == 0xda {
            if dims.is_none() || seg_len < 6 { return Err("JPEG 스캔 헤더가 올바르지 않아요."); }
            let scnt = usize::from(bytes[off + 2]);
            if !(1..=4).contains(&scnt) || seg_len != 6 + 2 * scnt { return Err("JPEG 스캔 헤더가 올바르지 않아요."); }
            let mut seen = [false; 256];
            for c in 0..scnt {
                let b = off + 3 + c * 2;
                let (id, tbl) = (usize::from(bytes[b]), bytes[b + 1]);
                if !frame_c[id] || seen[id] || (tbl >> 4) > 3 || (tbl & 0x0f) > 3 {
                    return Err("JPEG 스캔 컴포넌트가 올바르지 않아요.");
                }
                seen[id] = true;
            }
            saw_scan = true; off += seg_len; in_ent = true; continue;
        }
        off += seg_len;
    }
    Err("JPEG 이미지 구조가 올바르지 않아요.")
}

fn inspect_strict_static_webp(bytes: &[u8]) -> Result<(u32, u32), &'static str> {
    if bytes.len() < 26 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WEBP" {
        return Err("정지 WebP 이미지 구조가 올바르지 않아요.");
    }
    let riff_len = u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize;
    if riff_len.checked_add(8) != Some(bytes.len()) { return Err("정지 WebP 이미지 길이가 올바르지 않아요."); }
    let (mut off, mut chunks) = (12usize, 0usize);
    let (mut ext_canvas, mut img_dims) = (None, None);
    let mut img_payloads = 0usize;
    let (mut alpha_flag, mut iccp_flag, mut exif_flag, mut xmp_flag) = (false, false, false, false);
    let (mut alpha_cnt, mut iccp_cnt, mut exif_cnt, mut xmp_cnt) = (0usize, 0usize, 0usize, 0usize);
    let (mut is_vp8l, mut intrinsic_alpha) = (false, false);
    while off < bytes.len() {
        chunks += 1;
        if chunks > MAX_WEBP_CHUNKS { return Err("WebP 구조가 허용 한도를 초과했어요."); }
        if bytes.len() - off < 8 { return Err("정지 WebP 청크가 잘렸어요."); }
        let kind = &bytes[off..off + 4];
        let clen = u32::from_le_bytes(bytes[off + 4..off + 8].try_into().unwrap()) as usize;
        let data_off = off + 8;
        let data_end = data_off.checked_add(clen).ok_or("WebP 청크 오류")?;
        let chunk_end = data_end.checked_add(clen % 2).ok_or("WebP 청크 오류")?;
        if chunk_end > bytes.len() || (clen % 2 == 1 && bytes[data_end] != 0) {
            return Err("정지 WebP 청크 경계가 올바르지 않아요.");
        }
        match kind {
            b"VP8X" => {
                if off != 12 || ext_canvas.is_some() || clen != 10 { return Err("정지 WebP VP8X 헤더가 올바르지 않아요."); }
                let flags = bytes[data_off];
                if (flags & 0xc1) != 0 || (flags & 0x02) != 0 || bytes[data_off + 1..data_off + 4] != [0, 0, 0] {
                    return Err("애니메이션 WebP는 지원하지 않아요.");
                }
                iccp_flag = (flags & 0x20) != 0; alpha_flag = (flags & 0x10) != 0;
                exif_flag = (flags & 0x08) != 0; xmp_flag = (flags & 0x04) != 0;
                let w = u32::from(bytes[data_off + 4]) | (u32::from(bytes[data_off + 5]) << 8) | (u32::from(bytes[data_off + 6]) << 16);
                let h = u32::from(bytes[data_off + 7]) | (u32::from(bytes[data_off + 8]) << 8) | (u32::from(bytes[data_off + 9]) << 16);
                ext_canvas = Some((w + 1, h + 1));
            }
            b"ANIM" | b"ANMF" => return Err("애니메이션 WebP는 지원하지 않아요."),
            b"ICCP" => { iccp_cnt += 1; if ext_canvas.is_none() || !iccp_flag || iccp_cnt > 1 || img_payloads > 0 || clen == 0 { return Err("WebP ICCP 오류"); } }
            b"ALPH" => { alpha_cnt += 1; if ext_canvas.is_none() || !alpha_flag || alpha_cnt > 1 || img_payloads > 0 || clen == 0 { return Err("WebP ALPH 오류"); } }
            b"VP8 " => {
                img_payloads += 1;
                if img_payloads > 1 || clen < 10 || bytes[data_off + 3..data_off + 6] != [0x9d, 0x01, 0x2a] || (bytes[data_off] & 1) != 0 {
                    return Err("WebP VP8 오류");
                }
                let w = u32::from(u16::from_le_bytes([bytes[data_off + 6], bytes[data_off + 7]]) & 0x3fff);
                let h = u32::from(u16::from_le_bytes([bytes[data_off + 8], bytes[data_off + 9]]) & 0x3fff);
                if w == 0 || h == 0 { return Err("WebP VP8 크기 오류"); }
                img_dims = Some((w, h)); is_vp8l = false; intrinsic_alpha = false;
            }
            b"VP8L" => {
                img_payloads += 1;
                if img_payloads > 1 || clen < 5 || bytes[data_off] != 0x2f || (bytes[data_off + 4] & 0xe0) != 0 {
                    return Err("WebP VP8L 오류");
                }
                let (b0, b1, b2, b3) = (u32::from(bytes[data_off + 1]), u32::from(bytes[data_off + 2]), u32::from(bytes[data_off + 3]), u32::from(bytes[data_off + 4]));
                img_dims = Some((1 + b0 + ((b1 & 0x3f) << 8), 1 + ((b1 >> 6) | (b2 << 2) | ((b3 & 0x0f) << 10))));
                is_vp8l = true; intrinsic_alpha = (b3 & 0x10) != 0;
            }
            b"EXIF" => { exif_cnt += 1; if ext_canvas.is_none() || !exif_flag || exif_cnt > 1 || img_payloads != 1 || clen == 0 { return Err("WebP EXIF 오류"); } }
            b"XMP " => { xmp_cnt += 1; if ext_canvas.is_none() || !xmp_flag || xmp_cnt > 1 || img_payloads != 1 || clen == 0 { return Err("WebP XMP 오류"); } }
            _ if ext_canvas.is_none() => return Err("단순 WebP에 알 수 없는 청크가 있어요."),
            _ => {}
        }
        off = chunk_end;
    }
    let dims = img_dims.ok_or("WebP 이미지 페이로드 누락")?;
    if off != bytes.len() || img_payloads != 1 { return Err("WebP 구조 오류"); }
    if let Some(c) = ext_canvas {
        if c != dims || iccp_flag != (iccp_cnt == 1) || exif_flag != (exif_cnt == 1) || xmp_flag != (xmp_cnt == 1) {
            return Err("WebP VP8X 불일치");
        }
        if is_vp8l && (alpha_cnt != 0 || alpha_flag != intrinsic_alpha) { return Err("WebP VP8L 알파 불일치"); }
        if !is_vp8l && alpha_flag != (alpha_cnt == 1) { return Err("WebP VP8 알파 불일치"); }
    } else if alpha_cnt > 0 { return Err("WebP 알파 오류"); }
    Ok(ext_canvas.unwrap_or(dims))
}
