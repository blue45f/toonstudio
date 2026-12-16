//! 프로덕션 CSP 축소 선택(Shrink Selection) 및 결정적 5-성분 GMM + Potts GrabCut 분할 커널.
//!
//! - `studio-shrink-selection.ts` 및 `studio-native-selection-raster-kernels.ts`의
//!   전경/배경 위상 분할 알고리즘을 `#![deny(unsafe_code)]` 안전 Rust로 구현한다.

use crate::scratch_arena::{ensure_aligned_slice, with_kernel_scratch_result};
use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

const GRABCUT_K: usize = 5;
const GRABCUT_MIN_VAR: f64 = 4.0;
const GC_BGD: u8 = 0;
const GC_FGD: u8 = 1;
const GC_PR_BGD: u8 = 2;
const GC_PR_FGD: u8 = 3;

fn close_obstacle_gaps_slices(
    obstacle: &[u8],
    buf: &mut [u8],
    prev: &mut [i8],
    out: &mut [u8],
    width: usize,
    height: usize,
    radius: usize,
) {
    let r = radius.min(16);
    if r == 0 {
        out.copy_from_slice(obstacle);
        return;
    }
    let pw = width + 2 * r;
    let ph = height + 2 * r;
    for y in 0..height {
        for x in 0..width {
            buf[(y + r) * pw + (x + r)] = obstacle[y * width + x];
        }
    }
    for _ in 0..r {
        for (dst, &src) in prev.iter_mut().zip(buf.iter()) {
            *dst = if src > 0 { 1 } else { 0 };
        }
        for y in 1..ph - 1 {
            for x in 1..pw - 1 {
                let idx = y * pw + x;
                if prev[idx] != 0 {
                    continue;
                }
                if prev[idx - 1] != 0
                    || prev[idx + 1] != 0
                    || prev[idx - pw] != 0
                    || prev[idx + pw] != 0
                    || prev[idx - pw - 1] != 0
                    || prev[idx - pw + 1] != 0
                    || prev[idx + pw - 1] != 0
                    || prev[idx + pw + 1] != 0
                {
                    buf[idx] = 255;
                }
            }
        }
    }
    for _ in 0..r {
        for (dst, &src) in prev.iter_mut().zip(buf.iter()) {
            *dst = if src > 0 { 1 } else { 0 };
        }
        for y in 1..ph - 1 {
            for x in 1..pw - 1 {
                let idx = y * pw + x;
                if prev[idx] == 0 {
                    continue;
                }
                if prev[idx - 1] == 0
                    || prev[idx + 1] == 0
                    || prev[idx - pw] == 0
                    || prev[idx + pw] == 0
                    || prev[idx - pw - 1] == 0
                    || prev[idx - pw + 1] == 0
                    || prev[idx + pw - 1] == 0
                    || prev[idx + pw + 1] == 0
                {
                    buf[idx] = 0;
                }
            }
        }
    }
    for y in 0..height {
        for x in 0..width {
            let idx = y * width + x;
            out[idx] = if obstacle[idx] > 0 || buf[(y + r) * pw + (x + r)] > 0 {
                255
            } else {
                0
            };
        }
    }
}

