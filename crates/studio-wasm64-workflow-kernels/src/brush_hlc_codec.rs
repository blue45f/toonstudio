#![forbid(unsafe_code)]
//! 64-bit HLC 2차 평면 `ZigZag-LEB128` 스트로크 청크 인코더/디코더 (`TSH1` 24바이트 헤더 + CRC-32 트레일러).

use crate::auto_color_regions::WorkflowKernelError;
use crate::brush_hotpath_kernels::{BRUSH_SAMPLE_XYTP_STRIDE, MAX_BRUSH_HOTPATH_SAMPLES};
use crate::geometry_and_crc::crc32_ieee_slice;

/// HLC 평면 `ZigZag-LEB128` 바이너리 헤더 크기(24바이트, 8바이트 정렬).
pub const HLC_STROKE_HEADER_BYTES: usize = 24;
/// IEEE CRC-32 트레일러 바이트 크기.
pub const HLC_STROKE_CRC_BYTES: usize = 4;

const HLC_STROKE_MAGIC: [u8; 4] = *b"TSH1";
const HLC_STROKE_VERSION: u16 = 1;

/// HLC 스트로크 청크 디코딩 메타데이터.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DecodedHlcStrokeHeader {
    pub hlc_packed: u64,
    pub actor_id: u32,
    pub flags: u16,
    pub point_count: usize,
}

#[inline]
fn round_f64_no_std(v: f64) -> f64 {
    if v >= 0.0 {
        (v + 0.5) as i64 as f64
    } else {
        -(((-v) + 0.5) as i64 as f64)
    }
}

#[inline]
fn zigzag_encode_i64(v: i64) -> u64 {
    ((v << 1) ^ (v >> 63)) as u64
}

#[inline]
fn zigzag_decode_u64(u: u64) -> i64 {
    ((u >> 1) as i64) ^ (-((u & 1) as i64))
}

#[inline]
fn write_uleb128(
    mut val: u64,
    out: &mut [u8],
    cursor: &mut usize,
) -> Result<(), WorkflowKernelError> {
    if val < 0x80 {
        if *cursor >= out.len() {
            return Err(WorkflowKernelError::BufferLengthMismatch);
        }
        out[*cursor] = val as u8;
        *cursor += 1;
        return Ok(());
    }
    loop {
        if *cursor >= out.len() {
            return Err(WorkflowKernelError::BufferLengthMismatch);
        }
        let mut byte = (val & 0x7F) as u8;
        val >>= 7;
        if val != 0 {
            byte |= 0x80;
        }
        out[*cursor] = byte;
        *cursor += 1;
        if val == 0 {
            return Ok(());
        }
    }
}

#[inline]
fn read_uleb128(bytes: &[u8], cursor: &mut usize) -> Result<u64, WorkflowKernelError> {
    if *cursor >= bytes.len() {
        return Err(WorkflowKernelError::InvalidParameter);
    }
    let b0 = bytes[*cursor];
    *cursor += 1;
    if (b0 & 0x80) == 0 {
        return Ok(u64::from(b0));
    }
    let mut result = u64::from(b0 & 0x7F);
    let mut shift = 7u32;
    loop {
        if *cursor >= bytes.len() || shift >= 64 {
            return Err(WorkflowKernelError::InvalidParameter);
        }
        let byte = bytes[*cursor];
        *cursor += 1;
        result |= u64::from(byte & 0x7F) << shift;
        if (byte & 0x80) == 0 {
            return Ok(result);
        }
        shift += 7;
    }
}

