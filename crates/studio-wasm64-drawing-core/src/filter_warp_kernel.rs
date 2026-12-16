//! 고속 필터 및 2D 메쉬 변형 커널.
//!
//! 1. 선택 경계 외부 번짐 0% 분리형 가우시안 블러 (`gaussian_blur_rgba_masked`)
//! 2. 언샤프 마스크 (`unsharp_mask_rgba`)
//! 3. 다중 핀 MLS/ARAP 강체 2D 메쉬 워프 (`warp_mesh_rigid_mls`)

use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

/// 다중 핀 2D 메쉬 변형 제어점.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WarpPin {
    /// 변형 전 기준(rest) 위치 `[x, y]`.
    pub rest: [f32; 2],
    /// 변형 후 목표(target) 위치 `[x, y]`.
    pub target: [f32; 2],
    /// 핀 영향 가중치(기본 1.0, 양수).
    pub weight: f32,
}

impl WarpPin {
    /// 기본 가중치(`1.0`)로 워프 핀을 생성한다.
    #[must_use]
    pub fn new(rest: [f32; 2], target: [f32; 2]) -> Self {
        Self {
            rest,
            target,
            weight: 1.0,
        }
    }
}

fn build_gaussian_kernel_1d(sigma: f32) -> Vec<f32> {
    let radius = ((sigma * 3.0).ceil() as usize).clamp(1, 64);
    let len = radius * 2 + 1;
    let mut weights = vec![0.0_f32; len];
    let inv_two_sigma_sq = 1.0 / (2.0 * sigma * sigma);
    let mut sum = 0.0_f32;
    for (i, slot) in weights.iter_mut().enumerate() {
        let d = i as f32 - radius as f32;
        let w = (-d * d * inv_two_sigma_sq).exp();
        *slot = w;
        sum += w;
    }
    if sum > 0.0 {
        let inv_sum = 1.0 / sum;
        for slot in &mut weights {
            *slot *= inv_sum;
        }
    }
    weights
}

#[inline(never)]
fn quantize_u8(v: f32) -> u8 {
    v.clamp(0.0, 255.0).round() as u8
}

#[derive(Clone, Copy)]
enum UnmaskedVerticalMode {
    Gaussian,
    Unsharp { amount: f32, threshold: u8 },
}

fn premultiply_rgba_to_f32_into(src_rgba: &[u8], dst_f32: &mut [f32]) {
    const INV_255: f32 = 1.0 / 255.0;
    let (src_chunks, _) = src_rgba.as_chunks::<4>();
    let (dst_chunks, _) = dst_f32.as_chunks_mut::<4>();
    for (dst, &src) in dst_chunks.iter_mut().zip(src_chunks.iter()) {
        let a_f = f32::from(src[3]);
        let a = a_f * INV_255;
        dst[0] = f32::from(src[0]) * a;
        dst[1] = f32::from(src[1]) * a;
        dst[2] = f32::from(src[2]) * a;
        dst[3] = a_f;
    }
}

#[cfg(not(feature = "pro-raster-tools"))]
fn premultiply_rgba_to_f32(rgba: &[u8]) -> Vec<f32> {
    let mut premul = vec![0.0_f32; rgba.len()];
    premultiply_rgba_to_f32_into(rgba, &mut premul);
    premul
}

