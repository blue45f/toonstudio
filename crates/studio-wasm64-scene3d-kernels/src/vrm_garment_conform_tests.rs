//! `vrm_garment_conform.rs` 단위 테스트.

use super::*;
use crate::vrm_garment_spatial_hash::exp_nonpos_f64;
use alloc::vec;

fn next_f32(seed: &mut u32, lo: f32, hi: f32) -> f32 {
    let mut x = *seed;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    *seed = x;
    (f64::from(lo) + (f64::from(x) / f64::from(u32::MAX)) * f64::from(hi - lo)) as f32
}

fn brute_force_pushout(
    garment: &[f32],
    body_pos: &[f32],
    body_nrm: &[f32],
    opts: &VrmGarmentPushoutOptions,
) -> (Vec<f32>, VrmGarmentPushoutSummary) {
    let mut out = garment.to_vec();
    let (b_cnt, g_cnt) = (body_pos.len() / 3, out.len() / 3);
    let clearance_m = (opts.min_clearance_mm * MM_TO_M).max(MIN_CLEARANCE_M);
    let max_r_sq = opts
        .collision_search_radius_m
        .max(MIN_PUSHOUT_RADIUS_M)
        .powi(2);
    let eval = |buf: &[f32], g3: usize| -> Option<(f64, [f64; 3])> {
        let (gx, gy, gz) = (
            f64::from(buf[g3]),
            f64::from(buf[g3 + 1]),
            f64::from(buf[g3 + 2]),
        );
        let (mut best_d, mut best_b3) = (max_r_sq, None);
        for b in 0..b_cnt {
            let b3 = b * 3;
            let (dx, dy, dz) = (
                gx - f64::from(body_pos[b3]),
                gy - f64::from(body_pos[b3 + 1]),
                gz - f64::from(body_pos[b3 + 2]),
            );
            let d_sq = dx * dx + dy * dy + dz * dz;
            if d_sq < best_d {
                best_d = d_sq;
                best_b3 = Some(b3);
            }
        }
        let b3 = best_b3?;
        let (nx, ny, nz) = (
            f64::from(body_nrm[b3]),
            f64::from(body_nrm[b3 + 1]),
            f64::from(body_nrm[b3 + 2]),
        );
        let n_len = (nx * nx + ny * ny + nz * nz).sqrt();
        if !n_len.is_finite() || n_len <= MIN_NORMAL_LEN {
            return None;
        }
        let u = [nx / n_len, ny / n_len, nz / n_len];
        let sd = (gx - f64::from(body_pos[b3])) * u[0]
            + (gy - f64::from(body_pos[b3 + 1])) * u[1]
            + (gz - f64::from(body_pos[b3 + 2])) * u[2];
        sd.is_finite().then_some((sd, u))
    };
    let (mut initial, mut max_push) = (0u32, 0.0_f64);
    for iter in 0..opts.pushout_iterations.clamp(1, 6) {
        for g in 0..g_cnt {
            let g3 = g * 3;
            let Some((sd, u)) = eval(&out, g3) else {
                continue;
            };
            if sd < clearance_m {
                if iter == 0 {
                    initial += 1;
                }
                let push = clearance_m - sd;
                for k in 0..3 {
                    out[g3 + k] = (f64::from(out[g3 + k]) + u[k] * push) as f32;
                }
                max_push = max_push.max(push);
            }
        }
    }
    let mut remaining = 0u32;
    for g in 0..g_cnt {
        if let Some((sd, _)) = eval(&out, g * 3) {
            if sd < clearance_m - REMAINING_PENETRATION_EPS_M {
                remaining += 1;
            }
        }
    }
    (
        out,
        VrmGarmentPushoutSummary {
            initial_penetration_count: initial,
            remaining_penetration_count: remaining,
            max_pushout_mm: max_push / MM_TO_M,
        },
    )
}

fn brute_force_trim(body_pos: &[f32], body_nrm: &[f32], garment: &[f32], radius_m: f64) -> Vec<u8> {
    let mut flags = vec![0u8; body_pos.len() / 3];
    let r_sq = radius_m.max(MIN_TRIM_RADIUS_M).powi(2);
    let g_cnt = garment.len() / 3;
    for (b, flag) in flags.iter_mut().enumerate() {
        let b3 = b * 3;
        let (bx, by, bz) = (
            f64::from(body_pos[b3]),
            f64::from(body_pos[b3 + 1]),
            f64::from(body_pos[b3 + 2]),
        );
        let (nx, ny, nz) = (
            f64::from(body_nrm[b3]),
            f64::from(body_nrm[b3 + 1]),
            f64::from(body_nrm[b3 + 2]),
        );
        for g in 0..g_cnt {
            let g3 = g * 3;
            let (dx, dy, dz) = (
                f64::from(garment[g3]) - bx,
                f64::from(garment[g3 + 1]) - by,
                f64::from(garment[g3 + 2]) - bz,
            );
            if dx * dx + dy * dy + dz * dz <= r_sq
                && dx * nx + dy * ny + dz * nz >= TRIM_NORMAL_DOT_EPS
            {
                *flag = 1;
                break;
            }
        }
    }
    flags
}

