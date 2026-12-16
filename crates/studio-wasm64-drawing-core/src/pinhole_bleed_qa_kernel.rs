//! 웹툰 채색·마감 자동 검수용 미채색 구멍·컬러 블리드 스캔 및 다수결 Auto-Seal 순수 안전 Rust 커널.

#![deny(unsafe_code)]

use crate::{checked_pixel_count, checked_rgba_len, DrawingCoreError};

pub const PINHOLE_BLEED_RECORD_STRIDE: usize = 13;
pub const PINHOLE_BLEED_SUMMARY_LEN: usize = 11;

#[inline]
fn pixel_luminance_255(r: u8, g: u8, b: u8) -> f64 {
    0.2126 * f64::from(r) + 0.7152 * f64::from(g) + 0.0722 * f64::from(b)
}

/* -------------------------------------------------------------------------- */
/* 3. 웹툰 핀홀(1..24px 미만)·컬러 블리드(1..8px) 스캔 및 다수결 자동 봉합    */
/* -------------------------------------------------------------------------- */

#[inline]
fn rel_luminance_01(r: u8, g: u8, b: u8) -> f64 {
    pixel_luminance_255(r, g, b) / 255.0
}

#[inline]
fn classify_unfilled(flat_rgba: &[u8], idx: usize, flat_a_th: u8, white_lum_th: f64) -> u8 {
    let off = idx * 4;
    if flat_rgba[off + 3] < flat_a_th {
        1
    } else if rel_luminance_01(flat_rgba[off], flat_rgba[off + 1], flat_rgba[off + 2])
        > white_lum_th
    {
        2
    } else {
        0
    }
}

fn pick_majority_rgba(rgba: &[u8], indices: &[usize]) -> [u8; 4] {
    let mut entries: Vec<(u32, u32, [u8; 4])> = Vec::new();
    for &idx in indices {
        let off = idx * 4;
        let (r, g, b, a) = (rgba[off], rgba[off + 1], rgba[off + 2], rgba[off + 3]);
        let key = (u32::from(r) << 16) | (u32::from(g) << 8) | u32::from(b);
        if let Some(found) = entries.iter_mut().find(|e| e.0 == key) {
            found.1 += 1;
            if a > found.2[3] {
                found.2[3] = a;
            }
        } else {
            entries.push((key, 1, [r, g, b, a]));
        }
    }
    let mut best: Option<(u32, [u8; 4])> = None;
    for &(_, count, col) in &entries {
        match best {
            None => best = Some((count, col)),
            Some((bc, bcol)) if count > bc || (count == bc && col[3] > bcol[3]) => {
                best = Some((count, col));
            }
            _ => {}
        }
    }
    best.map_or([0, 0, 0, 0], |x| x.1)
}

fn bbox_and_center(indices: &[usize], w: usize) -> (usize, usize, usize, usize, f32, f32) {
    let mut min_x = usize::MAX;
    let mut min_y = usize::MAX;
    let mut max_x = 0usize;
    let mut max_y = 0usize;
    let mut sum_x = 0usize;
    let mut sum_y = 0usize;
    for &idx in indices {
        let x = idx % w;
        let y = idx / w;
        min_x = min_x.min(x);
        min_y = min_y.min(y);
        max_x = max_x.max(x);
        max_y = max_y.max(y);
        sum_x += x;
        sum_y += y;
    }
    let cnt = indices.len().max(1) as f64;
    let cx = (((sum_x as f64) / cnt * 10.0).round() / 10.0) as f32;
    let cy = (((sum_y as f64) / cnt * 10.0).round() / 10.0) as f32;
    (min_x, min_y, max_x, max_y, cx, cy)
}

