use super::*;
/// 4. FidelityFX RCAS 스타일 5-탭 엣지 적응형 대비 샤프닝 필터 (Zero-GC, `#![no_std]` 안전 Rust).
///
/// 줌/스케일 변환된 RGBA8 타일(`src_rgba` -> `dst_rgba`)에서 평탄한 영역·노이즈·링잉은 억제하고
/// 대각/수직/수평 선화 및 브러시 질감 에지만 선명하게 보강한다. `sharpness`는 `[0.0, 1.0]` 범위다.
pub fn rcas_sharpen_tile_rgba_simd(
    src_rgba: &[u8],
    dst_rgba: &mut [u8],
    width: u32,
    height: u32,
    sharpness: f32,
) -> Result<usize, FastKernelError> {
    let w = width as usize;
    let h = height as usize;
    let Some(pixels) = w.checked_mul(h) else {
        return Err(FastKernelError::InvalidDimensions);
    };
    let Some(byte_len) = pixels.checked_mul(4) else {
        return Err(FastKernelError::InvalidDimensions);
    };
    if pixels == 0 {
        return Err(FastKernelError::InvalidDimensions);
    }
    if src_rgba.len() != byte_len || dst_rgba.len() != byte_len {
        return Err(FastKernelError::BufferLengthMismatch);
    }
    if !sharpness.is_finite() || !(0.0..=1.0).contains(&sharpness) {
        return Err(FastKernelError::InvalidParameter);
    }

    if sharpness <= 1e-6 || w < 3 || h < 3 {
        dst_rgba.copy_from_slice(src_rgba);
        return Ok(pixels);
    }

    // RCAS 최대 음수 가중치 상한: 0.25 (= 4-이웃 링잉 한계) * sharpness
    const RCAS_LIMIT: f32 = 0.22;
    let peak_scale = sharpness * RCAS_LIMIT;
    let row_bytes = w * 4;

    // 상/하/좌/우 1px 경계는 원본 그대로 복사해 경계 왜곡을 막는다.
    dst_rgba[..row_bytes].copy_from_slice(&src_rgba[..row_bytes]);
    let last_row = (h - 1) * row_bytes;
    dst_rgba[last_row..last_row + row_bytes]
        .copy_from_slice(&src_rgba[last_row..last_row + row_bytes]);

    for y in 1..(h - 1) {
        let row_off = y * row_bytes;
        dst_rgba[row_off..row_off + 4].copy_from_slice(&src_rgba[row_off..row_off + 4]);
        let right_edge = row_off + row_bytes - 4;
        dst_rgba[right_edge..right_edge + 4].copy_from_slice(&src_rgba[right_edge..right_edge + 4]);

        for x in 1..(w - 1) {
            let c = row_off + x * 4;
            let n = c - row_bytes;
            let s = c + row_bytes;
            let w_off = c - 4;
            let e_off = c + 4;

            let ca = src_rgba[c + 3];
            if ca == 0
                && src_rgba[n + 3] == 0
                && src_rgba[s + 3] == 0
                && src_rgba[w_off + 3] == 0
                && src_rgba[e_off + 3] == 0
            {
                dst_rgba[c..c + 4].copy_from_slice(&[0, 0, 0, 0]);
                continue;
            }

            // Rec.709 근사 휘도 + 알파 가중으로 선화 대비 추정
            let lum = |off: usize| -> f32 {
                0.299 * f32::from(src_rgba[off])
                    + 0.587 * f32::from(src_rgba[off + 1])
                    + 0.114 * f32::from(src_rgba[off + 2])
            };
            let lc = lum(c);
            let ln = lum(n);
            let ls = lum(s);
            let lw = lum(w_off);
            let le = lum(e_off);

            let mn = ln.min(ls).min(lw).min(le).min(lc);
            let mx = ln.max(ls).max(lw).max(le).max(lc);
            let hit_min = -mn / (4.0 * mx + 1.0);
            let hit_max = (255.0 - mx) / (4.0 * mn - 1020.0 - 1.0);
            let lobe = hit_min.max(hit_max).clamp(-peak_scale, 0.0);
            let norm = 1.0 / (1.0 + 4.0 * lobe);

            #[cfg(target_arch = "aarch64")]
            {
                let rgba = |off: usize| {
                    [
                        src_rgba[off],
                        src_rgba[off + 1],
                        src_rgba[off + 2],
                        src_rgba[off + 3],
                    ]
                };
                let out = neon::sharpen(
                    [rgba(c), rgba(n), rgba(s), rgba(w_off), rgba(e_off)],
                    lobe,
                    norm,
                );
                dst_rgba[c..c + 4].copy_from_slice(&out);
            }
            #[cfg(not(target_arch = "aarch64"))]
            for ch in 0..4 {
                let cc = f32::from(src_rgba[c + ch]);
                let sum_nb = f32::from(src_rgba[n + ch])
                    + f32::from(src_rgba[s + ch])
                    + f32::from(src_rgba[w_off + ch])
                    + f32::from(src_rgba[e_off + ch]);
                let ch_min = src_rgba[n + ch]
                    .min(src_rgba[s + ch])
                    .min(src_rgba[w_off + ch])
                    .min(src_rgba[e_off + ch])
                    .min(src_rgba[c + ch]);
                let ch_max = src_rgba[n + ch]
                    .max(src_rgba[s + ch])
                    .max(src_rgba[w_off + ch])
                    .max(src_rgba[e_off + ch])
                    .max(src_rgba[c + ch]);
                let filtered =
                    ((cc + lobe * sum_nb) * norm).clamp(f32::from(ch_min), f32::from(ch_max));
                dst_rgba[c + ch] = (filtered + 0.5) as u8;
            }
        }
    }
    Ok(pixels)
}

