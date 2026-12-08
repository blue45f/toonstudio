//! 순수 안전 Rust(`#![forbid(unsafe_code)]`, `#![no_std]`) 드로잉·인쇄·망점·벡터 가속 커널 4종.
//! 1. `polyline_intersect_erase_spans_f32`: 2단 AABB 프리필터 평면 선분 교차 + 최근접 교차 구간 지우개 솔버
//! 2. `kuwahara_ink_smooth_rgba`: 적분 영상(SAT) 기반 O(W×H) 4사분면 분산 최소화 Kuwahara 엣지 보존 평활 필터
//! 3. `rgba_to_cmyk_gcr_u8`: 흰 종이 알파 합성 + GCR 100% + 선택적 총잉크량(TAC 240~400%) 배치 변환
//! 4. `halftone_rot_screen_u8`: 회전 격자 셀 평균 + 1px AA 망점 스크린(circle/line/diamond/cross/star + invert)

#![forbid(unsafe_code)]

use alloc::vec;
use alloc::vec::Vec;

use crate::extended_kernels::sqrt_f32;
use crate::kernels::FastKernelError;

pub const POLYLINE_STROKE_META_STRIDE: usize = 4;
pub const POLYLINE_ERASE_PARAM_LEN: usize = 6;
pub const POLYLINE_OUT_SPAN_STRIDE: usize = 4;
pub const POLYLINE_OUT_IX_STRIDE: usize = 10;
pub const POLYLINE_OUT_STATS_LEN: usize = 8;

pub const POLYLINE_FLAG_CLOSED: u32 = 1 << 0;
pub const POLYLINE_FLAG_TARGET: u32 = 1 << 1;
pub const POLYLINE_FLAG_REFER_OTHER: u32 = 1 << 2;
pub const POLYLINE_FLAG_SELF_INTERSECT: u32 = 1 << 3;

pub const HALFTONE_PATTERN_CIRCLE: u32 = 0;
pub const HALFTONE_PATTERN_LINE: u32 = 1;
pub const HALFTONE_PATTERN_DIAMOND: u32 = 2;
pub const HALFTONE_PATTERN_CROSS: u32 = 3;
pub const HALFTONE_PATTERN_STAR: u32 = 4;
pub const HALFTONE_FLAG_MONO: u32 = 1 << 3;
pub const HALFTONE_FLAG_INVERT: u32 = 1 << 4;
pub const HALFTONE_FLAG_ALPHA_MASK: u32 = 1 << 5;

const KUWAHARA_MAX_RADIUS: u32 = 8;
const INTERIOR_MARGIN_PX: f32 = 1e-3;
const SQRT_PI_INV_F64: f64 = 0.564_189_583_547_756_3_f64;
const SEG_STRIDE: usize = 9;
const STROKE_F32_STRIDE: usize = 6;
const STROKE_U32_STRIDE: usize = 3;

#[inline]
fn rem_euclid_f32(a: f32, b: f32) -> f32 { let r = a % b; if r < 0.0 { r + b } else { r } }
#[inline]
fn hypot_f32(dx: f32, dy: f32) -> f32 { sqrt_f32(dx * dx + dy * dy) }
#[inline]
fn floor_i32_f64(v: f64) -> i32 { let i = v as i32; if (i as f64) > v { i - 1 } else { i } }

/// `#![no_std]` fdlibm Cody-Waite f64 `(sin(x), cos(x))` — JS `Math.sin`/`Math.cos`와 경계각(30/45/60/90°) 0-ULP 일치.
#[inline(never)]
fn sin_cos_f64(x: f64) -> (f64, f64) {
    if !x.is_finite() { return (0.0, 1.0); }
    const PIO2: [f64; 3] = [1.570_796_326_734_125_6e0, 6.077_100_506_506_192e-11, 2.022_266_248_795_950_6e-21];
    const S: [f64; 6] = [-1.666_666_666_666_663_2e-1, 8.333_333_333_322_49e-3, -1.984_126_982_985_795e-4, 2.755_731_370_707_006_8e-6, -2.505_076_025_340_686_3e-8, 1.589_690_995_211_55e-10];
    const C: [f64; 6] = [4.166_666_666_666_66e-2, -1.388_888_888_887_411e-3, 2.480_158_728_947_673e-5, -2.755_731_435_139_066_3e-7, 2.087_572_321_298_175e-9, -1.135_964_755_778_819_5e-11];
    let scaled = x / core::f64::consts::FRAC_PI_2;
    let ki = (if scaled >= 0.0 { scaled + 0.5 } else { scaled - 0.5 }) as i64;
    let k = ki as f64;
    let u = ((x - k * PIO2[0]) - k * PIO2[1]) - k * PIO2[2];
    let z = u * u;
    let s = u + z * u * (S[0] + z * (S[1] + z * (S[2] + z * (S[3] + z * (S[4] + z * S[5])))));
    let (hz, w) = (0.5 * z, 1.0 - 0.5 * z);
    let c = w + (((1.0 - w) - hz) + z * z * (C[0] + z * (C[1] + z * (C[2] + z * (C[3] + z * (C[4] + z * C[5]))))));
    match ki.rem_euclid(4) { 0 => (s, c), 1 => (c, -s), 2 => (-s, -c), _ => (-c, s) }
}

#[inline(never)]
fn clamp_round_u8_even(v: f32) -> u8 {
    if !v.is_finite() || v <= 0.0 { return 0; }
    if v >= 255.0 { return 255; }
    let lo = v as u32;
    let frac = v - (lo as f32);
    let rounded = if frac > 0.5 || (frac == 0.5 && (lo & 1) == 1) { lo + 1 } else { lo };
    rounded.min(255) as u8
}

#[inline]
fn checked_pixels(width: u32, height: u32) -> Result<usize, FastKernelError> {
    if width == 0 || height == 0 { return Err(FastKernelError::InvalidDimensions); }
    (width as usize).checked_mul(height as usize).ok_or(FastKernelError::InvalidDimensions)
}
#[inline]
fn aabb_overlaps(a: [f32; 4], b: [f32; 4], pad: f32) -> bool { !(a[2] + pad < b[0] || b[2] + pad < a[0] || a[3] + pad < b[1] || b[3] + pad < a[1]) }
#[inline]
fn seg_aabb(s: &[f32]) -> [f32; 4] { [s[0].min(s[2]), s[1].min(s[3]), s[0].max(s[2]), s[1].max(s[3])] }

