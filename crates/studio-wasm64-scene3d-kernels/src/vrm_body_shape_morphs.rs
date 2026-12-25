//! VRM 체형 둘레 12키 모프 델타 및 야코비안 법선 보정 SIMD128(`f64x2`) 커널 (Export #59).
//!
//! `studio-vrm-body-shape-core.ts::computeStudioVrmBodyShapeMorphs` 및
//! `studio-vrm-body-shape-fields.ts::evaluateStudioVrmBodyShapeField`와 0-ULP 결정론으로 일치한다.
//! 전 함수 `#![forbid(unsafe_code)]`.

#![forbid(unsafe_code)]

use crate::simd_math::hypot3_f64;
use crate::xpbd_cloth_capsules::all_finite_f64;
use crate::{clamp01_f64, Scene3dKernelError};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use core::arch::wasm32::{f64x2, f64x2_add, f64x2_extract_lane, f64x2_mul, f64x2_splat};
#[cfg(all(target_arch = "wasm64", target_feature = "simd128"))]
use core::arch::wasm64::{f64x2, f64x2_add, f64x2_extract_lane, f64x2_mul, f64x2_splat};

/// `layout_f64` 고정 패킹 길이 (`12 + 4 + 4 + 15 + 25 + 63 + 21 = 144`).
pub const VRM_BODY_SHAPE_LAYOUT_F64_LEN: usize = 144;
/// `layout_meta` 고정 패킹 길이 (`1 + 1 + 2 + 5 + 25 = 34`).
pub const VRM_BODY_SHAPE_LAYOUT_META_LEN: usize = 34;
/// 체형 둘레 키 총 개수 (`STUDIO_VRM_BODY_SHAPE_KEYS.length = 12`).
pub const VRM_BODY_SHAPE_MAX_KEYS: usize = 12;
/// 체형 둘레 부위 총 개수 (`REGIONS.length = 15`).
pub const VRM_BODY_SHAPE_REGION_COUNT: usize = 15;

const KEY_REGION_MASK: [u16; VRM_BODY_SHAPE_MAX_KEYS] = [
    1 << 4,                                    // 0: neckThickness
    (1 << 5) | (1 << 6) | (1 << 3) | (1 << 4), // 1: shoulderSlope
    (1 << 2) | (1 << 3),                       // 2: chestWidth
    (1 << 2) | (1 << 3),                       // 3: chestDepth
    1 << 1,                                    // 4: waistWidth
    1 << 1,                                    // 5: waistHeight
    1 << 0,                                    // 6: hipWidth
    (1 << 0) | (1 << 11) | (1 << 12),          // 7: hipDepth
    (1 << 11) | (1 << 12),                     // 8: thighThickness
    (1 << 13) | (1 << 14),                     // 9: calfThickness
    (1 << 7) | (1 << 8),                       // 10: upperArmThickness
    (1 << 9) | (1 << 10),                      // 11: forearmThickness
];

#[derive(Clone, Copy)]
struct Fade {
    keep: f64,
    grad: Option<[f64; 3]>,
}

/// 패킹된 `layout_f64[144]`·`layout_meta[34]`를 스택 복사 없이 직접 참조하는 무복사 뷰.
#[derive(Clone, Copy)]
struct LayoutView<'a> {
    f: &'a [f64; VRM_BODY_SHAPE_LAYOUT_F64_LEN],
    m: &'a [u8; VRM_BODY_SHAPE_LAYOUT_META_LEN],
    seg_mask: u16,
}