/// 64-bit HLC 2차 평면 `ZigZag-LEB128` 불변 스트로크 청크 인코더 (`Q12.4` `1/16px`, `12-bit` 필압, CRC-32 트레일러).
pub fn encode_hlc_stroke_zigzag_leb128(
    hlc_packed: u64,
    actor_id: u32,
    flags: u16,
    samples_xytp: &[f64],
    out_bytes: &mut [u8],
) -> Result<usize, WorkflowKernelError> {
    if !samples_xytp.len().is_multiple_of(BRUSH_SAMPLE_XYTP_STRIDE) {
        return Err(WorkflowKernelError::BufferLengthMismatch);
    }
    let n = samples_xytp.len() / BRUSH_SAMPLE_XYTP_STRIDE;
    if n > MAX_BRUSH_HOTPATH_SAMPLES {
        return Err(WorkflowKernelError::InvalidDimensions);
    }
    if out_bytes.len() < HLC_STROKE_HEADER_BYTES + HLC_STROKE_CRC_BYTES {
        return Err(WorkflowKernelError::BufferLengthMismatch);
    }
    for &v in samples_xytp {
        if !v.is_finite() {
            return Err(WorkflowKernelError::InvalidParameter);
        }
    }

    out_bytes[0..4].copy_from_slice(&HLC_STROKE_MAGIC);
    out_bytes[4..6].copy_from_slice(&HLC_STROKE_VERSION.to_le_bytes());
    out_bytes[6..8].copy_from_slice(&flags.to_le_bytes());
    out_bytes[8..16].copy_from_slice(&hlc_packed.to_le_bytes());
    out_bytes[16..20].copy_from_slice(&actor_id.to_le_bytes());
    out_bytes[20..24].copy_from_slice(&(n as u32).to_le_bytes());

    let payload_limit = out_bytes.len() - HLC_STROKE_CRC_BYTES;
    let mut cursor = HLC_STROKE_HEADER_BYTES;

    let mut prev_x0 = 0i64;
    let mut prev_dx = 0i64;
    for i in 0..n {
        let qx = round_f64_no_std(samples_xytp[i * 4] * 16.0) as i64;
        let sym = if i == 0 {
            prev_x0 = qx;
            qx
        } else if i == 1 {
            prev_dx = qx - prev_x0;
            prev_x0 = qx;
            prev_dx
        } else {
            let dx = qx - prev_x0;
            let ddx = dx - prev_dx;
            prev_dx = dx;
            prev_x0 = qx;
            ddx
        };
        write_uleb128(zigzag_encode_i64(sym), &mut out_bytes[..payload_limit], &mut cursor)?;
    }

    let mut prev_y0 = 0i64;
    let mut prev_dy = 0i64;
    for i in 0..n {
        let qy = round_f64_no_std(samples_xytp[i * 4 + 1] * 16.0) as i64;
        let sym = if i == 0 {
            prev_y0 = qy;
            qy
        } else if i == 1 {
            prev_dy = qy - prev_y0;
            prev_y0 = qy;
            prev_dy
        } else {
            let dy = qy - prev_y0;
            let ddy = dy - prev_dy;
            prev_dy = dy;
            prev_y0 = qy;
            ddy
        };
        write_uleb128(zigzag_encode_i64(sym), &mut out_bytes[..payload_limit], &mut cursor)?;
    }

    let mut prev_qt = 0i64;
    for i in 0..n {
        let qt = round_f64_no_std(samples_xytp[i * 4 + 2].max(0.0) * 16.0) as i64;
        let dt = if i == 0 { qt } else { qt - prev_qt };
        prev_qt = qt;
        write_uleb128(zigzag_encode_i64(dt), &mut out_bytes[..payload_limit], &mut cursor)?;
    }

    let mut prev_qp = 0i64;
    for i in 0..n {
        let qp = round_f64_no_std(samples_xytp[i * 4 + 3].clamp(0.0, 1.0) * 4095.0) as i64;
        let dp = if i == 0 { qp } else { qp - prev_qp };
        prev_qp = qp;
        write_uleb128(zigzag_encode_i64(dp), &mut out_bytes[..payload_limit], &mut cursor)?;
    }

    let crc = crc32_ieee_slice(&out_bytes[..cursor], 0);
    out_bytes[cursor..cursor + 4].copy_from_slice(&crc.to_le_bytes());
    Ok(cursor + HLC_STROKE_CRC_BYTES)
}

