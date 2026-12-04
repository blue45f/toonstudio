//! 프로 드로잉 툴 — 스트로크 안정화(EMA·임계감쇠 스프링) 및 Bowyer-Watson 2D 들로네 삼각분할 커널.

use crate::drawing_tools_pro_kernel::{clamp01, MAX_DELAUNAY_POINTS, MAX_STABILIZER_SAMPLES};
use crate::DrawingCoreError;

/// 브러시 스트로크 손떨림 보정 모드 (`packages/studio-brush-platform/src/stabilizer.ts` 동치).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StabilizerKernelMode {
    None,
    Ema,
    Spring,
}

impl StabilizerKernelMode {
    #[must_use]
    pub const fn from_u32(code: u32) -> Option<Self> {
        match code {
            0 => Some(Self::None),
            1 => Some(Self::Ema),
            2 => Some(Self::Spring),
            _ => None,
        }
    }
}

/// `[x, y, t_ms]` 샘플 스트림에 EMA 또는 임계감쇠 스프링 + smoothstep 종점 수렴 보정을 수행한다.
pub fn stabilize_stroke_samples_xyt(
    samples_xyt: &[[f64; 3]],
    mode: StabilizerKernelMode,
    strength: f64,
    out_xy: &mut [[f64; 2]],
) -> Result<usize, DrawingCoreError> {
    let n = samples_xyt.len();
    if n > MAX_STABILIZER_SAMPLES {
        return Err(DrawingCoreError::InvalidParameter {
            name: "sample_count",
        });
    }
    if out_xy.len() < n {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: n,
            actual: out_xy.len(),
        });
    }
    if n == 0 {
        return Ok(0);
    }
    let s = clamp01(strength);
    if mode == StabilizerKernelMode::None || s == 0.0 || n < 3 {
        for (dst, src) in out_xy.iter_mut().zip(samples_xyt.iter()) {
            *dst = [src[0], src[1]];
        }
        return Ok(n);
    }

    match mode {
        StabilizerKernelMode::None => unreachable!(),
        StabilizerKernelMode::Ema => {
            let follow = 1.0 - s * 0.95;
            let mut x = samples_xyt[0][0];
            let mut y = samples_xyt[0][1];
            for (i, sample) in samples_xyt.iter().enumerate() {
                x += (sample[0] - x) * follow;
                y += (sample[1] - y) * follow;
                out_xy[i] = [x, y];
            }
        }
        StabilizerKernelMode::Spring => {
            let omega = 1.0 - s * 0.9;
            let mut px = samples_xyt[0][0];
            let mut py = samples_xyt[0][1];
            let mut vx = 0.0_f64;
            let mut vy = 0.0_f64;
            let mut prev_t = samples_xyt[0][2];
            for (i, sample) in samples_xyt.iter().enumerate() {
                let dt = ((sample[2] - prev_t) / 8.0).clamp(0.5, 4.0);
                prev_t = sample[2];
                let ax = omega * omega * (sample[0] - px) - 2.0 * omega * vx;
                let ay = omega * omega * (sample[1] - py) - 2.0 * omega * vy;
                vx += ax * dt;
                vy += ay * dt;
                px += vx * dt;
                py += vy * dt;
                out_xy[i] = [px, py];
            }
        }
    }

    let last_idx = n - 1;
    let raw_last = [samples_xyt[last_idx][0], samples_xyt[last_idx][1]];
    let smoothed_last = out_xy[last_idx];
    let residual_x = raw_last[0] - smoothed_last[0];
    let residual_y = raw_last[1] - smoothed_last[1];
    let follow = 1.0 - s * 0.95;
    let decay = (1.0 - follow).max(1e-6);
    let conv = (0.1_f64.ln() / decay.ln()).ceil() as usize;
    let tail_count = conv.clamp(3, 24).min(n - 1);
    for offset in 1..tail_count {
        let idx = last_idx - tail_count + offset;
        let progress = offset as f64 / tail_count as f64;
        let weight = progress * progress * (3.0 - 2.0 * progress);
        out_xy[idx][0] += residual_x * weight;
        out_xy[idx][1] += residual_y * weight;
    }
    out_xy[last_idx] = raw_last;
    Ok(n)
}

#[inline]
fn in_circumcircle(a: [f64; 2], b: [f64; 2], c: [f64; 2], p: [f64; 2]) -> bool {
    let area2 = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    let (b_ccw, c_ccw) = if area2 < 0.0 { (c, b) } else { (b, c) };
    let (ax, ay) = (a[0] - p[0], a[1] - p[1]);
    let (bx, by) = (b_ccw[0] - p[0], b_ccw[1] - p[1]);
    let (cx, cy) = (c_ccw[0] - p[0], c_ccw[1] - p[1]);
    let det = (ax * ax + ay * ay) * (bx * cy - cx * by)
        - (bx * bx + by * by) * (ax * cy - cx * ay)
        + (cx * cx + cy * cy) * (ax * by - bx * ay);
    det > 1e-12
}

/// Bowyer-Watson 2D 들로네 삼각분할 (`studio-puppet-warp.ts` `delaunayTriangulate` 결정론적 동치).
pub fn delaunay_triangulate_2d(points: &[[f64; 2]]) -> Result<Vec<[u32; 3]>, DrawingCoreError> {
    let n = points.len();
    if n > MAX_DELAUNAY_POINTS {
        return Err(DrawingCoreError::InvalidParameter {
            name: "point_count",
        });
    }
    if n < 3 {
        return Ok(Vec::new());
    }
    let (mut min_x, mut min_y, mut max_x, mut max_y) = (
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    );
    for p in points {
        if !p[0].is_finite() || !p[1].is_finite() {
            return Err(DrawingCoreError::InvalidParameter {
                name: "point_coord",
            });
        }
        min_x = min_x.min(p[0]);
        min_y = min_y.min(p[1]);
        max_x = max_x.max(p[0]);
        max_y = max_y.max(p[1]);
    }
    let delta = (max_x - min_x).max(max_y - min_y).max(1.0) * 20.0;
    let mid_x = (min_x + max_x) * 0.5;
    let mid_y = (min_y + max_y) * 0.5;

    let mut all = Vec::with_capacity(n + 3);
    all.extend_from_slice(points);
    all.push([mid_x - delta, mid_y - delta]);
    all.push([mid_x + delta, mid_y - delta]);
    all.push([mid_x, mid_y + delta * 2.0]);

    let mut triangles: Vec<[usize; 3]> = vec![[n, n + 1, n + 2]];
    for i in 0..n {
        let p = all[i];
        let mut bad = Vec::new();
        let mut good = Vec::new();
        for t in triangles {
            if in_circumcircle(all[t[0]], all[t[1]], all[t[2]], p) {
                bad.push(t);
            } else {
                good.push(t);
            }
        }
        let mut edges = Vec::with_capacity(bad.len() * 3);
        for t in &bad {
            edges.push((t[0], t[1]));
            edges.push((t[1], t[2]));
            edges.push((t[2], t[0]));
        }
        for (ei, &(u, v)) in edges.iter().enumerate() {
            let shared = edges
                .iter()
                .enumerate()
                .any(|(ej, &(u2, v2))| ei != ej && u2 == v && v2 == u);
            if !shared {
                good.push([u, v, i]);
            }
        }
        triangles = good;
    }

    Ok(triangles
        .into_iter()
        .filter(|t| t[0] < n && t[1] < n && t[2] < n)
        .map(|t| [t[0] as u32, t[1] as u32, t[2] as u32])
        .collect())
}
