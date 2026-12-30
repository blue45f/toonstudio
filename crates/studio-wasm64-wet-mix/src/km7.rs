//! 클린룸 7밴드 분광 Kubelka-Munk(`f32` + 256엔트리 sRGB LUT) · RGB · RYB 안료 혼색.
//!
//! `studio-webgpu-km7-spectral-core.ts` 및 `studio-fluid-paint-reference.ts`와 1:1 수식 일치.
//! `mixbox` 등 외부 독점 상수나 테이블을 전혀 사용하지 않는다.

#![forbid(unsafe_code)]

use crate::math::{cbrt_f32, clamp01, clamp_channel, clamp_range, floor_f32, pow_f32, sqrt_f32};

pub const KM7_REFLECTANCE_FLOOR: f32 = 0.002;
pub const KM7_DEFAULT_CONCENTRATION_GAMMA: f32 = 1.65;
pub const KM7_DEFAULT_CHROMA_PRESERVE: f32 = 0.35;
const INV_LINEAR_GAMMA: f32 = 1.0 / 2.4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum MixModel {
    Lerp = 0,
    Km7 = 1,
    Ryb = 2,
}

impl MixModel {
    #[inline]
    pub fn from_u32(value: u32) -> Option<Self> {
        match value {
            0 => Some(Self::Lerp),
            1 => Some(Self::Km7),
            2 => Some(Self::Ryb),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Km7Options {
    pub tinting_strength_a: f32,
    pub tinting_strength_b: f32,
    pub concentration_gamma: f32,
    pub chroma_preserve: f32,
}

impl Default for Km7Options {
    fn default() -> Self {
        Self {
            tinting_strength_a: 1.0,
            tinting_strength_b: 1.0,
            concentration_gamma: KM7_DEFAULT_CONCENTRATION_GAMMA,
            chroma_preserve: KM7_DEFAULT_CHROMA_PRESERVE,
        }
    }
}

/// 256엔트리 sRGB8 → linear `[0, 1]` LUT (세션당 1회 생성·재사용, 바이너리 `.data` 0B).
pub struct Srgb8Lut {
    table: [f32; 256],
}

impl Srgb8Lut {
    pub fn new() -> Self {
        let mut table = [0.0f32; 256];
        let mut i = 0usize;
        while i < 256 {
            let x = (i as f32) / 255.0;
            table[i] = if x <= 0.04045 {
                x / 12.92
            } else {
                pow_f32((x + 0.055) / 1.055, 2.4)
            };
            i += 1;
        }
        Self { table }
    }

    #[inline]
    pub fn to_linear(&self, channel255: f32) -> f32 {
        if !channel255.is_finite() || channel255 <= 0.0 {
            return 0.0;
        }
        if channel255 >= 255.0 {
            return 1.0;
        }
        let f = floor_f32(channel255);
        let idx = f as usize;
        if idx >= 255 {
            return self.table[255];
        }
        let lo = self.table[idx];
        let frac = channel255 - f;
        if frac == 0.0 {
            lo
        } else {
            lo + (self.table[idx + 1] - lo) * frac
        }
    }
}

impl Default for Srgb8Lut {
    fn default() -> Self {
        Self::new()
    }
}

#[inline]
fn linear_to_srgb(channel: f32) -> f32 {
    if !channel.is_finite() || channel <= 0.0 {
        0.0
    } else if channel >= 1.0 {
        1.0
    } else if channel <= 0.003_130_8 {
        channel * 12.92
    } else {
        1.055 * pow_f32(channel, INV_LINEAR_GAMMA) - 0.055
    }
}

#[inline]
fn clamp_band(v: f32) -> f32 {
    if v < KM7_REFLECTANCE_FLOOR {
        KM7_REFLECTANCE_FLOOR
    } else if v > 1.0 {
        1.0
    } else {
        v
    }
}

#[inline]
fn project_to_bands(r: f32, g: f32, b: f32) -> [f32; 7] {
    [
        clamp_band(r * 0.16 + g * 0.02 + b * 0.82),
        clamp_band(r * 0.03 + g * 0.07 + b * 0.90),
        clamp_band(r * 0.02 + g * 0.54 + b * 0.44),
        clamp_band(r * 0.03 + g * 0.86 + b * 0.11),
        clamp_band(r * 0.56 + g * 0.42 + b * 0.02),
        clamp_band(r * 0.90 + g * 0.08 + b * 0.02),
        clamp_band(r * 0.90 + g * 0.02 + b * 0.08),
    ]
}

#[inline]
fn oklab_lms_cbrt(r: f32, g: f32, b: f32) -> (f32, f32, f32) {
    let l = cbrt_f32((0.412_221_47 * r + 0.536_332_54 * g + 0.051_445_99 * b).max(0.0));
    let m = cbrt_f32((0.211_903_50 * r + 0.680_699_55 * g + 0.107_396_96 * b).max(0.0));
    let s = cbrt_f32((0.088_302_46 * r + 0.281_718_84 * g + 0.629_978_70 * b).max(0.0));
    (l, m, s)
}

#[inline]
fn oklab_ab(l: f32, m: f32, s: f32) -> (f32, f32) {
    (
        1.977_998_5 * l - 2.428_592_2 * m + 0.450_593_7 * s,
        0.025_904_037 * l + 0.782_771_77 * m - 0.808_675_77 * s,
    )
}

/// 7밴드 분광 Kubelka-Munk + 잠재 농도 가중 + Oklab 채도 보존 혼색 (`0..255` 입출력).
#[allow(clippy::too_many_arguments)]
pub fn mix_km7_srgb8(
    lut: &Srgb8Lut,
    ar: f32,
    ag: f32,
    ab: f32,
    br: f32,
    bg: f32,
    bb: f32,
    t: f32,
    opts: Km7Options,
) -> [f32; 3] {
    let mt = clamp01(t);
    if mt <= 0.0 {
        return [clamp_channel(ar), clamp_channel(ag), clamp_channel(ab)];
    }
    if mt >= 1.0 {
        return [clamp_channel(br), clamp_channel(bg), clamp_channel(bb)];
    }

    let lar = lut.to_linear(ar);
    let lag = lut.to_linear(ag);
    let lab = lut.to_linear(ab);
    let lbr = lut.to_linear(br);
    let lbg = lut.to_linear(bg);
    let lbb = lut.to_linear(bb);

    let ba = project_to_bands(lar, lag, lab);
    let bb_s = project_to_bands(lbr, lbg, lbb);
    let lum_a = (0.2126 * lar + 0.7152 * lag + 0.0722 * lab).max(KM7_REFLECTANCE_FLOOR);
    let lum_b = (0.2126 * lbr + 0.7152 * lbg + 0.0722 * lbb).max(KM7_REFLECTANCE_FLOOR);

    let ts_a = clamp_range(opts.tinting_strength_a, 0.1, 8.0);
    let ts_b = clamp_range(opts.tinting_strength_b, 0.1, 8.0);
    let gamma = clamp_range(opts.concentration_gamma, 0.5, 3.0);
    let chroma_preserve = clamp_range(opts.chroma_preserve, 0.0, 1.0);

    let c_a = pow_f32(1.0 - mt, gamma) * ts_a * lum_a;
    let c_b = pow_f32(mt, gamma) * ts_b * lum_b;
    let inv_total = 1.0 / (c_a + c_b).max(1e-7);

    let mut m = [0.0f32; 7];
    for i in 0..7 {
        let ra = ba[i];
        let rb = bb_s[i];
        let da = 1.0 - ra;
        let db = 1.0 - rb;
        let q = (((da * da) / (2.0 * ra)) * c_a + ((db * db) / (2.0 * rb)) * c_b) * inv_total;
        m[i] = if q > 0.0 {
            1.0 / (1.0 + q + sqrt_f32(q * q + 2.0 * q))
        } else {
            1.0
        };
    }

    let mut out_r = clamp01(
        0.039_103 * m[0] - 0.018_961 * m[1] - 0.097_571 * m[2] - 0.166_425 * m[3]
            + 0.347_685 * m[4]
            + 0.540_144 * m[5]
            + 0.356_026 * m[6],
    );
    let mut out_g = clamp01(
        -0.110_624 * m[0] - 0.162_648 * m[1] + 0.336_23 * m[2] + 0.844_858 * m[3]
            + 0.271_934 * m[4]
            - 0.086_017 * m[5]
            - 0.093_732 * m[6],
    );
    let mut out_b = clamp01(
        0.349_44 * m[0] + 0.690_429 * m[1] + 0.252_564 * m[2] - 0.160_496 * m[3]
            - 0.123_187 * m[4]
            - 0.029_39 * m[5]
            + 0.020_64 * m[6],
    );

    if chroma_preserve > 0.0 {
        let (la, ma, sa) = oklab_lms_cbrt(lar, lag, lab);
        let (aa, ba_lab) = oklab_ab(la, ma, sa);
        let (lb, mb, sb) = oklab_lms_cbrt(lbr, lbg, lbb);
        let (ab_l, bb_lab) = oklab_ab(lb, mb, sb);
        let (lm, mm, sm) = oklab_lms_cbrt(out_r, out_g, out_b);
        let l_mid = 0.210_454_26 * lm + 0.793_617_8 * mm - 0.004_072_047 * sm;
        let (am, bm) = oklab_ab(lm, mm, sm);

        let c_a_ok = sqrt_f32(aa * aa + ba_lab * ba_lab);
        let c_b_ok = sqrt_f32(ab_l * ab_l + bb_lab * bb_lab);
        let c_m_ok = sqrt_f32(am * am + bm * bm);
        let target_c = c_a_ok.min(c_b_ok) * 0.85 + c_a_ok.max(c_b_ok) * 0.15;
        if c_m_ok > 0.015 && target_c > c_m_ok {
            let bell = 4.0 * mt * (1.0 - mt);
            let boost = 1.0 + chroma_preserve * bell * ((target_c - c_m_ok) / c_m_ok).min(0.65);
            let bam = am * boost;
            let bbm = bm * boost;
            let lr = l_mid + 0.396_337_78 * bam + 0.215_803_76 * bbm;
            let mr = l_mid - 0.105_561_35 * bam - 0.063_854_17 * bbm;
            let sr = l_mid - 0.089_484_18 * bam - 1.291_485_5 * bbm;
            let ll = lr * lr * lr;
            let mm3 = mr * mr * mr;
            let ss = sr * sr * sr;
            out_r = clamp01(4.076_741_7 * ll - 3.307_711_6 * mm3 + 0.230_969_93 * ss);
            out_g = clamp01(-1.268_438 * ll + 2.609_757_4 * mm3 - 0.341_319_4 * ss);
            out_b = clamp01(-0.004_196_086_3 * ll - 0.703_418_6 * mm3 + 1.707_614_7 * ss);
        }
    }

    [
        linear_to_srgb(out_r) * 255.0,
        linear_to_srgb(out_g) * 255.0,
        linear_to_srgb(out_b) * 255.0,
    ]
}

const RYB_CUBE: [[f32; 3]; 8] = [
    [1.0, 1.0, 1.0],
    [1.0, 0.0, 0.0],
    [0.163, 0.373, 0.6],
    [1.0, 1.0, 0.0],
    [1.0, 0.5, 0.0],
    [0.0, 0.66, 0.2],
    [0.5, 0.0, 0.5],
    [0.2, 0.094, 0.0],
];

#[inline]
pub fn rgb_to_ryb(r: f32, g: f32, b: f32) -> [f32; 3] {
    [clamp01(1.0 - g), clamp01(1.0 - r), clamp01(1.0 - b)]
}

#[inline]
pub fn ryb_to_rgb(r: f32, y: f32, b: f32) -> [f32; 3] {
    let x = clamp01(r);
    let yv = clamp01(y);
    let z = clamp01(b);
    let ix = 1.0 - x;
    let iy = 1.0 - yv;
    let iz = 1.0 - z;
    let mut out = [0.0f32; 3];
    for c in 0..3 {
        out[c] = RYB_CUBE[0][c] * ix * iy * iz
            + RYB_CUBE[1][c] * x * iy * iz
            + RYB_CUBE[2][c] * ix * yv * iz
            + RYB_CUBE[3][c] * ix * iy * z
            + RYB_CUBE[4][c] * x * iy * z
            + RYB_CUBE[5][c] * ix * yv * z
            + RYB_CUBE[6][c] * x * yv * iz
            + RYB_CUBE[7][c] * x * yv * z;
    }
    out
}

/// 끝점 무손실 보정된 Gossett-Chen RYB 혼색 (`studio-wet-mix.ts:658-668` 일치).
#[allow(clippy::too_many_arguments)]
pub fn mix_ryb_srgb8(
    ar: f32,
    ag: f32,
    ab: f32,
    br: f32,
    bg: f32,
    bb: f32,
    t: f32,
    paint_ryb: [f32; 3],
    paint_back: [f32; 3],
) -> [f32; 3] {
    let w = clamp01(t);
    let keep = 1.0 - w;
    let well_ryb = rgb_to_ryb(br / 255.0, bg / 255.0, bb / 255.0);
    let mixed = ryb_to_rgb(
        paint_ryb[0] * keep + well_ryb[0] * w,
        paint_ryb[1] * keep + well_ryb[1] * w,
        paint_ryb[2] * keep + well_ryb[2] * w,
    );
    let well_back = ryb_to_rgb(well_ryb[0], well_ryb[1], well_ryb[2]);
    [
        clamp_channel(ar * keep + br * w + (mixed[0] - (paint_back[0] * keep + well_back[0] * w)) * 255.0),
        clamp_channel(ag * keep + bg * w + (mixed[1] - (paint_back[1] * keep + well_back[1] * w)) * 255.0),
        clamp_channel(ab * keep + bb * w + (mixed[2] - (paint_back[2] * keep + well_back[2] * w)) * 255.0),
    ]
}
