//! LT 선화 파이프라인용 스레드 로컬 재사용 행(Row) 스크래치 버퍼 및 슬라이딩 행 커널.
//!
//! - 분리 박스 블러(`radius <= 2`): 전체 프레임(`H*W`) 중간 버퍼 대신 5행 슬라이딩 링 버퍼를 재사용한다.
//! - 원근 깊이 3채널: 3행 슬라이딩 클램프 `f64` 행 버퍼로 픽셀당 9회 중복 클램프·변환을 1회로 축소한다.
//! - 법선 크리즈: 2행 슬라이딩 디코딩 행 버퍼 + 경계 분기 제거 내부 스캔라인으로 중복 RGB/정규화 연산을 제거한다.

#![deny(unsafe_code)]

use std::cell::RefCell;

use crate::lt_canonical_native::CanonicalDepthChannels;

const MINIMUM_DEPTH_RANGE: f64 = 1.0 / 1_024.0;
const LARGE_DISCONTINUITY: f64 = 0.125;
const DIAGONAL_WEIGHT: f64 = std::f64::consts::FRAC_1_SQRT_2;
const MAX_RETAINED_ROW_WIDTH: usize = 8_192;

#[inline]
fn clamp01(v: f64) -> f64 {
    if !v.is_finite() || v <= 0.0 {
        0.0
    } else if v >= 1.0 {
        1.0
    } else {
        v
    }
}

#[inline]
fn unit_u8(v: f64) -> u8 {
    let scaled = clamp01(v) * 255.0;
    if !scaled.is_finite() || scaled < 0.5 {
        0
    } else if scaled >= 255.0 {
        255
    } else {
        (scaled + 0.5) as u8
    }
}

#[inline]
fn clamp_idx(v: isize, max_i: isize) -> usize {
    v.clamp(0, max_i) as usize
}

#[derive(Clone, Copy, Default)]
struct NormalSample {
    rgb: [u8; 3],
    valid: bool,
    z: f64,
    nx: f64,
    ny: f64,
    nz: f64,
    norm_sq: f64,
}

#[derive(Default)]
struct LtRowScratch {
    blur_ring_s: Vec<f64>,
    blur_ring_w: Vec<u32>,
    blur_cs: Vec<f64>,
    blur_cw: Vec<i64>,
    blur_tmp_s: Vec<f64>,
    blur_tmp_w: Vec<u32>,
    depth_rows: [Vec<f64>; 3],
    normal_rows: [Vec<NormalSample>; 2],
}

impl LtRowScratch {
    fn prepare_blur(&mut self, width: usize, ring_len: usize) {
        let ring_cap = ring_len * width;
        if width <= MAX_RETAINED_ROW_WIDTH && self.blur_cs.capacity() > MAX_RETAINED_ROW_WIDTH {
            self.blur_cs = Vec::new();
            self.blur_cw = Vec::new();
            self.blur_tmp_s = Vec::new();
            self.blur_tmp_w = Vec::new();
            self.blur_ring_s = Vec::new();
            self.blur_ring_w = Vec::new();
        }
        self.blur_ring_s.resize(ring_cap, 0.0);
        self.blur_ring_w.resize(ring_cap, 0);
        self.blur_cs.clear();
        self.blur_cs.resize(width, 0.0);
        self.blur_cw.clear();
        self.blur_cw.resize(width, 0);
        self.blur_tmp_s.resize(width, 0.0);
        self.blur_tmp_w.resize(width, 0);
    }

    fn prepare_depth_rows(&mut self, width: usize) {
        for row in &mut self.depth_rows {
            if width <= MAX_RETAINED_ROW_WIDTH && row.capacity() > MAX_RETAINED_ROW_WIDTH {
                *row = Vec::new();
            }
            row.resize(width, 0.0);
        }
    }

    fn prepare_normal_rows(&mut self, width: usize) {
        for row in &mut self.normal_rows {
            if width <= MAX_RETAINED_ROW_WIDTH && row.capacity() > MAX_RETAINED_ROW_WIDTH {
                *row = Vec::new();
            }
            row.resize(width, NormalSample::default());
        }
    }
}

thread_local! {
    static LT_ROW_SCRATCH: RefCell<LtRowScratch> = RefCell::new(LtRowScratch::default());
}