#[cfg(feature = "pro-raster-tools")]
#[allow(clippy::too_many_arguments)]
fn run_unmasked_separable_with_scratch(
    rgba: &[u8],
    out_rgba: &mut [u8],
    w: usize,
    h: usize,
    kernel: &[f32],
    mode: UnmaskedVerticalMode,
    ring: &mut [f32],
    premul_row: &mut [f32],
    row_acc: &mut [f32],
) -> usize {
    let radius = kernel.len() / 2;
    let win_rows = kernel.len();
    let row_stride = w * 4;
    let left_end = radius.min(w);
    let right_start = w.saturating_sub(radius).max(left_end);
    let (rgba_px, _) = rgba.as_chunks::<4>();
    let (out_px_all, _) = out_rgba.as_chunks_mut::<4>();
    let mut computed_rows = 0usize;
    let mut count = 0usize;

    for y in 0..h {
        let needed_end = (y + radius + 1).min(h);
        while computed_rows < needed_end {
            let s_off = computed_rows * row_stride;
            premultiply_rgba_to_f32_into(&rgba[s_off..s_off + row_stride], premul_row);
            let slot = (computed_rows % win_rows) * row_stride;
            let (premul_ro, _) = premul_row.as_chunks::<4>();
            let (dst_px, _) = ring[slot..slot + row_stride].as_chunks_mut::<4>();
            for (x, dst) in dst_px.iter_mut().enumerate() {
                let mut acc = [0.0_f32; 4];
                if x >= left_end && x < right_start {
                    for (&px, &kw) in premul_ro[x - radius..x - radius + win_rows]
                        .iter()
                        .zip(kernel.iter())
                    {
                        for c in 0..4 {
                            acc[c] += px[c] * kw;
                        }
                    }
                } else {
                    for (k_idx, &kw) in kernel.iter().enumerate() {
                        let sx = (x as isize + k_idx as isize - radius as isize)
                            .clamp(0, (w - 1) as isize) as usize;
                        let px = premul_ro[sx];
                        for c in 0..4 {
                            acc[c] += px[c] * kw;
                        }
                    }
                }
                *dst = acc;
            }
            computed_rows += 1;
        }

        row_acc.fill(0.0);
        for (k_idx, &kw) in kernel.iter().enumerate() {
            let sy =
                (y as isize + k_idx as isize - radius as isize).clamp(0, (h - 1) as isize) as usize;
            let slot = (sy % win_rows) * row_stride;
            for (acc, &val) in row_acc.iter_mut().zip(ring[slot..slot + row_stride].iter()) {
                *acc += val * kw;
            }
        }

        let (acc_chunks, _) = row_acc.as_chunks::<4>();
        let orig_chunks = &rgba_px[y * w..(y + 1) * w];
        let out_chunks = &mut out_px_all[y * w..(y + 1) * w];

        for ((out_px, orig_px), acc_px) in out_chunks
            .iter_mut()
            .zip(orig_chunks.iter())
            .zip(acc_chunks.iter())
        {
            let pa = acc_px[3];
            let (blur_r, blur_g, blur_b) = if pa > 0.0255 {
                let inv_a = 255.0 / pa;
                (
                    quantize_u8(acc_px[0] * inv_a),
                    quantize_u8(acc_px[1] * inv_a),
                    quantize_u8(acc_px[2] * inv_a),
                )
            } else {
                (0u8, 0u8, 0u8)
            };

            match mode {
                UnmaskedVerticalMode::Gaussian => {
                    out_px[0] = blur_r;
                    out_px[1] = blur_g;
                    out_px[2] = blur_b;
                    out_px[3] = quantize_u8(pa);
                    count += 1;
                }
                UnmaskedVerticalMode::Unsharp { amount, threshold } => {
                    let thresh_f = f32::from(threshold);
                    let blurred_rgb = [blur_r, blur_g, blur_b];
                    let mut changed = false;
                    for ch in 0..3 {
                        let o = f32::from(orig_px[ch]);
                        let b = f32::from(blurred_rgb[ch]);
                        let diff = o - b;
                        if diff.abs() >= thresh_f {
                            let sharpened = quantize_u8(o + diff * amount);
                            if sharpened != orig_px[ch] {
                                changed = true;
                            }
                            out_px[ch] = sharpened;
                        } else {
                            out_px[ch] = orig_px[ch];
                        }
                    }
                    out_px[3] = orig_px[3];
                    count += usize::from(changed);
                }
            }
        }
    }
    count
}

#[cfg(feature = "pro-raster-tools")]
#[inline(never)]
fn run_unmasked_separable_pipeline(
    rgba: &[u8],
    out_rgba: &mut [u8],
    w: usize,
    h: usize,
    sigma: f32,
    mode: UnmaskedVerticalMode,
) -> usize {
    let kernel = build_gaussian_kernel_1d(sigma);
    let win_rows = kernel.len();
    let row_stride = w * 4;
    crate::scratch_arena::with_kernel_scratch_result(|pool| {
        let ring = crate::scratch_arena::ensure_aligned_slice(
            &mut pool.f32_a,
            win_rows * row_stride,
            true,
        );
        let premul_row =
            crate::scratch_arena::ensure_aligned_slice(&mut pool.f32_b, row_stride, true);
        let row_acc = crate::scratch_arena::ensure_aligned_slice(&mut pool.f32_c, row_stride, true);
        run_unmasked_separable_with_scratch(
            rgba, out_rgba, w, h, &kernel, mode, ring, premul_row, row_acc,
        )
    })
}