impl<'a> LayoutView<'a> {
    fn parse(f_slice: &'a [f64], m_slice: &'a [u8]) -> Result<Self, Scene3dKernelError> {
        let f: &'a [f64; VRM_BODY_SHAPE_LAYOUT_F64_LEN] =
            f_slice.try_into().map_err(|_| Scene3dKernelError::BufferLengthMismatch)?;
        let m: &'a [u8; VRM_BODY_SHAPE_LAYOUT_META_LEN] =
            m_slice.try_into().map_err(|_| Scene3dKernelError::BufferLengthMismatch)?;
        if !all_finite_f64(f) || m[0] > 1 || m[1] > 0x1f || m[3] > 1 {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        if m[4..9].iter().any(|&kc| kc > 5) || m[9..34].iter().any(|&r| r >= 5) {
            return Err(Scene3dKernelError::InvalidParameter);
        }
        Ok(Self { f, m, seg_mask: u16::from(m[2]) | (u16::from(m[3]) << 8) })
    }

    #[inline(always)]
    fn v3(&self, off: usize) -> [f64; 3] {
        [self.f[off], self.f[off + 1], self.f[off + 2]]
    }

    #[inline(always)]
    fn has_bind(&self) -> bool {
        self.m[0] != 0
    }

    #[inline]
    fn chain(&self, region: usize) -> Option<[f64; 3]> {
        if region < 5 && (self.m[1] & (1u8 << region)) != 0 {
            Some(self.v3(20 + region * 3))
        } else {
            None
        }
    }

    #[inline]
    fn segment(&self, region: usize) -> Option<([f64; 3], [f64; 3], f64)> {
        let idx = match region {
            4 => 0,
            7..=14 => region - 6,
            _ => return None,
        };
        if (self.seg_mask & (1u16 << idx)) != 0 {
            let b = 60 + idx * 7;
            Some((self.v3(b), self.v3(b + 3), self.f[b + 6]))
        } else {
            None
        }
    }
}

#[inline(always)]
fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline(always)]
fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    (a[0] * b[0] + a[1] * b[1]) + a[2] * b[2]
}

#[inline(always)]
fn scale3(a: [f64; 3], s: f64) -> [f64; 3] {
    [a[0] * s, a[1] * s, a[2] * s]
}

#[inline]
fn apply3(m: &[f64], x: f64, y: f64, z: f64) -> [f64; 3] {
    [
        (m[0] * x + m[1] * y) + m[2] * z,
        (m[3] * x + m[4] * y) + m[5] * z,
        (m[6] * x + m[7] * y) + m[8] * z,
    ]
}

#[inline]
fn apply_transposed3(m: &[f64], x: f64, y: f64, z: f64) -> [f64; 3] {
    [
        (m[0] * x + m[3] * y) + m[6] * z,
        (m[1] * x + m[4] * y) + m[7] * z,
        (m[2] * x + m[5] * y) + m[8] * z,
    ]
}

#[inline]
fn fade_out(d: f64, d0: f64, d1: f64) -> (f64, f64) {
    let span = d1 - d0;
    let x = (d - d0) / span;
    if x <= 0.0 {
        (1.0, 0.0)
    } else if x >= 1.0 {
        (0.0, 0.0)
    } else {
        (1.0 - (x * x) * (3.0 - 2.0 * x), -((6.0 * x) * (1.0 - x)) / span)
    }
}

#[inline]
fn soft_cap(x: f64, cap: f64, w: f64) -> (f64, f64) {
    if x <= cap - w {
        (x, 1.0)
    } else if x >= cap + w {
        (cap, 0.0)
    } else {
        let over = x - (cap - w);
        (x - (over * over) / (4.0 * w), 1.0 - over / (2.0 * w))
    }
}

#[inline]
fn add_move(out: &mut [f64; 12], v: [f64; 3], s: f64) {
    out[0] += v[0] * s;
    out[1] += v[1] * s;
    out[2] += v[2] * s;
}

#[inline(never)]
fn add_outer(out: &mut [f64; 12], a: [f64; 3], b: [f64; 3], s: f64) {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let vb01 = f64x2(b[0], b[1]);
        for (i, &ai) in a.iter().enumerate() {
            let sa = s * ai;
            let base = 3 + i * 3;
            let next = f64x2_add(f64x2(out[base], out[base + 1]), f64x2_mul(f64x2_splat(sa), vb01));
            out[base] = f64x2_extract_lane::<0>(next);
            out[base + 1] = f64x2_extract_lane::<1>(next);
            out[base + 2] += sa * b[2];
        }
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    {
        for (i, &ai) in a.iter().enumerate() {
            let sa = s * ai;
            let base = 3 + i * 3;
            out[base] += sa * b[0];
            out[base + 1] += sa * b[1];
            out[base + 2] += sa * b[2];
        }
    }
}

