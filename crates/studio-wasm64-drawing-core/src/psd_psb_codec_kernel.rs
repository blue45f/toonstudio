//! 스트리밍 PackBits RLE 코덱 및 다중 레이어 PSD(v1) · PSB(v2, 64비트 길이) 라이터·파서.
//!
//! - 크레이트 전역 `#![deny(unsafe_code)]` 및 외부 크레이트 0개(`std` 전용) 계약으로 동작한다.
//! - PackBits RLE 인코더/디코더는 버퍼 경계 초과·잘린 입력을 모두 `DrawingCoreError`로 차단한다.
//! - PSB(v2)는 4 GiB 초과 대용량 문서를 위해 섹션·레이어 정보·채널 길이를 64비트(`u64`)로 처리한다.

use crate::vector_psd_tile_kernel::{parse_psd_header_streaming, PsdColorMode, PsdHeaderInfo};
use crate::DrawingCoreError;

/// PSD/PSB 기본 채널 ID 상수.
pub const PSD_CHANNEL_RED: i16 = 0;
pub const PSD_CHANNEL_GREEN: i16 = 1;
pub const PSD_CHANNEL_BLUE: i16 = 2;
pub const PSD_CHANNEL_ALPHA: i16 = -1;
pub const PSD_CHANNEL_USER_MASK: i16 = -2;

/// PSD(v1) 최대 캔버스 한 변 해상도(px).
pub const PSD_V1_MAX_DIM: u32 = 30_000;
/// PSB(v2) 최대 캔버스 한 변 해상도(px).
pub const PSB_V2_MAX_DIM: u32 = 300_000;

const MAX_PACKBITS_RUN: usize = 128;
const MAX_PSD_LAYERS_PER_DOC: usize = 16_384;
const MAX_CHANNELS_PER_LAYER: usize = 56;

/// PSD/PSB 파일 포맷 버전.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u16)]
pub enum PsdFormatVersion {
    /// 표준 Photoshop 문서(32비트 섹션 길이, 최대 30,000 px).
    PsdV1 = 1,
    /// 대용량 Photoshop 문서(64비트 섹션 길이, 최대 300,000 px, >4 GiB 지원).
    PsbV2 = 2,
}

impl PsdFormatVersion {
    #[inline]
    #[must_use]
    pub const fn as_u16(self) -> u16 {
        self as u16
    }

    #[inline]
    #[must_use]
    pub const fn is_psb(self) -> bool {
        matches!(self, Self::PsbV2)
    }
}

/// PSD/PSB 채널 이미지 압축 방식.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u16)]
pub enum PsdCompression {
    /// 비압축 원시 스캔라인.
    Raw = 0,
    /// Apple/Adobe PackBits RLE 압축.
    RlePackBits = 1,
}

impl PsdCompression {
    #[inline]
    #[must_use]
    pub const fn as_u16(self) -> u16 {
        self as u16
    }
}

/// 단일 레이어 채널 입력(8비트 평면 행 우선 데이터).
#[derive(Debug, Clone, Copy)]
pub struct PsdLayerChannelInput<'a> {
    pub channel_id: i16,
    pub data: &'a [u8],
}

/// 다중 레이어 PSD/PSB 기록용 레이어 명세.
#[derive(Debug, Clone, Copy)]
pub struct PsdLayerWriteSpec<'a> {
    pub name: &'a str,
    pub top: i32,
    pub left: i32,
    pub bottom: i32,
    pub right: i32,
    pub blend_mode: [u8; 4],
    pub opacity: u8,
    pub clipping: u8,
    pub visible: bool,
    pub transparency_protected: bool,
    pub channels: &'a [PsdLayerChannelInput<'a>],
}

