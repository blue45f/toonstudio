/**
 * 그림 레이어 AI 지우기·채우기·넓히기 실행부(브라우저, REA 8회차). 대화 상자가 사용 시점에 import()로 불러온다.
 *
 * - snapshotStudioFreeLayerSource: 표시 가능한 원본을 엔진이 받는 data URL로 만든다. data:image(GIF 제외)는 다시
 *   인코딩하지 않고, 그 밖(blob·같은 출처·CORS 원격)은 자연 크기 캔버스에 그려 PNG로 바꾼다. 크기 상한은 그리기 전에
 *   검사하고, 다른 사이트 그림처럼 읽을 수 없으면(로드 실패·SecurityError) unreadable이다.
 * - rasterizeStudioFreeLayerSelectionMask: 캔버스 픽셀 선택을 자연 크기 마스크로 굽는다(호스트 채우기와 같은 계산).
 * - eraseStudioFreeLayerOnDevice: 기기 안 내용 인식 채우기(타일 근사, 메인 스레드 협력 양보, 취소 가능). 전송 없음.
 * - editStudioFreeLayerWithFreeImage·expandStudioFreeLayerWithFreeImage: 무료 마스크 편집 엔진
 *   (runStudioFreeImageMaskEdit)에 프롬프트만 주입해 한 번 보낸다. 칠하지 않은 픽셀은 원본과 바이트까지 같고,
 *   넓히기는 원래 그림이 이음매 몇 px을 빼면 바이트까지 같다. 출처는 보내기 전에 고정하고 응답 모델로 확정한다.
 * 지우기는 두 엔진 모두 마스크를 몇 px 넓혀 물체 가장자리의 안티에일리어싱·그림자 띠가 남지 않게 한다. AI 지우기는 엔진이
 * 칠한 가장자리 안쪽을 원본과 섞는 폭(최대 STUDIO_FREE_REPAIR_MAX_FEATHER_PX)보다 1px 더 넓혀, 원래 물체 가장자리까지
 * 결과가 온전히 덮이게 한다(기기 지우기는 섞지 않아 그대로 둔다). throw하지 않는다.
 */
import { loadPixelEditImage } from "../canvas/studio-canvas-image-io";
import { bakeContentAwareFillToCanvasAsync } from "../fill/content-aware-fill";
import {
  createStudioPixelEditCanvas,
  encodeStudioPixelEditResultPng,
  yieldStudioPixelEditMainThread,
} from "../studio-legacy-editor-runtime-helpers";
import { buildSelectionMaskPlan, rasterizeSelectionMask, type PixelSelection } from "../studio-selection-tools";

import { aiErrorText } from "./studio-ai-error-i18n-t4t5";
import { freeImageEnglishPrompt } from "./studio-ai-free-image";
import {
  buildStudioFreeExtendCanvas,
  featherStudioFreeExtendMask,
  layoutStudioFreeExtendForPadding,
  type StudioFreeExtendPadding,
} from "./studio-ai-free-image-extend";
import {
  STUDIO_FREE_REPAIR_CANVAS_IO,
  STUDIO_FREE_REPAIR_MAX_FEATHER_PX,
  featherStudioFreeRepairMask,
  findStudioFreeRepairMaskBounds,
  runStudioFreeImageMaskEdit,
  type StudioFreeRepairImageIo,
} from "./studio-ai-free-image-repair";
import {
  captureStudioAiGeneratedAssetProvenance,
  finalizeStudioAiGeneratedAssetProvenance,
  type StudioAiGeneratedAssetProvenance,
} from "./studio-ai-generated-asset-model";
import { studioFreeImageAiProviderContext } from "./studio-ai-provenance-recorder";
import {
  dilateStudioFreeLayerMask,
  studioFreeLayerMaskDilationRadius,
  type StudioFreeLayerNaturalSize,
} from "./studio-free-image-layer-edit-plan";

import type { StudioAiResult } from "./studio-ai-client";

/** 캔버스 한 장과 2D 컨텍스트(createStudioPixelEditCanvas와 같은 모양). */
export interface StudioFreeLayerEditCanvasSurface {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
}

/** 브라우저에 기대는 입출력. 시험은 가짜로 바꿔 끼운다. */
export interface StudioFreeLayerEditRuntimeIo {
  readonly loadImage: (src: string, signal?: AbortSignal) => Promise<HTMLImageElement>;
  readonly createCanvas: (width: number, height: number) => StudioFreeLayerEditCanvasSurface | null;
  readonly encodePng: (canvas: HTMLCanvasElement, signal?: AbortSignal) => Promise<string>;
  readonly yieldControl: () => Promise<void>;
  /** 무료 엔진의 픽셀 입출력(마스크 읽기·쓰기에도 쓴다). */
  readonly repair: StudioFreeRepairImageIo;
}

