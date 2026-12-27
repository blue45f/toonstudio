//! 드로잉 핫패스 커널(`luminous_ribbon`, `media_dab_modulation`, `oil_bristle_banding`)
//! SIMD128(`wasm32`/`wasm64` `+simd128`) 4-레인 가속 백엔드 및 하드웨어 `sqrt_f32` 헬퍼.
//!
//! - 스칼라 기준 구현과 IEEE-754 `f32x4` 동등성(bit-exact / 0-diff)을 유지한다.
//! - 비-WASM 타깃 또는 `+simd128` 비활성 빌드에서는 호출자 측 스칼라 폴백을 사용한다.

#![allow(unsafe_code)]

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
pub(crate) mod wasm_simd {
    #[cfg(target_arch = "wasm32")]
    use core::arch::wasm32::*;
    #[cfg(target_arch = "wasm64")]
    use core::arch::wasm64::*;

    /// 단일 `f32.sqrt` 하드웨어 명령 래퍼 (`extended_kernels::sqrt_f32`의 5회 `f64` 나눗셈 대체).
    #[inline(always)]
    pub(crate) fn hw_sqrt_f32(x: f32) -> f32 {
        if !x.is_finite() || x <= 0.0 {
            return 0.0;
        }
        f32x4_extract_lane::<0>(f32x4_sqrt(f32x4_splat(x)))
    }

    #[inline(always)]
    fn clamp_f32x4(x: v128, lo: v128, hi: v128) -> v128 {
        f32x4_min(f32x4_max(x, lo), hi)
    }

    #[inline(always)]
    fn floor_i32x4(x: v128) -> v128 {
        let i = i32x4_trunc_sat_f32x4(x);
        let fi = f32x4_convert_i32x4(i);
        let gt = f32x4_gt(fi, x);
        i32x4_add(i, gt) // `gt` 레인은 true 시 -1 (0xFFFF_FFFF)
    }

    #[inline(always)]
    fn smoothstep_f32x4(edge0: v128, edge1: v128, x: v128) -> v128 {
        let zero = f32x4_splat(0.0);
        let one = f32x4_splat(1.0);
        let two = f32x4_splat(2.0);
        let three = f32x4_splat(3.0);
        let denom = f32x4_sub(edge1, edge0);
        let nz = f32x4_ne(denom, zero);
        let raw = f32x4_div(f32x4_sub(x, edge0), v128_bitselect(denom, one, nz));
        let t = clamp_f32x4(v128_bitselect(raw, zero, nz), zero, one);
        f32x4_mul(f32x4_mul(t, t), f32x4_sub(three, f32x4_mul(two, t)))
    }

    #[inline(always)]
    fn mix_f32x4(a: v128, b: v128, t: v128) -> v128 {
        f32x4_add(a, f32x4_mul(f32x4_sub(b, a), t))
    }

    #[inline(always)]
    fn hash2_u32x4(ix: v128, iy: v128, seed: v128) -> v128 {
        let mut h = v128_xor(
            v128_xor(seed, i32x4_mul(ix, u32x4_splat(0x9e37_79b1))),
            i32x4_mul(iy, u32x4_splat(0x85eb_ca77)),
        );
        h = v128_xor(h, u32x4_shr(h, 16));
        h = i32x4_mul(h, u32x4_splat(0x7feb_352d));
        h = v128_xor(h, u32x4_shr(h, 15));
        h = i32x4_mul(h, u32x4_splat(0x846c_a68b));
        h = v128_xor(h, u32x4_shr(h, 16));
        f32x4_mul(
            f32x4_convert_u32x4(h),
            f32x4_splat(1.0_f32 / 4_294_967_296.0_f32),
        )
    }