fn count_interior_holes_slices(
    mask: &[u8],
    visited: &mut [u8],
    queue: &mut [u32],
    width: usize,
    height: usize,
) -> u32 {
    let total = width * height;
    let dirs: [(isize, isize); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
    let mut holes = 0u32;

    for start in 0..total {
        if mask[start] > 0 || visited[start] != 0 {
            continue;
        }
        let mut head = 0usize;
        let mut tail = 0usize;
        visited[start] = 1;
        queue[tail] = start as u32;
        tail += 1;
        let mut touches_border = false;
        while head < tail {
            let curr = queue[head] as usize;
            head += 1;
            let cx = curr % width;
            let cy = curr / width;
            if cx == 0 || cx + 1 == width || cy == 0 || cy + 1 == height {
                touches_border = true;
            }
            for &(dx, dy) in &dirs {
                let nx = cx as isize + dx;
                let ny = cy as isize + dy;
                if nx < 0 || ny < 0 || nx >= width as isize || ny >= height as isize {
                    continue;
                }
                let nidx = ny as usize * width + nx as usize;
                if mask[nidx] == 0 && visited[nidx] == 0 {
                    visited[nidx] = 1;
                    queue[tail] = nidx as u32;
                    tail += 1;
                }
            }
        }
        if !touches_border {
            holes += 1;
        }
    }
    holes
}

/// CSP 축소 선택(Shrink Selection) 내부 범람 커널 (`studio-shrink-selection.ts` 0-diff 호환).
#[allow(clippy::too_many_arguments)]
pub fn compute_shrink_selection_inward_mask(
    rgba: &[u8],
    lasso_mask: &[u8],
    hole_seeds: &[u8],
    width: u32,
    height: u32,
    color_tol: u8,
    alpha_thresh: u8,
    close_gap_radius: u8,
    target_mode: u8,
    cutout_holes: bool,
    min_hole_area: u32,
    out_mask: &mut [u8],
) -> Result<[u32; 2], DrawingCoreError> {
    let total = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if rgba.len() < rgba_len
        || lasso_mask.len() < total
        || (!hole_seeds.is_empty() && hole_seeds.len() < total)
        || out_mask.len() < total
    {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: total,
            actual: out_mask.len(),
        });
    }
    let w = width as usize;
    let h = height as usize;
    let dirs: [(isize, isize); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
    let r = (close_gap_radius as usize).min(16);
    let padded = (w + 2 * r) * (h + 2 * r);

    let (selected, holes) = with_kernel_scratch_result(|pool| {
        let boundary_indices = &mut pool.u32_b;
        boundary_indices.clear();
        let mut bg_sum_r = 0.0f64;
        let mut bg_sum_g = 0.0f64;
        let mut bg_sum_b = 0.0f64;
        let mut bg_opaque = 0usize;

        for y in 0..h {
            for x in 0..w {
                let idx = y * w + x;
                if lasso_mask[idx] == 0 {
                    continue;
                }
                let mut on_border = x == 0 || x + 1 == w || y == 0 || y + 1 == h;
                if !on_border {
                    for &(dx, dy) in &dirs {
                        let nidx = (y as isize + dy) as usize * w + (x as isize + dx) as usize;
                        if lasso_mask[nidx] == 0 {
                            on_border = true;
                            break;
                        }
                    }
                }
                if on_border {
                    boundary_indices.push(idx as u32);
                    let off = idx * 4;
                    if rgba[off + 3] > alpha_thresh {
                        bg_sum_r += f64::from(rgba[off]);
                        bg_sum_g += f64::from(rgba[off + 1]);
                        bg_sum_b += f64::from(rgba[off + 2]);
                        bg_opaque += 1;
                    }
                }
            }
        }

        let ref_r = if bg_opaque > 0 {
            bg_sum_r / bg_opaque as f64
        } else {
            255.0
        };
        let ref_g = if bg_opaque > 0 {
            bg_sum_g / bg_opaque as f64
        } else {
            255.0
        };
        let ref_b = if bg_opaque > 0 {
            bg_sum_b / bg_opaque as f64
        } else {
            255.0
        };
        let tol = f64::from(color_tol);

        let raw_obstacle = ensure_aligned_slice(&mut pool.u8_a, total, false);
        for (i, obstacle_px) in raw_obstacle[..total].iter_mut().enumerate() {
            let off = i * 4;
            let is_trans = rgba[off + 3] <= alpha_thresh;
            let is_bg = if target_mode == 0 {
                is_trans
            } else {
                let matches_color = bg_opaque > 0
                    && (f64::from(rgba[off]) - ref_r)
                        .abs()
                        .max((f64::from(rgba[off + 1]) - ref_g).abs())
                        .max((f64::from(rgba[off + 2]) - ref_b).abs())
                        <= tol;
                is_trans || matches_color
            };
            *obstacle_px = if is_bg { 0 } else { 255 };
        }

        let closed_obstacle = ensure_aligned_slice(&mut pool.u8_b, total, false);
        {
            let buf = ensure_aligned_slice(&mut pool.u8_c, padded, true);
            let prev = ensure_aligned_slice(&mut pool.i8_a, padded, false);
            close_obstacle_gaps_slices(raw_obstacle, buf, prev, closed_obstacle, w, h, r);
        }

        let flooded = ensure_aligned_slice(&mut pool.i8_b, total, true);
        let queue = ensure_aligned_slice(&mut pool.u32_a, total, false);
        let mut head = 0usize;
        let mut tail = 0usize;

        for &b_idx_u32 in boundary_indices.iter() {
            let b_idx = b_idx_u32 as usize;
            if closed_obstacle[b_idx] == 0 && flooded[b_idx] == 0 {
                flooded[b_idx] = 1;
                queue[tail] = b_idx_u32;
                tail += 1;
            }
        }
        if !hole_seeds.is_empty() {
            for y in 0..h {
                for x in 0..w {
                    let idx = y * w + x;
                    if hole_seeds[idx] == 0 {
                        continue;
                    }
                    for &(dx, dy) in &dirs {
                        let nx = x as isize + dx;
                        let ny = y as isize + dy;
                        if nx < 0 || ny < 0 || nx >= w as isize || ny >= h as isize {
                            continue;
                        }
                        let nidx = ny as usize * w + nx as usize;
                        if lasso_mask[nidx] > 0 && closed_obstacle[nidx] == 0 && flooded[nidx] == 0
                        {
                            flooded[nidx] = 1;
                            queue[tail] = nidx as u32;
                            tail += 1;
                        }
                    }
                }
            }
        }

        while head < tail {
            let curr = queue[head] as usize;
            head += 1;
            let cx = curr % w;
            let cy = curr / w;
            for &(dx, dy) in &dirs {
                let nx = cx as isize + dx;
                let ny = cy as isize + dy;
                if nx < 0 || ny < 0 || nx >= w as isize || ny >= h as isize {
                    continue;
                }
                let nidx = ny as usize * w + nx as usize;
                if lasso_mask[nidx] > 0 && closed_obstacle[nidx] == 0 && flooded[nidx] == 0 {
                    flooded[nidx] = 1;
                    queue[tail] = nidx as u32;
                    tail += 1;
                }
            }
        }

        out_mask[..total].fill(0);
        for i in 0..total {
            if lasso_mask[i] > 0 && flooded[i] == 0 {
                out_mask[i] = 255;
            }
        }

        if cutout_holes {
            let min_area = min_hole_area.max(1) as usize;
            let seen = ensure_aligned_slice(&mut pool.u8_c, total, true);
            let comp = queue;
            for s in 0..total {
                if out_mask[s] == 0 || raw_obstacle[s] > 0 || seen[s] != 0 {
                    continue;
                }
                let mut ch = 0usize;
                let mut ct = 0usize;
                seen[s] = 1;
                comp[ct] = s as u32;
                ct += 1;
                while ch < ct {
                    let curr = comp[ch] as usize;
                    ch += 1;
                    let cx = curr % w;
                    let cy = curr / w;
                    for &(dx, dy) in &dirs {
                        let nx = cx as isize + dx;
                        let ny = cy as isize + dy;
                        if nx < 0 || ny < 0 || nx >= w as isize || ny >= h as isize {
                            continue;
                        }
                        let nidx = ny as usize * w + nx as usize;
                        if out_mask[nidx] > 0 && raw_obstacle[nidx] == 0 && seen[nidx] == 0 {
                            seen[nidx] = 1;
                            comp[ct] = nidx as u32;
                            ct += 1;
                        }
                    }
                }
                if ct >= min_area {
                    for &p in &comp[..ct] {
                        out_mask[p as usize] = 0;
                    }
                }
            }
        }

        for i in 0..total {
            if out_mask[i] > 0 && raw_obstacle[i] == 0 && closed_obstacle[i] > 0 {
                let cx = i % w;
                let cy = i / w;
                for &(dx, dy) in &dirs {
                    let nx = cx as isize + dx;
                    let ny = cy as isize + dy;
                    if nx >= 0
                        && ny >= 0
                        && nx < w as isize
                        && ny < h as isize
                        && flooded[ny as usize * w + nx as usize] > 0
                    {
                        out_mask[i] = 0;
                        break;
                    }
                }
            }
        }

        let selected: u32 = out_mask[..total].iter().map(|&v| u32::from(v > 0)).sum();
        let visited = ensure_aligned_slice(&mut pool.u8_a, total, true);
        let hole_queue = ensure_aligned_slice(&mut pool.u32_a, total, false);
        let holes = count_interior_holes_slices(&out_mask[..total], visited, hole_queue, w, h);
        (selected, holes)
    });
    Ok([selected, holes])
}

