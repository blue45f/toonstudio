/**
 * 개인 이미지 키가 없을 때의 마스크 영역 수리 — 서버 무료 이미지 AI(FLUX.2 klein)로 칠한 영역만 다시 그린다.
 *
 * Workers AI 무료 할당에는 마스크를 받는 인페인팅 모델이 없다(SD 1.5 inpainting은 2026-11-20 종료됐고, 대체로
 * 제시된 klein 9B는 1024² 한 장에 하루 무료 할당의 약 14%를 쓴다). klein 4B는 참조 이미지를 받아 편집하므로
 * 칠한 영역을 가운데 둔 정사각형을 잘라 참조 0으로, 같은 정사각형에서 칠한 곳 밖을 어둡게 한 그림을 참조 1로
 * 보내 그 부분만 다시 그리게 한다. 결과는 칠한 영역 안쪽에만(가장자리에서 안쪽으로 몇 px만 부드럽게) 원본 위에
 * 섞는다. 칠하지 않은 픽셀은 원본과 정확히 같다. 참조가 하나든 둘이든 서비스 예산은 같다(klein 2단위).
 *
 * 스튜디오 진입 그래프에 넣지 않으려고 호출부가 사용 시점에 import()로 불러온다. throw하지 않고
 * StudioAiResult를 돌려준다. 다시 보내지 않으며(요청 1번 = 하루 무료 장수 1장), 실패하면 원본을 그대로 둔다.
 */
import {
  generateStudioServerFreeImage,
  STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH,
} from "../workspace/server-ai-client";

import {
  studioAiComicMaskFingerprint,
  type StudioAiComicRepairResult,
  type StudioAiComicRepairTarget,
} from "./studio-ai-comic-director-media";
import { aiErrorText } from "./studio-ai-error-i18n-t4t5";
import { freeImageEnglishPrompt } from "./studio-ai-free-image";
import { captureStudioAiGeneratedAssetProvenance } from "./studio-ai-generated-asset-model";
import { studioFreeImageAiProviderContext } from "./studio-ai-provenance-recorder";

import type { StudioAiResult } from "./studio-ai-client";

