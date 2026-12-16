#![cfg(all(feature = "pro-raster-tools", feature = "extended-3d"))]

use std::ptr;

use studio_wasm64_drawing_core::scratch_arena::{
    current_scratch_retained_bytes, reset_kernel_scratch_pool, with_kernel_scratch,
    MAX_RETAINED_SCRATCH_BYTES,
};
use studio_wasm64_drawing_core::{
    apply_spatial_pixel_filter, apply_tonal_color_op_in_place, resolve_sphere_overlaps,
    solve_ccd_chain_3d, solve_two_bone_ik_3d, wasm_alloc, wasm_apply_spatial_pixel_filter_rgba,
    wasm_apply_tonal_color_op_rgba, wasm_free, wasm_solve_crowd_avatars_batch_3d,
    AtelierSphereBody, CcdChainConfig, TwoBoneIkConfig, CCD_SPINE_IK_FFI_PARAM_LEN,
    CROWD_BATCH_SUMMARY_FFI_LEN, MAX_STAGE_OBJECTS, STAGE_SPHERE_BODY_STRIDE,
    TWO_BONE_IK_FFI_OUT_LEN, TWO_BONE_IK_FFI_PARAM_LEN,
};

fn lcg_next(state: &mut u64) -> u64 {
    *state = state
        .wrapping_mul(6_364_136_223_846_793_005)
        .wrapping_add(1_442_695_040_888_963_407);
    *state
}

fn lcg_unit(state: &mut u64) -> f32 {
    let bits = (lcg_next(state) >> 40) as u32;
    (bits as f32) / ((1u32 << 24) as f32)
}

#[test]
fn wasm_alloc_enforces_16byte_simd_alignment_zero_init_and_zero_leak_cycles() {
    assert!(wasm_alloc(0).is_null());
    assert!(wasm_alloc((1 << 30) + 16).is_null());
    assert!(wasm_alloc(usize::MAX).is_null());

    let sizes = [
        1usize,
        3,
        7,
        15,
        16,
        17,
        63,
        64,
        4096,
        4097,
        65_537,
        1 << 20,
    ];
    for &byte_len in &sizes {
        let ptr = wasm_alloc(byte_len);
        assert!(!ptr.is_null(), "wasm_alloc({byte_len}) returned null");
        assert_eq!(
            (ptr as usize) % 16,
            0,
            "pointer for {byte_len} bytes must be 16-byte SIMD aligned"
        );
        // SAFETY: `wasm_alloc(byte_len)` 반환 포인터는 유효하며 `byte_len` 바이트가 0으로 초기화되어 있다.
        unsafe {
            let buf = std::slice::from_raw_parts_mut(ptr, byte_len);
            assert!(
                buf.iter().all(|&b| b == 0),
                "allocated memory must be zeroed"
            );
            buf[0] = 0x5A;
            buf[byte_len - 1] = 0xA5;
            // 비정렬 포인터 전달 시 안전하게 무시되어야 한다.
            if byte_len >= 16 {
                wasm_free(ptr.add(1), byte_len);
            }
            wasm_free(ptr, byte_len);
        }
    }

    // 반복 할당·해제 500회 누수·정렬 점검
    for iter in 0..500usize {
        let sz = 64 + ((iter * 251) & 8191);
        let p = wasm_alloc(sz);
        if p.is_null() {
            panic!("wasm_alloc({sz}) returned null");
        }
        assert_eq!((p as usize) % 16, 0);
        // SAFETY: 유효 할당 버퍼에 대해 슬라이스 경계 쓰기 및 크기 일치 해제 호출.
        unsafe {
            let buf = std::slice::from_raw_parts_mut(p, sz);
            buf[0] = (iter & 0xFF) as u8;
            buf[sz - 1] = 0xCC;
            wasm_free(p, sz);
        }
    }
}

