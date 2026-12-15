use alloc::vec;

use crate::{
    aabb_overlap_sweep, crc32_ieee_slice, eval_catmull_rom_batch, ffi_range_valid,
    free_list_validation::dealloc_user_range_valid, label_auto_color_regions, panel_ink_projection,
    ranges_overlap, wasm_ffi, WorkflowKernelError, BOUNDARY_LABEL, COMPONENT_SUMMARY_STRIDE,
    FFI_ERR_COMPONENT_BUDGET_EXCEEDED, FFI_ERR_INVALID_DIMENSIONS, FFI_ERR_INVALID_PARAMETER,
    FFI_ERR_NULL_OR_ALIAS, FFI_ERR_OUT_OF_BOUNDS, WORKFLOW_KERNELS_ABI_VERSION,
};

#[test]
fn auto_color_regions_matches_ts_order_boundaries_and_antialiased_ink() {
    // 5x2: W W B W W / W W B W W (W=255,255,255,255; B=0,0,0,255)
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
    // Component 1: area=4, min=(0,0), max=(1,1), rep=(0,0), edge=1, trans=0
    assert_eq!(&summaries[0..9], &[4, 0, 0, 1, 1, 0, 0, 1, 0]);
    // Component 2: area=4, min=(3,0), max=(4,1), rep=(3,0), edge=1, trans=0
    assert_eq!(&summaries[9..18], &[4, 3, 0, 4, 1, 3, 0, 1, 0]);
}

#[test]
fn auto_color_regions_handles_aa_threshold_8_conn_and_budget() {
    // 5x1: W, clear(0,0,0,0), aa31(0,0,0,31), aa32(0,0,0,32), W at threshold=32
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

    // 8-connectivity merges diagonal pixels
    let mut diag = vec![0u8; 2 * 2 * 4];
    diag[0..4].copy_from_slice(&[255, 255, 255, 255]); // (0,0) white
    diag[4..8].copy_from_slice(&[0, 0, 0, 255]); // (1,0) ink
    diag[8..12].copy_from_slice(&[0, 0, 0, 255]); // (0,1) ink
    diag[12..16].copy_from_slice(&[255, 255, 255, 255]); // (1,1) white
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
    // 4x4 white background, 2x2 black block in top-left (step=2 -> 2x2 analysis)
    let mut rgba = vec![255u8; 4 * 4 * 4];
    for y in 0..2 {
        for x in 0..2 {
            let off = (y * 4 + x) * 4;
            rgba[off] = 0;
            rgba[off + 1] = 0;
            rgba[off + 2] = 0;
        }
    }
    // Single ink pixel in bottom-right 2x2 block: 1/4 = 0.25 >= 0.1 -> 1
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

    // Transparent mode: alpha <= 16 is gutter, > 16 is ink
    let mut transp = vec![0u8; 2 * 2 * 4];
    transp[3] = 16; // gutter
    transp[7] = 17; // ink
    let mut t_mask = vec![0u8; 4];
    let t_total = panel_ink_projection(&transp, 2, 2, 1, 0, 0, 0, 0, 0, &mut t_mask, None, None)
        .expect("transp ok");
    assert_eq!(t_total, 1);
    assert_eq!(t_mask, vec![0, 1, 0, 0]);
}

#[test]
fn aabb_overlap_sweep_computes_counts_areas_and_sweep_prune() {
    let rects = [10.0f32, 10.0, 20.0, 20.0, 100.0, 100.0, 10.0, 10.0];
    // Protected: overlaps rect 0 with 10x10=100 area when padding=0
    let prot = [20.0f32, 20.0, 30.0, 30.0];
    let mut counts = [0u32; 2];
    let mut areas = [0.0f32; 2];
    let total = aabb_overlap_sweep(&rects, &prot, 0.0, 0, Some(&mut counts), Some(&mut areas))
        .expect("aabb ok");
    assert_eq!(total, 1);
    assert_eq!(counts, [1, 0]);
    assert!((areas[0] - 100.0).abs() < 1e-4);
    assert_eq!(areas[1], 0.0);

    // Large protected array (> 32) exercises sorted sweep-and-prune path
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
        // 3 pixels: white, black, white with max_components=1 -> budget exceeded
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
    // Catmull-Rom 32/64비트 배수 오버플로 차단 검증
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
            wasm_ffi::wasm_workflow_eval_catmull_rom_batch(seg.as_ptr(), 0, 4, 1, out.as_mut_ptr(),),
            FFI_ERR_INVALID_DIMENSIONS
        );
    }
    assert_eq!(
        eval_catmull_rom_batch(&seg, u32::MAX, u32::MAX, 1, &mut out),
        Err(WorkflowKernelError::InvalidDimensions)
    );

    // 라벨링 차원 곱 오버플로(width * height > u32::MAX) 차단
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

    // dealloc 사용자 범위 검사: ptr_addr >= block.end 및 ptr_addr + layout.size() 초과/오버플로 차단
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
