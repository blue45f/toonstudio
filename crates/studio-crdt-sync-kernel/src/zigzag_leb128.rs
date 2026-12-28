#![forbid(unsafe_code)]
//! `TSH1` 2차 차분 `ZigZag-LEB128` 스트로크 샘플 인코더/디코더.
//!
//! - 1바이트(`< 0x80`, 2차 차분 `-64..=63` 범위) 인라인 고속 경로로 일반 필압·펜 궤적의 95%+ 심볼을 루프 없이 처리한다.
//! - 디코딩 시 `Vec::with_capacity(sample_count)` 단일 예약 할당으로 재할당을 0회로 유지한다.
//! - `packages/studio-brush-platform/src/extreme-brush-cow-hlc.ts`의 `encodeHlcStrokeLeb128SoA` /
//!   `decodeHlcStrokeLeb128SoA`와 바이트 단위 100% 호환된다.

use crate::tsh1_wire::{
    crc32_ieee_tsh1, verify_and_parse_tsh1_wire, Tsh1WireHeader, TSH1_CRC_BYTES,
    TSH1_HEADER_BYTES, TSH1_MAX_SAMPLES, TSH1_WIRE_MAGIC, TSH1_WIRE_VERSION,
};

/// `TSH1` 스트로크 궤적의 단일 샘플 (`x`, `y`, `t_ms`, `pressure`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Tsh1StrokeSample {
    pub x: f64,
    pub y: f64,
    pub t_ms: f64,
    pub pressure: f64,
}

#[inline(always)]
pub const fn zigzag_encode_i64(val: i64) -> u64 {
    ((val << 1) ^ (val >> 63)) as u64
}

#[inline(always)]
pub const fn zigzag_decode_u64(u: u64) -> i64 {
    ((u >> 1) as i64) ^ -((u & 1) as i64)
}

/// 1바이트(`< 0x80`) 고속 경로를 갖춘 `ZigZag-LEB128` 인코더.
#[inline(always)]
pub fn encode_zigzag_leb128_i64(val: i64, out: &mut Vec<u8>) {
    let u = zigzag_encode_i64(val);
    if u < 0x80 {
        out.push(u as u8);
        return;
    }
    encode_uleb128_slow(u, out);
}

#[cold]
#[inline(never)]
fn encode_uleb128_slow(mut u: u64, out: &mut Vec<u8>) {
    while u >= 0x80 {
        out.push((u as u8) | 0x80);
        u >>= 7;
    }
    out.push(u as u8);
}

/// 1바이트(`< 0x80`) 고속 경로와 64비트 오버플로 방어를 갖춘 `ZigZag-LEB128` 디코더.
#[inline(always)]
pub fn decode_zigzag_leb128_i64(bytes: &[u8], cursor: &mut usize) -> Result<i64, &'static str> {
    let pos = *cursor;
    let b0 = *bytes
        .get(pos)
        .ok_or("손상된 ZigZag-LEB128 스트림(조기 종료)입니다.")?;
    if b0 < 0x80 {
        *cursor = pos + 1;
        return Ok(zigzag_decode_u64(u64::from(b0)));
    }
    decode_zigzag_leb128_i64_slow(bytes, cursor, pos, b0)
}

#[cold]
#[inline(never)]
fn decode_zigzag_leb128_i64_slow(
    bytes: &[u8],
    cursor: &mut usize,
    start_pos: usize,
    first_byte: u8,
) -> Result<i64, &'static str> {
    let mut acc = u64::from(first_byte & 0x7F);
    let mut shift = 7_u32;
    let mut pos = start_pos + 1;
    loop {
        let b = *bytes
            .get(pos)
            .ok_or("손상된 ZigZag-LEB128 스트림(연속 바이트 절단)입니다.")?;
        pos += 1;
        if shift == 63 && b > 0x01 {
            return Err("손상된 ZigZag-LEB128 스트림(64비트 오버플로)입니다.");
        }
        acc |= u64::from(b & 0x7F) << shift;
        if (b & 0x80) == 0 {
            *cursor = pos;
            return Ok(zigzag_decode_u64(acc));
        }
        shift += 7;
        if shift >= 64 {
            return Err("손상된 ZigZag-LEB128 스트림(최대 길이 초과)입니다.");
        }
    }
}

#[inline(always)]
fn round_half_away_i64(v: f64) -> i64 {
    if !v.is_finite() {
        return 0;
    }
    let rounded = if v >= 0.0 {
        (v + 0.5).trunc()
    } else {
        -((-v) + 0.5).trunc()
    };
    rounded as i64
}

