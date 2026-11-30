/**
 * 기기 안 만화 글자 인식의 원문 지우기 계획(순수·결정적, 캔버스 없음).
 *
 * - planStudioComicOcrErase: 글자 덩어리 하나를 어디서(crop) 어떻게(단색 / 내용 인식 채우기) 지울지와 그 마스크.
 * - studioComicOcrFillCrop: 내용 인식 채우기가 주변 픽셀을 보고 채우도록 글자 상자를 넓힌 잘라낼 영역.
 * - studioComicOcrSolidFillFor: 단색 계획의 채울 색을 지우기 캔버스 픽셀(원본 알파 그대로)에서 정한다(반투명
 *   말풍선의 알파를 지킨다).
 * - fillStudioComicOcrMask: 단색 채우기(마스크 픽셀을 한 색과 한 알파로).
 * - refineStudioComicOcrFreeTextMask: 말풍선 밖 글자의 사각형 마스크를 글자 잉크 주변으로 줄인다(그 안의 그림을
 *   지키도록). 잉크를 믿을 수 없으면 사각형 마스크를 그대로 쓴다.
 * - studioComicOcrMaskImageData: 마스크를 contentAwareFillPixelsAsync(studio-content-aware-fill.ts)가 받는 RGBA
 *   마스크(흰색, 알파 = 선택 강도)로 바꾼다.
 *
 * 런타임(studio-comic-ocr-runtime.ts)은 자연 크기 캔버스 하나에서 계획마다 crop 영역 픽셀을 꺼내(getImageData),
 * 단색이면 fillStudioComicOcrMask(픽셀, mask, studioComicOcrSolidFillFor(계획, 픽셀))로, 내용 인식이면
 * refineStudioComicOcrFreeTextMask로 다듬은 마스크로 contentAwareFillPixelsAsync(crop 픽셀,
 * studioComicOcrMaskImageData(mask, width, height))를 돌린 뒤 crop 위치에 다시 붙인다(putImageData). 내용 인식
 * 채우기는 crop 안의 픽셀만 보므로 그림 전체를 다시 계산하지 않는다. mask가 모두 0이면 지울 것이 없다.
 *
 * 좌표 규약: 자연 좌표 상자는 픽셀 경계 좌표다. 지울 영역은 상자와 겹치는 픽셀을 모두 넣고(바깥으로 내림·올림),
 * 말풍선 테두리를 지키는 안쪽 영역은 그 안에 온전히 들어가는 픽셀만 쓴다(안쪽으로 올림·내림).
 */
import { dilateStudioComicOcrMask, isStudioComicOcrTexturedBackground } from "./studio-comic-ocr-colors";
import { studioComicOcrInkSide } from "./studio-comic-ocr-layout";
import type { StudioComicOcrBlock, StudioComicOcrBox, StudioComicOcrRgb } from "./studio-comic-ocr-types";

/** 설계 §5.7 3단계의 팽창·여백 기준값. */
const ERASE = {
  bubbleDilateRatio: 0.08, // 말풍선 안 글자: 줄 높이 대비 팽창 r_b = clamp(round(0.08 · 줄 높이), 2, 8)
  bubbleDilateMin: 2,
  bubbleDilateMax: 8,
  freeDilateRatio: 0.18, // 말풍선 밖 글자: r_f = clamp(round(0.18 · 줄 높이), 4, 14)
  freeDilateMin: 4,
  freeDilateMax: 14,
  bubbleInsetMin: 4, // 말풍선 테두리 보호: 말풍선 상자를 max(4px, 짧은 변의 6%)만큼 안쪽으로 줄인다.
  bubbleInsetRatio: 0.06,
  fillCropMin: 32, // 내용 인식 채우기 영역: 상자를 max(32px, 상자 높이)만큼 넓힌다.
  fillAlphaBand: 16, // 반투명 단색 채우기: 알파 중앙값에서 이만큼 안의 마스크 픽셀로 색을 정한다.
} as const;

