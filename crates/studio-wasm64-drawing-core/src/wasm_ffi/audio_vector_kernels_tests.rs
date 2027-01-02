//! `audio_vector_kernels` 오디오 3종 FFI 비중첩(aliasing) 및 정렬 거부 회귀 테스트.

use super::*;

#[repr(align(16))]
struct AlignedBuf([u8; 256]);

#[test]
fn audio_biquad_mix_reverb_reject_aux_and_state_aliasing() {
    let mut pool = vec![0f32; 256];
    let p = pool.as_mut_ptr();
    let frames = 8u32;

    unsafe {
        // 1. biquad: left ↔ state, state ↔ params 겹침
        assert_eq!(
            wasm_audio_biquad_eq_stereo(p, p.add(32), frames, 0, p.add(64), p),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_audio_biquad_eq_stereo(p, p.add(32), frames, 0, p.add(64), p.add(64)),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_audio_biquad_eq_stereo(p, p.add(32), frames, 0, p, p.add(64)),
            FFI_ERR_NULL_OR_ALIAS,
        );

        // 2. mix_master: out_left ↔ track_params, out_right ↔ dynamics_params, out_metrics ↔ tracks, out_metrics ↔ out_left
        assert_eq!(
            wasm_audio_mix_master_stereo(
                p, 1, frames, p.add(32), p.add(64), p.add(32), p.add(96), p.add(128),
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_audio_mix_master_stereo(
                p, 1, frames, p.add(32), p.add(64), p.add(96), p.add(64), p.add(128),
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_audio_mix_master_stereo(
                p, 1, frames, p.add(32), p.add(64), p.add(96), p.add(128), p,
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_audio_mix_master_stereo(
                p, 1, frames, p.add(32), p.add(64), p.add(96), p.add(128), p.add(96),
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );

        // 3. schroeder_reverb: out_left ↔ params, out_right ↔ params 겹침
        assert_eq!(
            wasm_audio_schroeder_reverb_stereo(
                p, p.add(32), p.add(64), p.add(96), frames, p.add(64),
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_audio_schroeder_reverb_stereo(
                p, p.add(32), p.add(64), p.add(96), frames, p.add(96),
            ),
            FFI_ERR_NULL_OR_ALIAS,
        );
    }
}

#[test]
fn audio_kernels_reject_misaligned_optional_and_output_pointers() {
    let mut raw = AlignedBuf([0u8; 256]);
    let mut pool = vec![0f32; 128];
    let p = pool.as_mut_ptr();
    // SAFETY: 16바이트 정렬 버퍼 내부 +1 바이트 오프셋으로 역참조 전에 정렬 검사가 거부한다.
    let bad = unsafe { raw.0.as_mut_ptr().add(1).cast::<f32>() };

    unsafe {
        assert_eq!(
            wasm_audio_biquad_eq_stereo(p, p.add(16), 4, 0, p.add(32), bad),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_audio_mix_master_stereo(p, 1, 4, p.add(16), p.add(32), p.add(48), p.add(64), bad),
            FFI_ERR_NULL_OR_ALIAS,
        );
        assert_eq!(
            wasm_audio_schroeder_reverb_stereo(p, p.add(16), p.add(32), p.add(48), 4, bad),
            FFI_ERR_NULL_OR_ALIAS,
        );
    }
}
