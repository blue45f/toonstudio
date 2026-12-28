#![forbid(unsafe_code)]
//! `studio-raster-asset.service.ts` 엄격 PNG(8-bit RGBA 비인터레이스) 업로드 검증 및 읽기 무결성 검사기.

use toonstudio_rust_db::checksum_crypto::crc32_ieee;

use crate::crypto::sha256_hex;
use crate::gzip_inflate::inflate_deflate_exact_bounded;
use crate::routes::production_collaboration::cover_png_codec::{adler32, PNG_SIGNATURE};

use super::multipart::STUDIO_RASTER_ASSET_MAX_BYTES;

pub const STUDIO_RASTER_ASSET_MAX_AXIS: u32 = 1_024;
pub const STUDIO_RASTER_ASSET_MEDIA_TYPE: &str = "image/png";

const PNG_MAX_CHUNKS: usize = 8_192;
const PNG_MAX_IDAT_CHUNKS: usize = 4_096;
const PNG_MIN_BYTES: usize = 57;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AdmittedRasterPayload {
    pub media_type: &'static str,
    pub width: u32,
    pub height: u32,
    pub sha256: String,
    pub byte_length: usize,
}

fn read_be_u32(bytes: &[u8], offset: usize) -> Result<u32, &'static str> {
    let slice = bytes
        .get(offset..offset + 4)
        .ok_or("PNG 블록 헤더가 잘렸어요.")?;
    Ok(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn validate_chunk_name(bytes: &[u8], offset: usize) -> Result<&[u8], &'static str> {
    let name = bytes
        .get(offset..offset + 4)
        .ok_or("PNG 블록 타입이 올바르지 않아요.")?;
    if !name.iter().all(u8::is_ascii_alphabetic) || (name[2] & 0x20) != 0 {
        return Err("PNG 블록 타입이 올바르지 않아요.");
    }
    Ok(name)
}

fn validate_dimensions(width: u32, height: u32) -> Result<(u32, u32), &'static str> {
    if !(1..=STUDIO_RASTER_ASSET_MAX_AXIS).contains(&width)
        || !(1..=STUDIO_RASTER_ASSET_MAX_AXIS).contains(&height)
    {
        return Err("래스터 타일 크기는 1..1024px 범위여야 해요.");
    }
    Ok((width, height))
}

fn validate_png_scanlines(
    idat_chunks: &[&[u8]],
    width: u32,
    height: u32,
    compressed_byte_length: usize,
) -> Result<(), &'static str> {
    if compressed_byte_length < 6 {
        return Err("PNG IDAT의 zlib 헤더가 올바르지 않아요.");
    }
    let mut compressed = Vec::with_capacity(compressed_byte_length);
    for chunk in idat_chunks {
        compressed.extend_from_slice(chunk);
    }
    let cmf = compressed[0];
    let flg = compressed[1];
    if (cmf & 0x0f) != 8
        || (cmf >> 4) > 7
        || !((u16::from(cmf) << 8) | u16::from(flg)).is_multiple_of(31)
        || (flg & 0x20) != 0
    {
        return Err("PNG IDAT의 zlib 헤더가 올바르지 않아요.");
    }
    let expected_adler = read_be_u32(&compressed, compressed.len() - 4)?;
    let row_byte_length = (width as usize)
        .checked_mul(4)
        .ok_or("PNG 스캔라인 크기 계산이 범위를 넘었어요.")?;
    let stride = row_byte_length
        .checked_add(1)
        .ok_or("PNG 스캔라인 크기 계산이 범위를 넘었어요.")?;
    let expected_byte_length = stride
        .checked_mul(height as usize)
        .ok_or("PNG 스캔라인 크기 계산이 범위를 넘었어요.")?;

    let deflate = &compressed[2..compressed.len() - 4];
    let scanlines = inflate_deflate_exact_bounded(deflate, expected_byte_length)
        .map_err(|_| "PNG IDAT zlib/Adler 무결성 검사가 실패했어요.")?;
    if adler32(&scanlines) != expected_adler {
        return Err("PNG IDAT zlib/Adler 무결성 검사가 실패했어요.");
    }
    if scanlines.len() != expected_byte_length {
        return Err("PNG IDAT의 디코딩된 픽셀 길이가 타일 크기와 일치하지 않아요.");
    }
    for row in 0..(height as usize) {
        let Some(&filter_type) = scanlines.get(row * stride) else {
            return Err("PNG 스캔라인 필터 바이트가 0..4 범위를 벗어났어요.");
        };
        if filter_type > 4 {
            return Err("PNG 스캔라인 필터 바이트가 0..4 범위를 벗어났어요.");
        }
    }
    Ok(())
}