/** 원본 좌표의 사각형. */
export interface StudioFreeRepairBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 참조로 보낼 정사각형(원본 좌표). 이미지 밖으로 나간 부분은 흰색으로 채운다. */
export interface StudioFreeRepairCrop {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** RGBA 픽셀 묶음(색은 미리 곱하지 않은 값). */
export interface StudioFreeRepairRaster {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8ClampedArray;
}

/** 브라우저 캔버스에 기대는 입출력. 테스트는 픽셀 배열로 바꿔 끼운다. 실패하면 null을 돌려주거나 던진다. */
export interface StudioFreeRepairImageIo {
  /** data URL을 RGBA 픽셀로 읽는다. */
  readonly read: (dataUrl: string) => Promise<StudioFreeRepairRaster | null>;
  /**
   * 원본의 정사각형 영역을 흰 바탕 edge×edge JPEG로 만든 base64. focusMaskDataUrl을 주면 그 마스크에서 칠하지
   * 않은 곳을 어둡게 덮어 "여기만 고친다"는 위치 참조를 만든다.
   */
  readonly cropReference: (
    dataUrl: string,
    crop: StudioFreeRepairCrop,
    edge: number,
    focusMaskDataUrl?: string,
  ) => Promise<string | null>;
  /**
   * 수리 결과(정사각형)를 원본 좌표의 crop 자리에 늘여 그렸을 때 window 안쪽 RGBA 픽셀(window.width × window.height).
   * window가 crop보다 넓으면 crop 밖은 투명하게 비워 둔다(그 자리의 섞음 비율은 0이다). 결과가 정사각형이 아니면 null.
   */
  readonly placeEdited: (
    editedDataUrl: string,
    crop: StudioFreeRepairCrop,
    window: StudioFreeRepairBox,
  ) => Promise<Uint8ClampedArray | null>;
  /** RGBA 픽셀을 PNG data URL로 쓴다. */
  readonly write: (raster: StudioFreeRepairRaster) => string;
}

/** 마스크를 칠했다고 보는 덮임(흰색 밝기 × 불투명도) 하한. 레이어 분리와 같은 계산을 쓴다. */
const MASK_COVERAGE_THRESHOLD = 0.05;
/** 칠한 영역 주변으로 더 보내는 맥락(가장 긴 변의 비율). */
const CROP_CONTEXT_RATIO = 1.4;
/** 참조는 공식 문서상 512²보다 작아야 해서 상한에서 8px 여유를 둔다(참조 준비 모듈과 같은 값). */
const REFERENCE_EDGE_MARGIN = 8;
/** 브라우저에서 한 번에 다룰 원본 픽셀 상한(4096², 고급 채우기의 데스크톱 상한과 같다). */
export const STUDIO_FREE_REPAIR_MAX_PIXELS = 4096 * 4096;
/**
 * 가장자리 안쪽으로 섞음 비율을 0에서 1로 올리는 거리(px) 상한. 마스크 편집기의 가장 가는 붓(12px)의
 * 절반보다 작아야 가는 획 가운데도 수리 결과가 온전히(비율 1) 들어간다.
 */
export const STUDIO_FREE_REPAIR_MAX_FEATHER_PX = 5;
const SQRT2 = Math.SQRT2;
const PNG_DATA_URL_PREFIX = "data:image/png;base64,";

/** 0~1 덮임. 흰색으로 칠한 불투명 픽셀이 1이다. */
export function studioFreeRepairMaskCoverage(mask: Uint8ClampedArray, offset: number): number {
  const luminance = (mask[offset]! + mask[offset + 1]! + mask[offset + 2]!) / (3 * 255);
  const alpha = mask[offset + 3]! / 255;
  return Math.max(0, Math.min(1, luminance * alpha));
}

/** 칠한 픽셀을 모두 감싸는 사각형. 칠한 곳이 없으면 null. */
export function findStudioFreeRepairMaskBounds(mask: StudioFreeRepairRaster): StudioFreeRepairBox | null {
  const { width, height, pixels } = mask;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (studioFreeRepairMaskCoverage(pixels, (y * width + x) * 4) <= MASK_COVERAGE_THRESHOLD) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return maxX < 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 칠한 영역을 가운데 둔 정사각형. 맥락을 조금 더 넣되(가장 긴 변 × 1.4, 짧은 변의 1/4 이상) 원본 긴 변을 넘지
 * 않는다. 한 축으로 원본 안에 들어가면 그 축은 원본 안으로 밀어 넣고, 들어가지 않으면 가운데 두고 흰색으로 채운다.
 * 정사각형은 언제나 칠한 사각형 전체를 담는다.
 */
export function planStudioFreeRepairCrop(
  bounds: StudioFreeRepairBox,
  imageWidth: number,
  imageHeight: number,
): StudioFreeRepairCrop {
  const longest = Math.max(bounds.width, bounds.height);
  const minimum = Math.round(Math.min(imageWidth, imageHeight) / 4);
  const size = Math.min(
    Math.max(imageWidth, imageHeight),
    Math.max(longest, minimum, Math.round(longest * CROP_CONTEXT_RATIO)),
  );
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  const x = imageWidth >= size
    ? clamp(Math.round(centerX - size / 2), 0, imageWidth - size)
    : Math.round((imageWidth - size) / 2);
  const y = imageHeight >= size
    ? clamp(Math.round(centerY - size / 2), 0, imageHeight - size)
    : Math.round((imageHeight - size) / 2);
  return { x, y, size };
}

/**
 * 섞기를 할 사각형 = 정사각형을 padding만큼 넓혀 원본과 겹친 곳. 칠한 픽셀은 모두 정사각형 안에 있고, padding은
 * 가장자리 거리 계산에 필요한 칠하지 않은 이웃까지 담는다(칠한 영역이 정사각형 가장자리에 닿아도 이음매가 없다).
 */
export function studioFreeRepairWindow(
  crop: StudioFreeRepairCrop,
  imageWidth: number,
  imageHeight: number,
  padding = 0,
): StudioFreeRepairBox {
  const x = Math.max(0, crop.x - padding);
  const y = Math.max(0, crop.y - padding);
  return {
    x,
    y,
    width: Math.max(0, Math.min(imageWidth, crop.x + crop.size + padding) - x),
    height: Math.max(0, Math.min(imageHeight, crop.y + crop.size + padding) - y),
  };
}

/** raster에서 window 안쪽만 잘라 낸 새 raster. */
export function cutStudioFreeRepairRaster(raster: StudioFreeRepairRaster, window: StudioFreeRepairBox): StudioFreeRepairRaster {
  const pixels = new Uint8ClampedArray(window.width * window.height * 4);
  for (let row = 0; row < window.height; row += 1) {
    const start = ((window.y + row) * raster.width + window.x) * 4;
    pixels.set(raster.pixels.subarray(start, start + window.width * 4), row * window.width * 4);
  }
  return { width: window.width, height: window.height, pixels };
}

/** 가장자리를 안쪽으로 부드럽게 할 거리. 정사각형이 클수록 조금 넓히되 상한을 넘지 않는다. */
export function studioFreeRepairFeatherPx(crop: StudioFreeRepairCrop): number {
  return clamp(Math.round(crop.size * 0.012), 2, STUDIO_FREE_REPAIR_MAX_FEATHER_PX);
}

/**
 * 칠한 픽셀마다 가장 가까운 칠하지 않은 픽셀까지의 거리(두 번 훑는 체임퍼 근사, 대각선 √2). 그림 바깥은
 * 칠한 것으로 본다(바깥과 섞을 원본이 없으므로 그림 테두리에서 흐려지지 않는다).
 */
export function studioFreeRepairDistanceToUnpainted(painted: Uint8Array, width: number, height: number): Float32Array {
  const far = width + height;
  const distance = new Float32Array(width * height);
  for (let index = 0; index < distance.length; index += 1) distance[index] = painted[index] ? far : 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (!painted[index]) continue;
      let value = distance[index]!;
      if (x > 0) value = Math.min(value, distance[index - 1]! + 1);
      if (y > 0) {
        value = Math.min(value, distance[index - width]! + 1);
        if (x > 0) value = Math.min(value, distance[index - width - 1]! + SQRT2);
        if (x < width - 1) value = Math.min(value, distance[index - width + 1]! + SQRT2);
      }
      distance[index] = value;
    }
  }
  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const index = y * width + x;
      if (!painted[index]) continue;
      let value = distance[index]!;
      if (x < width - 1) value = Math.min(value, distance[index + 1]! + 1);
      if (y < height - 1) {
        value = Math.min(value, distance[index + width]! + 1);
        if (x < width - 1) value = Math.min(value, distance[index + width + 1]! + SQRT2);
        if (x > 0) value = Math.min(value, distance[index + width - 1]! + SQRT2);
      }
      distance[index] = value;
    }
  }
  return distance;
}