#[inline]
fn accum_jacobian_f64x2(jac: &mut [f64; 9], sample_jac: &[f64], weight: f64) {
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let vw = f64x2_splat(weight);
        for i in (0..8).step_by(2) {
            let sum = f64x2_add(
                f64x2(jac[i], jac[i + 1]),
                f64x2_mul(vw, f64x2(sample_jac[i], sample_jac[i + 1])),
            );
            jac[i] = f64x2_extract_lane::<0>(sum);
            jac[i + 1] = f64x2_extract_lane::<1>(sum);
        }
        jac[8] += weight * sample_jac[8];
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    {
        for i in 0..9 {
            jac[i] += weight * sample_jac[i];
        }
    }
}

#[inline(never)]
fn torso_fade(layout: &LayoutView<'_>, center: [f64; 3], p: [f64; 3]) -> Fade {
    let up = layout.v3(6);
    let body_r = layout.f[15];
    let offset = sub3(p, center);
    let horiz = sub3(offset, scale3(up, dot3(offset, up)));
    let rho = hypot3_f64(horiz[0], horiz[1], horiz[2]);
    let (keep, slope) = fade_out(rho, 1.25 * body_r, 2.5 * body_r);
    let grad = if slope != 0.0 && rho > 1e-9 { Some(scale3(horiz, slope / rho)) } else { None };
    Fade { keep, grad }
}

#[inline]
fn combine_fades(a: Fade, b: Fade) -> Fade {
    if a.grad.is_none() && b.grad.is_none() {
        return Fade { keep: a.keep * b.keep, grad: None };
    }
    let mut g = [0.0_f64; 3];
    for (i, slot) in g.iter_mut().enumerate() {
        let ga = if let Some(ag) = a.grad { b.keep * ag[i] } else { 0.0 };
        let gb = if let Some(bg) = b.grad { a.keep * bg[i] } else { 0.0 };
        *slot = ga + gb;
    }
    Fade { keep: a.keep * b.keep, grad: Some(g) }
}

#[inline]
fn limb_fade(
    layout: &LayoutView<'_>,
    region: usize,
    seg_d: [f64; 3],
    seg_len: f64,
    radial: [f64; 3],
    r: f64,
    t: f64,
) -> Fade {
    let radial_fade = |r0: f64, r1: f64| -> Fade {
        let (keep, slope) = fade_out(r, r0, r1);
        let grad = if slope != 0.0 && r > 1e-9 { Some(scale3(radial, slope / r)) } else { None };
        Fade { keep, grad }
    };
    if region == 4 {
        let nr = layout.f[13];
        return radial_fade(1.4 * nr, 2.2 * nr);
    }
    let br = layout.f[15];
    let radius = radial_fade(0.9 * br, 1.8 * br);
    let outside = if t < 0.0 { -t } else if t > seg_len { t - seg_len } else { 0.0 };
    let (keep, slope) = fade_out(outside, br, 2.0 * br);
    let axial = Fade {
        keep,
        grad: if slope != 0.0 { Some(scale3(seg_d, if t < 0.0 { -slope } else { slope })) } else { None },
    };
    combine_fades(radius, axial)
}

#[inline(never)]
fn apply_fade(out: &mut [f64; 12], fade: Fade) -> bool {
    if fade.keep <= 0.0 {
        return false;
    }
    if fade.keep >= 1.0 && fade.grad.is_none() {
        return true;
    }
    let move_v = [out[0], out[1], out[2]];
    #[cfg(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128"))]
    {
        let vk = f64x2_splat(fade.keep);
        for i in (0..12).step_by(2) {
            let v = f64x2_mul(f64x2(out[i], out[i + 1]), vk);
            out[i] = f64x2_extract_lane::<0>(v);
            out[i + 1] = f64x2_extract_lane::<1>(v);
        }
    }
    #[cfg(not(all(any(target_arch = "wasm32", target_arch = "wasm64"), target_feature = "simd128")))]
    {
        for v in out.iter_mut() {
            *v *= fade.keep;
        }
    }
    if let Some(g) = fade.grad {
        add_outer(out, move_v, g, 1.0);
    }
    true
}