    #[inline(always)]
    fn value_noise_2d_f32x4(x: v128, y: v128, seed: v128) -> v128 {
        let one_i = i32x4_splat(1);
        let two = f32x4_splat(2.0);
        let three = f32x4_splat(3.0);
        let ix = floor_i32x4(x);
        let iy = floor_i32x4(y);
        let fx = f32x4_sub(x, f32x4_convert_i32x4(ix));
        let fy = f32x4_sub(y, f32x4_convert_i32x4(iy));
        let ux = f32x4_mul(f32x4_mul(fx, fx), f32x4_sub(three, f32x4_mul(two, fx)));
        let uy = f32x4_mul(f32x4_mul(fy, fy), f32x4_sub(three, f32x4_mul(two, fy)));
        let ix1 = i32x4_add(ix, one_i);
        let iy1 = i32x4_add(iy, one_i);
        let a = hash2_u32x4(ix, iy, seed);
        let b = hash2_u32x4(ix1, iy, seed);
        let c = hash2_u32x4(ix, iy1, seed);
        let d = hash2_u32x4(ix1, iy1, seed);
        let ab = f32x4_sub(b, a);
        let ca = f32x4_sub(c, a);
        let t = f32x4_add(f32x4_sub(f32x4_sub(a, b), c), d);
        f32x4_add(
            f32x4_add(a, f32x4_mul(ab, ux)),
            f32x4_mul(f32x4_add(ca, f32x4_mul(t, ux)), uy),
        )
    }

    #[inline(always)]
    fn fbm_2d_f32x4(x: v128, y: v128, seed: u32) -> v128 {
        let s0 = u32x4_splat(seed);
        let s1 = u32x4_splat(seed ^ 0x517c_c1b7);
        let s2 = u32x4_splat(seed ^ 0x27d4_eb2f);
        let n0 = value_noise_2d_f32x4(x, y, s0);
        let n1 = value_noise_2d_f32x4(
            f32x4_add(f32x4_mul(x, f32x4_splat(2.07)), f32x4_splat(13.1)),
            f32x4_add(f32x4_mul(y, f32x4_splat(2.07)), f32x4_splat(7.7)),
            s1,
        );
        let n2 = value_noise_2d_f32x4(
            f32x4_sub(f32x4_mul(x, f32x4_splat(4.19)), f32x4_splat(5.3)),
            f32x4_add(f32x4_mul(y, f32x4_splat(4.19)), f32x4_splat(19.4)),
            s2,
        );
        f32x4_add(
            f32x4_add(
                f32x4_mul(n0, f32x4_splat(0.56)),
                f32x4_mul(n1, f32x4_splat(0.30)),
            ),
            f32x4_mul(n2, f32x4_splat(0.14)),
        )
    }

    /// 4-wide `oil_wet_into_wet_envelope_f32` SIMD128 커널.
    #[inline]
    pub(crate) fn oil_wet_into_wet_envelope_simd(
        loads: &[f32],
        pressures: &[f32],
        w: f32,
        out_deposit: &mut [f32],
        out_pickup: &mut [f32],
    ) {
        let n = loads.len();
        let vec_len = n & !3usize;
        let zero = f32x4_splat(0.0);
        let one = f32x4_splat(1.0);
        let inv_max = f32x4_splat(1.0 / crate::OIL_FIXED_MAX_LOAD);
        let dep_base = f32x4_splat(0.45);
        let dep_p = f32x4_splat(0.55);
        let dep_w = f32x4_splat(1.0 - 0.25 * w);
        let pick_w = f32x4_splat(w);
        let pick_base = f32x4_splat(0.35);
        let pick_p = f32x4_splat(0.65);
        let half = f32x4_splat(0.50);

        let l_ptr = loads.as_ptr();
        let p_ptr = pressures.as_ptr();
        let d_ptr = out_deposit.as_mut_ptr();
        let k_ptr = out_pickup.as_mut_ptr();

        let mut i = 0usize;
        while i < vec_len {
            // SAFETY: `i + 4 <= vec_len <= n`이며 `v128_load`/`v128_store`는 비정렬 접근을 지원한다.
            unsafe {
                let lv = clamp_f32x4(
                    f32x4_mul(v128_load(l_ptr.add(i).cast::<v128>()), inv_max),
                    zero,
                    one,
                );
                let pv = clamp_f32x4(v128_load(p_ptr.add(i).cast::<v128>()), zero, one);
                let dep = clamp_f32x4(
                    f32x4_mul(
                        f32x4_mul(lv, f32x4_add(dep_base, f32x4_mul(dep_p, pv))),
                        dep_w,
                    ),
                    zero,
                    one,
                );
                let pick = clamp_f32x4(
                    f32x4_mul(
                        f32x4_mul(pick_w, f32x4_add(pick_base, f32x4_mul(pick_p, pv))),
                        f32x4_sub(one, f32x4_mul(half, lv)),
                    ),
                    zero,
                    one,
                );
                v128_store(d_ptr.add(i).cast::<v128>(), dep);
                v128_store(k_ptr.add(i).cast::<v128>(), pick);
            }
            i += 4;
        }
        while i < n {
            let load = (loads[i] / crate::OIL_FIXED_MAX_LOAD).clamp(0.0, 1.0);
            let p = pressures[i].clamp(0.0, 1.0);
            out_deposit[i] = (load * (0.45 + 0.55 * p) * (1.0 - 0.25 * w)).clamp(0.0, 1.0);
            out_pickup[i] = (w * (0.35 + 0.65 * p) * (1.0 - 0.50 * load)).clamp(0.0, 1.0);
            i += 1;
        }
    }

