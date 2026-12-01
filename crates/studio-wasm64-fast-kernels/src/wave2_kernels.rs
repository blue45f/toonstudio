//! ToonStudio Track-14 2차 실물 Rust WASM64(`memory64` + `wasm32`) 고속 커널 4종.
//!
//! - 전 커널 `#![forbid(unsafe_code)]`, `#![no_std]` 호환, **힙 할당(`alloc`) 0회** 순수 결정론 연산.
//! - 1. `xpbd_cloth_distance_step`: 3D 정점 버퍼 제자리 XPBD 거리 제약 다중 반복 솔버
//! - 2. `wet_paper_capillary_step`: 가변 점성 수채 모세관 확산·증발·커피링 역류(Backrun) 보존형 2D 스텝
//! - 3. `photo_sketch_extract_lines`: 분리형 박스 평균 + 단조 덱 최대 포락선 기반 적응형 그림자 제거·선화 추출
//! - 4. `foley_biquad_friction_block`: xorshift32 미세 그레인 + 직렬 Bandpass/Lowshelf Biquad 실시간 Foley DSP 블록

#![forbid(unsafe_code)]

use crate::extra_kernels::exp_neg_f32;
use crate::kernels::FastKernelError;

/// XPBD 거리 제약 1회 호출당 최대 반복 횟수 상한.
pub const XPBD_MAX_ITERATIONS: usize = 256;
/// Photo-to-ToonStack 적응형 조명 포락선 최대 커널 반경(px).
pub const PHOTO_SKETCH_MAX_RADIUS: usize = 64;
/// Foley DSP 1블록 최대 프레임 수.
pub const FOLEY_MAX_SAMPLES: usize = 4096;
/// Foley DSP 블록 간 상태 영속화 `f32` 슬롯 수.
pub const FOLEY_STATE_LEN: usize = 8;
/// Foley xorshift32 기본 결정론 시드 (0 상태 초기화 시 사용).
pub const FOLEY_DEFAULT_SEED: u32 = 0x6D2B_79F5;

const DEQUE_RING_CAP: usize = 256;
const DEQUE_RING_MASK: usize = DEQUE_RING_CAP - 1;
const MIN_DISTANCE_SQ: f32 = 1.0e-12;
const MIN_DISTANCE: f32 = 1.0e-6;
const HALF_PI_F32: f32 = core::f32::consts::FRAC_PI_2;
const TWO_PI_F32: f32 = core::f32::consts::TAU;
const FRAC_1_SQRT_2_F32: f32 = core::f32::consts::FRAC_1_SQRT_2;
const MAX_TILT_RAD: f32 = 1.6;
const MIN_SAMPLE_RATE: f32 = 8_000.0;
const MAX_SAMPLE_RATE: f32 = 192_000.0;

#[inline]
fn clamp01(v: f32) -> f32 {
    if !v.is_finite() || v <= 0.0 {
        0.0
    } else if v >= 1.0 {
        1.0
    } else {
        v
    }
}

