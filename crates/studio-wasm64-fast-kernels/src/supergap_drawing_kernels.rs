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
/// 다이아몬드 망점 축 투영 계수. `1/√2`의 4자리 근사값이며, 배포된 망점 출력과 비트 단위로
/// 같아야 하므로 `FRAC_1_SQRT_2`(0x3F3504F3)로 바꾸지 않는다.
#[allow(clippy::approx_constant)]
const DIAMOND_AXIS_SCALE: f32 = 0.7071_f32;
const STROKE_F32_STRIDE: usize = 6;
const STROKE_U32_STRIDE: usize = 3;

#[inline]
fn rem_euclid_f32(a: f32, b: f32) -> f32 {
    let r = a % b;
    if r < 0.0 {
        r + b
    } else {
        r
    }
}
#[inline]
fn hypot_f32(dx: f32, dy: f32) -> f32 {
    sqrt_f32(dx * dx + dy * dy)
}
#[inline]
fn floor_i32_f64(v: f64) -> i32 {
    let i = v as i32;
    if (i as f64) > v {
        i - 1
    } else {
        i
    }
}

/// `#![no_std]` fdlibm Cody-Waite f64 `(sin(x), cos(x))` — JS `Math.sin`/`Math.cos`와 경계각(30/45/60/90°) 0-ULP 일치.
#[inline(never)]
fn sin_cos_f64(x: f64) -> (f64, f64) {
    if !x.is_finite() {
        return (0.0, 1.0);
    }
    const PIO2: [f64; 3] = [
        1.570_796_326_734_125_6e0,
        6.077_100_506_506_192e-11,
        2.022_266_248_795_950_6e-21,
    ];
    const S: [f64; 6] = [
        -1.666_666_666_666_663_2e-1,
        8.333_333_333_322_49e-3,
        -1.984_126_982_985_795e-4,
        2.755_731_370_707_006_8e-6,
        -2.505_076_025_340_686_3e-8,
        1.589_690_995_211_55e-10,
    ];
    const C: [f64; 6] = [
        4.166_666_666_666_66e-2,
        -1.388_888_888_887_411e-3,
        2.480_158_728_947_673e-5,
        -2.755_731_435_139_066_3e-7,
        2.087_572_321_298_175e-9,
        -1.135_964_755_778_819_5e-11,
    ];
    let scaled = x / core::f64::consts::FRAC_PI_2;
    let ki = (if scaled >= 0.0 {
        scaled + 0.5
    } else {
        scaled - 0.5
    }) as i64;
    let k = ki as f64;
    let u = ((x - k * PIO2[0]) - k * PIO2[1]) - k * PIO2[2];
    let z = u * u;
    let s = u + z * u * (S[0] + z * (S[1] + z * (S[2] + z * (S[3] + z * (S[4] + z * S[5])))));
    let (hz, w) = (0.5 * z, 1.0 - 0.5 * z);
    let c = w
        + (((1.0 - w) - hz)
            + z * z * (C[0] + z * (C[1] + z * (C[2] + z * (C[3] + z * (C[4] + z * C[5]))))));
    match ki.rem_euclid(4) {
        0 => (s, c),
        1 => (c, -s),
        2 => (-s, -c),
        _ => (-c, s),
    }
}

#[inline(never)]
fn clamp_round_u8_even(v: f32) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        return 0;
    }
    if v >= 255.0 {
        return 255;
    }
    let lo = v as u32;
    let frac = v - (lo as f32);
    let rounded = if frac > 0.5 || (frac == 0.5 && (lo & 1) == 1) {
        lo + 1
    } else {
        lo
    };
    rounded.min(255) as u8
}