#[test]
fn scratch_arena_keeps_16byte_alignment_and_trims_oversized_buffers() {
    reset_kernel_scratch_pool();
    assert_eq!(current_scratch_retained_bytes(), 0);

    for &len in &[1usize, 5, 13, 37, 129, 1025] {
        with_kernel_scratch(|pool| {
            let s_u8_a = pool.slice_u8_a(len, true);
            assert_eq!(s_u8_a.len(), len);
            assert_eq!((s_u8_a.as_ptr() as usize) % 16, 0);

            let s_u8_b = pool.slice_u8_b(len + 3, true);
            assert_eq!(s_u8_b.len(), len + 3);
            assert_eq!((s_u8_b.as_ptr() as usize) % 16, 0);

            let s_u16 = pool.slice_u16_a(len, false);
            assert_eq!(s_u16.len(), len);
            assert_eq!((s_u16.as_ptr() as usize) % 16, 0);

            let s_i32 = pool.slice_i32_a(len, true);
            assert_eq!(s_i32.len(), len);
            assert_eq!((s_i32.as_ptr() as usize) % 16, 0);

            let s_u32 = pool.slice_u32_a(len, true);
            assert_eq!(s_u32.len(), len);
            assert_eq!((s_u32.as_ptr() as usize) % 16, 0);

            let s_f32_a = pool.slice_f32_a(len, true);
            assert_eq!(s_f32_a.len(), len);
            assert_eq!((s_f32_a.as_ptr() as usize) % 16, 0);

            let s_f32_b = pool.slice_f32_b(len + 1, false);
            assert_eq!(s_f32_b.len(), len + 1);
            assert_eq!((s_f32_b.as_ptr() as usize) % 16, 0);

            let s_f32_c = pool.slice_f32_c(len + 2, false);
            assert_eq!(s_f32_c.len(), len + 2);
            assert_eq!((s_f32_c.as_ptr() as usize) % 16, 0);
        });
    }

    // 4 MiB 상한 초과 할당 직후 풀 자동 회수 검증
    let huge_bytes = MAX_RETAINED_SCRATCH_BYTES + 4096;
    with_kernel_scratch(|pool| {
        let huge = pool.slice_u8_a(huge_bytes, false);
        huge[0] = 7;
        huge[huge_bytes - 1] = 9;
    });
    assert!(
        current_scratch_retained_bytes() <= MAX_RETAINED_SCRATCH_BYTES,
        "oversized scratch buffer must be released after exit"
    );
    reset_kernel_scratch_pool();
}

#[test]
fn tonal_and_spatial_kernels_have_zero_buffer_overrun_across_canary_guards() {
    const GUARD_BYTES: usize = 64;
    const CANARY: u8 = 0xE7;
    let width = 37u32;
    let height = 29u32;
    let rgba_len = (width as usize) * (height as usize) * 4;
    let total_bytes = GUARD_BYTES + rgba_len + GUARD_BYTES;

    let mut seed = 0xD1CE_CAFE_1234_5678u64;
    let src_ptr = wasm_alloc(total_bytes);
    let dst_ptr = wasm_alloc(total_bytes);
    assert!(!src_ptr.is_null() && !dst_ptr.is_null());

    // SAFETY: 할당된 `total_bytes` 버퍼 내 앞뒤 가드 카나리와 중앙 RGBA 데이터를 초기화·검사한다.
    unsafe {
        let src_full = std::slice::from_raw_parts_mut(src_ptr, total_bytes);
        let dst_full = std::slice::from_raw_parts_mut(dst_ptr, total_bytes);
        src_full[..GUARD_BYTES].fill(CANARY);
        src_full[GUARD_BYTES + rgba_len..].fill(CANARY);
        dst_full[..GUARD_BYTES].fill(CANARY);
        dst_full[GUARD_BYTES + rgba_len..].fill(CANARY);

        for b in &mut src_full[GUARD_BYTES..GUARD_BYTES + rgba_len] {
            *b = (lcg_next(&mut seed) >> 56) as u8;
        }
        dst_full[GUARD_BYTES..GUARD_BYTES + rgba_len]
            .copy_from_slice(&src_full[GUARD_BYTES..GUARD_BYTES + rgba_len]);

        let cb_params: [f32; 10] = [18.0, -12.0, 24.0, -10.0, 15.0, -20.0, 8.0, 12.0, -16.0, 1.0];
        let rc_cb = wasm_apply_tonal_color_op_rgba(
            dst_ptr.add(GUARD_BYTES),
            width,
            height,
            0,
            cb_params.as_ptr(),
            cb_params.len() as u32,
        );
        assert_eq!(rc_cb, (width * height) as i32);

        let clarity_params: [f32; 2] = [0.65, 0.35];
        let rc_cl = wasm_apply_tonal_color_op_rgba(
            dst_ptr.add(GUARD_BYTES),
            width,
            height,
            2,
            clarity_params.as_ptr(),
            clarity_params.len() as u32,
        );
        assert_eq!(rc_cl, (width * height) as i32);

        // Morphology(dilate r=3), Convolution(3x3), Sobel EdgeDetect, HistEqualize 순차 카나리 검사
        let morph_params: [f32; 2] = [1.0, 3.0];
        let conv_params: [f32; 11] = [0.0, -1.0, 0.0, -1.0, 5.0, -1.0, 0.0, -1.0, 0.0, 1.0, 0.0];
        let sobel_params: [f32; 3] = [1.0, 24.0, 1.0];
        for &(kind, params) in &[
            (0u32, morph_params.as_slice()),
            (2u32, conv_params.as_slice()),
            (3u32, sobel_params.as_slice()),
            (4u32, [].as_slice()),
        ] {
            let p_ptr = if params.is_empty() {
                ptr::null()
            } else {
                params.as_ptr()
            };
            let rc_sp = wasm_apply_spatial_pixel_filter_rgba(
                src_ptr.add(GUARD_BYTES),
                dst_ptr.add(GUARD_BYTES),
                width,
                height,
                kind,
                p_ptr,
                params.len() as u32,
            );
            assert_eq!(rc_sp, (width * height) as i32);
        }

        assert!(src_full[..GUARD_BYTES].iter().all(|&b| b == CANARY));
        assert!(src_full[GUARD_BYTES + rgba_len..]
            .iter()
            .all(|&b| b == CANARY));
        assert!(dst_full[..GUARD_BYTES].iter().all(|&b| b == CANARY));
        assert!(dst_full[GUARD_BYTES + rgba_len..]
            .iter()
            .all(|&b| b == CANARY));

        wasm_free(src_ptr, total_bytes);
        wasm_free(dst_ptr, total_bytes);
    }
}