/// 다중 레이어 PSD/PSB 문서 기록 명세.
#[derive(Debug, Clone, Copy)]
pub struct PsdDocumentWriteSpec<'a> {
    pub version: PsdFormatVersion,
    pub width: u32,
    pub height: u32,
    pub channels: u16,
    pub depth_bits: u16,
    pub color_mode: PsdColorMode,
    pub compression: PsdCompression,
    pub layers: &'a [PsdLayerWriteSpec<'a>],
    /// 병합 이미지(Image Data 섹션) 평면 채널 배열. 비어 있으면 0으로 채운 최소 병합 이미지를 기록한다.
    pub composite_channels: &'a [&'a [u8]],
}

/// 스트리밍 파싱된 단일 채널 메타데이터(64비트 오프셋·길이).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PsdChannelMetadata {
    pub channel_id: i16,
    pub data_length: u64,
    pub data_offset: u64,
    /// 채널 데이터가 현재 입력 버퍼 안에 존재하면 2바이트 압축 코드를 기록한다.
    pub compression: Option<u16>,
}

/// 스트리밍 파싱된 단일 레이어 레코드 메타데이터.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PsdLayerMetadata {
    pub name: String,
    pub top: i32,
    pub left: i32,
    pub bottom: i32,
    pub right: i32,
    pub blend_mode: [u8; 4],
    pub opacity: u8,
    pub clipping: u8,
    pub flags: u8,
    pub visible: bool,
    pub transparency_protected: bool,
    pub channels: Vec<PsdChannelMetadata>,
}

impl PsdLayerMetadata {
    /// 레이어 바운딩 박스 가로 폭(px). 빈 레이어는 0.
    #[must_use]
    pub fn width(&self) -> u32 {
        self.right.saturating_sub(self.left).max(0) as u32
    }

    /// 레이어 바운딩 박스 세로 높이(px). 빈 레이어는 0.
    #[must_use]
    pub fn height(&self) -> u32 {
        self.bottom.saturating_sub(self.top).max(0) as u32
    }
}

/// 스트리밍 파싱된 PSD/PSB 전체 헤더 및 다중 레이어 메타데이터.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PsdDocumentLayersMetadata {
    pub header: PsdHeaderInfo,
    /// 음수 레이어 카운트 규칙(첫 번째 알파 채널이 병합 결과의 투명도를 포함함).
    pub has_merged_alpha: bool,
    pub layer_info_offset: u64,
    pub layer_info_length: u64,
    pub layers: Vec<PsdLayerMetadata>,
}

mod packbits;
pub use packbits::*;
// ---------------------------------------------------------------------------
// 2. 스트리밍 다중 레이어 PSD(v1) / PSB(v2) 라이터 & 메타데이터 파서
// ---------------------------------------------------------------------------

#[inline]
fn color_mode_to_u16(mode: PsdColorMode) -> u16 {
    match mode {
        PsdColorMode::Bitmap => 0,
        PsdColorMode::Grayscale => 1,
        PsdColorMode::Indexed => 2,
        PsdColorMode::Rgb => 3,
        PsdColorMode::Cmyk => 4,
        PsdColorMode::Multichannel => 7,
        PsdColorMode::Duotone => 8,
        PsdColorMode::Lab => 9,
        PsdColorMode::Unknown(code) => code,
    }
}

#[inline]
fn push_be_u16(buf: &mut Vec<u8>, v: u16) {
    buf.extend_from_slice(&v.to_be_bytes());
}

#[inline]
fn push_be_i16(buf: &mut Vec<u8>, v: i16) {
    buf.extend_from_slice(&v.to_be_bytes());
}

#[inline]
fn push_be_u32(buf: &mut Vec<u8>, v: u32) {
    buf.extend_from_slice(&v.to_be_bytes());
}

#[inline]
fn push_be_i32(buf: &mut Vec<u8>, v: i32) {
    buf.extend_from_slice(&v.to_be_bytes());
}

#[inline]
fn push_be_u64(buf: &mut Vec<u8>, v: u64) {
    buf.extend_from_slice(&v.to_be_bytes());
}