#[derive(Clone, Copy)]
struct DiagGmmComp {
    log_weight_norm: f64,
    mr: f64,
    mg: f64,
    mb: f64,
    inv_vr: f64,
    inv_vg: f64,
    inv_vb: f64,
}

fn fit_deterministic_gmm(rgb: &[u8], indices: &[usize], rng_seed: i32) -> Vec<DiagGmmComp> {
    let count = indices.len();
    if count == 0 {
        return Vec::new();
    }
    let k = GRABCUT_K.min(count);
    let mut cr = [0.0f64; GRABCUT_K];
    let mut cg = [0.0f64; GRABCUT_K];
    let mut cb = [0.0f64; GRABCUT_K];

    let first_idx = indices[(rng_seed.unsigned_abs() as usize) % count] * 3;
    cr[0] = f64::from(rgb[first_idx]);
    cg[0] = f64::from(rgb[first_idx + 1]);
    cb[0] = f64::from(rgb[first_idx + 2]);

    let mut min_dist = vec![f64::INFINITY; count];
    let mut active_k = 1usize;
    for c in 1..k {
        let (pr, pg, pb) = (cr[c - 1], cg[c - 1], cb[c - 1]);
        let mut best_pos = None;
        let mut best_dist = 0.0f64;
        for (i, &px_idx) in indices.iter().enumerate() {
            let off = px_idx * 3;
            let dr = f64::from(rgb[off]) - pr;
            let dg = f64::from(rgb[off + 1]) - pg;
            let db = f64::from(rgb[off + 2]) - pb;
            let d2 = dr * dr + dg * dg + db * db;
            if d2 < min_dist[i] {
                min_dist[i] = d2;
            }
            if min_dist[i] > best_dist {
                best_dist = min_dist[i];
                best_pos = Some(i);
            }
        }
        let Some(pos) = best_pos else { break };
        if best_dist <= 1e-6 {
            break;
        }
        let off = indices[pos] * 3;
        cr[active_k] = f64::from(rgb[off]);
        cg[active_k] = f64::from(rgb[off + 1]);
        cb[active_k] = f64::from(rgb[off + 2]);
        active_k += 1;
    }

    let mut assign = vec![0usize; count];
    let mut sum_r = [0.0f64; GRABCUT_K];
    let mut sum_g = [0.0f64; GRABCUT_K];
    let mut sum_b = [0.0f64; GRABCUT_K];
    let mut counts = [0usize; GRABCUT_K];

    for _ in 0..6 {
        sum_r.fill(0.0);
        sum_g.fill(0.0);
        sum_b.fill(0.0);
        counts.fill(0);
        let mut changed = false;
        for (i, &px_idx) in indices.iter().enumerate() {
            let off = px_idx * 3;
            let (r, g, b) = (
                f64::from(rgb[off]),
                f64::from(rgb[off + 1]),
                f64::from(rgb[off + 2]),
            );
            let mut best_c = 0usize;
            let mut best_d = f64::INFINITY;
            for c in 0..active_k {
                let dr = r - cr[c];
                let dg = g - cg[c];
                let db = b - cb[c];
                let d2 = dr * dr + dg * dg + db * db;
                if d2 < best_d {
                    best_d = d2;
                    best_c = c;
                }
            }
            if assign[i] != best_c {
                assign[i] = best_c;
                changed = true;
            }
            sum_r[best_c] += r;
            sum_g[best_c] += g;
            sum_b[best_c] += b;
            counts[best_c] += 1;
        }
        for c in 0..active_k {
            if counts[c] > 0 {
                let inv = 1.0 / counts[c] as f64;
                cr[c] = sum_r[c] * inv;
                cg[c] = sum_g[c] * inv;
                cb[c] = sum_b[c] * inv;
            }
        }
        if !changed {
            break;
        }
    }

    let mut var_r = [0.0f64; GRABCUT_K];
    let mut var_g = [0.0f64; GRABCUT_K];
    let mut var_b = [0.0f64; GRABCUT_K];
    for (i, &px_idx) in indices.iter().enumerate() {
        let c = assign[i];
        let off = px_idx * 3;
        let dr = f64::from(rgb[off]) - cr[c];
        let dg = f64::from(rgb[off + 1]) - cg[c];
        let db = f64::from(rgb[off + 2]) - cb[c];
        var_r[c] += dr * dr;
        var_g[c] += dg * dg;
        var_b[c] += db * db;
    }

    let mut out = Vec::with_capacity(active_k);
    for c in 0..active_k {
        let n = counts[c];
        if n == 0 {
            continue;
        }
        let vr = (var_r[c] / n as f64).max(GRABCUT_MIN_VAR);
        let vg = (var_g[c] / n as f64).max(GRABCUT_MIN_VAR);
        let vb = (var_b[c] / n as f64).max(GRABCUT_MIN_VAR);
        let weight = n as f64 / count as f64;
        out.push(DiagGmmComp {
            log_weight_norm: weight.ln() - 0.5 * (vr.ln() + vg.ln() + vb.ln()),
            mr: cr[c],
            mg: cg[c],
            mb: cb[c],
            inv_vr: 1.0 / vr,
            inv_vg: 1.0 / vg,
            inv_vb: 1.0 / vb,
        });
    }
    out
}

