//! Brush-Lab → 실제 프로덕션 서비스 드로잉 툴 승격(Promotion) 안전 Rust 커널.
//!
//! - `apps/brush-lab` 실험 샌드박스에서 검증된 Sumi CSR 공간 타일 비닝·9종 침적 모델 16×16 타일 래스터라이저,
//!   38파장(380~750nm) Kubelka-Munk 분광 안료 혼색기, 해석적 소프트 폴오프 스탬프를
//!   `#![deny(unsafe_code)]` 안전 Rust로 프로덕션 드로잉 코어에 통합한다.

use crate::DrawingCoreError;

pub const KM38_BANDS: usize = 38;
pub const PROMOTED_DAB_STRIDE_F32: usize = 24;
pub const PROMOTED_TILE_DIM: u32 = 16;
pub const PROMOTED_STROKE_TILE_F32_LEN: usize = 16 * 16 * 4;
pub const PROMOTED_WET_TILE_F32_LEN: usize = 16 * 16 * 12;

const KM_EPS: f64 = 1e-4;

const CIE_D65_WX: [f64; KM38_BANDS] = [
    0.000065, 0.000219, 0.001121, 0.003768, 0.011884, 0.023294, 0.034570, 0.037235, 0.032428,
    0.021240, 0.010494, 0.003297, 0.000507, 0.000949, 0.006276, 0.016870, 0.028698, 0.042688,
    0.056272, 0.069492, 0.083079, 0.086153, 0.090494, 0.085030, 0.070928, 0.050644, 0.035485,
    0.021475, 0.012520, 0.006807, 0.003466, 0.001498, 0.000770, 0.000407, 0.000169, 0.000095,
    0.000049, 0.000020,
];

const CIE_D65_WY: [f64; KM38_BANDS] = [
    0.000002, 0.000006, 0.000031, 0.000105, 0.000354, 0.000951, 0.002282, 0.004207, 0.006689,
    0.009888, 0.015249, 0.021418, 0.033423, 0.051310, 0.070402, 0.087839, 0.094249, 0.097957,
    0.094152, 0.086781, 0.078857, 0.063527, 0.053741, 0.042646, 0.031617, 0.020885, 0.013860,
    0.008103, 0.004630, 0.002491, 0.001259, 0.000542, 0.000278, 0.000147, 0.000061, 0.000034,
    0.000018, 0.000007,
];

const CIE_D65_WZ: [f64; KM38_BANDS] = [
    0.000305, 0.001038, 0.005318, 0.017970, 0.057126, 0.113748, 0.173506, 0.196373, 0.186240,
    0.140069, 0.089250, 0.047937, 0.028170, 0.016151, 0.007766, 0.004300, 0.002007, 0.000862,
    0.000369, 0.000192, 0.000150, 0.000092, 0.000068, 0.000029, 0.000016, 0.000004, 0.000002, 0.0,
    0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0,
];

const BASIS_C: [f64; KM38_BANDS] = [
    0.975855, 0.975858, 0.975872, 0.975935, 0.976157, 0.976847, 0.978275, 0.980348, 0.982546,
    0.984425, 0.985815, 0.986714, 0.987202, 0.987280, 0.986889, 0.985892, 0.983976, 0.980433,
    0.973184, 0.954867, 0.889433, 0.605982, 0.208067, 0.063489, 0.026327, 0.015325, 0.011419,
    0.009753, 0.008979, 0.008615, 0.008449, 0.008378, 0.008345, 0.008332, 0.008328, 0.008328,
    0.008329, 0.008329,
];

const BASIS_M: [f64; KM38_BANDS] = [
    0.972425, 0.972420, 0.972389, 0.972203, 0.971471, 0.968824, 0.962923, 0.958114, 0.947180,
    0.918662, 0.828057, 0.571968, 0.287997, 0.135094, 0.068667, 0.040233, 0.028519, 0.025781,
    0.032324, 0.060995, 0.170299, 0.477461, 0.791248, 0.919825, 0.960595, 0.974388, 0.980025,
    0.982538, 0.983729, 0.984294, 0.984552, 0.984663, 0.984712, 0.984732, 0.984736, 0.984736,
    0.984734, 0.984733,
];