fn fill_blur_horiz_row(
    field: &[f32],
    alpha_rgba: Option<&[u8]>,
    width: usize,
    y: usize,
    r: usize,
    dst_s: &mut [f64],
    dst_w: &mut [u32],
) {
    let (row, ri, lx) = (y * width, r as isize, (width - 1) as isize);
    let f_row = &field[row..row + width];
    let interior_start = r.min(width);
    let interior_end = width.saturating_sub(r + 1).max(interior_start);
    if let Some(rgba) = alpha_rgba {
        let a_row = &rgba[row * 4..(row + width) * 4];
        let a_at = |x: usize| a_row[x * 4 + 3];
        let (mut s, mut w) = (0.0_f64, 0_i32);
        for o in -ri..=ri {
            let x = clamp_idx(o, lx);
            let a = a_at(x);
            s += f64::from(f_row[x]) * f64::from(a);
            w += i32::from(a);
        }
        for x in 0..interior_start {
            (dst_s[x], dst_w[x]) = (s, w.max(0) as u32);
            let (rx, ax) = (clamp_idx(x as isize - ri, lx), clamp_idx(x as isize + ri + 1, lx));
            let (aa, ra) = (a_at(ax), a_at(rx));
            s += f64::from(f_row[ax]) * f64::from(aa) - f64::from(f_row[rx]) * f64::from(ra);
            w += i32::from(aa) - i32::from(ra);
        }
        for x in interior_start..interior_end {
            (dst_s[x], dst_w[x]) = (s, w.max(0) as u32);
            let (rx, ax) = (x - r, x + r + 1);
            let (aa, ra) = (a_at(ax), a_at(rx));
            s += f64::from(f_row[ax]) * f64::from(aa) - f64::from(f_row[rx]) * f64::from(ra);
            w += i32::from(aa) - i32::from(ra);
        }
        for x in interior_end..width {
            (dst_s[x], dst_w[x]) = (s, w.max(0) as u32);
            let (rx, ax) = (clamp_idx(x as isize - ri, lx), clamp_idx(x as isize + ri + 1, lx));
            let (aa, ra) = (a_at(ax), a_at(rx));
            s += f64::from(f_row[ax]) * f64::from(aa) - f64::from(f_row[rx]) * f64::from(ra);
            w += i32::from(aa) - i32::from(ra);
        }
    } else {
        let win_w = (2 * r + 1) as u32;
        let mut s = 0.0_f64;
        for o in -ri..=ri {
            s += f64::from(f_row[clamp_idx(o, lx)]);
        }
        for x in 0..interior_start {
            (dst_s[x], dst_w[x]) = (s, win_w);
            s += f64::from(f_row[clamp_idx(x as isize + ri + 1, lx)])
                - f64::from(f_row[clamp_idx(x as isize - ri, lx)]);
        }
        for x in interior_start..interior_end {
            (dst_s[x], dst_w[x]) = (s, win_w);
            s += f64::from(f_row[x + r + 1]) - f64::from(f_row[x - r]);
        }
        for x in interior_end..width {
            (dst_s[x], dst_w[x]) = (s, win_w);
            s += f64::from(f_row[clamp_idx(x as isize + ri + 1, lx)])
                - f64::from(f_row[clamp_idx(x as isize - ri, lx)]);
        }
    }
}

