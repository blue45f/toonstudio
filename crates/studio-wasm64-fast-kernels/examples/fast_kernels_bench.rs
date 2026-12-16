//! `studio-wasm64-fast-kernels` 외곽 루프 + 고정소수점 SIMD 블렌드/브러시/Catmull-Rom 마이크로벤치마크.

#![deny(unsafe_code)]

use std::hint::black_box;
use std::time::Instant;

use studio_wasm64_fast_kernels::{
    composite_rgba_fixed_simd, composite_rgba_premul_scalar, eval_catmull_rom_batch_simd,
    meijster_edt2d_sq_f32, oil_bristle_stamp_accumulate_rgba, pack_bc1_tile_rgba_to_64bit,
    stamp_soft_dab_rgba_simd, FastBlendMode, OilBristleConfig,
};

const W: u32 = 256;
const H: u32 = 256;
const PIXELS: usize = (W as usize) * (H as usize);
const RGBA_LEN: usize = PIXELS * 4;

fn make_premul_rgba(seed: u32, alpha_base: u8, alpha_span: u8) -> Vec<u8> {
    let mut buf = vec![0u8; RGBA_LEN];
    let mut st = seed;
    let (chunks, _) = buf.as_chunks_mut::<4>();
    for px in chunks {
        st = st.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let a = alpha_base.saturating_add(((st >> 24) as u8) % alpha_span);
        let r = (((st & 0xFF) * u32::from(a) + 127) / 255) as u8;
        let g = ((((st >> 8) & 0xFF) * u32::from(a) + 127) / 255) as u8;
        let b = ((((st >> 16) & 0xFF) * u32::from(a) + 127) / 255) as u8;
        px[0] = r;
        px[1] = g;
        px[2] = b;
        px[3] = a;
    }
    buf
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
    (start.elapsed().as_secs_f64() * 1e9 / (iters as f64), sink)
}

fn main() {
    let orig = make_premul_rgba(0x1357_9BDF, 200, 56);
    let src = make_premul_rgba(0x2468_ACE1, 96, 128);
    let mut canvas = orig.clone();
    let mut bc1 = vec![0u8; ((W / 4) * (H / 4) * 8) as usize];
    let mut mask = vec![0u8; PIXELS];
    for i in 0..W as usize {
        mask[32 * (W as usize) + i] = 255;
        mask[220 * (W as usize) + i] = 255;
    }
    let mut dist_sq = vec![0.0_f32; PIXELS];

    let mut stamps = Vec::with_capacity(64 * 4);
    for i in 0..64 {
        let t = (i as f32) / 63.0;
        stamps.push(24.0 + 208.0 * t);
        stamps.push(128.0 + (t * std::f32::consts::TAU).sin() * 48.0);
        stamps.push(16.0);
        stamps.push(0.8);
    }
    let oil_cfg = OilBristleConfig {
        brush_r: 36,
        brush_g: 88,
        brush_b: 210,
        brush_a: 220,
        pickup_q8: 120,
        wetness_q8: 230,
        decay_q8: 252,
        hardness_q8: 180,
        bristle_count: 8,
    };

    let (oil_ns, s1) = bench_ns(5, 50, || {
        canvas.copy_from_slice(&orig);
        oil_bristle_stamp_accumulate_rgba(black_box(&mut canvas), W, H, black_box(&stamps), oil_cfg)
            .expect("oil")
    });
    let (bc1_ns, s2) = bench_ns(5, 50, || {
        pack_bc1_tile_rgba_to_64bit(black_box(&orig), W, H, black_box(&mut bc1)).expect("bc1")
    });
    let (edt_ns, s3) = bench_ns(5, 50, || {
        meijster_edt2d_sq_f32(black_box(&mask), W, H, black_box(&mut dist_sq)).expect("edt")
    });

    let mut blend_json = Vec::new();
    let mut sink = s1 ^ s2 ^ s3;
    for (name, mode) in [
        ("normal", FastBlendMode::Normal),
        ("multiply", FastBlendMode::Multiply),
        ("screen", FastBlendMode::Screen),
        ("overlay", FastBlendMode::Overlay),
    ] {
        let (scalar_ns, a) = bench_ns(10, 120, || {
            canvas.copy_from_slice(&orig);
            composite_rgba_premul_scalar(black_box(&mut canvas), black_box(&src), mode, 204);
            usize::from(canvas[128 * 4])
        });
        let (simd_ns, b) = bench_ns(10, 120, || {
            canvas.copy_from_slice(&orig);
            composite_rgba_fixed_simd(black_box(&mut canvas), black_box(&src), mode, 204)
                .expect("simd")
        });
        sink ^= a ^ b;
        let mpix_scalar = (PIXELS as f64) / (scalar_ns * 1e-3);
        let mpix_simd = (PIXELS as f64) / (simd_ns * 1e-3);
        blend_json.push(format!(
            "\"{name}\":{{\"scalarNs\":{scalar_ns:.1},\"simdNs\":{simd_ns:.1},\"scalarMPix\":{mpix_scalar:.2},\"simdMPix\":{mpix_simd:.2},\"speedup\":{:.2}}}",
            scalar_ns / simd_ns
        ));
    }

    let (dab_ns, s4) = bench_ns(20, 400, || {
        stamp_soft_dab_rgba_simd(
            black_box(&mut canvas),
            W,
            H,
            128.0,
            128.0,
            28.0,
            0.35,
            [220, 80, 40, 200],
        )
        .expect("dab")
    });

    let mut control_xy = Vec::with_capacity(256 * 2);
    for i in 0..256 {
        let t = i as f32;
        control_xy.push(t * 3.5);
        control_xy.push((t * 0.15).sin() * 120.0 + 200.0);
    }
    let mut spline_out = vec![0.0_f32; (255 * 16 + 1) * 2];
    let (spline_ns, s5) = bench_ns(20, 500, || {
        eval_catmull_rom_batch_simd(black_box(&control_xy), 16, black_box(&mut spline_out))
            .expect("spline")
    });

    println!(
        "{{\"arch\":\"{}\",\"oil64StampsNs\":{:.1},\"bc1TileNs\":{:.1},\"edt256Ns\":{:.1},\"softDabR28Ns\":{:.1},\"catmullRom4081PtsNs\":{:.1},\"fixedBlend256\":{{{}}},\"sink\":{}}}",
        std::env::consts::ARCH,
        oil_ns,
        bc1_ns,
        edt_ns,
        dab_ns,
        spline_ns,
        blend_json.join(","),
        sink ^ s4 ^ s5
    );
}
