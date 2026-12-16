//! 256×256 타일 블렌드 합성 · XOR 타일 델타 · KM 혼색 · 텍스처 스탬프 반복 마이크로벤치마크.
//!
//! 실행:
//! `cargo run --manifest-path crates/studio-wasm64-drawing-core/Cargo.toml --release --config profile.release.opt-level=3 --example hotpath_simd_bench`

#![deny(unsafe_code)]

use std::hint::black_box;
use std::time::Instant;

use studio_wasm64_drawing_core::{
    apply_xor_tile_delta_in_place, composite_tile_dirty_rect, generate_paper_tile_lut,
    mix_pigments_km_strip, stamp_tactile_bristle_rgba, xor_tile_delta_bytes, DirtyRect, PaperKind,
    TactileBrushParams, TileBlendMode,
};

const TILE_W: u32 = 256;
const TILE_H: u32 = 256;
const TILE_PIXELS: usize = (TILE_W as usize) * (TILE_H as usize);
const TILE_BYTES: usize = TILE_PIXELS * 4;

fn make_rgba_tile(seed: u32, alpha_base: u8, alpha_span: u8) -> Vec<u8> {
    let mut out = vec![0u8; TILE_BYTES];
    let mut st = seed;
    let (chunks, _) = out.as_chunks_mut::<4>();
    for px in chunks {
        st = st.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        px[0] = (st & 0xFF) as u8;
        px[1] = ((st >> 8) & 0xFF) as u8;
        px[2] = ((st >> 16) & 0xFF) as u8;
        px[3] = alpha_base.saturating_add(((st >> 24) as u8) % alpha_span.max(1));
    }
    out
}

fn bench_ns<F: FnMut() -> usize>(warmup: usize, iters: usize, mut f: F) -> (f64, usize) {
    let mut sink = 0usize;
    for _ in 0..warmup {
        sink ^= black_box(f());
    }
    let start = Instant::now();
    for _ in 0..iters {
        sink ^= black_box(f());
    }
    let ns_per_iter = start.elapsed().as_secs_f64() * 1e9 / (iters as f64);
    (ns_per_iter, sink)
}

fn main() {
    let dst_orig = make_rgba_tile(0x1122_3344, 180, 76);
    let src_semi = make_rgba_tile(0x5566_7788, 120, 136);
    let src_opaque = make_rgba_tile(0x99AA_BBCC, 255, 1);
    let mut dst = dst_orig.clone();
    let mut delta = vec![0u8; TILE_BYTES];
    let full_dirty = DirtyRect {
        x: 0,
        y: 0,
        width: TILE_W,
        height: TILE_H,
    };

    let modes = [
        ("normal_semi", TileBlendMode::Normal, &src_semi, 204u8),
        (
            "normal_opaque_255",
            TileBlendMode::Normal,
            &src_opaque,
            255u8,
        ),
        ("multiply_semi", TileBlendMode::Multiply, &src_semi, 204u8),
        ("screen_semi", TileBlendMode::Screen, &src_semi, 204u8),
        ("overlay_semi", TileBlendMode::Overlay, &src_semi, 204u8),
        ("darken_semi", TileBlendMode::Darken, &src_semi, 204u8),
        ("lighten_semi", TileBlendMode::Lighten, &src_semi, 204u8),
        (
            "linear_burn_semi",
            TileBlendMode::LinearBurn,
            &src_semi,
            204u8,
        ),
        ("add_semi", TileBlendMode::Add, &src_semi, 204u8),
        (
            "soft_light_semi",
            TileBlendMode::SoftLight,
            &src_semi,
            204u8,
        ),
    ];

    let mut total_sink = 0usize;
    println!("{{");
    println!(
        "  \"arch\": \"{}\", \"os\": \"{}\", \"tilePixels\": {}, \"benchmarks\": {{",
        std::env::consts::ARCH,
        std::env::consts::OS,
        TILE_PIXELS
    );

    for (name, mode, src, opacity) in modes {
        let (ns, sink) = bench_ns(15, 200, || {
            dst.copy_from_slice(&dst_orig);
            let n = composite_tile_dirty_rect(
                black_box(&mut dst),
                black_box(src),
                TILE_W,
                TILE_H,
                full_dirty,
                mode,
                opacity,
            )
            .expect("composite");
            n ^ (dst[0] as usize) ^ (dst[TILE_BYTES - 1] as usize)
        });
        total_sink ^= sink;
        let mpix_s = (TILE_PIXELS as f64) / (ns / 1e3);
        let ns_per_px = ns / (TILE_PIXELS as f64);
        println!(
            "    \"composite_{name}\": {{\"nsPerTile\": {ns:.1}, \"nsPerPx\": {ns_per_px:.3}, \"mpixPerSec\": {mpix_s:.2}}},"
        );
    }

    let mut next_tile = dst_orig.clone();
    for idx in (0..next_tile.len()).step_by(8) {
        next_tile[idx] ^= 0x5A;
    }

    let (xor_ns, sink_x) = bench_ns(30, 500, || {
        xor_tile_delta_bytes(
            black_box(&dst_orig),
            black_box(&next_tile),
            black_box(&mut delta),
        )
        .expect("xor")
    });
    total_sink ^= sink_x;
    let xor_gb_s = (TILE_BYTES as f64) / xor_ns;
    println!(
        "    \"xor_tile_delta\": {{\"nsPerTile\": {xor_ns:.1}, \"gbPerSec\": {xor_gb_s:.2}}},"
    );

    let mut apply_buf = dst_orig.clone();
    let (apply_ns, sink_a) = bench_ns(30, 500, || {
        apply_xor_tile_delta_in_place(black_box(&mut apply_buf), black_box(&delta)).expect("apply")
    });
    total_sink ^= sink_a;
    let apply_gb_s = (TILE_BYTES as f64) / apply_ns;
    println!(
        "    \"apply_xor_delta\": {{\"nsPerTile\": {apply_ns:.1}, \"gbPerSec\": {apply_gb_s:.2}}},"
    );

    let (km_ns, sink_km) = bench_ns(10, 100, || {
        dst.copy_from_slice(&dst_orig);
        mix_pigments_km_strip(black_box(&mut dst), black_box(&src_semi), 0.5).expect("km")
    });
    total_sink ^= sink_km;
    let km_mpix_s = (TILE_PIXELS as f64) / (km_ns / 1e3);
    println!(
        "    \"km_mix_strip\": {{\"nsPerTile\": {km_ns:.1}, \"mpixPerSec\": {km_mpix_s:.2}}},"
    );

    let lut = generate_paper_tile_lut(PaperKind::ColdPress, 2026);
    let mut hbuf = vec![0.0_f32; TILE_PIXELS];
    let stamp_params = TactileBrushParams {
        cx: 128.0,
        cy: 128.0,
        radius: 28.0,
        ..TactileBrushParams::default()
    };
    let (stamp_ns, sink_st) = bench_ns(10, 200, || {
        let stats = stamp_tactile_bristle_rgba(
            black_box(&mut dst),
            black_box(&mut hbuf),
            TILE_W,
            TILE_H,
            &lut,
            &stamp_params,
        )
        .expect("stamp");
        stats.touched_pixels
    });
    total_sink ^= sink_st;
    println!("    \"tactile_bristle_stamp_r28\": {{\"nsPerStamp\": {stamp_ns:.1}}}");
    println!("  }},");
    println!("  \"sink\": {total_sink}");
    println!("}}");
}