/**
 * 섞음 비율(0~1) = 칠한 덮임 × min(1, 칠하지 않은 곳까지의 거리 ÷ featherPx). 칠하지 않은 픽셀(덮임이 하한
 * 이하)은 언제나 0이라 원본이 그대로 남고, 칠한 영역은 가장자리에서 featherPx 안쪽부터 비율 1이 된다.
 */
export function featherStudioFreeRepairMask(mask: StudioFreeRepairRaster, featherPx: number): Float32Array {
  const { width, height, pixels } = mask;
  const weights = new Float32Array(width * height);
  const painted = new Uint8Array(width * height);
  for (let index = 0; index < weights.length; index += 1) {
    const coverage = studioFreeRepairMaskCoverage(pixels, index * 4);
    if (coverage <= MASK_COVERAGE_THRESHOLD) continue;
    weights[index] = coverage;
    painted[index] = 1;
  }
  const ramp = Math.max(0, featherPx);
  if (ramp <= 1) return weights;
  const distance = studioFreeRepairDistanceToUnpainted(painted, width, height);
  for (let index = 0; index < weights.length; index += 1) {
    if (painted[index]) weights[index] = weights[index]! * Math.min(1, distance[index]! / ramp);
  }
  return weights;
}

/**
 * 원본 위에 수리 결과를 섞음 비율만큼 섞는다(불투명도를 곱한 뒤 섞어 투명한 원본 가장자리가 어두워지지 않게 한다).
 * 비율이 0인 픽셀은 원본 값을 그대로 옮긴다.
 */