const BASIS_Y: [f64; KM38_BANDS] = [
    0.020908, 0.020913, 0.020931, 0.021021, 0.021357, 0.022522, 0.025657, 0.033290, 0.051652,
    0.100436, 0.239053, 0.535743, 0.798797, 0.911964, 0.954037, 0.971345, 0.979330, 0.983354,
    0.985388, 0.986313, 0.986562, 0.986380, 0.985976, 0.985498, 0.985061, 0.984725, 0.984493,
    0.984352, 0.984272, 0.984230, 0.984210, 0.984200, 0.984195, 0.984193, 0.984192, 0.984191,
    0.984191, 0.984191,
];

#[inline]
fn srgb_to_linear01(c: f64) -> f64 {
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

#[inline]
fn linear_to_srgb01(c: f64) -> f64 {
    if c <= 0.003_130_8 {
        c * 12.92
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    }
}

#[inline]
fn js_round_u8(v: f64) -> u8 {
    if !v.is_finite() || v <= 0.0 {
        return 0;
    }
    if v >= 255.0 {
        return 255;
    }
    (v + 0.5).floor() as u8
}

#[inline]
fn rgb_to_reflectance_38(rgb: [u8; 3]) -> [f64; KM38_BANDS] {
    let mut r = srgb_to_linear01(f64::from(rgb[0]) / 255.0);
    let mut g = srgb_to_linear01(f64::from(rgb[1]) / 255.0);
    let mut b = srgb_to_linear01(f64::from(rgb[2]) / 255.0);

    let w = r.min(g).min(b);
    r -= w;
    g -= w;
    b -= w;

    let c = g.min(b);
    let m = r.min(b);
    let y = r.min(g);

    let pr = (r - b).max(0.0).min((r - g).max(0.0));
    let pg = (g - b).max(0.0).min((g - r).max(0.0));
    let pb = (b - g).max(0.0).min((b - r).max(0.0));

    let mut out = [0.0; KM38_BANDS];
    for i in 0..KM38_BANDS {
        let br = ((1.0 - BASIS_C[i]) * 1_000_000.0).round() / 1_000_000.0;
        let bg = ((1.0 - BASIS_M[i]) * 1_000_000.0).round() / 1_000_000.0;
        let bb = ((1.0 - BASIS_Y[i]) * 1_000_000.0).round() / 1_000_000.0;
        let refl =
            w + c * BASIS_C[i] + m * BASIS_M[i] + y * BASIS_Y[i] + pr * br + pg * bg + pb * bb;
        out[i] = refl.clamp(KM_EPS, 1.0);
    }
    out
}

/// 38파장(380~750nm) Kubelka-Munk 분광 감산 혼색 (`spectral-38band-km.ts` 0-diff 호환).
#[must_use]
pub fn mix_pigments_km38(
    rgba_a: [u8; 4],
    rgba_b: [u8; 4],
    ratio: f32,
    tint_strength_a: f32,
    tint_strength_b: f32,
) -> [u8; 4] {
    let t = if ratio.is_finite() {
        f64::from(ratio).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let out_a = js_round_u8(f64::from(rgba_a[3]) * (1.0 - t) + f64::from(rgba_b[3]) * t);
    if t <= 1e-6 {
        return [rgba_a[0], rgba_a[1], rgba_a[2], out_a];
    }
    if t >= 1.0 - 1e-6 {
        return [rgba_b[0], rgba_b[1], rgba_b[2], out_a];
    }

    let ra = rgb_to_reflectance_38([rgba_a[0], rgba_a[1], rgba_a[2]]);
    let rb = rgb_to_reflectance_38([rgba_b[0], rgba_b[1], rgba_b[2]]);

    let mut lum_a = 0.0;
    let mut lum_b = 0.0;
    for i in 0..KM38_BANDS {
        lum_a += ra[i] * CIE_D65_WY[i];
        lum_b += rb[i] * CIE_D65_WY[i];
    }
    let ts_a = if tint_strength_a.is_finite() {
        f64::from(tint_strength_a).max(0.05)
    } else {
        1.0
    };
    let ts_b = if tint_strength_b.is_finite() {
        f64::from(tint_strength_b).max(0.05)
    } else {
        1.0
    };
    let fa = 1.0 - t;
    let fb = t;
    let ca = fa * fa * ts_a * ts_a * lum_a.max(KM_EPS);
    let cb = fb * fb * ts_b * ts_b * lum_b.max(KM_EPS);
    let inv = 1.0 / (ca + cb).max(KM_EPS);

    let mut x = 0.0;
    let mut y = 0.0;
    let mut z = 0.0;
    for i in 0..KM38_BANDS {
        let r1 = ra[i].clamp(KM_EPS, 1.0);
        let r2 = rb[i].clamp(KM_EPS, 1.0);
        let ks1 = ((1.0 - r1) * (1.0 - r1)) / (2.0 * r1);
        let ks2 = ((1.0 - r2) * (1.0 - r2)) / (2.0 * r2);
        let ks = (ks1 * ca + ks2 * cb) * inv;
        let rm = (1.0 / (1.0 + ks + (ks * ks + 2.0 * ks).sqrt())).clamp(KM_EPS, 1.0);
        x += rm * CIE_D65_WX[i];
        y += rm * CIE_D65_WY[i];
        z += rm * CIE_D65_WZ[i];
    }

    let lr =
        (3.240_969_941_904_521_3 * x - 1.537_383_177_570_093_5 * y - 0.498_610_760_293_003_3 * z)
            .clamp(0.0, 1.0);
    let lg =
        (-0.969_243_636_280_879_8 * x + 1.875_967_501_507_720_6 * y + 0.041_555_057_407_175_61 * z)
            .clamp(0.0, 1.0);
    let lb = (0.055_630_079_696_993_61 * x - 0.203_976_958_888_976_57 * y
        + 1.056_971_514_242_878_6 * z)
        .clamp(0.0, 1.0);

    [
        js_round_u8(linear_to_srgb01(lr) * 255.0),
        js_round_u8(linear_to_srgb01(lg) * 255.0),
        js_round_u8(linear_to_srgb01(lb) * 255.0),
        out_a,
    ]
}

/// 38파장 Kubelka-Munk 다중 픽셀 배치 혼색.
pub fn mix_pigments_km38_batch(
    src_a_rgba: &[u8],
    src_b_rgba: &[u8],
    ratios: &[f32],
    tint_a: f32,
    tint_b: f32,
    out_rgba: &mut [u8],
) -> Result<usize, DrawingCoreError> {
    let count = ratios.len();
    let expected = count
        .checked_mul(4)
        .ok_or(DrawingCoreError::InvalidParameter { name: "count" })?;
    if src_a_rgba.len() < expected || src_b_rgba.len() < expected || out_rgba.len() < expected {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected,
            actual: out_rgba.len().min(src_a_rgba.len()).min(src_b_rgba.len()),
        });
    }
    for (i, &ratio) in ratios[..count].iter().enumerate() {
        let off = i * 4;
        let mixed = mix_pigments_km38(
            [
                src_a_rgba[off],
                src_a_rgba[off + 1],
                src_a_rgba[off + 2],
                src_a_rgba[off + 3],
            ],
            [
                src_b_rgba[off],
                src_b_rgba[off + 1],
                src_b_rgba[off + 2],
                src_b_rgba[off + 3],
            ],
            ratio,
            tint_a,
            tint_b,
        );
        out_rgba[off..off + 4].copy_from_slice(&mixed);
    }
    Ok(count)
}