/// 64-bit HLC 2차 평면 `ZigZag-LEB128` 스트로크 청크 디코더 (CRC-32 무결성 검증 포함).
pub fn decode_hlc_stroke_zigzag_leb128(
    encoded: &[u8],
    out_xytp: &mut [f64],
) -> Result<DecodedHlcStrokeHeader, WorkflowKernelError> {
    if encoded.len() < HLC_STROKE_HEADER_BYTES + HLC_STROKE_CRC_BYTES {
        return Err(WorkflowKernelError::InvalidParameter);
    }
    if encoded[0..4] != HLC_STROKE_MAGIC {
        return Err(WorkflowKernelError::InvalidParameter);
    }
    let version = u16::from_le_bytes([encoded[4], encoded[5]]);
    if version != HLC_STROKE_VERSION {
        return Err(WorkflowKernelError::InvalidParameter);
    }
    let flags = u16::from_le_bytes([encoded[6], encoded[7]]);
    let hlc_packed = u64::from_le_bytes([
        encoded[8], encoded[9], encoded[10], encoded[11], encoded[12], encoded[13], encoded[14],
        encoded[15],
    ]);
    let actor_id = u32::from_le_bytes([encoded[16], encoded[17], encoded[18], encoded[19]]);
    let n = u32::from_le_bytes([encoded[20], encoded[21], encoded[22], encoded[23]]) as usize;
    if n > MAX_BRUSH_HOTPATH_SAMPLES {
        return Err(WorkflowKernelError::InvalidDimensions);
    }
    if out_xytp.len() < n * BRUSH_SAMPLE_XYTP_STRIDE {
        return Err(WorkflowKernelError::BufferLengthMismatch);
    }

    let payload_end = encoded.len() - HLC_STROKE_CRC_BYTES;
    let expected_crc = u32::from_le_bytes([
        encoded[payload_end],
        encoded[payload_end + 1],
        encoded[payload_end + 2],
        encoded[payload_end + 3],
    ]);
    let actual_crc = crc32_ieee_slice(&encoded[..payload_end], 0);
    if actual_crc != expected_crc {
        return Err(WorkflowKernelError::InvalidParameter);
    }

    let payload = &encoded[..payload_end];
    let mut cursor = HLC_STROKE_HEADER_BYTES;

    let mut x = 0i64;
    let mut dx = 0i64;
    for i in 0..n {
        let sym = zigzag_decode_u64(read_uleb128(payload, &mut cursor)?);
        if i == 0 {
            x = sym;
        } else if i == 1 {
            dx = sym;
            x = x.saturating_add(dx);
        } else {
            dx = dx.saturating_add(sym);
            x = x.saturating_add(dx);
        }
        out_xytp[i * 4] = (x as f64) * (1.0 / 16.0);
    }

    let mut y = 0i64;
    let mut dy = 0i64;
    for i in 0..n {
        let sym = zigzag_decode_u64(read_uleb128(payload, &mut cursor)?);
        if i == 0 {
            y = sym;
        } else if i == 1 {
            dy = sym;
            y = y.saturating_add(dy);
        } else {
            dy = dy.saturating_add(sym);
            y = y.saturating_add(dy);
        }
        out_xytp[i * 4 + 1] = (y as f64) * (1.0 / 16.0);
    }

    let mut qt = 0i64;
    for i in 0..n {
        let dt = zigzag_decode_u64(read_uleb128(payload, &mut cursor)?);
        qt = if i == 0 { dt } else { qt.saturating_add(dt) };
        out_xytp[i * 4 + 2] = (qt.max(0) as f64) * (1.0 / 16.0);
    }

    let mut qp = 0i64;
    for i in 0..n {
        let dp = zigzag_decode_u64(read_uleb128(payload, &mut cursor)?);
        qp = if i == 0 { dp } else { qp.saturating_add(dp) };
        out_xytp[i * 4 + 3] = ((qp.clamp(0, 4095) as f64) / 4095.0).clamp(0.0, 1.0);
    }

    if cursor != payload_end {
        return Err(WorkflowKernelError::InvalidParameter);
    }

    Ok(DecodedHlcStrokeHeader {
        hlc_packed,
        actor_id,
        flags,
        point_count: n,
    })
}
