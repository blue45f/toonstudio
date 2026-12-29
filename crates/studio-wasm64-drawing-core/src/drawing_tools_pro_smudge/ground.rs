//! 스머지 1/256 서브-LSB 잔차(`SmudgeRestTiles`), 2-tap 평균(`smudge-ground`), 균일 도장 리샘플러.

use crate::DrawingCoreError;

pub(super) const SMUDGE_MAX_RESAMPLED_POINTS: usize = 2_000;
pub(super) const SMUDGE_MAX_COORD: f64 = 1e7;
const SMUDGE_MAX_REST_TILE_SLOTS: usize = 65_536;
const SMUDGE_MOST_STRIDE: f64 = 512.0;
const SMUDGE_FINGER_TRAVEL_RATIO: f64 = 0.35;
pub(super) const SMUDGE_GROUND_MOST_DOUBLINGS: usize = 5;
pub(super) const SMUDGE_GROUND_SCALE: u32 = 256;
pub(super) const SMUDGE_GROUND_SHARE: f64 = 1.0 / (SMUDGE_GROUND_SCALE as f64);
pub(super) const SMUDGE_GROUND_OPAQUE: u32 = 255 * SMUDGE_GROUND_SCALE;
const SMUDGE_REST_TILE_SHIFT: usize = 6;
const SMUDGE_REST_TILE_MASK: usize = (1 << SMUDGE_REST_TILE_SHIFT) - 1;
const SMUDGE_REST_TILE_BYTES: usize = 64 * 64 * 4;

pub(super) struct SmudgeRestTiles {
    tiles_x: usize,
    pages: Vec<Option<Box<[i8]>>>,
}

impl SmudgeRestTiles {
    pub(super) fn new(w: usize, h: usize) -> Result<Self, DrawingCoreError> {
        let tile_side = SMUDGE_REST_TILE_MASK + 1;
        let tiles_x = w.div_ceil(tile_side);
        let tiles_y = h.div_ceil(tile_side);
        let slots = tiles_x
            .checked_mul(tiles_y)
            .filter(|&n| n <= SMUDGE_MAX_REST_TILE_SLOTS)
            .ok_or(DrawingCoreError::VirtualAddressSpaceExhausted)?;
        Ok(Self {
            tiles_x,
            pages: (0..slots).map(|_| None).collect(),
        })
    }

    #[inline]
    pub(super) fn tile_index_and_offset(&self, x: usize, y: usize) -> (usize, usize) {
        let tile_idx = (y >> SMUDGE_REST_TILE_SHIFT) * self.tiles_x + (x >> SMUDGE_REST_TILE_SHIFT);
        let tile_at =
            (((y & SMUDGE_REST_TILE_MASK) << SMUDGE_REST_TILE_SHIFT) | (x & SMUDGE_REST_TILE_MASK))
                << 2;
        (tile_idx, tile_at)
    }

    #[inline]
    pub(super) fn read_rem4(&self, x: usize, y: usize) -> [i8; 4] {
        let (tile_idx, tile_at) = self.tile_index_and_offset(x, y);
        match self.pages[tile_idx].as_deref() {
            Some(page) => [
                page[tile_at],
                page[tile_at + 1],
                page[tile_at + 2],
                page[tile_at + 3],
            ],
            None => [0; 4],
        }
    }

    #[inline]
    fn ensure_page_mut(&mut self, tile_idx: usize) -> &mut [i8] {
        self.pages[tile_idx]
            .get_or_insert_with(|| vec![0i8; SMUDGE_REST_TILE_BYTES].into_boxed_slice())
    }

    #[inline]
    pub(super) fn write_rem_ch(&mut self, tile_idx: usize, tile_at: usize, rem: i8) {
        if rem != 0 || self.pages[tile_idx].is_some() {
            self.ensure_page_mut(tile_idx)[tile_at] = rem;
        }
    }

    #[inline]
    pub(super) fn write_rem_rgb(&mut self, x: usize, y: usize, rem: [i8; 3]) {
        let (tile_idx, tile_at) = self.tile_index_and_offset(x, y);
        if rem != [0; 3] || self.pages[tile_idx].is_some() {
            let page = self.ensure_page_mut(tile_idx);
            page[tile_at..tile_at + 3].copy_from_slice(&rem);
        }
    }