export function blendStudioFreeRepairPixels(
  source: Uint8ClampedArray,
  edited: Uint8ClampedArray,
  weights: Float32Array,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(source.length);
  for (let pixel = 0; pixel < weights.length; pixel += 1) {
    const offset = pixel * 4;
    const weight = weights[pixel]!;
    if (weight <= 0) {
      out[offset] = source[offset]!;
      out[offset + 1] = source[offset + 1]!;
      out[offset + 2] = source[offset + 2]!;
      out[offset + 3] = source[offset + 3]!;
      continue;
    }
    const sourceAlpha = (source[offset + 3]! / 255) * (1 - weight);
    const editedAlpha = (edited[offset + 3]! / 255) * weight;
    const alpha = sourceAlpha + editedAlpha;
    out[offset + 3] = Math.round(alpha * 255);
    for (let channel = 0; channel < 3; channel += 1) {
      out[offset + channel] = alpha > 0
        ? Math.round((source[offset + channel]! * sourceAlpha + edited[offset + channel]! * editedAlpha) / alpha)
        : 0;
    }
  }
  return out;
}

/**
 * 수리 대상별로 모델에 고치라고 할 부분(영어 프롬프트용). 영역 확장은 칠한 마스크로는 받지 않고, 회색 여백을 붙인
 * 캔버스로 부르는 컷 비율 확장(studio-ai-free-image-extend.ts)만 쓴다(프롬프트도 따로 쓴다).
 */
const REPAIR_TARGET_TEXT: Record<Exclude<StudioAiComicRepairTarget, "outpaint">, string> = {
  identity: "the character's identity (face, hairstyle and outfit)",
  face: "the face",
  expression: "the facial expression",
  hands: "the hands and fingers",
  anatomy: "the body anatomy and pose",
  costume: "the costume",
  prop: "the prop",
  background: "the background",
  lighting: "the lighting and colors",
  composition: "the composition",
  "text-artifact": "garbled text or lettering artifacts (remove them)",
};

/** 무료 마스크 수리로 고칠 수 있는 대상인지(그림 밖을 늘리는 영역 확장은 받지 않는다). */
export function isStudioFreeRepairTarget(
  target: StudioAiComicRepairTarget,
): target is Exclude<StudioAiComicRepairTarget, "outpaint"> {
  return target !== "outpaint";
}

function repairPromptLines(target: StudioAiComicRepairTarget, instruction: string): string {
  if (target === "outpaint") {
    // 컷 비율 확장: 원래 그림을 가운데 둔 정사각형 캔버스의 빈 회색을 이어 그린다(남는 곳은 돌려받은 뒤 버린다).
    return [
      "Image 0 is a finished webtoon panel in the middle of a larger square canvas; the rest of the canvas is flat gray and empty.",
      "Image 1 is the same canvas with the original panel darkened; it only shows which parts are empty.",
      "Return image 0 with every flat gray part filled by continuing the scene outward with matching perspective, lighting, colors and art style, without any darkening, borders, frames or gray left.",
      "Keep the original panel in the middle exactly the same: same framing, characters, art style, line work, colors and lighting.",
      "Do not add text, captions, logos or watermarks.",
      `Change: ${instruction}`,
    ].join("\n");
  }
  return [
    "Image 0 is a crop of a finished webtoon panel. Image 1 is the same crop with everything outside the area to change darkened; it only shows where to work.",
    "Redraw image 0 with one change inside the area that is not darkened in image 1, and return the full crop exactly like image 0, without any darkening.",
    "Keep the framing, composition, perspective, characters, art style, line work, colors and lighting of image 0 exactly the same outside that area.",
    "Do not add text, captions, logos or watermarks.",
    `Change: fix ${REPAIR_TARGET_TEXT[target]}: ${instruction}`,
  ].join("\n");
}