fn push_section_len(buf: &mut Vec<u8>, is_psb: bool, len: u64) -> Result<(), DrawingCoreError> {
    if is_psb {
        push_be_u64(buf, len);
        Ok(())
    } else {
        let len32 = u32::try_from(len).map_err(|_| DrawingCoreError::InvalidParameter {
            name: "psd_v1_section_length",
        })?;
        push_be_u32(buf, len32);
        Ok(())
    }
}

fn read_be_u16(bytes: &[u8], offset: usize) -> Result<u16, DrawingCoreError> {
    let s = bytes
        .get(offset..offset + 2)
        .ok_or(DrawingCoreError::TruncatedInput {
            expected_min: offset + 2,
            actual: bytes.len(),
        })?;
    Ok(u16::from_be_bytes([s[0], s[1]]))
}

fn read_be_i16(bytes: &[u8], offset: usize) -> Result<i16, DrawingCoreError> {
    let s = bytes
        .get(offset..offset + 2)
        .ok_or(DrawingCoreError::TruncatedInput {
            expected_min: offset + 2,
            actual: bytes.len(),
        })?;
    Ok(i16::from_be_bytes([s[0], s[1]]))
}

fn read_be_u32(bytes: &[u8], offset: usize) -> Result<u32, DrawingCoreError> {
    let s = bytes
        .get(offset..offset + 4)
        .ok_or(DrawingCoreError::TruncatedInput {
            expected_min: offset + 4,
            actual: bytes.len(),
        })?;
    Ok(u32::from_be_bytes([s[0], s[1], s[2], s[3]]))
}

fn read_be_i32(bytes: &[u8], offset: usize) -> Result<i32, DrawingCoreError> {
    let s = bytes
        .get(offset..offset + 4)
        .ok_or(DrawingCoreError::TruncatedInput {
            expected_min: offset + 4,
            actual: bytes.len(),
        })?;
    Ok(i32::from_be_bytes([s[0], s[1], s[2], s[3]]))
}

fn read_be_u64(bytes: &[u8], offset: usize) -> Result<u64, DrawingCoreError> {
    let s = bytes
        .get(offset..offset + 8)
        .ok_or(DrawingCoreError::TruncatedInput {
            expected_min: offset + 8,
            actual: bytes.len(),
        })?;
    Ok(u64::from_be_bytes([
        s[0], s[1], s[2], s[3], s[4], s[5], s[6], s[7],
    ]))
}

fn read_section_len(
    bytes: &[u8],
    offset: usize,
    is_psb: bool,
) -> Result<(u64, usize), DrawingCoreError> {
    if is_psb {
        Ok((read_be_u64(bytes, offset)?, 8))
    } else {
        Ok((u64::from(read_be_u32(bytes, offset)?), 4))
    }
}

fn encode_channel_payload(
    raw: &[u8],
    width: usize,
    height: usize,
    bytes_per_sample: usize,
    is_psb: bool,
    compression: PsdCompression,
) -> Result<Vec<u8>, DrawingCoreError> {
    let row_bytes =
        width
            .checked_mul(bytes_per_sample)
            .ok_or(DrawingCoreError::InvalidDimensions {
                width: width as u32,
                height: height as u32,
            })?;
    let expected = row_bytes
        .checked_mul(height)
        .ok_or(DrawingCoreError::InvalidDimensions {
            width: width as u32,
            height: height as u32,
        })?;
    if raw.len() != expected {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected,
            actual: raw.len(),
        });
    }

    let mut payload = Vec::new();
    push_be_u16(&mut payload, compression.as_u16());

    match compression {
        PsdCompression::Raw => {
            payload.extend_from_slice(raw);
        }
        PsdCompression::RlePackBits => {
            let mut row_counts = Vec::with_capacity(height);
            let mut rle_rows = Vec::new();
            for row in 0..height {
                let start = row * row_bytes;
                let encoded = encode_packbits_rle(&raw[start..start + row_bytes]);
                row_counts.push(encoded.len());
                rle_rows.extend_from_slice(&encoded);
            }
            for &rc in &row_counts {
                if is_psb {
                    let rc32 =
                        u32::try_from(rc).map_err(|_| DrawingCoreError::InvalidParameter {
                            name: "psb_row_byte_count",
                        })?;
                    push_be_u32(&mut payload, rc32);
                } else {
                    let rc16 =
                        u16::try_from(rc).map_err(|_| DrawingCoreError::InvalidParameter {
                            name: "psd_row_byte_count",
                        })?;
                    push_be_u16(&mut payload, rc16);
                }
            }
            payload.extend_from_slice(&rle_rows);
        }
    }

    Ok(payload)
}

