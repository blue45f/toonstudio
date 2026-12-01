/**
 * 개인 이미지 키가 없을 때의 컷 비율 확장(아웃페인팅) — 서버 무료 이미지 AI(FLUX.2 klein)로 후보를 컷 비율에 맞게
 * 양옆(또는 위아래)으로 이어 그린다.
 *
 * 무료 이미지는 언제나 1024×1024 정사각형이라 4:3·3:4 같은 컷에 넣으면 잘린다. 컷 비율로 넓힌 크기의 긴 변을 한
 * 변으로 하는 정사각형 캔버스 가운데에 후보를 두고 나머지를 회색으로 채운 뒤, 그 회색을 마스크로 삼아 무료 마스크
 * 수리와 같은 실행부(runStudioFreeImageMaskEdit)로 한 번 편집한다. 모델 결과도 정사각형이라 캔버스 밖 흰 띠가
 * 생기지 않는다. 돌려받은 뒤 컷 비율 부분만 남기고, 원래 그림은 여백과 맞닿은 몇 px만 섞어 이음매를 감춘다.
 * 그보다 안쪽 원래 그림 픽셀은 바이트까지 같다.
 *
 * 스튜디오 진입 그래프에 넣지 않으려고 호출부가 사용 시점에 import()로 불러온다. throw하지 않는다.
 */
