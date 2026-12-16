//! SceneIR -> RGBA8 rendering on top of vello_cpu (matrix E04: deterministic
//! CPU baseline for cross-renderer diff, golden images and GPU-loss recovery).

use std::fmt;

use vello_cpu::color::{AlphaColor, Srgb};
use vello_cpu::kurbo::{BezPath, Cap, Join, Point, Stroke};
use vello_cpu::peniko::{BlendMode, Compose, Gradient, Mix};
use vello_cpu::{Level, Pixmap, RenderContext, RenderSettings, Resources};

use crate::scene::{
    BlendModeIR, ColorIR, FillRuleIR, PaintIR, PathIR, PathVerbIR, SceneIR, SceneNodeIR,
    StrokeCapIR, StrokeJoinIR,
};

#[derive(Debug)]
pub enum RenderError {
    /// The scene requires features this provider does not implement.
    /// Callers must route the island to a capable provider instead.
    UnsupportedFeatures(Vec<String>),
    InvalidScene(String),
}

impl fmt::Display for RenderError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            RenderError::UnsupportedFeatures(features) => write!(
                f,
                "vello-cpu provider cannot render required scene features: {}",
                features.join(", ")
            ),
            RenderError::InvalidScene(message) => write!(f, "invalid scene: {message}"),
        }
    }
}

impl std::error::Error for RenderError {}

type Color = AlphaColor<Srgb>;

fn to_color(color: &ColorIR) -> Color {
    Color::new([color.r, color.g, color.b, color.a])
}

fn to_color_with_opacity(color: &ColorIR, opacity: f32) -> Color {
    Color::new([color.r, color.g, color.b, color.a * opacity])
}

fn to_bez_path(path: &PathIR) -> BezPath {
    let mut bez = BezPath::new();
    for verb in &path.verbs {
        match *verb {
            PathVerbIR::M { x, y } => bez.move_to(Point::new(x, y)),
            PathVerbIR::L { x, y } => bez.line_to(Point::new(x, y)),
            PathVerbIR::Q { cx, cy, x, y } => {
                bez.quad_to(Point::new(cx, cy), Point::new(x, y));
            }
            PathVerbIR::C {
                c1x,
                c1y,
                c2x,
                c2y,
                x,
                y,
            } => bez.curve_to(Point::new(c1x, c1y), Point::new(c2x, c2y), Point::new(x, y)),
            PathVerbIR::Z => bez.close_path(),
        }
    }
    bez
}

fn to_blend(blend: BlendModeIR) -> BlendMode {
    let mix = match blend {
        BlendModeIR::SrcOver => Mix::Normal,
        BlendModeIR::Multiply => Mix::Multiply,
        BlendModeIR::Screen => Mix::Screen,
        BlendModeIR::Darken => Mix::Darken,
        BlendModeIR::Lighten => Mix::Lighten,
    };
    BlendMode::new(mix, Compose::SrcOver)
}

fn gradient_stops(stops: &[crate::scene::GradientStopIR], opacity: f32) -> Vec<(f32, Color)> {
    stops
        .iter()
        .map(|stop| (stop.offset, to_color_with_opacity(&stop.color, opacity)))
        .collect()
}

/// Applies paint + fill/stroke for one path node. Solid paints fold node
/// opacity into the paint alpha; gradients fold it into the stop alphas — both
/// stay single-draw so coverage semantics match the Skia adapter.
fn set_paint(ctx: &mut RenderContext, paint: &PaintIR, opacity: f32) {
    match paint {
        PaintIR::Solid { color } => ctx.set_paint(to_color_with_opacity(color, opacity)),
        PaintIR::LinearGradient { from, to, stops } => {
            let gradient =
                Gradient::new_linear(Point::new(from[0], from[1]), Point::new(to[0], to[1]))
                    .with_stops(gradient_stops(stops, opacity).as_slice());
            ctx.set_paint(gradient);
        }
        PaintIR::RadialGradient {
            center,
            radius,
            stops,
        } => {
            let gradient = Gradient::new_radial(Point::new(center[0], center[1]), *radius as f32)
                .with_stops(gradient_stops(stops, opacity).as_slice());
            ctx.set_paint(gradient);
        }
        PaintIR::SweepGradient {
            center,
            start_angle_deg,
            end_angle_deg,
            stops,
        } => {
            // IR degrees -> peniko radians; the +X-axis / clockwise-in-y-down
            // convention matches 1:1, so only the unit changes.
            let gradient = Gradient::new_sweep(
                Point::new(center[0], center[1]),
                start_angle_deg.to_radians() as f32,
                end_angle_deg.to_radians() as f32,
            )
            .with_stops(gradient_stops(stops, opacity).as_slice());
            ctx.set_paint(gradient);
        }
    }
}