#[inline]
fn clamp_f32(v: f32, lo: f32, hi: f32) -> f32 {
    if !v.is_finite() {
        lo
    } else if v < lo {
        lo
    } else if v > hi {
        hi
    } else {
        v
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

/// `#![no_std]` 결정론적 `sqrt(x)` (`x >= 0.0`).
///
/// IEEE-754 비트 초기 추정 후 `f64` 뉴턴-랩슨 5회 반복으로 정규 구간(`x >= 1e-12`)에서 `f32` 정밀도를 보장한다.
#[inline]
pub(crate) fn sqrt_f32(x: f32) -> f32 {
    if !x.is_finite() || x <= 0.0 {
        return 0.0;
    }
    let x64 = f64::from(x);
    let guess_bits = (x.to_bits() >> 1).wrapping_add(0x1fc0_0000);
    let mut y = f64::from(f32::from_bits(guess_bits));
    if !y.is_finite() || y <= 0.0 {
        y = 1.0;
    }
    y = 0.5 * (y + x64 / y);
    y = 0.5 * (y + x64 / y);
    y = 0.5 * (y + x64 / y);
    y = 0.5 * (y + x64 / y);
    y = 0.5 * (y + x64 / y);
    y as f32
}

/// `#![no_std]` 결정론적 `(sin(x), cos(x))` 근사기 (`f64` 10차 다항식, 전 `f32` 각도 오차 `< 1e-7`).
#[inline]
pub(crate) fn sin_cos_f32(x: f32) -> (f32, f32) {
    if !x.is_finite() {
        return (0.0, 1.0);
    }
    const PI64: f64 = core::f64::consts::PI;
    const TWO_PI64: f64 = core::f64::consts::TAU;
    const HALF_PI64: f64 = core::f64::consts::FRAC_PI_2;
    const QUARTER_PI64: f64 = core::f64::consts::FRAC_PI_4;

    let mut a = f64::from(x);
    let k = (a / TWO_PI64) as i64;
    a -= (k as f64) * TWO_PI64;
    if a < 0.0 {
        a += TWO_PI64;
    }

    let mut sin_sign = 1.0_f64;
    let mut cos_sign = 1.0_f64;
    if a > PI64 {
        a -= PI64;
        sin_sign = -1.0;
        cos_sign = -1.0;
    }
    if a > HALF_PI64 {
        a = PI64 - a;
        cos_sign = -cos_sign;
    }

    let swap = a > QUARTER_PI64;
    let u = if swap { HALF_PI64 - a } else { a };
    let u2 = u * u;
    let s = u
        * (1.0
            + u2 * (-1.0 / 6.0
                + u2 * (1.0 / 120.0
                    + u2 * (-1.0 / 5_040.0
                        + u2 * (1.0 / 362_880.0 - u2 / 39_916_800.0)))));
    let c = 1.0
        + u2 * (-0.5
            + u2 * (1.0 / 24.0
                + u2 * (-1.0 / 720.0 + u2 * (1.0 / 40_320.0 - u2 / 3_628_800.0))));
    let (raw_s, raw_c) = if swap { (c, s) } else { (s, c) };
    ((sin_sign * raw_s) as f32, (cos_sign * raw_c) as f32)
}

#[inline]
fn checked_pixels(width: usize, height: usize) -> Result<usize, FastKernelError> {
    if width == 0 || height == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    width
        .checked_mul(height)
        .ok_or(FastKernelError::InvalidDimensions)
}

/// 1. 3D 의상·헤어 XPBD 거리 제약 제자리 다중 반복 솔버 (반복 독립 라그랑주 승수 `λ` 누적).
///
/// - `positions`: `[x0, y0, z0, ...]` 길이 `vertex_count * 3`
/// - `inv_mass`: 정점별 역질량 (`0.0`이면 고정 핀), 길이 `vertex_count`
/// - `edges`: `[a0, b0, ...]` 정점 인덱스 쌍, 길이 `edge_count * 2`
/// - `rest_lengths`: 엣지별 정지 길이 (`>= 0.0`), 길이 `edge_count`
/// - `lambdas`: 호출 진입 시 0으로 초기화되어 반복 간 누적되는 엣지별 라그랑주 승수 스크래치, 길이 `edge_count`
/// - `compliance`: XPBD 유연도 (`>= 0.0`, `0.0`이면 완전 강체)
/// - `dt`: 서브스텝 시간 간격 (`> 0.0`)
/// - 반환값: 실제 투영을 적용한 누적 제약 처리 횟수.
#[allow(clippy::too_many_arguments)]
pub fn xpbd_cloth_distance_step(
    positions: &mut [f32],
    inv_mass: &[f32],
    edges: &[u32],
    rest_lengths: &[f32],
    lambdas: &mut [f32],
    vertex_count: usize,
    edge_count: usize,
    iterations: usize,
    compliance: f32,
    dt: f32,
) -> Result<usize, FastKernelError> {
    if vertex_count == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    if iterations == 0 || iterations > XPBD_MAX_ITERATIONS {
        return Err(FastKernelError::InvalidParameter);
    }
    if !compliance.is_finite() || compliance < 0.0 || !dt.is_finite() || dt <= 0.0 {
        return Err(FastKernelError::InvalidParameter);
    }
    let dt_sq = dt * dt;
    if !dt_sq.is_finite() || dt_sq <= 0.0 {
        return Err(FastKernelError::InvalidParameter);
    }
    let alpha_tilde = compliance / dt_sq;
    if !alpha_tilde.is_finite() {
        return Err(FastKernelError::InvalidParameter);
    }

    let pos_len = vertex_count
        .checked_mul(3)
        .ok_or(FastKernelError::InvalidDimensions)?;
    let edge_idx_len = edge_count
        .checked_mul(2)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if positions.len() != pos_len
        || inv_mass.len() != vertex_count
        || edges.len() != edge_idx_len
        || rest_lengths.len() != edge_count
        || lambdas.len() != edge_count
    {
        return Err(FastKernelError::BufferLengthMismatch);
    }

    // Fail-Closed 사전 검증: 비유한 좌표·음수 역질량·범위 초과 인덱스가 있으면 버퍼를 변조하지 않고 거부한다.
    for &p in positions.iter() {
        if !p.is_finite() {
            return Err(FastKernelError::InvalidParameter);
        }
    }
    for &w in inv_mass.iter() {
        if !w.is_finite() || w < 0.0 {
            return Err(FastKernelError::InvalidParameter);
        }
    }
    for e in 0..edge_count {
        let a = edges[e * 2] as usize;
        let b = edges[e * 2 + 1] as usize;
        if a >= vertex_count || b >= vertex_count {
            return Err(FastKernelError::OutOfBoundsSeed);
        }
        let rest = rest_lengths[e];
        if !rest.is_finite() || rest < 0.0 {
            return Err(FastKernelError::InvalidParameter);
        }
    }

    if edge_count == 0 {
        return Ok(0);
    }

    // 서브스텝 시작 시 엣지별 라그랑주 승수 누적기를 0으로 초기화해 반복 수 독립 수렴을 보장한다.
    lambdas.fill(0.0);

    let mut solved_count: usize = 0;

    for _iter in 0..iterations {
        for e in 0..edge_count {
            let a = edges[e * 2] as usize;
            let b = edges[e * 2 + 1] as usize;
            if a == b {
                continue;
            }
            let wa = inv_mass[a];
            let wb = inv_mass[b];
            let w_sum = wa + wb;
            if !w_sum.is_finite() || w_sum <= 0.0 {
                continue;
            }

            let a3 = a * 3;
            let b3 = b * 3;
            let dx = positions[b3] - positions[a3];
            let dy = positions[b3 + 1] - positions[a3 + 1];
            let dz = positions[b3 + 2] - positions[a3 + 2];
            let dist_sq = dx * dx + dy * dy + dz * dz;
            if !dist_sq.is_finite() {
                continue;
            }
            let rest = rest_lengths[e];
            // 두 정점이 일치(붕괴)하고 정지 길이가 양수이면 결정론적 +X 법선으로 복구한다.
            let (dist, nx, ny, nz) = if dist_sq <= MIN_DISTANCE_SQ {
                if rest <= 0.0 {
                    continue;
                }
                (0.0, 1.0, 0.0, 0.0)
            } else {
                let d = sqrt_f32(dist_sq);
                if d <= MIN_DISTANCE {
                    if rest <= 0.0 {
                        continue;
                    }
                    (0.0, 1.0, 0.0, 0.0)
                } else {
                    let inv_d = 1.0 / d;
                    (d, dx * inv_d, dy * inv_d, dz * inv_d)
                }
            };

            let denom = w_sum + alpha_tilde;
            if !denom.is_finite() || denom <= 0.0 {
                continue;
            }
            let c_err = dist - rest;
            let d_lambda = (-c_err - alpha_tilde * lambdas[e]) / denom;
            if !d_lambda.is_finite() {
                continue;
            }
            let next_lambda = lambdas[e] + d_lambda;
            if !next_lambda.is_finite() {
                continue;
            }
            lambdas[e] = next_lambda;

            if wa > 0.0 {
                let scale_a = wa * d_lambda;
                positions[a3] -= nx * scale_a;
                positions[a3 + 1] -= ny * scale_a;
                positions[a3 + 2] -= nz * scale_a;
            }
            if wb > 0.0 {
                let scale_b = wb * d_lambda;
                positions[b3] += nx * scale_b;
                positions[b3 + 1] += ny * scale_b;
                positions[b3 + 2] += nz * scale_b;
            }
            solved_count = solved_count.saturating_add(1);
        }
    }

    Ok(solved_count)
}

#[inline]
fn wet_capillary_pair_flux(
    wp: f32,
    wq: f32,
    gp: f32,
    gq: f32,
    diffusion_rate: f32,
) -> f32 {
    let perm = 1.0 - 0.55 * (0.5 * (gp + gq));
    let k_water = 0.22 * diffusion_rate * (0.25 + 0.75 * (0.5 * (wp + wq))) * perm;
    k_water * (wq - wp)
}

#[inline]
fn pigment_pair_flux(
    cp: f32,
    cq: f32,
    wp: f32,
    wq: f32,
    gp: f32,
    gq: f32,
    diffusion_rate: f32,
    backrun_strength: f32,
) -> f32 {
    let wet_link = 0.5 * (wp + wq);
    if wet_link <= 0.0 {
        return 0.0;
    }
    let perm = 1.0 - 0.55 * (0.5 * (gp + gq));
    let j_diff = (0.16 * diffusion_rate * wet_link * perm) * (cq - cp);
    let adv_gain = 0.18 * backrun_strength * perm;
    let j_adv = if wq > wp {
        let rate = (adv_gain * wq * (wq - wp)).min(0.18);
        rate * cq
    } else {
        let rate = (adv_gain * wp * (wp - wq)).min(0.18);
        -rate * cp
    };
    // 공급 셀 보유량(0.24*c)과 수신 셀 포화 여유(0.25*(1-c))를 동시에 제한해
    // 포화 경계에서도 [0, 1] 클램핑 질량 손실을 차단하고 반대칭성 f(p,q) = -f(q,p)를 보존한다.
    let lo = -(0.24 * cp).min(0.25 * (1.0 - cq));
    let hi = (0.24 * cq).min(0.25 * (1.0 - cp));
    clamp_f32(j_diff + j_adv, lo, hi)
}

/// 2. 2D 가변 점성 수채 모세관 확산·증발·커피링 역류(Backrun) 보존형 스텝.
///
/// - `pigment_in`, `pigment_out`: `width * height * 4` RGBA `f32` 안료 농도 `[0.0, 1.0]`
/// - `wetness_in`, `wetness_out`: `width * height` `f32` 수분량 `[0.0, 1.0]`
/// - `paper_grain`: `width * height` `f32` 종이 섬유 요철 `[0.0, 1.0]`
/// - `diffusion_rate`, `evaporation_rate`, `backrun_strength`: 모두 `[0.0, 1.0]`
/// - 반환값: 처리된 픽셀 수 (`width * height`).
#[allow(clippy::too_many_arguments)]
pub fn wet_paper_capillary_step(
    pigment_in: &[f32],
    wetness_in: &[f32],
    paper_grain: &[f32],
    pigment_out: &mut [f32],
    wetness_out: &mut [f32],
    width: usize,
    height: usize,
    diffusion_rate: f32,
    evaporation_rate: f32,
    backrun_strength: f32,
) -> Result<usize, FastKernelError> {
    let pixel_count = checked_pixels(width, height)?;
    let rgba_len = pixel_count
        .checked_mul(4)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if pigment_in.len() != rgba_len
        || pigment_out.len() != rgba_len
        || wetness_in.len() != pixel_count
        || wetness_out.len() != pixel_count
        || paper_grain.len() != pixel_count
    {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if !diffusion_rate.is_finite()
        || !(0.0..=1.0).contains(&diffusion_rate)
        || !evaporation_rate.is_finite()
        || !(0.0..=1.0).contains(&evaporation_rate)
        || !backrun_strength.is_finite()
        || !(0.0..=1.0).contains(&backrun_strength)
    {
        return Err(FastKernelError::InvalidParameter);
    }

    for &v in pigment_in.iter() {
        if !v.is_finite() {
            return Err(FastKernelError::InvalidParameter);
        }
    }
    for &v in wetness_in.iter() {
        if !v.is_finite() {
            return Err(FastKernelError::InvalidParameter);
        }
    }
    for &v in paper_grain.iter() {
        if !v.is_finite() {
            return Err(FastKernelError::InvalidParameter);
        }
    }

    for y in 0..height {
        let row = y * width;
        for x in 0..width {
            let p = row + x;
            let p4 = p * 4;
            let wp = clamp01(wetness_in[p]);
            let gp = clamp01(paper_grain[p]);
            let cp0 = clamp01(pigment_in[p4]);
            let cp1 = clamp01(pigment_in[p4 + 1]);
            let cp2 = clamp01(pigment_in[p4 + 2]);
            let cp3 = clamp01(pigment_in[p4 + 3]);

            let mut dw = 0.0_f32;
            let mut dc0 = 0.0_f32;
            let mut dc1 = 0.0_f32;
            let mut dc2 = 0.0_f32;
            let mut dc3 = 0.0_f32;
            let mut front = 0.0_f32;

            let mut neighbors = [usize::MAX; 4];
            let mut n_count = 0usize;
            if x > 0 {
                neighbors[n_count] = p - 1;
                n_count += 1;
            }
            if x + 1 < width {
                neighbors[n_count] = p + 1;
                n_count += 1;
            }
            if y > 0 {
                neighbors[n_count] = p - width;
                n_count += 1;
            }
            if y + 1 < height {
                neighbors[n_count] = p + width;
                n_count += 1;
            }

            for &q in &neighbors[..n_count] {
                let wq = clamp01(wetness_in[q]);
                let gq = clamp01(paper_grain[q]);
                let q4 = q * 4;

                dw += wet_capillary_pair_flux(wp, wq, gp, gq, diffusion_rate);
                let drop = wp - wq;
                if drop > front {
                    front = drop;
                }

                dc0 += pigment_pair_flux(
                    cp0,
                    clamp01(pigment_in[q4]),
                    wp,
                    wq,
                    gp,
                    gq,
                    diffusion_rate,
                    backrun_strength,
                );
                dc1 += pigment_pair_flux(
                    cp1,
                    clamp01(pigment_in[q4 + 1]),
                    wp,
                    wq,
                    gp,
                    gq,
                    diffusion_rate,
                    backrun_strength,
                );
                dc2 += pigment_pair_flux(
                    cp2,
                    clamp01(pigment_in[q4 + 2]),
                    wp,
                    wq,
                    gp,
                    gq,
                    diffusion_rate,
                    backrun_strength,
                );
                dc3 += pigment_pair_flux(
                    cp3,
                    clamp01(pigment_in[q4 + 3]),
                    wp,
                    wq,
                    gp,
                    gq,
                    diffusion_rate,
                    backrun_strength,
                );
            }

            let w_diffused = clamp01(wp + dw);
            let evap_factor = 1.0 - evaporation_rate * (0.15 + 0.15 * backrun_strength * clamp01(front));
            wetness_out[p] = clamp01(w_diffused * evap_factor);

            pigment_out[p4] = clamp01(cp0 + dc0);
            pigment_out[p4 + 1] = clamp01(cp1 + dc1);
            pigment_out[p4 + 2] = clamp01(cp2 + dc2);
            pigment_out[p4 + 3] = clamp01(cp3 + dc3);
        }
    }

    Ok(pixel_count)
}

/// 3. Photo-to-ToonStack 적응형 그림자 제거 및 선명한 선화 추출기 (`alloc`-free, `O(W*H)`).
///
/// - `src_rgba`, `dst_rgba`: `width * height * 4` RGBA8 버퍼 (비중첩)
/// - `radius`: 국소 조명 포락선 반경 (`1..=64`)
/// - `sensitivity`: 희미한 연필·펜선 감도 (`(0.0, 10.0]`, 클수록 옅은 선까지 포착)
/// - `black_point`: 정규화 반사율 흑점 클리핑 (`[0.0, 0.95]`, 이하 값은 완전 검정)
/// - 출력: `dst_rgba`의 RGB는 선화 그레이스케일(`0`=검정 잉크, `255`=백색 종이), A는 잉크 불투명도(`255`=잉크, `0`=투명 배경).
/// - 반환값: 잉크 알파(`A > 0`)가 검출된 선화 픽셀 수.
pub fn photo_sketch_extract_lines(
    src_rgba: &[u8],
    dst_rgba: &mut [u8],
    width: usize,
    height: usize,
    radius: usize,
    sensitivity: f32,
    black_point: f32,
) -> Result<usize, FastKernelError> {
    let pixel_count = checked_pixels(width, height)?;
    let rgba_len = pixel_count
        .checked_mul(4)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if src_rgba.len() != rgba_len || dst_rgba.len() != rgba_len {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if radius == 0 || radius > PHOTO_SKETCH_MAX_RADIUS {
        return Err(FastKernelError::InvalidParameter);
    }
    if !sensitivity.is_finite()
        || sensitivity <= 0.0
        || sensitivity > 10.0
        || !black_point.is_finite()
        || !(0.0..=0.95).contains(&black_point)
    {
        return Err(FastKernelError::InvalidParameter);
    }

    // Pass 1: Rec.709 휘도 추출 (투명 픽셀은 백색 종이 위에 합성) -> dst[p*4 + 0]
    for p in 0..pixel_count {
        let off = p * 4;
        let r = u32::from(src_rgba[off]);
        let g = u32::from(src_rgba[off + 1]);
        let b = u32::from(src_rgba[off + 2]);
        let a = u32::from(src_rgba[off + 3]);
        let luma = (54 * r + 183 * g + 19 * b + 128) >> 8;
        let over_white = if a == 255 {
            luma
        } else {
            (luma * a + 255 * (255 - a) + 127) / 255
        };
        dst_rgba[off] = over_white.min(255) as u8;
    }

    // Pass 2: 수평 분리형 박스 평균(ch 1) + 스택 단조 덱 슬라이딩 최대(ch 2)
    let mut pos_q = [0usize; DEQUE_RING_CAP];
    let mut val_q = [0u8; DEQUE_RING_CAP];

    for y in 0..height {
        let row_base = y * width;
        // 2a. 수평 O(W) 슬라이딩 박스 평균
        let mut sum: u32 = 0;
        let mut count: u32 = 0;
        let init_end = radius.min(width - 1);
        for x in 0..=init_end {
            sum += u32::from(dst_rgba[(row_base + x) * 4]);
            count += 1;
        }
        for x in 0..width {
            if x > 0 {
                let add_x = x + radius;
                if add_x < width {
                    sum += u32::from(dst_rgba[(row_base + add_x) * 4]);
                    count += 1;
                }
                if x > radius {
                    sum -= u32::from(dst_rgba[(row_base + x - radius - 1) * 4]);
                    count -= 1;
                }
            }
            dst_rgba[(row_base + x) * 4 + 1] = ((sum + (count >> 1)) / count) as u8;
        }

        // 2b. 수평 O(W) 단조 덱 슬라이딩 최대값
        let mut head: usize = 0;
        let mut tail: usize = 0;
        let mut len: usize = 0;
        let mut push_x: usize = 0;
        for x in 0..width {
            let win_end = (x + radius).min(width - 1);
            while push_x <= win_end {
                let v = dst_rgba[(row_base + push_x) * 4];
                while len > 0 && val_q[tail.wrapping_sub(1) & DEQUE_RING_MASK] <= v {
                    tail = tail.wrapping_sub(1) & DEQUE_RING_MASK;
                    len -= 1;
                }
                pos_q[tail] = push_x;
                val_q[tail] = v;
                tail = (tail + 1) & DEQUE_RING_MASK;
                len += 1;
                push_x += 1;
            }
            let win_start = x.saturating_sub(radius);
            while len > 0 && pos_q[head] < win_start {
                head = (head + 1) & DEQUE_RING_MASK;
                len -= 1;
            }
            dst_rgba[(row_base + x) * 4 + 2] = val_q[head];
        }
    }

    // Pass 3: 수직 분리형 박스 평균(ch 1) + 수직 단조 덱 최대(ch 2) -> 국소 배경 조명 포락선(ch 3)
    for x in 0..width {
        let mut sum: u32 = 0;
        let mut count: u32 = 0;
        let init_end = radius.min(height - 1);
        for y in 0..=init_end {
            sum += u32::from(dst_rgba[(y * width + x) * 4 + 1]);
            count += 1;
        }

        let mut head: usize = 0;
        let mut tail: usize = 0;
        let mut len: usize = 0;
        let mut push_y: usize = 0;

        for y in 0..height {
            if y > 0 {
                let add_y = y + radius;
                if add_y < height {
                    sum += u32::from(dst_rgba[(add_y * width + x) * 4 + 1]);
                    count += 1;
                }
                if y > radius {
                    sum -= u32::from(dst_rgba[((y - radius - 1) * width + x) * 4 + 1]);
                    count -= 1;
                }
            }
            let mean_2d = (sum + (count >> 1)) / count;

            let win_end = (y + radius).min(height - 1);
            while push_y <= win_end {
                let v = dst_rgba[(push_y * width + x) * 4 + 2];
                while len > 0 && val_q[tail.wrapping_sub(1) & DEQUE_RING_MASK] <= v {
                    tail = tail.wrapping_sub(1) & DEQUE_RING_MASK;
                    len -= 1;
                }
                pos_q[tail] = push_y;
                val_q[tail] = v;
                tail = (tail + 1) & DEQUE_RING_MASK;
                len += 1;
                push_y += 1;
            }
            let win_start = y.saturating_sub(radius);
            while len > 0 && pos_q[head] < win_start {
                head = (head + 1) & DEQUE_RING_MASK;
                len -= 1;
            }
            let max_2d = u32::from(val_q[head]);
            let bg_illum = ((3 * mean_2d + 7 * max_2d + 5) / 10).clamp(1, 255) as u8;
            dst_rgba[(y * width + x) * 4 + 3] = bg_illum;
        }
    }

    // Pass 4: 그림자 제거 비율 정규화 및 선명한 그레이스케일/알파 선화 출력
    let paper_cut = clamp_f32(0.14 / sensitivity, 0.01, 0.60);
    let white_point = (1.0 - paper_cut).max(black_point + 0.02);
    let inv_span = 1.0 / (white_point - black_point);
    let mut ink_pixels: usize = 0;

    for p in 0..pixel_count {
        let off = p * 4;
        let luma = f32::from(dst_rgba[off]);
        let bg = f32::from(dst_rgba[off + 3]).max(1.0);
        let ratio = clamp01(luma / bg);

        let ink = if ratio <= black_point {
            1.0_f32
        } else if ratio >= white_point {
            0.0_f32
        } else {
            let t = clamp01((white_point - ratio) * inv_span);
            t * t * (3.0 - 2.0 * t)
        };

        let gray_u8 = round_clamp_u8((1.0 - ink) * 255.0);
        let alpha_u8 = round_clamp_u8(ink * 255.0);
        if alpha_u8 > 0 {
            ink_pixels += 1;
        }
        dst_rgba[off] = gray_u8;
        dst_rgba[off + 1] = gray_u8;
        dst_rgba[off + 2] = gray_u8;
        dst_rgba[off + 3] = alpha_u8;
    }

    Ok(ink_pixels)
}

#[inline]
fn flush_denormal(v: f32) -> f32 {
    if !v.is_finite() || v.abs() < 1.0e-20 {
        0.0
    } else {
        v
    }
}

/// 4. 실시간 펜-종이 마찰 Foley DSP 블록 합성기 (`alloc`-free, 클릭 없는 8-float 상태 연속성).
///
/// - `out`: 출력 PCM 버퍼 (`sample_count * channels`, 모노=1 또는 인터리브 스테레오=2), `[-1.0, 1.0]` 하드 리미트
/// - `state`: 호출자 영속 8-float 상태 (`[bp_z1, bp_z2, ls_z1, ls_z2, env_gain, grain_phase, seed_lo16, seed_hi16]`)
/// - `sample_count`: 프레임 수 (`1..=4096`), `channels`: `1` 또는 `2`
/// - `stroke_speed`: 펜 이동 속도 (`>= 0.0`), `pressure`: 필압 `[0.0, 1.0]`
/// - `tilt_rad`: 펜 기울기 라디안 `[0.0, 1.6]`, `substrate_roughness`: 종이 거칠기 `[0.0, 1.0]`
/// - `sample_rate`: 샘플레이트 Hz `[8000.0, 192000.0]`
/// - 반환값: 합성된 프레임 수 (`sample_count`).
#[allow(clippy::too_many_arguments)]
pub fn foley_biquad_friction_block(
    out: &mut [f32],
    state: &mut [f32],
    sample_count: usize,
    channels: usize,
    stroke_speed: f32,
    pressure: f32,
    tilt_rad: f32,
    substrate_roughness: f32,
    sample_rate: f32,
) -> Result<usize, FastKernelError> {
    if sample_count == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    if sample_count > FOLEY_MAX_SAMPLES || (channels != 1 && channels != 2) {
        return Err(FastKernelError::InvalidParameter);
    }
    let expected_out = sample_count
        .checked_mul(channels)
        .ok_or(FastKernelError::InvalidDimensions)?;
    if out.len() != expected_out || state.len() != FOLEY_STATE_LEN {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if !stroke_speed.is_finite()
        || stroke_speed < 0.0
        || !pressure.is_finite()
        || !(0.0..=1.0).contains(&pressure)
        || !tilt_rad.is_finite()
        || !(0.0..=MAX_TILT_RAD).contains(&tilt_rad)
        || !substrate_roughness.is_finite()
        || !(0.0..=1.0).contains(&substrate_roughness)
        || !sample_rate.is_finite()
        || !(MIN_SAMPLE_RATE..=MAX_SAMPLE_RATE).contains(&sample_rate)
    {
        return Err(FastKernelError::InvalidParameter);
    }
    for &s in state.iter() {
        if !s.is_finite() {
            return Err(FastKernelError::InvalidParameter);
        }
    }
    if state[6] < 0.0 || state[6] > 65_535.0 || state[7] < 0.0 || state[7] > 65_535.0 {
        return Err(FastKernelError::InvalidParameter);
    }

    let speed_norm = clamp01(stroke_speed / (1.0 + stroke_speed));
    let tilt_norm = clamp01(tilt_rad / HALF_PI_F32);

    // Stage 1: Bandpass Biquad (펜촉 스크래치 포먼트)
    let fc_bp = clamp_f32(
        (900.0 + 2_800.0 * speed_norm + 1_100.0 * substrate_roughness) * (1.0 - 0.35 * tilt_norm),
        80.0,
        0.45 * sample_rate,
    );
    let q_bp = clamp_f32(
        1.2 + 2.8 * (1.0 - tilt_norm) + 1.4 * substrate_roughness,
        0.5,
        8.0,
    );
    let (sin_bp, cos_bp) = sin_cos_f32(TWO_PI_F32 * fc_bp / sample_rate);
    let alpha_bp = sin_bp / (2.0 * q_bp);
    let inv_a0_bp = 1.0 / (1.0 + alpha_bp);
    let bp_b0 = alpha_bp * inv_a0_bp;
    let bp_b2 = -alpha_bp * inv_a0_bp;
    let bp_a1 = (-2.0 * cos_bp) * inv_a0_bp;
    let bp_a2 = (1.0 - alpha_bp) * inv_a0_bp;

    // Stage 2: Lowshelf Biquad (화판·종이 몸통 공명, S = 1.0 RBJ Audio EQ Cookbook)
    let fc_ls = clamp_f32(
        260.0 + 240.0 * pressure + 120.0 * substrate_roughness,
        60.0,
        0.40 * sample_rate,
    );
    let amp_ls = 1.0 + 0.65 * pressure + 0.45 * tilt_norm;
    let sqrt_a = sqrt_f32(amp_ls);
    let (sin_ls, cos_ls) = sin_cos_f32(TWO_PI_F32 * fc_ls / sample_rate);
    let alpha_ls = sin_ls * FRAC_1_SQRT_2_F32;
    let two_sqrt_a_alpha = 2.0 * sqrt_a * alpha_ls;
    let ap1 = amp_ls + 1.0;
    let am1 = amp_ls - 1.0;
    let inv_a0_ls = 1.0 / (ap1 + am1 * cos_ls + two_sqrt_a_alpha);
    let ls_b0 = (amp_ls * (ap1 - am1 * cos_ls + two_sqrt_a_alpha)) * inv_a0_ls;
    let ls_b1 = (2.0 * amp_ls * (am1 - ap1 * cos_ls)) * inv_a0_ls;
    let ls_b2 = (amp_ls * (ap1 - am1 * cos_ls - two_sqrt_a_alpha)) * inv_a0_ls;
    let ls_a1 = (-2.0 * (am1 + ap1 * cos_ls)) * inv_a0_ls;
    let ls_a2 = (ap1 + am1 * cos_ls - two_sqrt_a_alpha) * inv_a0_ls;

    // 지속 상태 복원
    let mut bp_z1 = clamp_f32(state[0], -16.0, 16.0);
    let mut bp_z2 = clamp_f32(state[1], -16.0, 16.0);
    let mut ls_z1 = clamp_f32(state[2], -16.0, 16.0);
    let mut ls_z2 = clamp_f32(state[3], -16.0, 16.0);
    let mut env_gain = clamp01(state[4]);
    let mut grain_phase = if state[5] >= 0.0 && state[5] < 1.0 {
        state[5]
    } else {
        0.0
    };

    let seed_lo = (state[6] as u32) & 0xFFFF;
    let seed_hi = (state[7] as u32) & 0xFFFF;
    let mut seed = (seed_hi << 16) | seed_lo;
    if seed == 0 {
        seed = FOLEY_DEFAULT_SEED;
    }

    let target_gain = clamp01(
        pressure * (0.15 + 0.85 * speed_norm) * (0.45 + 0.55 * substrate_roughness),
    );
    let smooth_coeff = 1.0 - exp_neg_f32(1.0 / (0.004 * sample_rate));
    let grain_rate_hz = 16.0 + 95.0 * speed_norm * (0.4 + 0.6 * substrate_roughness);
    let grain_step = grain_rate_hz / sample_rate;
    let grit_threshold = (substrate_roughness * 18.0) as u32;
    let stereo_pan = (tilt_norm - 0.5) * 0.35;
    let left_gain = 1.0 - stereo_pan;
    let right_gain = 1.0 + stereo_pan;

    for i in 0..sample_count {
        env_gain += (target_gain - env_gain) * smooth_coeff;

        seed ^= seed << 13;
        seed ^= seed >> 17;
        seed ^= seed << 5;

        let white = ((seed >> 8) as f32) * (1.0 / 8_388_608.0) - 1.0;
        grain_phase += grain_step;
        if grain_phase >= 1.0 {
            grain_phase -= 1.0;
        }
        let tri = if grain_phase < 0.5 {
            grain_phase * 2.0
        } else {
            (1.0 - grain_phase) * 2.0
        };
        let grain_mod = 1.0 - substrate_roughness * 0.45 * tri;
        let grit = if (seed & 0xFF) < grit_threshold {
            white * 0.65
        } else {
            0.0
        };
        let x = (white * grain_mod + grit) * env_gain;

        // Stage 1 Bandpass (Transposed Direct Form II)
        let y1 = bp_b0 * x + bp_z1;
        bp_z1 = flush_denormal(-bp_a1 * y1 + bp_z2);
        bp_z2 = flush_denormal(bp_b2 * x - bp_a2 * y1);

        // Stage 2 Lowshelf (Transposed Direct Form II)
        let y2 = ls_b0 * y1 + ls_z1;
        ls_z1 = flush_denormal(ls_b1 * y1 - ls_a1 * y2 + ls_z2);
        ls_z2 = flush_denormal(ls_b2 * y1 - ls_a2 * y2);

        if channels == 1 {
            out[i] = clamp_f32(y2, -1.0, 1.0);
        } else {
            let base = i * 2;
            out[base] = clamp_f32(y2 * left_gain, -1.0, 1.0);
            out[base + 1] = clamp_f32(y2 * right_gain, -1.0, 1.0);
        }
    }

    state[0] = clamp_f32(bp_z1, -16.0, 16.0);
    state[1] = clamp_f32(bp_z2, -16.0, 16.0);
    state[2] = clamp_f32(ls_z1, -16.0, 16.0);
    state[3] = clamp_f32(ls_z2, -16.0, 16.0);
    state[4] = clamp01(env_gain);
    state[5] = if grain_phase >= 0.0 && grain_phase < 1.0 {
        grain_phase
    } else {
        0.0
    };
    state[6] = (seed & 0xFFFF) as f32;
    state[7] = ((seed >> 16) & 0xFFFF) as f32;

    Ok(sample_count)
}