/// 2차 차분 `ZigZag-LEB128` + Slicing-by-8 IEEE CRC-32 `TSH1` 스트로크 프레임을 인코딩한다.
pub fn encode_tsh1_samples_wire(
    hlc_packed: u64,
    actor_id: u32,
    flags: u16,
    samples: &[Tsh1StrokeSample],
) -> Result<Vec<u8>, &'static str> {
    if samples.len() > TSH1_MAX_SAMPLES as usize {
        return Err("TSH1 샘플 개수가 상한(131,072)을 초과했습니다.");
    }
    let n = samples.len();
    let est_body = n.saturating_mul(6);
    let mut out = Vec::with_capacity(TSH1_HEADER_BYTES + est_body + TSH1_CRC_BYTES);
    out.extend_from_slice(&TSH1_WIRE_MAGIC);
    out.extend_from_slice(&TSH1_WIRE_VERSION.to_le_bytes());
    out.extend_from_slice(&flags.to_le_bytes());
    out.extend_from_slice(&hlc_packed.to_le_bytes());
    out.extend_from_slice(&actor_id.to_le_bytes());
    out.extend_from_slice(&(n as u32).to_le_bytes());

    // X 축 2차 차분
    let mut prev0 = 0_i64;
    let mut prev_d = 0_i64;
    for (i, sample) in samples.iter().enumerate() {
        let q = round_half_away_i64(sample.x * 16.0);
        let sym = if i == 0 {
            prev0 = q;
            q
        } else if i == 1 {
            prev_d = q.wrapping_sub(prev0);
            prev0 = q;
            prev_d
        } else {
            let d = q.wrapping_sub(prev0);
            let dd = d.wrapping_sub(prev_d);
            prev_d = d;
            prev0 = q;
            dd
        };
        encode_zigzag_leb128_i64(sym, &mut out);
    }

    // Y 축 2차 차분
    prev0 = 0;
    prev_d = 0;
    for (i, sample) in samples.iter().enumerate() {
        let q = round_half_away_i64(sample.y * 16.0);
        let sym = if i == 0 {
            prev0 = q;
            q
        } else if i == 1 {
            prev_d = q.wrapping_sub(prev0);
            prev0 = q;
            prev_d
        } else {
            let d = q.wrapping_sub(prev0);
            let dd = d.wrapping_sub(prev_d);
            prev_d = d;
            prev0 = q;
            dd
        };
        encode_zigzag_leb128_i64(sym, &mut out);
    }

    // T(ms) 1차 차분
    let mut prev_qt = 0_i64;
    for (i, sample) in samples.iter().enumerate() {
        let qt = round_half_away_i64(sample.t_ms.max(0.0) * 16.0);
        let dt = if i == 0 { qt } else { qt.wrapping_sub(prev_qt) };
        prev_qt = qt;
        encode_zigzag_leb128_i64(dt, &mut out);
    }

    // Pressure(0..1 -> 0..4095) 1차 차분
    let mut prev_qp = 0_i64;
    for (i, sample) in samples.iter().enumerate() {
        let qp = round_half_away_i64(sample.pressure.clamp(0.0, 1.0) * 4095.0);
        let dp = if i == 0 { qp } else { qp.wrapping_sub(prev_qp) };
        prev_qp = qp;
        encode_zigzag_leb128_i64(dp, &mut out);
    }

    let crc = crc32_ieee_tsh1(&out);
    out.extend_from_slice(&crc.to_le_bytes());
    Ok(out)
}