/// 핀홀·블리드 검출 및 선택적 1-클릭 Auto-Seal + Auto-Trim 실행.
#[allow(clippy::too_many_arguments)]
pub fn scan_and_seal_pinhole_bleed_rgba(
    auto_seal: bool,
    lineart_rgba: &[u8],
    flat_rgba: &[u8],
    width: u32,
    height: u32,
    opts_9: &[f32; 9],
    out_defect_map: &mut [i32],
    out_records: &mut [f32],
    mut out_rgba: Option<&mut [u8]>,
) -> Result<[u32; PINHOLE_BLEED_SUMMARY_LEN], DrawingCoreError> {
    let total_px = checked_pixel_count(width, height)?;
    let rgba_len = checked_rgba_len(width, height)?;
    if lineart_rgba.len() < rgba_len
        || flat_rgba.len() < rgba_len
        || out_defect_map.len() < total_px
    {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: rgba_len,
            actual: lineart_rgba.len().min(flat_rgba.len()),
        });
    }
    if let Some(ref dst) = out_rgba {
        if dst.len() < rgba_len {
            return Err(DrawingCoreError::BufferLengthMismatch {
                expected: rgba_len,
                actual: dst.len(),
            });
        }
    }

    out_defect_map[..total_px].fill(0);
    if let Some(ref mut dst) = out_rgba {
        dst[..rgba_len].copy_from_slice(&flat_rgba[..rgba_len]);
    }

    let line_a_th = opts_9[0].round().clamp(1.0, 255.0) as u8;
    let line_max_lum = f64::from(opts_9[1]).clamp(0.05, 0.99);
    let flat_a_th = opts_9[2].round().clamp(1.0, 255.0) as u8;
    let white_lum_th = f64::from(opts_9[3]).clamp(0.8, 1.0);
    let min_pin_px = opts_9[4].round().clamp(1.0, 256.0) as usize;
    let max_pin_px = (opts_9[5].round().clamp(2.0, 1024.0) as usize).max(min_pin_px + 1);
    let min_bleed_d = f64::from(opts_9[6]).clamp(1.0, 32.0);
    let max_bleed_d = f64::from(opts_9[7]).clamp(1.0, 64.0).max(min_bleed_d);
    let max_gap_d = f64::from(opts_9[8]).clamp(1.0, 8.0);

    let mut lineart_mask = vec![0u8; total_px];
    let mut lineart_px_cnt = 0u32;
    for (idx, mask_px) in lineart_mask.iter_mut().enumerate() {
        let off = idx * 4;
        if lineart_rgba[off + 3] >= line_a_th
            && rel_luminance_01(
                lineart_rgba[off],
                lineart_rgba[off + 1],
                lineart_rgba[off + 2],
            ) <= line_max_lum
        {
            *mask_px = 1;
            lineart_px_cnt += 1;
        }
    }
    if lineart_px_cnt == 0 {
        return Ok([0; PINHOLE_BLEED_SUMMARY_LEN]);
    }

    let w = width as usize;
    let h = height as usize;
    let w_i = w as isize;
    let h_i = h as isize;
    const NB4: [(isize, isize); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
    const NB8: [(isize, isize); 8] = [
        (1, 0),
        (-1, 0),
        (0, 1),
        (0, -1),
        (1, 1),
        (1, -1),
        (-1, 1),
        (-1, -1),
    ];

    let mut exterior_mask = vec![0u8; total_px];
    let mut queue = vec![0usize; total_px];
    let mut head = 0usize;
    let mut tail = 0usize;
    let mut enqueue_border = |x: usize, y: usize| {
        let idx = y * w + x;
        if lineart_mask[idx] == 0 && exterior_mask[idx] == 0 {
            exterior_mask[idx] = 1;
            queue[tail] = idx;
            tail += 1;
        }
    };
    for x in 0..w {
        enqueue_border(x, 0);
        if h > 1 {
            enqueue_border(x, h - 1);
        }
    }
    for y in 1..h.saturating_sub(1) {
        enqueue_border(0, y);
        if w > 1 {
            enqueue_border(w - 1, y);
        }
    }
    while head < tail {
        let cur = queue[head];
        head += 1;
        let cx = (cur % w) as isize;
        let cy = (cur / w) as isize;
        for (dx, dy) in NB4 {
            let (nx, ny) = (cx + dx, cy + dy);
            if nx < 0 || nx >= w_i || ny < 0 || ny >= h_i {
                continue;
            }
            let n_idx = (ny as usize) * w + (nx as usize);
            if lineart_mask[n_idx] == 0 && exterior_mask[n_idx] == 0 {
                exterior_mask[n_idx] = 1;
                queue[tail] = n_idx;
                tail += 1;
            }
        }
    }

    let interior_px_cnt = (0..total_px)
        .filter(|&i| lineart_mask[i] == 0 && exterior_mask[i] == 0)
        .count() as u32;

    let max_rec = out_records.len() / PINHOLE_BLEED_RECORD_STRIDE;
    let mut rec_written = 0usize;
    let mut visited = vec![0u8; total_px];
    let mut pinholes: Vec<(Vec<usize>, usize, usize, usize, usize)> = Vec::new();
    let mut total_pin_px = 0u32;

    for start in 0..total_px {
        if visited[start] != 0 || lineart_mask[start] != 0 || exterior_mask[start] != 0 {
            continue;
        }
        if classify_unfilled(flat_rgba, start, flat_a_th, white_lum_th) == 0 {
            continue;
        }
        let (mut qh, mut qt) = (0usize, 0usize);
        visited[start] = 1;
        queue[qt] = start;
        qt += 1;
        let mut comp = Vec::new();
        let (mut has_trans, mut has_white) = (false, false);

        while qh < qt {
            let cur = queue[qh];
            qh += 1;
            comp.push(cur);
            match classify_unfilled(flat_rgba, cur, flat_a_th, white_lum_th) {
                1 => has_trans = true,
                2 => has_white = true,
                _ => {}
            }
            let cx = (cur % w) as isize;
            let cy = (cur / w) as isize;
            for (dx, dy) in NB4 {
                let (nx, ny) = (cx + dx, cy + dy);
                if nx < 0 || nx >= w_i || ny < 0 || ny >= h_i {
                    continue;
                }
                let n_idx = (ny as usize) * w + (nx as usize);
                if visited[n_idx] != 0 || lineart_mask[n_idx] != 0 || exterior_mask[n_idx] != 0 {
                    continue;
                }
                if classify_unfilled(flat_rgba, n_idx, flat_a_th, white_lum_th) != 0 {
                    visited[n_idx] = 1;
                    queue[qt] = n_idx;
                    qt += 1;
                }
            }
        }

        if comp.len() >= min_pin_px && comp.len() < max_pin_px {
            let pin_id = (pinholes.len() + 1) as i32;
            for &idx in &comp {
                out_defect_map[idx] = pin_id;
            }
            let (min_x, min_y, max_x, max_y, cx, cy) = bbox_and_center(&comp, w);
            let reason = if has_trans && has_white {
                2.0
            } else if has_white {
                1.0
            } else {
                0.0
            };
            if rec_written < max_rec {
                let r = rec_written * PINHOLE_BLEED_RECORD_STRIDE;
                out_records[r..r + PINHOLE_BLEED_RECORD_STRIDE].copy_from_slice(&[
                    0.0,
                    comp.len() as f32,
                    min_x as f32,
                    min_y as f32,
                    max_x as f32,
                    max_y as f32,
                    cx,
                    cy,
                    reason,
                    0.0,
                    0.0,
                    0.0,
                    0.0,
                ]);
                rec_written += 1;
            }
            total_pin_px += comp.len() as u32;
            pinholes.push((comp, min_x, min_y, max_x, max_y));
        }
    }

    let max_expand = (max_bleed_d.ceil() as i32) + 2;
    let mut dist = vec![f32::INFINITY; total_px];
    let mut seed_x = vec![0i32; total_px];
    let mut seed_y = vec![0i32; total_px];
    let mut depth = vec![-1i32; total_px];
    let mut dq = std::collections::VecDeque::with_capacity(total_px / 4 + 16);

    for (idx, &lm) in lineart_mask.iter().enumerate() {
        if lm == 1 {
            dist[idx] = 0.0;
            seed_x[idx] = (idx % w) as i32;
            seed_y[idx] = (idx / w) as i32;
            depth[idx] = 0;
            dq.push_back(idx);
        }
    }
    while let Some(cur) = dq.pop_front() {
        let cd = depth[cur];
        if cd >= max_expand {
            continue;
        }
        let cx = (cur % w) as isize;
        let cy = (cur / w) as isize;
        let (sx, sy) = (seed_x[cur], seed_y[cur]);
        for (dx, dy) in NB8 {
            let (nx, ny) = (cx + dx, cy + dy);
            if nx < 0 || nx >= w_i || ny < 0 || ny >= h_i {
                continue;
            }
            let n_idx = (ny as usize) * w + (nx as usize);
            let cand_d = f64::from((nx as i32) - sx).hypot(f64::from((ny as i32) - sy)) as f32;
            if f64::from(cand_d) + 1e-4 < f64::from(dist[n_idx]) {
                dist[n_idx] = cand_d;
                seed_x[n_idx] = sx;
                seed_y[n_idx] = sy;
                depth[n_idx] = cd + 1;
                dq.push_back(n_idx);
            }
        }
    }

    visited.fill(0);
    let mut bleeds: Vec<Vec<usize>> = Vec::new();
    let mut total_bleed_px = 0u32;

    for start in 0..total_px {
        if visited[start] != 0 || exterior_mask[start] == 0 || flat_rgba[start * 4 + 3] < flat_a_th
        {
            continue;
        }
        let (mut qh, mut qt) = (0usize, 0usize);
        visited[start] = 1;
        queue[qt] = start;
        qt += 1;
        let mut comp = Vec::new();
        let mut min_d = f64::INFINITY;
        let mut max_d = 0.0_f64;

        while qh < qt {
            let cur = queue[qh];
            qh += 1;
            comp.push(cur);
            let d = f64::from(dist[cur]);
            if d < min_d {
                min_d = d;
            }
            if d > max_d {
                max_d = d;
            }
            let cx = (cur % w) as isize;
            let cy = (cur / w) as isize;
            for (dx, dy) in NB8 {
                let (nx, ny) = (cx + dx, cy + dy);
                if nx < 0 || nx >= w_i || ny < 0 || ny >= h_i {
                    continue;
                }
                let n_idx = (ny as usize) * w + (nx as usize);
                if visited[n_idx] == 0
                    && exterior_mask[n_idx] != 0
                    && flat_rgba[n_idx * 4 + 3] >= flat_a_th
                {
                    visited[n_idx] = 1;
                    queue[qt] = n_idx;
                    qt += 1;
                }
            }
        }

        if min_d.is_finite()
            && max_d.is_finite()
            && min_d <= max_gap_d + 0.05
            && max_d >= min_bleed_d - 0.05
            && max_d <= max_bleed_d + 0.05
        {
            let bleed_id = -((bleeds.len() + 1) as i32);
            for &idx in &comp {
                out_defect_map[idx] = bleed_id;
            }
            let (min_x, min_y, max_x, max_y, cx, cy) = bbox_and_center(&comp, w);
            let protrusion = ((max_d + 0.5).floor()).clamp(1.0, max_bleed_d);
            let dom = pick_majority_rgba(flat_rgba, &comp);
            if rec_written < max_rec {
                let r = rec_written * PINHOLE_BLEED_RECORD_STRIDE;
                out_records[r..r + PINHOLE_BLEED_RECORD_STRIDE].copy_from_slice(&[
                    1.0,
                    comp.len() as f32,
                    min_x as f32,
                    min_y as f32,
                    max_x as f32,
                    max_y as f32,
                    cx,
                    cy,
                    protrusion as f32,
                    f32::from(dom[0]),
                    f32::from(dom[1]),
                    f32::from(dom[2]),
                    f32::from(dom[3]),
                ]);
                rec_written += 1;
            }
            total_bleed_px += comp.len() as u32;
            bleeds.push(comp);
        }
    }

    let mut sealed_pin_cnt = 0u32;
    let mut sealed_px_cnt = 0u32;
    let mut trimmed_bleed_cnt = 0u32;
    let mut trimmed_px_cnt = 0u32;
    let mut unresolved_cnt = 0u32;

    if auto_seal {
        if let Some(ref mut dst) = out_rgba {
            for (pin_idx, (comp, min_x, min_y, max_x, max_y)) in pinholes.iter().enumerate() {
                let pin_tag = (pin_idx + 1) as i32;
                let mut donors = Vec::new();
                for &idx in comp {
                    let cx = (idx % w) as isize;
                    let cy = (idx / w) as isize;
                    for (dx, dy) in NB8 {
                        let (nx, ny) = (cx + dx, cy + dy);
                        if nx < 0 || nx >= w_i || ny < 0 || ny >= h_i {
                            continue;
                        }
                        let n_idx = (ny as usize) * w + (nx as usize);
                        if out_defect_map[n_idx] == pin_tag
                            || lineart_mask[n_idx] == 1
                            || exterior_mask[n_idx] == 1
                        {
                            continue;
                        }
                        if classify_unfilled(flat_rgba, n_idx, flat_a_th, white_lum_th) == 0 {
                            donors.push(n_idx);
                        }
                    }
                }
                if donors.is_empty() {
                    for radius in 2..=4usize {
                        let x0 = min_x.saturating_sub(radius);
                        let x1 = (*max_x + radius).min(w - 1);
                        let y0 = min_y.saturating_sub(radius);
                        let y1 = (*max_y + radius).min(h - 1);
                        for y in y0..=y1 {
                            for x in x0..=x1 {
                                let n_idx = y * w + x;
                                if out_defect_map[n_idx] == pin_tag
                                    || lineart_mask[n_idx] == 1
                                    || exterior_mask[n_idx] == 1
                                {
                                    continue;
                                }
                                if classify_unfilled(flat_rgba, n_idx, flat_a_th, white_lum_th) == 0
                                {
                                    donors.push(n_idx);
                                }
                            }
                        }
                        if !donors.is_empty() {
                            break;
                        }
                    }
                }
                if donors.is_empty() {
                    unresolved_cnt += 1;
                    continue;
                }
                let mut donor_col = pick_majority_rgba(flat_rgba, &donors);
                donor_col[3] = 255;
                for &idx in comp {
                    let off = idx * 4;
                    if dst[off..off + 4] != donor_col {
                        dst[off..off + 4].copy_from_slice(&donor_col);
                        sealed_px_cnt += 1;
                    }
                }
                sealed_pin_cnt += 1;
            }

            for comp in &bleeds {
                for &idx in comp {
                    let off = idx * 4;
                    if dst[off..off + 4] != [0, 0, 0, 0] {
                        dst[off..off + 4].copy_from_slice(&[0, 0, 0, 0]);
                        trimmed_px_cnt += 1;
                    }
                }
                trimmed_bleed_cnt += 1;
            }
        }
    }

    Ok([
        lineart_px_cnt,
        interior_px_cnt,
        pinholes.len() as u32,
        bleeds.len() as u32,
        total_pin_px,
        total_bleed_px,
        sealed_pin_cnt,
        sealed_px_cnt,
        trimmed_bleed_cnt,
        trimmed_px_cnt,
        unresolved_cnt,
    ])
}
