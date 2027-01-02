//! `virtual_space_sim` FFI 포인터 정렬 및 비중첩(aliasing) 거부 회귀 테스트.

use super::*;

#[repr(align(16))]
struct AlignedBuf([u8; 512]);

#[test]
fn misaligned_pointers_return_null_or_alias_without_ub() {
    let mut raw = AlignedBuf([0u8; 512]);
    let mut bodies = vec![0f32; OFFICE2D_BODY_STRIDE * 2];
    let walls = [0f32; OFFICE2D_WALL_STRIDE];
    let params = [100.0f32, 100.0, 0.016, 1.0, 0.0, 0.0];
    let mut wf = vec![0u32; 1];
    let mut pf = vec![0u32; 1];
    let mut stats = vec![0f32; OFFICE2D_PHYSICS_FFI_STATS_LEN];
    // SAFETY: 16바이트 정렬 버퍼 내부 +1 바이트 오프셋으로 FFI가 역참조 전에 거부한다.
    let bad_f32 = unsafe { raw.0.as_mut_ptr().add(1).cast::<f32>() };
    let bad_u32 = unsafe { raw.0.as_mut_ptr().add(1).cast::<u32>() };

    unsafe {
        assert_eq!(
            wasm_step_office2d_physics_soa(
                bad_f32, 2, walls.as_ptr(), 1, params.as_ptr(), params.len() as u32,
                wf.as_mut_ptr(), 1, pf.as_mut_ptr(), 1, stats.as_mut_ptr(), stats.len() as u32,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_step_office2d_physics_soa(
                bodies.as_mut_ptr(), 2, walls.as_ptr(), 1, params.as_ptr(), params.len() as u32,
                bad_u32, 1, pf.as_mut_ptr(), 1, stats.as_mut_ptr(), stats.len() as u32,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_eval_spatial_audio_occlusion_2d(
                bad_f32, 1, walls.as_ptr(), 0, params.as_ptr(), params.len() as u32,
                stats.as_mut_ptr(), AUDIO_PEER_OUT_STRIDE as u32,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_solve_multi_actor_stage_aabb_3d(
                bad_f32, 1, bodies.as_mut_ptr(), 1, 0, 1, wf.as_mut_ptr(), STAGE_3D_FFI_STATS_LEN as u32,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_batch_bone_transform_obb_3d(
                bad_f32, walls.as_ptr(), 1, 0, bodies.as_mut_ptr(), wf.as_mut_ptr(),
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_interpolate_stroke_path_2d(bad_f32, 2, 2, bodies.as_mut_ptr(), 8),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_spatial_hash_hit_test_2d(bad_f32, 1, 0.0, 0.0, 1.0, 1.0, wf.as_mut_ptr(), 1),
            FFI_ERR_NULL_OR_ALIAS,
        );
    }
}

#[test]
fn overlapping_output_and_aux_buffers_return_null_or_alias() {
    let mut pool_f32 = vec![0f32; 256];
    let mut pool_u32 = vec![0u32; 256];
    let p_f32 = pool_f32.as_mut_ptr();
    let p_u32 = pool_u32.as_mut_ptr();
    let params = [100.0f32, 100.0, 0.016, 0.0, 0.0, 0.0];

    unsafe {
        // 1. office2d: collided_wall_flags ↔ pushed_prop_flags 겹침, bodies ↔ walls 겹침
        assert_eq!(
            wasm_step_office2d_physics_soa(
                p_f32, 2, p_f32.add(64), 1, params.as_ptr(), params.len() as u32,
                p_u32, 1, p_u32, 1, p_f32.add(128), OFFICE2D_PHYSICS_FFI_STATS_LEN as u32,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_step_office2d_physics_soa(
                p_f32, 2, p_f32, 1, params.as_ptr(), params.len() as u32,
                p_u32, 1, p_u32.add(16), 1, p_f32.add(128), OFFICE2D_PHYSICS_FFI_STATS_LEN as u32,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        // 2. spatial_audio: out_audio ↔ params 겹침
        assert_eq!(
            wasm_eval_spatial_audio_occlusion_2d(
                p_f32, 1, p_f32.add(64), 0, p_f32.add(128), SPATIAL_AUDIO_FFI_PARAM_LEN as u32,
                p_f32.add(128), AUDIO_PEER_OUT_STRIDE as u32,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        // 3. stage_aabb_3d: actors ↔ out_stats 겹침 (동일 바이트 영역)
        assert_eq!(
            wasm_solve_multi_actor_stage_aabb_3d(
                p_f32, 1, p_f32.add(64), 0, 0, 1, p_f32.cast::<u32>(), STAGE_3D_FFI_STATS_LEN as u32,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        // 4. batch_bone_transform_obb_3d: half_extents ↔ out_mats 겹침 및 out_mats ↔ flags 겹침
        assert_eq!(
            wasm_batch_bone_transform_obb_3d(
                p_f32, p_f32.add(64), 1, 0, p_f32.add(64), p_u32,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_batch_bone_transform_obb_3d(
                p_f32, p_f32.add(128), 1, 0, p_f32.add(64), p_f32.add(64).cast::<u32>(),
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        // 5. interpolate_stroke_path_2d: ctrl ↔ out 겹침
        assert_eq!(
            wasm_interpolate_stroke_path_2d(p_f32, 2, 2, p_f32.add(1), 8),
            FFI_ERR_NULL_OR_ALIAS,
        );
        // 6. spatial_hash_hit_test_2d: points ↔ out_indices 겹침
        assert_eq!(
            wasm_spatial_hash_hit_test_2d(p_f32, 2, 0.0, 0.0, 1.0, 1.0, p_f32.cast::<u32>(), 2),
            FFI_ERR_NULL_OR_ALIAS,
        );
    }
}