#[test]
fn tonal_color_balance_and_spatial_filters_preserve_alpha_on_tiny_and_odd_sizes() {
    let mut seed = 0xFACE_B00C_9988_7766u64;
    for &(w, h) in &[(1u32, 1u32), (2, 5), (7, 13), (64, 64)] {
        let len = (w as usize) * (h as usize) * 4;
        let orig: Vec<u8> = (0..len)
            .map(|_| (lcg_next(&mut seed) >> 56) as u8)
            .collect();

        for preserve_lum in [0.0f32, 1.0f32] {
            let mut buf = orig.clone();
            let params = [
                25.0,
                -18.0,
                12.0,
                -14.0,
                9.0,
                16.0,
                7.0,
                -22.0,
                19.0,
                preserve_lum,
            ];
            let done = apply_tonal_color_op_in_place(&mut buf, w, h, 0, &params)
                .expect("color balance must succeed");
            assert_eq!(done, (w * h) as usize);
            for (o, n) in orig
                .as_chunks::<4>()
                .0
                .iter()
                .zip(buf.as_chunks::<4>().0.iter())
            {
                assert_eq!(o[3], n[3], "alpha must remain unchanged at {w}x{h}");
            }
        }

        let mut clarity_buf = orig.clone();
        let done_cl = apply_tonal_color_op_in_place(&mut clarity_buf, w, h, 2, &[0.8, 0.4])
            .expect("clarity must succeed");
        assert_eq!(done_cl, (w * h) as usize);
        for (o, n) in orig
            .as_chunks::<4>()
            .0
            .iter()
            .zip(clarity_buf.as_chunks::<4>().0.iter())
        {
            assert_eq!(o[3], n[3], "clarity alpha must remain unchanged at {w}x{h}");
        }

        let mut sp_out = vec![0u8; len];
        let sp_done = apply_spatial_pixel_filter(&orig, &mut sp_out, w, h, 4, &[])
            .expect("histogram equalize must succeed");
        assert_eq!(sp_done, (w * h) as usize);
    }
}

/// `(구체 SoA, 2본 IK 파라미터, 척추 관절 xyz, 척추 관절 수, 목표 xyz, 척추 설정, 스텝 설정)` 군중 픽스처.
type CrowdFixture = (
    Vec<f32>,
    Vec<f32>,
    Vec<f32>,
    usize,
    Vec<f32>,
    [f32; CCD_SPINE_IK_FFI_PARAM_LEN],
    [f32; 3],
);