    #[inline]
    pub(super) fn write_rem_rgba(&mut self, x: usize, y: usize, rem: [i8; 4]) {
        let (tile_idx, tile_at) = self.tile_index_and_offset(x, y);
        if rem != [0; 4] || self.pages[tile_idx].is_some() {
            let page = self.ensure_page_mut(tile_idx);
            page[tile_at..tile_at + 4].copy_from_slice(&rem);
        }
    }
}

#[inline]
pub(super) fn clamp01(v: f64) -> f64 {
    if !v.is_finite() {
        0.0
    } else {
        v.clamp(0.0, 1.0)
    }
}

#[inline]
pub(super) fn nearest_pixel(value: f64) -> i64 {
    (value + 0.5 + 1e-6).floor() as i64
}

#[inline]
pub(super) fn comes_straight(before: Option<[f64; 2]>, prev: [f64; 2], curr: [f64; 2]) -> bool {
    let Some(b) = before else {
        return false;
    };
    let from_x = prev[0] - b[0];
    let from_y = prev[1] - b[1];
    let to_x = curr[0] - prev[0];
    let to_y = curr[1] - prev[1];
    from_x * to_x + from_y * to_y > 0.9 * from_x.hypot(from_y) * to_x.hypot(to_y)
}

#[inline]
pub(super) fn smudge_stride(radius_px: f64) -> f64 {
    let ratio = 0.15_f64
        .max((radius_px / 400.0).min(0.25))
        .max((radius_px / 1600.0).min(0.35));
    (radius_px * ratio).min(SMUDGE_MOST_STRIDE)
}

#[inline]
pub(super) fn smudge_finger_mix(
    amount: f64,
    decay: f64,
    travelled: f64,
    stride: f64,
    radius: f64,
) -> f64 {
    let reference = radius * SMUDGE_FINGER_TRAVEL_RATIO;
    let mix =
        1.0 - (1.0 - amount * (1.0 - decay).powf(travelled / reference)).powf(stride / reference);
    if mix > 1e-5 {
        mix
    } else {
        0.0
    }
}

#[inline]
pub(super) fn exactly_f64(byte: u8, rem: i8) -> f64 {
    ((i32::from(byte) << 8) + i32::from(rem)) as f64 / 256.0
}

#[inline]
pub(super) fn quantize_rest_f64(value: f64) -> (u8, i8) {
    let clamped = value.clamp(0.0, 255.0);
    let fine = (clamped * 256.0 + 0.5).trunc() as i32;
    let whole = (fine + 128) >> 8;
    let rem = (fine - (whole << 8)) as i8;
    (whole.clamp(0, 255) as u8, rem)
}

#[inline]
fn half_shift(shift: i64) -> i64 {
    shift.signum() * ((shift.abs() + 1) / 2)
}

fn split_shift(
    shift_x: i64,
    shift_y: i64,
    across: isize,
    doublings: u32,
    steps: &mut [isize; SMUDGE_GROUND_MOST_DOUBLINGS],
) -> isize {
    let wide = shift_x.abs() as f64;
    let size = (shift_x.abs() + shift_y.abs()) as f64;
    let sx_sign = shift_x.signum() as isize;
    let sy_sign = shift_y.signum() as isize;
    let offset = |cells: i64, x: i64| -> isize {
        sy_sign * ((cells - x) as isize) * across + sx_sign * (x as isize)
    };
    let first = (size / ((1u64 << (doublings + 1)) as f64) + 0.5).floor() as i64;
    let first_x = (((first as f64) * wide) / size + 0.5).floor() as i64;
    let length = (size as i64) - 2 * first;
    let length_x = (wide as i64) - 2 * first_x;
    let mut gone = 0i64;
    let mut gone_x = 0i64;
    for at in (1..=doublings).rev() {
        let num = ((length - gone) as f64) * ((1u64 << (at - 1)) as f64);
        let den = ((1u64 << at) - 1) as f64;
        let step = (num / den + 0.5).floor() as i64;
        gone += step;
        let reached_x = if length == 0 {
            0
        } else {
            (((gone as f64) * (length_x as f64)) / (length as f64) + 0.5).floor() as i64
        };
        steps[(at - 1) as usize] = offset(step, reached_x - gone_x);
        gone_x = reached_x;
    }
    offset(first, first_x)
}

pub(super) struct GroundOffsets {
    pub(super) left: i64,
    pub(super) top: i64,
    pub(super) across: usize,
    pub(super) near: isize,
    pub(super) far: isize,
    pub(super) behind: isize,
}