/**
 * 지시문을 받아 프롬프트 전체를 만드는 lines로 프롬프트를 만들되, 지시문은 전체가 서버 상한(2,000자) 안에 들도록
 * 자른다. 그래서 긴 지시도 앞에 둔 위치·유지 지시를 밀어내지 않는다.
 */
export function fitStudioFreeImagePrompt(lines: (instruction: string) => string, instruction: string): string {
  const room = Math.max(0, STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH - lines("").length);
  return lines(instruction.trim().slice(0, room).trim());
}

/**
 * 편집 프롬프트. 위치·유지 지시를 지시문보다 앞에 두고, 지시문은 전체가 서버 상한(2,000자) 안에 들도록 자른다.
 * 그래서 긴 지시도 유지 지시를 밀어내지 않는다(수리 결과를 칠한 자리에 맞춰 합성하려면 구도가 같아야 한다).
 */
export function composeStudioFreeRepairPrompt(target: StudioAiComicRepairTarget, instruction: string): string {
  return fitStudioFreeImagePrompt((text) => repairPromptLines(target, text), instruction);
}

function loadImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new globalThis.Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = dataUrl;
  });
}

function createCanvas(width: number, height: number): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return element.getContext("2d", { willReadFrequently: true });
}

/** 다 쓴 캔버스의 픽셀 저장소를 바로 놓아 준다. */
function release(context: CanvasRenderingContext2D | null): void {
  if (!context) return;
  context.canvas.width = 0;
  context.canvas.height = 0;
}