#[inline(never)]
fn evaluate_field(
    layout: &LayoutView<'_>,
    key: u8,
    region: usize,
    p: [f64; 3],
    out: &mut [f64; 12],
) -> bool {
    out.fill(0.0);
    let (origin, l, u, f) = (layout.v3(0), layout.v3(3), layout.v3(6), layout.v3(9));
    match key {
        0 | 8 | 9 | 10 | 11 => {
            let Some((seg_a, seg_d, seg_len)) = layout.segment(region) else { return false };
            let offset = sub3(p, seg_a);
            let t = dot3(offset, seg_d);
            let radial = sub3(offset, scale3(seg_d, t));
            let r = hypot3_f64(radial[0], radial[1], radial[2]);
            add_move(out, radial, 1.0);
            out[3] += 1.0;
            out[7] += 1.0;
            out[11] += 1.0;
            add_outer(out, seg_d, seg_d, -1.0);
            apply_fade(out, limb_fade(layout, region, seg_d, seg_len, radial, r, t))
        }
        2 | 4 | 6 => {
            let Some(center) = layout.chain(region) else { return false };
            let offset = sub3(p, center);
            add_move(out, l, dot3(offset, l));
            add_outer(out, l, l, 1.0);
            if key == 4 {
                add_move(out, f, 0.5 * dot3(offset, f));
                add_outer(out, f, f, 0.5);
            }
            apply_fade(out, torso_fade(layout, center, p))
        }
        3 => {
            let Some(center) = layout.chain(region) else { return false };
            let depth = dot3(sub3(p, center), f);
            if depth <= 0.0 { return false; }
            add_move(out, f, depth);
            add_outer(out, f, f, 1.0);
            apply_fade(out, torso_fade(layout, center, p))
        }
        7 => {
            let depth = dot3(sub3(p, origin), f);
            if depth >= 0.0 { return false; }
            let mut keep = 1.0_f64;
            let mut grad: Option<[f64; 3]> = None;
            if region != 0 {
                let Some((seg_a, seg_d, seg_len)) = layout.segment(region) else { return false };
                let half = 0.5 * seg_len;
                let t = dot3(sub3(p, seg_a), seg_d);
                keep = clamp01_f64(1.0 - t / half);
                if t > 0.0 && t < half { grad = Some(scale3(seg_d, -1.0 / half)); }
            }
            if keep <= 0.0 { return false; }
            add_move(out, f, keep * depth);
            add_outer(out, f, f, keep);
            if let Some(g) = grad { add_outer(out, f, g, depth); }
            let hhs = layout.f[14];
            let (deep, deep_slope) = fade_out(-depth, 2.0 * hhs, 4.0 * hhs);
            let behind = Fade {
                keep: deep,
                grad: if deep_slope != 0.0 { Some(scale3(f, -deep_slope)) } else { None },
            };
            apply_fade(out, combine_fades(behind, torso_fade(layout, origin, p)))
        }
        5 => {
            let center = layout.chain(region).unwrap_or(origin);
            add_move(out, u, layout.f[12]);
            apply_fade(out, torso_fade(layout, center, p))
        }
        1 => {
            let neck = layout.chain(4).unwrap_or(origin);
            let side = dot3(sub3(p, neck), l);
            let nr = layout.f[13];
            let beyond = side.abs() - nr;
            if beyond <= 0.0 { return false; }
            let (sh_h, sh_r) = if side >= 0.0 { (layout.f[16], layout.f[17]) } else { (layout.f[18], layout.f[19]) };
            let band = 0.35 * sh_r;
            let top = 0.5 + (dot3(sub3(p, origin), u) - sh_h) / (2.0 * band);
            if top <= 0.0 { return false; }
            let topness = if top < 1.0 { top } else { 1.0 };
            let cap = 1.1 * (sh_r - nr).max(1e-4);
            let (reach, reach_slope) = soft_cap(beyond, cap, 0.25 * cap);
            add_move(out, u, -reach * topness);
            let sign_side = if side > 0.0 { 1.0 } else if side < 0.0 { -1.0 } else { side };
            if reach_slope != 0.0 { add_outer(out, u, l, (-topness * reach_slope) * sign_side); }
            if top < 1.0 { add_outer(out, u, u, -reach / (2.0 * band)); }
            apply_fade(out, torso_fade(layout, neck, p))
        }
        _ => false,
    }
}