#[inline]
fn lowbias32(mut x: u32) -> u32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb_352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846c_a68b);
    x ^= x >> 16;
    x
}

#[inline]
fn hash_u32(seed: u32, x: i32, y: i32) -> u32 {
    let h = seed
        .wrapping_add((x as u32).wrapping_mul(0x9e37_79b9))
        .wrapping_add((y as u32).wrapping_mul(0x85eb_ca6b));
    lowbias32(h ^ 0x27d4_eb2f)
}

#[inline]
fn hash01(seed: u32, x: i32, y: i32) -> f32 {
    (hash_u32(seed, x, y) as f32) * (1.0 / 4_294_967_296.0)
}

#[inline]
fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let span = (edge1 - edge0).max(1e-5);
    let t = ((x - edge0) / span).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Brush-Lab `sk_coverage`에서 승격된 초타원·서브픽셀·에어브러시 해석적 커버리지.
#[must_use]
pub fn promoted_sumi_coverage(
    dx: f32,
    dy: f32,
    rx: f32,
    ry: f32,
    hardness: f32,
    roundness_exp: f32,
    is_airbrush: bool,
) -> f32 {
    let rx = rx.max(0.05);
    let ry = ry.max(0.05);
    let rmin = rx.min(ry);
    if rmin <= 0.5 {
        let eff_rx = rx.max(0.5);
        let eff_ry = ry.max(0.5);
        let area_gain = ((rx * ry) / (eff_rx * eff_ry)).clamp(0.02, 1.0);
        let d = (dx / eff_rx).hypot(dy / eff_ry);
        return ((1.5 - d).clamp(0.0, 1.0)) * area_gain;
    }

    let ax = (dx / rx).abs();
    let ay = (dy / ry).abs();
    let dn = if (roundness_exp - 2.0).abs() < 0.05 {
        ax.hypot(ay)
    } else {
        let p = roundness_exp.clamp(0.6, 8.0);
        (ax.powf(p) + ay.powf(p)).powf(1.0 / p)
    };

    if is_airbrush {
        let sigma = (1.0 - hardness * 0.72).max(0.18);
        let t = dn / (1.0 + (1.0 - hardness) * 0.65);
        if t >= 1.85 {
            return 0.0;
        }
        let g = (-2.0 * (t / sigma) * (t / sigma)).exp();
        let tail = 1.0 - smoothstep(1.15, 1.85, t);
        return (g * tail).clamp(0.0, 1.0);
    }

    let aa = (0.75 / rmin).clamp(0.002, 0.45);
    if hardness >= 0.995 {
        let outer = 1.0 + aa;
        if dn >= outer {
            return 0.0;
        }
        if dn <= 1.0 - aa {
            return 1.0;
        }
        let u = (outer - dn) / (2.0 * aa);
        let curv = (1.0 / (24.0 * rmin)).min(0.04) * u * (1.0 - u);
        return (u * u * (3.0 - 2.0 * u) + curv).clamp(0.0, 1.0);
    }

    let inner = hardness * (1.0 - aa);
    let outer = 1.0 + aa;
    if dn >= outer {
        return 0.0;
    }
    if dn <= inner {
        return 1.0;
    }
    1.0 - smoothstep(inner, outer, dn)
}