#[cfg(not(feature = "pro-raster-tools"))]
#[inline(never)]
fn run_unmasked_separable_pipeline(
    rgba: &[u8],
    out_rgba: &mut [u8],
    w: usize,
    h: usize,
    sigma: f32,
    mode: UnmaskedVerticalMode,
) -> usize {
    let kernel = build_gaussian_kernel_1d(sigma);
    let radius = kernel.len() / 2;
    let win_rows = kernel.len();
    let row_stride = w * 4;
    let mut ring = vec![0.0_f32; win_rows * row_stride];
    let mut premul_row = vec![0.0_f32; row_stride];
    let mut row_acc = vec![0.0_f32; row_stride];
    let left_end = radius.min(w);
    let right_start = w.saturating_sub(radius).max(left_end);
    let (rgba_px, _) = rgba.as_chunks::<4>();
    let (out_px_all, _) = out_rgba.as_chunks_mut::<4>();
    let mut computed_rows = 0usize;
    let mut count = 0usize;

    for y in 0..h {
        let needed_end = (y + radius + 1).min(h);
        while computed_rows < needed_end {
            let s_off = computed_rows * row_stride;
            premultiply_rgba_to_f32_into(&rgba[s_off..s_off + row_stride], &mut premul_row);
            let slot = (computed_rows % win_rows) * row_stride;
            let (premul_ro, _) = premul_row.as_chunks::<4>();
            let (dst_px, _) = ring[slot..slot + row_stride].as_chunks_mut::<4>();
            for (x, dst) in dst_px.iter_mut().enumerate() {
                let mut acc = [0.0_f32; 4];
                if x >= left_end && x < right_start {
                    for (&px, &kw) in premul_ro[x - radius..x - radius + win_rows]
                        .iter()
                        .zip(kernel.iter())
                    {
                        for c in 0..4 {
                            acc[c] += px[c] * kw;
                        }
                    }
                } else {
                    for (k_idx, &kw) in kernel.iter().enumerate() {
                        let sx = (x as isize + k_idx as isize - radius as isize)
                            .clamp(0, (w - 1) as isize) as usize;
                        let px = premul_ro[sx];
                        for c in 0..4 {
                            acc[c] += px[c] * kw;
                        }
                    }
                }
                *dst = acc;
            }
            computed_rows += 1;
        }

        row_acc.fill(0.0);
        for (k_idx, &kw) in kernel.iter().enumerate() {
            let sy =
                (y as isize + k_idx as isize - radius as isize).clamp(0, (h - 1) as isize) as usize;
            let slot = (sy % win_rows) * row_stride;
            for (acc, &val) in row_acc.iter_mut().zip(ring[slot..slot + row_stride].iter()) {
                *acc += val * kw;
            }
        }

        let (acc_chunks, _) = row_acc.as_chunks::<4>();
        let orig_chunks = &rgba_px[y * w..(y + 1) * w];
        let out_chunks = &mut out_px_all[y * w..(y + 1) * w];

        for ((out_px, orig_px), acc_px) in out_chunks
            .iter_mut()
            .zip(orig_chunks.iter())
            .zip(acc_chunks.iter())
        {
            let pa = acc_px[3];
            let (blur_r, blur_g, blur_b) = if pa > 0.0255 {
                let inv_a = 255.0 / pa;
                (
                    quantize_u8(acc_px[0] * inv_a),
                    quantize_u8(acc_px[1] * inv_a),
                    quantize_u8(acc_px[2] * inv_a),
                )
            } else {
                (0u8, 0u8, 0u8)
            };

            match mode {
                UnmaskedVerticalMode::Gaussian => {
                    out_px[0] = blur_r;
                    out_px[1] = blur_g;
                    out_px[2] = blur_b;
                    out_px[3] = quantize_u8(pa);
                    count += 1;
                }
                UnmaskedVerticalMode::Unsharp { amount, threshold } => {
                    let thresh_f = f32::from(threshold);
                    let blurred_rgb = [blur_r, blur_g, blur_b];
                    let mut changed = false;
                    for ch in 0..3 {
                        let o = f32::from(orig_px[ch]);
                        let b = f32::from(blurred_rgb[ch]);
                        let diff = o - b;
                        if diff.abs() >= thresh_f {
                            let sharpened = quantize_u8(o + diff * amount);
                            if sharpened != orig_px[ch] {
                                changed = true;
                            }
                            out_px[ch] = sharpened;
                        } else {
                            out_px[ch] = orig_px[ch];
                        }
                    }
                    out_px[3] = orig_px[3];
                    count += usize::from(changed);
                }
            }
        }
    }
    count
}