    /// 각도(`sin`/`cos`)가 필요 없는 미디어 모드(`1`, `3`, `6`)의 4-wide SIMD128 배치 평가.
    #[inline]
    pub(crate) fn media_dab_modulate_batch_simd_no_trig(
        mode: u32,
        seed: u32,
        paper_tooth_threshold: f32,
        wet_edge_strength: f32,
        pressure: f32,
        inputs_5f32: &[f32],
        out_2f32: &mut [f32],
    ) -> bool {
        if !matches!(mode, 1 | 3 | 6) {
            return false;
        }
        let count = inputs_5f32.len() / crate::MEDIA_DAB_INPUT_STRIDE_F32;
        let vec_len = count & !3usize;
        let zero = f32x4_splat(0.0);
        let one = f32x4_splat(1.0);
        let p = pressure.clamp(0.05, 1.0);
        let wet_str = f32x4_splat(wet_edge_strength.clamp(0.0, 1.5));
        let seed_v = u32x4_splat(seed);
        let seed_warp = u32x4_splat(seed ^ 0x9e37_79b1);
        let thr3 = (paper_tooth_threshold * (1.12 - p * 0.76)).clamp(0.10, 0.88);
        let thr3_lo = f32x4_splat(thr3 - 0.24);
        let thr3_hi = f32x4_splat(thr3 + 0.20);

        let mut i = 0usize;
        while i < vec_len {
            let s = i * 5;
            let dx = f32x4(
                inputs_5f32[s],
                inputs_5f32[s + 5],
                inputs_5f32[s + 10],
                inputs_5f32[s + 15],
            );
            let dy = f32x4(
                inputs_5f32[s + 1],
                inputs_5f32[s + 6],
                inputs_5f32[s + 11],
                inputs_5f32[s + 16],
            );
            let (cov, tint) = match mode {
                1 => {
                    let lx = f32x4(
                        inputs_5f32[s + 2],
                        inputs_5f32[s + 7],
                        inputs_5f32[s + 12],
                        inputs_5f32[s + 17],
                    );
                    let ly = f32x4(
                        inputs_5f32[s + 3],
                        inputs_5f32[s + 8],
                        inputs_5f32[s + 13],
                        inputs_5f32[s + 18],
                    );
                    let dist = f32x4_sqrt(f32x4_add(f32x4_mul(lx, lx), f32x4_mul(ly, ly)));
                    let tooth = fbm_2d_f32x4(
                        f32x4_mul(dx, f32x4_splat(0.24)),
                        f32x4_mul(dy, f32x4_splat(0.24)),
                        seed,
                    );
                    let warp = f32x4_mul(
                        f32x4_sub(
                            value_noise_2d_f32x4(
                                f32x4_mul(dx, f32x4_splat(0.16)),
                                f32x4_mul(dy, f32x4_splat(0.16)),
                                seed_warp,
                            ),
                            f32x4_splat(0.5),
                        ),
                        f32x4_splat(0.16),
                    );
                    let wd = clamp_f32x4(f32x4_add(dist, warp), zero, one);
                    let rim_lo = smoothstep_f32x4(f32x4_splat(0.54), f32x4_splat(0.92), wd);
                    let rim_hi =
                        f32x4_sub(one, smoothstep_f32x4(f32x4_splat(0.92), one, wd));
                    let wet_rim = f32x4_mul(rim_lo, rim_hi);
                    let cov = f32x4_mul(
                        mix_f32x4(f32x4_splat(0.72), f32x4_splat(1.18), f32x4_sub(one, tooth)),
                        f32x4_add(one, f32x4_mul(f32x4_mul(wet_str, f32x4_splat(0.78)), wet_rim)),
                    );
                    let tint = f32x4_mul(
                        mix_f32x4(one, f32x4_splat(0.80), f32x4_mul(wet_rim, wet_str)),
                        mix_f32x4(f32x4_splat(0.94), f32x4_splat(1.04), tooth),
                    );
                    (cov, tint)
                }
                3 => {
                    let tooth = fbm_2d_f32x4(
                        f32x4_mul(dx, f32x4_splat(0.32)),
                        f32x4_mul(dy, f32x4_splat(0.44)),
                        seed,
                    );
                    (
                        smoothstep_f32x4(thr3_lo, thr3_hi, tooth),
                        mix_f32x4(f32x4_splat(0.92), f32x4_splat(1.04), tooth),
                    )
                }
                _ => {
                    let dither = f32x4_mul(
                        f32x4_sub(hash2_u32x4(floor_i32x4(dx), floor_i32x4(dy), seed_v), f32x4_splat(0.5)),
                        f32x4_splat(0.08),
                    );
                    (
                        clamp_f32x4(f32x4_add(one, dither), zero, one),
                        f32x4_add(one, f32x4_mul(dither, f32x4_splat(0.25))),
                    )
                }
            };
            let d = i * 2;
            out_2f32[d] = f32x4_extract_lane::<0>(cov);
            out_2f32[d + 1] = f32x4_extract_lane::<0>(tint);
            out_2f32[d + 2] = f32x4_extract_lane::<1>(cov);
            out_2f32[d + 3] = f32x4_extract_lane::<1>(tint);
            out_2f32[d + 4] = f32x4_extract_lane::<2>(cov);
            out_2f32[d + 5] = f32x4_extract_lane::<2>(tint);
            out_2f32[d + 6] = f32x4_extract_lane::<3>(cov);
            out_2f32[d + 7] = f32x4_extract_lane::<3>(tint);
            i += 4;
        }
        while i < count {
            let s = i * 5;
            let m = crate::media_dab_modulate_sample(
                mode,
                seed,
                inputs_5f32[s],
                inputs_5f32[s + 1],
                inputs_5f32[s + 2],
                inputs_5f32[s + 3],
                inputs_5f32[s + 4],
                paper_tooth_threshold,
                0.0,
                wet_edge_strength,
                0.0,
                pressure,
            );
            let d = i * 2;
            out_2f32[d] = m.coverage_mul;
            out_2f32[d + 1] = m.tint_mul;
            i += 1;
        }
        true
    }