/// Brush-Lab `sk_bin_dabs`에서 승격된 CSR 공간 타일 비닝 커널 (`[total_refs, dirty_count, overflow]`).
#[allow(clippy::too_many_arguments)]
pub fn promoted_sumi_bin_dabs(
    dabs_f32: &[f32],
    dab_count: usize,
    tiles_x: u32,
    tiles_y: u32,
    counts: &mut [u32],
    offsets: &mut [u32],
    refs: &mut [u32],
    dirty_tiles: &mut [u32],
) -> Result<[u32; 3], DrawingCoreError> {
    if tiles_x == 0 || tiles_y == 0 {
        return Err(DrawingCoreError::InvalidDimensions {
            width: tiles_x,
            height: tiles_y,
        });
    }
    let tile_total = (tiles_x as usize).checked_mul(tiles_y as usize).ok_or(
        DrawingCoreError::InvalidDimensions {
            width: tiles_x,
            height: tiles_y,
        },
    )?;
    if tile_total > (1 << 20) || dab_count > (1 << 20) {
        return Err(DrawingCoreError::InvalidDimensions {
            width: tiles_x,
            height: tiles_y,
        });
    }
    let needed_dabs = dab_count
        .checked_mul(PROMOTED_DAB_STRIDE_F32)
        .ok_or(DrawingCoreError::InvalidParameter { name: "dab_count" })?;
    if dabs_f32.len() < needed_dabs
        || counts.len() < tile_total
        || offsets.len() < tile_total + 1
        || dirty_tiles.len() < tile_total
    {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: tile_total + 1,
            actual: offsets.len(),
        });
    }

    counts[..tile_total].fill(0);
    let max_tx = tiles_x as i32 - 1;
    let max_ty = tiles_y as i32 - 1;
    let tx_usize = tiles_x as usize;

    for i in 0..dab_count {
        let base = i * PROMOTED_DAB_STRIDE_F32;
        let x = dabs_f32[base];
        let y = dabs_f32[base + 1];
        let raw_r = dabs_f32[base + 2];
        let raw_h = dabs_f32[base + 3];
        if !x.is_finite() || !y.is_finite() || !raw_r.is_finite() || !raw_h.is_finite() {
            continue;
        }
        let radius = raw_r.max(0.25);
        let hardness = raw_h.clamp(0.0, 1.0);
        let model = dabs_f32[base + 14] as u32;
        let skirt = if model == 1 {
            radius * (1.85 + (1.0 - hardness) * 0.65)
        } else if model == 2 {
            radius * 1.45
        } else {
            radius + 2.0
        };
        if !skirt.is_finite() {
            continue;
        }
        let t0x = (((x - skirt) / 16.0).floor() as i32).clamp(0, max_tx);
        let t1x = (((x + skirt) / 16.0).floor() as i32).clamp(0, max_tx);
        let t0y = (((y - skirt) / 16.0).floor() as i32).clamp(0, max_ty);
        let t1y = (((y + skirt) / 16.0).floor() as i32).clamp(0, max_ty);
        for ty in t0y..=t1y {
            let row = (ty as usize) * tx_usize;
            for tx in t0x..=t1x {
                let idx = row + tx as usize;
                counts[idx] = counts[idx].saturating_add(1);
            }
        }
    }

    let mut running = 0u32;
    let mut dirty_count = 0u32;
    for t in 0..tile_total {
        offsets[t] = running;
        let c = counts[t];
        if c > 0 {
            dirty_tiles[dirty_count as usize] = t as u32;
            dirty_count += 1;
            running = running
                .checked_add(c)
                .ok_or(DrawingCoreError::InvalidParameter { name: "total_refs" })?;
        }
        counts[t] = 0;
    }
    offsets[tile_total] = running;

    let mut overflow = 0u32;
    let refs_cap = refs.len() as u32;
    for i in 0..dab_count {
        let base = i * PROMOTED_DAB_STRIDE_F32;
        let x = dabs_f32[base];
        let y = dabs_f32[base + 1];
        let raw_r = dabs_f32[base + 2];
        let raw_h = dabs_f32[base + 3];
        if !x.is_finite() || !y.is_finite() || !raw_r.is_finite() || !raw_h.is_finite() {
            continue;
        }
        let radius = raw_r.max(0.25);
        let hardness = raw_h.clamp(0.0, 1.0);
        let model = dabs_f32[base + 14] as u32;
        let skirt = if model == 1 {
            radius * (1.85 + (1.0 - hardness) * 0.65)
        } else if model == 2 {
            radius * 1.45
        } else {
            radius + 2.0
        };
        if !skirt.is_finite() {
            continue;
        }
        let t0x = (((x - skirt) / 16.0).floor() as i32).clamp(0, max_tx);
        let t1x = (((x + skirt) / 16.0).floor() as i32).clamp(0, max_tx);
        let t0y = (((y - skirt) / 16.0).floor() as i32).clamp(0, max_ty);
        let t1y = (((y + skirt) / 16.0).floor() as i32).clamp(0, max_ty);
        for ty in t0y..=t1y {
            let row = (ty as usize) * tx_usize;
            for tx in t0x..=t1x {
                let idx = row + tx as usize;
                let write_pos = offsets[idx].saturating_add(counts[idx]);
                if write_pos < refs_cap {
                    refs[write_pos as usize] = i as u32;
                    counts[idx] += 1;
                } else {
                    overflow = overflow.saturating_add(1);
                }
            }
        }
    }

    Ok([running.min(refs_cap), dirty_count, overflow])
}

