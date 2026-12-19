#![forbid(unsafe_code)]
//! 240Hz 스타일러스 등방성 1-Euro(픽셀 속도 보정·영위상 양방향) + 매크로 잉크 코너 클램핑 +
//! 3점 라그랑주 경계 접선 C2/G2 5차 에르미트 구심 Catmull-Rom(`alpha = 0.5`) 적응 세분화 커널.

use crate::auto_color_regions::WorkflowKernelError;
use crate::geometry_and_crc::sqrt_f64_no_std;
use crate::scratch_pool::with_workflow_scratch_result;

pub use crate::brush_hlc_codec::{
    decode_hlc_stroke_zigzag_leb128, encode_hlc_stroke_zigzag_leb128, DecodedHlcStrokeHeader,
    HLC_STROKE_CRC_BYTES, HLC_STROKE_HEADER_BYTES,
};

/// 스트로크 샘플 1개당 `f64` 원소 수 (`[x, y, t_ms, pressure]`).
pub const BRUSH_SAMPLE_XYTP_STRIDE: usize = 4;
/// 단일 스트로크 최대 입력 샘플 상한.
pub const MAX_BRUSH_HOTPATH_SAMPLES: usize = 131_072;

const TAU_F64: f64 = core::f64::consts::TAU;
const DERIVATIVE_CUTOFF_HZ: f64 = 1.0;
const MACRO_CORNER_WINDOW: usize = 4;
const MIN_MACRO_ARM_PX: f64 = 5.0;
const MAX_SUBDIV_STEPS: usize = 32;

/// 1-Euro + C2/G2 구심 Catmull-Rom 세분화 설정.
#[derive(Debug, Clone, Copy)]
pub struct OneEuroSplineConfig {
    pub strength: f64,
    pub min_cutoff_hz: f64,
    pub beta: f64,
    pub corner_cos_threshold: f64,
    pub max_chord_error_px: f64,
}

impl OneEuroSplineConfig {
    #[must_use]
    pub fn from_strength(strength: f64) -> Self {
        let s = if strength.is_finite() {
            strength.clamp(0.0, 1.0)
        } else {
            0.35
        };
        Self {
            strength: s,
            min_cutoff_hz: 0.35 + (1.0 - s) * 3.8,
            beta: 0.000_18 + (1.0 - s) * 0.002_8,
            corner_cos_threshold: 0.38,
            max_chord_error_px: 0.025,
        }
    }
}

#[inline]
fn lowpass_alpha(dt_s: f64, cutoff_hz: f64) -> f64 {
    let tau = 1.0 / (TAU_F64 * cutoff_hz.max(1e-4));
    1.0 / (1.0 + tau / dt_s.max(1e-5))
}

#[inline]
fn hypot2_no_std(dx: f64, dy: f64) -> f64 {
    sqrt_f64_no_std(dx * dx + dy * dy)
}

#[inline]
fn centripetal_dt(ax: f64, ay: f64, bx: f64, by: f64) -> f64 {
    sqrt_f64_no_std(hypot2_no_std(bx - ax, by - ay)).max(1e-4)
}

#[inline]
#[allow(clippy::too_many_arguments)]
fn eval_c2_quintic_centripetal(
    q0: [f64; 2],
    q1: [f64; 2],
    m0: [f64; 2],
    m1: [f64; 2],
    k0: [f64; 2],
    k1: [f64; 2],
    dt: f64,
    u: f64,
) -> [f64; 2] {
    let u2 = u * u;
    let u3 = u2 * u;
    let u4 = u3 * u;
    let u5 = u4 * u;

    let h00 = 1.0 - 10.0 * u3 + 15.0 * u4 - 6.0 * u5;
    let h10 = u - 6.0 * u3 + 8.0 * u4 - 3.0 * u5;
    let h20 = 0.5 * (u2 - 3.0 * u3 + 3.0 * u4 - u5);
    let h01 = 10.0 * u3 - 15.0 * u4 + 6.0 * u5;
    let h11 = -4.0 * u3 + 7.0 * u4 - 3.0 * u5;
    let h21 = 0.5 * (u3 - 2.0 * u4 + u5);

    let dt2 = dt * dt;
    [
        h00 * q0[0]
            + h10 * (dt * m0[0])
            + h20 * (dt2 * k0[0])
            + h01 * q1[0]
            + h11 * (dt * m1[0])
            + h21 * (dt2 * k1[0]),
        h00 * q0[1]
            + h10 * (dt * m0[1])
            + h20 * (dt2 * k0[1])
            + h01 * q1[1]
            + h11 * (dt * m1[1])
            + h21 * (dt2 * k1[1]),
    ]
}