    const LUMINOUS_SIMD_MAX_SCALED: f32 = 2_147_483_520.0;

    #[inline(always)]
    fn quantize_luminous_f32x4(v: v128) -> v128 {
        let scale = f32x4_splat(crate::LUMINOUS_QUANTIZE_SCALE);
        let zero = f32x4_splat(0.0);
        let half = f32x4_splat(0.5);
        let neg_half = f32x4_splat(-0.5);
        let one = f32x4_splat(1.0);
        let neg_one = f32x4_splat(-1.0);
        let abs_v = f32x4_abs(v);
        let finite = f32x4_lt(abs_v, f32x4_splat(f32::INFINITY));
        let scaled = f32x4_mul(v, scale);
        // `i32x4_trunc_sat_f32x4` 포화 경계(|scaled| < 2^31) 내에서는 스칼라 `i64` 캐스팅과 일치
        let in_i32 = f32x4_lt(f32x4_abs(scaled), f32x4_splat(LUMINOUS_SIMD_MAX_SCALED));
        let trunc = f32x4_convert_i32x4(i32x4_trunc_sat_f32x4(scaled));
        let frac = f32x4_sub(scaled, trunc);
        let up = v128_and(one, f32x4_ge(frac, half));
        let dn = v128_and(neg_one, f32x4_lt(frac, neg_half));
        let rounded = f32x4_add(trunc, f32x4_add(up, dn));
        let result = f32x4_div(rounded, scale);
        let ok_mask = v128_and(finite, in_i32);
        let safe = v128_bitselect(result, zero, ok_mask);
        // `-0.0` 제거 (`safe == 0.0` -> `+0.0`)
        v128_bitselect(zero, safe, f32x4_eq(safe, zero))
    }