fn build_crowd_fixture(avatar_count: usize) -> CrowdFixture {
    let mut seed = 0x5EED_C0DE_0000_0053u64 ^ (avatar_count as u64);
    let spine_joints = 5usize;

    let mut spheres = Vec::with_capacity(avatar_count * STAGE_SPHERE_BODY_STRIDE);
    let mut tb_params = Vec::with_capacity(avatar_count * TWO_BONE_IK_FFI_PARAM_LEN);
    let mut spine_xyz = Vec::with_capacity(avatar_count * spine_joints * 3);
    let mut targets_xyz = Vec::with_capacity(avatar_count * 3);

    let cols = (avatar_count as f32).sqrt().ceil().max(1.0);
    for idx in 0..avatar_count {
        let gx = (idx as f32) % cols;
        let gz = ((idx as f32) / cols).floor();
        let px = gx * 0.65 + (lcg_unit(&mut seed) - 0.5) * 0.35;
        let pz = gz * 0.65 + (lcg_unit(&mut seed) - 0.5) * 0.35;
        spheres.extend_from_slice(&[px, 0.0, pz, 0.45, 1.0]);

        let tx = px + 0.12 + (lcg_unit(&mut seed) - 0.5) * 0.3;
        let ty = -0.15 + lcg_unit(&mut seed) * 0.55;
        let tz = pz + 0.28 + (lcg_unit(&mut seed) - 0.5) * 0.25;
        tb_params.extend_from_slice(&[
            px,
            0.9,
            pz, // root
            px,
            0.5,
            pz + 0.6, // pole
            tx,
            ty,
            tz, // target
            0.48,
            0.46,
            0.985,
            0.04,
            0.0,
            0.03,
        ]);

        for j in 0..spine_joints {
            spine_xyz.push(px);
            spine_xyz.push(0.95 + (j as f32) * 0.16);
            spine_xyz.push(pz);
        }
        targets_xyz.push(px + (lcg_unit(&mut seed) - 0.5) * 0.35);
        targets_xyz.push(1.45 + (lcg_unit(&mut seed) - 0.5) * 0.25);
        targets_xyz.push(pz + 0.25 + (lcg_unit(&mut seed) - 0.5) * 0.2);
    }

    let spine_cfg = [0.004_f32, 0.45, 0.75, 0.65, 0.0, 0.05];
    let step_cfg = [2.0_f32, 2.0, 0.8];
    (
        spheres,
        tb_params,
        spine_xyz,
        spine_joints,
        targets_xyz,
        spine_cfg,
        step_cfg,
    )
}