#[cfg(feature = "pro-raster-tools")]
#[inline(never)]
#[allow(clippy::too_many_arguments)]
fn run_masked_gaussian_with_scratch(
    rgba: &[u8],
    mask: &[u8],
    out_rgba: &mut [u8],
    w: usize,
    h: usize,
    kernel: &[f32],
    premul: &mut [f32],
    horiz: &mut [f32],
) -> usize {
    let pixel_count = w * h;
    let radius = kernel.len() / 2;
    premultiply_rgba_to_f32_into(rgba, premul);
    let (premul_px, _) = premul.as_chunks::<4>();
    let (rgba_px, _) = rgba.as_chunks::<4>();

    let (horiz_px, _) = horiz.as_chunks_mut::<4>();
    for y in 0..h {
        let row_offset = y * w;
        for x in 0..w {
            let px_idx = row_offset + x;
            if mask[px_idx] == 0 {
                horiz_px[px_idx] = premul_px[px_idx];
                continue;
            }
            let mut acc = [0.0_f32; 4];
            let mut w_sum = 0.0_f32;
            for (k_idx, &kw) in kernel.iter().enumerate() {
                let offset = k_idx as isize - radius as isize;
                let sx = (x as isize + offset).clamp(0, (w - 1) as isize) as usize;
                let s_idx = row_offset + sx;
                let mv = mask[s_idx];
                if mv == 0 {
                    continue;
                }
                let weight = kw * (f32::from(mv) / 255.0);
                let sp = premul_px[s_idx];
                for c in 0..4 {
                    acc[c] += sp[c] * weight;
                }
                w_sum += weight;
            }
            horiz_px[px_idx] = if w_sum > 0.0 {
                let inv = 1.0 / w_sum;
                [acc[0] * inv, acc[1] * inv, acc[2] * inv, acc[3] * inv]
            } else {
                premul_px[px_idx]
            };
        }
    }

    let (horiz_ro, _) = horiz.as_chunks::<4>();
    let (out_px, _) = out_rgba.as_chunks_mut::<4>();
    for y in 0..h {
        for x in 0..w {
            let px_idx = y * w + x;
            let center_mask = mask[px_idx];
            if center_mask == 0 {
                out_px[px_idx] = rgba_px[px_idx];
                continue;
            }
            let mut acc = [0.0_f32; 4];
            let mut w_sum = 0.0_f32;
            for (k_idx, &kw) in kernel.iter().enumerate() {
                let offset = k_idx as isize - radius as isize;
                let sy = (y as isize + offset).clamp(0, (h - 1) as isize) as usize;
                let s_idx = sy * w + x;
                let mv = mask[s_idx];
                if mv == 0 {
                    continue;
                }
                let weight = kw * (f32::from(mv) / 255.0);
                let sp = horiz_ro[s_idx];
                for c in 0..4 {
                    acc[c] += sp[c] * weight;
                }
                w_sum += weight;
            }
            let p = if w_sum > 0.0 {
                let inv = 1.0 / w_sum;
                [acc[0] * inv, acc[1] * inv, acc[2] * inv, acc[3] * inv]
            } else {
                premul_px[px_idx]
            };
            let pa = p[3];
            let blur = if pa > 0.0255 {
                let inv_a = 255.0 / pa;
                [
                    (p[0] * inv_a).clamp(0.0, 255.0),
                    (p[1] * inv_a).clamp(0.0, 255.0),
                    (p[2] * inv_a).clamp(0.0, 255.0),
                    pa.clamp(0.0, 255.0),
                ]
            } else {
                [0.0, 0.0, 0.0, pa.clamp(0.0, 255.0)]
            };
            if center_mask == 255 {
                for c in 0..4 {
                    out_px[px_idx][c] = blur[c].round() as u8;
                }
            } else {
                let blend = f32::from(center_mask) / 255.0;
                let inv_blend = 1.0 - blend;
                for c in 0..4 {
                    out_px[px_idx][c] =
                        (f32::from(rgba_px[px_idx][c]) * inv_blend + blur[c] * blend).round() as u8;
                }
            }
        }
    }
    pixel_count
}