/** 기본 입출력: 브라우저 캔버스. data URL만 받으므로 캔버스가 다른 출처로 오염되지 않는다. */
export const STUDIO_FREE_REPAIR_CANVAS_IO: StudioFreeRepairImageIo = {
  async read(dataUrl) {
    const image = await loadImage(dataUrl);
    if (!image || image.naturalWidth < 1 || image.naturalHeight < 1) return null;
    if (image.naturalWidth * image.naturalHeight > STUDIO_FREE_REPAIR_MAX_PIXELS) return null;
    const context = createCanvas(image.naturalWidth, image.naturalHeight);
    if (!context) return null;
    try {
      context.drawImage(image, 0, 0);
      const data = context.getImageData(0, 0, image.naturalWidth, image.naturalHeight);
      return { width: data.width, height: data.height, pixels: data.data };
    } finally {
      release(context);
    }
  },
  async cropReference(dataUrl, crop, edge, focusMaskDataUrl) {
    const [image, focus] = await Promise.all([
      loadImage(dataUrl),
      focusMaskDataUrl ? loadImage(focusMaskDataUrl) : Promise.resolve(null),
    ]);
    if (!image || (focusMaskDataUrl && !focus)) return null;
    const context = createCanvas(edge, edge);
    const shade = focus ? createCanvas(edge, edge) : null;
    if (!context || (focus && !shade)) return null;
    try {
      const scale = edge / crop.size;
      const place = (target: CanvasRenderingContext2D, source: HTMLImageElement) =>
        target.drawImage(source, -crop.x * scale, -crop.y * scale, source.naturalWidth * scale, source.naturalHeight * scale);
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, edge, edge);
      place(context, image);
      if (focus && shade) {
        // 칠한 곳만 뚫린 반투명 검은 막을 덮어, 고칠 자리만 원래 밝기로 보이게 한다.
        shade.fillStyle = "rgba(0, 0, 0, 0.62)";
        shade.fillRect(0, 0, edge, edge);
        shade.globalCompositeOperation = "destination-out";
        place(shade, focus);
        context.drawImage(shade.canvas, 0, 0);
      }
      const jpeg = context.canvas.toDataURL("image/jpeg", 0.92);
      const prefix = "data:image/jpeg;base64,";
      return jpeg.startsWith(prefix) && jpeg.length > prefix.length ? jpeg.slice(prefix.length) : null;
    } finally {
      release(context);
      release(shade);
    }
  },
  async placeEdited(editedDataUrl, crop, window) {
    const image = await loadImage(editedDataUrl);
    // 서버는 1024×1024를 요청한다. 정사각형이 아니면 늘여서 엉뚱한 자리에 섞지 않고 실패로 돌린다.
    if (!image || image.naturalWidth < 1 || image.naturalWidth !== image.naturalHeight) return null;
    if (window.width < 1 || window.height < 1) return null;
    const context = createCanvas(window.width, window.height);
    if (!context) return null;
    try {
      context.imageSmoothingQuality = "high";
      context.drawImage(image, crop.x - window.x, crop.y - window.y, crop.size, crop.size);
      return context.getImageData(0, 0, window.width, window.height).data;
    } finally {
      release(context);
    }
  },
  write(raster) {
    const context = createCanvas(raster.width, raster.height);
    if (!context) return "";
    try {
      const data = context.createImageData(raster.width, raster.height);
      data.data.set(raster.pixels);
      context.putImageData(data, 0, 0);
      return context.canvas.toDataURL("image/png");
    } finally {
      release(context);
    }
  },
};

// 오류 문구는 키와 한국어 기본 문구를 그대로 적은 호출로 둬서, 사전 검사(T4+T5 생산자 파일)가 둘을 대조하게 한다.
const cancelled = <T>(): StudioAiResult<T> => ({
  ok: false,
  code: "network_error",
  error: aiErrorText("studio.aiError.media.repairRequestCancelled", "수리 요청이 취소됐어요."),
});
const invalidImages = <T>(): StudioAiResult<T> => ({
  ok: false,
  code: "invalid_input",
  error: aiErrorText("studio.aiError.media.repairImageOrMaskInvalid", "수리 이미지 또는 마스크가 올바르지 않아요."),
});
const unparseableResult = <T>(): StudioAiResult<T> => ({
  ok: false,
  code: "parse_error",
  error: aiErrorText("studio.aiError.media.repairResultUnparseable", "수리 결과를 해석하지 못했어요."),
});

async function settle<T>(work: () => Promise<T> | T): Promise<T | null> {
  try {
    return await work();
  } catch {
    return null;
  }
}

/** 같은 지시를 다시 쓸 때 무료 텍스트 AI를 또 부르지 않도록 이번 세션의 번역만 기억한다. */
const englishInstructionCache = new Map<string, string>();

async function englishInstruction(prompt: string, signal?: AbortSignal): Promise<string> {
  const cached = englishInstructionCache.get(prompt);
  if (cached) return cached;
  const english = await freeImageEnglishPrompt(prompt, signal);
  if (english !== prompt) {
    if (englishInstructionCache.size >= 32) englishInstructionCache.clear();
    englishInstructionCache.set(prompt, english);
  }
  return english;
}

