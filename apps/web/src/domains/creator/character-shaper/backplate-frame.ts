/**
 * 백플레이트를 출력 프레임에 맞추는 기하와 「윤곽만」 보기용 선 추출.
 *
 * - 연결 컷: 컷 갱신은 뷰포트 카메라의 세로 화각을 그대로 두고 종횡비만 컷의 `render` 크기로 바꿔
 *   찍는다(`cameraForLinkedCut`). 그래서 컷 프레임은 캔버스 높이 전체를 차지하고 가로는
 *   컷 종횡비 ÷ 캔버스 종횡비다. 컷이 캔버스보다 넓으면 프레임이 캔버스 밖으로 나가는 것도 그대로 둔다
 *   (찍히는 영역과 같아야 하므로 잘라 맞추지 않는다).
 * - 그 밖에는 셰이퍼의 출력 구도를 쓴다. 정확한 출력 픽셀을 정했으면 그 비율, 아니면 비율 프리셋이다.
 * - 외부 이미지·창은 종횡비를 유지한 채 프레임 안에 담고 가운데에 둔다. 주점(캔버스 중심)과 이미지
 *   중심이 겹쳐야 투시 맞춤이 원고의 화면 중심을 주점으로 쓴다.
 */
import { characterFrameRect } from "./character-shaper-framing";
import { characterRatioFrameRect, isWholeCharacterOutputPixels } from "./character-output-size";

import type { CharacterFrameRect, CharacterOutputAspect, CharacterOutputPixels } from "./character-shaper-framing";

/** 연결 컷 캡처가 덮는 영역(캔버스 정규화 좌표). */
export function linkedCutFrameRect(surfaceWidth: number, surfaceHeight: number, cutAspect: number): CharacterFrameRect {
  if (![surfaceWidth, surfaceHeight, cutAspect].every((value) => Number.isFinite(value) && value > 0)) {
    throw new RangeError("컷 프레임을 계산할 크기가 올바르지 않아요.");
  }
  const width = cutAspect / (surfaceWidth / surfaceHeight);
  return { x: (1 - width) / 2, y: 0, width, height: 1 };
}

/** 백플레이트가 맞출 출력 프레임: 연결 컷이면 컷 프레임, 아니면 출력 구도. */
export function resolveBackplateOutputFrame(input: {
  readonly surfaceWidth: number;
  readonly surfaceHeight: number;
  readonly cutAspect: number | null;
  readonly aspect: CharacterOutputAspect;
  /** 정확한 출력 픽셀. 있으면 비율 프리셋보다 앞선다. */
  readonly pixels?: CharacterOutputPixels;
}): CharacterFrameRect {
  if (input.cutAspect !== null) return linkedCutFrameRect(input.surfaceWidth, input.surfaceHeight, input.cutAspect);
  if (input.pixels && isWholeCharacterOutputPixels(input.pixels)) {
    return characterRatioFrameRect(input.surfaceWidth, input.surfaceHeight, input.pixels.width / input.pixels.height);
  }
  return characterFrameRect(input.surfaceWidth, input.surfaceHeight, input.aspect);
}

/** 정규화 프레임 안에 원본 종횡비를 유지해 가운데 담는다(contain). 결과도 캔버스 정규화 좌표. */
export function containBackplateInFrame(
  frame: CharacterFrameRect,
  surfaceWidth: number,
  surfaceHeight: number,
  sourceWidth: number,
  sourceHeight: number,
): CharacterFrameRect {
  if (!(sourceWidth > 0 && sourceHeight > 0)) return frame;
  const framePxWidth = frame.width * surfaceWidth;
  const framePxHeight = frame.height * surfaceHeight;
  const scale = Math.min(framePxWidth / sourceWidth, framePxHeight / sourceHeight);
  const width = (sourceWidth * scale) / surfaceWidth;
  const height = (sourceHeight * scale) / surfaceHeight;
  return {
    x: frame.x + (frame.width - width) / 2,
    y: frame.y + (frame.height - height) / 2,
    width,
    height,
  };
}

/**
 * 백플레이트가 실제로 놓이는 사각형(캔버스 정규화 좌표). 컷과 크기를 아직 모르는 창은 프레임을 그대로 채우고,
 * 이미지 · 창은 비율을 유지해 담는다. 배경이 없어도 그 자리(출력 프레임)를 돌려줘 투시선이 늘 같은 사각형에 기댄다.
 */
export function resolveBackplateDisplayRect(input: {
  readonly surfaceWidth: number;
  readonly surfaceHeight: number;
  readonly cutAspect: number | null;
  readonly aspect: CharacterOutputAspect;
  readonly pixels?: CharacterOutputPixels;
  /** 원천 픽셀 크기. 컷 · 크기를 모르는 창 · 배경 없음은 null. */
  readonly sourceSize: { readonly width: number; readonly height: number } | null;
}): CharacterFrameRect {
  const frame = resolveBackplateOutputFrame(input);
  const size = input.sourceSize;
  return size ? containBackplateInFrame(frame, input.surfaceWidth, input.surfaceHeight, size.width, size.height) : frame;
}

export interface BackplateRgba {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/**
 * 「윤곽만」: 휘도 소벨 경사가 문턱을 넘는 픽셀만 남긴 선 이미지(어두운 선, 나머지 투명).
 * 원본 알파를 휘도에 곱해 투명한 곳의 가장자리도 선이 된다.
 */
export function extractBackplateOutline(source: BackplateRgba, threshold = 48): Uint8ClampedArray<ArrayBuffer> {
  const { width, height, data } = source;
  const out = new Uint8ClampedArray(width * height * 4);
  if (width < 3 || height < 3) return out;
  const luma = new Float32Array(width * height);
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    const alpha = data[offset + 3]! / 255;
    // 투명한 곳은 흰 종이로 본다.
    const value = 0.2126 * data[offset]! + 0.7152 * data[offset + 1]! + 0.0722 * data[offset + 2]!;
    luma[index] = value * alpha + 255 * (1 - alpha);
  }
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const at = (dx: number, dy: number) => luma[(y + dy) * width + (x + dx)]!;
      const gx = -at(-1, -1) - 2 * at(-1, 0) - at(-1, 1) + at(1, -1) + 2 * at(1, 0) + at(1, 1);
      const gy = -at(-1, -1) - 2 * at(0, -1) - at(1, -1) + at(-1, 1) + 2 * at(0, 1) + at(1, 1);
      const magnitude = Math.hypot(gx, gy) / 4;
      if (magnitude < threshold) continue;
      const offset = (y * width + x) * 4;
      out[offset] = 24;
      out[offset + 1] = 24;
      out[offset + 2] = 28;
      out[offset + 3] = Math.min(255, Math.round(magnitude * 2));
    }
  }
  return out;
}
