//! ToonStudio Track-2 확장 고속 커널 3종 (`#![forbid(unsafe_code)]`, `#![no_std]` 호환).
//!
//! 1. `atrous_denoise_step_rgba`: 5×5 B3-스플라인(`[1/16, 1/4, 3/8, 1/4, 1/16]`) 엣지 보존
//!    양방향(bilateral) À-Trous 웨이블릿 디노이즈 1패스 (선화 엣지 보존 + 노이즈 평활화)
//! 2. `hairline_dark_ridge_binarize_u8`: 4방향(`0°/45°/90°/135°`) 어두운 능선 응답 검출 +
//!    적분 영상 기반 국소 대비 적응형 1비트 이진화 (안티앨리어싱 세선 `120..205` 보존 + 평행선 유착 차단)
//! 3. `subink_antibleed_dilate_u8`: 반투명·불투명 선화(`ink_alpha >= ink_floor`) 하부로만
//!    거리 우선·전경 깊이 우선 웨이브프런트 확장하는 안티-블리드 팽창기 (타 비선화 영역 누출 0건)

#![forbid(unsafe_code)]

use crate::kernels::FastKernelError;
use crate::scratch_pool::{ensure_vec_len, with_fast_scratch_result};
use crate::simd_compositor::subink_dilate_row_interior_dispatch;

/// 5-탭 B3-스플라인 커널 (`[1/16, 4/16, 6/16, 4/16, 1/16]`).
const ATROUS_B3_WEIGHTS: [f32; 5] = [0.0625, 0.25, 0.375, 0.25, 0.0625];

/// 600DPI 펜선 이진화에서 순수 백색 종이로 간주하는 상한 밝기.
const PAPER_WHITE_CEILING: u8 = 232;

/// 법선 방향 국소 최소값 허용 오차 (안티앨리어싱 세선 중심 보호).
const RIDGE_LOCAL_MIN_TOLERANCE: i32 = 2;

/// 국소 대비 적응형(Sauvola) 창 반경 (`11x11`).
const LOCAL_CONTRAST_RADIUS: usize = 5;

#[inline]
fn checked_usize_pixels(width: usize, height: usize) -> Result<usize, FastKernelError> {
    if width == 0 || height == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    width
        .checked_mul(height)
        .ok_or(FastKernelError::InvalidDimensions)
}

/// `#![no_std]` 결정론적 `exp(-x)` (`x >= 0.0`) 근사기 (전 구간 상대 오차 `< 2e-7`).
///
/// Cody-Waite `ln(2)` 분할 범위 축소 + 6차 Horner 다항식 + IEEE-754 지수 스케일링을 사용해
/// `std` 의존 없이 JS 오라클과 비트 단위 동등성을 유지한다.
#[inline]
pub(crate) fn exp_neg_f32(x: f32) -> f32 {
    if !x.is_finite() || x >= 88.0 {
        return 0.0;
    }
    if x <= 0.0 {
        return 1.0;
    }
    // `1.442_695_04_f32`와 비트 동일(0x3FB8AA3B)한 표준 상수다.
    const INV_LN2: f32 = core::f32::consts::LOG2_E;
    const LN2_HI: f32 = 0.693_145_75_f32;
    const LN2_LO: f32 = 1.428_606_8e-6_f32;

    let k = (x * INV_LN2 + 0.5) as i32;
    if k >= 127 {
        return 0.0;
    }
    let kf = k as f32;
    let r = (x - kf * LN2_HI) - kf * LN2_LO;
    let poly = 1.0
        - r * (1.0
            - r * (0.5
                - r * ((1.0 / 6.0)
                    - r * ((1.0 / 24.0) - r * ((1.0 / 120.0) - r * (1.0 / 720.0))))));
    let scale = f32::from_bits(((127 - k) as u32) << 23);
    let out = poly * scale;
    if out > 0.0 {
        out
    } else {
        0.0
    }
}

#[inline]
fn round_clamp_u8(v: f32) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        0
    } else if v >= 255.0 {
        255
    } else {
        (v + 0.5) as u8
    }
}

#[inline]
fn isqrt_u64(n: u64) -> u64 {
    if n < 2 {
        return n;
    }
    let shift = (63 - n.leading_zeros()) & !1;
    let mut x = 1u64 << (shift >> 1);
    loop {
        let next = (x + n / x) >> 1;
        if next >= x {
            return x;
        }
        x = next;
    }
}