/// 선택 영역 경계 외부 번짐 0%를 보장하는 분리형 가우시안 블러 결과를 호출자 버퍼 `out_rgba`에 기록한다.
pub fn gaussian_blur_rgba_into(
    rgba: &[u8],
    selection_mask: Option<&[u8]>,
    out_rgba: &mut [u8],
    width: u32,
    height: u32,
    sigma: f32,
) -> Result<usize, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let expected_rgba = checked_rgba_len(width, height)?;
    if rgba.len() != expected_rgba {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_rgba,
            actual: rgba.len(),
        });
    }
    if out_rgba.len() != expected_rgba {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_rgba,
            actual: out_rgba.len(),
        });
    }
    if let Some(mask) = selection_mask {
        if mask.len() != pixel_count {
            return Err(DrawingCoreError::BufferLengthMismatch {
                expected: pixel_count,
                actual: mask.len(),
            });
        }
    }
    if !sigma.is_finite() || sigma < 0.0 {
        return Err(DrawingCoreError::InvalidParameter { name: "sigma" });
    }
    if sigma < 1e-4 {
        out_rgba.copy_from_slice(rgba);
        return Ok(pixel_count);
    }

    let w = width as usize;
    let h = height as usize;
    let Some(mask) = selection_mask else {
        return Ok(run_unmasked_separable_pipeline(
            rgba,
            out_rgba,
            w,
            h,
            sigma,
            UnmaskedVerticalMode::Gaussian,
        ));
    };

    let kernel = build_gaussian_kernel_1d(sigma);
    #[cfg(feature = "pro-raster-tools")]
    {
        Ok(crate::scratch_arena::with_kernel_scratch_result(|pool| {
            let premul =
                crate::scratch_arena::ensure_aligned_slice(&mut pool.f32_a, expected_rgba, false);
            let horiz =
                crate::scratch_arena::ensure_aligned_slice(&mut pool.f32_b, expected_rgba, false);
            run_masked_gaussian_with_scratch(rgba, mask, out_rgba, w, h, &kernel, premul, horiz)
        }))
    }
    #[cfg(not(feature = "pro-raster-tools"))]
    {
        let radius = kernel.len() / 2;
        let premul = premultiply_rgba_to_f32(rgba);
        let (premul_px, _) = premul.as_chunks::<4>();
        let (rgba_px, _) = rgba.as_chunks::<4>();

        let mut horiz = vec![0.0_f32; expected_rgba];
        let (horiz_px, _) = horiz.as_chunks_mut::<4>();
        for y in 0..h {
            let row_offset = y * w;
            for x in 0..w {
                let px_idx = row_offset + x;
                if mask[px_idx] == 0 {
                    horiz_px[px_idx] = premul_px[px_idx];
                    continue;
                }
                let mut acc = [0.0_f32; 4];
                let mut w_sum = 0.0_f32;
                for (k_idx, &kw) in kernel.iter().enumerate() {
                    let offset = k_idx as isize - radius as isize;
                    let sx = (x as isize + offset).clamp(0, (w - 1) as isize) as usize;
                    let s_idx = row_offset + sx;
                    let mv = mask[s_idx];
                    if mv == 0 {
                        continue;
                    }
                    let weight = kw * (f32::from(mv) / 255.0);
                    let sp = premul_px[s_idx];
                    for c in 0..4 {
                        acc[c] += sp[c] * weight;
                    }
                    w_sum += weight;
                }
                horiz_px[px_idx] = if w_sum > 0.0 {
                    let inv = 1.0 / w_sum;
                    [acc[0] * inv, acc[1] * inv, acc[2] * inv, acc[3] * inv]
                } else {
                    premul_px[px_idx]
                };
            }
        }

        let (horiz_ro, _) = horiz.as_chunks::<4>();
        let (out_px, _) = out_rgba.as_chunks_mut::<4>();
        for y in 0..h {
            for x in 0..w {
                let px_idx = y * w + x;
                let center_mask = mask[px_idx];
                if center_mask == 0 {
                    out_px[px_idx] = rgba_px[px_idx];
                    continue;
                }
                let mut acc = [0.0_f32; 4];
                let mut w_sum = 0.0_f32;
                for (k_idx, &kw) in kernel.iter().enumerate() {
                    let offset = k_idx as isize - radius as isize;
                    let sy = (y as isize + offset).clamp(0, (h - 1) as isize) as usize;
                    let s_idx = sy * w + x;
                    let mv = mask[s_idx];
                    if mv == 0 {
                        continue;
                    }
                    let weight = kw * (f32::from(mv) / 255.0);
                    let sp = horiz_ro[s_idx];
                    for c in 0..4 {
                        acc[c] += sp[c] * weight;
                    }
                    w_sum += weight;
                }
                let p = if w_sum > 0.0 {
                    let inv = 1.0 / w_sum;
                    [acc[0] * inv, acc[1] * inv, acc[2] * inv, acc[3] * inv]
                } else {
                    premul_px[px_idx]
                };
                let pa = p[3];
                let blur = if pa > 0.0255 {
                    let inv_a = 255.0 / pa;
                    [
                        (p[0] * inv_a).clamp(0.0, 255.0),
                        (p[1] * inv_a).clamp(0.0, 255.0),
                        (p[2] * inv_a).clamp(0.0, 255.0),
                        pa.clamp(0.0, 255.0),
                    ]
                } else {
                    [0.0, 0.0, 0.0, pa.clamp(0.0, 255.0)]
                };
                if center_mask == 255 {
                    for c in 0..4 {
                        out_px[px_idx][c] = blur[c].round() as u8;
                    }
                } else {
                    let blend = f32::from(center_mask) / 255.0;
                    let inv_blend = 1.0 - blend;
                    for c in 0..4 {
                        out_px[px_idx][c] = (f32::from(rgba_px[px_idx][c]) * inv_blend
                            + blur[c] * blend)
                            .round() as u8;
                    }
                }
            }
        }
        Ok(pixel_count)
    }
}

