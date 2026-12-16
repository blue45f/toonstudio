use super::*;
// ---------------------------------------------------------------------------
// 3. C-ABI FFI Roundtrip & Pointer-Guard Tests
// ---------------------------------------------------------------------------

#[test]
fn ffi_extended_capabilities_and_mls_vector_psd_roundtrips() {
    let caps = wasm_extended_capabilities();
    assert_eq!(caps, WASM_EXTENDED_CAPABILITIES);
    assert_eq!(caps & 0x0007_FE00, 0x0007_FE00);
    #[cfg(all(feature = "extended-3d", feature = "virtual-3d-physics"))]
    assert_eq!(caps, 0x0007_FFFF);

    // 1) wasm_warp_mesh_rigid_mls: 90도 강체 회전
    let verts = [0.0_f32, 0.0, 10.0, 0.0, 10.0, 10.0];
    let pins = [
        0.0_f32, 0.0, 0.0, 0.0, 1.0, // pin 0 고정
        10.0, 0.0, 0.0, 10.0, 1.0, // pin 1 90도 회전
    ];
    let mut out_verts = [0.0_f32; 6];
    // SAFETY: 테스트용 지역 배열 슬라이스 포인터가 정렬·길이·비중첩 계약을 충족한다.
    let warped = unsafe {
        wasm_warp_mesh_rigid_mls(
            verts.as_ptr(),
            3,
            pins.as_ptr(),
            (pins.len() / MLS_WARP_PIN_STRIDE) as u32,
            1.0,
            out_verts.as_mut_ptr(),
        )
    };
    assert_eq!(warped, 3);
    assert!((out_verts[4] - (-10.0)).abs() < 1e-3);
    assert!((out_verts[5] - 10.0).abs() < 1e-3);
    // 앨리어싱 거부
    assert_eq!(
        unsafe {
            wasm_warp_mesh_rigid_mls(
                out_verts.as_ptr(),
                3,
                pins.as_ptr(),
                2,
                1.0,
                out_verts.as_mut_ptr(),
            )
        },
        FFI_ERR_NULL_OR_ALIAS
    );

    // 2) wasm_vectorize_stroke_cubic: 크기 조회 -> 실제 출력 -> 버퍼 부족 오류
    let mut pts = Vec::new();
    for i in 0..24 {
        let t = i as f32 / 23.0;
        pts.extend_from_slice(&[
            t * 100.0,
            (t * std::f32::consts::PI).sin() * 40.0,
            0.5 + 0.4 * t,
        ]);
    }
    let mut stats = [0.0_f32; VECTORIZE_STATS_LEN];
    let needed = unsafe {
        wasm_vectorize_stroke_cubic(
            pts.as_ptr(),
            (pts.len() / VECTORIZE_POINT_STRIDE) as u32,
            0.25,
            1.0,
            std::ptr::null_mut(),
            0,
            stats.as_mut_ptr(),
        )
    };
    assert!(needed >= 1);
    assert_eq!(stats[0] as i32, needed);
    let mut segs = vec![0.0_f32; needed as usize * VECTORIZE_SEGMENT_STRIDE];
    let written = unsafe {
        wasm_vectorize_stroke_cubic(
            pts.as_ptr(),
            24,
            0.25,
            1.0,
            segs.as_mut_ptr(),
            needed as u32,
            stats.as_mut_ptr(),
        )
    };
    assert_eq!(written, needed);
    assert!((segs[0] - 0.0).abs() < 1e-3);
    assert!(stats[1] <= 1.5);
    // 버퍼 부족 테스트 (needed >= 1 -> cap = 0 with non-null ptr)
    assert_eq!(
        unsafe {
            wasm_vectorize_stroke_cubic(
                pts.as_ptr(),
                24,
                0.25,
                1.0,
                segs.as_mut_ptr(),
                0,
                std::ptr::null_mut(),
            )
        },
        FFI_ERR_BUFFER_LENGTH
    );

    // 3) wasm_parse_psd_header: PSD v1 & PSB v2 + 손상 시그니처 거부
    let psb = build_synthetic_psd(true, 40_000, 30_000, 128);
    let mut meta = [0u64; PSD_HEADER_FFI_U64_LEN];
    let ver = unsafe { wasm_parse_psd_header(psb.as_ptr(), psb.len() as u32, meta.as_mut_ptr()) };
    assert_eq!(ver, 2);
    assert_eq!(meta[0], 2); // version
    assert_eq!(meta[1], 1); // is_psb
    assert_eq!(meta[2], 4); // channels
    assert_eq!(meta[3], 40_000); // width
    assert_eq!(meta[4], 30_000); // height
    assert_eq!(meta[15], 1); // requires_memory64
    let bad = b"NOT_A_PSD_HEADER_BYTES_AT_ALL_000000";
    assert_eq!(
        unsafe { wasm_parse_psd_header(bad.as_ptr(), bad.len() as u32, meta.as_mut_ptr()) },
        FFI_ERR_INVALID_PARAMETER
    );
}