/** 말풍선 밖 글자 마스크 다듬기 기준(검토 실험 2026-11-30: 그림 픽셀 변경 4,206 → 238 등). */
const REFINE = {
  minInkShare: 0.03, // 글자 상자마다 잉크가 이 비율보다 적거나
  maxInkShare: 0.6, // 이 비율보다 많으면 잉크를 믿지 않고 사각형 마스크를 쓴다.
  minLineColumns: 0.25, // 인식한 줄마다 잉크가 있는 열이 이 비율보다 적어도 사각형 마스크를 쓴다.
} as const;

/** 지우는 방법: 말풍선 안 평평한 바탕은 단색, 질감 있는 바탕과 말풍선 밖 글자는 내용 인식 채우기. */
export type StudioComicOcrEraseMode = "solid" | "content-aware";

interface StudioComicOcrErasePlanBase {
  readonly blockId: string;
  /** 꺼낼 영역: 자연 좌표의 정수 상자(그림 안, 너비·높이 1 이상). */
  readonly crop: StudioComicOcrBox;
  /** crop의 너비·높이(px). */
  readonly width: number;
  readonly height: number;
  /** crop 크기(width × height, 행 우선) 마스크: 255 = 지움, 0 = 둠. */
  readonly mask: Uint8Array;
}

/** 단색으로 지우는 계획: fill은 덩어리 배경색(흰 바탕 위에서 잰 Otsu 다수 쪽 채널별 중앙값). */
export interface StudioComicOcrSolidErasePlan extends StudioComicOcrErasePlanBase {
  readonly mode: "solid";
  readonly fill: StudioComicOcrRgb;
}

/** 내용 인식 채우기로 지우는 계획(채울 색은 없다). */
export interface StudioComicOcrContentAwareErasePlan extends StudioComicOcrErasePlanBase {
  readonly mode: "content-aware";
  readonly fill?: undefined;
}

/** 글자 덩어리 하나의 지우기 계획. mode로 갈라 쓰면 단색일 때 fill이 반드시 있다. */
export type StudioComicOcrErasePlan = StudioComicOcrSolidErasePlan | StudioComicOcrContentAwareErasePlan;

/** 단색 채우기에 쓸 색과 알파(0~255). */
export interface StudioComicOcrSolidFill extends StudioComicOcrRgb {
  readonly a: number;
}

/** contentAwareFillPixelsAsync에 넘길 RGBA 마스크(StudioImageDataLike와 같은 모양). */
export interface StudioComicOcrMaskImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** 정수 픽셀 범위 [x1, x2) × [y1, y2). x2 <= x1 또는 y2 <= y1이면 비어 있다. */
interface PixelRect {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

function assertImageSize(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new RangeError("글자를 지울 그림 크기가 올바르지 않습니다.");
  }
}

function assertFiniteBox(box: StudioComicOcrBox): void {
  if (![box.x1, box.y1, box.x2, box.y2].every(Number.isFinite)) {
    throw new RangeError("글자를 지울 상자 좌표가 올바르지 않습니다.");
  }
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const isEmpty = (rect: PixelRect): boolean => rect.x2 <= rect.x1 || rect.y2 <= rect.y1;

/** 상자를 radius만큼 넓혔을 때 겹치는 픽셀(그림 안으로 자름). */
function dilatedPixels(box: StudioComicOcrBox, radius: number, width: number, height: number): PixelRect {
  return {
    x1: clamp(Math.floor(box.x1 - radius), 0, width),
    y1: clamp(Math.floor(box.y1 - radius), 0, height),
    x2: clamp(Math.ceil(box.x2 + radius), 0, width),
    y2: clamp(Math.ceil(box.y2 + radius), 0, height),
  };
}

/** 말풍선 상자를 max(4px, 짧은 변의 6%)만큼 줄인 안쪽에 온전히 들어가는 픽셀(그림 안으로 자름). */
function bubbleInteriorPixels(container: StudioComicOcrBox, width: number, height: number): PixelRect {
  const shorter = Math.min(container.x2 - container.x1, container.y2 - container.y1);
  const inset = Math.max(ERASE.bubbleInsetMin, ERASE.bubbleInsetRatio * shorter);
  return {
    x1: clamp(Math.ceil(container.x1 + inset), 0, width),
    y1: clamp(Math.ceil(container.y1 + inset), 0, height),
    x2: clamp(Math.floor(container.x2 - inset), 0, width),
    y2: clamp(Math.floor(container.y2 - inset), 0, height),
  };
}

function intersect(a: PixelRect, b: PixelRect): PixelRect {
  return { x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), x2: Math.min(a.x2, b.x2), y2: Math.min(a.y2, b.y2) };
}