pub(crate) fn box_blur_core_sliding(
    field: &[f32],
    alpha_rgba: Option<&[u8]>,
    width: usize,
    height: usize,
    radius: usize,
) -> Vec<f32> {
    let r = radius.min(2);
    if r == 0
        || width == 0
        || height == 0
        || field.len() != width * height
        || alpha_rgba.is_some_and(|a| a.len() != width * height * 4)
    {
        return field.to_vec();
    }
    let (ring_len, ly) = (2 * r + 1, height - 1);
    let mut out = vec![0.0_f32; width * height];
    LT_ROW_SCRATCH.with(|cell| {
        let sc = &mut *cell.borrow_mut();
        sc.prepare_blur(width, ring_len);
        fill_blur_horiz_row(
            field,
            alpha_rgba,
            width,
            0,
            r,
            &mut sc.blur_ring_s[..width],
            &mut sc.blur_ring_w[..width],
        );
        for k in 1..=r {
            let dst = k * width;
            sc.blur_ring_s.copy_within(0..width, dst);
            sc.blur_ring_w.copy_within(0..width, dst);
        }
        for k in 1..=r {
            let dst = (r + k) * width;
            fill_blur_horiz_row(
                field,
                alpha_rgba,
                width,
                k.min(ly),
                r,
                &mut sc.blur_ring_s[dst..dst + width],
                &mut sc.blur_ring_w[dst..dst + width],
            );
        }
        for k in 0..ring_len {
            let off = k * width;
            for x in 0..width {
                sc.blur_cs[x] += sc.blur_ring_s[off + x];
                sc.blur_cw[x] += i64::from(sc.blur_ring_w[off + x]);
            }
        }
        for y in 0..height {
            let out_row = &mut out[y * width..(y + 1) * width];
            for (x, out_px) in out_row.iter_mut().enumerate() {
                if sc.blur_cw[x] > 0 {
                    *out_px = (sc.blur_cs[x] / (sc.blur_cw[x] as f64)) as f32;
                }
            }
            if y + 1 < height {
                let add_y = (y + r + 1).min(ly);
                fill_blur_horiz_row(
                    field,
                    alpha_rgba,
                    width,
                    add_y,
                    r,
                    &mut sc.blur_tmp_s[..width],
                    &mut sc.blur_tmp_w[..width],
                );
                let head_off = (y % ring_len) * width;
                for x in 0..width {
                    let (ns, nw) = (sc.blur_tmp_s[x], sc.blur_tmp_w[x]);
                    sc.blur_cs[x] += ns - sc.blur_ring_s[head_off + x];
                    sc.blur_cw[x] += i64::from(nw) - i64::from(sc.blur_ring_w[head_off + x]);
                    sc.blur_ring_s[head_off + x] = ns;
                    sc.blur_ring_w[head_off + x] = nw;
                }
            }
        }
    });
    out
}

#[inline]
fn fill_clamped_depth_row(src: &[f32], dst: &mut [f64]) {
    for (d, &v) in dst.iter_mut().zip(src.iter()) {
        *d = f64::from(v.clamp(0.0, 1.0));
    }
}

pub(crate) fn extract_depth_edge_channels_sliding(
    width: usize,
    height: usize,
    depth: &[f32],
    include_creases: bool,
) -> CanonicalDepthChannels {
    let pixels = width * height;
    let (mut contour, mut crease, mut occluded) =
        (vec![0_u8; pixels], vec![0_u8; pixels], vec![0_u8; pixels]);
    if width < 3 || height < 3 || depth.len() != pixels {
        return CanonicalDepthChannels {
            contour,
            crease,
            occluded,
        };
    }
    let pair = |c: f64, a: f64, b: f64, inv: f64, w: f64| {
        let (d1, d2) = ((a - c) * inv * w, (b - c) * inv * w);
        (d1.max(d2).max(0.0), (-d1).max(-d2).max(0.0), (d1 + d2).abs())
    };
    LT_ROW_SCRATCH.with(|cell| {
        let sc = &mut *cell.borrow_mut();
        sc.prepare_depth_rows(width);
        fill_clamped_depth_row(&depth[0..width], &mut sc.depth_rows[0]);
        fill_clamped_depth_row(&depth[width..2 * width], &mut sc.depth_rows[1]);
        fill_clamped_depth_row(&depth[2 * width..3 * width], &mut sc.depth_rows[2]);
        for y in 1..height - 1 {
            if y > 1 {
                sc.depth_rows.rotate_left(1);
                let next_off = (y + 1) * width;
                fill_clamped_depth_row(&depth[next_off..next_off + width], &mut sc.depth_rows[2]);
            }
            let (p0, p1, p2) = (
                &sc.depth_rows[0][..width],
                &sc.depth_rows[1][..width],
                &sc.depth_rows[2][..width],
            );
            let row = y * width;
            let (c_row, cr_row, oc_row) = (
                &mut contour[row..row + width],
                &mut crease[row..row + width],
                &mut occluded[row..row + width],
            );
            for x in 1..width - 1 {
                let center = p1[x];
                let (dl, dr, du, dd) = (p1[x - 1], p1[x + 1], p0[x], p2[x]);
                let (dul, ddr, dur, ddl) = (p0[x - 1], p2[x + 1], p0[x + 1], p2[x - 1]);
                if dl == center
                    && dr == center
                    && du == center
                    && dd == center
                    && dul == center
                    && ddr == center
                    && dur == center
                    && ddl == center
                {
                    continue;
                }
                let inv = 1.0 / (1.0 - center).max(MINIMUM_DEPTH_RANGE);
                let (f0, n0, c0) = pair(center, dl, dr, inv, 1.0);
                let (f1, n1, c1) = pair(center, du, dd, inv, 1.0);
                let (f2, n2, c2) = pair(center, dul, ddr, inv, DIAGONAL_WEIGHT);
                let (f3, n3, c3) = pair(center, dur, ddl, inv, DIAGONAL_WEIGHT);
                let (far, near) = (f0.max(f1).max(f2).max(f3), n0.max(n1).max(n2).max(n3));
                let fg = (far - near).max(0.0);
                c_row[x] = unit_u8(fg);
                if near > far {
                    oc_row[x] = unit_u8(near - far);
                }
                if include_creases && (far.max(near) < LARGE_DISCONTINUITY || fg > 0.0) {
                    cr_row[x] = unit_u8(c0.max(c1).max(c2).max(c3));
                }
            }
        }
    });
    CanonicalDepthChannels {
        contour,
        crease,
        occluded,
    }
}