/// Brush-Lab `sk_raster_tile`에서 승격된 9종 침적 모델 16×16 타일 래스터라이저.
#[allow(clippy::too_many_arguments)]
pub fn promoted_sumi_raster_tile_16x16(
    tile_x: u32,
    tile_y: u32,
    dabs_f32: &[f32],
    refs: &[u32],
    start: u32,
    end: u32,
    stroke_tile: &mut [f32],
    wet_tile: &mut [f32],
) -> Result<u32, DrawingCoreError> {
    if stroke_tile.len() < PROMOTED_STROKE_TILE_F32_LEN
        || wet_tile.len() < PROMOTED_WET_TILE_F32_LEN
    {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected: PROMOTED_WET_TILE_F32_LEN,
            actual: wet_tile.len().min(stroke_tile.len()),
        });
    }
    let s = start as usize;
    let e = (end as usize).min(refs.len());
    if s >= e {
        return Ok(0);
    }

    let dab_total = dabs_f32.len() / PROMOTED_DAB_STRIDE_F32;
    let origin_x = (tile_x * PROMOTED_TILE_DIM) as f32;
    let origin_y = (tile_y * PROMOTED_TILE_DIM) as f32;
    let mut touched_mask = [0u8; 256];

    for &dab_idx_u32 in &refs[s..e] {
        let dab_idx = dab_idx_u32 as usize;
        if dab_idx >= dab_total {
            continue;
        }
        let d =
            &dabs_f32[dab_idx * PROMOTED_DAB_STRIDE_F32..(dab_idx + 1) * PROMOTED_DAB_STRIDE_F32];
        let cx = d[0];
        let cy = d[1];
        let radius = d[2].max(0.2);
        let hardness = d[3].clamp(0.0, 1.0);
        let flow = d[4].clamp(0.0, 1.0);
        let aspect = d[5].clamp(0.08, 1.0);
        let angle = d[6];
        let round_exp = d[7].clamp(0.6, 8.0);
        let grain_depth = d[8].clamp(0.0, 1.0);
        let wetness = d[9].clamp(0.0, 1.0);
        let cr = d[10].clamp(0.0, 1.0);
        let cg = d[11].clamp(0.0, 1.0);
        let cb = d[12].clamp(0.0, 1.0);
        let ca = d[13].clamp(0.0, 1.0);
        let model = d[14] as u32;
        let p0 = d[15];
        let p1 = d[16];
        let p2 = d[17];
        let seed = d[19] as u32;
        let grain_scale = d[20].max(2.0);
        let smudge_vx = d[21];
        let smudge_vy = d[22];

        let (sin_a, cos_a) = angle.sin_cos();
        let rx = radius;
        let ry = (radius * aspect).max(0.2);

        for ly in 0..16usize {
            let py = origin_y + ly as f32 + 0.5;
            let wy = py - cy;
            for lx in 0..16usize {
                let px = origin_x + lx as f32 + 0.5;
                let wx = px - cx;
                let lx_d = wx * cos_a + wy * sin_a;
                let ly_d = -wx * sin_a + wy * cos_a;
                let mut cov =
                    promoted_sumi_coverage(lx_d, ly_d, rx, ry, hardness, round_exp, model == 1);
                if cov <= 1e-5 {
                    continue;
                }

                if grain_depth > 0.001 {
                    let gx = (px / grain_scale * 8.0).floor() as i32;
                    let gy = (py / grain_scale * 8.0).floor() as i32;
                    let paper = hash01(seed ^ 0x51a7_29c3, gx, gy);
                    let gate = ((cov - grain_depth * paper) / (1.0 - grain_depth * 0.65).max(0.15))
                        .clamp(0.0, 1.0);
                    cov *= gate;
                }

                let cell = ly * 16 + lx;
                let sb = cell * 4;
                let wb = cell * 12;

                match model {
                    2 => {
                        let drop =
                            hash01(seed.wrapping_add(dab_idx_u32 * 131), px as i32, py as i32);
                        let density = p0.clamp(0.05, 0.95);
                        if drop > density * cov {
                            continue;
                        }
                        cov = smoothstep(0.0, density, drop) * flow;
                    }
                    3 => {
                        let count = p0.clamp(3.0, 48.0);
                        let u = (ly_d / ry) * 0.5 + 0.5;
                        let lane = (u * count).fract();
                        let clumping = p1.clamp(0.0, 1.0);
                        let lane_var = hash01(seed ^ 0x9911, (u * count).floor() as i32, 0);
                        let filament = 1.0 - (lane * 2.0 - 1.0).abs();
                        let dry_gate = (filament - p2.clamp(0.0, 0.85) * (0.4 + 0.6 * lane_var))
                            .clamp(0.0, 1.0);
                        cov *= dry_gate * (1.0 - clumping * 0.35 * lane_var);
                    }
                    4 => {
                        let pitch = p0.clamp(2.5, 24.0);
                        let screen_rad = p1;
                        let (ss, sc) = screen_rad.sin_cos();
                        let u = (px * sc + py * ss) / pitch;
                        let v = (-px * ss + py * sc) / pitch;
                        let mode_sel = p2 as i32;
                        let tone = (cov * flow).clamp(0.0, 1.0);
                        cov = if mode_sel == 0 {
                            let du = u.fract() - 0.5;
                            let dv = v.fract() - 0.5;
                            let dot_r = (tone * 0.52).sqrt();
                            1.0 - smoothstep(dot_r - 0.08, dot_r + 0.08, du.hypot(dv))
                        } else {
                            let stripe = (u.fract() - 0.5).abs() * 2.0;
                            let cross = if mode_sel >= 2 {
                                (v.fract() - 0.5).abs() * 2.0
                            } else {
                                1.0
                            };
                            let d = stripe.min(cross);
                            1.0 - smoothstep(tone - 0.12, tone + 0.12, d)
                        };
                    }
                    5 => {
                        let erase_a = (cov * flow * ca).clamp(0.0, 1.0);
                        if erase_a > 1e-5 {
                            let keep = 1.0 - erase_a;
                            stroke_tile[sb] *= keep;
                            stroke_tile[sb + 1] *= keep;
                            stroke_tile[sb + 2] *= keep;
                            stroke_tile[sb + 3] *= keep;
                            wet_tile[wb + 3] *= keep;
                            touched_mask[cell] = 1;
                        }
                        continue;
                    }
                    6 => {
                        let sx = (lx as f32 - smudge_vx).clamp(0.0, 15.0) as usize;
                        let sy = (ly as f32 - smudge_vy).clamp(0.0, 15.0) as usize;
                        let src_b = (sy * 16 + sx) * 4;
                        let pull = (cov * p0.clamp(0.05, 0.98) * flow).clamp(0.0, 0.95);
                        let sr = stroke_tile[src_b];
                        let sg = stroke_tile[src_b + 1];
                        let sb_c = stroke_tile[src_b + 2];
                        let sa = stroke_tile[src_b + 3];
                        stroke_tile[sb] = stroke_tile[sb] * (1.0 - pull) + sr * pull;
                        stroke_tile[sb + 1] = stroke_tile[sb + 1] * (1.0 - pull) + sg * pull;
                        stroke_tile[sb + 2] = stroke_tile[sb + 2] * (1.0 - pull) + sb_c * pull;
                        stroke_tile[sb + 3] = stroke_tile[sb + 3] * (1.0 - pull) + sa * pull;
                        touched_mask[cell] = 1;
                        continue;
                    }
                    7 => {
                        let water_add = cov * wetness * 0.55;
                        let pig_add = cov * flow * ca;
                        wet_tile[wb] = (wet_tile[wb] + water_add).min(2.0);
                        let edge_ring =
                            smoothstep(0.55, 0.96, (lx_d / rx).hypot(ly_d / ry)) * wetness * 0.42;
                        let deposit = (pig_add * (1.0 + edge_ring)).clamp(0.0, 1.0);
                        wet_tile[wb + 1] += cr * deposit;
                        wet_tile[wb + 2] += cg * deposit;
                        wet_tile[wb + 3] += cb * deposit;
                        cov *= 1.0 + edge_ring * 0.65;
                    }
                    _ => {}
                }

                let src_a = (cov * flow * ca).clamp(0.0, 1.0);
                if src_a <= 1e-5 {
                    continue;
                }
                let src_r = cr * src_a;
                let src_g = cg * src_a;
                let src_b = cb * src_a;
                let inv_a = 1.0 - src_a;
                stroke_tile[sb] = src_r + stroke_tile[sb] * inv_a;
                stroke_tile[sb + 1] = src_g + stroke_tile[sb + 1] * inv_a;
                stroke_tile[sb + 2] = src_b + stroke_tile[sb + 2] * inv_a;
                stroke_tile[sb + 3] = src_a + stroke_tile[sb + 3] * inv_a;
                wet_tile[wb + 4] = (wet_tile[wb + 4] + src_a * p2.max(0.0) * 0.25).min(4.0);
                touched_mask[cell] = 1;
            }
        }
    }

    let touched_count = touched_mask.iter().map(|&v| u32::from(v)).sum();
    Ok(touched_count)
}