/** 수리·컷 비율 확장이 함께 쓰는 실행부의 입력. */
export interface StudioFreeImageMaskEditInput {
  readonly sourceImageDataUrl: string;
  readonly maskDataUrl: string;
  readonly target: StudioAiComicRepairTarget;
  /** 수리 기록에 남길 사용자 지시(원문). */
  readonly recordPrompt: string;
  /** 모델에 보낼 영어 지시. 입력을 다 확인한 뒤에만 부른다(무료 텍스트 AI 번역을 헛되이 쓰지 않게). */
  readonly instruction: () => Promise<string>;
  /** 마스크 창(raster)과 가장자리 폭으로 섞음 비율을 만든다. 칠하지 않은 픽셀의 비율 0이 원본 보존을 정한다. */
  readonly weights: (mask: StudioFreeRepairRaster, featherPx: number) => Float32Array;
  readonly parentCandidateId: string;
  readonly referenceMaxEdge: number;
  readonly imageProvenance: StudioAiComicRepairResult["imageProvenance"];
  /** 결과로 돌려줄 사각형(원본 좌표). 없으면 원본 전체. 컷 비율 확장은 정사각형 캔버스에서 컷 비율 부분만 돌려받는다. */
  readonly outputBox?: StudioFreeRepairBox;
  /** 영어 지시를 받아 모델 프롬프트 전체를 만든다(지시는 서버 상한 안으로 자른다). 없으면 대상별 수리 프롬프트. */
  readonly composePrompt?: (instruction: string) => string;
  readonly signal?: AbortSignal;
  readonly io: StudioFreeRepairImageIo;
}

/**
 * 마스크로 고칠 곳을 받아 정사각형 참조 2장(원본·위치 안내)으로 klein 편집을 한 번 보내고, 결과를 마스크 비율대로
 * 원본에 섞는다. throw하지 않는다.
 */
export async function runStudioFreeImageMaskEdit(
  input: StudioFreeImageMaskEditInput,
): Promise<StudioAiResult<StudioAiComicRepairResult>> {
  const { io, target } = input;
  if (!input.sourceImageDataUrl.startsWith("data:image/") || !input.maskDataUrl.startsWith("data:image/")) {
    return invalidImages();
  }
  const [source, mask] = await Promise.all([
    settle(() => io.read(input.sourceImageDataUrl)),
    settle(() => io.read(input.maskDataUrl)),
  ]);
  if (input.signal?.aborted) return cancelled();
  if (
    !source || !mask || source.width !== mask.width || source.height !== mask.height
    || source.width * source.height > STUDIO_FREE_REPAIR_MAX_PIXELS
  ) {
    return invalidImages();
  }
  const box = input.outputBox;
  if (
    box && (box.x < 0 || box.y < 0 || box.width < 1 || box.height < 1
      || box.x + box.width > source.width || box.y + box.height > source.height)
  ) {
    return invalidImages();
  }
  const bounds = findStudioFreeRepairMaskBounds(mask);
  if (!bounds) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.media.repairMaskEmpty", "다시 그릴 영역을 먼저 칠해 주세요.") };
  }
  const crop = planStudioFreeRepairCrop(bounds, source.width, source.height);
  const edge = Math.max(16, Math.floor(input.referenceMaxEdge) - REFERENCE_EDGE_MARGIN);
  const [reference, focus] = await Promise.all([
    settle(() => io.cropReference(input.sourceImageDataUrl, crop, edge)),
    settle(() => io.cropReference(input.sourceImageDataUrl, crop, edge, input.maskDataUrl)),
  ]);
  if (input.signal?.aborted) return cancelled();
  if (!reference || !focus) return invalidImages();
  const instruction = await input.instruction();
  if (input.signal?.aborted) return cancelled();
  const generated = await generateStudioServerFreeImage(
    {
      prompt: input.composePrompt ? fitStudioFreeImagePrompt(input.composePrompt, instruction) : composeStudioFreeRepairPrompt(target, instruction),
      references: [
        { contentType: "image/jpeg", base64: reference },
        { contentType: "image/jpeg", base64: focus },
      ],
    },
    input.signal,
  );
  if (!generated.ok) return generated;
  const featherPx = studioFreeRepairFeatherPx(crop);
  const window = studioFreeRepairWindow(crop, source.width, source.height, Math.ceil(featherPx) + 1);
  const edited = await settle(() => io.placeEdited(generated.data.dataUrl, crop, window));
  if (!edited || edited.length !== window.width * window.height * 4) return unparseableResult();
  const weights = input.weights(cutStudioFreeRepairRaster(mask, window), featherPx);
  const blended = blendStudioFreeRepairPixels(cutStudioFreeRepairRaster(source, window).pixels, edited, weights);
  const pixels = new Uint8ClampedArray(source.pixels);
  for (let row = 0; row < window.height; row += 1) {
    pixels.set(
      blended.subarray(row * window.width * 4, (row + 1) * window.width * 4),
      ((window.y + row) * source.width + window.x) * 4,
    );
  }
  const full: StudioFreeRepairRaster = { width: source.width, height: source.height, pixels };
  const output = box ? cutStudioFreeRepairRaster(full, box) : full;
  const imageDataUrl = await settle(() => io.write(output));
  if (!imageDataUrl?.startsWith(PNG_DATA_URL_PREFIX) || imageDataUrl.length <= PNG_DATA_URL_PREFIX.length) {
    return { ok: false, code: "parse_error", error: aiErrorText("studio.aiError.media.repairResultImageMissing", "수리 결과 이미지가 없어요.") };
  }
  return {
    ok: true,
    data: {
      imageDataUrl,
      ...(input.imageProvenance ? { imageProvenance: input.imageProvenance } : {}),
      repair: {
        version: 1,
        target,
        parentCandidateId: input.parentCandidateId,
        maskFingerprint: studioAiComicMaskFingerprint(input.maskDataUrl),
        prompt: input.recordPrompt,
        provider: generated.data.provider,
        model: generated.data.model,
        createdAt: new Date().toISOString(),
      },
    },
  };
}