/** 비어 있지 않은 범위들을 모두 덮는 범위. 하나도 없으면 null. */
function boundsOf(rects: readonly PixelRect[]): PixelRect | null {
  const filled = rects.filter((rect) => !isEmpty(rect));
  if (filled.length === 0) return null;
  return filled.reduce((acc, rect) => ({
    x1: Math.min(acc.x1, rect.x1),
    y1: Math.min(acc.y1, rect.y1),
    x2: Math.max(acc.x2, rect.x2),
    y2: Math.max(acc.y2, rect.y2),
  }));
}

/** 줄 높이(자연 px). 값이 없거나 올바르지 않으면 글자 상자 높이로 대신한다. */
function lineHeightOf(block: Pick<StudioComicOcrBlock, "lineHeight" | "textBox">): number {
  if (Number.isFinite(block.lineHeight) && block.lineHeight > 0) return block.lineHeight;
  return Math.max(0, block.textBox.y2 - block.textBox.y1);
}

function dilationRadius(lineHeight: number, ratio: number, min: number, max: number): number {
  return clamp(Math.round(ratio * lineHeight), min, max);
}

function normalizedRgb(rgb: StudioComicOcrRgb): StudioComicOcrRgb {
  const channels = [rgb.r, rgb.g, rgb.b];
  if (!channels.every(Number.isFinite)) throw new RangeError("채울 색이 올바르지 않습니다.");
  const [r, g, b] = channels.map((value) => clamp(Math.round(value), 0, 255));
  return { r, g, b };
}

/** 지울 픽셀이 없을 때 쓰는 1×1 영역(글자 상자 왼쪽 위를 그림 안으로 자른 자리). 마스크는 모두 0이 된다. */
function placeholderCrop(box: StudioComicOcrBox, width: number, height: number): PixelRect {
  const x = clamp(Math.floor(box.x1), 0, width - 1);
  const y = clamp(Math.floor(box.y1), 0, height - 1);
  return { x1: x, y1: y, x2: x + 1, y2: y + 1 };
}

function rasterize(rects: readonly PixelRect[], crop: PixelRect): Uint8Array {
  const width = crop.x2 - crop.x1;
  const mask = new Uint8Array(width * (crop.y2 - crop.y1));
  for (const rect of rects) {
    const area = intersect(rect, crop);
    if (isEmpty(area)) continue;
    for (let y = area.y1; y < area.y2; y += 1) {
      const row = (y - crop.y1) * width;
      mask.fill(255, row + area.x1 - crop.x1, row + area.x2 - crop.x1);
    }
  }
  return mask;
}

function planBase(blockId: string, crop: PixelRect, rects: readonly PixelRect[]): StudioComicOcrErasePlanBase {
  return { blockId, crop: { ...crop }, width: crop.x2 - crop.x1, height: crop.y2 - crop.y1, mask: rasterize(rects, crop) };
}