#[test]
fn exp_nonpos_and_offsets_and_conform_match_reference_within_1_ulp() {
    for i in 0..=4000 {
        let x = -(i as f64) * 0.015;
        let (got, want) = (exp_nonpos_f64(x), x.exp());
        let rel = if want > 0.0 {
            (got - want).abs() / want
        } else {
            (got - want).abs()
        };
        assert!(rel < 1e-13, "x={x}, rel={rel}");
    }
    let mut seen = [false; 27];
    for &(ox, oy, oz) in &NEIGHBOR_OFFSETS_27 {
        let idx = ((i32::from(ox) + 1) * 9 + (i32::from(oy) + 1) * 3 + (i32::from(oz) + 1)) as usize;
        assert!(!seen[idx]);
        seen[idx] = true;
    }
    let mut seed = 0x5EED_1234_u32;
    let count = 512;
    let mut pos = Vec::with_capacity(count * 3);
    for _ in 0..count {
        pos.extend_from_slice(&[
            next_f32(&mut seed, -0.4, 0.4),
            next_f32(&mut seed, -0.1, 2.0),
            next_f32(&mut seed, -0.3, 0.3),
        ]);
    }
    let prof = VrmBodyZoneFitProfile {
        height_scale: 1.18,
        shoulder_width_scale: 1.27,
        chest_depth_scale: 0.88,
        waist_width_scale: 0.81,
        hip_width_scale: 1.14,
        reference_height_m: 1.65,
    };
    let mut out = vec![0.0_f32; pos.len()];
    assert_eq!(
        conform_vrm_garment_to_body_f32(&pos, &prof, &mut out).unwrap(),
        count
    );
    for v in 0..count {
        let b = v * 3;
        let (x, y, z) = (
            f64::from(pos[b]),
            f64::from(pos[b + 1]),
            f64::from(pos[b + 2]),
        );
        let ny = (y / 1.65).clamp(0.0, 1.0);
        let w_sh = (-0.5 * ((ny - 0.81) / 0.1).powi(2)).exp();
        let w_ch = (-0.5 * ((ny - 0.72) / 0.1).powi(2)).exp();
        let w_wa = (-0.5 * ((ny - 0.61) / 0.08).powi(2)).exp();
        let w_hi = (-0.5 * ((ny - 0.51) / 0.1).powi(2)).exp();
        let sx = 1.0 + 0.27 * w_sh - 0.19 * w_wa + 0.14 * w_hi;
        let sz = 1.0 - 0.12 * w_ch - 0.19 * w_wa * 0.7 + 0.14 * w_hi * 0.8;
        for (k, exp_v) in [(x * sx) as f32, (y * 1.18) as f32, (z * sz) as f32]
            .into_iter()
            .enumerate()
        {
            assert!(out[b + k].to_bits().abs_diff(exp_v.to_bits()) <= 1);
        }
    }
}