import {
  STUDIO_FREE_REPAIR_CANVAS_IO,
  STUDIO_FREE_REPAIR_MAX_PIXELS,
  runStudioFreeImageMaskEdit,
  studioFreeRepairDistanceToUnpainted,
  studioFreeRepairMaskCoverage,
  type StudioFreeRepairBox,
  type StudioFreeRepairImageIo,
  type StudioFreeRepairRaster,
} from "./studio-ai-free-image-repair";
import { aiErrorText } from "./studio-ai-error-i18n-t4t5";
import { STUDIO_FREE_EXTEND_INSTRUCTION } from "./studio-ai-free-image-extend-prompt";
import { captureStudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";
import { studioFreeImageAiProviderContext } from "./studio-ai-provenance-recorder";

import type { StudioAiResult } from "./studio-ai-client";
import type { StudioAiComicRepairResult } from "./studio-ai-comic-director-media";

/** 각 변에 덧붙일 여백(px). */
export interface StudioFreeExtendPadding {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** 여백 회색. 모델이 "비어 있는 곳"으로 읽고, 결과에는 남지 않는다(여백은 모델 결과로만 채운다). */
const EXTEND_MARGIN_GRAY = 128;
/** 컷 비율과 이만큼(상대 2%) 안쪽으로 맞으면 넓히지 않는다. */
const EXTEND_ASPECT_TOLERANCE = 0.02;
/** 모델에 보낼 고정 지시(영어). 사용자 지시는 받지 않고(이어 그리기만 한다) 수리 기록에도 이 문장을 남긴다. */
const EXTEND_INSTRUCTION = STUDIO_FREE_EXTEND_INSTRUCTION;

/**
 * 원본(width×height)을 targetAspect(가로÷세로)에 맞추는 여백. 원본이 더 좁으면 좌우, 더 낮으면 위아래에 나눠 붙인다.
 * 이미 맞으면(상대 2% 이내) null.
 */
export function planStudioFreeExtendPadding(
  width: number,
  height: number,
  targetAspect: number,
): StudioFreeExtendPadding | null {
  if (!(targetAspect > 0) || !Number.isFinite(targetAspect) || width < 1 || height < 1) return null;
  const aspect = width / height;
  if (Math.abs(aspect - targetAspect) / targetAspect <= EXTEND_ASPECT_TOLERANCE) return null;
  if (aspect < targetAspect) {
    const extra = Math.round(height * targetAspect) - width;
    if (extra < 1) return null;
    const left = Math.floor(extra / 2);
    return { left, right: extra - left, top: 0, bottom: 0 };
  }
  const extra = Math.round(width / targetAspect) - height;
  if (extra < 1) return null;
  const top = Math.floor(extra / 2);
  return { left: 0, right: 0, top, bottom: extra - top };
}

/** 원본을 여백 안쪽 제자리에 그대로 옮긴 캔버스와, 여백만 흰색으로 칠한 마스크. */
export function buildStudioFreeExtendCanvas(
  source: StudioFreeRepairRaster,
  padding: StudioFreeExtendPadding,
): { readonly canvas: StudioFreeRepairRaster; readonly mask: StudioFreeRepairRaster } {
  const width = source.width + padding.left + padding.right;
  const height = source.height + padding.top + padding.bottom;
  const canvas = new Uint8ClampedArray(width * height * 4);
  const mask = new Uint8ClampedArray(width * height * 4);
  for (let offset = 0; offset < canvas.length; offset += 4) {
    canvas[offset] = EXTEND_MARGIN_GRAY;
    canvas[offset + 1] = EXTEND_MARGIN_GRAY;
    canvas[offset + 2] = EXTEND_MARGIN_GRAY;
    canvas[offset + 3] = 255;
    mask[offset] = 255;
    mask[offset + 1] = 255;
    mask[offset + 2] = 255;
    mask[offset + 3] = 255;
  }
  for (let row = 0; row < source.height; row += 1) {
    const target = ((padding.top + row) * width + padding.left) * 4;
    canvas.set(source.pixels.subarray(row * source.width * 4, (row + 1) * source.width * 4), target);
    mask.fill(0, target, target + source.width * 4);
  }
  return {
    canvas: { width, height, pixels: canvas },
    mask: { width, height, pixels: mask },
  };
}

/**
 * 확장용 섞음 비율: 여백은 언제나 1(회색이 남지 않게), 원래 그림은 여백과 맞닿은 곳부터 featherPx 안쪽까지
 * (featherPx + 1 − 거리) ÷ (featherPx + 1)로 줄어 0이 된다. 그보다 안쪽 원래 그림은 0이라 원본 그대로다.
 * keep을 주면 그 안의 여백만 거리의 기준으로 삼는다: 결과에서 버리는 정사각형 띠와 맞닿은 원래 그림 테두리는
 * 결과의 그림 테두리라 이음매가 없으므로 섞지 않는다.
 */
export function featherStudioFreeExtendMask(
  mask: StudioFreeRepairRaster,
  featherPx: number,
  keep?: StudioFreeRepairBox,
): Float32Array {
  const { width, height, pixels } = mask;
  const weights = new Float32Array(width * height);
  const original = new Uint8Array(width * height);
  for (let index = 0; index < weights.length; index += 1) {
    const x = index % width;
    const y = (index - x) / width;
    const kept = !keep || (x >= keep.x && y >= keep.y && x < keep.x + keep.width && y < keep.y + keep.height);
    if (studioFreeRepairMaskCoverage(pixels, index * 4) > 0.05) {
      weights[index] = 1;
      // 버리는 띠의 여백은 거리 계산에서 원래 그림처럼 다룬다(그쪽으로는 섞지 않는다).
      if (!kept) original[index] = 1;
    } else original[index] = 1;
  }
  const ramp = Math.max(0, Math.round(featherPx));
  if (ramp < 1) return weights;
  const distance = studioFreeRepairDistanceToUnpainted(original, width, height);
  for (let index = 0; index < weights.length; index += 1) {
    if (!original[index] || weights[index] === 1) continue;
    const d = distance[index]!;
    weights[index] = d <= ramp ? (ramp + 1 - d) / (ramp + 1) : 0;
  }
  return weights;
}

async function settle<T>(work: () => Promise<T> | T): Promise<T | null> {
  try {
    return await work();
  } catch {
    return null;
  }
}

/** 넓힌 캔버스(넓힌 사각형)와 그것을 가운데 둔 정사각형 안의 위치. */
export interface StudioFreeExtendLayout {
  readonly padding: StudioFreeExtendPadding;
  readonly side: number;
  readonly outputBox: StudioFreeRepairBox;
}

export type StudioFreeExtendLayoutResult =
  | { readonly ok: true; readonly layout: StudioFreeExtendLayout }
  | { readonly ok: false; readonly reason: "invalid" | "not-needed" | "too-large" };

function layoutStudioFreeExtend(width: number, height: number, targetAspect: number): StudioFreeExtendLayoutResult {
  const padding = planStudioFreeExtendPadding(width, height, targetAspect);
  if (!padding) return { ok: false, reason: "not-needed" };
  return layoutStudioFreeExtendForPadding(width, height, padding);
}

/**
 * 변마다 다른 여백(px)으로 넓힌 사각형을 정사각형 가운데 두는 배치. 여백이 음수·비정수면 invalid, 합이 0이면
 * not-needed, 정사각형 한 변의 제곱이 브라우저 상한(4096²)을 넘으면 too-large.
 */
export function layoutStudioFreeExtendForPadding(
  width: number,
  height: number,
  padding: StudioFreeExtendPadding,
): StudioFreeExtendLayoutResult {
  const sides = [padding.left, padding.right, padding.top, padding.bottom];
  if (!(width >= 1 && height >= 1) || sides.some((value) => !Number.isSafeInteger(value) || value < 0)) {
    return { ok: false, reason: "invalid" };
  }
  if (sides.every((value) => value === 0)) return { ok: false, reason: "not-needed" };
  const extendedWidth = width + padding.left + padding.right;
  const extendedHeight = height + padding.top + padding.bottom;
  // 넓힌 사각형을 정사각형 가운데 둔다(원래 그림은 여백이 고르면 가운데, 한쪽만 넓히면 반대쪽에 붙는다).
  const side = Math.max(extendedWidth, extendedHeight);
  if (side * side > STUDIO_FREE_REPAIR_MAX_PIXELS) return { ok: false, reason: "too-large" };
  return {
    ok: true,
    layout: {
      padding,
      side,
      outputBox: {
        x: Math.floor((side - extendedWidth) / 2),
        y: Math.floor((side - extendedHeight) / 2),
        width: extendedWidth,
        height: extendedHeight,
      },
    },
  };
}

// 오류 문구는 키와 한국어 기본 문구를 그대로 적은 호출로 둬서, 사전 검사(T4+T5 생산자 파일)가 둘을 대조하게 한다.
const notNeeded = <T>(): StudioAiResult<T> => ({
  ok: false,
  code: "invalid_input",
  error: aiErrorText("studio.aiError.media.extendNotNeeded", "이미 컷 비율과 같아 넓힐 곳이 없어요."),
});
const tooLarge = <T>(): StudioAiResult<T> => ({
  ok: false,
  code: "invalid_input",
  error: aiErrorText("studio.aiError.media.extendTooLarge", "컷 비율과 차이가 너무 커서 한 번에 넓힐 수 없어요. 컷을 덜 길쭉하게 바꿔 주세요."),
});
const unreadable = <T>(): StudioAiResult<T> => ({
  ok: false,
  code: "invalid_input",
  error: aiErrorText("studio.aiError.media.repairImageOrMaskInvalid", "수리 이미지 또는 마스크가 올바르지 않아요."),
});

/**
 * 요청을 보내거나 작업 기록을 남기기 전에, 그림을 읽어 넓힐 곳이 있는지·크기 상한 안인지만 확인한다.
 * 넓힐 수 있으면 넓힌 크기를 돌려준다.
 */
export async function checkStudioFreeExtend(input: {
  readonly sourceImageDataUrl: string;
  readonly targetAspect: number;
  readonly io?: StudioFreeRepairImageIo;
}): Promise<StudioAiResult<{ readonly width: number; readonly height: number }>> {
  if (!input.sourceImageDataUrl.startsWith("data:image/")) return unreadable();
  const io = input.io ?? STUDIO_FREE_REPAIR_CANVAS_IO;
  const source = await settle(() => io.read(input.sourceImageDataUrl));
  if (!source) return unreadable();
  const result = layoutStudioFreeExtend(source.width, source.height, input.targetAspect);
  if (!result.ok) return result.reason === "not-needed" ? notNeeded() : result.reason === "too-large" ? tooLarge() : unreadable();
  return { ok: true, data: { width: result.layout.outputBox.width, height: result.layout.outputBox.height } };
}

/**
 * 후보를 컷 비율(targetAspect = 컷 가로 ÷ 세로)에 맞게 무료 이미지 AI로 넓힌다. 요청은 한 번만 보낸다
 * (하루 무료 장수 1장, 서비스 예산 2단위). 결과는 넓힌 크기의 PNG이며 새 후보로 쓴다.
 */
export async function extendStudioAiComicImageWithFreeImage(input: {
  readonly sourceImageDataUrl: string;
  readonly targetAspect: number;
  readonly parentCandidateId: string;
  readonly referenceMaxEdge: number;
  readonly referenceModel?: string;
  readonly signal?: AbortSignal;
  readonly io?: StudioFreeRepairImageIo;
}): Promise<StudioAiResult<StudioAiComicRepairResult>> {
  const imageProvenance = captureStudioAiGeneratedAssetProvenance(
    studioFreeImageAiProviderContext(input.referenceModel),
    "generated",
  );
  const io = input.io ?? STUDIO_FREE_REPAIR_CANVAS_IO;
  if (!input.sourceImageDataUrl.startsWith("data:image/")) return unreadable();
  const source = await settle(() => io.read(input.sourceImageDataUrl));
  if (input.signal?.aborted) {
    return { ok: false, code: "network_error", error: aiErrorText("studio.aiError.media.repairRequestCancelled", "수리 요청이 취소됐어요.") };
  }
  if (!source) return unreadable();
  const planned = layoutStudioFreeExtend(source.width, source.height, input.targetAspect);
  if (!planned.ok) return planned.reason === "not-needed" ? notNeeded() : planned.reason === "too-large" ? tooLarge() : unreadable();
  const { padding, side, outputBox } = planned.layout;
  const { canvas, mask } = buildStudioFreeExtendCanvas(source, {
    left: outputBox.x + padding.left,
    right: side - outputBox.x - outputBox.width + padding.right,
    top: outputBox.y + padding.top,
    bottom: side - outputBox.y - outputBox.height + padding.bottom,
  });
  const [canvasDataUrl, maskDataUrl] = await Promise.all([settle(() => io.write(canvas)), settle(() => io.write(mask))]);
  if (!canvasDataUrl || !maskDataUrl) return unreadable();
  return runStudioFreeImageMaskEdit({
    sourceImageDataUrl: canvasDataUrl,
    maskDataUrl,
    target: "outpaint",
    recordPrompt: EXTEND_INSTRUCTION,
    instruction: async () => EXTEND_INSTRUCTION,
    // 정사각형 전체를 보내므로 섞기 창의 원점은 (0, 0)이고, outputBox 좌표를 그대로 쓴다.
    weights: (windowMask, featherPx) => featherStudioFreeExtendMask(windowMask, featherPx, outputBox),
    parentCandidateId: input.parentCandidateId,
    referenceMaxEdge: input.referenceMaxEdge,
    imageProvenance,
    outputBox,
    ...(input.signal ? { signal: input.signal } : {}),
    io,
  });
}