/// `TSH1` 프레임을 CRC-32 검증 후 `Vec::with_capacity(sample_count)` 단일 예약 할당으로 디코딩한다.
pub fn verify_and_decode_tsh1_samples_wire(
    bytes: &[u8],
) -> Result<(Tsh1WireHeader, Vec<Tsh1StrokeSample>), &'static str> {
    let header = verify_and_parse_tsh1_wire(bytes)?;
    let n = header.sample_count as usize;
    let payload = &bytes[TSH1_HEADER_BYTES..bytes.len() - TSH1_CRC_BYTES];
    if payload.len() < n.saturating_mul(4) {
        return Err("TSH1 페이로드 길이가 선언된 샘플 수의 최소 바이트 크기보다 작습니다.");
    }
    let mut cursor = 0_usize;
    let mut samples = Vec::with_capacity(n);

    // X 축 복원 (단일 할당으로 Vec 채움)
    let mut pos = 0_i64;
    let mut delta = 0_i64;
    for i in 0..n {
        let sym = decode_zigzag_leb128_i64(payload, &mut cursor)?;
        if i == 0 {
            pos = sym;
        } else if i == 1 {
            delta = sym;
            pos = pos.wrapping_add(delta);
        } else {
            delta = delta.wrapping_add(sym);
            pos = pos.wrapping_add(delta);
        }
        samples.push(Tsh1StrokeSample {
            x: (pos as f64) / 16.0,
            y: 0.0,
            t_ms: 0.0,
            pressure: 0.0,
        });
    }

    // Y 축 복원
    pos = 0;
    delta = 0;
    for (i, sample) in samples.iter_mut().enumerate() {
        let sym = decode_zigzag_leb128_i64(payload, &mut cursor)?;
        if i == 0 {
            pos = sym;
        } else if i == 1 {
            delta = sym;
            pos = pos.wrapping_add(delta);
        } else {
            delta = delta.wrapping_add(sym);
            pos = pos.wrapping_add(delta);
        }
        sample.y = (pos as f64) / 16.0;
    }

    // T 축 복원
    let mut qt = 0_i64;
    for (i, sample) in samples.iter_mut().enumerate() {
        let dt = decode_zigzag_leb128_i64(payload, &mut cursor)?;
        qt = if i == 0 { dt } else { qt.wrapping_add(dt) };
        sample.t_ms = (qt.max(0) as f64) / 16.0;
    }

    // Pressure 축 복원
    let mut qp = 0_i64;
    for (i, sample) in samples.iter_mut().enumerate() {
        let dp = decode_zigzag_leb128_i64(payload, &mut cursor)?;
        qp = if i == 0 { dp } else { qp.wrapping_add(dp) };
        sample.pressure = (qp.clamp(0, 4095) as f64) / 4095.0;
    }

    if cursor != payload.len() {
        return Err("TSH1 ZigZag-LEB128 스트림 길이가 페이로드 경계와 일치하지 않습니다.");
    }
    Ok((header, samples))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zigzag_leb128_fastpath_and_slowpath_roundtrip_all_boundaries() {
        let mut buf = Vec::new();
        // 1-byte < 0x80 fastpath 전체 범위(-64..=63)는 정확히 1바이트로 인코딩된다.
        for v in -64_i64..=63_i64 {
            buf.clear();
            encode_zigzag_leb128_i64(v, &mut buf);
            assert_eq!(buf.len(), 1, "val={v} must hit 1-byte fastpath");
            assert!(buf[0] < 0x80);
            let mut cur = 0;
            assert_eq!(decode_zigzag_leb128_i64(&buf, &mut cur).unwrap(), v);
            assert_eq!(cur, 1);
        }

        // 멀티바이트 경계 및 64비트 극단값
        for &v in &[
            -65_i64,
            64,
            -8192,
            8191,
            i32::MIN as i64,
            i32::MAX as i64,
            i64::MIN,
            i64::MAX,
        ] {
            buf.clear();
            encode_zigzag_leb128_i64(v, &mut buf);
            assert!(buf.len() >= 2);
            let mut cur = 0;
            assert_eq!(decode_zigzag_leb128_i64(&buf, &mut cur).unwrap(), v);
            assert_eq!(cur, buf.len());
        }

        // 10번째 바이트 오버플로(> 0x01) 및 절단 입력 거부
        let overflow = [0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x02];
        let mut cur = 0;
        assert!(decode_zigzag_leb128_i64(&overflow, &mut cur).is_err());
        let truncated = [0x81_u8];
        cur = 0;
        assert!(decode_zigzag_leb128_i64(&truncated, &mut cur).is_err());
    }

    #[test]
    fn tsh1_samples_wire_roundtrips_with_exact_quantization_and_preallocation() {
        let samples: Vec<Tsh1StrokeSample> = (0..128)
            .map(|i| Tsh1StrokeSample {
                x: 100.0 + (i as f64) * 1.25,
                y: 250.0 - (i as f64) * 0.5 + if i % 5 == 0 { 0.0625 } else { 0.0 },
                t_ms: (i as f64) * 4.0,
                pressure: ((i % 40) as f64) / 40.0,
            })
            .collect();
        let wire = encode_tsh1_samples_wire((9_001_u64 << 16) | 3, 77, 1, &samples).unwrap();
        let (hdr, decoded) = verify_and_decode_tsh1_samples_wire(&wire).unwrap();
        assert_eq!(hdr.actor_id, 77);
        assert_eq!(hdr.sample_count, 128);
        assert_eq!(decoded.len(), 128);
        assert!(decoded.capacity() == 128);
        for (orig, dec) in samples.iter().zip(decoded.iter()) {
            assert!((orig.x - dec.x).abs() <= 1.0 / 32.0 + 1e-9);
            assert!((orig.y - dec.y).abs() <= 1.0 / 32.0 + 1e-9);
            assert!((orig.t_ms - dec.t_ms).abs() <= 1.0 / 32.0 + 1e-9);
            assert!((orig.pressure - dec.pressure).abs() <= 1.0 / 4095.0 + 1e-9);
        }
        // Slicing-by-8 IEEE CRC-32 표준 골든 벡터 검증
        assert_eq!(crc32_ieee_tsh1(b"123456789"), 0xCBF4_3926);
    }

    #[test]
    fn tsh1_samples_wire_rejects_crafted_huge_sample_count_before_allocation() {
        let crafted = crate::tsh1_wire::encode_raw_tsh1_frame(
            (10_000_u64 << 16) | 1,
            9,
            0,
            TSH1_MAX_SAMPLES,
            &[0_u8; 4],
        );
        let err = verify_and_decode_tsh1_samples_wire(&crafted).unwrap_err();
        assert!(err.contains("최소 바이트 크기"));

        // 1샘플 최소 4바이트 미만(3바이트)도 선제 거부해야 한다.
        let short_one = crate::tsh1_wire::encode_raw_tsh1_frame(
            (10_001_u64 << 16) | 1,
            9,
            0,
            1,
            &[0_u8; 3],
        );
        assert!(verify_and_decode_tsh1_samples_wire(&short_one).is_err());
    }
}