fn detect_macro_ink_corners(
    samples_xytp: &[f64],
    n: usize,
    cos_threshold: f64,
    flags: &mut [u8],
) {
    flags.fill(0);
    if n == 0 {
        return;
    }
    flags[0] = 1;
    flags[n - 1] = 1;
    if n <= MACRO_CORNER_WINDOW * 2 {
        return;
    }

    let w = MACRO_CORNER_WINDOW;
    for i in w..(n - w) {
        let px = samples_xytp[(i - w) * 4];
        let py = samples_xytp[(i - w) * 4 + 1];
        let cx = samples_xytp[i * 4];
        let cy = samples_xytp[i * 4 + 1];
        let nx = samples_xytp[(i + w) * 4];
        let ny = samples_xytp[(i + w) * 4 + 1];

        let in_x = cx - px;
        let in_y = cy - py;
        let out_x = nx - cx;
        let out_y = ny - cy;
        let len_in = hypot2_no_std(in_x, in_y);
        let len_out = hypot2_no_std(out_x, out_y);
        if len_in < MIN_MACRO_ARM_PX || len_out < MIN_MACRO_ARM_PX {
            continue;
        }
        let cos_val = (in_x * out_x + in_y * out_y) / (len_in * len_out);
        if cos_val <= cos_threshold {
            let chord_dx = nx - px;
            let chord_dy = ny - py;
            let chord_len = hypot2_no_std(chord_dx, chord_dy).max(1e-6);
            let perp_dist = |idx: usize| -> f64 {
                let qx = samples_xytp[idx * 4] - px;
                let qy = samples_xytp[idx * 4 + 1] - py;
                (qx * chord_dy - qy * chord_dx).abs() / chord_len
            };
            let d_curr = perp_dist(i);
            if d_curr >= perp_dist(i - 1) && d_curr >= perp_dist(i + 1) && flags[i - 1] == 0 {
                flags[i] = 1;
            }
        }
    }
}