fn encode_layer_pascal_name_padded4(name: &str) -> Vec<u8> {
    let ascii_bytes: Vec<u8> = name
        .bytes()
        .map(|b| if b.is_ascii() { b } else { b'?' })
        .take(255)
        .collect();
    let len = ascii_bytes.len();
    let total = (1 + len + 3) & !3;
    let mut out = Vec::with_capacity(total);
    out.push(len as u8);
    out.extend_from_slice(&ascii_bytes);
    out.resize(total, 0);
    out
}

fn encode_luni_block(name: &str) -> Vec<u8> {
    let utf16: Vec<u16> = name.encode_utf16().collect();
    // 유니코드 문자열 길이(u32 문자 수) + UTF-16BE 코드 유닛 + 4바이트 패딩
    let raw_data_len = 4 + utf16.len() * 2;
    let padded_len = (raw_data_len + 3) & !3;
    let mut block = Vec::with_capacity(12 + padded_len);
    block.extend_from_slice(b"8BIM");
    block.extend_from_slice(b"luni");
    push_be_u32(&mut block, padded_len as u32);
    push_be_u32(&mut block, utf16.len() as u32);
    for unit in utf16 {
        push_be_u16(&mut block, unit);
    }
    block.resize(12 + padded_len, 0);
    block
}