/**
 * 글자 덩어리 하나(자연 좌표)를 지울 계획을 세운다. imageWidth·imageHeight는 지울 그림의 자연 크기다.
 * - 말풍선 안 글자(bubble-text): 글자 상자들과 줄 상자들을 r_b = clamp(round(0.08 · 줄 높이), 2, 8)px만큼 넓히고,
 *   테두리를 지키려고 말풍선 상자를 max(4px, 짧은 변의 6%)만큼 줄인 안쪽으로 자른다. 바탕이 평평하면
 *   (isStudioComicOcrTexturedBackground가 거짓: 편차 12 이하, 잔무늬 8 이하, 기울기 4 이하) 단색(fill =
 *   colors.background)이고 crop은 마스크를 감싸는 최소 영역이다. 질감이 있으면(스크린톤·그라데이션·광택) 내용 인식
 *   채우기이고 crop은 studioComicOcrFillCrop(마스크 범위)를 말풍선 안쪽으로 자른 영역이다(채우기가 말풍선 안
 *   픽셀만 참고하게).
 * - 말풍선 밖 글자(free-text): 글자 상자들을 r_f = clamp(round(0.18 · 줄 높이), 4, 14)px만큼 넓혀 내용 인식
 *   채우기로 지우고, crop은 studioComicOcrFillCrop(글자 상자)다. 말풍선 상자가 없는 bubble-text도 이렇게 다룬다.
 * 줄 높이가 없거나 0 이하면 글자 상자 높이를 쓴다. 지울 픽셀이 없으면(그림 밖, 아주 작은 말풍선) 1×1 crop에 모두
 * 0인 마스크를 돌려준다. 그림 크기가 1 이상의 정수가 아니거나 상자 좌표가 유한하지 않으면 RangeError.
 */
export function planStudioComicOcrErase(
  block: StudioComicOcrBlock,
  imageWidth: number,
  imageHeight: number,
): StudioComicOcrErasePlan {
  assertImageSize(imageWidth, imageHeight);
  const textBoxes = block.textBoxes.length > 0 ? block.textBoxes : [block.textBox];
  const lineBoxes = block.lines.map((line) => line.box);
  [block.textBox, ...textBoxes, ...lineBoxes, ...(block.container ? [block.container] : [])].forEach(assertFiniteBox);
  const lineHeight = lineHeightOf(block);
  const placeholder = () => placeholderCrop(block.textBox, imageWidth, imageHeight);

  if (block.kind === "bubble-text" && block.container) {
    const radius = dilationRadius(lineHeight, ERASE.bubbleDilateRatio, ERASE.bubbleDilateMin, ERASE.bubbleDilateMax);
    const interior = bubbleInteriorPixels(block.container, imageWidth, imageHeight);
    const rects = [...textBoxes, ...lineBoxes]
      .map((box) => intersect(dilatedPixels(box, radius, imageWidth, imageHeight), interior))
      .filter((rect) => !isEmpty(rect));
    const bounds = boundsOf(rects);
    if (!isStudioComicOcrTexturedBackground(block.colors)) {
      return { ...planBase(block.id, bounds ?? placeholder(), rects), mode: "solid", fill: normalizedRgb(block.colors.background) };
    }
    const crop = bounds ? intersect(studioComicOcrFillCrop(bounds, imageWidth, imageHeight), interior) : placeholder();
    return { ...planBase(block.id, crop, rects), mode: "content-aware" };
  }

  const radius = dilationRadius(lineHeight, ERASE.freeDilateRatio, ERASE.freeDilateMin, ERASE.freeDilateMax);
  const rects = textBoxes
    .map((box) => dilatedPixels(box, radius, imageWidth, imageHeight))
    .filter((rect) => !isEmpty(rect));
  const fillCrop = studioComicOcrFillCrop(block.textBox, imageWidth, imageHeight);
  const crop = isEmpty(fillCrop) || rects.length === 0 ? placeholder() : fillCrop;
  return { ...planBase(block.id, crop, rects), mode: "content-aware" };
}

/**
 * 내용 인식 채우기용 잘라낼 영역: 상자를 사방으로 max(32px, 상자 높이)만큼 넓혀 그림 안으로 자른 정수 상자(바깥으로
 * 내림·올림). 상자가 그림과 전혀 겹치지 않으면 넓이가 0일 수 있다. 그림 크기가 1 이상의 정수가 아니거나 상자
 * 좌표가 유한하지 않으면 RangeError.
 */
export function studioComicOcrFillCrop(box: StudioComicOcrBox, imageWidth: number, imageHeight: number): StudioComicOcrBox {
  assertImageSize(imageWidth, imageHeight);
  assertFiniteBox(box);
  const margin = Math.max(ERASE.fillCropMin, box.y2 - box.y1);
  return dilatedPixels(box, margin, imageWidth, imageHeight);
}