export const STUDIO_FREE_LAYER_EDIT_BROWSER_IO: StudioFreeLayerEditRuntimeIo = {
  loadImage: (src, signal) => loadPixelEditImage(src, signal),
  createCanvas: createStudioPixelEditCanvas,
  encodePng: encodeStudioPixelEditResultPng,
  yieldControl: yieldStudioPixelEditMainThread,
  repair: STUDIO_FREE_REPAIR_CANVAS_IO,
};

// 모델용 영어 프롬프트(화면 문구가 아니다). 지시는 fitStudioFreeImagePrompt가 서버 상한 안으로 자른다.
const CROP_LEGEND =
  "Image 0 is a crop of a finished illustration. Image 1 is the same crop with everything outside the area to change darkened; it only shows where to work.";
const KEEP_OUTSIDE =
  "Return the full crop exactly like image 0, without any darkening, and keep everything outside that area exactly the same.";

export function composeStudioFreeLayerRemovePrompt(): string {
  return [
    CROP_LEGEND,
    "Remove everything inside the area that is not darkened in image 1 and fill it with what would naturally be behind it, continuing the surrounding background, textures, lines, colors and lighting.",
    "Do not add any new object, person, text, logo or watermark there.",
    KEEP_OUTSIDE,
  ].join("\n");
}

export function composeStudioFreeLayerFillPrompt(instruction: string): string {
  return [
    CROP_LEGEND,
    "Draw the request below inside the area that is not darkened in image 1, matching the perspective, lighting, colors, line work and art style of image 0, and blend it naturally into its surroundings.",
    KEEP_OUTSIDE,
    "Do not add text, captions, logos or watermarks.",
    `Request: ${instruction}`,
  ].join("\n");
}

export function composeStudioFreeLayerExpandPrompt(): string {
  return [
    "Image 0 is a finished illustration placed inside a larger square canvas; every other part of the canvas is flat gray and empty.",
    "Image 1 is the same canvas with the illustration darkened; it only shows which parts are empty.",
    "Return image 0 with every flat gray part filled by continuing the illustration outward with matching perspective, horizon, lighting, colors, line work and art style, without any darkening, borders, frames or gray left.",
    "Keep the illustration itself exactly the same.",
    "Do not add text, captions, logos or watermarks.",
  ].join("\n");
}

/** 수리 기록에 남기는 고정 문장(지우기·넓히기는 사용자 지시를 받지 않는다). */
export const STUDIO_FREE_LAYER_REMOVE_RECORD = "Remove the painted area and continue the surrounding background.";
export const STUDIO_FREE_LAYER_EXPAND_RECORD = "Continue the illustration outward into the new margins.";

async function settle<T>(work: () => Promise<T> | T): Promise<T | null> {
  try {
    return await work();
  } catch {
    return null;
  }
}