#[test]
fn crowd_batch_3d_matches_scalar_kernels_for_50_200_500_avatars_and_guards_boundaries() {
    for &count in &[50usize, 200, 500] {
        let (spheres_init, tb_params, spine_init, jc, targets_xyz, spine_cfg_arr, step_cfg) =
            build_crowd_fixture(count);

        // 1) 참조 스칼라 경로 계산
        let mut ref_bodies: Vec<AtelierSphereBody> = spheres_init
            .as_chunks::<STAGE_SPHERE_BODY_STRIDE>()
            .0
            .iter()
            .enumerate()
            .map(|(idx, c)| AtelierSphereBody::new(idx as u32, [c[0], c[1], c[2]], c[3], c[4]))
            .collect();
        let ref_overlap_stats = resolve_sphere_overlaps(
            &mut ref_bodies,
            step_cfg[0],
            step_cfg[1] as u32,
            step_cfg[2],
        )
        .expect("scalar sphere overlaps");

        let mut ref_tb_out = Vec::with_capacity(count * TWO_BONE_IK_FFI_OUT_LEN);
        let mut ref_floor_clamped = 0u32;
        for chunk in tb_params.as_chunks::<TWO_BONE_IK_FFI_PARAM_LEN>().0 {
            let cfg = TwoBoneIkConfig {
                upper_length: chunk[9],
                lower_length: chunk[10],
                soft_extension_ratio: chunk[11],
                min_bend_angle_rad: chunk[12],
                floor_y: Some(chunk[13]),
                foot_sole_offset: chunk[14],
            };
            let res = solve_two_bone_ik_3d(
                [chunk[0], chunk[1], chunk[2]],
                [chunk[3], chunk[4], chunk[5]],
                [chunk[6], chunk[7], chunk[8]],
                &cfg,
            )
            .expect("scalar two-bone IK");
            if res.floor_clamped {
                ref_floor_clamped += 1;
            }
            let status_bits = u32::from(res.floor_clamped) | (u32::from(res.soft_clamped) << 1);
            ref_tb_out.extend_from_slice(&[
                res.mid[0],
                res.mid[1],
                res.mid[2],
                res.end[0],
                res.end[1],
                res.end[2],
                res.clamped_target[0],
                res.clamped_target[1],
                res.clamped_target[2],
                res.bend_angle_rad,
                res.target_error,
                status_bits as f32,
            ]);
        }

        let mut ref_spine = spine_init.clone();
        let ccd_cfg = CcdChainConfig {
            max_iterations: 12,
            tolerance: spine_cfg_arr[0],
            max_step_angle_rad: spine_cfg_arr[1],
            damping: spine_cfg_arr[2],
            max_joint_bend_rad: spine_cfg_arr[3],
            floor_y: Some(spine_cfg_arr[4]),
            floor_clearance: spine_cfg_arr[5],
        };
        let mut ref_converged = 0u32;
        let mut ref_total_iters = 0u32;
        for idx in 0..count {
            let mut chain: Vec<[f32; 3]> = ref_spine[idx * jc * 3..(idx + 1) * jc * 3]
                .as_chunks::<3>()
                .0
                .iter()
                .map(|c| [c[0], c[1], c[2]])
                .collect();
            let tgt = [
                targets_xyz[idx * 3],
                targets_xyz[idx * 3 + 1],
                targets_xyz[idx * 3 + 2],
            ];
            let res = solve_ccd_chain_3d(&mut chain, tgt, &ccd_cfg).expect("scalar CCD IK");
            if res.converged {
                ref_converged += 1;
            }
            ref_total_iters += res.iterations;
            for (dst, src) in ref_spine[idx * jc * 3..(idx + 1) * jc * 3]
                .as_chunks_mut::<3>()
                .0
                .iter_mut()
                .zip(chain.iter())
            {
                dst[0] = src[0];
                dst[1] = src[1];
                dst[2] = src[2];
            }
        }

        // 2) 단일 C-ABI 배치 호출 비교
        let mut batch_spheres = spheres_init.clone();
        let mut batch_tb_out = vec![0.0_f32; count * TWO_BONE_IK_FFI_OUT_LEN];
        let mut batch_spine = spine_init.clone();
        let mut summary = [0u32; CROWD_BATCH_SUMMARY_FFI_LEN];

        // SAFETY: 각 버퍼는 충분한 길이·4바이트 정렬·완전 비중첩 계약을 만족한다.
        let rc = unsafe {
            wasm_solve_crowd_avatars_batch_3d(
                count as u32,
                batch_spheres.as_mut_ptr(),
                step_cfg.as_ptr(),
                tb_params.as_ptr(),
                batch_tb_out.as_mut_ptr(),
                batch_spine.as_mut_ptr(),
                jc as u32,
                targets_xyz.as_ptr(),
                12,
                spine_cfg_arr.as_ptr(),
                1,
                summary.as_mut_ptr(),
            )
        };
        assert_eq!(rc, count as i32);
        assert_eq!(summary[0], ref_floor_clamped);
        assert_eq!(summary[1], ref_converged);
        assert_eq!(summary[2], ref_total_iters);
        assert_eq!(summary[3], ref_overlap_stats.resolved_pairs as u32);

        for (idx, body) in ref_bodies.iter().enumerate() {
            let off = idx * STAGE_SPHERE_BODY_STRIDE;
            for axis in 0..3 {
                assert!(
                    (batch_spheres[off + axis] - body.pos[axis]).abs() <= 1e-5,
                    "sphere mismatch at avatar {idx} axis {axis}"
                );
            }
        }
        for (i, (&got, &want)) in batch_tb_out.iter().zip(ref_tb_out.iter()).enumerate() {
            assert!(
                (got - want).abs() <= 1e-4,
                "two-bone IK mismatch at index {i}: got={got}, want={want}"
            );
        }
        for (i, (&got, &want)) in batch_spine.iter().zip(ref_spine.iter()).enumerate() {
            assert!(
                (got - want).abs() <= 1e-4,
                "CCD spine IK mismatch at index {i}: got={got}, want={want}"
            );
        }
    }

    // 부분 실행(null 단계 생략) + 0체 요약 초기화 검증
    let mut zero_summary = [99u32; CROWD_BATCH_SUMMARY_FFI_LEN];
    // SAFETY: zero count + 유효 출력 슬라이스 전달.
    unsafe {
        let rc = wasm_solve_crowd_avatars_batch_3d(
            0,
            ptr::null_mut(),
            ptr::null(),
            ptr::null(),
            ptr::null_mut(),
            ptr::null_mut(),
            5,
            ptr::null(),
            8,
            ptr::null(),
            0,
            zero_summary.as_mut_ptr(),
        );
        assert_eq!(rc, 0);
        assert_eq!(zero_summary, [0; CROWD_BATCH_SUMMARY_FFI_LEN]);
    }

    // 경계·정렬·중첩 거부 검증
    let (mut spheres, tb_params, mut spine_xyz, jc, targets_xyz, spine_cfg, step_cfg) =
        build_crowd_fixture(4);
    let mut tb_out = vec![0.0_f32; 4 * TWO_BONE_IK_FFI_OUT_LEN];
    let mut summary = [0u32; CROWD_BATCH_SUMMARY_FFI_LEN];
    // SAFETY: 부정 입력 거부 코드 확인용 안전 메모리.
    unsafe {
        // 잘못된 flags
        assert_eq!(
            wasm_solve_crowd_avatars_batch_3d(
                4,
                spheres.as_mut_ptr(),
                ptr::null(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                0,
                ptr::null(),
                0,
                ptr::null(),
                2,
                ptr::null_mut(),
            ),
            -3
        );
        // 상한 초과 avatar_count
        assert_eq!(
            wasm_solve_crowd_avatars_batch_3d(
                (MAX_STAGE_OBJECTS + 1) as u32,
                ptr::null_mut(),
                ptr::null(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                0,
                ptr::null(),
                0,
                ptr::null(),
                0,
                ptr::null_mut(),
            ),
            -3
        );
        // 짝이 어긋난 two_bone 입력/출력 포인터
        assert_eq!(
            wasm_solve_crowd_avatars_batch_3d(
                4,
                ptr::null_mut(),
                ptr::null(),
                tb_params.as_ptr(),
                ptr::null_mut(),
                ptr::null_mut(),
                0,
                ptr::null(),
                0,
                ptr::null(),
                0,
                ptr::null_mut(),
            ),
            -1
        );
        // 짝이 어긋난 spine 포인터
        assert_eq!(
            wasm_solve_crowd_avatars_batch_3d(
                4,
                ptr::null_mut(),
                ptr::null(),
                ptr::null(),
                ptr::null_mut(),
                spine_xyz.as_mut_ptr(),
                jc as u32,
                ptr::null(),
                8,
                ptr::null(),
                0,
                ptr::null_mut(),
            ),
            -1
        );
        // 비정렬 포인터
        let unaligned_f32 = (spheres.as_mut_ptr() as *mut u8).add(1) as *mut f32;
        assert_eq!(
            wasm_solve_crowd_avatars_batch_3d(
                4,
                unaligned_f32,
                ptr::null(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                0,
                ptr::null(),
                0,
                ptr::null(),
                0,
                ptr::null_mut(),
            ),
            -1
        );
        // 가변 버퍼 간 중첩 거부 (`spine_joints`를 `two_bone_out`과 겹치게 전달)
        assert_eq!(
            wasm_solve_crowd_avatars_batch_3d(
                2,
                ptr::null_mut(),
                step_cfg.as_ptr(),
                tb_params.as_ptr(),
                tb_out.as_mut_ptr(),
                tb_out.as_mut_ptr(),
                4,
                targets_xyz.as_ptr(),
                8,
                spine_cfg.as_ptr(),
                0,
                summary.as_mut_ptr(),
            ),
            -1
        );
        // NaN step_params 거부
        let nan_step = [2.0_f32, f32::NAN, 0.8];
        assert_eq!(
            wasm_solve_crowd_avatars_batch_3d(
                4,
                spheres.as_mut_ptr(),
                nan_step.as_ptr(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                0,
                ptr::null(),
                0,
                ptr::null(),
                0,
                ptr::null_mut(),
            ),
            -3
        );
        // 잘못된 spine_joint_count / max_iterations 거부
        assert_eq!(
            wasm_solve_crowd_avatars_batch_3d(
                4,
                ptr::null_mut(),
                ptr::null(),
                ptr::null(),
                ptr::null_mut(),
                spine_xyz.as_mut_ptr(),
                1,
                targets_xyz.as_ptr(),
                8,
                ptr::null(),
                0,
                ptr::null_mut(),
            ),
            -3
        );
    }
}
