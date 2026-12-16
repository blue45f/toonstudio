use super::*;
#[test]
#[allow(unsafe_code)]
fn wave2_ffi_entrypoints_enforce_null_align_alias_oob_and_capabilities() {
    // 기존 Wave-54/Track-2 기능 마스크 하위 호환 100% 보존 + Wave-2 마스크 검증
    assert_eq!(
        wasm_ffi::wasm_fast_kernels_capabilities(),
        FAST_KERNELS_CAPABILITIES
    );
    assert_eq!(
        wasm_ffi::wasm_fast_kernels_ext_capabilities(),
        FAST_KERNELS_EXT_CAPABILITIES
    );
    let w2_caps = wasm_ffi::wasm_fast_kernels_wave2_capabilities();
    assert_eq!(w2_caps, FAST_KERNELS_WAVE2_CAPABILITIES);
    assert_eq!(w2_caps & CAP_WAVE2_KERNELS, CAP_WAVE2_KERNELS);

    unsafe {
        // 1) XPBD null / alias / lambdas alias / OOB
        let mut pos = [0.0f32, 0.0, 0.0, 2.0, 0.0, 0.0];
        let inv_m = [1.0f32, 1.0];
        let edges = [0u32, 1];
        let rest = [1.0f32];
        let mut lambdas = [0.0f32; 1];
        assert_eq!(
            wasm_ffi::toonstudio_xpbd_cloth_distance_step(
                core::ptr::null_mut(),
                inv_m.as_ptr(),
                edges.as_ptr(),
                rest.as_ptr(),
                lambdas.as_mut_ptr(),
                2,
                1,
                1,
                0.0,
                0.016
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_xpbd_cloth_distance_step(
                pos.as_mut_ptr(),
                inv_m.as_ptr(),
                edges.as_ptr(),
                rest.as_ptr(),
                core::ptr::null_mut(),
                2,
                1,
                1,
                0.0,
                0.016
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_xpbd_cloth_distance_step(
                pos.as_mut_ptr(),
                pos.as_ptr(),
                edges.as_ptr(),
                rest.as_ptr(),
                lambdas.as_mut_ptr(),
                2,
                1,
                1,
                0.0,
                0.016
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_xpbd_cloth_distance_step(
                pos.as_mut_ptr(),
                inv_m.as_ptr(),
                edges.as_ptr(),
                rest.as_ptr(),
                pos.as_mut_ptr(),
                2,
                1,
                1,
                0.0,
                0.016
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        let bad_edges = [0u32, 7];
        assert_eq!(
            wasm_ffi::toonstudio_xpbd_cloth_distance_step(
                pos.as_mut_ptr(),
                inv_m.as_ptr(),
                bad_edges.as_ptr(),
                rest.as_ptr(),
                lambdas.as_mut_ptr(),
                2,
                1,
                1,
                0.0,
                0.016
            ),
            FFI_ERR_OUT_OF_BOUNDS
        );

        // 2) Wet-Paper alias / null
        let mut pig_a = vec![0.5f32; 4 * 4 * 4];
        let mut wet_a = vec![0.5f32; 16];
        let grain = [0.3f32; 16];
        let mut pig_b = vec![0.0f32; 4 * 4 * 4];
        let mut wet_b = vec![0.0f32; 16];
        assert_eq!(
            wasm_ffi::toonstudio_wet_paper_capillary_step(
                pig_a.as_ptr(),
                wet_a.as_ptr(),
                grain.as_ptr(),
                pig_a.as_mut_ptr(),
                wet_b.as_mut_ptr(),
                4,
                4,
                0.3,
                0.1,
                0.4
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_wet_paper_capillary_step(
                pig_a.as_ptr(),
                wet_a.as_ptr(),
                grain.as_ptr(),
                pig_b.as_mut_ptr(),
                wet_a.as_mut_ptr(),
                4,
                4,
                0.3,
                0.1,
                0.4
            ),
            FFI_ERR_NULL_OR_ALIAS
        );

        // 3) Photo-Sketch alias / null / invalid dim
        let mut rgba = vec![200u8; 4 * 4 * 4];
        let mut dst = vec![0u8; 4 * 4 * 4];
        assert_eq!(
            wasm_ffi::toonstudio_photo_sketch_extract_lines(
                rgba.as_ptr(),
                rgba.as_mut_ptr(),
                4,
                4,
                2,
                1.5,
                0.15
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_photo_sketch_extract_lines(
                rgba.as_ptr(),
                dst.as_mut_ptr(),
                0,
                4,
                2,
                1.5,
                0.15
            ),
            FFI_ERR_INVALID_DIMENSIONS
        );

        // 4) Foley alias / invalid sample count / unaligned pointer
        let mut audio = vec![0.0f32; 32];
        let mut state = [0.0f32; FOLEY_STATE_LEN];
        assert_eq!(
            wasm_ffi::toonstudio_foley_biquad_friction_block(
                audio.as_mut_ptr(),
                audio.as_mut_ptr(),
                16,
                1,
                1.0,
                0.5,
                0.2,
                0.5,
                48_000.0
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
        assert_eq!(
            wasm_ffi::toonstudio_foley_biquad_friction_block(
                audio.as_mut_ptr(),
                state.as_mut_ptr(),
                5_000,
                1,
                1.0,
                0.5,
                0.2,
                0.5,
                48_000.0
            ),
            FFI_ERR_INVALID_PARAMETER
        );
        let unaligned = (audio.as_mut_ptr() as *mut u8).add(1) as *mut f32;
        assert_eq!(
            wasm_ffi::toonstudio_foley_biquad_friction_block(
                unaligned,
                state.as_mut_ptr(),
                4,
                1,
                1.0,
                0.5,
                0.2,
                0.5,
                48_000.0
            ),
            FFI_ERR_NULL_OR_ALIAS
        );
    }
}

#[test]
#[allow(unsafe_code)]
fn wave2_ffi_entrypoints_execute_end_to_end_matching_safe_kernels() {
    unsafe {
        let mut pos_ffi = [0.0f32, 0.0, 0.0, 2.5, 0.0, 0.0];
        let mut pos_safe = pos_ffi;
        let inv_m = [0.0f32, 1.0];
        let edges = [0u32, 1];
        let rest = [1.0f32];
        let mut lam_ffi = [0.0f32; 1];
        let mut lam_safe = [0.0f32; 1];
        let rc_xpbd = wasm_ffi::toonstudio_xpbd_cloth_distance_step(
            pos_ffi.as_mut_ptr(),
            inv_m.as_ptr(),
            edges.as_ptr(),
            rest.as_ptr(),
            lam_ffi.as_mut_ptr(),
            2,
            1,
            4,
            1.0e-4,
            1.0 / 60.0,
        );
        let ok_xpbd = xpbd_cloth_distance_step(
            &mut pos_safe,
            &inv_m,
            &edges,
            &rest,
            &mut lam_safe,
            2,
            1,
            4,
            1.0e-4,
            1.0 / 60.0,
        )
        .expect("safe xpbd");
        assert_eq!(rc_xpbd as usize, ok_xpbd);
        assert_eq!(pos_ffi, pos_safe);
        assert_eq!(lam_ffi, lam_safe);

        let pig_in = [0.4f32; 16 * 4];
        let wet_in = [0.7f32; 16];
        let grain = [0.25f32; 16];
        let mut pig_ffi = vec![0.0f32; 16 * 4];
        let mut wet_ffi = vec![0.0f32; 16];
        let rc_wet = wasm_ffi::toonstudio_wet_paper_capillary_step(
            pig_in.as_ptr(),
            wet_in.as_ptr(),
            grain.as_ptr(),
            pig_ffi.as_mut_ptr(),
            wet_ffi.as_mut_ptr(),
            4,
            4,
            0.3,
            0.1,
            0.5,
        );
        assert_eq!(rc_wet, 16);

        let mut photo = vec![235u8; 8 * 8 * 4];
        for p in 0..64 {
            photo[p * 4 + 3] = 255;
        }
        for x in 1..7 {
            let off = (4 * 8 + x) * 4;
            photo[off] = 40;
            photo[off + 1] = 40;
            photo[off + 2] = 40;
        }
        let mut line_ffi = vec![0u8; photo.len()];
        let rc_sketch = wasm_ffi::toonstudio_photo_sketch_extract_lines(
            photo.as_ptr(),
            line_ffi.as_mut_ptr(),
            8,
            8,
            2,
            1.5,
            0.2,
        );
        assert!(rc_sketch >= 6);

        let mut pcm = vec![0.0f32; 64];
        let mut state = [0.0f32; FOLEY_STATE_LEN];
        let rc_foley = wasm_ffi::toonstudio_foley_biquad_friction_block(
            pcm.as_mut_ptr(),
            state.as_mut_ptr(),
            64,
            1,
            1.0,
            0.6,
            0.3,
            0.6,
            48_000.0,
        );
        assert_eq!(rc_foley, 64);
    }
}
