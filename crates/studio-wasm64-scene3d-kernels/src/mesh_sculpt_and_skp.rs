//! 3D 메시 SKP 동일 방향 삼각형 중복 제거, 대칭 조형(Sculpt) 브러시 변형,
//! 면적 가중 정점 법선 재계산, 양자화 정점 용접 커널.
//!
//! 전 함수 `#![forbid(unsafe_code)]`, 결정론 연산.

#![forbid(unsafe_code)]

use alloc::vec;

use crate::scalar_clamp_sort::{
    build_axis_mirror_signs, clamp_f32, clamp_f64, copy_slice_prefix, Int3WeldMap,
};
use crate::simd_math::{sculpt_dist_sq_4, sculpt_falloff_from_dist_sq_4, vec3_len_4_f32};
use crate::{sqrt_f32, Scene3dKernelError};

/// SKP 중복 삼각형 해시 버킷 최대 체인 길이 (초과 시 부분 변경 없이 `skipped = true` 반환).
pub const SKP_DEDUP_MAX_CANDIDATES: usize = 32;

/// 퇴화 삼각형 판정 외적 크기 제곱 하한 (`studio-bg3d-skp-duplicate-triangles.ts` 계약 일치).
pub const SKP_DEGENERATE_CROSS_LEN_SQ: f64 = 1e-24;

/// 조형(Sculpt) 브러시 변형 모드.
#[repr(u32)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SculptDeformMode {
    Grab = 0,
    Inflate = 1,
    Flatten = 2,
    Pinch = 3,
    Smooth = 4,
}

impl SculptDeformMode {
    #[inline]
    pub const fn from_u32(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::Grab),
            1 => Some(Self::Inflate),
            2 => Some(Self::Flatten),
            3 => Some(Self::Pinch),
            4 => Some(Self::Smooth),
            _ => None,
        }
    }
}

/// SKP 동일 방향 삼각형 중복 제거 결과.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SkpDedupSummary {
    pub kept_index_count: usize,
    pub removed_triangles: usize,
    pub skipped: bool,
}

/// 대칭 조형 브러시 변형 파라미터.
#[derive(Debug, Clone, Copy)]
pub struct SculptDeformParams {
    pub mode: SculptDeformMode,
    pub symmetry_mask: u32,
    pub center: [f32; 3],
    pub delta: [f32; 3],
    pub brush_normal: [f32; 3],
    pub radius: f32,
    pub strength: f32,
}

#[inline]
fn position_fnv1a_hash(positions: &[f32], vertex: usize) -> u32 {
    let mut hash: u32 = 2_166_136_261;
    let base = vertex * 3;
    for &coord in &positions[base..base + 3] {
        let bits = coord.to_bits();
        let value = if bits == 0x8000_0000 { 0 } else { bits };
        hash = (hash ^ value).wrapping_mul(16_777_619);
    }
    hash ^ (hash >> 16)
}

#[inline]
fn triangle_has_area(positions: &[f32], a: usize, b: usize, c: usize) -> bool {
    let ax = f64::from(positions[a * 3]);
    let ay = f64::from(positions[a * 3 + 1]);
    let az = f64::from(positions[a * 3 + 2]);
    let ux = f64::from(positions[b * 3]) - ax;
    let uy = f64::from(positions[b * 3 + 1]) - ay;
    let uz = f64::from(positions[b * 3 + 2]) - az;
    let vx = f64::from(positions[c * 3]) - ax;
    let vy = f64::from(positions[c * 3 + 1]) - ay;
    let vz = f64::from(positions[c * 3 + 2]) - az;
    let x = uy * vz - uz * vy;
    let y = uz * vx - ux * vz;
    let z = ux * vy - uy * vx;
    x * x + y * y + z * z >= SKP_DEGENERATE_CROSS_LEN_SQ
}

