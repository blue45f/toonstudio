//! VRM 휴머노이드 메시 위치-용접 면적 가중 스무스 법선 SIMD128(`f64x2`) 커널 (Export #60).
//!
//! `apps/web/src/domains/creator/vrm/studio-vrm-humanoid-mesh-geometry.ts::computeWeldedSmoothNormals`
//! 와 0-ULP 결정론(ECMA-262 `Math.round`, 무문자열 정수 `(i64, i64, i64)` 해시 테이블,
//! `0..(index_count / 3)` 순차 외적 누적, `hypot3_f64` 정규화 및 `< min_length` 폴백 `[0, 1, 0]`)
//! 으로 일치한다. 전 함수 `#![forbid(unsafe_code)]`.

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::mesh_sculpt_and_skp::hash_cell;
use crate::simd_math::hypot3_f64;
use crate::xpbd_cloth_capsules::all_finite_f64;
use crate::{floor_f64, Scene3dKernelError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{f64x2, f64x2_add, f64x2_div, f64x2_extract_lane, f64x2_mul, f64x2_splat, f64x2_sub};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{f64x2, f64x2_add, f64x2_div, f64x2_extract_lane, f64x2_mul, f64x2_splat, f64x2_sub};

const TWO_POW_52: f64 = 4_503_599_627_370_496.0;

/// ECMA-262 `Math.round(x) + 0` 0-ULP 정확 반올림 (`|x| < 2^52`, 비유한·범위 초과 시 `None`).
#[inline]
pub(crate) fn round_js_exact_i64(x: f64) -> Option<i64> {
    if !x.is_finite() || x.abs() >= TWO_POW_52 {
        return None;
    }
    let f = floor_f64(x);
    let r = if x - f >= 0.5 { f + 1.0 } else { f };
    Some(r as i64)
}

#[inline(always)]
fn cross_xy_f64x2(ux: f64, uy: f64, uz: f64, vx: f64, vy: f64, vz: f64) -> (f64, f64) {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let p1 = f64x2_mul(f64x2(uy, uz), f64x2(vz, vx));
        let p2 = f64x2_mul(f64x2(uz, ux), f64x2(vy, vz));
        let diff = f64x2_sub(p1, p2);
        (f64x2_extract_lane::<0>(diff), f64x2_extract_lane::<1>(diff))
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        (uy * vz - uz * vy, uz * vx - ux * vz)
    }
}

#[inline(always)]
fn accum_xy_f64x2(dst: &mut [f64], nx: f64, ny: f64) {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let sum = f64x2_add(f64x2(dst[0], dst[1]), f64x2(nx, ny));
        dst[0] = f64x2_extract_lane::<0>(sum);
        dst[1] = f64x2_extract_lane::<1>(sum);
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        dst[0] += nx;
        dst[1] += ny;
    }
}

#[inline(always)]
fn div_xy_f64x2(nx: f64, ny: f64, len: f64) -> (f64, f64) {
    #[cfg(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    ))]
    {
        let q = f64x2_div(f64x2(nx, ny), f64x2_splat(len));
        (f64x2_extract_lane::<0>(q), f64x2_extract_lane::<1>(q))
    }
    #[cfg(not(all(
        any(target_arch = "wasm32", target_arch = "wasm64"),
        target_feature = "simd128"
    )))]
    {
        (nx / len, ny / len)
    }
}

