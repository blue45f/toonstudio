use super::*;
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

    let target_gain =
        clamp01(pressure * (0.15 + 0.85 * speed_norm) * (0.45 + 0.55 * substrate_roughness));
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
    state[5] = if (0.0..1.0).contains(&grain_phase) {
        grain_phase
    } else {
        0.0
    };
    state[6] = (seed & 0xFFFF) as f32;
    state[7] = ((seed >> 16) & 0xFFFF) as f32;

    Ok(sample_count)
}
