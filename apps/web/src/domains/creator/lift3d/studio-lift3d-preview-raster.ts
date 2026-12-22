/**
 * Studio Lift 3D — 마스크·깊이장을 사람이 볼 수 있는 RGBA 로 굽는다.
 *
 * "왜 이렇게 나왔지"를 3D 뷰포트만 보고 답하기는 어렵다. 실루엣이 어디서 새는지, 깊이가 어디서
 * 뭉개지는지는 2D 로 보면 즉시 보인다. 순수 함수라 캔버스 없이도 테스트할 수 있다.
 *
 * 엔디안 안전 32비트 `Uint32Array` 단일 워드 쓰기로 RGBA 4바이트를 한 번에 기록해
 * 기존 바이트 출력과 `0/255` 완전 일치를 유지하면서 대량 픽셀 쓰기 비용을 줄인다.
 */

import type { StudioLift3dDepthField } from "./studio-lift3d-depth";
import type { StudioLift3dMask } from "./studio-lift3d-mask";

/** 깊이 0 → 1 램프(어두운 남색 → 청록 → 따뜻한 호박색) 평탄화 채널 테이블. */
const RAMP_MAX_INDEX = 4;
const RAMP_R = new Int32Array([26, 32, 64, 226, 247]);
const RAMP_G = new Int32Array([30, 86, 158, 178, 233]);
const RAMP_B = new Int32Array([58, 122, 143, 92, 213]);
const RAMP_DR = new Int32Array([6, 32, 162, 21, 0]);
const RAMP_DG = new Int32Array([56, 72, 20, 55, 0]);
const RAMP_DB = new Int32Array([64, 21, -51, 121, 0]);

const IS_LITTLE_ENDIAN = (() => {
  const probe = new Uint32Array(1);
  probe[0] = 0x04030201;
  return new Uint8Array(probe.buffer)[0] === 0x01;
})();

function packOpaqueRgba32(r: number, g: number, b: number): number {
  return IS_LITTLE_ENDIAN
    ? (0xff000000 | (b << 16) | (g << 8) | r) >>> 0
    : ((r << 24) | (g << 16) | (b << 8) | 0xff) >>> 0;
}

const BACKGROUND_U32 = packOpaqueRgba32(18, 17, 16);
const SUBJECT_U32 = packOpaqueRgba32(236, 232, 226);

/** 피사체는 밝게, 배경은 어둡게. 실루엣이 어디서 새는지 한눈에 보인다. */
export function paintStudioLift3dMaskPreview(
  mask: StudioLift3dMask,
): Uint8ClampedArray<ArrayBuffer> {
  const count = mask.width * mask.height;
  const pixels = new Uint8ClampedArray(count * 4);
  const words = new Uint32Array(pixels.buffer);
  const { cells } = mask;
  for (let index = 0; index < count; index += 1) {
    words[index] = cells[index] === 1 ? SUBJECT_U32 : BACKGROUND_U32;
  }
  return pixels;
}

/** 두께 0(봉합선) → 최대 두께를 램프 색으로 보여준다. */
export function paintStudioLift3dDepthPreview(
  mask: StudioLift3dMask,
  depth: StudioLift3dDepthField,
): Uint8ClampedArray<ArrayBuffer> {
  const count = mask.width * mask.height;
  const pixels = new Uint8ClampedArray(count * 4);
  const words = new Uint32Array(pixels.buffer);
  const { cells } = mask;
  const { heights } = depth;

  if (IS_LITTLE_ENDIAN) {
    for (let index = 0; index < count; index += 1) {
      if (cells[index] !== 1) {
        words[index] = BACKGROUND_U32;
        continue;
      }
      const raw = heights[index] ?? 0;
      const clamped = raw <= 0 || !(raw > 0) ? 0 : raw >= 1 ? 1 : raw;
      const scaled = clamped * RAMP_MAX_INDEX;
      const low = scaled >= RAMP_MAX_INDEX ? RAMP_MAX_INDEX : scaled | 0;
      const mix = scaled - low;
      const r = Math.round(RAMP_R[low]! + RAMP_DR[low]! * mix);
      const g = Math.round(RAMP_G[low]! + RAMP_DG[low]! * mix);
      const b = Math.round(RAMP_B[low]! + RAMP_DB[low]! * mix);
      words[index] = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
    }
  } else {
    for (let index = 0; index < count; index += 1) {
      if (cells[index] !== 1) {
        words[index] = BACKGROUND_U32;
        continue;
      }
      const raw = heights[index] ?? 0;
      const clamped = raw <= 0 || !(raw > 0) ? 0 : raw >= 1 ? 1 : raw;
      const scaled = clamped * RAMP_MAX_INDEX;
      const low = scaled >= RAMP_MAX_INDEX ? RAMP_MAX_INDEX : scaled | 0;
      const mix = scaled - low;
      const r = Math.round(RAMP_R[low]! + RAMP_DR[low]! * mix);
      const g = Math.round(RAMP_G[low]! + RAMP_DG[low]! * mix);
      const b = Math.round(RAMP_B[low]! + RAMP_DB[low]! * mix);
      words[index] = ((r << 24) | (g << 16) | (b << 8) | 0xff) >>> 0;
    }
  }
  return pixels;
}