/// Rejects paints vello_cpu would degrade silently instead of erroring:
/// a sweep window with `end <= start` collapses to the first stop color inside
/// peniko's degenerate handling. The canonical zod schema already forbids it;
/// this guard keeps direct crate consumers on the same honest contract.
fn collect_invalid_paints(nodes: &[SceneNodeIR], problems: &mut Vec<String>) {
    fn check(id: &str, paint: &PaintIR, problems: &mut Vec<String>) {
        if let PaintIR::SweepGradient {
            start_angle_deg,
            end_angle_deg,
            ..
        } = paint
        {
            if end_angle_deg.partial_cmp(start_angle_deg) != Some(std::cmp::Ordering::Greater) {
                problems.push(format!(
                    "node {id}: sweep-gradient requires endAngleDeg > startAngleDeg (got {start_angle_deg}..{end_angle_deg})"
                ));
            }
        }
    }
    for node in nodes {
        match node {
            SceneNodeIR::FillPath { id, paint, .. } | SceneNodeIR::StrokePath { id, paint, .. } => {
                check(id, paint, problems)
            }
            SceneNodeIR::Group { children, .. } => collect_invalid_paints(children, problems),
            SceneNodeIR::Text { .. } => {}
        }
    }
}

fn collect_unsupported(nodes: &[SceneNodeIR], unsupported: &mut Vec<String>) {
    for node in nodes {
        match node {
            SceneNodeIR::Text { .. } => {
                let feature = "render.text.paragraph".to_string();
                if !unsupported.contains(&feature) {
                    unsupported.push(feature);
                }
            }
            SceneNodeIR::Group { children, .. } => collect_unsupported(children, unsupported),
            _ => {}
        }
    }
}

fn render_nodes(ctx: &mut RenderContext, nodes: &[SceneNodeIR]) {
    for node in nodes {
        match node {
            SceneNodeIR::FillPath {
                path,
                paint,
                opacity,
                blend,
                fill_rule,
                ..
            } => {
                let bez = to_bez_path(path);
                ctx.set_fill_rule(match fill_rule {
                    FillRuleIR::NonZero => vello_cpu::peniko::Fill::NonZero,
                    FillRuleIR::EvenOdd => vello_cpu::peniko::Fill::EvenOdd,
                });
                let layered = *blend != BlendModeIR::SrcOver;
                if layered {
                    ctx.push_layer(None, Some(to_blend(*blend)), None, None, None);
                }
                set_paint(ctx, paint, *opacity);
                ctx.fill_path(&bez);
                if layered {
                    ctx.pop_layer();
                }
            }
            SceneNodeIR::StrokePath {
                path,
                paint,
                opacity,
                blend,
                stroke_width,
                cap,
                join,
                miter_limit,
                ..
            } => {
                let bez = to_bez_path(path);
                let cap = match cap {
                    StrokeCapIR::Butt => Cap::Butt,
                    StrokeCapIR::Round => Cap::Round,
                    StrokeCapIR::Square => Cap::Square,
                };
                let join = match join {
                    StrokeJoinIR::Miter => Join::Miter,
                    StrokeJoinIR::Round => Join::Round,
                    StrokeJoinIR::Bevel => Join::Bevel,
                };
                let stroke = Stroke::new(*stroke_width)
                    .with_caps(cap)
                    .with_join(join)
                    .with_miter_limit(*miter_limit);
                ctx.set_stroke(stroke);
                let layered = *blend != BlendModeIR::SrcOver;
                if layered {
                    ctx.push_layer(None, Some(to_blend(*blend)), None, None, None);
                }
                set_paint(ctx, paint, *opacity);
                ctx.stroke_path(&bez);
                if layered {
                    ctx.pop_layer();
                }
            }
            SceneNodeIR::Group {
                opacity,
                blend,
                clip,
                children,
                ..
            } => {
                let clip_bez = clip.as_ref().map(to_bez_path);
                ctx.push_layer(
                    clip_bez.as_ref(),
                    Some(to_blend(*blend)),
                    Some(*opacity),
                    None,
                    None,
                );
                render_nodes(ctx, children);
                ctx.pop_layer();
            }
            SceneNodeIR::Text { .. } => {
                // Unreachable: render_scene rejects text scenes up front.
                unreachable!("text nodes are rejected before rendering");
            }
        }
    }
}