fn sort_f32_stride(flat: &mut [f32], stride: usize) {
    let n = flat.len() / stride;
    for i in 1..n {
        let (k0, k1) = (flat[i * stride], if stride > 1 { flat[i * stride + 1] } else { 0.0 });
        let mut j = i;
        while j > 0 && flat[(j - 1) * stride] > k0 {
            flat[j * stride] = flat[(j - 1) * stride];
            if stride > 1 { flat[j * stride + 1] = flat[(j - 1) * stride + 1]; }
            j -= 1;
        }
        flat[j * stride] = k0;
        if stride > 1 { flat[j * stride + 1] = k1; }
    }
}

#[inline(never)]
fn intersect_raw_segs(a: [f32; 4], b: [f32; 4], eps_f32: f32, out: &mut [f32; 8]) -> usize {
    let (ax0, ay0, ax1, ay1) = (f64::from(a[0]), f64::from(a[1]), f64::from(a[2]), f64::from(a[3]));
    let (bx0, by0, bx1, by1) = (f64::from(b[0]), f64::from(b[1]), f64::from(b[2]), f64::from(b[3]));
    let eps = f64::from(eps_f32);
    let (rx, ry, sx, sy) = (ax1 - ax0, ay1 - ay0, bx1 - bx0, by1 - by0);
    let (la2, lb2) = (rx * rx + ry * ry, sx * sx + sy * sy);
    if la2 <= eps * eps || lb2 <= eps * eps { return 0; }
    let (wx, wy) = (bx0 - ax0, by0 - ay0);
    let denom = rx * sy - ry * sx;
    let (la, lb) = (f64::from(sqrt_f32(la2 as f32)), f64::from(sqrt_f32(lb2 as f32)));
    if denom.abs() > eps * (la * lb).max(1.0) {
        let (t_raw, u_raw) = ((wx * sy - wy * sx) / denom, (wx * ry - wy * rx) / denom);
        let (t_eps, u_eps) = ((eps / la.max(1.0) + 1e-6).min(1e-4), (eps / lb.max(1.0) + 1e-6).min(1e-4));
        if t_raw < -t_eps || t_raw > 1.0 + t_eps || u_raw < -u_eps || u_raw > 1.0 + u_eps { return 0; }
        let (t, u) = (t_raw.clamp(0.0, 1.0), u_raw.clamp(0.0, 1.0));
        out[0] = t as f32; out[1] = u as f32; out[2] = (ax0 + t * rx) as f32; out[3] = (ay0 + t * ry) as f32;
        return 1;
    }
    if (wx * ry - wy * rx).abs() / la.max(1e-12) > eps * 10.0 { return 0; }
    let (t0, t1) = ((wx * rx + wy * ry) / la2, ((bx1 - ax0) * rx + (by1 - ay0) * ry) / la2);
    let (lo, hi) = (t0.min(t1).max(0.0), t0.max(t1).min(1.0));
    if lo > hi + 1e-6 { return 0; }
    let (cnt, vals) = (if hi - lo > 1e-6 { 2 } else { 1 }, [lo, hi]);
    for i in 0..cnt {
        let t = vals[i].clamp(0.0, 1.0);
        let (px, py) = (ax0 + t * rx, ay0 + t * ry);
        out[i * 4] = t as f32;
        out[i * 4 + 1] = (((px - bx0) * sx + (py - by0) * sy) / lb2).clamp(0.0, 1.0) as f32;
        out[i * 4 + 2] = px as f32; out[i * 4 + 3] = py as f32;
    }
    cnt
}