/// 양자화 격자(`quantize_scale`)로 동일 위치 정점을 용접해 면적 가중 스무스 법선을 산출한다.
///
/// 비유한·오버플로·OOB 인덱스 입력 시 출력 버퍼를 전혀 변경하지 않고 오류를 반환한다.
pub fn vrm_welded_smooth_normals_f64(
    positions: &[f64],
    indices: &[u32],
    quantize_scale: f64,
    min_length: f64,
    out_normals: &mut [f64],
) -> Result<usize, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3) || out_normals.len() != positions.len() {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !quantize_scale.is_finite()
        || quantize_scale <= 0.0
        || !min_length.is_finite()
        || min_length < 0.0
        || !all_finite_f64(positions)
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let vertex_count = positions.len() / 3;
    for &idx in indices {
        if (idx as usize) >= vertex_count {
            return Err(Scene3dKernelError::OutOfBounds);
        }
    }
    if vertex_count == 0 {
        return Ok(0);
    }

    // 무문자열 2의 거듭제곱 정수 `(i64, i64, i64)` 용접 해시 테이블(출력 변경 전 양자화 범위 검증 포함)
    let bucket_count = (vertex_count * 2).next_power_of_two().max(8);
    let mask = bucket_count - 1;
    let mut heads = vec![u32::MAX; bucket_count];
    let mut next_links: Vec<u32> = Vec::with_capacity(vertex_count);
    let mut weld_keys: Vec<[i64; 3]> = Vec::with_capacity(vertex_count);
    let mut weld_of = vec![0u32; vertex_count];

    for (v, weld_slot) in weld_of.iter_mut().enumerate().take(vertex_count) {
        let base = v * 3;
        let qx = round_js_exact_i64(positions[base] * quantize_scale)
            .ok_or(Scene3dKernelError::InvalidParameter)?;
        let qy = round_js_exact_i64(positions[base + 1] * quantize_scale)
            .ok_or(Scene3dKernelError::InvalidParameter)?;
        let qz = round_js_exact_i64(positions[base + 2] * quantize_scale)
            .ok_or(Scene3dKernelError::InvalidParameter)?;
        let key = [qx, qy, qz];
        let bucket = hash_cell(qx, qy, qz) & mask;
        let mut found = u32::MAX;
        let mut cursor = heads[bucket];
        while cursor != u32::MAX {
            let wid = cursor as usize;
            if weld_keys[wid] == key {
                found = cursor;
                break;
            }
            cursor = next_links[wid];
        }
        if found != u32::MAX {
            *weld_slot = found;
        } else {
            let new_weld = weld_keys.len() as u32;
            weld_keys.push(key);
            next_links.push(heads[bucket]);
            heads[bucket] = new_weld;
            *weld_slot = new_weld;
        }
    }

    let weld_count = weld_keys.len();
    let mut weld_normals = vec![0.0_f64; weld_count * 3];

    let tri_count = indices.len() / 3;
    for t in 0..tri_count {
        let a = indices[t * 3] as usize;
        let b = indices[t * 3 + 1] as usize;
        let c = indices[t * 3 + 2] as usize;
        let (ax, ay, az) = (positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2]);
        let (ux, uy, uz) = (positions[b * 3] - ax, positions[b * 3 + 1] - ay, positions[b * 3 + 2] - az);
        let (vx, vy, vz) = (positions[c * 3] - ax, positions[c * 3 + 1] - ay, positions[c * 3 + 2] - az);
        let (nx, ny) = cross_xy_f64x2(ux, uy, uz, vx, vy, vz);
        let nz = ux * vy - uy * vx;

        for vertex in [a, b, c] {
            let w = weld_of[vertex] as usize * 3;
            accum_xy_f64x2(&mut weld_normals[w..w + 2], nx, ny);
            weld_normals[w + 2] += nz;
        }
    }

    // 고유 용접당 1회 정규화 후 각 정점에 분산 복사
    for w in 0..weld_count {
        let off = w * 3;
        let (nx, ny, nz) = (weld_normals[off], weld_normals[off + 1], weld_normals[off + 2]);
        let len = hypot3_f64(nx, ny, nz);
        if len < min_length || !len.is_finite() || len == 0.0 {
            weld_normals[off] = 0.0;
            weld_normals[off + 1] = 1.0;
            weld_normals[off + 2] = 0.0;
        } else {
            let (dx, dy) = div_xy_f64x2(nx, ny, len);
            weld_normals[off] = dx;
            weld_normals[off + 1] = dy;
            weld_normals[off + 2] = nz / len;
        }
    }

    for (v, &wid) in weld_of.iter().enumerate() {
        let src = wid as usize * 3;
        let dst = v * 3;
        out_normals[dst] = weld_normals[src];
        out_normals[dst + 1] = weld_normals[src + 1];
        out_normals[dst + 2] = weld_normals[src + 2];
    }

    Ok(vertex_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_js_exact_handles_ieee_halfway_and_bounds() {
        assert_eq!(round_js_exact_i64(0.499_999_999_999_999_94), Some(0));
        assert_eq!(round_js_exact_i64(0.5), Some(1));
        assert_eq!(round_js_exact_i64(-0.5), Some(0));
        assert_eq!(round_js_exact_i64(-0.500_000_000_000_000_1), Some(-1));
        assert_eq!(round_js_exact_i64(-1.5), Some(-1));
        assert_eq!(round_js_exact_i64(-0.0), Some(0));
        assert_eq!(round_js_exact_i64(TWO_POW_52), None);
        assert_eq!(round_js_exact_i64(f64::NAN), None);
    }

    #[test]
    fn welds_uv_seam_averages_face_normals_and_rejects_invalid_with_zero_mutation() {
        // v0과 v3은 -0.0 / +0.0 동일 위치(이음매 용접), 두 수직면 합산
        let positions = [
            0.0_f64, 0.0, 0.0,
            1.0, 0.0, 0.0,
            0.0, 1.0, 0.0,
            -0.0, 0.0, -0.0,
            0.0, 1.0, 0.0,
            0.0, 0.0, -1.0,
            5.0, 5.0, 5.0, // 고립 정점 -> [0, 1, 0]
        ];
        let indices = [0u32, 1, 2, 3, 4, 5];
        let mut out = [99.0_f64; 21];

        // 2^52 초과 스케일 거부 + 0-mutation
        assert_eq!(
            vrm_welded_smooth_normals_f64(&positions, &indices, 1e16, 1e-12, &mut out),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert!(out.iter().all(|&v| v == 99.0));

        assert_eq!(
            vrm_welded_smooth_normals_f64(&positions, &indices, 100_000.0, 1e-12, &mut out).unwrap(),
            7,
        );
        // v0과 v3은 동일 용접 법선 ([-1, 0, 1] 정규화)
        assert_eq!(&out[0..3], &out[9..12]);
        let inv_s2 = 1.0 / 2.0_f64.sqrt();
        assert!((out[0] + inv_s2).abs() < 1e-15 && (out[2] - inv_s2).abs() < 1e-15);
        // 고립 정점 v6 -> [0, 1, 0]
        assert_eq!(&out[18..21], &[0.0, 1.0, 0.0]);
    }
}