fn read_png_dimensions(bytes: &[u8]) -> Result<(u32, u32), &'static str> {
    if bytes.len() < PNG_MIN_BYTES || !bytes.starts_with(&PNG_SIGNATURE) {
        return Err("PNG 파일이 잘렸거나 시그니처가 올바르지 않아요.");
    }
    let mut offset = PNG_SIGNATURE.len();
    let mut chunk_index = 0usize;
    let mut color_type: Option<u8> = None;
    let mut dimensions: Option<(u32, u32)> = None;
    let mut saw_palette = false;
    let mut saw_idat = false;
    let mut idat_ended = false;
    let mut total_idat_bytes = 0usize;
    let mut idat_chunks: Vec<&[u8]> = Vec::new();

    while offset < bytes.len() {
        if chunk_index >= PNG_MAX_CHUNKS {
            return Err("PNG 블록 수가 안전 한도를 넘었어요.");
        }
        if bytes.len() - offset < 12 {
            return Err("PNG 블록 헤더가 잘렸어요.");
        }
        let chunk_length = read_be_u32(bytes, offset)? as usize;
        let type_offset = offset + 4;
        let data_offset = offset + 8;
        let data_end = data_offset
            .checked_add(chunk_length)
            .ok_or("PNG 블록 경계가 올바르지 않아요.")?;
        let chunk_end = data_end
            .checked_add(4)
            .ok_or("PNG 블록 경계가 올바르지 않아요.")?;
        if chunk_length > STUDIO_RASTER_ASSET_MAX_BYTES || chunk_end > bytes.len() {
            return Err("PNG 블록 경계가 올바르지 않아요.");
        }
        let chunk_type = validate_chunk_name(bytes, type_offset)?;
        let expected_crc = read_be_u32(bytes, data_end)?;
        if crc32_ieee(&bytes[type_offset..data_end]) != expected_crc {
            return Err("PNG 블록 무결성 검사가 실패했어요.");
        }
        if matches!(chunk_type, b"acTL" | b"fcTL" | b"fdAT") {
            return Err("애니메이션 PNG는 래스터 CRDT 타일로 사용할 수 없어요.");
        }
        let is_critical = (chunk_type[0] & 0x20) == 0;
        if is_critical && !matches!(chunk_type, b"IHDR" | b"PLTE" | b"IDAT" | b"IEND") {
            return Err("지원하지 않는 PNG 필수 블록이 있어요.");
        }

        if chunk_type == b"IHDR" {
            if chunk_index != 0 || chunk_length != 13 || dimensions.is_some() {
                return Err("PNG IHDR 블록 순서 또는 길이가 올바르지 않아요.");
            }
            let width = read_be_u32(bytes, data_offset)?;
            let height = read_be_u32(bytes, data_offset + 4)?;
            let dims = validate_dimensions(width, height)?;
            let bit_depth = bytes[data_offset + 8];
            let ct = bytes[data_offset + 9];
            let compression = bytes[data_offset + 10];
            let filter = bytes[data_offset + 11];
            let interlace = bytes[data_offset + 12];
            if bit_depth != 8 || ct != 6 || compression != 0 || filter != 0 || interlace != 0 {
                return Err("Canvas 호환 8-bit RGBA 비인터레이스 PNG만 사용할 수 있어요.");
            }
            color_type = Some(ct);
            dimensions = Some(dims);
        } else if dimensions.is_none() {
            return Err("PNG의 첫 블록은 IHDR이어야 해요.");
        } else if chunk_type == b"PLTE" {
            let ct = color_type.unwrap_or(255);
            if saw_palette
                || saw_idat
                || !(3..=768).contains(&chunk_length)
                || !chunk_length.is_multiple_of(3)
                || ct == 0
                || ct == 4
            {
                return Err("PNG PLTE 블록이 올바르지 않아요.");
            }
            saw_palette = true;
        } else if chunk_type == b"IDAT" {
            if idat_ended || chunk_length == 0 || idat_chunks.len() >= PNG_MAX_IDAT_CHUNKS {
                return Err("PNG IDAT 블록이 비어 있거나 연속되지 않아요.");
            }
            saw_idat = true;
            total_idat_bytes = total_idat_bytes.saturating_add(chunk_length);
            idat_chunks.push(&bytes[data_offset..data_end]);
        } else if saw_idat {
            idat_ended = true;
        }

        if chunk_type == b"IEND" {
            if chunk_length != 0 || !saw_idat || total_idat_bytes < 2 || chunk_end != bytes.len() {
                return Err("PNG IEND 경계 또는 이미지 데이터가 올바르지 않아요.");
            }
            if color_type == Some(3) && !saw_palette {
                return Err("인덱스 PNG에는 PLTE 블록이 필요해요.");
            }
            let (width, height) = dimensions.ok_or("PNG의 첫 블록은 IHDR이어야 해요.")?;
            validate_png_scanlines(&idat_chunks, width, height, total_idat_bytes)?;
            return Ok((width, height));
        }
        offset = chunk_end;
        chunk_index += 1;
    }
    Err("PNG IEND 블록이 없어요.")
}

