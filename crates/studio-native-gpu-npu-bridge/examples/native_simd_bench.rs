//! 네이티브 GPU/NPU 브릿지 CPU ISA 탐지 및 런타임 SIMD 타일 합성 벤치마크.

#![deny(unsafe_code)]

use std::hint::black_box;
use std::time::Instant;

use studio_native_gpu_npu_bridge::{
    active_simd_backend_name, composite_tile_native_scalar, composite_tile_native_simd,
    detect_host_cpu_isa, NativeBlendMode,
};

const PIXELS: usize = 256 * 256;
const RGBA_LEN: usize = PIXELS * 4;

fn make_premul(seed: u32, alpha_base: u8, alpha_span: u8) -> Vec<u8> {
    let mut buf = vec![0u8; RGBA_LEN];
    let mut st = seed;
    let (chunks, _) = buf.as_chunks_mut::<4>();
    for px in chunks {
        st = st.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let a = alpha_base.saturating_add(((st >> 24) as u8) % alpha_span);
        px[0] = (((st & 0xFF) * u32::from(a) + 127) / 255) as u8;
        px[1] = ((((st >> 8) & 0xFF) * u32::from(a) + 127) / 255) as u8;
        px[2] = ((((st >> 16) & 0xFF) * u32::from(a) + 127) / 255) as u8;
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
    let isa = detect_host_cpu_isa();
    let orig = make_premul(0xABCD_1234, 200, 56);
    let src = make_premul(0x5678_9EF1, 96, 128);
    let mut dst = orig.clone();
    let mut sink = 0usize;
    let mut rows = Vec::new();

    for (name, mode) in [
        ("normal", NativeBlendMode::Normal),
        ("multiply", NativeBlendMode::Multiply),
        ("screen", NativeBlendMode::Screen),
        ("overlay", NativeBlendMode::Overlay),
    ] {
        let (scalar_ns, a) = bench_ns(10, 150, || {
            dst.copy_from_slice(&orig);
            composite_tile_native_scalar(black_box(&mut dst), black_box(&src), mode, 204);
            usize::from(dst[128 * 4])
        });
        let (simd_ns, b) = bench_ns(10, 150, || {
            dst.copy_from_slice(&orig);
            composite_tile_native_simd(black_box(&mut dst), black_box(&src), mode, 204)
                .expect("simd")
        });
        sink ^= a ^ b;
        let scalar_mpix = (PIXELS as f64) / (scalar_ns * 1e-3);
        let simd_mpix = (PIXELS as f64) / (simd_ns * 1e-3);
        rows.push(format!(
            "\"{name}\":{{\"scalarNs\":{scalar_ns:.1},\"simdNs\":{simd_ns:.1},\"scalarMPix\":{scalar_mpix:.2},\"simdMPix\":{simd_mpix:.2},\"speedup\":{:.2}}}",
            scalar_ns / simd_ns
        ));
    }

    println!(
        "{{\"backend\":\"{}\",\"cpu_isa\":{},\"tile256\":{{{}}},\"sink\":{}}}",
        active_simd_backend_name(),
        isa.to_json(),
        rows.join(","),
        sink
    );
}
