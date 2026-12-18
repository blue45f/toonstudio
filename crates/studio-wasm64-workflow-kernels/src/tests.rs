use alloc::vec;
use alloc::vec::Vec;

use crate::{
    aabb_overlap_sweep, crc32_ieee_slice, decode_hlc_stroke_zigzag_leb128, eval_catmull_rom_batch,
    ffi_range_valid, filter_1euro_catmull_rom_subdivide,
    free_list_validation::dealloc_user_range_valid, label_auto_color_regions, panel_ink_projection,
    ranges_overlap, wasm_ffi, wasm_workflow_decode_hlc_stroke_leb128,
    wasm_workflow_encode_hlc_stroke_leb128, wasm_workflow_filter_1euro_catmull_rom,
    OneEuroSplineConfig, WorkflowKernelError, BOUNDARY_LABEL, COMPONENT_SUMMARY_STRIDE,
    FFI_ERR_COMPONENT_BUDGET_EXCEEDED, FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_PARAMETER,
    FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS, WORKFLOW_KERNELS_ABI_VERSION,
};

#[test]
fn auto_color_regions_matches_ts_order_boundaries_and_antialiased_ink() {
    let w = 5u32;
    let h = 2u32;
    let mut rgba = vec![255u8; (w * h * 4) as usize];
    for y in 0..h {
        let off = ((y * w + 2) * 4) as usize;
        rgba[off] = 0;
        rgba[off + 1] = 0;
        rgba[off + 2] = 0;
    }

    let mut labels = vec![0u32; (w * h) as usize];
    let mut summaries = vec![0u32; 4 * COMPONENT_SUMMARY_STRIDE];
    let (comps, boundary) =
        label_auto_color_regions(&rgba, w, h, 24, 0, 4, 4, &mut labels, &mut summaries)
            .expect("label ok");
    assert_eq!(comps, 2);
    assert_eq!(boundary, 2);
    assert_eq!(
        labels,
        vec![1, 1, BOUNDARY_LABEL, 2, 2, 1, 1, BOUNDARY_LABEL, 2, 2]
    );
    assert_eq!(&summaries[0..9], &[4, 0, 0, 1, 1, 0, 0, 1, 0]);
    assert_eq!(&summaries[9..18], &[4, 3, 0, 4, 1, 3, 0, 1, 0]);
}

#[test]
fn auto_color_regions_handles_aa_threshold_8_conn_and_budget() {
    let mut rgba = vec![255u8; 5 * 4];
    rgba[4..8].copy_from_slice(&[0, 0, 0, 0]);
    rgba[8..12].copy_from_slice(&[0, 0, 0, 31]);
    rgba[12..16].copy_from_slice(&[0, 0, 0, 32]);
    let mut labels = vec![0u32; 5];
    let mut summaries = vec![0u32; 5 * COMPONENT_SUMMARY_STRIDE];
    let (comps, boundary) =
        label_auto_color_regions(&rgba, 5, 1, 32, 0, 4, 5, &mut labels, &mut summaries)
            .expect("aa ok");
    assert_eq!(comps, 2);
    assert_eq!(boundary, 1);
    assert_eq!(labels, vec![1, 1, 1, BOUNDARY_LABEL, 2]);
    assert_eq!(summaries[0], 3);
    assert_eq!(summaries[8], 1);

    let mut diag = vec![0u8; 2 * 2 * 4];
    diag[0..4].copy_from_slice(&[255, 255, 255, 255]);
    diag[4..8].copy_from_slice(&[0, 0, 0, 255]);
    diag[8..12].copy_from_slice(&[0, 0, 0, 255]);
    diag[12..16].copy_from_slice(&[255, 255, 255, 255]);
    let mut d_labels = vec![0u32; 4];
    let mut d_sum = vec![0u32; 4 * COMPONENT_SUMMARY_STRIDE];
    let (c4, _) =
        label_auto_color_regions(&diag, 2, 2, 24, 0, 4, 4, &mut d_labels, &mut d_sum).expect("4");
    assert_eq!(c4, 2);
    let (c8, _) =
        label_auto_color_regions(&diag, 2, 2, 24, 0, 8, 4, &mut d_labels, &mut d_sum).expect("8");
    assert_eq!(c8, 1);

    assert_eq!(
        label_auto_color_regions(&diag, 2, 2, 24, 0, 4, 1, &mut d_labels, &mut d_sum),
        Err(WorkflowKernelError::ComponentBudgetExceeded)
    );
}