/// 업로드된 래스터 타일 MIME 및 PNG 구조/스캔라인/SHA-256을 엄격 검증한다.
pub fn admit_raster_payload(
    declared_mime: &str,
    bytes: &[u8],
) -> Result<AdmittedRasterPayload, &'static str> {
    if bytes.is_empty() || bytes.len() > STUDIO_RASTER_ASSET_MAX_BYTES {
        return Err("래스터 타일은 16MB 이하만 사용할 수 있어요.");
    }
    if !matches!(declared_mime, "application/octet-stream" | "image/png") {
        return Err("완전히 검증 가능한 PNG 래스터 타일만 사용할 수 있어요.");
    }
    if !bytes.starts_with(&PNG_SIGNATURE) {
        return Err("PNG 파일 시그니처가 필요해요. WebP는 아직 지원하지 않아요.");
    }
    let (width, height) = read_png_dimensions(bytes)?;
    Ok(AdmittedRasterPayload {
        media_type: STUDIO_RASTER_ASSET_MEDIA_TYPE,
        width,
        height,
        sha256: sha256_hex(bytes),
        byte_length: bytes.len(),
    })
}

/// 읽기 경로 무결성 검증: assetId, byteLength, IHDR 치수(13바이트), SHA-256 일치 확인.
pub fn verify_stored_png_integrity(
    requested_asset_id: &str,
    manifest_asset_id: &str,
    manifest_sha256: &str,
    manifest_byte_length: usize,
    manifest_width: u32,
    manifest_height: u32,
    payload: &[u8],
) -> bool {
    if manifest_asset_id != requested_asset_id || payload.len() != manifest_byte_length {
        return false;
    }
    if payload.len() < 24
        || !payload.starts_with(&PNG_SIGNATURE)
        || payload.get(12..16) != Some(b"IHDR")
    {
        return false;
    }
    let (Ok(ihdr_len), Ok(w), Ok(h)) = (
        read_be_u32(payload, 8),
        read_be_u32(payload, 16),
        read_be_u32(payload, 20),
    ) else {
        return false;
    };
    if ihdr_len != 13 || w != manifest_width || h != manifest_height {
        return false;
    }
    sha256_hex(payload) == manifest_sha256
}