fn gmm_neg_log_likelihood(comps: &[DiagGmmComp], r: f64, g: f64, b: f64) -> f64 {
    if comps.is_empty() {
        return 1e6;
    }
    let mut max_log = f64::NEG_INFINITY;
    let mut logs = [0.0f64; GRABCUT_K];
    for (i, comp) in comps.iter().enumerate() {
        let dr = r - comp.mr;
        let dg = g - comp.mg;
        let db = b - comp.mb;
        let lp = comp.log_weight_norm
            - 0.5 * (dr * dr * comp.inv_vr + dg * dg * comp.inv_vg + db * db * comp.inv_vb);
        logs[i] = lp;
        if lp > max_log {
            max_log = lp;
        }
    }
    let mut sum_exp = 0.0f64;
    for &lp in &logs[..comps.len()] {
        sum_exp += (lp - max_log).exp();
    }
    -(max_log + sum_exp.ln())
}

/// 결정적 5-성분 대각 GMM + Potts 인접 평활화 GrabCut (`studio-native-selection-raster-kernels.ts` 호환).
pub fn run_grabcut_potts_segmentation(
    rgb: &[u8],
    width: u32,
    height: u32,
    rect_xywh: [u32; 4],
    iter_count: u32,
    rng_seed: i32,
    out_labels: &mut [u8],
) -> Result<usize, DrawingCoreError> {
    let pixel_count = checked_pixel_count(width, height)?;
    let rgb_len = pixel_count
        .checked_mul(3)
        .ok_or(DrawingCoreError::InvalidDimensions { width, height })?;
    if rgb.len() < rgb_len || out_labels.len() < pixel_count {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: pixel_count,
            actual: out_labels.len(),
        });
    }
    let w = width as usize;
    let h = height as usize;
    out_labels[..pixel_count].fill(GC_BGD);

    let rx0 = (rect_xywh[0] as usize).min(w);
    let ry0 = (rect_xywh[1] as usize).min(h);
    let rx1 = (rect_xywh[0].saturating_add(rect_xywh[2]) as usize)
        .min(w)
        .max(rx0);
    let ry1 = (rect_xywh[1].saturating_add(rect_xywh[3]) as usize)
        .min(h)
        .max(ry0);

    for y in ry0..ry1 {
        let row = y * w;
        for x in rx0..rx1 {
            out_labels[row + x] = GC_PR_FGD;
        }
    }

    let mut pair_sum = 0.0f64;
    let mut pair_count = 0usize;
    for y in 0..h {
        let row = y * w;
        for x in 0..w {
            let idx = (row + x) * 3;
            if x + 1 < w {
                let rgt = idx + 3;
                let dr = f64::from(rgb[idx]) - f64::from(rgb[rgt]);
                let dg = f64::from(rgb[idx + 1]) - f64::from(rgb[rgt + 1]);
                let db = f64::from(rgb[idx + 2]) - f64::from(rgb[rgt + 2]);
                pair_sum += dr * dr + dg * dg + db * db;
                pair_count += 1;
            }
            if y + 1 < h {
                let dwn = idx + w * 3;
                let dr = f64::from(rgb[idx]) - f64::from(rgb[dwn]);
                let dg = f64::from(rgb[idx + 1]) - f64::from(rgb[dwn + 1]);
                let db = f64::from(rgb[idx + 2]) - f64::from(rgb[dwn + 2]);
                pair_sum += dr * dr + dg * dg + db * db;
                pair_count += 1;
            }
        }
    }
    let mean_d2 = if pair_count > 0 {
        pair_sum / pair_count as f64
    } else {
        0.0
    };
    let beta = if mean_d2 > 1e-6 {
        1.0 / (2.0 * mean_d2)
    } else {
        0.0
    };
    let gamma = 12.0f64;

    let mut bg_indices = Vec::with_capacity(pixel_count);
    let mut fg_indices = Vec::with_capacity(pixel_count);
    let mut fg_cost = vec![0.0f64; pixel_count];
    let mut bg_cost = vec![0.0f64; pixel_count];
    let mut state = vec![0u8; pixel_count];

    for _ in 0..iter_count.min(16) {
        bg_indices.clear();
        fg_indices.clear();
        for (i, &lbl) in out_labels[..pixel_count].iter().enumerate() {
            if lbl == GC_FGD || lbl == GC_PR_FGD {
                fg_indices.push(i);
            } else {
                bg_indices.push(i);
            }
        }
        if bg_indices.is_empty() || fg_indices.is_empty() {
            break;
        }
        let bg_gmm = fit_deterministic_gmm(rgb, &bg_indices, rng_seed);
        let fg_gmm = fit_deterministic_gmm(rgb, &fg_indices, rng_seed);

        state.fill(0);
        for y in ry0..ry1 {
            let row = y * w;
            for x in rx0..rx1 {
                let idx = row + x;
                let off = idx * 3;
                let (r, g, b) = (
                    f64::from(rgb[off]),
                    f64::from(rgb[off + 1]),
                    f64::from(rgb[off + 2]),
                );
                let fc = gmm_neg_log_likelihood(&fg_gmm, r, g, b);
                let bc = gmm_neg_log_likelihood(&bg_gmm, r, g, b);
                fg_cost[idx] = fc;
                bg_cost[idx] = bc;
                state[idx] = u8::from(fc < bc);
            }
        }

        for _sweep in 0..4 {
            for parity in 0..2usize {
                for y in ry0..ry1 {
                    let row = y * w;
                    let mut x = rx0 + ((y + rx0 + parity) & 1);
                    while x < rx1 {
                        let idx = row + x;
                        let off = idx * 3;
                        let (r, g, b) = (
                            f64::from(rgb[off]),
                            f64::from(rgb[off + 1]),
                            f64::from(rgb[off + 2]),
                        );
                        let mut smooth_fg = 0.0f64;
                        let mut smooth_bg = 0.0f64;
                        let neighbors = [
                            if x > 0 { Some(idx - 1) } else { None },
                            if x + 1 < w { Some(idx + 1) } else { None },
                            if y > 0 { Some(idx - w) } else { None },
                            if y + 1 < h { Some(idx + w) } else { None },
                        ];
                        for n_idx in neighbors.into_iter().flatten() {
                            let noff = n_idx * 3;
                            let dr = r - f64::from(rgb[noff]);
                            let dg = g - f64::from(rgb[noff + 1]);
                            let db = b - f64::from(rgb[noff + 2]);
                            let w_e = gamma * (-beta * (dr * dr + dg * dg + db * db)).exp();
                            if state[n_idx] == 1 {
                                smooth_bg += w_e;
                            } else {
                                smooth_fg += w_e;
                            }
                        }
                        state[idx] = u8::from(fg_cost[idx] + smooth_fg < bg_cost[idx] + smooth_bg);
                        x += 2;
                    }
                }
            }
        }

        for y in ry0..ry1 {
            let row = y * w;
            for x in rx0..rx1 {
                let idx = row + x;
                out_labels[idx] = if state[idx] == 1 {
                    GC_PR_FGD
                } else {
                    GC_PR_BGD
                };
            }
        }
    }

    let fg_total = out_labels[..pixel_count]
        .iter()
        .filter(|&&l| l == GC_FGD || l == GC_PR_FGD)
        .count();
    Ok(fg_total)
}