#[test]
fn panel_ink_projection_downsamples_and_counts_rows_and_cols() {
    let mut rgba = vec![255u8; 4 * 4 * 4];
    for y in 0..2 {
        for x in 0..2 {
            let off = (y * 4 + x) * 4;
            rgba[off] = 0;
            rgba[off + 1] = 0;
            rgba[off + 2] = 0;
        }
    }
    rgba[(3 * 4 + 3) * 4] = 10;
    rgba[(3 * 4 + 3) * 4 + 1] = 10;
    rgba[(3 * 4 + 3) * 4 + 2] = 10;

    let mut mask = vec![0u8; 4];
    let mut rows = vec![0u32; 2];
    let mut cols = vec![0u32; 2];
    let total = panel_ink_projection(
        &rgba,
        4,
        4,
        2,
        1,
        255,
        255,
        255,
        28,
        &mut mask,
        Some(&mut rows),
        Some(&mut cols),
    )
    .expect("proj ok");
    assert_eq!(total, 2);
    assert_eq!(mask, vec![1, 0, 0, 1]);
    assert_eq!(rows, vec![1, 1]);
    assert_eq!(cols, vec![1, 1]);

    let mut transp = vec![0u8; 2 * 2 * 4];
    transp[3] = 16;
    transp[7] = 17;
    let mut t_mask = vec![0u8; 4];
    let t_total = panel_ink_projection(&transp, 2, 2, 1, 0, 0, 0, 0, 0, &mut t_mask, None, None)
        .expect("transp ok");
    assert_eq!(t_total, 1);
    assert_eq!(t_mask, vec![0, 1, 0, 0]);
}

#[test]
fn aabb_overlap_sweep_computes_counts_areas_and_sweep_prune() {
    let rects = [10.0f32, 10.0, 20.0, 20.0, 100.0, 100.0, 10.0, 10.0];
    let prot = [20.0f32, 20.0, 30.0, 30.0];
    let mut counts = [0u32; 2];
    let mut areas = [0.0f32; 2];
    let total = aabb_overlap_sweep(&rects, &prot, 0.0, 0, Some(&mut counts), Some(&mut areas))
        .expect("aabb ok");
    assert_eq!(total, 1);
    assert_eq!(counts, [1, 0]);
    assert!((areas[0] - 100.0).abs() < 1e-4);
    assert_eq!(areas[1], 0.0);

    let mut big_prot = vec![0.0f32; 40 * 4];
    for i in 0..40 {
        big_prot[i * 4] = (i as f32) * 50.0;
        big_prot[i * 4 + 1] = 10.0;
        big_prot[i * 4 + 2] = 15.0;
        big_prot[i * 4 + 3] = 20.0;
    }
    let total_big = aabb_overlap_sweep(
        &rects,
        &big_prot,
        0.0,
        0,
        Some(&mut counts),
        Some(&mut areas),
    )
    .expect("big aabb ok");
    assert_eq!(total_big, 1);
    assert_eq!(counts, [1, 0]);
    assert!((areas[0] - 100.0).abs() < 1e-4);
}

#[test]
fn catmull_rom_and_crc32_match_reference() {
    let seg = [0.0f32, 0.0, 10.0, 20.0, 30.0, 40.0, 50.0, 20.0];
    let mut out = [0.0f32; 5 * 2];
    let pts = eval_catmull_rom_batch(&seg, 1, 4, 1, &mut out).expect("catmull ok");
    assert_eq!(pts, 5);
    assert!((out[0] - 10.0).abs() < 1e-5 && (out[1] - 20.0).abs() < 1e-5);
    assert!((out[8] - 30.0).abs() < 1e-5 && (out[9] - 40.0).abs() < 1e-5);

    let full = crc32_ieee_slice(b"123456789", 0);
    assert_eq!(full, 0xCBF4_3926);
    let partial = crc32_ieee_slice(b"1234", 0);
    assert_eq!(crc32_ieee_slice(b"56789", partial), 0xCBF4_3926);
}