function release(canvases: readonly HTMLCanvasElement[]): void {
  for (const canvas of canvases) {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** 만든 캔버스를 기억했다가 한꺼번에 놓아 주는 팩토리. */
function trackedCanvasFactory(io: StudioFreeLayerEditRuntimeIo) {
  const created: HTMLCanvasElement[] = [];
  const create = (width: number, height: number) => {
    const surface = io.createCanvas(width, height);
    if (surface) created.push(surface.canvas);
    return surface;
  };
  return { created, create };
}

export type StudioFreeLayerSnapshotResult =
  | { readonly ok: true; readonly dataUrl: string; readonly width: number; readonly height: number }
  | { readonly ok: false; readonly code: "unreadable" | "cancelled" }
  | { readonly ok: false; readonly code: "tooLarge"; readonly pixels: number; readonly limit: number };

/** 표시 가능한 원본을 엔진 입력(data URL)으로 만든다(설계 §5.2). */
export async function snapshotStudioFreeLayerSource(
  readableSrc: string,
  options: { readonly signal?: AbortSignal; readonly maxPixels: number; readonly io?: StudioFreeLayerEditRuntimeIo },
): Promise<StudioFreeLayerSnapshotResult> {
  const io = options.io ?? STUDIO_FREE_LAYER_EDIT_BROWSER_IO;
  const image = await settle(() => io.loadImage(readableSrc, options.signal));
  if (options.signal?.aborted) return { ok: false, code: "cancelled" };
  const width = image?.naturalWidth ?? 0;
  const height = image?.naturalHeight ?? 0;
  if (!image || width < 1 || height < 1) return { ok: false, code: "unreadable" };
  if (width * height > options.maxPixels) return { ok: false, code: "tooLarge", pixels: width * height, limit: options.maxPixels };
  if (/^data:image\/(?!gif)/iu.test(readableSrc)) return { ok: true, dataUrl: readableSrc, width, height };
  const { created, create } = trackedCanvasFactory(io);
  try {
    const surface = create(width, height);
    if (!surface) return { ok: false, code: "unreadable" };
    surface.ctx.drawImage(image, 0, 0);
    // 다른 출처로 오염된 캔버스는 여기서 SecurityError를 던진다.
    const dataUrl = surface.canvas.toDataURL("image/png");
    return dataUrl.startsWith("data:image/png") ? { ok: true, dataUrl, width, height } : { ok: false, code: "unreadable" };
  } catch {
    return { ok: false, code: "unreadable" };
  } finally {
    release(created);
  }
}

/** 캔버스 픽셀 선택을 자연 크기 마스크 PNG로 굽는다(페더·반전 반영). 쓸 선택이 없으면 null. */
export function rasterizeStudioFreeLayerSelectionMask(
  selection: PixelSelection,
  element: { readonly width: number; readonly flipped?: boolean; readonly flippedY?: boolean },
  natural: StudioFreeLayerNaturalSize,
  io: StudioFreeLayerEditRuntimeIo = STUDIO_FREE_LAYER_EDIT_BROWSER_IO,
): string | null {
  const plan = buildSelectionMaskPlan(selection, natural.width, natural.height, {
    featherScale: element.width > 0 ? natural.width / element.width : 1,
    flipX: element.flipped === true,
    flipY: element.flippedY === true,
  });
  if (!plan) return null;
  const { created, create } = trackedCanvasFactory(io);
  try {
    const mask = rasterizeSelectionMask(plan, create);
    const dataUrl = created.find((canvas) => canvas === mask)?.toDataURL("image/png");
    return dataUrl?.startsWith("data:image/png") ? dataUrl : null;
  } catch {
    return null;
  } finally {
    release(created);
  }
}

type PreparedMask = { readonly kind: "ok"; readonly dataUrl: string } | { readonly kind: "empty" | "unreadable" };

/** AI 지우기 마스크를 넓힐 최소 반경(px): 엔진의 가장자리 섞기 폭보다 1px 넓다. */
export const STUDIO_FREE_LAYER_AI_REMOVE_MIN_DILATION_PX = STUDIO_FREE_REPAIR_MAX_FEATHER_PX + 1;

/** 지우기 마스크를 칠한 사각형 ± 반경 안에서만 넓힌다. 반경은 긴 변에 따른 값과 minRadius 중 큰 값이다. */
async function prepareRemoveMask(maskDataUrl: string, io: StudioFreeLayerEditRuntimeIo, minRadius = 0): Promise<PreparedMask> {
  const raster = await settle(() => io.repair.read(maskDataUrl));
  if (!raster) return { kind: "unreadable" };
  if (!findStudioFreeRepairMaskBounds(raster)) return { kind: "empty" };
  const radius = Math.max(minRadius, studioFreeLayerMaskDilationRadius(raster.width, raster.height));
  const dataUrl = await settle(() => io.repair.write(dilateStudioFreeLayerMask(raster, radius)));
  return dataUrl?.startsWith("data:image/png") ? { kind: "ok", dataUrl } : { kind: "unreadable" };
}

export type StudioFreeLayerDeviceEraseResult =
  | { readonly ok: true; readonly src: string }
  | { readonly ok: false; readonly code: "cancelled" | "emptyMask" | "unreadable" | "failed" };

/** 기기에서 지우기: 주변 무늬로 메운다(전송 없음, 출처는 바꾸지 않는다). */
export async function eraseStudioFreeLayerOnDevice(input: {
  readonly sourceDataUrl: string;
  readonly maskDataUrl: string;
  readonly signal?: AbortSignal;
  readonly io?: StudioFreeLayerEditRuntimeIo;
}): Promise<StudioFreeLayerDeviceEraseResult> {
  const io = input.io ?? STUDIO_FREE_LAYER_EDIT_BROWSER_IO;
  const { signal } = input;
  const mask = await prepareRemoveMask(input.maskDataUrl, io);
  if (signal?.aborted) return { ok: false, code: "cancelled" };
  if (mask.kind !== "ok") return { ok: false, code: mask.kind === "empty" ? "emptyMask" : "unreadable" };
  const [image, maskImage] = await Promise.all([
    settle(() => io.loadImage(input.sourceDataUrl, signal)),
    settle(() => io.loadImage(mask.dataUrl, signal)),
  ]);
  if (signal?.aborted) return { ok: false, code: "cancelled" };
  if (!image || !maskImage || image.naturalWidth < 1 || image.naturalHeight < 1) return { ok: false, code: "unreadable" };
  const { created, create } = trackedCanvasFactory(io);
  let encoded: HTMLCanvasElement | null = null;
  try {
    const out = await bakeContentAwareFillToCanvasAsync(image, maskImage, image.naturalWidth, image.naturalHeight, {
      yieldControl: async () => {
        await io.yieldControl();
        if (signal?.aborted) throw new DOMException("Device erase cancelled", "AbortError");
      },
    }, create);
    const canvas = created.find((candidate) => candidate === out);
    if (!canvas) return { ok: false, code: "failed" };
    await io.yieldControl();
    const src = await io.encodePng(canvas, signal);
    if (signal?.aborted) return { ok: false, code: "cancelled" };
    if (!src.startsWith("data:image/")) return { ok: false, code: "failed" };
    encoded = canvas;
    return { ok: true, src };
  } catch {
    return { ok: false, code: signal?.aborted ? "cancelled" : "failed" };
  } finally {
    // 돌려준 그림의 캔버스는 래스터 편집 표면 캐시가 이어서 그린다. 비우면 그림이 화면에서 사라진다.
    release(created.filter((candidate) => candidate !== encoded));
  }
}

export interface StudioFreeLayerAiEditOutput {
  readonly src: string;
  readonly provenance: StudioAiGeneratedAssetProvenance;
}

interface StudioFreeLayerAiCommonInput {
  readonly sourceDataUrl: string;
  readonly elementId: string;
  /** 서버가 받는 참조 한 변 상한(상태 응답 images.references.maxEdge). */
  readonly referenceMaxEdge: number;
  /** 서버가 알린 참조 생성 모델(상태 응답 images.references.model). 출처 기록에 쓴다. */
  readonly referenceModel?: string;
  readonly signal?: AbortSignal;
  readonly io?: StudioFreeLayerEditRuntimeIo;
}

// 오류 문구는 무료 엔진과 같은 키·한국어 기본 문구를 쓴다.
const invalidImages = <T>(): StudioAiResult<T> => ({
  ok: false,
  code: "invalid_input",
  error: aiErrorText("studio.aiError.media.repairImageOrMaskInvalid", "수리 이미지 또는 마스크가 올바르지 않아요."),
});
const cancelled = <T>(): StudioAiResult<T> => ({
  ok: false,
  code: "network_error",
  error: aiErrorText("studio.aiError.media.repairRequestCancelled", "수리 요청이 취소됐어요."),
});

/** AI로 지우기·채우기: 칠한 영역 주변 정사각형 2장과 프롬프트를 한 번 보낸다(하루 무료 장수 1장). */
export async function editStudioFreeLayerWithFreeImage(
  input: StudioFreeLayerAiCommonInput & {
    readonly mode: "remove" | "fill";
    readonly maskDataUrl: string;
    /** 채우기에 그릴 내용(사용자 원문). 지우기는 쓰지 않는다. */
    readonly prompt: string;
  },
): Promise<StudioAiResult<StudioFreeLayerAiEditOutput>> {
  const io = input.io ?? STUDIO_FREE_LAYER_EDIT_BROWSER_IO;
  const captured = captureStudioAiGeneratedAssetProvenance(studioFreeImageAiProviderContext(input.referenceModel), "edited");
  const prompt = input.prompt.normalize("NFKC").trim();
  if (input.mode === "fill" && !prompt) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.media.repairPromptRequired", "수리 지시를 입력해 주세요.") };
  }
  let maskDataUrl = input.maskDataUrl;
  if (input.mode === "remove") {
    const prepared = await prepareRemoveMask(maskDataUrl, io, STUDIO_FREE_LAYER_AI_REMOVE_MIN_DILATION_PX);
    if (prepared.kind === "unreadable") return invalidImages();
    // 빈 마스크는 엔진이 번역·요청 전에 "먼저 칠해 주세요"로 막는다.
    if (prepared.kind === "ok") maskDataUrl = prepared.dataUrl;
  }
  if (input.signal?.aborted) return cancelled();
  const result = await runStudioFreeImageMaskEdit({
    sourceImageDataUrl: input.sourceDataUrl,
    maskDataUrl,
    target: "background",
    recordPrompt: input.mode === "remove" ? STUDIO_FREE_LAYER_REMOVE_RECORD : prompt,
    instruction: input.mode === "remove" ? async () => "" : () => freeImageEnglishPrompt(prompt, input.signal),
    weights: featherStudioFreeRepairMask,
    parentCandidateId: input.elementId,
    referenceMaxEdge: input.referenceMaxEdge,
    imageProvenance: captured,
    composePrompt: input.mode === "remove" ? composeStudioFreeLayerRemovePrompt : composeStudioFreeLayerFillPrompt,
    ...(input.signal ? { signal: input.signal } : {}),
    io: io.repair,
  });
  if (!result.ok) return result;
  return {
    ok: true,
    data: { src: result.data.imageDataUrl, provenance: finalizeStudioAiGeneratedAssetProvenance(captured, { model: result.data.repair.model }) },
  };
}

/**
 * AI로 넓히기: 변마다 다른 여백으로 넓힌 사각형을 정사각형 캔버스에 두고 회색 여백만 이어 그린다(하루 무료 장수 1장).
 * 넓힌 크기가 상한을 넘으면 보내지 않는다.
 */
export async function expandStudioFreeLayerWithFreeImage(
  input: StudioFreeLayerAiCommonInput & { readonly padding: StudioFreeExtendPadding; readonly pixelLimit?: number },
): Promise<StudioAiResult<StudioFreeLayerAiEditOutput & { readonly width: number; readonly height: number }>> {
  const io = input.io ?? STUDIO_FREE_LAYER_EDIT_BROWSER_IO;
  const captured = captureStudioAiGeneratedAssetProvenance(studioFreeImageAiProviderContext(input.referenceModel), "edited");
  if (!input.sourceDataUrl.startsWith("data:image/")) return invalidImages();
  const source = await settle(() => io.repair.read(input.sourceDataUrl));
  if (input.signal?.aborted) return cancelled();
  if (!source) return invalidImages();
  const planned = layoutStudioFreeExtendForPadding(source.width, source.height, input.padding);
  const limit = input.pixelLimit ?? Number.POSITIVE_INFINITY;
  if (!planned.ok || planned.layout.side * planned.layout.side > limit) {
    return planned.ok || planned.reason === "too-large"
      ? { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.media.extendTooLarge", "컷 비율과 차이가 너무 커서 한 번에 넓힐 수 없어요. 컷을 덜 길쭉하게 바꿔 주세요.") }
      : invalidImages();
  }
  const { padding, side, outputBox } = planned.layout;
  const { canvas, mask } = buildStudioFreeExtendCanvas(source, {
    left: outputBox.x + padding.left,
    right: side - outputBox.x - outputBox.width + padding.right,
    top: outputBox.y + padding.top,
    bottom: side - outputBox.y - outputBox.height + padding.bottom,
  });
  const [canvasDataUrl, maskDataUrl] = await Promise.all([settle(() => io.repair.write(canvas)), settle(() => io.repair.write(mask))]);
  if (!canvasDataUrl || !maskDataUrl) return invalidImages();
  const result = await runStudioFreeImageMaskEdit({
    sourceImageDataUrl: canvasDataUrl,
    maskDataUrl,
    target: "outpaint",
    recordPrompt: STUDIO_FREE_LAYER_EXPAND_RECORD,
    instruction: async () => STUDIO_FREE_LAYER_EXPAND_RECORD,
    // 넓힌 사각형의 여백은 언제나 정사각형 전체를 칠하게 되어 섞기 창의 원점은 (0, 0)이다.
    weights: (windowMask, featherPx) => featherStudioFreeExtendMask(windowMask, featherPx, outputBox),
    parentCandidateId: input.elementId,
    referenceMaxEdge: input.referenceMaxEdge,
    imageProvenance: captured,
    outputBox,
    composePrompt: composeStudioFreeLayerExpandPrompt,
    ...(input.signal ? { signal: input.signal } : {}),
    io: io.repair,
  });
  if (!result.ok) return result;
  return {
    ok: true,
    data: {
      src: result.data.imageDataUrl,
      provenance: finalizeStudioAiGeneratedAssetProvenance(captured, { model: result.data.repair.model }),
      width: outputBox.width,
      height: outputBox.height,
    },
  };
}