#[inline]
fn same_corner(positions: &[f32], normals: &[f32], uvs: &[f32], a: usize, b: usize) -> bool {
    for axis in 0..3 {
        let i = a * 3 + axis;
        let j = b * 3 + axis;
        let pi = positions[i];
        let pj = positions[j];
        let ni = normals[i];
        let nj = normals[j];
        if !pi.is_finite() || !ni.is_finite() || pi != pj || ni != nj {
            return false;
        }
    }
    let ua = uvs[a * 2];
    let va = uvs[a * 2 + 1];
    ua.is_finite() && va.is_finite() && ua == uvs[b * 2] && va == uvs[b * 2 + 1]
}

#[inline]
fn same_oriented_triangle(
    positions: &[f32],
    normals: &[f32],
    uvs: &[f32],
    indices: &[u32],
    left: usize,
    right: usize,
) -> bool {
    let l0 = indices[left] as usize;
    let l1 = indices[left + 1] as usize;
    let l2 = indices[left + 2] as usize;
    for shift in 0..3 {
        let r0 = indices[right + shift] as usize;
        let r1 = indices[right + (shift + 1) % 3] as usize;
        let r2 = indices[right + (shift + 2) % 3] as usize;
        if same_corner(positions, normals, uvs, l0, r0)
            && same_corner(positions, normals, uvs, l1, r1)
            && same_corner(positions, normals, uvs, l2, r2)
        {
            return true;
        }
    }
    false
}