fn filter_span_zero_phase_1euro(
    samples_xytp: &[f64],
    span_start: usize,
    span_end: usize,
    cfg: &OneEuroSplineConfig,
    fwd: &mut [f64],
    bwd: &mut [f64],
) {
    let start_b = span_start * 4;
    let end_b = span_end * 4;

    let mut fx = samples_xytp[start_b];
    let mut fy = samples_xytp[start_b + 1];
    let mut prev_rx = fx;
    let mut prev_ry = fy;
    let mut prev_t = samples_xytp[start_b + 2];
    let mut dvx = 0.0_f64;
    let mut dvy = 0.0_f64;
    fwd[start_b] = fx;
    fwd[start_b + 1] = fy;
    fwd[start_b + 2] = prev_t;
    fwd[start_b + 3] = samples_xytp[start_b + 3].clamp(0.0, 1.0);

    for idx in (span_start + 1)..=span_end {
        let b = idx * 4;
        let rx = samples_xytp[b];
        let ry = samples_xytp[b + 1];
        let rt = samples_xytp[b + 2];
        let dt_s = ((rt - prev_t).abs() * 0.001).clamp(1.0 / 2_000.0, 0.25);
        prev_t = rt;

        let ivx = (rx - prev_rx) / dt_s;
        let ivy = (ry - prev_ry) / dt_s;
        prev_rx = rx;
        prev_ry = ry;

        let ad = lowpass_alpha(dt_s, DERIVATIVE_CUTOFF_HZ);
        dvx += (ivx - dvx) * ad;
        dvy += (ivy - dvy) * ad;

        let speed = hypot2_no_std(dvx, dvy);
        let fc = cfg.min_cutoff_hz + cfg.beta * speed;
        let ap = lowpass_alpha(dt_s, fc);
        fx += (rx - fx) * ap;
        fy += (ry - fy) * ap;

        fwd[b] = fx;
        fwd[b + 1] = fy;
        fwd[b + 2] = rt;
        fwd[b + 3] = samples_xytp[b + 3].clamp(0.0, 1.0);
    }

    let mut bx = samples_xytp[end_b];
    let mut by = samples_xytp[end_b + 1];
    let mut prev_brx = bx;
    let mut prev_bry = by;
    let mut next_t = samples_xytp[end_b + 2];
    let mut bdvx = 0.0_f64;
    let mut bdvy = 0.0_f64;
    bwd[end_b] = bx;
    bwd[end_b + 1] = by;

    for idx in (span_start..span_end).rev() {
        let b = idx * 4;
        let rx = samples_xytp[b];
        let ry = samples_xytp[b + 1];
        let rt = samples_xytp[b + 2];
        let dt_s = ((next_t - rt).abs() * 0.001).clamp(1.0 / 2_000.0, 0.25);
        next_t = rt;

        let ivx = (rx - prev_brx) / dt_s;
        let ivy = (ry - prev_bry) / dt_s;
        prev_brx = rx;
        prev_bry = ry;

        let ad = lowpass_alpha(dt_s, DERIVATIVE_CUTOFF_HZ);
        bdvx += (ivx - bdvx) * ad;
        bdvy += (ivy - bdvy) * ad;

        let speed = hypot2_no_std(bdvx, bdvy);
        let fc = cfg.min_cutoff_hz + cfg.beta * speed;
        let ap = lowpass_alpha(dt_s, fc);
        bx += (rx - bx) * ap;
        by += (ry - by) * ap;

        bwd[b] = bx;
        bwd[b + 1] = by;
    }

    for idx in span_start..=span_end {
        let b = idx * 4;
        fwd[b] = 0.5 * (fwd[b] + bwd[b]);
        fwd[b + 1] = 0.5 * (fwd[b + 1] + bwd[b + 1]);
    }
    let err0_x = samples_xytp[start_b] - fwd[start_b];
    let err0_y = samples_xytp[start_b + 1] - fwd[start_b + 1];
    let err1_x = samples_xytp[end_b] - fwd[end_b];
    let err1_y = samples_xytp[end_b + 1] - fwd[end_b + 1];
    let denom = ((span_end - span_start).max(1)) as f64;
    for idx in span_start..=span_end {
        let u = ((idx - span_start) as f64) / denom;
        let b = idx * 4;
        fwd[b] += err0_x * (1.0 - u) + err1_x * u;
        fwd[b + 1] += err0_y * (1.0 - u) + err1_y * u;
    }
    fwd[start_b] = samples_xytp[start_b];
    fwd[start_b + 1] = samples_xytp[start_b + 1];
    fwd[end_b] = samples_xytp[end_b];
    fwd[end_b + 1] = samples_xytp[end_b + 1];

    let span_len = span_end - span_start + 1;
    if span_len >= 5 {
        let passes = 2 + ((cfg.strength * 4.0) as usize);
        let weight = 0.35 + 0.15 * cfg.strength;
        for _ in 0..passes {
            bwd[start_b..(end_b + 4)].copy_from_slice(&fwd[start_b..(end_b + 4)]);
            for idx in (span_start + 1)..span_end {
                let pb = (idx - 1) * 4;
                let cb = idx * 4;
                let nb = (idx + 1) * 4;
                let avg_x = 0.5 * (bwd[pb] + bwd[nb]);
                let avg_y = 0.5 * (bwd[pb + 1] + bwd[nb + 1]);
                fwd[cb] = bwd[cb] + (avg_x - bwd[cb]) * weight;
                fwd[cb + 1] = bwd[cb + 1] + (avg_y - bwd[cb + 1]) * weight;
            }
        }
    }
}