/// Renders a SceneIR to straight (unpremultiplied) RGBA8 bytes, row-major.
pub fn render_scene(scene: &SceneIR) -> Result<Vec<u8>, RenderError> {
    if scene.version != 11 {
        return Err(RenderError::InvalidScene(format!(
            "unsupported scene version: {}",
            scene.version
        )));
    }
    if scene.width == 0
        || scene.height == 0
        || scene.width > u16::MAX as u32
        || scene.height > u16::MAX as u32
    {
        return Err(RenderError::InvalidScene(format!(
            "scene size out of range: {}x{}",
            scene.width, scene.height
        )));
    }
    let mut unsupported = Vec::new();
    collect_unsupported(&scene.nodes, &mut unsupported);
    if !unsupported.is_empty() {
        return Err(RenderError::UnsupportedFeatures(unsupported));
    }
    let mut invalid_paints = Vec::new();
    collect_invalid_paints(&scene.nodes, &mut invalid_paints);
    if !invalid_paints.is_empty() {
        return Err(RenderError::InvalidScene(invalid_paints.join("; ")));
    }

    let width = scene.width as u16;
    let height = scene.height as u16;
    // Single-threaded baseline SIMD level keeps output bit-stable across hosts
    // (lane-count differences must not change golden images).
    let settings = RenderSettings {
        level: Level::baseline(),
        num_threads: 0,
    };
    let mut ctx = RenderContext::new_with(width, height, settings);

    // Background as an explicit full-canvas fill keeps compositing math in one
    // code path (no special clear semantics to diverge from other adapters).
    let full = vello_cpu::kurbo::Rect::new(0.0, 0.0, scene.width as f64, scene.height as f64);
    ctx.set_paint(to_color(&scene.background));
    ctx.fill_rect(&full);

    render_nodes(&mut ctx, &scene.nodes);

    ctx.flush();
    let mut pixmap = Pixmap::new(width, height);
    let mut resources = Resources::new();
    ctx.render(&mut pixmap, &mut resources);

    Ok(unpremultiply(pixmap.data_as_u8_slice()))
}

const UNPREMULTIPLY_SHIFT: u32 = 22;
const UNPREMULTIPLY_HALF: u32 = 1 << (UNPREMULTIPLY_SHIFT - 1);

const fn build_unpremultiply_recip_q22() -> [u32; 256] {
    let mut table = [0_u32; 256];
    let mut a = 1_u32;
    while a < 256 {
        // Ceiling of `(255 << 22) / a` matches `((c * 255 + a / 2) / a).min(255)`
        // with 0-diff for all 65,536 (c, a) pairs when `c` is pre-clamped to `a`.
        // Note: `table[0] == 0` so transparent pixels (`c.min(0) == 0`) also yield 0
        // branchlessly.
        table[a as usize] = (255_u32 << UNPREMULTIPLY_SHIFT).div_ceil(a);
        a += 1;
    }
    table
}

const UNPREMULTIPLY_RECIP_Q22: [u32; 256] = build_unpremultiply_recip_q22();

#[inline(always)]
fn unpremultiply_pixel_lut(pixel: [u8; 4]) -> [u8; 4] {
    let a = pixel[3];
    if a == 255 {
        return pixel;
    }
    if a == 0 {
        return [0, 0, 0, 0];
    }
    let recip = UNPREMULTIPLY_RECIP_Q22[a as usize];
    let r =
        ((u32::from(pixel[0].min(a)) * recip + UNPREMULTIPLY_HALF) >> UNPREMULTIPLY_SHIFT) as u8;
    let g =
        ((u32::from(pixel[1].min(a)) * recip + UNPREMULTIPLY_HALF) >> UNPREMULTIPLY_SHIFT) as u8;
    let b =
        ((u32::from(pixel[2].min(a)) * recip + UNPREMULTIPLY_HALF) >> UNPREMULTIPLY_SHIFT) as u8;
    [r, g, b, a]
}