/**
 * 칠한 영역만 무료 이미지 AI로 다시 그린다. 요청은 한 번만 보낸다(하루 무료 장수 1장, 서비스 예산 2단위).
 * 결과는 원본과 같은 크기의 PNG이며 칠하지 않은 픽셀은 원본과 같다. 출처는 보내기 전에 확정한다.
 */
export async function repairStudioAiComicImageRegionWithFreeImage(input: {
  readonly sourceImageDataUrl: string;
  readonly maskDataUrl: string;
  readonly prompt: string;
  readonly target: StudioAiComicRepairTarget;
  readonly parentCandidateId: string;
  /** 서버가 받는 참조 한 변 상한(상태 응답 images.references.maxEdge). */
  readonly referenceMaxEdge: number;
  /** 서버가 알린 참조 생성 모델(상태 응답 images.references.model). 출처 기록에 쓴다. */
  readonly referenceModel?: string;
  readonly signal?: AbortSignal;
  readonly io?: StudioFreeRepairImageIo;
}): Promise<StudioAiResult<StudioAiComicRepairResult>> {
  const imageProvenance = captureStudioAiGeneratedAssetProvenance(
    studioFreeImageAiProviderContext(input.referenceModel),
    "generated",
  );
  const prompt = input.prompt.normalize("NFKC").trim();
  if (!prompt) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.media.repairPromptRequired", "수리 지시를 입력해 주세요.") };
  }
  if (!isStudioFreeRepairTarget(input.target)) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.media.repairUnavailable", "마스크 영역 수리를 사용할 수 없어요.") };
  }
  return runStudioFreeImageMaskEdit({
    sourceImageDataUrl: input.sourceImageDataUrl,
    maskDataUrl: input.maskDataUrl,
    target: input.target,
    recordPrompt: prompt,
    instruction: () => englishInstruction(prompt, input.signal),
    weights: featherStudioFreeRepairMask,
    parentCandidateId: input.parentCandidateId,
    referenceMaxEdge: input.referenceMaxEdge,
    imageProvenance,
    ...(input.signal ? { signal: input.signal } : {}),
    io: input.io ?? STUDIO_FREE_REPAIR_CANVAS_IO,
  });
}