/// 해석적 소프트 폴오프 마스크/틴트 스탬프 래스터라이저 (`studio-brush-soft-falloff-stamp.ts` 0-diff 호환).
pub fn rasterize_soft_falloff_mask_rgba(
    exponent: f32,
    resolution: u32,
    gutter_px: u32,
    linear_accumulation: bool,
    tint_rgba: Option<[u8; 4]>,
    out_rgba: &mut [u8],
) -> Result<usize, DrawingCoreError> {
    if !exponent.is_finite() || exponent <= 0.0 || exponent > 32.0 {
        return Err(DrawingCoreError::InvalidParameter { name: "exponent" });
    }
    if !(32..=512).contains(&resolution) || gutter_px > 16 {
        return Err(DrawingCoreError::InvalidDimensions {
            width: resolution,
            height: resolution,
        });
    }
    let surface_size = resolution + gutter_px * 2;
    let pixel_count = (surface_size as usize) * (surface_size as usize);
    let expected = pixel_count * 4;
    if out_rgba.len() < expected {
        return Err(DrawingCoreError::BufferLengthMismatch {
            expected,
            actual: out_rgba.len(),
        });
    }

    let centre = f64::from(surface_size) * 0.5;
    let unit_radius = f64::from(resolution) * 0.5;
    let exp_f64 = f64::from(exponent);
    let (tr, tg, tb, ta) = tint_rgba.unwrap_or([255, 255, 255, 255]).into();

    for y in 0..surface_size {
        let ny = (f64::from(y) + 0.5 - centre) / unit_radius;
        for x in 0..surface_size {
            let nx = (f64::from(x) + 0.5 - centre) / unit_radius;
            let r = nx.hypot(ny);
            let cov = if r < 1.0 {
                (1.0 - r).powf(exp_f64)
            } else {
                0.0
            };
            let shaped = if linear_accumulation {
                if cov <= 0.0 {
                    0.0
                } else if cov >= 1.0 {
                    1.0
                } else {
                    1.0 - linear_to_srgb01(1.0 - cov)
                }
            } else {
                cov
            };
            let mask_a = js_round_u8(shaped * 255.0);
            let final_a = if tint_rgba.is_some() {
                js_round_u8(f64::from(mask_a) * f64::from(ta) / 255.0)
            } else {
                mask_a
            };
            let off = ((y * surface_size + x) as usize) * 4;
            out_rgba[off] = tr;
            out_rgba[off + 1] = tg;
            out_rgba[off + 2] = tb;
            out_rgba[off + 3] = final_a;
        }
    }
    Ok(pixel_count)
}