/// 등방성 1-Euro 필터 + 매크로 잉크 코너 클램핑 + C2/G2 5차 에르미트 구심(`alpha = 0.5`) 적응 세분화.
pub fn filter_1euro_catmull_rom_subdivide(
    samples_xytp: &[f64],
    cfg: &OneEuroSplineConfig,
    out_xytp: &mut [f64],
) -> Result<usize, WorkflowKernelError> {
    if !samples_xytp.len().is_multiple_of(BRUSH_SAMPLE_XYTP_STRIDE)
        || !out_xytp.len().is_multiple_of(BRUSH_SAMPLE_XYTP_STRIDE)
    {
        return Err(WorkflowKernelError::BufferLengthMismatch);
    }
    let n = samples_xytp.len() / BRUSH_SAMPLE_XYTP_STRIDE;
    if n > MAX_BRUSH_HOTPATH_SAMPLES {
        return Err(WorkflowKernelError::InvalidDimensions);
    }
    if !cfg.strength.is_finite()
        || !cfg.min_cutoff_hz.is_finite()
        || cfg.min_cutoff_hz <= 0.0
        || !cfg.beta.is_finite()
        || cfg.beta < 0.0
        || !cfg.corner_cos_threshold.is_finite()
        || !cfg.max_chord_error_px.is_finite()
        || cfg.max_chord_error_px <= 0.0
    {
        return Err(WorkflowKernelError::InvalidParameter);
    }
    for &v in samples_xytp {
        if !v.is_finite() {
            return Err(WorkflowKernelError::InvalidParameter);
        }
    }
    let out_cap = out_xytp.len() / BRUSH_SAMPLE_XYTP_STRIDE;
    if n == 0 {
        return Ok(0);
    }
    if out_cap < n {
        return Err(WorkflowKernelError::BufferLengthMismatch);
    }
    if n < 3 {
        out_xytp[..n * 4].copy_from_slice(&samples_xytp[..n * 4]);
        return Ok(n);
    }

    let strength = cfg.strength.clamp(0.0, 1.0);

    with_workflow_scratch_result(|pool| {
        let total_f64 = n * 12;
        pool.stroke_f64.clear();
        if pool.stroke_f64.capacity() < total_f64 {
            pool.stroke_f64
                .try_reserve(total_f64 - pool.stroke_f64.capacity())
                .map_err(|_| WorkflowKernelError::AllocationFailed)?;
        }
        pool.stroke_f64.resize(total_f64, 0.0);
        let (filtered_and_temp, derivs) = pool.stroke_f64.split_at_mut(n * 8);
        let (filtered, temp_buf) = filtered_and_temp.split_at_mut(n * 4);
        let (tangents, curvatures) = derivs.split_at_mut(n * 2);

        pool.corner_flags.clear();
        if pool.corner_flags.capacity() < n {
            pool.corner_flags
                .try_reserve(n - pool.corner_flags.capacity())
                .map_err(|_| WorkflowKernelError::AllocationFailed)?;
        }
        pool.corner_flags.resize(n, 0);
        let corners = &mut pool.corner_flags[..n];

        detect_macro_ink_corners(samples_xytp, n, cfg.corner_cos_threshold, corners);

        if strength == 0.0 {
            filtered.copy_from_slice(samples_xytp);
        } else {
            let eff_cfg = OneEuroSplineConfig { strength, ..*cfg };
            let mut span_start = 0usize;
            while span_start < n - 1 {
                let mut span_end = span_start + 1;
                while span_end < n - 1 && corners[span_end] == 0 {
                    span_end += 1;
                }
                filter_span_zero_phase_1euro(
                    samples_xytp,
                    span_start,
                    span_end,
                    &eff_cfg,
                    filtered,
                    temp_buf,
                );
                span_start = span_end;
            }
        }

        let mut write_samples = 0usize;
        let mut span_start = 0usize;
        while span_start < n - 1 {
            let mut span_end = span_start + 1;
            while span_end < n - 1 && corners[span_end] == 0 {
                span_end += 1;
            }
            let span_segs = span_end - span_start;

            for i in span_start..=span_end {
                let qi = [filtered[i * 4], filtered[i * 4 + 1]];
                if i == span_start {
                    let q1 = [filtered[(i + 1) * 4], filtered[(i + 1) * 4 + 1]];
                    let dt0 = centripetal_dt(qi[0], qi[1], q1[0], q1[1]);
                    if span_segs >= 2 {
                        let q2 = [filtered[(i + 2) * 4], filtered[(i + 2) * 4 + 1]];
                        let dt1 = centripetal_dt(q1[0], q1[1], q2[0], q2[1]);
                        let sum = dt0 + dt1;
                        let w0 = (2.0 * dt0 + dt1) / sum;
                        let w1 = dt0 / sum;
                        tangents[i * 2] = ((q1[0] - qi[0]) / dt0) * w0 - ((q2[0] - q1[0]) / dt1) * w1;
                        tangents[i * 2 + 1] =
                            ((q1[1] - qi[1]) / dt0) * w0 - ((q2[1] - q1[1]) / dt1) * w1;
                    } else {
                        tangents[i * 2] = (q1[0] - qi[0]) / dt0;
                        tangents[i * 2 + 1] = (q1[1] - qi[1]) / dt0;
                    }
                } else if i == span_end {
                    let qm1 = [filtered[(i - 1) * 4], filtered[(i - 1) * 4 + 1]];
                    let dt1 = centripetal_dt(qm1[0], qm1[1], qi[0], qi[1]);
                    if span_segs >= 2 {
                        let qm2 = [filtered[(i - 2) * 4], filtered[(i - 2) * 4 + 1]];
                        let dt0 = centripetal_dt(qm2[0], qm2[1], qm1[0], qm1[1]);
                        let sum = dt0 + dt1;
                        let w1 = (2.0 * dt1 + dt0) / sum;
                        let w0 = dt1 / sum;
                        tangents[i * 2] =
                            ((qi[0] - qm1[0]) / dt1) * w1 - ((qm1[0] - qm2[0]) / dt0) * w0;
                        tangents[i * 2 + 1] =
                            ((qi[1] - qm1[1]) / dt1) * w1 - ((qm1[1] - qm2[1]) / dt0) * w0;
                    } else {
                        tangents[i * 2] = (qi[0] - qm1[0]) / dt1;
                        tangents[i * 2 + 1] = (qi[1] - qm1[1]) / dt1;
                    }
                } else {
                    let qp = [filtered[(i - 1) * 4], filtered[(i - 1) * 4 + 1]];
                    let qn = [filtered[(i + 1) * 4], filtered[(i + 1) * 4 + 1]];
                    let dt_p = centripetal_dt(qp[0], qp[1], qi[0], qi[1]);
                    let dt_n = centripetal_dt(qi[0], qi[1], qn[0], qn[1]);
                    let sum = dt_p + dt_n;
                    tangents[i * 2] =
                        ((qi[0] - qp[0]) / dt_p * dt_n + (qn[0] - qi[0]) / dt_n * dt_p) / sum;
                    tangents[i * 2 + 1] =
                        ((qi[1] - qp[1]) / dt_p * dt_n + (qn[1] - qi[1]) / dt_n * dt_p) / sum;
                }
            }

            for i in (span_start + 1)..span_end {
                let qp = [filtered[(i - 1) * 4], filtered[(i - 1) * 4 + 1]];
                let qi = [filtered[i * 4], filtered[i * 4 + 1]];
                let qn = [filtered[(i + 1) * 4], filtered[(i + 1) * 4 + 1]];
                let dt_p = centripetal_dt(qp[0], qp[1], qi[0], qi[1]);
                let dt_n = centripetal_dt(qi[0], qi[1], qn[0], qn[1]);
                let sum = (0.5 * (dt_p + dt_n)).max(1e-4);
                curvatures[i * 2] = (tangents[(i + 1) * 2] - tangents[(i - 1) * 2]) / (2.0 * sum);
                curvatures[i * 2 + 1] =
                    (tangents[(i + 1) * 2 + 1] - tangents[(i - 1) * 2 + 1]) / (2.0 * sum);
            }
            if span_segs >= 2 {
                let q0 = [filtered[span_start * 4], filtered[span_start * 4 + 1]];
                let q1 = [filtered[(span_start + 1) * 4], filtered[(span_start + 1) * 4 + 1]];
                let dt0 = centripetal_dt(q0[0], q0[1], q1[0], q1[1]);
                curvatures[span_start * 2] =
                    (tangents[(span_start + 1) * 2] - tangents[span_start * 2]) / dt0;
                curvatures[span_start * 2 + 1] =
                    (tangents[(span_start + 1) * 2 + 1] - tangents[span_start * 2 + 1]) / dt0;

                let qm1 = [filtered[(span_end - 1) * 4], filtered[(span_end - 1) * 4 + 1]];
                let qm = [filtered[span_end * 4], filtered[span_end * 4 + 1]];
                let dtm = centripetal_dt(qm1[0], qm1[1], qm[0], qm[1]);
                curvatures[span_end * 2] =
                    (tangents[span_end * 2] - tangents[(span_end - 1) * 2]) / dtm;
                curvatures[span_end * 2 + 1] =
                    (tangents[span_end * 2 + 1] - tangents[(span_end - 1) * 2 + 1]) / dtm;
            } else {
                curvatures[span_start * 2] = 0.0;
                curvatures[span_start * 2 + 1] = 0.0;
                curvatures[span_end * 2] = 0.0;
                curvatures[span_end * 2 + 1] = 0.0;
            }

            for seg in span_start..span_end {
                let q0 = [filtered[seg * 4], filtered[seg * 4 + 1]];
                let q1 = [filtered[(seg + 1) * 4], filtered[(seg + 1) * 4 + 1]];
                let dt = centripetal_dt(q0[0], q0[1], q1[0], q1[1]);
                let m0 = [tangents[seg * 2], tangents[seg * 2 + 1]];
                let m1 = [tangents[(seg + 1) * 2], tangents[(seg + 1) * 2 + 1]];
                let k0 = [curvatures[seg * 2], curvatures[seg * 2 + 1]];
                let k1 = [curvatures[(seg + 1) * 2], curvatures[(seg + 1) * 2 + 1]];

                // 1-step 해석적 중점 평탄도 조기 탈출(240Hz 조밀 구간에서 불필요한 양 끝점 재평가를 제거)
                let mid_pt = eval_c2_quintic_centripetal(q0, q1, m0, m1, k0, k1, dt, 0.5);
                let single_err = hypot2_no_std(
                    mid_pt[0] - 0.5 * (q0[0] + q1[0]),
                    mid_pt[1] - 0.5 * (q0[1] + q1[1]),
                );
                let mut steps = if single_err <= cfg.max_chord_error_px {
                    1usize
                } else {
                    2usize
                };
                while steps > 1 && steps < MAX_SUBDIV_STEPS {
                    let mut worst_err = 0.0_f64;
                    let inv_steps = 1.0 / (steps as f64);
                    let mut pa = q0;
                    for s in 0..steps {
                        let ub = ((s + 1) as f64) * inv_steps;
                        let um = ((s as f64) + 0.5) * inv_steps;
                        let pb = if s + 1 == steps {
                            q1
                        } else {
                            eval_c2_quintic_centripetal(q0, q1, m0, m1, k0, k1, dt, ub)
                        };
                        let pm = eval_c2_quintic_centripetal(q0, q1, m0, m1, k0, k1, dt, um);
                        let err = hypot2_no_std(
                            pm[0] - 0.5 * (pa[0] + pb[0]),
                            pm[1] - 0.5 * (pa[1] + pb[1]),
                        );
                        if err > worst_err {
                            worst_err = err;
                        }
                        pa = pb;
                    }
                    if worst_err <= cfg.max_chord_error_px {
                        break;
                    }
                    steps *= 2;
                }

                let remaining_segments = (n - 1) - (seg + 1);
                let max_affordable = out_cap
                    .saturating_sub(write_samples + 1 + remaining_segments)
                    .max(1);
                let final_steps = steps.min(max_affordable);

                let t_start = filtered[seg * 4 + 2];
                let t_end = filtered[(seg + 1) * 4 + 2];
                let pr_start = filtered[seg * 4 + 3];
                let pr_end = filtered[(seg + 1) * 4 + 3];

                for s in 0..final_steps {
                    if write_samples + 1 >= out_cap {
                        return Err(WorkflowKernelError::BufferLengthMismatch);
                    }
                    let u = (s as f64) / (final_steps as f64);
                    let pt = if s == 0 {
                        q0
                    } else {
                        eval_c2_quintic_centripetal(q0, q1, m0, m1, k0, k1, dt, u)
                    };
                    let dst = write_samples * 4;
                    out_xytp[dst] = pt[0];
                    out_xytp[dst + 1] = pt[1];
                    out_xytp[dst + 2] = t_start + (t_end - t_start) * u;
                    out_xytp[dst + 3] = (pr_start + (pr_end - pr_start) * u).clamp(0.0, 1.0);
                    write_samples += 1;
                }
            }

            span_start = span_end;
        }

        if write_samples >= out_cap {
            return Err(WorkflowKernelError::BufferLengthMismatch);
        }
        let last_src = (n - 1) * 4;
        let last_dst = write_samples * 4;
        out_xytp[last_dst..last_dst + 4].copy_from_slice(&filtered[last_src..last_src + 4]);
        write_samples += 1;
        Ok(write_samples)
    })
}