/**
 * 단색 채우기: mask에서 0이 아닌 픽셀을 rgb와 alpha(기본 255, 둘 다 반올림해 0~255로 자름)로 바꾼다(rgba를 그
 * 자리에서 고친다). rgba는 mask와 같은 크기의 RGBA(행 우선)여야 한다. 길이가 맞지 않거나 값이 유한하지 않으면
 * RangeError.
 */
export function fillStudioComicOcrMask(
  rgba: Uint8ClampedArray | Uint8Array,
  mask: Uint8Array,
  rgb: StudioComicOcrRgb,
  alpha = 255,
): void {
  if (rgba.length !== mask.length * 4) {
    throw new RangeError("채울 픽셀 버퍼와 마스크의 크기가 맞지 않습니다.");
  }
  if (!Number.isFinite(alpha)) throw new RangeError("채울 알파가 올바르지 않습니다.");
  const { r, g, b } = normalizedRgb(rgb);
  const a = clamp(Math.round(alpha), 0, 255);
  for (let pixel = 0; pixel < mask.length; pixel += 1) {
    if (mask[pixel] === 0) continue;
    const offset = pixel * 4;
    rgba[offset] = r;
    rgba[offset + 1] = g;
    rgba[offset + 2] = b;
    rgba[offset + 3] = a;
  }
}

/** 값 목록의 가운데 값(짝수 개면 큰 쪽). 0~255 정수만 넣는다. */
function byteMedian(histogram: Uint32Array, count: number): number {
  const target = Math.floor(count / 2);
  let seen = 0;
  for (let value = 0; value < histogram.length; value += 1) {
    seen += histogram[value];
    if (seen > target) return value;
  }
  return 0;
}

/**
 * 단색 계획의 채울 색을 지우기 캔버스의 crop 픽셀(rgba, plan.width × plan.height, 원본 알파 그대로)에서 정한다.
 * - 마스크 픽셀 알파의 중앙값이 255면(불투명한 말풍선) 계획 색(plan.fill)을 알파 255로 쓴다(예전과 같다).
 * - 아니면(반투명·투명 말풍선 레이어) 그 알파에서 ±16 안의 마스크 픽셀(배경이 대부분이다)의 채널별 중앙값과
 *   그 알파를 쓴다. plan.fill은 흰 바탕 위에서 잰 색이라 알파 255로 칠하면 반투명 말풍선 안에 불투명한 사각형이 생긴다.
 * 마스크 픽셀이 없으면 plan.fill에 알파 255다. 길이가 맞지 않으면 RangeError.
 */
export function studioComicOcrSolidFillFor(
  plan: StudioComicOcrSolidErasePlan,
  rgba: Uint8ClampedArray | Uint8Array,
): StudioComicOcrSolidFill {
  if (rgba.length !== plan.mask.length * 4 || plan.mask.length !== plan.width * plan.height) {
    throw new RangeError("채울 픽셀 버퍼와 계획의 크기가 맞지 않습니다.");
  }
  const alphas = new Uint32Array(256);
  let count = 0;
  for (let pixel = 0; pixel < plan.mask.length; pixel += 1) {
    if (plan.mask[pixel] === 0) continue;
    alphas[rgba[pixel * 4 + 3]] += 1;
    count += 1;
  }
  const alpha = count === 0 ? 255 : byteMedian(alphas, count);
  if (alpha === 255) return { ...normalizedRgb(plan.fill), a: 255 };
  const channels = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let near = 0;
  for (let pixel = 0; pixel < plan.mask.length; pixel += 1) {
    const offset = pixel * 4;
    if (plan.mask[pixel] === 0 || Math.abs(rgba[offset + 3] - alpha) > ERASE.fillAlphaBand) continue;
    channels.forEach((histogram, channel) => {
      histogram[rgba[offset + channel]] += 1;
    });
    near += 1;
  }
  const [r, g, b] = channels.map((histogram) => byteMedian(histogram, near));
  return { r, g, b, a: alpha };
}