/// `studio-bg3d-skp-duplicate-triangles.ts`와 100% 동일 계약으로
/// 동일 방향(winding shift 0..3) 중복 삼각형만 첫 등장 순서로 남긴다.
///
/// - `-0.0`→`0` 비트 정규화 FNV-1a 해시 사용
/// - 면적² `< 1e-24` 퇴화 삼각형 및 반대 방향 뒷면 보존
/// - 버킷 체인 `> 32` 또는 `max_triangles > 0 && count > max_triangles` 시 `skipped = true` 반환
pub fn skp_dedup_oriented_triangles(
    positions: &[f32],
    normals: &[f32],
    uvs: &[f32],
    indices: &[u32],
    max_triangles: usize,
    out_indices: &mut [u32],
) -> Result<SkpDedupSummary, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3)
        || !indices.len().is_multiple_of(3)
        || normals.len() != positions.len()
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let vertex_count = positions.len() / 3;
    if uvs.len() != vertex_count * 2 || out_indices.len() < indices.len() {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    for &idx in indices {
        if (idx as usize) >= vertex_count {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }

    let tri_count = indices.len() / 3;
    if max_triangles > 0 && tri_count > max_triangles {
        return Ok(SkpDedupSummary {
            kept_index_count: indices.len(),
            removed_triangles: 0,
            skipped: true,
        });
    }
    if tri_count < 2 {
        copy_slice_prefix(out_indices, indices);
        return Ok(SkpDedupSummary {
            kept_index_count: indices.len(),
            removed_triangles: 0,
            skipped: false,
        });
    }

    let bucket_count = tri_count
        .checked_mul(2)
        .and_then(|v| v.checked_add(1))
        .ok_or(Scene3dKernelError::InvalidDimensions)?;
    let mut heads = vec![0i32; bucket_count];
    let mut links = vec![0i32; tri_count];
    let mut removed_triangles = 0usize;

    for tri in 0..tri_count {
        let offset = tri * 3;
        let a = indices[offset] as usize;
        let b = indices[offset + 1] as usize;
        let c = indices[offset + 2] as usize;
        if !triangle_has_area(positions, a, b, c) {
            continue;
        }
        let hash = position_fnv1a_hash(positions, a)
            .wrapping_add(position_fnv1a_hash(positions, b))
            .wrapping_add(position_fnv1a_hash(positions, c));
        let bucket = (hash as usize) % bucket_count;
        let mut candidates = 0usize;
        let mut entry = heads[bucket];
        while entry != 0 {
            candidates += 1;
            if candidates > SKP_DEDUP_MAX_CANDIDATES {
                return Ok(SkpDedupSummary {
                    kept_index_count: indices.len(),
                    removed_triangles: 0,
                    skipped: true,
                });
            }
            let prev_tri = (entry - 1) as usize;
            if same_oriented_triangle(positions, normals, uvs, indices, offset, prev_tri * 3) {
                links[tri] = -1;
                removed_triangles += 1;
                break;
            }
            entry = links[prev_tri];
        }
        if links[tri] != -1 {
            links[tri] = heads[bucket];
            heads[bucket] = (tri + 1) as i32;
        }
    }

    if removed_triangles == 0 {
        copy_slice_prefix(out_indices, indices);
        return Ok(SkpDedupSummary {
            kept_index_count: indices.len(),
            removed_triangles: 0,
            skipped: false,
        });
    }

    let mut next = 0usize;
    for (tri, &link) in links.iter().enumerate() {
        if link == -1 {
            continue;
        }
        let src = tri * 3;
        out_indices[next] = indices[src];
        out_indices[next + 1] = indices[src + 1];
        out_indices[next + 2] = indices[src + 2];
        next += 3;
    }

    Ok(SkpDedupSummary {
        kept_index_count: next,
        removed_triangles,
        skipped: false,
    })
}

#[inline]
fn normalize3_or(v: [f32; 3], fallback: [f32; 3]) -> [f32; 3] {
    let len_sq = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
    if len_sq > 1e-12 && len_sq.is_finite() {
        let inv = 1.0 / sqrt_f32(len_sq);
        [v[0] * inv, v[1] * inv, v[2] * inv]
    } else {
        fallback
    }
}

#[derive(Clone, Copy)]
struct MirrorPass {
    center: [f32; 3],
    delta: [f32; 3],
    normal: [f32; 3],
}

fn build_symmetry_passes(params: &SculptDeformParams) -> ([MirrorPass; 8], usize) {
    let base_normal = normalize3_or(params.brush_normal, [0.0, 1.0, 0.0]);
    let mut active_mask = 0u32;
    for (axis, &bn) in base_normal.iter().enumerate() {
        if (params.symmetry_mask & (1 << axis)) != 0
            && (params.center[axis].abs() > 5e-7
                || params.delta[axis].abs() > 5e-7
                || bn.abs() > 5e-7)
        {
            active_mask |= 1 << axis;
        }
    }
    let (signs, count) = build_axis_mirror_signs(active_mask, true);
    let mut passes = [MirrorPass {
        center: [0.0; 3],
        delta: [0.0; 3],
        normal: [0.0, 1.0, 0.0],
    }; 8];
    for i in 0..count {
        let s = signs[i];
        passes[i] = MirrorPass {
            center: [
                params.center[0] * s[0],
                params.center[1] * s[1],
                params.center[2] * s[2],
            ],
            delta: [
                params.delta[0] * s[0],
                params.delta[1] * s[1],
                params.delta[2] * s[2],
            ],
            normal: [
                base_normal[0] * s[0],
                base_normal[1] * s[1],
                base_normal[2] * s[2],
            ],
        };
    }
    (passes, count)
}

/// 5모드(`Grab/Inflate/Flatten/Pinch/Smooth`) + 대칭축(`bit0=X, bit1=Y, bit2=Z`) + 선택적 CSR 인접 테이블로
/// 정점을 제자리 무할당(zero-alloc) 변형한다.
pub fn sculpt_deform_symmetric_f32(
    positions: &mut [f32],
    normals: Option<&[f32]>,
    csr_offsets: Option<&[u32]>,
    csr_neighbors: Option<&[u32]>,
    params: &SculptDeformParams,
) -> Result<usize, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3) {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !params.radius.is_finite()
        || params.radius <= 0.0
        || !params.strength.is_finite()
        || params.symmetry_mask > 7
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let vertex_count = positions.len() / 3;
    if let Some(n) = normals {
        if n.len() != positions.len() {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
    }
    if let (Some(offsets), Some(neighbors)) = (csr_offsets, csr_neighbors) {
        if !offsets.is_empty() && offsets.len() != vertex_count + 1 {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
        if let Some(&last) = offsets.last() {
            if (last as usize) > neighbors.len() {
                return Err(Scene3dKernelError::OutOfBounds);
            }
        }
    }

    let radius = params.radius;
    let radius_sq = radius * radius;
    let inv_radius = 1.0 / radius;
    let strength = params.strength;
    let (passes, pass_count) = build_symmetry_passes(params);
    let mut modified_hits = 0usize;

    for pass in &passes[..pass_count] {
        let cx = pass.center[0];
        let cy = pass.center[1];
        let cz = pass.center[2];
        let mut v = 0usize;
        while v < vertex_count {
            let block_end = (v + 4).min(vertex_count);
            let mut falloff_block = [0.0f32; 4];
            let mut dist_sq_block = [f32::INFINITY; 4];
            if v + 4 <= vertex_count {
                let b0 = v * 3;
                let d2 = sculpt_dist_sq_4(
                    [
                        positions[b0],
                        positions[b0 + 3],
                        positions[b0 + 6],
                        positions[b0 + 9],
                    ],
                    [
                        positions[b0 + 1],
                        positions[b0 + 4],
                        positions[b0 + 7],
                        positions[b0 + 10],
                    ],
                    [
                        positions[b0 + 2],
                        positions[b0 + 5],
                        positions[b0 + 8],
                        positions[b0 + 11],
                    ],
                    pass.center,
                );
                if d2[0] >= radius_sq
                    && d2[1] >= radius_sq
                    && d2[2] >= radius_sq
                    && d2[3] >= radius_sq
                {
                    v += 4;
                    continue;
                }
                dist_sq_block = d2;
                falloff_block = sculpt_falloff_from_dist_sq_4(d2, inv_radius);
            } else {
                for lane in 0..(block_end - v) {
                    let b = (v + lane) * 3;
                    let dx = positions[b] - cx;
                    let dy = positions[b + 1] - cy;
                    let dz = positions[b + 2] - cz;
                    let d2 = dx * dx + dy * dy + dz * dz;
                    dist_sq_block[lane] = d2;
                    if d2 < radius_sq {
                        let t = 1.0 - sqrt_f32(d2) * inv_radius;
                        falloff_block[lane] = t * t * (3.0 - 2.0 * t);
                    }
                }
            }
            for lane in 0..(block_end - v) {
                if dist_sq_block[lane] >= radius_sq {
                    continue;
                }
                let vi = v + lane;
                let base = vi * 3;
                let px = positions[base];
                let py = positions[base + 1];
                let pz = positions[base + 2];
                let dx = px - cx;
                let dy = py - cy;
                let dz = pz - cz;
                let weight = falloff_block[lane] * strength;
                if weight.abs() <= 1e-8 {
                    continue;
                }
                match params.mode {
                    SculptDeformMode::Grab => {
                        positions[base] = px + pass.delta[0] * weight;
                        positions[base + 1] = py + pass.delta[1] * weight;
                        positions[base + 2] = pz + pass.delta[2] * weight;
                    }
                    SculptDeformMode::Inflate => {
                        let dir = if let Some(n) = normals {
                            normalize3_or([n[base], n[base + 1], n[base + 2]], pass.normal)
                        } else {
                            normalize3_or([dx, dy, dz], pass.normal)
                        };
                        positions[base] = px + dir[0] * weight;
                        positions[base + 1] = py + dir[1] * weight;
                        positions[base + 2] = pz + dir[2] * weight;
                    }
                    SculptDeformMode::Flatten => {
                        let factor = clamp_f32(weight, 0.0, 1.0);
                        let signed_dist =
                            dx * pass.normal[0] + dy * pass.normal[1] + dz * pass.normal[2];
                        positions[base] = px - pass.normal[0] * signed_dist * factor;
                        positions[base + 1] = py - pass.normal[1] * signed_dist * factor;
                        positions[base + 2] = pz - pass.normal[2] * signed_dist * factor;
                    }
                    SculptDeformMode::Pinch => {
                        let factor = clamp_f32(weight, -1.0, 1.0);
                        positions[base] = px - dx * factor;
                        positions[base + 1] = py - dy * factor;
                        positions[base + 2] = pz - dz * factor;
                    }
                    SculptDeformMode::Smooth => {
                        let factor = clamp_f32(weight, 0.0, 1.0);
                        let mut smoothed = false;
                        if let (Some(offsets), Some(neighbors)) = (csr_offsets, csr_neighbors) {
                            if offsets.len() == vertex_count + 1 {
                                smoothed = true;
                                let start = offsets[vi] as usize;
                                let end = (offsets[vi + 1] as usize).min(neighbors.len());
                                if start < end {
                                    let mut sx = 0.0f32;
                                    let mut sy = 0.0f32;
                                    let mut sz = 0.0f32;
                                    let mut valid = 0u32;
                                    for &nbr in &neighbors[start..end] {
                                        let ni = nbr as usize;
                                        if ni < vertex_count {
                                            let nb = ni * 3;
                                            sx += positions[nb];
                                            sy += positions[nb + 1];
                                            sz += positions[nb + 2];
                                            valid += 1;
                                        }
                                    }
                                    if valid > 0 {
                                        let inv = 1.0 / (valid as f32);
                                        positions[base] = px + (sx * inv - px) * factor;
                                        positions[base + 1] = py + (sy * inv - py) * factor;
                                        positions[base + 2] = pz + (sz * inv - pz) * factor;
                                    }
                                }
                            }
                        }
                        if !smoothed {
                            let signed_dist =
                                dx * pass.normal[0] + dy * pass.normal[1] + dz * pass.normal[2];
                            positions[base] = px - pass.normal[0] * signed_dist * (factor * 0.5);
                            positions[base + 1] =
                                py - pass.normal[1] * signed_dist * (factor * 0.5);
                            positions[base + 2] =
                                pz - pass.normal[2] * signed_dist * (factor * 0.5);
                        }
                    }
                }
                modified_hits += 1;
            }
            v = block_end;
        }
    }

    Ok(modified_hits)
}

/// 삼각형 외적 크기(면적×2)를 가중치로 정점 법선을 무할당 재계산한다.
pub fn recompute_area_weighted_normals_f32(
    positions: &[f32],
    indices: &[u32],
    out_normals: &mut [f32],
) -> Result<usize, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3)
        || !indices.len().is_multiple_of(3)
        || out_normals.len() != positions.len()
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let vertex_count = positions.len() / 3;
    out_normals.fill(0.0);

    for tri in indices.as_chunks::<3>().0 {
        let a = tri[0] as usize;
        let b = tri[1] as usize;
        let c = tri[2] as usize;
        if a >= vertex_count || b >= vertex_count || c >= vertex_count {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        let ab = a * 3;
        let bb = b * 3;
        let cb = c * 3;
        let ux = positions[bb] - positions[ab];
        let uy = positions[bb + 1] - positions[ab + 1];
        let uz = positions[bb + 2] - positions[ab + 2];
        let vx = positions[cb] - positions[ab];
        let vy = positions[cb + 1] - positions[ab + 1];
        let vz = positions[cb + 2] - positions[ab + 2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;

        out_normals[ab] += nx;
        out_normals[ab + 1] += ny;
        out_normals[ab + 2] += nz;
        out_normals[bb] += nx;
        out_normals[bb + 1] += ny;
        out_normals[bb + 2] += nz;
        out_normals[cb] += nx;
        out_normals[cb + 1] += ny;
        out_normals[cb + 2] += nz;
    }

    // 4정점 동시 f32x4 SIMD128 법선 정규화
    let simd_blocks = vertex_count / 4;
    for b in 0..simd_blocks {
        let o = b * 12;
        let lens = vec3_len_4_f32(
            [
                out_normals[o],
                out_normals[o + 3],
                out_normals[o + 6],
                out_normals[o + 9],
            ],
            [
                out_normals[o + 1],
                out_normals[o + 4],
                out_normals[o + 7],
                out_normals[o + 10],
            ],
            [
                out_normals[o + 2],
                out_normals[o + 5],
                out_normals[o + 8],
                out_normals[o + 11],
            ],
        );
        for (lane, &len) in lens.iter().enumerate() {
            let k = o + lane * 3;
            if len > 1e-6 && len.is_finite() {
                let inv = 1.0 / len;
                out_normals[k] *= inv;
                out_normals[k + 1] *= inv;
                out_normals[k + 2] *= inv;
            } else {
                out_normals[k] = 0.0;
                out_normals[k + 1] = 1.0;
                out_normals[k + 2] = 0.0;
            }
        }
    }
    for n in out_normals[simd_blocks * 12..].as_chunks_mut::<3>().0 {
        let unit = normalize3_or([n[0], n[1], n[2]], [0.0, 1.0, 0.0]);
        n[0] = unit[0];
        n[1] = unit[1];
        n[2] = unit[2];
    }
    Ok(vertex_count)
}

#[inline]
fn quantize_coord(v: f32, inv_eps: f64) -> i64 {
    let scaled = f64::from(v) * inv_eps;
    if !scaled.is_finite() {
        return 0;
    }
    clamp_f64(
        crate::round_js_f64(scaled),
        i64::MIN as f64 / 2.0,
        i64::MAX as f64 / 2.0,
    ) as i64
}

/// 양자화 격자(`epsilon`)로 근접 정점을 용접하고 새 인덱스·리맵 테이블을 생성한다.
pub fn weld_quantized_vertices_f32(
    positions: &[f32],
    indices: &[u32],
    epsilon: f32,
    out_positions: &mut [f32],
    out_indices: &mut [u32],
    mut out_remap: Option<&mut [u32]>,
) -> Result<usize, Scene3dKernelError> {
    if !positions.len().is_multiple_of(3)
        || out_positions.len() < positions.len()
        || out_indices.len() != indices.len()
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if !epsilon.is_finite() || epsilon <= 0.0 {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let vertex_count = positions.len() / 3;
    if let Some(ref remap) = out_remap {
        if remap.len() != vertex_count {
            return Err(Scene3dKernelError::BufferLengthMismatch);
        }
    }
    for &idx in indices {
        if (idx as usize) >= vertex_count {
            return Err(Scene3dKernelError::InvalidParameter);
        }
    }
    if vertex_count == 0 {
        return Ok(0);
    }

    let inv_eps = 1.0 / f64::from(epsilon);
    let mut weld_map = Int3WeldMap::with_capacity(vertex_count);
    let mut remap = vec![0u32; vertex_count];

    for (v, dst_remap) in remap.iter_mut().enumerate() {
        let base = v * 3;
        let x = positions[base];
        let y = positions[base + 1];
        let z = positions[base + 2];
        let key = [
            quantize_coord(x, inv_eps),
            quantize_coord(y, inv_eps),
            quantize_coord(z, inv_eps),
        ];
        let (wid, inserted) = weld_map.get_or_insert_seq(key);
        if inserted {
            let dst = (wid as usize) * 3;
            out_positions[dst] = x;
            out_positions[dst + 1] = y;
            out_positions[dst + 2] = z;
        }
        *dst_remap = wid;
    }

    for i in 0..indices.len() {
        out_indices[i] = remap[indices[i] as usize];
    }
    if let Some(ref mut remap_out) = out_remap {
        copy_slice_prefix(remap_out, &remap);
    }
    Ok(weld_map.len())
}