/// 다중 레이어 Adobe PSD(v1) 또는 대용량 PSB(v2, 64비트 길이) 바이너리를 스트리밍 직렬화한다.
///
/// 생성된 바이트는 `parse_psd_header_streaming` 및 `parse_psd_psb_layers_metadata`로 무손실 왕복 검증된다.
pub fn write_psd_psb_header_and_channels(
    spec: &PsdDocumentWriteSpec<'_>,
) -> Result<Vec<u8>, DrawingCoreError> {
    let is_psb = spec.version.is_psb();
    let max_dim = if is_psb {
        PSB_V2_MAX_DIM
    } else {
        PSD_V1_MAX_DIM
    };
    if spec.width == 0 || spec.height == 0 || spec.width > max_dim || spec.height > max_dim {
        return Err(DrawingCoreError::InvalidDimensions {
            width: spec.width,
            height: spec.height,
        });
    }
    if spec.channels == 0 || usize::from(spec.channels) > MAX_CHANNELS_PER_LAYER {
        return Err(DrawingCoreError::InvalidParameter { name: "channels" });
    }
    if !matches!(spec.depth_bits, 8 | 16 | 32) {
        return Err(DrawingCoreError::InvalidParameter { name: "depth_bits" });
    }
    if spec.layers.len() > MAX_PSD_LAYERS_PER_DOC {
        return Err(DrawingCoreError::InvalidParameter { name: "layers" });
    }
    let bytes_per_sample = usize::from(spec.depth_bits / 8);

    // 1) File Header (26 bytes)
    let mut out = Vec::with_capacity(256);
    out.extend_from_slice(b"8BPS");
    push_be_u16(&mut out, spec.version.as_u16());
    out.extend_from_slice(&[0u8; 6]);
    push_be_u16(&mut out, spec.channels);
    push_be_u32(&mut out, spec.height);
    push_be_u32(&mut out, spec.width);
    push_be_u16(&mut out, spec.depth_bits);
    push_be_u16(&mut out, color_mode_to_u16(spec.color_mode));

    // 2) Color Mode Data Section (len = 0)
    push_be_u32(&mut out, 0);

    // 3) Image Resources Section (len = 0)
    push_be_u32(&mut out, 0);

    // 4) Layer and Mask Information Section
    if spec.layers.is_empty() {
        push_section_len(&mut out, is_psb, 0)?;
    } else {
        let mut layer_info = Vec::new();
        let layer_count_i16 = i16::try_from(spec.layers.len())
            .map_err(|_| DrawingCoreError::InvalidParameter { name: "layers" })?;
        push_be_i16(&mut layer_info, layer_count_i16);

        let mut encoded_channel_blobs: Vec<Vec<u8>> = Vec::new();

        for layer in spec.layers {
            if layer.bottom < layer.top || layer.right < layer.left {
                return Err(DrawingCoreError::InvalidParameter {
                    name: "layer_bounds",
                });
            }
            if layer.channels.is_empty() || layer.channels.len() > MAX_CHANNELS_PER_LAYER {
                return Err(DrawingCoreError::InvalidParameter {
                    name: "layer_channels",
                });
            }
            let lw = (layer.right - layer.left) as usize;
            let lh = (layer.bottom - layer.top) as usize;

            let mut layer_blobs = Vec::with_capacity(layer.channels.len());
            for ch in layer.channels {
                let blob = encode_channel_payload(
                    ch.data,
                    lw,
                    lh,
                    bytes_per_sample,
                    is_psb,
                    spec.compression,
                )?;
                layer_blobs.push((ch.channel_id, blob));
            }

            // Layer Record
            push_be_i32(&mut layer_info, layer.top);
            push_be_i32(&mut layer_info, layer.left);
            push_be_i32(&mut layer_info, layer.bottom);
            push_be_i32(&mut layer_info, layer.right);
            push_be_u16(&mut layer_info, layer_blobs.len() as u16);

            for (ch_id, blob) in &layer_blobs {
                push_be_i16(&mut layer_info, *ch_id);
                push_section_len(&mut layer_info, is_psb, blob.len() as u64)?;
            }

            layer_info.extend_from_slice(b"8BIM");
            layer_info.extend_from_slice(&layer.blend_mode);
            layer_info.push(layer.opacity);
            layer_info.push(layer.clipping);
            let mut flags = 0u8;
            if layer.transparency_protected {
                flags |= 0x01;
            }
            if !layer.visible {
                flags |= 0x02;
            }
            layer_info.push(flags);
            layer_info.push(0); // filler

            // Extra data: mask(4B=0) + blending ranges(4B=0) + Pascal name(4B pad) + optional luni
            let pascal_name = encode_layer_pascal_name_padded4(layer.name);
            let needs_luni = !layer.name.is_ascii() || layer.name.len() > 255;
            let luni = if needs_luni {
                encode_luni_block(layer.name)
            } else {
                Vec::new()
            };
            let extra_len = 4 + 4 + pascal_name.len() + luni.len();
            push_be_u32(&mut layer_info, extra_len as u32);
            push_be_u32(&mut layer_info, 0); // layer mask data length
            push_be_u32(&mut layer_info, 0); // layer blending ranges length
            layer_info.extend_from_slice(&pascal_name);
            layer_info.extend_from_slice(&luni);

            for (_, blob) in layer_blobs {
                encoded_channel_blobs.push(blob);
            }
        }

        for blob in encoded_channel_blobs {
            layer_info.extend_from_slice(&blob);
        }

        // Layer info section은 2바이트(PSB 4바이트) 정렬 패딩
        let align_mask = if is_psb { 3usize } else { 1usize };
        while (layer_info.len() & align_mask) != 0 {
            layer_info.push(0);
        }

        let len_prefix = if is_psb { 8u64 } else { 4u64 };
        // Layer and Mask Info = [layer_info_len] + [layer_info] + [global_mask_len: 4B = 0]
        let lm_total_len = len_prefix
            .checked_add(layer_info.len() as u64)
            .and_then(|v| v.checked_add(4))
            .ok_or(DrawingCoreError::InvalidParameter {
                name: "layer_and_mask_length",
            })?;
        push_section_len(&mut out, is_psb, lm_total_len)?;
        push_section_len(&mut out, is_psb, layer_info.len() as u64)?;
        out.extend_from_slice(&layer_info);
        push_be_u32(&mut out, 0); // Global layer mask info length = 0
    }

    // 5) Image Data Section (Merged Composite)
    let cw = spec.width as usize;
    let ch = spec.height as usize;
    let row_bytes =
        cw.checked_mul(bytes_per_sample)
            .ok_or(DrawingCoreError::InvalidDimensions {
                width: spec.width,
                height: spec.height,
            })?;
    let plane_bytes = row_bytes
        .checked_mul(ch)
        .ok_or(DrawingCoreError::InvalidDimensions {
            width: spec.width,
            height: spec.height,
        })?;

    if !spec.composite_channels.is_empty()
        && spec.composite_channels.len() != usize::from(spec.channels)
    {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: usize::from(spec.channels),
            actual: spec.composite_channels.len(),
        });
    }

    let zero_plane = if spec.composite_channels.is_empty() {
        vec![0u8; plane_bytes]
    } else {
        Vec::new()
    };

    push_be_u16(&mut out, spec.compression.as_u16());
    match spec.compression {
        PsdCompression::Raw => {
            for c in 0..usize::from(spec.channels) {
                let plane = if spec.composite_channels.is_empty() {
                    zero_plane.as_slice()
                } else {
                    let p = spec.composite_channels[c];
                    if p.len() != plane_bytes {
                        return Err(DrawingCoreError::BufferLengthMismatch {
                            expected: plane_bytes,
                            actual: p.len(),
                        });
                    }
                    p
                };
                out.extend_from_slice(plane);
            }
        }
        PsdCompression::RlePackBits => {
            let total_rows = usize::from(spec.channels).checked_mul(ch).ok_or(
                DrawingCoreError::InvalidDimensions {
                    width: spec.width,
                    height: spec.height,
                },
            )?;
            let mut row_counts = Vec::with_capacity(total_rows);
            let mut rle_data = Vec::new();
            for c in 0..usize::from(spec.channels) {
                let plane = if spec.composite_channels.is_empty() {
                    zero_plane.as_slice()
                } else {
                    let p = spec.composite_channels[c];
                    if p.len() != plane_bytes {
                        return Err(DrawingCoreError::BufferLengthMismatch {
                            expected: plane_bytes,
                            actual: p.len(),
                        });
                    }
                    p
                };
                for row in 0..ch {
                    let start = row * row_bytes;
                    let enc = encode_packbits_rle(&plane[start..start + row_bytes]);
                    row_counts.push(enc.len());
                    rle_data.extend_from_slice(&enc);
                }
            }
            for &rc in &row_counts {
                if is_psb {
                    let rc32 =
                        u32::try_from(rc).map_err(|_| DrawingCoreError::InvalidParameter {
                            name: "psb_row_byte_count",
                        })?;
                    push_be_u32(&mut out, rc32);
                } else {
                    let rc16 =
                        u16::try_from(rc).map_err(|_| DrawingCoreError::InvalidParameter {
                            name: "psd_row_byte_count",
                        })?;
                    push_be_u16(&mut out, rc16);
                }
            }
            out.extend_from_slice(&rle_data);
        }
    }

    Ok(out)
}

mod layer_reader;
pub use layer_reader::*;