/// 요청된 체형 키 목록(`1..=12`)에 대해 키-메이저 상대 모프 위치·법선 델타를 일괄 계산한다.
#[allow(clippy::too_many_arguments)]
pub fn vrm_body_shape_morphs_f64(
    positions: &[f64],
    normals: Option<&[f64]>,
    skin_indices: &[u32],
    skin_weights: &[f64],
    stride: usize,
    joint_regions: &[u8],
    layout_f64: &[f64],
    layout_meta: &[u8],
    wanted_keys: &[u8],
    out_pos_deltas: &mut [f32],
    mut out_nrm_deltas: Option<&mut [f32]>,
    out_touched: &mut [u8],
) -> Result<usize, Scene3dKernelError> {
    if stride < 1
        || wanted_keys.is_empty()
        || wanted_keys.len() > VRM_BODY_SHAPE_MAX_KEYS
        || normals.is_some() != out_nrm_deltas.is_some()
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    if !positions.len().is_multiple_of(3) {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    let vertex_count = positions.len() / 3;
    let wanted_count = wanted_keys.len();
    let skin_len = vertex_count.checked_mul(stride).ok_or(Scene3dKernelError::InvalidDimensions)?;
    let out_len = positions.len().checked_mul(wanted_count).ok_or(Scene3dKernelError::InvalidDimensions)?;
    if skin_indices.len() != skin_len
        || skin_weights.len() != skin_len
        || out_pos_deltas.len() != out_len
        || out_touched.len() != wanted_count
        || normals.is_some_and(|n| n.len() != positions.len())
        || out_nrm_deltas.as_ref().is_some_and(|n| n.len() != out_len)
    {
        return Err(Scene3dKernelError::BufferLengthMismatch);
    }
    if wanted_keys.iter().any(|&k| usize::from(k) >= VRM_BODY_SHAPE_MAX_KEYS) {
        return Err(Scene3dKernelError::InvalidParameter);
    }
    let layout = LayoutView::parse(layout_f64, layout_meta)?;
    if !all_finite_f64(positions)
        || !all_finite_f64(skin_weights)
        || normals.is_some_and(|n| !all_finite_f64(n))
    {
        return Err(Scene3dKernelError::InvalidParameter);
    }

    out_pos_deltas.fill(0.0);
    if let Some(ref mut out_n) = out_nrm_deltas {
        out_n.fill(0.0);
    }
    out_touched.fill(0);
    if vertex_count == 0 {
        return Ok(0);
    }

    let joint_count = joint_regions.len();
    let origin = layout.v3(0);
    let up = layout.v3(6);
    let has_bind = layout.has_bind();
    let bind_fwd = &layout.f[123..132];
    let bind_tr = layout.v3(132);
    let bind_inv = &layout.f[135..144];

    let mut region_weight = [0.0_f64; VRM_BODY_SHAPE_REGION_COUNT];
    let mut region_touched = [0u8; VRM_BODY_SHAPE_REGION_COUNT];
    let mut touched_regions = [0u8; VRM_BODY_SHAPE_REGION_COUNT];
    let mut sample = [0.0_f64; 12];
    let mut jacobian = [0.0_f64; 9];

    for vertex in 0..vertex_count {
        let v_off = vertex * 3;
        let (lx, ly, lz) = (positions[v_off], positions[v_off + 1], positions[v_off + 2]);
        let p = if has_bind {
            let b = apply3(bind_fwd, lx, ly, lz);
            [b[0] + bind_tr[0], b[1] + bind_tr[1], b[2] + bind_tr[2]]
        } else {
            [lx, ly, lz]
        };
        let height = dot3(sub3(p, origin), up);

        let mut touched_len = 0usize;
        let mut add_share = |reg: usize, share: f64| {
            if share <= 0.0 || !share.is_finite() {
                return;
            }
            if region_touched[reg] == 0 {
                region_touched[reg] = 1;
                touched_regions[touched_len] = reg as u8;
                touched_len += 1;
            }
            region_weight[reg] += share;
        };

        let s_base = vertex * stride;
        for slot in 0..stride {
            let weight = skin_weights[s_base + slot];
            if weight <= 0.0 { continue; }
            let j_idx = skin_indices[s_base + slot] as usize;
            let reg = if j_idx < joint_count { usize::from(joint_regions[j_idx]) } else { 255 };
            if reg >= VRM_BODY_SHAPE_REGION_COUNT { continue; }
            if reg < 5 {
                let kc = usize::from(layout.m[4 + reg]);
                let kr = 9 + reg * 5;
                let kh = 35 + reg * 5;
                if kc == 0 {
                    add_share(reg, weight);
                } else if kc < 2 || height <= layout.f[kh] {
                    add_share(usize::from(layout.m[kr]), weight);
                } else {
                    let mut done = false;
                    for ki in 0..(kc - 1) {
                        let (low_h, high_h) = (layout.f[kh + ki], layout.f[kh + ki + 1]);
                        if height < high_h {
                            let t = (height - low_h) / (high_h - low_h);
                            add_share(usize::from(layout.m[kr + ki]), weight * (1.0 - t));
                            add_share(usize::from(layout.m[kr + ki + 1]), weight * t);
                            done = true;
                            break;
                        }
                    }
                    if !done {
                        add_share(usize::from(layout.m[kr + kc - 1]), weight);
                    }
                }
            } else {
                add_share(reg, weight);
            }
        }
        if touched_len == 0 { continue; }

        let mut normal: Option<[f64; 3]> = None;
        let mut normal_scale = 1.0_f64;
        if let Some(n_arr) = normals {
            let (nx, ny, nz) = (n_arr[v_off], n_arr[v_off + 1], n_arr[v_off + 2]);
            let bind_n = if has_bind { apply_transposed3(bind_inv, nx, ny, nz) } else { [nx, ny, nz] };
            normal_scale = hypot3_f64(bind_n[0], bind_n[1], bind_n[2]);
            if normal_scale > 1e-9 && normal_scale.is_finite() {
                let inv = 1.0 / normal_scale;
                normal = Some([bind_n[0] * inv, bind_n[1] * inv, bind_n[2] * inv]);
            }
        }

        for (key_idx, &key) in wanted_keys.iter().enumerate() {
            let mask = KEY_REGION_MASK[usize::from(key)];
            let (mut dx, mut dy, mut dz) = (0.0_f64, 0.0_f64, 0.0_f64);
            jacobian.fill(0.0);
            let mut any = false;
            for &reg_u8 in &touched_regions[..touched_len] {
                let reg = usize::from(reg_u8);
                if (mask & (1u16 << reg)) == 0 { continue; }
                if !evaluate_field(&layout, key, reg, p, &mut sample) { continue; }
                let w = region_weight[reg];
                dx += w * sample[0];
                dy += w * sample[1];
                dz += w * sample[2];
                accum_jacobian_f64x2(&mut jacobian, &sample[3..12], w);
                any = true;
            }
            if !any || (dx == 0.0 && dy == 0.0 && dz == 0.0) { continue; }
            let local = if has_bind { apply3(bind_inv, dx, dy, dz) } else { [dx, dy, dz] };
            if !local[0].is_finite() || !local[1].is_finite() || !local[2].is_finite() { continue; }
            let out_off = (key_idx * vertex_count + vertex) * 3;
            out_pos_deltas[out_off] = local[0] as f32;
            out_pos_deltas[out_off + 1] = local[1] as f32;
            out_pos_deltas[out_off + 2] = local[2] as f32;
            out_touched[key_idx] = 1;

            if let (Some(n), Some(ref mut out_n)) = (normal, &mut out_nrm_deltas) {
                let gx = (jacobian[0] * n[0] + jacobian[3] * n[1]) + jacobian[6] * n[2];
                let gy = (jacobian[1] * n[0] + jacobian[4] * n[1]) + jacobian[7] * n[2];
                let gz = (jacobian[2] * n[0] + jacobian[5] * n[1]) + jacobian[8] * n[2];
                let along = (n[0] * gx + n[1] * gy) + n[2] * gz;
                let bd = [along * n[0] - gx, along * n[1] - gy, along * n[2] - gz];
                let ld = if has_bind {
                    scale3(apply_transposed3(bind_fwd, bd[0], bd[1], bd[2]), normal_scale)
                } else {
                    bd
                };
                if ld[0].is_finite() && ld[1].is_finite() && ld[2].is_finite() {
                    out_n[out_off] = ld[0] as f32;
                    out_n[out_off + 1] = ld[1] as f32;
                    out_n[out_off + 2] = ld[2] as f32;
                }
            }
        }

        for &reg_u8 in &touched_regions[..touched_len] {
            let reg = usize::from(reg_u8);
            region_weight[reg] = 0.0;
            region_touched[reg] = 0;
        }
    }

    Ok(out_touched.iter().filter(|&&t| t != 0).count())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_layout() -> ([f64; VRM_BODY_SHAPE_LAYOUT_F64_LEN], [u8; VRM_BODY_SHAPE_LAYOUT_META_LEN]) {
        let mut f = [0.0_f64; VRM_BODY_SHAPE_LAYOUT_F64_LEN];
        let mut m = [0u8; VRM_BODY_SHAPE_LAYOUT_META_LEN];
        f[0..3].copy_from_slice(&[0.0, 0.95, 0.0]);
        f[3..6].copy_from_slice(&[1.0, 0.0, 0.0]);
        f[6..9].copy_from_slice(&[0.0, 1.0, 0.0]);
        f[9..12].copy_from_slice(&[0.0, 0.0, 1.0]);
        f[12] = 0.37; f[13] = 0.056; f[14] = 0.09; f[15] = 0.18;
        f[16..20].copy_from_slice(&[0.36, 0.16, 0.36, 0.16]);
        f[20..23].copy_from_slice(&[0.0, 0.95, 0.0]);
        f[23..26].copy_from_slice(&[0.0, 1.06, 0.0]);
        f[26..29].copy_from_slice(&[0.0, 1.16, 0.0]);
        f[29..32].copy_from_slice(&[0.0, 1.26, 0.0]);
        f[32..35].copy_from_slice(&[0.0, 1.32, 0.0]);
        m[1] = 0x1f;
        m[5] = 2; m[14] = 1; m[15] = 2;
        f[40] = 0.11; f[41] = 0.21;
        let s5 = 60 + 5 * 7;
        f[s5..s5 + 7].copy_from_slice(&[0.09, 0.90, 0.0, 0.0, -1.0, 0.0, 0.42]);
        m[2] = 1 << 5;
        (f, m)
    }

    #[test]
    fn computes_morphs_validates_meta_and_preserves_zero_mutation_on_error() {
        let (f, mut m) = sample_layout();
        let pos = [0.12_f64, 1.11, 0.08, 0.15, 0.72, 0.0];
        let nrm = [1.0_f64, 0.0, 0.0, 1.0, 0.0, 0.0];
        let s_idx = [0u32, 99, 1, 0];
        let s_w = [1.0_f64, 0.5, 1.0, 0.0];
        let j_reg = [1u8, 11u8];
        let keys = [4u8, 8u8, 5u8];
        let mut out_p = [55.0_f32; 18];
        let mut out_n = [66.0_f32; 18];
        let mut out_t = [7u8; 3];

        m[4] = 6;
        assert_eq!(
            vrm_body_shape_morphs_f64(
                &pos, Some(&nrm), &s_idx, &s_w, 2, &j_reg, &f, &m, &keys,
                &mut out_p, Some(&mut out_n), &mut out_t,
            ),
            Err(Scene3dKernelError::InvalidParameter),
        );
        assert!(out_p.iter().all(|&v| v == 55.0) && out_t.iter().all(|&v| v == 7));
        m[4] = 0;

        let touched = vrm_body_shape_morphs_f64(
            &pos, Some(&nrm), &s_idx, &s_w, 2, &j_reg, &f, &m, &keys,
            &mut out_p, Some(&mut out_n), &mut out_t,
        ).unwrap();
        assert_eq!(touched, 3);
        assert_eq!(out_t, [1, 1, 1]);
        assert!((out_p[0] - 0.06).abs() < 1e-6);
        assert!((out_p[2] - 0.02).abs() < 1e-6);
        assert!((out_p[9] - 0.06).abs() < 1e-6);
    }
}