#[inline]
fn checked_pixels(width: u32, height: u32) -> Result<usize, FastKernelError> {
    if width == 0 || height == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    (width as usize)
        .checked_mul(height as usize)
        .ok_or(FastKernelError::InvalidDimensions)
}
#[inline]
fn aabb_overlaps(a: [f32; 4], b: [f32; 4], pad: f32) -> bool {
    !(a[2] + pad < b[0] || b[2] + pad < a[0] || a[3] + pad < b[1] || b[3] + pad < a[1])
}
#[inline]
fn seg_aabb(s: &[f32]) -> [f32; 4] {
    [
        s[0].min(s[2]),
        s[1].min(s[3]),
        s[0].max(s[2]),
        s[1].max(s[3]),
    ]
}

fn sort_f32_stride(flat: &mut [f32], stride: usize) {
    let n = flat.len() / stride;
    for i in 1..n {
        let (k0, k1) = (
            flat[i * stride],
            if stride > 1 {
                flat[i * stride + 1]
            } else {
                0.0
            },
        );
        let mut j = i;
        while j > 0 && flat[(j - 1) * stride] > k0 {
            flat[j * stride] = flat[(j - 1) * stride];
            if stride > 1 {
                flat[j * stride + 1] = flat[(j - 1) * stride + 1];
            }
            j -= 1;
        }
        flat[j * stride] = k0;
        if stride > 1 {
            flat[j * stride + 1] = k1;
        }
    }
}

#[inline(never)]
fn intersect_raw_segs(a: [f32; 4], b: [f32; 4], eps_f32: f32, out: &mut [f32; 8]) -> usize {
    let (ax0, ay0, ax1, ay1) = (
        f64::from(a[0]),
        f64::from(a[1]),
        f64::from(a[2]),
        f64::from(a[3]),
    );
    let (bx0, by0, bx1, by1) = (
        f64::from(b[0]),
        f64::from(b[1]),
        f64::from(b[2]),
        f64::from(b[3]),
    );
    let eps = f64::from(eps_f32);
    let (rx, ry, sx, sy) = (ax1 - ax0, ay1 - ay0, bx1 - bx0, by1 - by0);
    let (la2, lb2) = (rx * rx + ry * ry, sx * sx + sy * sy);
    if la2 <= eps * eps || lb2 <= eps * eps {
        return 0;
    }
    let (wx, wy) = (bx0 - ax0, by0 - ay0);
    let denom = rx * sy - ry * sx;
    let (la, lb) = (
        f64::from(sqrt_f32(la2 as f32)),
        f64::from(sqrt_f32(lb2 as f32)),
    );
    if denom.abs() > eps * (la * lb).max(1.0) {
        let (t_raw, u_raw) = ((wx * sy - wy * sx) / denom, (wx * ry - wy * rx) / denom);
        let (t_eps, u_eps) = (
            (eps / la.max(1.0) + 1e-6).min(1e-4),
            (eps / lb.max(1.0) + 1e-6).min(1e-4),
        );
        if t_raw < -t_eps || t_raw > 1.0 + t_eps || u_raw < -u_eps || u_raw > 1.0 + u_eps {
            return 0;
        }
        let (t, u) = (t_raw.clamp(0.0, 1.0), u_raw.clamp(0.0, 1.0));
        out[0] = t as f32;
        out[1] = u as f32;
        out[2] = (ax0 + t * rx) as f32;
        out[3] = (ay0 + t * ry) as f32;
        return 1;
    }
    if (wx * ry - wy * rx).abs() / la.max(1e-12) > eps * 10.0 {
        return 0;
    }
    let (t0, t1) = (
        (wx * rx + wy * ry) / la2,
        ((bx1 - ax0) * rx + (by1 - ay0) * ry) / la2,
    );
    let (lo, hi) = (t0.min(t1).max(0.0), t0.max(t1).min(1.0));
    if lo > hi + 1e-6 {
        return 0;
    }
    let (cnt, vals) = (if hi - lo > 1e-6 { 2 } else { 1 }, [lo, hi]);
    for i in 0..cnt {
        let t = vals[i].clamp(0.0, 1.0);
        let (px, py) = (ax0 + t * rx, ay0 + t * ry);
        out[i * 4] = t as f32;
        out[i * 4 + 1] = (((px - bx0) * sx + (py - by0) * sy) / lb2).clamp(0.0, 1.0) as f32;
        out[i * 4 + 2] = px as f32;
        out[i * 4 + 3] = py as f32;
    }
    cnt
}