fn checked_ground_dims(
    min_x: i64,
    min_y: i64,
    max_x: i64,
    max_y: i64,
    dx: i64,
    dy: i64,
) -> Option<(i64, i64, usize, usize, usize)> {
    let dx2 = dx.checked_mul(2)?;
    let dy2 = dy.checked_mul(2)?;
    let left = min_x.checked_add(0.min(dx2))?;
    let top = min_y.checked_add(0.min(dy2))?;
    let across = usize::try_from((max_x - min_x + 1).checked_add(dx2.checked_abs()?)?).ok()?;
    let down = usize::try_from((max_y - min_y + 1).checked_add(dy2.checked_abs()?)?).ok()?;
    Some((left, top, across, down, across.checked_mul(down)?))
}

#[allow(clippy::too_many_arguments)]
pub(super) fn take_smudge_ground(
    rgba: &[u8],
    w_i: i64,
    h_i: i64,
    min_x: i64,
    min_y: i64,
    max_x: i64,
    max_y: i64,
    shift_x: i64,
    shift_y: i64,
    straight: bool,
    held: &mut [u8],
    red_blue: &mut [u32],
    green_alpha: &mut [u32],
) -> Result<GroundOffsets, DrawingCoreError> {
    let pull_x = if straight {
        shift_x
    } else {
        half_shift(shift_x)
    };
    let pull_y = if straight {
        shift_y
    } else {
        half_shift(shift_y)
    };
    let Some((left, top, across, down, count)) =
        checked_ground_dims(min_x, min_y, max_x, max_y, pull_x, pull_y).filter(|&(_, _, _, _, c)| {
            c <= red_blue.len()
                && c <= green_alpha.len()
                && c.checked_mul(4).is_some_and(|b| b <= held.len())
        })
    else {
        return Err(DrawingCoreError::VirtualAddressSpaceExhausted);
    };
    let from = left.max(0);
    let to = w_i.min(left + across as i64);
    let w_u = w_i as usize;

    for row in 0..down {
        let clamped_y = (top + row as i64).clamp(0, h_i - 1) as usize;
        let line_off = clamped_y * w_u;
        let start = row * across;
        let first = start + (from - left) as usize;
        let end = start + (to - left) as usize;
        let src_start = (line_off + from as usize) * 4;
        let src_end = (line_off + to as usize) * 4;
        held[first * 4..end * 4].copy_from_slice(&rgba[src_start..src_end]);
        if first > start {
            let edge = [
                held[first * 4],
                held[first * 4 + 1],
                held[first * 4 + 2],
                held[first * 4 + 3],
            ];
            for px in held[start * 4..first * 4].as_chunks_mut::<4>().0 {
                *px = edge;
            }
        }
        if end < start + across {
            let last_off = (end - 1) * 4;
            let edge = [
                held[last_off],
                held[last_off + 1],
                held[last_off + 2],
                held[last_off + 3],
            ];
            for px in held[end * 4..(start + across) * 4].as_chunks_mut::<4>().0 {
                *px = edge;
            }
        }
    }

    let cells = pull_x.abs() + pull_y.abs();
    let doublings = if cells < 2 {
        0
    } else {
        SMUDGE_GROUND_MOST_DOUBLINGS.min((64 - (cells as u64).leading_zeros()) as usize)
    };
    let fine = SMUDGE_GROUND_SCALE >> doublings;

    for (at, px) in held[..count * 4].as_chunks::<4>().0.iter().enumerate() {
        let a = px[3];
        if a == 255 {
            red_blue[at] = (u32::from(px[0]) * fine) | ((u32::from(px[2]) * fine) << 16);
            green_alpha[at] = (u32::from(px[1]) * fine) | ((255 * fine) << 16);
        } else {
            let scale = (f64::from(a) * (fine as f64)) / 255.0;
            let rp = (f64::from(px[0]) * scale + 0.5).floor() as u32;
            let gp = (f64::from(px[1]) * scale + 0.5).floor() as u32;
            let bp = (f64::from(px[2]) * scale + 0.5).floor() as u32;
            let ap = u32::from(a) * fine;
            red_blue[at] = rp | (bp << 16);
            green_alpha[at] = gp | (ap << 16);
        }
    }

    let behind = (shift_y as isize) * (across as isize) + (shift_x as isize);
    let pull = (pull_y as isize) * (across as isize) + (pull_x as isize);
    if doublings == 0 {
        return Ok(GroundOffsets {
            left,
            top,
            across,
            near: pull,
            far: pull,
            behind,
        });
    }

    let mut steps = [0isize; SMUDGE_GROUND_MOST_DOUBLINGS];
    let near = split_shift(pull_x, pull_y, across as isize, doublings as u32, &mut steps);
    let far = near + pull;
    for &step in &steps[..doublings] {
        if step > 0 {
            let s = step as usize;
            let last = count.saturating_sub(s);
            for to in 0..last {
                red_blue[to] = red_blue[to].wrapping_add(red_blue[to + s]);
                green_alpha[to] = green_alpha[to].wrapping_add(green_alpha[to + s]);
            }
        } else if step < 0 {
            let s = (-step) as usize;
            for to in (s..count).rev() {
                red_blue[to] = red_blue[to].wrapping_add(red_blue[to - s]);
                green_alpha[to] = green_alpha[to].wrapping_add(green_alpha[to - s]);
            }
        } else {
            for to in 0..count {
                red_blue[to] = red_blue[to].wrapping_mul(2);
                green_alpha[to] = green_alpha[to].wrapping_mul(2);
            }
        }
    }

    Ok(GroundOffsets {
        left,
        top,
        across,
        near,
        far,
        behind,
    })
}