/** 자연 좌표 상자가 덮는 crop 안 정수 픽셀 범위(바깥으로 내림·올림). 겹치지 않으면 null. */
function cropRectOf(box: StudioComicOcrBox, crop: StudioComicOcrBox): PixelRect | null {
  const width = crop.x2 - crop.x1;
  const height = crop.y2 - crop.y1;
  const rect = {
    x1: clamp(Math.floor(box.x1) - crop.x1, 0, width),
    y1: clamp(Math.floor(box.y1) - crop.y1, 0, height),
    x2: clamp(Math.ceil(box.x2) - crop.x1, 0, width),
    y2: clamp(Math.ceil(box.y2) - crop.y1, 0, height),
  };
  return isEmpty(rect) ? null : rect;
}

/** RGBA를 흰 바탕에 합성한 휘도(Rec.601, 반올림). 읽기 단계가 흰 바탕 위에 그려 잉크를 판정한 것과 맞춘다. */
function lumaOverWhite(rgba: Uint8ClampedArray | Uint8Array, offset: number): number {
  const alpha = rgba[offset + 3] / 255;
  const over = (value: number) => value * alpha + 255 * (1 - alpha);
  return Math.round(0.299 * over(rgba[offset]) + 0.587 * over(rgba[offset + 1]) + 0.114 * over(rgba[offset + 2]));
}

const lumaOf = (rgb: StudioComicOcrRgb): number => 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;

/**
 * Otsu로 나눈 두 쪽 가운데 어느 쪽이 잉크인지 읽기 단계의 색 추정(colors.ink·background, 3px 여백을 둔 영역에서
 * 테두리 규칙까지 써서 정한 값)으로 고른다: 어두운 쪽·밝은 쪽 휘도 중앙값을 (잉크, 배경)에 짝지은 거리의 합이 작은
 * 쪽. 한쪽이 비었거나 두 짝이 같으면 null(상자 안 규칙을 쓴다). 바짝 자른 상자에서 굵은 글자가 70%를 넘으면 소수
 * 쪽 규칙이 바탕을 잉크로 고르기 때문이다.
 */
function inkIsDarkByColors(
  gray: Uint8ClampedArray,
  threshold: number,
  colors: StudioComicOcrBlock["colors"],
): boolean | null {
  const dark = new Uint32Array(256);
  const light = new Uint32Array(256);
  let darkCount = 0;
  for (const value of gray) {
    if (value <= threshold) {
      dark[value] += 1;
      darkCount += 1;
    } else {
      light[value] += 1;
    }
  }
  const lightCount = gray.length - darkCount;
  if (darkCount === 0 || lightCount === 0) return null;
  const darkMedian = byteMedian(dark, darkCount);
  const lightMedian = byteMedian(light, lightCount);
  const ink = lumaOf(colors.ink);
  const background = lumaOf(colors.background);
  const darkInk = Math.abs(darkMedian - ink) + Math.abs(lightMedian - background);
  const lightInk = Math.abs(lightMedian - ink) + Math.abs(darkMedian - background);
  return darkInk === lightInk ? null : darkInk < lightInk;
}

/**
 * 말풍선 밖 글자(말풍선 상자가 없는 bubble-text 포함)의 사각형 마스크를 글자 잉크 주변으로 줄인다. cropRgba는
 * plan.crop의 지우기 캔버스 픽셀(plan.width × plan.height RGBA, 원본 알파 그대로)이다.
 * 1. 글자 상자마다(crop 좌표) 흰 바탕에 합성한 휘도로 Otsu를 하고, 두 쪽 가운데 읽기 단계의 잉크색·배경색에 더
 *    가까운 짝으로 잉크 쪽을 고른다(색이 둘을 가르지 못하면 줄 나누기와 같은 소수 쪽·30%/60% 테두리 규칙).
 * 2. 어느 글자 상자의 잉크 비율이 3%보다 적거나 60%보다 많으면, 또는 인식한 줄 가운데 잉크가 있는 열이 25%보다
 *    적은 줄이 있으면 잉크를 믿지 않고 plan.mask를 그대로 돌려준다.
 * 3. 잉크를 r_f = clamp(round(0.18 · 줄 높이), 4, 14)px(체비쇼프)만큼 넓히고 plan.mask와 겹치는 픽셀만 255로 둔다.
 * 내용 인식 계획이 아니거나 말풍선 상자가 있는 bubble-text면 plan.mask를 그대로 돌려준다. 결과는 늘 plan.mask의
 * 부분집합이다. 길이가 맞지 않으면 RangeError.
 */