#[inline(never)]
fn closest_pt_seg(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> (f32, f32) {
    let (vx, vy) = (bx - ax, by - ay);
    let lsq = vx * vx + vy * vy;
    if lsq <= 1e-12 {
        return (hypot_f32(px - ax, py - ay), 0.0);
    }
    let t = (((px - ax) * vx + (py - ay) * vy) / lsq).clamp(0.0, 1.0);
    (hypot_f32(px - (ax + t * vx), py - (ay + t * vy)), t)
}

#[inline(never)]
fn seg_to_seg_dist(a: [f32; 4], b: [f32; 4]) -> (f32, f32) {
    if aabb_overlaps(
        [
            a[0].min(a[2]),
            a[1].min(a[3]),
            a[0].max(a[2]),
            a[1].max(a[3]),
        ],
        [
            b[0].min(b[2]),
            b[1].min(b[3]),
            b[0].max(b[2]),
            b[1].max(b[3]),
        ],
        1e-6,
    ) {
        let mut hits = [0.0_f32; 8];
        let n = intersect_raw_segs(a, b, 1e-6, &mut hits);
        if n >= 2 {
            return (0.0, (hits[0] + hits[4]) * 0.5);
        }
        if n == 1 {
            return (0.0, hits[0]);
        }
    }
    let (d1, t1) = closest_pt_seg(b[0], b[1], a[0], a[1], a[2], a[3]);
    let (d2, t2) = closest_pt_seg(b[2], b[3], a[0], a[1], a[2], a[3]);
    let (d3, _) = closest_pt_seg(a[0], a[1], b[0], b[1], b[2], b[3]);
    let (d4, _) = closest_pt_seg(a[2], a[3], b[0], b[1], b[2], b[3]);
    let (mut bd, mut bt) = (d1, t1);
    if d2 < bd {
        bd = d2;
        bt = t2;
    }
    if d3 < bd {
        bd = d3;
        bt = 0.0;
    }
    if d4 < bd {
        bd = d4;
        bt = 1.0;
    }
    (bd, bt)
}

#[allow(clippy::too_many_arguments)]
#[inline(never)]
fn eval_span_eraser(
    segs_flat: &[f32],
    seg_off: usize,
    seg_cnt: usize,
    closed: bool,
    total: f32,
    start_arc: f32,
    end_arc: f32,
    eraser_xy: &[f32],
    radius: f32,
) -> u32 {
    let (span_len, e_count) = (end_arc - start_arc, eraser_xy.len() / 2);
    if span_len <= 1e-6 || e_count == 0 || total <= 1e-6 {
        return 0;
    }
    let (margin, mut flags, mut chunks) = (
        INTERIOR_MARGIN_PX.min(span_len * 0.1),
        0u32,
        [[0.0_f32; 3]; 2],
    );
    let chunk_cnt = if closed && end_arc > total + 1e-6 {
        let s0 = rem_euclid_f32(start_arc, total);
        chunks[0] = [s0, total, 0.0];
        chunks[1] = [0.0, (end_arc - total).min(total), total - s0];
        2
    } else {
        chunks[0] = [start_arc.clamp(0.0, total), end_arc.clamp(0.0, total), 0.0];
        1
    };
    for ch in &chunks[..chunk_cnt] {
        let (c_start, c_end, arc_base) = (ch[0], ch[1], ch[2]);
        if c_end <= c_start + 1e-6 {
            continue;
        }
        for si in 0..seg_cnt {
            let s = &segs_flat[(seg_off + si) * SEG_STRIDE..(seg_off + si + 1) * SEG_STRIDE];
            if s[8] <= c_start + 1e-6 || s[7] >= c_end - 1e-6 {
                continue;
            }
            let (a0, a1) = (c_start.max(s[7]), c_end.min(s[8]));
            let sub_len = a1 - a0;
            if sub_len <= 1e-6 {
                continue;
            }
            let (t0, t1) = (
                ((a0 - s[7]) / s[6]).clamp(0.0, 1.0),
                ((a1 - s[7]) / s[6]).clamp(0.0, 1.0),
            );
            let seg4 = [
                s[0] + (s[2] - s[0]) * t0,
                s[1] + (s[3] - s[1]) * t0,
                s[0] + (s[2] - s[0]) * t1,
                s[1] + (s[3] - s[1]) * t1,
            ];
            let eff_r =
                radius + ((s[4] + (s[5] - s[4]) * t0) + (s[4] + (s[5] - s[4]) * t1)) * 0.5 + 1e-5;
            let (base_arc, e_steps) = (
                arc_base + (a0 - c_start),
                if e_count == 1 { 1 } else { e_count - 1 },
            );
            for e in 0..e_steps {
                let (d, t) = if e_count == 1 {
                    closest_pt_seg(
                        eraser_xy[0],
                        eraser_xy[1],
                        seg4[0],
                        seg4[1],
                        seg4[2],
                        seg4[3],
                    )
                } else {
                    seg_to_seg_dist(
                        seg4,
                        [
                            eraser_xy[e * 2],
                            eraser_xy[e * 2 + 1],
                            eraser_xy[(e + 1) * 2],
                            eraser_xy[(e + 1) * 2 + 1],
                        ],
                    )
                };
                if d <= eff_r {
                    flags |= 1;
                    let ha = base_arc + t * sub_len;
                    if ha > margin && ha < span_len - margin {
                        flags |= 2;
                    }
                }
            }
        }
    }
    flags
}

#[allow(clippy::too_many_arguments)]
#[inline(never)]
fn test_seg_pair(
    segs_flat: &[f32],
    a_idx: usize,
    off_a: usize,
    i: usize,
    b_idx: usize,
    off_b: usize,
    j: usize,
    ix_eps: f32,
    sg_tested: &mut u32,
    sg_culled: &mut u32,
    cut_strokes: &mut Vec<u32>,
    cut_arcs: &mut Vec<f32>,
    ix_flat: &mut Vec<f32>,
) {
    let sa = &segs_flat[(off_a + i) * SEG_STRIDE..(off_a + i + 1) * SEG_STRIDE];
    let sb = &segs_flat[(off_b + j) * SEG_STRIDE..(off_b + j + 1) * SEG_STRIDE];
    if !aabb_overlaps(seg_aabb(sa), seg_aabb(sb), ix_eps) {
        *sg_culled += 1;
        return;
    }
    *sg_tested += 1;
    let mut hits = [0.0_f32; 8];
    let hn = intersect_raw_segs(
        [sa[0], sa[1], sa[2], sa[3]],
        [sb[0], sb[1], sb[2], sb[3]],
        ix_eps,
        &mut hits,
    );
    for k in 0..hn {
        let (t, u, px, py) = (
            hits[k * 4],
            hits[k * 4 + 1],
            hits[k * 4 + 2],
            hits[k * 4 + 3],
        );
        let (aa, ab) = (sa[7] + t * sa[6], sb[7] + u * sb[6]);
        cut_strokes.push(a_idx as u32);
        cut_arcs.push(aa);
        cut_strokes.push(b_idx as u32);
        cut_arcs.push(ab);
        for v in [
            a_idx as f32,
            i as f32,
            t,
            aa,
            b_idx as f32,
            j as f32,
            u,
            ab,
            px,
            py,
        ] {
            ix_flat.push(v);
        }
    }
}

#[inline]
fn push_span4(dst: &mut Vec<f32>, a: f32, b: f32, c: f32, d: f32) {
    dst.push(a);
    dst.push(b);
    dst.push(c);
    dst.push(d);
}

#[path = "drawing_filters/polyline_eraser.rs"]
mod polyline_eraser;
pub use polyline_eraser::*;

#[path = "drawing_filters/print_filters.rs"]
mod print_filters;
pub use print_filters::*;