/// 1. 5×5 B3-스플라인 엣지 보존 양방향 À-Trous 웨이블릿 디노이즈 1패스.
///
/// - `src_rgba`, `dst_rgba`: `width * height * 4` 바이트 RGBA8 버퍼.
/// - `step_size`: À-Trous 탭 간격 (`1, 2, 4, 8, ...`, 1 이상).
/// - `sigma_color`: RGBA8(`0..255` 스케일) 색상 엣지 정지 표준편차 (`> 0.0`).
/// - `sigma_spatial`: 5×5 탭 격자 공간 감쇠 표준편차 (`> 0.0`).
/// - 반환값: 처리된 픽셀 수 (`width * height`).
pub fn atrous_denoise_step_rgba(
    src_rgba: &[u8],
    dst_rgba: &mut [u8],
    width: usize,
    height: usize,
    step_size: usize,
    sigma_color: f32,
    sigma_spatial: f32,
) -> Result<usize, FastKernelError> {
    let pixel_count = checked_usize_pixels(width, height)?;
    let byte_len = pixel_count
        .checked_mul(4)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if src_rgba.len() != byte_len || dst_rgba.len() != byte_len {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if step_size == 0
        || !sigma_color.is_finite()
        || sigma_color <= 0.0
        || !sigma_spatial.is_finite()
        || sigma_spatial <= 0.0
    {
        return Err(FastKernelError::InvalidParameter);
    }

    let two_sigma_c_sq = 2.0 * sigma_color * sigma_color;
    let two_sigma_s_sq = 2.0 * sigma_spatial * sigma_spatial;
    if !two_sigma_c_sq.is_finite()
        || two_sigma_c_sq <= 0.0
        || !two_sigma_s_sq.is_finite()
        || two_sigma_s_sq <= 0.0
    {
        return Err(FastKernelError::InvalidParameter);
    }
    let inv_two_sigma_c_sq = 1.0 / two_sigma_c_sq;
    let inv_two_sigma_s_sq = 1.0 / two_sigma_s_sq;

    let mut spatial_weights = [0.0f32; 25];
    for ky in 0..5 {
        let dy = (ky as i32) - 2;
        let wy = ATROUS_B3_WEIGHTS[ky];
        for kx in 0..5 {
            let dx = (kx as i32) - 2;
            let wx = ATROUS_B3_WEIGHTS[kx];
            let tap_dist_sq = (dx * dx + dy * dy) as f32;
            spatial_weights[ky * 5 + kx] = wx * wy * exp_neg_f32(tap_dist_sq * inv_two_sigma_s_sq);
        }
    }

    let w_i64 = width as i64;
    let h_i64 = height as i64;
    let step_i64 = step_size as i64;

    for y in 0..height {
        let y_i64 = y as i64;
        let row_off = y * width;
        for x in 0..width {
            let x_i64 = x as i64;
            let p_off = (row_off + x) * 4;
            let cr = f32::from(src_rgba[p_off]);
            let cg = f32::from(src_rgba[p_off + 1]);
            let cb = f32::from(src_rgba[p_off + 2]);
            let ca = f32::from(src_rgba[p_off + 3]);

            let mut sum_r = 0.0f32;
            let mut sum_g = 0.0f32;
            let mut sum_b = 0.0f32;
            let mut sum_a = 0.0f32;
            let mut sum_w = 0.0f32;

            for ky in 0..5 {
                let yy = y_i64 + ((ky as i64) - 2) * step_i64;
                if yy < 0 || yy >= h_i64 {
                    continue;
                }
                let q_row = (yy as usize) * width;
                let k_row = ky * 5;
                for kx in 0..5 {
                    let xx = x_i64 + ((kx as i64) - 2) * step_i64;
                    if xx < 0 || xx >= w_i64 {
                        continue;
                    }
                    let q_off = (q_row + (xx as usize)) * 4;
                    let qr = f32::from(src_rgba[q_off]);
                    let qg = f32::from(src_rgba[q_off + 1]);
                    let qb = f32::from(src_rgba[q_off + 2]);
                    let qa = f32::from(src_rgba[q_off + 3]);

                    let dr = qr - cr;
                    let dg = qg - cg;
                    let db = qb - cb;
                    let da = qa - ca;
                    const INV_THREE: f32 = 1.0 / 3.0;
                    let color_dist_sq = (dr * dr + dg * dg + db * db) * INV_THREE + da * da;
                    let w = spatial_weights[k_row + kx]
                        * exp_neg_f32(color_dist_sq * inv_two_sigma_c_sq);
                    if w <= 0.0 {
                        continue;
                    }

                    sum_r += w * qr;
                    sum_g += w * qg;
                    sum_b += w * qb;
                    sum_a += w * qa;
                    sum_w += w;
                }
            }

            if sum_w > 0.0 {
                let inv_w = 1.0 / sum_w;
                dst_rgba[p_off] = round_clamp_u8(sum_r * inv_w);
                dst_rgba[p_off + 1] = round_clamp_u8(sum_g * inv_w);
                dst_rgba[p_off + 2] = round_clamp_u8(sum_b * inv_w);
                dst_rgba[p_off + 3] = round_clamp_u8(sum_a * inv_w);
            } else {
                dst_rgba[p_off] = src_rgba[p_off];
                dst_rgba[p_off + 1] = src_rgba[p_off + 1];
                dst_rgba[p_off + 2] = src_rgba[p_off + 2];
                dst_rgba[p_off + 3] = src_rgba[p_off + 3];
            }
        }
    }

    Ok(pixel_count)
}

#[inline]
fn sample_gray_clamped(gray: &[u8], w: usize, h: usize, x: isize, y: isize) -> i32 {
    let cx = x.clamp(0, (w - 1) as isize) as usize;
    let cy = y.clamp(0, (h - 1) as isize) as usize;
    i32::from(gray[cy * w + cx])
}

#[inline]
fn sample_gray_oob_paper(gray: &[u8], w: usize, h: usize, x: isize, y: isize) -> i32 {
    if x < 0 || y < 0 || (x as usize) >= w || (y as usize) >= h {
        255
    } else {
        i32::from(gray[(y as usize) * w + (x as usize)])
    }
}

#[inline]
fn sample_cone_max_dark(
    gray: &[u8],
    w: usize,
    h: usize,
    x: isize,
    y: isize,
    cone: [(isize, isize, i32); 3],
) -> i32 {
    let mut max_dark = 0i32;
    for (dx, dy, w4) in cone {
        let g = sample_gray_oob_paper(gray, w, h, x + dx, y + dy);
        let weighted = ((255 - g) * w4) >> 2;
        if weighted > max_dark {
            max_dark = weighted;
        }
    }
    max_dark
}

/// 접선 방향 원뿔 탭 `(dx, dy, weight)`.
type ConeTap = (isize, isize, i32);
/// 능선 검출 방향 `(nx, ny, is_diagonal, fwd_cone, bwd_cone)`.
type RidgeDirection = (isize, isize, bool, [ConeTap; 3], [ConeTap; 3]);

/// 4방향(`0°/45°/90°/135°`) 어두운 능선 응답 점수(`0..255`)를 정수 연산으로 산출한다.
fn directional_dark_ridge_score(
    gray: &[u8],
    w: usize,
    h: usize,
    x: isize,
    y: isize,
    center: i32,
    min_tangent_support: i32,
) -> i32 {
    // (nx, ny, is_diagonal, fwd_cone, bwd_cone)
    const DIRS: [RidgeDirection; 4] = [
        // 0° (수평 접선, 수직 법선)
        (
            0,
            1,
            false,
            [(1, -1, 3), (1, 0, 4), (1, 1, 3)],
            [(-1, -1, 3), (-1, 0, 4), (-1, 1, 3)],
        ),
        // 45° (우하향 접선, 우상향 법선)
        (
            1,
            -1,
            true,
            [(1, 0, 3), (1, 1, 4), (0, 1, 3)],
            [(-1, 0, 3), (-1, -1, 4), (0, -1, 3)],
        ),
        // 90° (수직 접선, 수평 법선)
        (
            1,
            0,
            false,
            [(-1, 1, 3), (0, 1, 4), (1, 1, 3)],
            [(-1, -1, 3), (0, -1, 4), (1, -1, 3)],
        ),
        // 135° (우상향 접선, 우하향 법선)
        (
            1,
            1,
            true,
            [(1, 0, 3), (1, -1, 4), (0, -1, 3)],
            [(-1, 0, 3), (-1, 1, 4), (0, 1, 3)],
        ),
    ];

    let mut best_score = 0i32;

    for (nx, ny, is_diag, fwd_cone, bwd_cone) in DIRS {
        let (imm_plus, imm_minus, flank_plus, flank_minus) = if !is_diag {
            let p1 = sample_gray_clamped(gray, w, h, x + nx, y + ny);
            let p2 = sample_gray_clamped(gray, w, h, x + nx * 2, y + ny * 2);
            let m1 = sample_gray_clamped(gray, w, h, x - nx, y - ny);
            let m2 = sample_gray_clamped(gray, w, h, x - nx * 2, y - ny * 2);
            (p1, m1, p1.max(p2), m1.max(m2))
        } else {
            let p_diag = sample_gray_clamped(gray, w, h, x + nx, y + ny);
            let p_a = sample_gray_clamped(gray, w, h, x + nx, y);
            let p_b = sample_gray_clamped(gray, w, h, x, y + ny);
            let m_diag = sample_gray_clamped(gray, w, h, x - nx, y - ny);
            let m_a = sample_gray_clamped(gray, w, h, x - nx, y);
            let m_b = sample_gray_clamped(gray, w, h, x, y - ny);
            (
                p_diag.min(p_a).min(p_b),
                m_diag.min(m_a).min(m_b),
                p_diag.max(p_a).max(p_b),
                m_diag.max(m_a).max(m_b),
            )
        };

        if center > imm_plus + RIDGE_LOCAL_MIN_TOLERANCE
            || center > imm_minus + RIDGE_LOCAL_MIN_TOLERANCE
        {
            continue;
        }
        let normal_contrast = (flank_plus - center).min(flank_minus - center);
        if normal_contrast <= 0 {
            continue;
        }

        let fwd_dark = sample_cone_max_dark(gray, w, h, x, y, fwd_cone);
        let bwd_dark = sample_cone_max_dark(gray, w, h, x, y, bwd_cone);
        let tangent_support = fwd_dark
            .min(bwd_dark)
            .max((fwd_dark.max(bwd_dark) * 3) >> 2);
        if tangent_support < min_tangent_support {
            continue;
        }

        let blended = (normal_contrast * 65 + tangent_support * 35) / 100;
        let score = normal_contrast.min(blended);
        if score > best_score {
            best_score = score;
        }
    }

    best_score
}

/// 평행 세선 사이의 밝은 골짜기(양쪽 인접 픽셀보다 엄격히 밝은 틈) 여부를 판정한다.
#[inline]
fn is_parallel_strand_bright_valley(
    gray: &[u8],
    w: usize,
    h: usize,
    x: isize,
    y: isize,
    center: i32,
) -> bool {
    const AXES: [(isize, isize); 4] = [(0, 1), (1, 0), (1, 1), (1, -1)];
    for (dx, dy) in AXES {
        let a = sample_gray_clamped(gray, w, h, x + dx, y + dy);
        let b = sample_gray_clamped(gray, w, h, x - dx, y - dy);
        if center > a + RIDGE_LOCAL_MIN_TOLERANCE && center > b + RIDGE_LOCAL_MIN_TOLERANCE {
            return true;
        }
    }
    false
}

/// 2. 600DPI 흑백 펜선 4방향 어두운 능선 응답 + 국소 대비 적응형 1비트 이진화 커널.
///
/// - `gray`: `width * height` 그레이스케일 입력 (`0`=검정 잉크, `255`=흰 종이).
/// - `out_bits`: `width * height` 이진 출력 (`1`=잉크, `0`=배경).
/// - `global_threshold`: 기본 잉크 전역 임계값 (`<= global_threshold`는 즉시 잉크).
/// - `ridge_threshold`: 4방향 능선/국소 대비 승격 임계값 (`1..=255`, `0`은 오류).
/// - 반환값: 최종 잉크(`1`)로 판정된 픽셀 수.
pub fn hairline_dark_ridge_binarize_u8(
    gray: &[u8],
    out_bits: &mut [u8],
    width: usize,
    height: usize,
    global_threshold: u8,
    ridge_threshold: u8,
) -> Result<usize, FastKernelError> {
    let pixel_count = checked_usize_pixels(width, height)?;
    if gray.len() != pixel_count || out_bits.len() != pixel_count {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if ridge_threshold == 0 {
        return Err(FastKernelError::InvalidParameter);
    }

    // O(W*H) 정수 2D 적분 영상 (국소 평균·표준편차 계산용)
    let stride = width
        .checked_add(1)
        .ok_or(FastKernelError::InvalidDimensions)?;
    let integral_len = stride
        .checked_mul(
            height
                .checked_add(1)
                .ok_or(FastKernelError::InvalidDimensions)?,
        )
        .ok_or(FastKernelError::InvalidDimensions)?;
    let ink_count = with_fast_scratch_result(|pool| {
        let sum = ensure_vec_len(&mut pool.u64_a, integral_len, true);
        let sum_sq = ensure_vec_len(&mut pool.u64_b, integral_len, true);

        for y in 1..=height {
            let mut row_sum = 0u64;
            let mut row_sum_sq = 0u64;
            let src_row = (y - 1) * width;
            let dst_row = y * stride;
            let prev_row = (y - 1) * stride;
            for x in 1..=width {
                let v = u64::from(gray[src_row + (x - 1)]);
                row_sum += v;
                row_sum_sq += v * v;
                sum[dst_row + x] = sum[prev_row + x] + row_sum;
                sum_sq[dst_row + x] = sum_sq[prev_row + x] + row_sum_sq;
            }
        }

        let ridge_thr = i32::from(ridge_threshold);
        let min_tangent_support = ((ridge_thr * 3) >> 2).max(1);
        let global_thr = i32::from(global_threshold);
        let sauvola_max = (global_thr + 40).min(i32::from(PAPER_WHITE_CEILING) - 1);
        let neighbor_drop_req = (ridge_thr >> 1).max(1);

        let mut ink_count: usize = 0;

        for y in 0..height {
            let row_off = y * width;
            let yi = y as isize;
            let y0 = y.saturating_sub(LOCAL_CONTRAST_RADIUS);
            let y1 = (y + LOCAL_CONTRAST_RADIUS).min(height - 1);

            for x in 0..width {
                let idx = row_off + x;
                let val = gray[idx];

                if val <= global_threshold {
                    out_bits[idx] = 1;
                    ink_count += 1;
                    continue;
                }
                if val >= PAPER_WHITE_CEILING {
                    out_bits[idx] = 0;
                    continue;
                }

                let xi = x as isize;
                let center = i32::from(val);

                // 평행선 사이 밝은 골짜기 보호: 어떤 경우에도 유착 승격을 금지한다.
                if is_parallel_strand_bright_valley(gray, width, height, xi, yi, center) {
                    out_bits[idx] = 0;
                    continue;
                }

                // 1차: 4방향 어두운 능선 응답 검출 (안티앨리어싱 세선 120..205 보존)
                let ridge_score = directional_dark_ridge_score(
                    gray,
                    width,
                    height,
                    xi,
                    yi,
                    center,
                    min_tangent_support,
                );
                if ridge_score >= ridge_thr {
                    out_bits[idx] = 1;
                    ink_count += 1;
                    continue;
                }

                // 2차: 적분 영상 기반 Sauvola 국소 대비 적응 이진화 (고립 먼지 차단 포함)
                let x0 = x.saturating_sub(LOCAL_CONTRAST_RADIUS);
                let x1 = (x + LOCAL_CONTRAST_RADIUS).min(width - 1);
                let area = ((x1 - x0 + 1) * (y1 - y0 + 1)) as u64;
                let a = y0 * stride + x0;
                let b = y0 * stride + (x1 + 1);
                let c = (y1 + 1) * stride + x0;
                let d = (y1 + 1) * stride + (x1 + 1);

                let win_sum = sum[d] + sum[a] - sum[b] - sum[c];
                let win_sum_sq = sum_sq[d] + sum_sq[a] - sum_sq[b] - sum_sq[c];
                let mean = (win_sum / area) as i32;
                let mean_sq = win_sum_sq / area;
                let var = mean_sq.saturating_sub((mean as u64) * (mean as u64));
                let std_dev = isqrt_u64(var) as i32;

                // Sauvola: T = mean * (1 + 0.22 * (std/128 - 1))  (0.22 ≈ 56/256)
                let sauvola_raw = (mean * (32_768 + 56 * (std_dev - 128))) / 32_768;
                let sauvola_t = sauvola_raw.clamp(global_thr, sauvola_max);
                let local_drop = mean - center;

                if center <= sauvola_t && local_drop >= ridge_thr {
                    let mut has_dark_neighbor = false;
                    let neighbor_limit = mean - neighbor_drop_req;
                    'neighbor_check: for dy in -1isize..=1 {
                        for dx in -1isize..=1 {
                            if dx == 0 && dy == 0 {
                                continue;
                            }
                            if sample_gray_oob_paper(gray, width, height, xi + dx, yi + dy)
                                <= neighbor_limit
                            {
                                has_dark_neighbor = true;
                                break 'neighbor_check;
                            }
                        }
                    }
                    if has_dark_neighbor {
                        out_bits[idx] = 1;
                        ink_count += 1;
                        continue;
                    }
                }

                out_bits[idx] = 0;
            }
        }
        ink_count
    });

    Ok(ink_count)
}

/// 3. 깊이 우선 서브-잉크 안티-블리드 팽창 커널.
///
/// - `ink_alpha`: `width * height` 선화 불투명도 (`0..255`).
/// - `labels_in`: `width * height` 시맨틱 깊이 레이어 ID (`0`=미할당, `1..=255`=깊이 우선순위 ID, 큰 값이 전경).
/// - `labels_out`: `width * height` 결과 레이어 ID 맵.
/// - `ink_floor`: 서브-잉크 확장 허용 최소 잉크 알파 (`1..=255`, `0`은 비선화 누출 방지를 위해 거부).
/// - `max_radius`: 최대 웨이브프런트 확장 반경(px).
/// - 불변식:
///   1) 기존 열린 영역 레이어(`labels_in[i] != 0`)는 절대 덮어쓰지 않는다.
///   2) 비선화 픽셀(`ink_alpha[i] < ink_floor`)로는 절대 확장하지 않는다(영역 간 누출 0건).
///   3) 직교(4-연결) 우선 -> 대각선(4-연결) 보조, 동일 거리 경합 시 큰 ID(전경 깊이)가 승리한다.
/// - 반환값: 새롭게 채워진 서브-잉크 픽셀 수.
pub fn subink_antibleed_dilate_u8(
    ink_alpha: &[u8],
    labels_in: &[u8],
    labels_out: &mut [u8],
    width: usize,
    height: usize,
    ink_floor: u8,
    max_radius: usize,
) -> Result<usize, FastKernelError> {
    let pixel_count = checked_usize_pixels(width, height)?;
    if ink_alpha.len() != pixel_count
        || labels_in.len() != pixel_count
        || labels_out.len() != pixel_count
    {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if ink_floor == 0 {
        return Err(FastKernelError::InvalidParameter);
    }

    labels_out.copy_from_slice(labels_in);
    if max_radius == 0 {
        return Ok(0);
    }

    let total_filled = with_fast_scratch_result(|pool| {
        let prev = ensure_vec_len(&mut pool.u8_a, pixel_count, false);
        let mut total_filled: usize = 0;

        for _step in 0..max_radius {
            prev.copy_from_slice(labels_out);
            let mut filled_this_step: usize = 0;

            for y in 0..height {
                let row = y * width;
                let (simd_tail_start, simd_filled) = subink_dilate_row_interior_dispatch(
                    prev, ink_alpha, labels_out, width, height, y, ink_floor,
                );
                filled_this_step += simd_filled;

                let mut step_scalar_px = |x: usize, filled_acc: &mut usize| {
                    let idx = row + x;
                    if prev[idx] != 0 || ink_alpha[idx] < ink_floor {
                        return;
                    }

                    // 1순위: 4-연결 직교 이웃 중 최고 깊이 ID 채택
                    let mut best: u8 = 0;
                    if y > 0 {
                        best = best.max(prev[idx - width]);
                    }
                    if x + 1 < width {
                        best = best.max(prev[idx + 1]);
                    }
                    if y + 1 < height {
                        best = best.max(prev[idx + width]);
                    }
                    if x > 0 {
                        best = best.max(prev[idx - 1]);
                    }

                    // 2순위: 직교 이웃이 없을 때만 4-연결 대각선 이웃 중 최고 깊이 ID 채택
                    if best == 0 {
                        if y > 0 && x > 0 {
                            best = best.max(prev[idx - width - 1]);
                        }
                        if y > 0 && x + 1 < width {
                            best = best.max(prev[idx - width + 1]);
                        }
                        if y + 1 < height && x + 1 < width {
                            best = best.max(prev[idx + width + 1]);
                        }
                        if y + 1 < height && x > 0 {
                            best = best.max(prev[idx + width - 1]);
                        }
                    }

                    if best > 0 {
                        labels_out[idx] = best;
                        *filled_acc += 1;
                    }
                };

                if width > 0 {
                    step_scalar_px(0, &mut filled_this_step);
                }
                for x in simd_tail_start..width {
                    step_scalar_px(x, &mut filled_this_step);
                }
            }

            if filled_this_step == 0 {
                break;
            }
            total_filled += filled_this_step;
        }

        total_filled
    });

    Ok(total_filled)
}