#[inline]
fn unpremultiply_scalar_into(premul: &[u8], out: &mut [u8]) {
    let (src_px, _) = premul.as_chunks::<4>();
    let (dst_px, _) = out.as_chunks_mut::<4>();
    let len = src_px.len();
    let mut i = 0_usize;
    let unroll = len & !3_usize;
    while i < unroll {
        let a0 = src_px[i][3];
        let a1 = src_px[i + 1][3];
        let a2 = src_px[i + 2][3];
        let a3 = src_px[i + 3][3];
        if (a0 & a1 & a2 & a3) == 255 {
            dst_px[i] = src_px[i];
            dst_px[i + 1] = src_px[i + 1];
            dst_px[i + 2] = src_px[i + 2];
            dst_px[i + 3] = src_px[i + 3];
        } else if (a0 | a1 | a2 | a3) != 0 {
            dst_px[i] = unpremultiply_pixel_lut(src_px[i]);
            dst_px[i + 1] = unpremultiply_pixel_lut(src_px[i + 1]);
            dst_px[i + 2] = unpremultiply_pixel_lut(src_px[i + 2]);
            dst_px[i + 3] = unpremultiply_pixel_lut(src_px[i + 3]);
        }
        i += 4;
    }
    while i < len {
        let px = src_px[i];
        if px[3] != 0 {
            dst_px[i] = unpremultiply_pixel_lut(px);
        }
        i += 1;
    }
}

#[cfg(target_arch = "aarch64")]
#[inline]
unsafe fn unpremultiply_channel_neon_16(
    ch: std::arch::aarch64::uint8x16_t,
    r0: std::arch::aarch64::uint32x4_t,
    r1: std::arch::aarch64::uint32x4_t,
    r2: std::arch::aarch64::uint32x4_t,
    r3: std::arch::aarch64::uint32x4_t,
) -> std::arch::aarch64::uint8x16_t {
    use std::arch::aarch64::{
        vcombine_u16, vcombine_u8, vget_high_u16, vget_high_u8, vget_low_u16, vget_low_u8,
        vmovl_u16, vmovl_u8, vmovn_u16, vmovn_u32, vmulq_u32, vrshrq_n_u32,
    };
    let ch_lo16 = vmovl_u8(vget_low_u8(ch));
    let ch_hi16 = vmovl_u8(vget_high_u8(ch));

    let p0 = vrshrq_n_u32::<22>(vmulq_u32(vmovl_u16(vget_low_u16(ch_lo16)), r0));
    let p1 = vrshrq_n_u32::<22>(vmulq_u32(vmovl_u16(vget_high_u16(ch_lo16)), r1));
    let p2 = vrshrq_n_u32::<22>(vmulq_u32(vmovl_u16(vget_low_u16(ch_hi16)), r2));
    let p3 = vrshrq_n_u32::<22>(vmulq_u32(vmovl_u16(vget_high_u16(ch_hi16)), r3));

    let lo16 = vcombine_u16(vmovn_u32(p0), vmovn_u32(p1));
    let hi16 = vcombine_u16(vmovn_u32(p2), vmovn_u32(p3));
    vcombine_u8(vmovn_u16(lo16), vmovn_u16(hi16))
}