#[inline]
fn fill_normal_row(
    normal_rgba: &[u8],
    depth: &[f32],
    row: usize,
    width: usize,
    dst: &mut [NormalSample],
) {
    let rgba_row = &normal_rgba[row * 4..(row + width) * 4];
    let depth_row = &depth[row..row + width];
    for x in 0..width {
        let o = x * 4;
        if rgba_row[o + 3] == 0 {
            dst[x].valid = false;
            continue;
        }
        let z = f64::from(depth_row[x].clamp(0.0, 1.0));
        if z >= 1.0 {
            dst[x].valid = false;
            continue;
        }
        let (r, g, b) = (rgba_row[o], rgba_row[o + 1], rgba_row[o + 2]);
        let (nx, ny, nz) = (
            f64::from(r) * 2.0 - 255.0,
            f64::from(g) * 2.0 - 255.0,
            f64::from(b) * 2.0 - 255.0,
        );
        dst[x] = NormalSample {
            rgb: [r, g, b],
            valid: true,
            z,
            nx,
            ny,
            nz,
            norm_sq: nx * nx + ny * ny + nz * nz,
        };
    }
}

#[inline(always)]
fn cmp_normal_samples(
    sa: NormalSample,
    sb: NormalSample,
    a: usize,
    b: usize,
    threshold: f64,
    resp: &mut [u8],
) {
    if !sa.valid || !sb.valid || sa.rgb == sb.rgb {
        return;
    }
    if (sa.z - sb.z).abs()
        > LARGE_DISCONTINUITY * (1.0 - sa.z.min(sb.z)).max(MINIMUM_DEPTH_RANGE)
    {
        return;
    }
    let lp = (sa.norm_sq * sb.norm_sq).sqrt();
    if lp > 0.0
        && ((sa.nx * sb.nx + sa.ny * sb.ny + sa.nz * sb.nz) / lp).clamp(-1.0, 1.0) < threshold
    {
        resp[if sa.z <= sb.z { a } else { b }] = 255;
    }
}

pub(crate) fn extract_normal_crease_edges_sliding(
    width: usize,
    height: usize,
    normal_rgba: &[u8],
    depth: &[f32],
    crease_angle_deg: f64,
) -> Vec<u8> {
    let pixels = width * height;
    let mut out = vec![0_u8; pixels];
    if width == 0 || height == 0 || normal_rgba.len() != pixels * 4 || depth.len() != pixels {
        return out;
    }
    let threshold = crease_angle_deg.to_radians().cos() - 0.0001;
    LT_ROW_SCRATCH.with(|cell| {
        let sc = &mut *cell.borrow_mut();
        sc.prepare_normal_rows(width);
        fill_normal_row(normal_rgba, depth, 0, width, &mut sc.normal_rows[0]);
        for y in 0..height - 1 {
            let (r, nr) = (y * width, (y + 1) * width);
            fill_normal_row(normal_rgba, depth, nr, width, &mut sc.normal_rows[1]);
            let (curr, next) = (&sc.normal_rows[0][..width], &sc.normal_rows[1][..width]);
            for x in 0..width - 1 {
                let c = curr[x];
                cmp_normal_samples(c, curr[x + 1], r + x, r + x + 1, threshold, &mut out);
                cmp_normal_samples(c, next[x], r + x, nr + x, threshold, &mut out);
            }
            let last = width - 1;
            cmp_normal_samples(curr[last], next[last], r + last, nr + last, threshold, &mut out);
            sc.normal_rows.swap(0, 1);
        }
        let last_r = (height - 1) * width;
        let last_row = &sc.normal_rows[0][..width];
        for x in 0..width - 1 {
            cmp_normal_samples(
                last_row[x],
                last_row[x + 1],
                last_r + x,
                last_r + x + 1,
                threshold,
                &mut out,
            );
        }
    });
    out
}