#[test]
fn pushout_and_trim_match_brute_force_on_random_and_adversarial_meshes() {
    let mut seed = 0xC0FF_EE42_u32;
    let (mut body_pos, mut body_nrm, mut garment_pos) = (Vec::new(), Vec::new(), Vec::new());
    for i in 0..360 {
        let (sa, ca) =
            crate::sin_cos_f64(f64::from(next_f32(&mut seed, 0.0, core::f32::consts::TAU)));
        let r = f64::from(0.14 + next_f32(&mut seed, -0.02, 0.02));
        body_pos.extend_from_slice(&[
            (r * ca) as f32,
            next_f32(&mut seed, 0.4, 1.5),
            (r * sa) as f32,
        ]);
        if i % 29 == 0 {
            body_nrm.extend_from_slice(&[0.0, 0.0, 0.0]);
        } else {
            body_nrm.extend_from_slice(&[ca as f32, next_f32(&mut seed, -0.15, 0.15), sa as f32]);
        }
    }
    // 동거리 타이브레이크 + 극단 좌표 + 비유한 좌표
    body_pos.extend_from_slice(&[
        0.0,
        1.0,
        0.0,
        0.0,
        1.0,
        0.0,
        1e20,
        1e20,
        1e20,
        f32::NAN,
        1.0,
        0.0,
        f32::INFINITY,
        1.0,
        0.0,
    ]);
    body_nrm.extend_from_slice(&[
        0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0,
    ]);
    for _ in 0..280 {
        let (sa, ca) =
            crate::sin_cos_f64(f64::from(next_f32(&mut seed, 0.0, core::f32::consts::TAU)));
        let r = f64::from(0.132 + next_f32(&mut seed, -0.025, 0.025));
        garment_pos.extend_from_slice(&[
            (r * ca) as f32,
            next_f32(&mut seed, 0.35, 1.55),
            (r * sa) as f32,
        ]);
    }
    garment_pos.extend_from_slice(&[
        0.0,
        1.0,
        -0.004,
        0.0,
        1.0,
        0.12,
        1e20,
        1e20,
        1e20,
        f32::NAN,
        0.0,
        0.0,
    ]);

    let opts = VrmGarmentPushoutOptions {
        min_clearance_mm: 3.5,
        pushout_iterations: 3,
        collision_search_radius_m: 0.12,
    };
    let (ref_pos, ref_sum) = brute_force_pushout(&garment_pos, &body_pos, &body_nrm, &opts);
    let mut got_pos = vec![0.0_f32; garment_pos.len()];
    let got_sum = resolve_vrm_garment_skin_pushout_f32(
        &garment_pos,
        &body_pos,
        &body_nrm,
        &opts,
        &mut got_pos,
    )
    .unwrap();
    assert_eq!(
        got_sum.initial_penetration_count,
        ref_sum.initial_penetration_count
    );
    assert_eq!(
        got_sum.remaining_penetration_count,
        ref_sum.remaining_penetration_count
    );
    assert!((got_sum.max_pushout_mm - ref_sum.max_pushout_mm).abs() <= 1e-12);
    for i in 0..ref_pos.len() {
        if ref_pos[i].is_nan() {
            assert!(got_pos[i].is_nan());
        } else {
            assert_eq!(
                got_pos[i].to_bits(),
                ref_pos[i].to_bits(),
                "pos mismatch at {i}"
            );
        }
    }

    let ref_mask = brute_force_trim(&body_pos, &body_nrm, &garment_pos, 0.05);
    let mut got_mask = vec![0u8; body_pos.len() / 3];
    let hidden =
        build_vrm_undermesh_trim_mask_u8(&body_pos, &body_nrm, &garment_pos, 0.05, &mut got_mask)
            .unwrap();
    assert_eq!(got_mask, ref_mask);
    assert_eq!(hidden, ref_mask.iter().filter(|&&f| f == 1).count());
}

#[test]
fn empty_and_invalid_inputs_are_handled_safely() {
    let (mut empty_f32, mut empty_u8) = ([0.0_f32; 0], [0u8; 0]);
    let prof = VrmBodyZoneFitProfile {
        height_scale: 1.0,
        shoulder_width_scale: 1.0,
        chest_depth_scale: 1.0,
        waist_width_scale: 1.0,
        hip_width_scale: 1.0,
        reference_height_m: 1.7,
    };
    let opts = VrmGarmentPushoutOptions {
        min_clearance_mm: 3.5,
        pushout_iterations: 2,
        collision_search_radius_m: 0.12,
    };
    assert_eq!(
        conform_vrm_garment_to_body_f32(&[], &prof, &mut empty_f32).unwrap(),
        0
    );
    assert_eq!(
        resolve_vrm_garment_skin_pushout_f32(&[], &[], &[], &opts, &mut empty_f32)
            .unwrap()
            .initial_penetration_count,
        0
    );
    assert_eq!(
        build_vrm_undermesh_trim_mask_u8(&[], &[], &[], 0.045, &mut empty_u8).unwrap(),
        0
    );
    assert_eq!(
        conform_vrm_garment_to_body_f32(
            &[],
            &VrmBodyZoneFitProfile {
                height_scale: f64::NAN,
                ..prof
            },
            &mut empty_f32
        ),
        Err(Scene3dKernelError::InvalidParameter)
    );
    assert_eq!(
        resolve_vrm_garment_skin_pushout_f32(
            &[],
            &[],
            &[],
            &VrmGarmentPushoutOptions {
                collision_search_radius_m: f64::INFINITY,
                ..opts
            },
            &mut empty_f32
        ),
        Err(Scene3dKernelError::InvalidParameter)
    );
    assert_eq!(
        build_vrm_undermesh_trim_mask_u8(&[], &[], &[], f64::NAN, &mut empty_u8),
        Err(Scene3dKernelError::InvalidParameter)
    );
}