/// 균일 필압·단일 붓끝용 `createRetouchDabPath` 동치 리샘플러.
pub(super) fn resample_smudge_dabs(
    points_xy: &[[f32; 2]],
    step: f64,
) -> Result<Vec<[f64; 2]>, DrawingCoreError> {
    let safe_step = if step.is_finite() && step > 0.0 {
        step
    } else {
        1.0
    };
    let mut dabs = Vec::with_capacity(points_xy.len().min(SMUDGE_MAX_RESAMPLED_POINTS));
    let mut from: Option<[f64; 2]> = None;
    let mut carried = 0.0_f64;
    let mut last: Option<[f64; 2]> = None;
    let mut ended = false;

    for given in points_xy {
        let pt = [f64::from(given[0]), f64::from(given[1])];
        if !(pt[0].abs() <= SMUDGE_MAX_COORD && pt[1].abs() <= SMUDGE_MAX_COORD) {
            return Err(DrawingCoreError::InvalidParameter { name: "points_xy" });
        }
        if ended {
            break;
        }
        last = Some(pt);
        let Some(prev) = from else {
            from = Some(pt);
            dabs.push(pt);
            continue;
        };
        let len = (pt[0] - prev[0]).hypot(pt[1] - prev[1]);
        if len > 0.0 && len.is_finite() {
            let mut traveled = safe_step - carried;
            while traveled <= len && dabs.len() < SMUDGE_MAX_RESAMPLED_POINTS {
                let t = traveled / len;
                dabs.push([prev[0] + (pt[0] - prev[0]) * t, prev[1] + (pt[1] - prev[1]) * t]);
                traveled += safe_step;
            }
            if dabs.len() >= SMUDGE_MAX_RESAMPLED_POINTS {
                ended = true;
                continue;
            }
            carried = len - (traveled - safe_step);
        }
        from = Some(pt);
    }

    if !ended {
        if let (Some(&tail), Some(end_pt)) = (dabs.last(), last) {
            if (tail[0] != end_pt[0] || tail[1] != end_pt[1])
                && dabs.len() < SMUDGE_MAX_RESAMPLED_POINTS
            {
                dabs.push(end_pt);
            }
        }
    }
    Ok(dabs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ground_rejects_non_finite_huge_coords_and_tile_overflow() {
        assert!(matches!(
            resample_smudge_dabs(&[[0.0, 0.0], [f32::INFINITY, 0.0]], 1.0),
            Err(DrawingCoreError::InvalidParameter { name: "points_xy" })
        ));
        assert!(matches!(
            resample_smudge_dabs(&[[f32::NAN, 0.0], [4.0, 0.0]], 1.0),
            Err(DrawingCoreError::InvalidParameter { name: "points_xy" })
        ));
        assert!(matches!(
            resample_smudge_dabs(&[[0.0, 0.0], [2e7, 0.0]], 1.0),
            Err(DrawingCoreError::InvalidParameter { name: "points_xy" })
        ));
        assert!(matches!(
            SmudgeRestTiles::new(1, 1 << 29),
            Err(DrawingCoreError::VirtualAddressSpaceExhausted)
        ));
    }
}
