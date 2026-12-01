/**
 * WebGPU 로 보낼 수를 f32 로 정규화한다.
 *
 * WebGPU 구현은 비정규(subnormal) f32 피연산자·결과를 0 으로 바꿔 계산할 수 있다(WebGPU CTS fp_primer).
 * 2026-11-29 SwiftShader 실측: 필압 1e-40 dab 이 GPU 에서는 필압 0 처럼 크기·알파 비율 1 로 그려졌고, 같은 값을
 * 그대로 쓴 CPU 계약은 그 dab 을 지웠다. GPU 로 보내기 전에 -0 과 비정규 값을 0 으로 접으면 CPU 계약과 GPU 가
 * 장치(비정규 보존 여부)와 관계없이 같은 값을 읽는다.
 */

/** f32 최소 정규수(2^-126). 이보다 작은 크기의 f32 는 비정규 수다. */
export const STUDIO_WEBGPU_F32_MIN_NORMAL = 2 ** -126;

/**
 * f32 로 반올림하고 -0·비정규 값을 0 으로 접는다. 입력이나 반올림 결과가 유한하지 않으면(f32 범위 초과 포함)
 * `null` 이다.
 */
export function toStudioWebGpuF32(value: number): number | null {
  const rounded = Math.fround(value);
  if (!Number.isFinite(value) || !Number.isFinite(rounded)) return null;
  return Math.abs(rounded) < STUDIO_WEBGPU_F32_MIN_NORMAL ? 0 : rounded;
}