export function refineStudioComicOcrFreeTextMask(
  plan: StudioComicOcrErasePlan,
  block: Pick<StudioComicOcrBlock, "kind" | "container" | "textBox" | "textBoxes" | "lines" | "lineHeight" | "colors">,
  cropRgba: Uint8ClampedArray | Uint8Array,
): Uint8Array {
  if (cropRgba.length !== plan.width * plan.height * 4 || plan.mask.length !== plan.width * plan.height) {
    throw new RangeError("다듬을 마스크와 픽셀 버퍼의 크기가 맞지 않습니다.");
  }
  if (plan.mode !== "content-aware" || (block.kind === "bubble-text" && block.container)) return plan.mask;
  const { width, height } = plan;
  const ink = new Uint8Array(width * height);
  const boxes = block.textBoxes.length > 0 ? block.textBoxes : [block.textBox];
  for (const box of boxes) {
    const rect = cropRectOf(box, plan.crop);
    if (rect === null) continue;
    const boxWidth = rect.x2 - rect.x1;
    const boxHeight = rect.y2 - rect.y1;
    const gray = new Uint8ClampedArray(boxWidth * boxHeight);
    for (let y = 0; y < boxHeight; y += 1) {
      for (let x = 0; x < boxWidth; x += 1) gray[y * boxWidth + x] = lumaOverWhite(cropRgba, ((rect.y1 + y) * width + rect.x1 + x) * 4);
    }
    const side = studioComicOcrInkSide(gray, boxWidth, boxHeight);
    const { threshold } = side;
    const inkIsDark = inkIsDarkByColors(gray, threshold, block.colors) ?? side.inkIsDark;
    let count = 0;
    for (let index = 0; index < gray.length; index += 1) {
      if ((gray[index] <= threshold) !== inkIsDark) continue;
      ink[(rect.y1 + Math.floor(index / boxWidth)) * width + rect.x1 + (index % boxWidth)] = 1;
      count += 1;
    }
    const share = count / gray.length;
    if (!(share >= REFINE.minInkShare && share <= REFINE.maxInkShare)) return plan.mask;
  }
  for (const line of block.lines) {
    const rect = cropRectOf(line.box, plan.crop);
    if (rect === null) continue;
    let columns = 0;
    for (let x = rect.x1; x < rect.x2; x += 1) {
      for (let y = rect.y1; y < rect.y2; y += 1) {
        if (ink[y * width + x] === 1) {
          columns += 1;
          break;
        }
      }
    }
    if (columns / (rect.x2 - rect.x1) < REFINE.minLineColumns) return plan.mask;
  }
  const radius = dilationRadius(lineHeightOf(block), ERASE.freeDilateRatio, ERASE.freeDilateMin, ERASE.freeDilateMax);
  const near = dilateStudioComicOcrMask(ink, width, height, radius);
  const refined = new Uint8Array(plan.mask.length);
  for (let pixel = 0; pixel < refined.length; pixel += 1) {
    if (near[pixel] === 1 && plan.mask[pixel] !== 0) refined[pixel] = 255;
  }
  return refined;
}

/**
 * 마스크(width × height, 255 = 지움)를 contentAwareFillPixelsAsync가 받는 RGBA 마스크로 바꾼다: 색은 흰색,
 * 알파 = 마스크 값(알파 > 0인 픽셀을 채운다). 크기가 1 이상의 정수가 아니거나 길이가 맞지 않으면 RangeError.
 */
export function studioComicOcrMaskImageData(mask: Uint8Array, width: number, height: number): StudioComicOcrMaskImage {
  assertImageSize(width, height);
  if (mask.length !== width * height) {
    throw new RangeError("지우기 마스크 길이가 크기와 맞지 않습니다.");
  }
  const data = new Uint8ClampedArray(mask.length * 4).fill(255);
  for (let pixel = 0; pixel < mask.length; pixel += 1) data[pixel * 4 + 3] = mask[pixel];
  return { data, width, height };
}