#[cfg(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
))]
mod edt_subink_simd {
    #[cfg(target_arch = "wasm32")]
    use core::arch::wasm32::*;
    #[cfg(target_arch = "wasm64")]
    use core::arch::wasm64::*;

    #[inline]
    pub(super) fn meijster_pass1_down_row(
        obs_row: &[u8],
        g_prev: &[i32],
        g_cur: &mut [i32],
        inf_i32: i32,
    ) {
        let len = obs_row.len().min(g_prev.len()).min(g_cur.len());
        let vec_len = len & !3usize;
        let v_zero = i32x4_splat(0);
        let v_one = i32x4_splat(1);
        let v_inf_m1 = i32x4_splat(inf_i32.saturating_sub(1));
        let mut x = 0usize;
        while x < vec_len {
            // SAFETY: `x + 4 <= vec_len <= len`이고 `v128_load32_zero`/`v128_load`/`v128_store`는 비정렬 접근을 지원한다.
            unsafe {
                let obs4_u8 = v128_load32_zero(obs_row.as_ptr().add(x).cast::<u32>());
                let obs4 = i32x4_extend_low_u16x8(u16x8_extend_low_u8x16(obs4_u8));
                let is_obs = i32x4_ne(obs4, v_zero);
                let prev4 = v128_load(g_prev.as_ptr().add(x).cast::<v128>());
                let cand = i32x4_add(i32x4_min(prev4, v_inf_m1), v_one);
                let res = v128_bitselect(v_zero, cand, is_obs);
                v128_store(g_cur.as_mut_ptr().add(x).cast::<v128>(), res);
            }
            x += 4;
        }
        while x < len {
            if obs_row[x] != 0 {
                g_cur[x] = 0;
            } else {
                let cand = g_prev[x].saturating_add(1);
                g_cur[x] = if cand < inf_i32 { cand } else { inf_i32 };
            }
            x += 1;
        }
    }

    #[inline]
    pub(super) fn meijster_pass1_up_row(g_cur: &mut [i32], g_next: &[i32], inf_i32: i32) {
        let len = g_cur.len().min(g_next.len());
        let vec_len = len & !3usize;
        let v_one = i32x4_splat(1);
        let v_inf_m1 = i32x4_splat(inf_i32.saturating_sub(1));
        let mut x = 0usize;
        while x < vec_len {
            // SAFETY: `x + 4 <= vec_len <= len`.
            unsafe {
                let cur4 = v128_load(g_cur.as_ptr().add(x).cast::<v128>());
                let next4 = v128_load(g_next.as_ptr().add(x).cast::<v128>());
                let cand = i32x4_add(i32x4_min(next4, v_inf_m1), v_one);
                v128_store(
                    g_cur.as_mut_ptr().add(x).cast::<v128>(),
                    i32x4_min(cur4, cand),
                );
            }
            x += 4;
        }
        while x < len {
            let cand = g_next[x].saturating_add(1);
            if cand < g_cur[x] {
                g_cur[x] = cand;
            }
            x += 1;
        }
    }