#[test]
fn ffi_pro_raster_tools_end_to_end_roundtrip_and_guards() {
    let (w, h) = (16u32, 16u32);
    let mut rgba = make_solid_rgba(w, h, [255, 255, 255, 255]);
    draw_box_outline(&mut rgba, w, 2, 2, 13, 13, [0, 0, 0, 255]);
    let mut dirty = [0u32; DIRTY_RECT_FFI_U32_LEN];

    // 1) Flood Fill FFI
    let filled = unsafe {
        wasm_flood_fill_rgba(
            rgba.as_mut_ptr(),
            std::ptr::null(),
            w,
            h,
            6,
            6,
            u32::from_le_bytes([20, 140, 250, 255]),
            0,
            0,
            dirty.as_mut_ptr(),
        )
    };
    assert_eq!(filled, 100);
    assert_eq!(dirty, [3, 3, 10, 10]);

    // 2) Magic Wand FFI + Marching Ants FFI
    let mut mask = vec![0u8; (w * h) as usize];
    let selected = unsafe {
        wasm_magic_wand_mask(
            rgba.as_ptr(),
            std::ptr::null(),
            mask.as_mut_ptr(),
            w,
            h,
            6,
            6,
            0,
            0,
            0,
            dirty.as_mut_ptr(),
        )
    };
    assert_eq!(selected, 100);
    assert_eq!(dirty, [3, 3, 10, 10]);

    let seg_count = unsafe {
        wasm_extract_marching_ants_segments(mask.as_ptr(), w, h, 1, std::ptr::null_mut(), 0)
    };
    assert_eq!(seg_count, 4);
    let mut seg_buf = vec![0u32; seg_count as usize * MARCHING_ANT_SEGMENT_STRIDE];
    assert_eq!(
        unsafe {
            wasm_extract_marching_ants_segments(
                mask.as_ptr(),
                w,
                h,
                1,
                seg_buf.as_mut_ptr(),
                seg_count as u32,
            )
        },
        4
    );

    // 3) OKLCH FFI roundtrip
    let pixel_count = w * h;
    let mut oklch = vec![0.0_f32; (pixel_count * 4) as usize];
    let mut back = vec![0u8; (pixel_count * 4) as usize];
    assert_eq!(
        unsafe { wasm_rgba_to_oklch_batch(rgba.as_ptr(), oklch.as_mut_ptr(), pixel_count) },
        pixel_count as i32
    );
    assert_eq!(
        unsafe { wasm_oklch_to_rgba_batch(oklch.as_ptr(), back.as_mut_ptr(), pixel_count) },
        pixel_count as i32
    );
    for (&a, &b) in rgba.iter().zip(back.iter()) {
        assert!(a.abs_diff(b) <= 1);
    }

    // 4) CMYK FFI + 앨리어싱/NaN 거부
    let mut cmyk = vec![0u8; rgba.len()];
    assert_eq!(
        unsafe { wasm_rgba_to_cmyk_batch(rgba.as_ptr(), cmyk.as_mut_ptr(), pixel_count, 0.7) },
        pixel_count as i32
    );
    assert_eq!(
        unsafe { wasm_rgba_to_cmyk_batch(rgba.as_ptr(), rgba.as_mut_ptr(), pixel_count, 0.7) },
        FFI_ERR_NULL_OR_ALIAS
    );
    assert_eq!(
        unsafe { wasm_rgba_to_cmyk_batch(rgba.as_ptr(), cmyk.as_mut_ptr(), pixel_count, f32::NAN) },
        FFI_ERR_INVALID_PARAMETER
    );

    // 5) Halftone FFI + invalid pattern guard
    let mut halftone = vec![0u8; rgba.len()];
    let ht_params: [f32; HALFTONE_FFI_PARAM_COUNT] = [6.0, 45.0, 0.5, 0.05];
    assert_eq!(
        unsafe {
            wasm_render_halftone_screentone(
                rgba.as_ptr(),
                halftone.as_mut_ptr(),
                w,
                h,
                0,
                u32::from_le_bytes([0, 0, 0, 255]),
                u32::from_le_bytes([255, 255, 255, 255]),
                ht_params.as_ptr(),
            )
        },
        pixel_count as i32
    );
    assert_eq!(
        unsafe {
            wasm_render_halftone_screentone(
                std::ptr::null(),
                halftone.as_mut_ptr(),
                w,
                h,
                99,
                0,
                0,
                std::ptr::null(),
            )
        },
        FFI_ERR_INVALID_PARAMETER
    );

    // 6) Liquify FFI + wasm_alloc/wasm_free + overlap guard
    let liq_params: [f32; LIQUIFY_FFI_PARAM_COUNT] = [8.0, 8.0, 5.0, 0.8, 2.0, -1.0];
    let dst_ptr = wasm_alloc(rgba.len());
    assert!(!dst_ptr.is_null());
    let affected = unsafe {
        wasm_liquify_displace_rgba(
            rgba.as_ptr(),
            dst_ptr,
            w,
            h,
            0,
            liq_params.as_ptr(),
            dirty.as_mut_ptr(),
        )
    };
    assert!(affected > 50);
    assert!(dirty[2] > 0 && dirty[3] > 0);
    assert_eq!(
        unsafe {
            wasm_liquify_displace_rgba(
                rgba.as_ptr(),
                rgba.as_mut_ptr(),
                w,
                h,
                0,
                liq_params.as_ptr(),
                std::ptr::null_mut(),
            )
        },
        FFI_ERR_NULL_OR_ALIAS
    );
    unsafe { wasm_free(dst_ptr, rgba.len()) };
}