#[cfg(target_arch = "aarch64")]
fn unpremultiply_neon_into(premul: &[u8], out: &mut [u8]) {
    use std::arch::aarch64::{
        uint8x16x4_t, vld1q_u32, vld4q_u8, vmaxvq_u8, vminq_u8, vminvq_u8, vst1q_u8, vst4q_u8,
    };

    let len = premul.len().min(out.len()) & !3_usize;
    let block_end = len & !63_usize;
    let src_ptr = premul.as_ptr();
    let dst_ptr = out.as_mut_ptr();
    let mut offset = 0_usize;

    // SAFETY: `offset + 64 <= block_end <= premul.len().min(out.len())`,
    // NEON is mandatory on all `aarch64` targets, and `premul`/`out` are disjoint slices.
    unsafe {
        while offset < block_end {
            let rgba = vld4q_u8(src_ptr.add(offset));
            let a = rgba.3;
            if vminvq_u8(a) == 255 {
                let s = src_ptr.add(offset);
                let d = dst_ptr.add(offset);
                vst1q_u8(d, std::arch::aarch64::vld1q_u8(s));
                vst1q_u8(d.add(16), std::arch::aarch64::vld1q_u8(s.add(16)));
                vst1q_u8(d.add(32), std::arch::aarch64::vld1q_u8(s.add(32)));
                vst1q_u8(d.add(48), std::arch::aarch64::vld1q_u8(s.add(48)));
            } else if vmaxvq_u8(a) != 0 {
                let mut alphas = [0_u8; 16];
                vst1q_u8(alphas.as_mut_ptr(), a);
                let mut recips = [0_u32; 16];
                for lane in 0..16 {
                    recips[lane] = UNPREMULTIPLY_RECIP_Q22[alphas[lane] as usize];
                }
                let r0 = vld1q_u32(recips.as_ptr());
                let r1 = vld1q_u32(recips.as_ptr().add(4));
                let r2 = vld1q_u32(recips.as_ptr().add(8));
                let r3 = vld1q_u32(recips.as_ptr().add(12));

                let out_r = unpremultiply_channel_neon_16(vminq_u8(rgba.0, a), r0, r1, r2, r3);
                let out_g = unpremultiply_channel_neon_16(vminq_u8(rgba.1, a), r0, r1, r2, r3);
                let out_b = unpremultiply_channel_neon_16(vminq_u8(rgba.2, a), r0, r1, r2, r3);
                vst4q_u8(dst_ptr.add(offset), uint8x16x4_t(out_r, out_g, out_b, a));
            }
            offset += 64;
        }
    }

    if offset < len {
        unpremultiply_scalar_into(&premul[offset..len], &mut out[offset..len]);
    }
}

fn unpremultiply(premul: &[u8]) -> Vec<u8> {
    let aligned_len = premul.len() & !3_usize;
    let mut out = vec![0_u8; aligned_len];
    #[cfg(target_arch = "aarch64")]
    {
        unpremultiply_neon_into(&premul[..aligned_len], &mut out);
    }
    #[cfg(not(target_arch = "aarch64"))]
    {
        unpremultiply_scalar_into(&premul[..aligned_len], &mut out);
    }
    out
}