    #[inline]
    pub(super) fn subink_dilate_row_interior(
        prev: &[u8],
        ink_alpha: &[u8],
        labels_out: &mut [u8],
        width: usize,
        height: usize,
        y: usize,
        ink_floor: u8,
    ) -> (usize, usize) {
        if width < 18 {
            return (1, 0);
        }
        let row = y * width;
        let interior_end = width - 1;
        let v_zero = u8x16_splat(0);
        let v_floor = u8x16_splat(ink_floor);
        let has_up = y > 0;
        let has_dn = y + 1 < height;
        let prev_ptr = prev.as_ptr();
        let alpha_ptr = ink_alpha.as_ptr();
        let out_ptr = labels_out.as_mut_ptr();
        let mut filled = 0usize;
        let mut x = 1usize;
        while x + 16 <= interior_end {
            let idx = row + x;
            // SAFETY: `1 <= x` 및 `x + 16 <= width - 1`이므로 `idx - 1`, `idx + 1`, 상·하 인접 16바이트 로드가 항상 범위 내다.
            unsafe {
                let cur = v128_load(prev_ptr.add(idx).cast::<v128>());
                let alp = v128_load(alpha_ptr.add(idx).cast::<v128>());
                let eligible = v128_and(
                    u8x16_eq(cur, v_zero),
                    u8x16_eq(u8x16_max(alp, v_floor), alp),
                );
                if v128_any_true(eligible) {
                    let lr = u8x16_max(
                        v128_load(prev_ptr.add(idx - 1).cast::<v128>()),
                        v128_load(prev_ptr.add(idx + 1).cast::<v128>()),
                    );
                    let up = if has_up {
                        v128_load(prev_ptr.add(idx - width).cast::<v128>())
                    } else {
                        v_zero
                    };
                    let dn = if has_dn {
                        v128_load(prev_ptr.add(idx + width).cast::<v128>())
                    } else {
                        v_zero
                    };
                    let ortho = u8x16_max(lr, u8x16_max(up, dn));
                    let ul_ur = if has_up {
                        u8x16_max(
                            v128_load(prev_ptr.add(idx - width - 1).cast::<v128>()),
                            v128_load(prev_ptr.add(idx - width + 1).cast::<v128>()),
                        )
                    } else {
                        v_zero
                    };
                    let dl_dr = if has_dn {
                        u8x16_max(
                            v128_load(prev_ptr.add(idx + width - 1).cast::<v128>()),
                            v128_load(prev_ptr.add(idx + width + 1).cast::<v128>()),
                        )
                    } else {
                        v_zero
                    };
                    let diag = u8x16_max(ul_ur, dl_dr);
                    let best = v128_bitselect(diag, ortho, u8x16_eq(ortho, v_zero));
                    let write_mask = v128_and(eligible, v128_not(u8x16_eq(best, v_zero)));
                    if v128_any_true(write_mask) {
                        let existing = v128_load(out_ptr.add(idx).cast::<v128>());
                        v128_store(
                            out_ptr.add(idx).cast::<v128>(),
                            v128_bitselect(best, existing, write_mask),
                        );
                        filled += (u8x16_bitmask(write_mask) as u16).count_ones() as usize;
                    }
                }
            }
            x += 16;
        }
        (x, filled)
    }
}

#[cfg(not(all(
    any(target_arch = "wasm32", target_arch = "wasm64"),
    target_feature = "simd128"
)))]
mod edt_subink_simd {
    #[inline]
    pub(super) fn meijster_pass1_down_row(
        obs_row: &[u8],
        g_prev: &[i32],
        g_cur: &mut [i32],
        inf_i32: i32,
    ) {
        let end = obs_row.len().min(g_prev.len()).min(g_cur.len());
        #[cfg(target_arch = "aarch64")]
        let start = super::neon::down(&obs_row[..end], &g_prev[..end], &mut g_cur[..end], inf_i32);
        #[cfg(not(target_arch = "aarch64"))]
        let start = 0;
        for x in start..end {
            if obs_row[x] != 0 {
                g_cur[x] = 0;
            } else {
                let cand = g_prev[x].saturating_add(1);
                g_cur[x] = if cand < inf_i32 { cand } else { inf_i32 };
            }
        }
    }

    #[inline]
    pub(super) fn meijster_pass1_up_row(g_cur: &mut [i32], g_next: &[i32], inf_i32: i32) {
        let _ = inf_i32;
        let end = g_cur.len().min(g_next.len());
        #[cfg(target_arch = "aarch64")]
        let start = super::neon::up(&mut g_cur[..end], &g_next[..end]);
        #[cfg(not(target_arch = "aarch64"))]
        let start = 0;
        for x in start..end {
            let cand = g_next[x].saturating_add(1);
            if cand < g_cur[x] {
                g_cur[x] = cand;
            }
        }
    }

    #[inline]
    pub(super) fn subink_dilate_row_interior(
        _prev: &[u8],
        _ink_alpha: &[u8],
        _labels_out: &mut [u8],
        _width: usize,
        _height: usize,
        _y: usize,
        _ink_floor: u8,
    ) -> (usize, usize) {
        (1, 0)
    }
}

#[inline]
pub(crate) fn meijster_pass1_down_row_dispatch(
    obs_row: &[u8],
    g_prev: &[i32],
    g_cur: &mut [i32],
    inf_i32: i32,
) {
    edt_subink_simd::meijster_pass1_down_row(obs_row, g_prev, g_cur, inf_i32);
}

#[inline]
pub(crate) fn meijster_pass1_up_row_dispatch(g_cur: &mut [i32], g_next: &[i32], inf_i32: i32) {
    edt_subink_simd::meijster_pass1_up_row(g_cur, g_next, inf_i32);
}

#[inline]
pub(crate) fn subink_dilate_row_interior_dispatch(
    prev: &[u8],
    ink_alpha: &[u8],
    labels_out: &mut [u8],
    width: usize,
    height: usize,
    y: usize,
    ink_floor: u8,
) -> (usize, usize) {
    edt_subink_simd::subink_dilate_row_interior(
        prev, ink_alpha, labels_out, width, height, y, ink_floor,
    )
}

#[cfg(target_arch = "aarch64")]
mod neon;