    /// 4-섹션 동시 `luminous_extrude_sections_batch_f32` SIMD128 커널 (`f32x4_sqrt` + CCW 정규화).
    #[inline]
    pub(crate) fn luminous_extrude_sections_batch_simd(
        sections_6f32: &[f32],
        out_quads_8f32: &mut [f32],
    ) -> Result<usize, crate::FastKernelError> {
        let count = sections_6f32.len() / 6;
        let vec_len = count & !3usize;
        let eps = f32x4_splat(1e-6);
        let eps_sq = f32x4_splat(1e-12);
        let zero = f32x4_splat(0.0);
        let one = f32x4_splat(1.0);
        let inf = f32x4_splat(f32::INFINITY);
        let mut emitted = 0usize;
        let mut i = 0usize;

        while i < vec_len {
            let s = i * 6;
            let x0 = f32x4(
                sections_6f32[s],
                sections_6f32[s + 6],
                sections_6f32[s + 12],
                sections_6f32[s + 18],
            );
            let y0 = f32x4(
                sections_6f32[s + 1],
                sections_6f32[s + 7],
                sections_6f32[s + 13],
                sections_6f32[s + 19],
            );
            let r0 = f32x4(
                sections_6f32[s + 2],
                sections_6f32[s + 8],
                sections_6f32[s + 14],
                sections_6f32[s + 20],
            );
            let x1 = f32x4(
                sections_6f32[s + 3],
                sections_6f32[s + 9],
                sections_6f32[s + 15],
                sections_6f32[s + 21],
            );
            let y1 = f32x4(
                sections_6f32[s + 4],
                sections_6f32[s + 10],
                sections_6f32[s + 16],
                sections_6f32[s + 22],
            );
            let r1 = f32x4(
                sections_6f32[s + 5],
                sections_6f32[s + 11],
                sections_6f32[s + 17],
                sections_6f32[s + 23],
            );
            // 비유한 입력은 스칼라 경로로 위임해 동일한 `InvalidParameter` 반환 순서를 보존한다.
            let all_fin = v128_and(
                v128_and(
                    v128_and(f32x4_lt(f32x4_abs(x0), inf), f32x4_lt(f32x4_abs(y0), inf)),
                    v128_and(f32x4_lt(f32x4_abs(r0), inf), f32x4_lt(f32x4_abs(x1), inf)),
                ),
                v128_and(f32x4_lt(f32x4_abs(y1), inf), f32x4_lt(f32x4_abs(r1), inf)),
            );
            if !i32x4_all_true(all_fin) {
                break;
            }
            let dx = f32x4_sub(x1, x0);
            let dy = f32x4_sub(y1, y0);
            let len_sq = f32x4_add(f32x4_mul(dx, dx), f32x4_mul(dy, dy));
            let safe_r0 = f32x4_max(r0, zero);
            let safe_r1 = f32x4_max(r1, zero);
            let len_ok = f32x4_gt(len_sq, eps_sq);
            let rad_ok = v128_or(f32x4_gt(safe_r0, eps), f32x4_gt(safe_r1, eps));
            let valid_mask = i32x4_bitmask(v128_and(len_ok, rad_ok));
            if valid_mask != 0 {
                let safe_len_sq = v128_bitselect(len_sq, one, len_ok);
                let inv_len = f32x4_div(one, f32x4_sqrt(safe_len_sq));
                let nx = f32x4_mul(f32x4_neg(dy), inv_len);
                let ny = f32x4_mul(dx, inv_len);
                let nx0 = f32x4_mul(nx, safe_r0);
                let ny0 = f32x4_mul(ny, safe_r0);
                let nx1 = f32x4_mul(nx, safe_r1);
                let ny1 = f32x4_mul(ny, safe_r1);
                let scale = f32x4_splat(crate::LUMINOUS_QUANTIZE_SCALE);
                let limit = f32x4_splat(LUMINOUS_SIMD_MAX_SCALED);
                let vx0 = f32x4_add(x0, nx0);
                let vy0 = f32x4_add(y0, ny0);
                let vx1 = f32x4_add(x1, nx1);
                let vy1 = f32x4_add(y1, ny1);
                let vx2 = f32x4_sub(x1, nx1);
                let vy2 = f32x4_sub(y1, ny1);
                let vx3 = f32x4_sub(x0, nx0);
                let vy3 = f32x4_sub(y0, ny0);
                let in_range = |v: v128| f32x4_lt(f32x4_abs(f32x4_mul(v, scale)), limit);
                let all_in_range = v128_and(
                    v128_and(
                        v128_and(in_range(vx0), in_range(vy0)),
                        v128_and(in_range(vx1), in_range(vy1)),
                    ),
                    v128_and(
                        v128_and(in_range(vx2), in_range(vy2)),
                        v128_and(in_range(vx3), in_range(vy3)),
                    ),
                );
                let range_ok_mask = i32x4_bitmask(all_in_range);
                let qx0 = quantize_luminous_f32x4(vx0);
                let qy0 = quantize_luminous_f32x4(vy0);
                let qx1 = quantize_luminous_f32x4(vx1);
                let qy1 = quantize_luminous_f32x4(vy1);
                let qx2 = quantize_luminous_f32x4(vx2);
                let qy2 = quantize_luminous_f32x4(vy2);
                let qx3 = quantize_luminous_f32x4(vx3);
                let qy3 = quantize_luminous_f32x4(vy3);

                let mut xs0 = [0.0f32; 4];
                let mut ys0 = [0.0f32; 4];
                let mut xs1 = [0.0f32; 4];
                let mut ys1 = [0.0f32; 4];
                let mut xs2 = [0.0f32; 4];
                let mut ys2 = [0.0f32; 4];
                let mut xs3 = [0.0f32; 4];
                let mut ys3 = [0.0f32; 4];
                // SAFETY: 각 스택 배열은 16바이트 `v128` 저장 크기를 갖는다.
                unsafe {
                    v128_store(xs0.as_mut_ptr().cast::<v128>(), qx0);
                    v128_store(ys0.as_mut_ptr().cast::<v128>(), qy0);
                    v128_store(xs1.as_mut_ptr().cast::<v128>(), qx1);
                    v128_store(ys1.as_mut_ptr().cast::<v128>(), qy1);
                    v128_store(xs2.as_mut_ptr().cast::<v128>(), qx2);
                    v128_store(ys2.as_mut_ptr().cast::<v128>(), qy2);
                    v128_store(xs3.as_mut_ptr().cast::<v128>(), qx3);
                    v128_store(ys3.as_mut_ptr().cast::<v128>(), qy3);
                }
                for lane in 0..4 {
                    if (valid_mask & (1 << lane)) == 0 {
                        continue;
                    }
                    let dst = emitted * crate::LUMINOUS_QUAD_FLOATS;
                    // 양자화 전 8개 정점 좌표 중 하나라도 i32 SIMD 범위를 벗어나거나 비유한이면 스칼라 `i64` 경로로 위임한다.
                    if (range_ok_mask & (1 << lane)) == 0 {
                        let mut tmp = [0.0f32; crate::LUMINOUS_QUAD_FLOATS];
                        let bs = s + lane * 6;
                        if crate::luminous_extrude_section_quad_f32(
                            sections_6f32[bs],
                            sections_6f32[bs + 1],
                            sections_6f32[bs + 2],
                            sections_6f32[bs + 3],
                            sections_6f32[bs + 4],
                            sections_6f32[bs + 5],
                            &mut tmp,
                        )? {
                            out_quads_8f32[dst..dst + 8].copy_from_slice(&tmp);
                            emitted += 1;
                        }
                        continue;
                    }
                    let out = &mut out_quads_8f32[dst..dst + 8];
                    out[0] = xs0[lane];
                    out[1] = ys0[lane];
                    out[2] = xs1[lane];
                    out[3] = ys1[lane];
                    out[4] = xs2[lane];
                    out[5] = ys2[lane];
                    out[6] = xs3[lane];
                    out[7] = ys3[lane];
                    crate::normalize_ccw_in_place_f32(out);
                    emitted += 1;
                }
            }
            i += 4;
        }

        let mut tmp = [0.0f32; crate::LUMINOUS_QUAD_FLOATS];
        while i < count {
            let s = i * 6;
            if crate::luminous_extrude_section_quad_f32(
                sections_6f32[s],
                sections_6f32[s + 1],
                sections_6f32[s + 2],
                sections_6f32[s + 3],
                sections_6f32[s + 4],
                sections_6f32[s + 5],
                &mut tmp,
            )? {
                let dst = emitted * crate::LUMINOUS_QUAD_FLOATS;
                out_quads_8f32[dst..dst + crate::LUMINOUS_QUAD_FLOATS].copy_from_slice(&tmp);
                emitted += 1;
            }
            i += 1;
        }
        Ok(emitted)
    }
}