pub fn parse_scene(json: &str) -> Result<SceneIR, RenderError> {
    serde_json::from_str(json).map_err(|error| RenderError::InvalidScene(error.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    fn unpremultiply_reference(premul: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(premul.len());
        for pixel in premul.as_chunks::<4>().0 {
            let a = pixel[3] as u32;
            if a == 0 {
                out.extend_from_slice(&[0, 0, 0, 0]);
            } else {
                let unmul = |c: u8| -> u8 { ((c as u32 * 255 + a / 2) / a).min(255) as u8 };
                out.extend_from_slice(&[
                    unmul(pixel[0]),
                    unmul(pixel[1]),
                    unmul(pixel[2]),
                    a as u8,
                ]);
            }
        }
        out
    }

    #[test]
    fn unpremultiply_lut_matches_reference_exhaustively_for_all_65536_pairs() {
        // Exhaustively verify all 256 x 256 (channel, alpha) combinations across
        // scalar LUT and the full public unpremultiply() path (including NEON 16-px blocks + tail).
        let mut premul = Vec::with_capacity(256 * 256 * 4);
        for a in 0_u16..=255 {
            for c in 0_u16..=255 {
                let c_u8 = c as u8;
                let a_u8 = a as u8;
                let px = [c_u8, c_u8.wrapping_mul(3), c_u8 ^ 0x5A, a_u8];
                premul.extend_from_slice(&px);

                let expected_c = if a == 0 {
                    0_u8
                } else {
                    ((u32::from(c_u8) * 255 + u32::from(a_u8) / 2) / u32::from(a_u8)).min(255) as u8
                };
                let lut_px = unpremultiply_pixel_lut(px);
                assert_eq!(
                    lut_px[0], expected_c,
                    "scalar LUT mismatch for c={c_u8}, a={a_u8}"
                );
                assert_eq!(lut_px[3], if a == 0 { 0 } else { a_u8 });
            }
        }

        // Append non-16-pixel tail (3 pixels) to exercise both SIMD loop and scalar tail.
        premul.extend_from_slice(&[0, 0, 0, 0, 128, 64, 255, 128, 255, 255, 255, 255]);

        let expected = unpremultiply_reference(&premul);
        let actual = unpremultiply(&premul);
        assert_eq!(
            actual, expected,
            "full unpremultiply() must be 0-diff vs reference"
        );

        let mut scalar_out = vec![0_u8; premul.len()];
        unpremultiply_scalar_into(&premul, &mut scalar_out);
        assert_eq!(
            scalar_out, expected,
            "scalar unpremultiply must be 0-diff vs reference"
        );
    }

    #[test]
    #[ignore = "manual 4K release benchmark: cargo test --release --lib -- --ignored --nocapture"]
    fn bench_unpremultiply_4k_before_vs_after() {
        const WIDTH: usize = 3840;
        const HEIGHT: usize = 2160;
        const BYTES: usize = WIDTH * HEIGHT * 4;

        // 1) Realistic mixed 4K vector snapshot (~70% opaque bg, ~20% anti-aliased/semi-transparent, ~10% transparent)
        let mut mixed = vec![0_u8; BYTES];
        // 2) Pure semi-transparent worst-case 4K buffer (every pixel a in 1..=254)
        let mut semi_only = vec![0_u8; BYTES];
        // 3) Opaque 4K buffer (a == 255)
        let mut opaque_only = vec![0_u8; BYTES];

        for p in 0..(WIDTH * HEIGHT) {
            let off = p * 4;
            let r = ((p * 37 + 13) & 0xFF) as u8;
            let g = ((p * 73 + 29) & 0xFF) as u8;
            let b = ((p * 131 + 53) & 0xFF) as u8;

            let semi_a = ((p % 254) + 1) as u8;
            semi_only[off] = r.min(semi_a);
            semi_only[off + 1] = g.min(semi_a);
            semi_only[off + 2] = b.min(semi_a);
            semi_only[off + 3] = semi_a;

            opaque_only[off] = r;
            opaque_only[off + 1] = g;
            opaque_only[off + 2] = b;
            opaque_only[off + 3] = 255;

            let bucket = (p / 64) % 10;
            if bucket < 7 {
                mixed[off] = r;
                mixed[off + 1] = g;
                mixed[off + 2] = b;
                mixed[off + 3] = 255;
            } else if bucket < 9 {
                mixed[off] = r.min(semi_a);
                mixed[off + 1] = g.min(semi_a);
                mixed[off + 2] = b.min(semi_a);
                mixed[off + 3] = semi_a;
            }
        }

        for (label, buf) in [
            ("mixed_4k", &mixed),
            ("semi_only_4k", &semi_only),
            ("opaque_4k", &opaque_only),
        ] {
            let expected = unpremultiply_reference(buf);
            let actual = unpremultiply(buf);
            assert_eq!(actual, expected, "{label} must be 0-diff");

            // Warmup
            for _ in 0..3 {
                let _ = std::hint::black_box(unpremultiply_reference(buf));
                let _ = std::hint::black_box(unpremultiply(buf));
            }

            let iters = 20_u32;
            let t0 = Instant::now();
            for _ in 0..iters {
                let _ = std::hint::black_box(unpremultiply_reference(buf));
            }
            let before_ms = t0.elapsed().as_secs_f64() * 1e3 / f64::from(iters);

            let t1 = Instant::now();
            for _ in 0..iters {
                let _ = std::hint::black_box(unpremultiply(buf));
            }
            let after_ms = t1.elapsed().as_secs_f64() * 1e3 / f64::from(iters);

            println!(
                "VELLO_UNPREMUL_4K[{label}] before_ms={before_ms:.3} after_ms={after_ms:.3} speedup={:.2}x",
                before_ms / after_ms
            );
        }
    }
}