#[inline(never)]
fn closest_pt_seg(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> (f32, f32) {
    let (vx, vy) = (bx - ax, by - ay);
    let lsq = vx * vx + vy * vy;
    if lsq <= 1e-12 { return (hypot_f32(px - ax, py - ay), 0.0); }
    let t = (((px - ax) * vx + (py - ay) * vy) / lsq).clamp(0.0, 1.0);
    (hypot_f32(px - (ax + t * vx), py - (ay + t * vy)), t)
}

#[inline(never)]
fn seg_to_seg_dist(a: [f32; 4], b: [f32; 4]) -> (f32, f32) {
    if aabb_overlaps([a[0].min(a[2]), a[1].min(a[3]), a[0].max(a[2]), a[1].max(a[3])], [b[0].min(b[2]), b[1].min(b[3]), b[0].max(b[2]), b[1].max(b[3])], 1e-6) {
        let mut hits = [0.0_f32; 8];
        let n = intersect_raw_segs(a, b, 1e-6, &mut hits);
        if n >= 2 { return (0.0, (hits[0] + hits[4]) * 0.5); }
        if n == 1 { return (0.0, hits[0]); }
    }
    let (d1, t1) = closest_pt_seg(b[0], b[1], a[0], a[1], a[2], a[3]);
    let (d2, t2) = closest_pt_seg(b[2], b[3], a[0], a[1], a[2], a[3]);
    let (d3, _) = closest_pt_seg(a[0], a[1], b[0], b[1], b[2], b[3]);
    let (d4, _) = closest_pt_seg(a[2], a[3], b[0], b[1], b[2], b[3]);
    let (mut bd, mut bt) = (d1, t1);
    if d2 < bd { bd = d2; bt = t2; }
    if d3 < bd { bd = d3; bt = 0.0; }
    if d4 < bd { bd = d4; bt = 1.0; }
    (bd, bt)
}

#[allow(clippy::too_many_arguments)]
#[inline(never)]
fn eval_span_eraser(segs_flat: &[f32], seg_off: usize, seg_cnt: usize, closed: bool, total: f32, start_arc: f32, end_arc: f32, eraser_xy: &[f32], radius: f32) -> u32 {
    let (span_len, e_count) = (end_arc - start_arc, eraser_xy.len() / 2);
    if span_len <= 1e-6 || e_count == 0 || total <= 1e-6 { return 0; }
    let (margin, mut flags, mut chunks) = (INTERIOR_MARGIN_PX.min(span_len * 0.1), 0u32, [[0.0_f32; 3]; 2]);
    let chunk_cnt = if closed && end_arc > total + 1e-6 {
        let s0 = rem_euclid_f32(start_arc, total);
        chunks[0] = [s0, total, 0.0]; chunks[1] = [0.0, (end_arc - total).min(total), total - s0]; 2
    } else {
        chunks[0] = [start_arc.clamp(0.0, total), end_arc.clamp(0.0, total), 0.0]; 1
    };
    for ch in &chunks[..chunk_cnt] {
        let (c_start, c_end, arc_base) = (ch[0], ch[1], ch[2]);
        if c_end <= c_start + 1e-6 { continue; }
        for si in 0..seg_cnt {
            let s = &segs_flat[(seg_off + si) * SEG_STRIDE..(seg_off + si + 1) * SEG_STRIDE];
            if s[8] <= c_start + 1e-6 || s[7] >= c_end - 1e-6 { continue; }
            let (a0, a1) = (c_start.max(s[7]), c_end.min(s[8]));
            let sub_len = a1 - a0;
            if sub_len <= 1e-6 { continue; }
            let (t0, t1) = (((a0 - s[7]) / s[6]).clamp(0.0, 1.0), ((a1 - s[7]) / s[6]).clamp(0.0, 1.0));
            let seg4 = [s[0] + (s[2] - s[0]) * t0, s[1] + (s[3] - s[1]) * t0, s[0] + (s[2] - s[0]) * t1, s[1] + (s[3] - s[1]) * t1];
            let eff_r = radius + ((s[4] + (s[5] - s[4]) * t0) + (s[4] + (s[5] - s[4]) * t1)) * 0.5 + 1e-5;
            let (base_arc, e_steps) = (arc_base + (a0 - c_start), if e_count == 1 { 1 } else { e_count - 1 });
            for e in 0..e_steps {
                let (d, t) = if e_count == 1 { closest_pt_seg(eraser_xy[0], eraser_xy[1], seg4[0], seg4[1], seg4[2], seg4[3]) }
                else { seg_to_seg_dist(seg4, [eraser_xy[e * 2], eraser_xy[e * 2 + 1], eraser_xy[(e + 1) * 2], eraser_xy[(e + 1) * 2 + 1]]) };
                if d <= eff_r {
                    flags |= 1;
                    let ha = base_arc + t * sub_len;
                    if ha > margin && ha < span_len - margin { flags |= 2; }
                }
            }
        }
    }
    flags
}

#[allow(clippy::too_many_arguments)]
#[inline(never)]
fn test_seg_pair(
    segs_flat: &[f32], a_idx: usize, off_a: usize, i: usize, b_idx: usize, off_b: usize, j: usize,
    ix_eps: f32, sg_tested: &mut u32, sg_culled: &mut u32,
    cut_strokes: &mut Vec<u32>, cut_arcs: &mut Vec<f32>, ix_flat: &mut Vec<f32>,
) {
    let sa = &segs_flat[(off_a + i) * SEG_STRIDE..(off_a + i + 1) * SEG_STRIDE];
    let sb = &segs_flat[(off_b + j) * SEG_STRIDE..(off_b + j + 1) * SEG_STRIDE];
    if !aabb_overlaps(seg_aabb(sa), seg_aabb(sb), ix_eps) { *sg_culled += 1; return; }
    *sg_tested += 1;
    let mut hits = [0.0_f32; 8];
    let hn = intersect_raw_segs([sa[0], sa[1], sa[2], sa[3]], [sb[0], sb[1], sb[2], sb[3]], ix_eps, &mut hits);
    for k in 0..hn {
        let (t, u, px, py) = (hits[k * 4], hits[k * 4 + 1], hits[k * 4 + 2], hits[k * 4 + 3]);
        let (aa, ab) = (sa[7] + t * sa[6], sb[7] + u * sb[6]);
        cut_strokes.push(a_idx as u32); cut_arcs.push(aa);
        cut_strokes.push(b_idx as u32); cut_arcs.push(ab);
        for v in [a_idx as f32, i as f32, t, aa, b_idx as f32, j as f32, u, ab, px, py] { ix_flat.push(v); }
    }
}

#[inline]
fn push_span4(dst: &mut Vec<f32>, a: f32, b: f32, c: f32, d: f32) { dst.push(a); dst.push(b); dst.push(c); dst.push(d); }

/// 1. 2단 AABB 컬링 벡터 교차점 지우개 솔버.
#[allow(clippy::too_many_arguments)]
#[inline(never)]
pub fn polyline_intersect_erase_spans_f32(
    pts_xy: &[f32], stroke_meta: &[u32], stroke_count: u32, eraser_xy: &[f32],
    half_widths: Option<&[f32]>, params: &[f32; POLYLINE_ERASE_PARAM_LEN],
    mut out_spans: Option<&mut [f32]>, mut out_ix: Option<&mut [f32]>, mut out_stats: Option<&mut [u32]>,
) -> Result<usize, FastKernelError> {
    let sc = stroke_count as usize;
    if stroke_meta.len() < sc.saturating_mul(POLYLINE_STROKE_META_STRIDE) || (pts_xy.len() & 1) != 0 || (eraser_xy.len() & 1) != 0 {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if params.iter().any(|v| !v.is_finite()) { return Err(FastKernelError::InvalidParameter); }
    let total_pts = pts_xy.len() / 2;
    if let Some(hw) = half_widths { if hw.len() < total_pts { return Err(FastKernelError::BufferLengthMismatch); } }
    let (radius, ix_eps, merge_eps, min_rem) = (params[0].max(0.0), params[1].max(1e-9), params[2].max(1e-6), params[3].max(0.0));
    let (mode, hit_policy) = (params[4] as u32, params[5] as u32);
    if mode > 2 || hit_policy > 1 { return Err(FastKernelError::InvalidParameter); }

    let (e_cnt, mut eraser_aabb) = (eraser_xy.len() / 2, [0.0_f32; 4]);
    if e_cnt > 0 {
        eraser_aabb = [f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY];
        for i in 0..e_cnt {
            let (ex, ey) = (eraser_xy[i * 2], eraser_xy[i * 2 + 1]);
            eraser_aabb[0] = eraser_aabb[0].min(ex); eraser_aabb[1] = eraser_aabb[1].min(ey);
            eraser_aabb[2] = eraser_aabb[2].max(ex); eraser_aabb[3] = eraser_aabb[3].max(ey);
        }
    }

    let (mut st_f32, mut st_u32, mut segs_flat, mut any_refer) = (vec![0.0_f32; sc * STROKE_F32_STRIDE], vec![0u32; sc * STROKE_U32_STRIDE], Vec::<f32>::new(), false);
    for s in 0..sc {
        let base = s * POLYLINE_STROKE_META_STRIDE;
        let (off, cnt, mut flags) = (stroke_meta[base] as usize, stroke_meta[base + 1] as usize, stroke_meta[base + 2]);
        if off.saturating_add(cnt) > total_pts { return Err(FastKernelError::OutOfBoundsSeed); }
        let closed = (flags & POLYLINE_FLAG_CLOSED) != 0 && cnt >= 3;
        if !closed { flags &= !POLYLINE_FLAG_CLOSED; }
        if (flags & POLYLINE_FLAG_REFER_OTHER) != 0 { any_refer = true; }
        let (mut aabb, mut max_hw) = ([0.0_f32; 4], 0.0_f32);
        if cnt > 0 {
            aabb = [f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY];
            for i in 0..cnt {
                let pi = off + i;
                let (px, py) = (pts_xy[pi * 2], pts_xy[pi * 2 + 1]);
                aabb[0] = aabb[0].min(px); aabb[1] = aabb[1].min(py); aabb[2] = aabb[2].max(px); aabb[3] = aabb[3].max(py);
                if let Some(hw) = half_widths { max_hw = max_hw.max(hw[pi].max(0.0)); }
            }
        }
        let (seg_off, mut cur) = (segs_flat.len() / SEG_STRIDE, 0.0_f32);
        if cnt >= 2 {
            let seg_n = if closed { cnt } else { cnt - 1 };
            for i in 0..seg_n {
                let (i0, i1) = (off + i, off + ((i + 1) % cnt));
                let (x0, y0, x1, y1) = (pts_xy[i0 * 2], pts_xy[i0 * 2 + 1], pts_xy[i1 * 2], pts_xy[i1 * 2 + 1]);
                let len = hypot_f32(x1 - x0, y1 - y0);
                if len <= 1e-6 { continue; }
                let (hw0, hw1) = (half_widths.map_or(0.0, |h| h[i0].max(0.0)), half_widths.map_or(0.0, |h| h[i1].max(0.0)));
                for v in [x0, y0, x1, y1, hw0, hw1, len, cur, cur + len] { segs_flat.push(v); }
                cur += len;
            }
        }
        let (fb, ub) = (s * STROKE_F32_STRIDE, s * STROKE_U32_STRIDE);
        st_f32[fb..fb + 6].copy_from_slice(&[aabb[0], aabb[1], aabb[2], aabb[3], max_hw, cur]);
        st_u32[ub..ub + 3].copy_from_slice(&[seg_off as u32, (segs_flat.len() / SEG_STRIDE - seg_off) as u32, flags]);
    }

    let (mut cut_strokes, mut cut_arcs, mut ix_flat) = (Vec::<u32>::new(), Vec::<f32>::new(), Vec::<f32>::new());
    let (mut st_tested, mut st_culled, mut sg_tested, mut sg_culled) = (0u32, 0u32, 0u32, 0u32);
    if mode == 0 && e_cnt > 0 {
        for si in 0..sc {
            let ub = si * STROKE_U32_STRIDE;
            let flags = st_u32[ub + 2];
            if (flags & POLYLINE_FLAG_SELF_INTERSECT) == 0 { continue; }
            let (soff, sn, closed) = (st_u32[ub] as usize, st_u32[ub + 1] as usize, (flags & POLYLINE_FLAG_CLOSED) != 0);
            for i in 0..sn {
                for j in (i + 2)..sn {
                    if closed && sn >= 3 && i == 0 && j == sn - 1 { continue; }
                    test_seg_pair(&segs_flat, si, soff, i, si, soff, j, ix_eps, &mut sg_tested, &mut sg_culled, &mut cut_strokes, &mut cut_arcs, &mut ix_flat);
                }
            }
        }
        if any_refer {
            for a_i in 0..sc {
                let (uba, fba) = (a_i * STROKE_U32_STRIDE, a_i * STROKE_F32_STRIDE);
                let aabb_a = [st_f32[fba], st_f32[fba + 1], st_f32[fba + 2], st_f32[fba + 3]];
                let (off_a, cnt_a, ref_a) = (st_u32[uba] as usize, st_u32[uba + 1] as usize, (st_u32[uba + 2] & POLYLINE_FLAG_REFER_OTHER) != 0);
                for b_i in (a_i + 1)..sc {
                    let (ubb, fbb) = (b_i * STROKE_U32_STRIDE, b_i * STROKE_F32_STRIDE);
                    if !ref_a && (st_u32[ubb + 2] & POLYLINE_FLAG_REFER_OTHER) == 0 { continue; }
                    if !aabb_overlaps(aabb_a, [st_f32[fbb], st_f32[fbb + 1], st_f32[fbb + 2], st_f32[fbb + 3]], ix_eps) { st_culled += 1; continue; }
                    st_tested += 1;
                    let (off_b, cnt_b) = (st_u32[ubb] as usize, st_u32[ubb + 1] as usize);
                    for i in 0..cnt_a { for j in 0..cnt_b {
                        test_seg_pair(&segs_flat, a_i, off_a, i, b_i, off_b, j, ix_eps, &mut sg_tested, &mut sg_culled, &mut cut_strokes, &mut cut_arcs, &mut ix_flat);
                    }}
                }
            }
        }
    }

    let (mut kept_flat, mut erased_cnt) = (Vec::<f32>::with_capacity(sc * 4), 0u32);
    let (mut tmp_cuts, mut tmp_spans, mut tmp_flags) = (Vec::<f32>::new(), Vec::<f32>::new(), Vec::<u32>::new());
    for si in 0..sc {
        let (ub, fb) = (si * STROKE_U32_STRIDE, si * STROKE_F32_STRIDE);
        let (soff, scnt, flags) = (st_u32[ub] as usize, st_u32[ub + 1] as usize, st_u32[ub + 2]);
        let closed = (flags & POLYLINE_FLAG_CLOSED) != 0;
        let aabb = [st_f32[fb], st_f32[fb + 1], st_f32[fb + 2], st_f32[fb + 3]];
        let (max_hw, total, whole_flag) = (st_f32[fb + 4], st_f32[fb + 5], if closed { 3.0 } else { 2.0 });
        if e_cnt == 0 || (flags & POLYLINE_FLAG_TARGET) == 0 || !aabb_overlaps(aabb, eraser_aabb, radius + max_hw + 1e-4) {
            push_span4(&mut kept_flat, si as f32, 0.0, total, whole_flag); continue;
        }
        if mode == 1 {
            if (eval_span_eraser(&segs_flat, soff, scnt, closed, total, 0.0, total, eraser_xy, radius) & 1) != 0 { erased_cnt += 1; }
            else { push_span4(&mut kept_flat, si as f32, 0.0, total, whole_flag); }
            continue;
        }
        if mode == 2 {
            tmp_cuts.clear();
            for sidx in 0..scnt {
                let s = &segs_flat[(soff + sidx) * SEG_STRIDE..(soff + sidx + 1) * SEG_STRIDE];
                let (eff_r, dx, dy) = (radius + (s[4] + s[5]) * 0.5, s[2] - s[0], s[3] - s[1]);
                let lsq = dx * dx + dy * dy;
                if lsq <= 1e-12 { continue; }
                for e in 0..e_cnt {
                    let (fx, fy) = (s[0] - eraser_xy[e * 2], s[1] - eraser_xy[e * 2 + 1]);
                    let b = 2.0 * (fx * dx + fy * dy);
                    let disc = b * b - 4.0 * lsq * (fx * fx + fy * fy - eff_r * eff_r);
                    if disc < 0.0 { continue; }
                    let sd = sqrt_f32(disc);
                    let (t0, t1) = (((-b - sd) / (2.0 * lsq)).clamp(0.0, 1.0), ((-b + sd) / (2.0 * lsq)).clamp(0.0, 1.0));
                    if t1 > t0 + 1e-6 { tmp_cuts.push(s[7] + t0 * s[6]); tmp_cuts.push(s[7] + t1 * s[6]); }
                }
            }
            if tmp_cuts.is_empty() { push_span4(&mut kept_flat, si as f32, 0.0, total, whole_flag); continue; }
            sort_f32_stride(&mut tmp_cuts, 2);
            tmp_spans.clear();
            let (mut cur, mut u_s, mut u_e) = (0.0_f32, tmp_cuts[0], tmp_cuts[1]);
            for i in 1..(tmp_cuts.len() / 2) {
                let (ns, ne) = (tmp_cuts[i * 2], tmp_cuts[i * 2 + 1]);
                if ns <= u_e + 1e-6 { if ne > u_e { u_e = ne; } } else {
                    if u_s > cur + 1e-6 { tmp_spans.push(cur); tmp_spans.push(u_s); }
                    if u_e > cur { cur = u_e; }
                    u_s = ns; u_e = ne;
                }
            }
            if u_s > cur + 1e-6 { tmp_spans.push(cur); tmp_spans.push(u_s); }
            if u_e > cur { cur = u_e; }
            if cur < total - 1e-6 { tmp_spans.push(cur); tmp_spans.push(total); }
            if tmp_spans.len() == 2 && tmp_spans[0] <= 1e-6 && tmp_spans[1] >= total - 1e-6 {
                push_span4(&mut kept_flat, si as f32, 0.0, total, whole_flag);
            } else {
                erased_cnt += 1;
                for k in 0..(tmp_spans.len() / 2) {
                    let (sa, ea) = (tmp_spans[k * 2], tmp_spans[k * 2 + 1]);
                    if ea - sa >= min_rem { push_span4(&mut kept_flat, si as f32, sa, ea, 0.0); }
                }
            }
            continue;
        }

        tmp_cuts.clear();
        for ci in 0..cut_strokes.len() {
            if cut_strokes[ci] != si as u32 { continue; }
            let v0 = cut_arcs[ci];
            if !v0.is_finite() || total <= 0.0 { continue; }
            if closed { let mut v = rem_euclid_f32(v0, total); if total - v <= merge_eps { v = 0.0; } tmp_cuts.push(v); }
            else if v0 > merge_eps && v0 < total - merge_eps { tmp_cuts.push(v0); }
        }
        sort_f32_stride(&mut tmp_cuts, 1);
        let mut w_idx = 0usize;
        for r_idx in 0..tmp_cuts.len() {
            let v = tmp_cuts[r_idx];
            if w_idx == 0 || v - tmp_cuts[w_idx - 1] > merge_eps { tmp_cuts[w_idx] = v; w_idx += 1; }
        }
        tmp_cuts.truncate(w_idx);
        if closed && tmp_cuts.len() >= 2 && (total - tmp_cuts[tmp_cuts.len() - 1] + tmp_cuts[0]) <= merge_eps { tmp_cuts.pop(); }

        tmp_spans.clear();
        if total > 0.0 {
            if !closed {
                let mut prev = 0.0_f32;
                for &c in &tmp_cuts { if c - prev > 1e-6 { tmp_spans.push(prev); tmp_spans.push(c); } prev = c; }
                if total - prev > 1e-6 { tmp_spans.push(prev); tmp_spans.push(total); }
            } else if tmp_cuts.len() < 2 { tmp_spans.push(0.0); tmp_spans.push(total); }
            else {
                for i in 0..(tmp_cuts.len() - 1) { tmp_spans.push(tmp_cuts[i]); tmp_spans.push(tmp_cuts[i + 1]); }
                tmp_spans.push(tmp_cuts[tmp_cuts.len() - 1]); tmp_spans.push(tmp_cuts[0] + total);
            }
        }
        let (sp_cnt, mut any_t, mut any_i) = (tmp_spans.len() / 2, false, false);
        tmp_flags.clear();
        for i in 0..sp_cnt {
            let hf = eval_span_eraser(&segs_flat, soff, scnt, closed, total, tmp_spans[i * 2], tmp_spans[i * 2 + 1], eraser_xy, radius);
            if (hf & 1) != 0 { any_t = true; }
            if (hf & 3) == 3 { any_i = true; }
            tmp_flags.push(hf);
        }
        if !any_t { push_span4(&mut kept_flat, si as f32, 0.0, total, whole_flag); continue; }
        let (pref_int, mut del_cnt, mut first_del) = (hit_policy == 0 && any_i, 0u32, 0usize);
        for i in 0..sp_cnt {
            let del = (tmp_flags[i] & 1) != 0 && (!pref_int || (tmp_flags[i] & 2) != 0);
            tmp_flags[i] = u32::from(del);
            if del { if del_cnt == 0 { first_del = i; } del_cnt += 1; }
        }
        erased_cnt += del_cnt;
        if del_cnt as usize == sp_cnt { continue; }
        let (mut active, mut as0, mut alen) = (false, 0.0_f32, 0.0_f32);
        for step in 0..sp_cnt {
            let idx = if closed { (first_del + 1 + step) % sp_cnt } else { step };
            let (s_a, e_a) = (tmp_spans[idx * 2], tmp_spans[idx * 2 + 1]);
            if tmp_flags[idx] == 0 {
                if !active { as0 = if closed { rem_euclid_f32(s_a, total) } else { s_a }; alen = e_a - s_a; active = true; }
                else { alen += e_a - s_a; }
            } else if active {
                if alen >= min_rem { push_span4(&mut kept_flat, si as f32, as0, as0 + alen, if closed && as0 + alen > total + 1e-6 { 1.0 } else { 0.0 }); }
                active = false;
            }
        }
        if active && alen >= min_rem {
            push_span4(&mut kept_flat, si as f32, as0, as0 + alen, if closed && as0 + alen > total + 1e-6 { 1.0 } else { 0.0 });
        }
    }

    let (kept_cnt, ix_cnt, mut trunc) = (kept_flat.len() / POLYLINE_OUT_SPAN_STRIDE, ix_flat.len() / POLYLINE_OUT_IX_STRIDE, 0u32);
    if let Some(ref mut sb) = out_spans {
        if sb.len() < kept_flat.len() { return Err(FastKernelError::BufferLengthMismatch); }
        sb[..kept_flat.len()].copy_from_slice(&kept_flat);
    }
    if let Some(ref mut ib) = out_ix {
        let wn = ix_cnt.min(ib.len() / POLYLINE_OUT_IX_STRIDE);
        if wn < ix_cnt { trunc |= 1; }
        ib[..wn * POLYLINE_OUT_IX_STRIDE].copy_from_slice(&ix_flat[..wn * POLYLINE_OUT_IX_STRIDE]);
    }
    if let Some(ref mut st) = out_stats {
        if st.len() >= POLYLINE_OUT_STATS_LEN {
            st[..POLYLINE_OUT_STATS_LEN].copy_from_slice(&[kept_cnt as u32, erased_cnt, ix_cnt as u32, st_tested, st_culled, sg_tested, sg_culled, trunc]);
        }
    }
    Ok(kept_cnt)
}

/// 2. O(W×H) 적분 영상 기반 4사분면 Kuwahara 엣지 보존 평활 필터.
#[inline(never)]
pub fn kuwahara_ink_smooth_rgba(src_rgba: &[u8], dst_rgba: &mut [u8], width: u32, height: u32, radius: u32) -> Result<usize, FastKernelError> {
    let pixels = checked_pixels(width, height)?;
    let byte_len = pixels.checked_mul(4).ok_or(FastKernelError::InvalidDimensions)?;
    if src_rgba.len() != byte_len || dst_rgba.len() != byte_len { return Err(FastKernelError::BufferLengthMismatch); }
    if radius > KUWAHARA_MAX_RADIUS { return Err(FastKernelError::InvalidParameter); }
    if radius == 0 { dst_rgba.copy_from_slice(src_rgba); return Ok(pixels); }
    let (w, h, r, sw) = (width as usize, height as usize, radius as usize, width as usize + 1);
    let mut sat = vec![0u64; sw.checked_mul(h + 1).ok_or(FastKernelError::InvalidDimensions)? * 5];
    for y in 0..h {
        let mut acc = [0u64; 5];
        for x in 0..w {
            let off = (y * w + x) * 4;
            let (rv, gv, bv) = (u64::from(src_rgba[off]), u64::from(src_rgba[off + 1]), u64::from(src_rgba[off + 2]));
            let yv = (77 * rv + 150 * gv + 29 * bv + 128) >> 8;
            acc[0] += rv; acc[1] += gv; acc[2] += bv; acc[3] += yv; acc[4] += yv * yv;
            let (dst_i, up_i) = (((y + 1) * sw + x + 1) * 5, (y * sw + x + 1) * 5);
            for c in 0..5 { sat[dst_i + c] = sat[up_i + c] + acc[c]; }
        }
    }
    for y in 0..h {
        let (y_lo, y_hi) = (y.saturating_sub(r), (y + r).min(h - 1));
        for x in 0..w {
            let (x_lo, x_hi) = (x.saturating_sub(r), (x + r).min(w - 1));
            let (mut best_var, mut best_rgb) = (f64::INFINITY, [0u8; 3]);
            for (qx0, qy0, qx1, qy1) in [(x_lo, y_lo, x, y), (x, y_lo, x_hi, y), (x_lo, y, x, y_hi), (x, y, x_hi, y_hi)] {
                let cnt = ((qx1 - qx0 + 1) * (qy1 - qy0 + 1)) as u64;
                let (ia, ib, ic, id) = ((qy0 * sw + qx0) * 5, (qy0 * sw + qx1 + 1) * 5, ((qy1 + 1) * sw + qx0) * 5, ((qy1 + 1) * sw + qx1 + 1) * 5);
                let sy = sat[id + 3] + sat[ia + 3] - sat[ib + 3] - sat[ic + 3];
                let sy2 = sat[id + 4] + sat[ia + 4] - sat[ib + 4] - sat[ic + 4];
                let var = (sy2.saturating_mul(cnt).saturating_sub(sy.saturating_mul(sy)) as f64) / ((cnt * cnt) as f64);
                if var < best_var {
                    best_var = var;
                    let half = cnt >> 1;
                    for c in 0..3 { best_rgb[c] = ((sat[id + c] + sat[ia + c] - sat[ib + c] - sat[ic + c] + half) / cnt) as u8; }
                }
            }
            let off = (y * w + x) * 4;
            dst_rgba[off..off + 4].copy_from_slice(&[best_rgb[0], best_rgb[1], best_rgb[2], src_rgba[off + 3]]);
        }
    }
    Ok(pixels)
}

/// 3. 흰 종이 합성 GCR 100% + 선택적 TAC(240~400%) RGBA -> CMYK 배치 변환.
#[inline(never)]
pub fn rgba_to_cmyk_gcr_u8(rgba: &[u8], out_cmyk: &mut [u8], pixel_count: u32, tac_limit_pct: u32) -> Result<usize, FastKernelError> {
    let n = pixel_count as usize;
    if n == 0 { return Err(FastKernelError::InvalidDimensions); }
    if !(240..=400).contains(&tac_limit_pct) { return Err(FastKernelError::InvalidParameter); }
    let byte_len = n.checked_mul(4).ok_or(FastKernelError::InvalidDimensions)?;
    if rgba.len() != byte_len || out_cmyk.len() != byte_len { return Err(FastKernelError::BufferLengthMismatch); }
    let (apply_tac, tac_max) = (tac_limit_pct < 400, f64::from(tac_limit_pct) * 0.01_f64);
    for i in 0..n {
        let off = i * 4;
        let a_u8 = rgba[off + 3];
        if a_u8 == 0 { out_cmyk[off..off + 4].fill(0); continue; }
        let alpha = f64::from(a_u8) / 255.0_f64;
        let inv_a = 1.0 - alpha;
        let (r, g, b) = ((f64::from(rgba[off]) / 255.0_f64) * alpha + inv_a, (f64::from(rgba[off + 1]) / 255.0_f64) * alpha + inv_a, (f64::from(rgba[off + 2]) / 255.0_f64) * alpha + inv_a);
        let mut k = 1.0 - r.max(g).max(b);
        let (mut c, mut m, mut y) = if k >= 1.0 { k = 1.0; (0.0, 0.0, 0.0) } else {
            let denom = 1.0 - k;
            ((1.0 - r - k) / denom, (1.0 - g - k) / denom, (1.0 - b - k) / denom)
        };
        if apply_tac && c + m + y + k > tac_max {
            k = k.min(tac_max);
            let cmy_sum = c + m + y;
            if cmy_sum > 1e-12 { let sc = ((tac_max - k).max(0.0) / cmy_sum).min(1.0); c *= sc; m *= sc; y *= sc; }
        }
        out_cmyk[off..off + 4].copy_from_slice(&[
            (c * 255.0 + 0.5).clamp(0.0, 255.0) as u8, (m * 255.0 + 0.5).clamp(0.0, 255.0) as u8,
            (y * 255.0 + 0.5).clamp(0.0, 255.0) as u8, (k * 255.0 + 0.5).clamp(0.0, 255.0) as u8,
        ]);
    }
    Ok(n)
}

/// 4. 회전 격자 셀 평균 + 1px AA 망점 스크린 (JS `Math.cos`/`Math.floor`와 f64 좌표 일치).
#[inline(never)]
fn screen_channel_f32(cov: &[f32], width: usize, height: usize, cell: f32, angle_deg: f32, pattern: u32, out_ink: &mut [f32]) {
    let (sin64, cos64) = sin_cos_f64(f64::from(angle_deg) * (core::f64::consts::PI / 180.0));
    let (cell64, r_max) = (f64::from(cell), (f64::from(cell) * SQRT_PI_INV_F64) as f32);
    let (mut min_iu, mut min_iv, mut max_iu, mut max_iv) = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
    for (cx, cy) in [(0.0_f64, 0.0_f64), (width as f64, 0.0), (0.0, height as f64), (width as f64, height as f64)] {
        let (iu, iv) = (floor_i32_f64((cx * cos64 + cy * sin64) / cell64), floor_i32_f64((-cx * sin64 + cy * cos64) / cell64));
        min_iu = min_iu.min(iu); min_iv = min_iv.min(iv); max_iu = max_iu.max(iu); max_iv = max_iv.max(iv);
    }
    let (cols, rows) = ((max_iu - min_iu + 1).max(1) as usize, (max_iv - min_iv + 1).max(1) as usize);
    let cells = cols * rows;
    let (mut sum, mut cnt) = (vec![0.0_f32; cells], vec![0u32; cells]);
    for y in 0..height {
        let yf = y as f64;
        for x in 0..width {
            let xf = x as f64;
            let iu = (floor_i32_f64((xf * cos64 + yf * sin64) / cell64) - min_iu) as usize;
            let iv = (floor_i32_f64((-xf * sin64 + yf * cos64) / cell64) - min_iv) as usize;
            let ci = iv * cols + iu;
            sum[ci] += cov[y * width + x]; cnt[ci] += 1;
        }
    }
    for i in 0..cells { if cnt[i] > 0 { sum[i] /= cnt[i] as f32; } }
    for y in 0..height {
        let yf = y as f64;
        for x in 0..width {
            let xf = x as f64;
            let (u, v) = (xf * cos64 + yf * sin64, -xf * sin64 + yf * cos64);
            let (biu, biv) = (floor_i32_f64(u / cell64), floor_i32_f64(v / cell64));
            let mut coverage = 0.0_f32;
            'nbr: for dv in -1..=1 {
                let iv = biv + dv - min_iv;
                if iv < 0 || (iv as usize) >= rows { continue; }
                let ddv = (v - (f64::from(biv + dv) + 0.5) * cell64) as f32;
                for du in -1..=1 {
                    let iu = biu + du - min_iu;
                    if iu < 0 || (iu as usize) >= cols { continue; }
                    let ci = (iv as usize) * cols + (iu as usize);
                    if cnt[ci] == 0 { continue; }
                    let c = sum[ci];
                    if c <= 0.0 { continue; }
                    let ddu = (u - (f64::from(biu + du) + 0.5) * cell64) as f32;
                    let cov_val = match pattern {
                        HALFTONE_PATTERN_LINE => (c * cell) * 0.5 - ddv.abs() + 0.5,
                        HALFTONE_PATTERN_DIAMOND => sqrt_f32(c) * cell * 0.7071_f32 - (ddu.abs() + ddv.abs()) * 0.7071_f32 + 0.5,
                        HALFTONE_PATTERN_CROSS => { let h = (c * cell) * 0.35_f32; (h - ddu.abs() + 0.5).max(h - ddv.abs() + 0.5) }
                        HALFTONE_PATTERN_STAR => { let (ax, ay) = (ddu.abs(), ddv.abs()); sqrt_f32(c) * cell * 0.78_f32 - (ax + ay * 1.45_f32).max(ay + ax * 1.45_f32) * 0.58_f32 + 0.5 }
                        _ => sqrt_f32(c) * r_max - sqrt_f32(ddu * ddu + ddv * ddv) + 0.5,
                    };
                    if cov_val >= 1.0 { coverage = 1.0; break 'nbr; }
                    if cov_val > coverage { coverage = cov_val; }
                }
            }
            out_ink[y * width + x] = coverage.clamp(0.0, 1.0);
        }
    }
}

#[allow(clippy::too_many_arguments)]
#[inline(never)]
pub fn halftone_rot_screen_u8(src_rgba: &[u8], dst_rgba: &mut [u8], width: u32, height: u32, dot_size: f32, angle_deg: f32, strength_pct: f32, mode_and_flags: u32) -> Result<usize, FastKernelError> {
    let pixels = checked_pixels(width, height)?;
    let byte_len = pixels.checked_mul(4).ok_or(FastKernelError::InvalidDimensions)?;
    if src_rgba.len() != byte_len || dst_rgba.len() != byte_len { return Err(FastKernelError::BufferLengthMismatch); }
    let pattern = mode_and_flags & 0x07;
    if pattern > HALFTONE_PATTERN_STAR || !dot_size.is_finite() || !angle_deg.is_finite() || !strength_pct.is_finite() || dot_size < 1.0 {
        return Err(FastKernelError::InvalidParameter);
    }
    let (is_mono, invert, alpha_mask) = ((mode_and_flags & HALFTONE_FLAG_MONO) != 0, (mode_and_flags & HALFTONE_FLAG_INVERT) != 0, (mode_and_flags & HALFTONE_FLAG_ALPHA_MASK) != 0);
    let blend = (strength_pct * 0.01_f32).clamp(0.0, 1.0);
    if blend <= 0.0 && !alpha_mask { dst_rgba.copy_from_slice(src_rgba); return Ok(pixels); }
    let (cell, w, h, inv255) = ((((dot_size + 0.5) as i32).max(2)) as f32, width as usize, height as usize, 1.0_f32 / 255.0_f32);
    if is_mono || alpha_mask {
        let (mut cov, mut ink) = (vec![0.0_f32; pixels], vec![0.0_f32; pixels]);
        for i in 0..pixels {
            let j = i * 4;
            cov[i] = 1.0 - (0.299_f32 * f32::from(src_rgba[j]) + 0.587_f32 * f32::from(src_rgba[j + 1]) + 0.114_f32 * f32::from(src_rgba[j + 2])) * inv255;
        }
        screen_channel_f32(&cov, w, h, cell, 45.0 + angle_deg, pattern, &mut ink);
        for i in 0..pixels {
            let (j, eff) = (i * 4, if invert { 1.0 - ink[i] } else { ink[i] });
            if alpha_mask {
                dst_rgba[j..j + 4].copy_from_slice(&[0, 0, 0, clamp_round_u8_even(eff * f32::from(src_rgba[j + 3]))]);
            } else {
                let v = 255.0 * (1.0 - eff);
                for c in 0..3 { let s = f32::from(src_rgba[j + c]); dst_rgba[j + c] = clamp_round_u8_even(s + (v - s) * blend); }
                dst_rgba[j + 3] = src_rgba[j + 3];
            }
        }
        return Ok(pixels);
    }
    let (mut ch, mut inks) = (vec![0.0_f32; pixels * 4], vec![0.0_f32; pixels * 4]);
    for i in 0..pixels {
        let j = i * 4;
        let (r, g, b) = (f32::from(src_rgba[j]) * inv255, f32::from(src_rgba[j + 1]) * inv255, f32::from(src_rgba[j + 2]) * inv255);
        let k = 1.0 - r.max(g).max(b);
        let inv = 1.0 - k;
        if inv <= 1e-6 { ch[pixels * 3 + i] = 1.0; } else {
            ch[i] = (1.0 - r - k) / inv; ch[pixels + i] = (1.0 - g - k) / inv;
            ch[pixels * 2 + i] = (1.0 - b - k) / inv; ch[pixels * 3 + i] = k;
        }
    }
    for (ci, base_ang) in [15.0_f32, 75.0, 0.0, 45.0].iter().enumerate() {
        let off = ci * pixels;
        screen_channel_f32(&ch[off..off + pixels], w, h, cell, *base_ang + angle_deg, pattern, &mut inks[off..off + pixels]);
    }
    for i in 0..pixels {
        let j = i * 4;
        let (ec, em, ey, ek) = (
            if invert { 1.0 - inks[i] } else { inks[i] }, if invert { 1.0 - inks[pixels + i] } else { inks[pixels + i] },
            if invert { 1.0 - inks[pixels * 2 + i] } else { inks[pixels * 2 + i] }, if invert { 1.0 - inks[pixels * 3 + i] } else { inks[pixels * 3 + i] },
        );
        let kk = 1.0 - ek;
        let vals = [(1.0 - ec) * kk * 255.0, (1.0 - em) * kk * 255.0, (1.0 - ey) * kk * 255.0];
        for c in 0..3 { let s = f32::from(src_rgba[j + c]); dst_rgba[j + c] = clamp_round_u8_even(s + (vals[c] - s) * blend); }
        dst_rgba[j + 3] = src_rgba[j + 3];
    }
    Ok(pixels)
}