#[test]
#[allow(unsafe_code)]
fn ffi_boundary_rejects_null_alias_and_overflow() {
    assert_eq!(
        wasm_ffi::wasm_workflow_kernels_abi_version(),
        WORKFLOW_KERNELS_ABI_VERSION
    );
    assert_eq!(wasm_ffi::wasm_pointer_width_bits(), usize::BITS);
    assert!(ranges_overlap(usize::MAX - 4, 8, 0, 8));
    assert!(!ffi_range_valid(usize::MAX - 4, 8));

    unsafe {
        let p = wasm_ffi::wasm_alloc(64, 16);
        assert!(!p.is_null());
        wasm_ffi::wasm_free(p, 64, 16);
        assert!(wasm_ffi::wasm_alloc(0, 16).is_null());
        assert!(wasm_ffi::wasm_alloc(64, 3).is_null());

        let rgba = [255u8; 4];
        let mut labels = [0u32; 1];
        let mut summaries = [0u32; 9];
        assert_eq!(
            wasm_ffi::wasm_workflow_label_auto_color_regions(
                core::ptr::null(),
                1,
                1,
                24,
                0,
                4,
                1,
                labels.as_mut_ptr(),
                summaries.as_mut_ptr(),
                core::ptr::null_mut(),
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::wasm_workflow_label_auto_color_regions(
                rgba.as_ptr(),
                1,
                1,
                24,
                0,
                6,
                1,
                labels.as_mut_ptr(),
                summaries.as_mut_ptr(),
                core::ptr::null_mut(),
            ),
            FFI_ERR_INVALID_PARAMETER
        );
        assert_eq!(
            wasm_ffi::wasm_workflow_label_auto_color_regions(
                rgba.as_ptr(),
                1,
                1,
                24,
                0,
                4,
                1,
                labels.as_mut_ptr(),
                labels.as_mut_ptr(),
                core::ptr::null_mut(),
            ),
            FFI_ERR_NULL_OR_ALIAS
        );

        let white2 = [255u8; 8];
        let mut l2 = [0u32; 2];
        let mut s2 = [0u32; 9];
        assert_eq!(
            wasm_ffi::wasm_workflow_label_auto_color_regions(
                white2.as_ptr(),
                2,
                1,
                24,
                0,
                4,
                1,
                l2.as_mut_ptr(),
                s2.as_mut_ptr(),
                core::ptr::null_mut(),
            ),
            1
        );
        let mut white3 = [255u8; 12];
        white3[4] = 0;
        white3[5] = 0;
        white3[6] = 0;
        let mut l3 = [0u32; 3];
        assert_eq!(
            wasm_ffi::wasm_workflow_label_auto_color_regions(
                white3.as_ptr(),
                3,
                1,
                24,
                0,
                4,
                1,
                l3.as_mut_ptr(),
                s2.as_mut_ptr(),
                core::ptr::null_mut(),
            ),
            FFI_ERR_COMPONENT_BUDGET_EXCEEDED
        );
        assert_eq!(
            wasm_ffi::wasm_workflow_crc32_ieee_slice(b"123456789".as_ptr(), 9, 0),
            0xCBF4_3926
        );
    }
}

#[test]
#[allow(unsafe_code)]
fn ffi_overflow_and_allocator_dealloc_bounds_are_rejected() {
    let seg = [0.0f32; 8];
    let mut out = [0.0f32; 2];
    unsafe {
        assert_eq!(
            wasm_ffi::wasm_workflow_eval_catmull_rom_batch(
                seg.as_ptr(),
                u32::MAX,
                u32::MAX,
                1,
                out.as_mut_ptr(),
            ),
            FFI_ERR_OUT_OF_BOUNDS
        );
        assert_eq!(
            wasm_ffi::wasm_workflow_eval_catmull_rom_batch(seg.as_ptr(), 0, 4, 1, out.as_mut_ptr()),
            FFI_ERR_INVALID_DIMENSIONS
        );
    }
    assert_eq!(
        eval_catmull_rom_batch(&seg, u32::MAX, u32::MAX, 1, &mut out),
        Err(WorkflowKernelError::InvalidDimensions)
    );

    let rgba = [255u8; 4];
    let mut labels = [0u32; 1];
    let mut summaries = [0u32; 9];
    unsafe {
        assert_eq!(
            wasm_ffi::wasm_workflow_label_auto_color_regions(
                rgba.as_ptr(),
                0x1_0000,
                0x1_0000,
                24,
                0,
                4,
                1,
                labels.as_mut_ptr(),
                summaries.as_mut_ptr(),
                core::ptr::null_mut(),
            ),
            FFI_ERR_INVALID_DIMENSIONS
        );
    }

    assert!(dealloc_user_range_valid(0x1020, 0x1020, 64, 0x1060));
    assert!(!dealloc_user_range_valid(0x1018, 0x1020, 16, 0x1060));
    assert!(!dealloc_user_range_valid(0x1060, 0x1020, 16, 0x1060));
    assert!(!dealloc_user_range_valid(0x1050, 0x1020, 32, 0x1060));
    assert!(!dealloc_user_range_valid(
        usize::MAX - 8,
        0x1000,
        32,
        usize::MAX
    ));
    assert!(!dealloc_user_range_valid(0x1020, 0x1020, 0, 0x1060));
}

fn discrete_curvature_variation_energy(xytp: &[f64]) -> f64 {
    let n = xytp.len() / 4;
    if n < 4 {
        return 0.0;
    }
    let mut kappas = Vec::with_capacity(n - 2);
    for i in 1..(n - 1) {
        let ax = xytp[(i - 1) * 4];
        let ay = xytp[(i - 1) * 4 + 1];
        let bx = xytp[i * 4];
        let by = xytp[i * 4 + 1];
        let cx = xytp[(i + 1) * 4];
        let cy = xytp[(i + 1) * 4 + 1];
        let ux = bx - ax;
        let uy = by - ay;
        let vx = cx - bx;
        let vy = cy - by;
        let lu = (ux * ux + uy * uy).sqrt();
        let lv = (vx * vx + vy * vy).sqrt();
        if lu < 1e-6 || lv < 1e-6 {
            continue;
        }
        let cross = ux * vy - uy * vx;
        let ds = 0.5 * (lu + lv);
        let kappa = cross / (lu * lv * ds);
        kappas.push((kappa, ds));
    }
    if kappas.len() < 2 {
        return 0.0;
    }
    let mut cve = 0.0_f64;
    for i in 1..kappas.len() {
        let dk = kappas[i].0 - kappas[i - 1].0;
        let ds = 0.5 * (kappas[i].1 + kappas[i - 1].1);
        cve += (dk * dk) / ds.max(1e-4);
    }
    cve
}

#[test]
#[allow(unsafe_code)]
fn one_euro_catmull_rom_reduces_cve_over_25x_and_preserves_90deg_ink_hook() {
    // 1) 240Hz 고주파 떨림 직선/완곡선: CVE 25배 이상 감소 검증
    let n = 96usize;
    let mut raw = Vec::with_capacity(n * 4);
    for i in 0..n {
        let t_ms = (i as f64) * (1000.0 / 240.0);
        let jitter = if i % 2 == 0 { 1.85 } else { -1.85 };
        let x = (i as f64) * 3.2;
        let y = 40.0 + (i as f64) * 0.4 + if i == 0 || i == n - 1 { 0.0 } else { jitter };
        raw.extend_from_slice(&[x, y, t_ms, 0.65]);
    }
    let raw_cve = discrete_curvature_variation_energy(&raw);
    let cfg = OneEuroSplineConfig::from_strength(0.75);
    let mut out = vec![0.0_f64; n * 16 * 4];
    let out_samples =
        filter_1euro_catmull_rom_subdivide(&raw, &cfg, &mut out).expect("1-euro subdivide ok");
    let smooth_slice = &out[..out_samples * 4];
    let smooth_cve = discrete_curvature_variation_energy(smooth_slice);
    assert!(
        raw_cve / smooth_cve.max(1e-12) >= 25.0,
        "G^2 CVE 감소율이 25배 이상이어야 합니다: raw={raw_cve}, smooth={smooth_cve}"
    );
    assert_eq!(smooth_slice[0], raw[0]);
    assert_eq!(smooth_slice[1], raw[1]);
    assert_eq!(smooth_slice[(out_samples - 1) * 4], raw[(n - 1) * 4]);
    assert_eq!(smooth_slice[(out_samples - 1) * 4 + 1], raw[(n - 1) * 4 + 1]);

    // 2) 의도적 90도 만화 잉크 훅(코너 꼭짓점 (120, 0)) 보존율 >= 0.92 검증
    let mut hook = Vec::new();
    for i in 0..=20 {
        hook.extend_from_slice(&[(i as f64) * 6.0, 0.0, (i as f64) * 4.16, 0.8]);
    }
    for j in 1..=20 {
        hook.extend_from_slice(&[120.0, (j as f64) * 6.0, ((20 + j) as f64) * 4.16, 0.8]);
    }
    let hook_n = hook.len() / 4;
    let mut hook_out = vec![0.0_f64; hook_n * 16 * 4];
    let written = unsafe {
        wasm_workflow_filter_1euro_catmull_rom(
            hook.as_ptr(),
            hook_n as u32,
            core::ptr::null(),
            hook_out.as_mut_ptr(),
            (hook_n * 16) as u32,
        )
    };
    assert!(written >= hook_n as i32);
    let written_u = written as usize;
    let mut min_corner_dist = f64::INFINITY;
    for k in 0..written_u {
        let dx = hook_out[k * 4] - 120.0;
        let dy = hook_out[k * 4 + 1];
        let d = (dx * dx + dy * dy).sqrt();
        if d < min_corner_dist {
            min_corner_dist = d;
        }
    }
    let retention = 1.0 - (min_corner_dist / 24.0);
    assert!(
        retention >= 0.95,
        "90도 잉크 코너 보존율이 0.92 이상이어야 합니다: retention={retention}, dist={min_corner_dist}"
    );
}

#[test]
#[allow(unsafe_code)]
fn hlc_zigzag_leb128_codec_compresses_over_10x_and_rejects_bit_corruption() {
    let n = 256usize;
    let mut stroke = Vec::with_capacity(n * 4);
    let mut approx_json_bytes = 2usize;
    for i in 0..n {
        let x = 120.25 + (i as f64) * 1.75;
        let y = 340.5 + (i as f64) * 0.875;
        let t_ms = (i as f64) * 4.1875;
        let p = (0.25 + (i as f64) * 0.002).min(0.95);
        stroke.extend_from_slice(&[x, y, t_ms, p]);
        approx_json_bytes += 64;
    }

    let hlc_packed = (1_765_000_000_000_u64 << 16) | 7;
    let mut encoded = vec![0u8; 4096];
    let enc_len = unsafe {
        wasm_workflow_encode_hlc_stroke_leb128(
            hlc_packed,
            42,
            3,
            stroke.as_ptr(),
            n as u32,
            encoded.as_mut_ptr(),
            encoded.len() as u32,
        )
    };
    assert!(enc_len > 28);
    let enc_bytes = enc_len as usize;
    let compression_ratio = (approx_json_bytes as f64) / (enc_bytes as f64);
    assert!(
        compression_ratio >= 10.0,
        "JSON 대비 10배 이상 압축되어야 합니다: ratio={compression_ratio:.2} ({enc_bytes} B vs {approx_json_bytes} B)"
    );

    let mut decoded = vec![0.0_f64; n * 4];
    let mut meta = [0u64; 3];
    let dec_pts = unsafe {
        wasm_workflow_decode_hlc_stroke_leb128(
            encoded.as_ptr(),
            enc_bytes as u32,
            decoded.as_mut_ptr(),
            n as u32,
            meta.as_mut_ptr(),
        )
    };
    assert_eq!(dec_pts, n as i32);
    assert_eq!(meta, [hlc_packed, 42, 3]);
    for i in 0..n {
        assert!((decoded[i * 4] - stroke[i * 4]).abs() <= 0.03125 + 1e-9);
        assert!((decoded[i * 4 + 1] - stroke[i * 4 + 1]).abs() <= 0.03125 + 1e-9);
        assert!((decoded[i * 4 + 3] - stroke[i * 4 + 3]).abs() <= (1.0 / 4095.0) + 1e-6);
    }

    // CRC-32 트레일러 변조 시 즉시 거부 검증
    encoded[HLC_STROKE_CORRUPT_OFFSET] ^= 0x55;
    assert_eq!(
        decode_hlc_stroke_zigzag_leb128(&encoded[..enc_bytes], &mut decoded),
        Err(WorkflowKernelError::InvalidParameter)
    );
}

const HLC_STROKE_CORRUPT_OFFSET: usize = 25;