/// 선택 영역 경계 외부 번짐 0%를 보장하는 분리형(수평+수직) 가우시안 블러 커널.
pub fn gaussian_blur_rgba_masked(
    rgba: &[u8],
    width: u32,
    height: u32,
    sigma: f32,
    selection_mask: Option<&[u8]>,
) -> Result<Vec<u8>, DrawingCoreError> {
    let expected_rgba = checked_rgba_len(width, height)?;
    let mut output = vec![0u8; expected_rgba];
    let _ = gaussian_blur_rgba_into(rgba, selection_mask, &mut output, width, height, sigma)?;
    Ok(output)
}

/// 분리형 가우시안 기반 언샤프 마스크 결과를 호출자 버퍼 `out_rgba`에 기록하고 변경 픽셀 수를 반환한다.
pub fn unsharp_mask_rgba_into(
    rgba: &[u8],
    out_rgba: &mut [u8],
    width: u32,
    height: u32,
    sigma: f32,
    amount: f32,
    threshold: u8,
) -> Result<usize, DrawingCoreError> {
    let expected_rgba = checked_rgba_len(width, height)?;
    if rgba.len() != expected_rgba {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_rgba,
            actual: rgba.len(),
        });
    }
    if out_rgba.len() != expected_rgba {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: expected_rgba,
            actual: out_rgba.len(),
        });
    }
    if !sigma.is_finite() || sigma < 0.0 {
        return Err(DrawingCoreError::InvalidParameter { name: "sigma" });
    }
    if !amount.is_finite() || amount < 0.0 {
        return Err(DrawingCoreError::InvalidParameter { name: "amount" });
    }
    if amount == 0.0 || sigma < 1e-4 {
        out_rgba.copy_from_slice(rgba);
        return Ok(0);
    }

    Ok(run_unmasked_separable_pipeline(
        rgba,
        out_rgba,
        width as usize,
        height as usize,
        sigma,
        UnmaskedVerticalMode::Unsharp { amount, threshold },
    ))
}

/// 분리형 가우시안 기반 언샤프 마스크(Unsharp Mask) 커널.
///
/// 임계값(`threshold`) 미만의 미세한 차이에는 선명화를 적용하지 않아 평탄 영역 노이즈 증폭을 억제한다.
pub fn unsharp_mask_rgba(
    rgba: &[u8],
    width: u32,
    height: u32,
    sigma: f32,
    amount: f32,
    threshold: u8,
) -> Result<Vec<u8>, DrawingCoreError> {
    let expected_rgba = checked_rgba_len(width, height)?;
    let mut output = vec![0u8; expected_rgba];
    let _ = unsharp_mask_rgba_into(rgba, &mut output, width, height, sigma, amount, threshold)?;
    Ok(output)
}

mod rigid_mls;
pub use rigid_mls::*;
#[cfg(test)]
mod tests;
