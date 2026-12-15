/**
 * 개인 이미지 키가 없을 때의 AI 자동 채색 — 선화를 서버 무료 참조 편집(FLUX.2 klein)으로 채색하되, 원래 선은
 * 그대로 남긴다.
 *
 * 무료 이미지는 1024×1024 정사각형이라 선화를 흰 정사각형 가운데 두고(참조 상한 안의 JPEG) 보낸 뒤, 돌려받은
 * 결과에서 선화 자리만 잘라 원래 크기로 되돌린다. 모델이 선을 조금 옮겨 그려도 결과가 흐트러지지 않게, 원래 선화에서
 * 선만 골라(종이 밝기에 가까운 종이결은 버리고, 선은 종이 대비 원래 어둡기 그대로) 결과에 곱해 선을 원본 그대로
 * 남긴다. 이미 칠한 그림(채색·어두운 톤 그림)을 다시 채색하면 이전 그림이 곱해져 검게 겹치므로, 보내기 전에 종이
 * 색에 맞춰 본 뒤 칠한 그림인지 확인해 그때는 선을 얹지 않고 모델 결과를 그대로 쓴다(프롬프트도 다시 칠하기로
 * 바꾼다). 누런 종이·색 선으로 그린 선화는 선화로 본다. 투명 배경 선화는 흰 바탕으로 본다.
 *
 * 스튜디오 진입 그래프에 넣지 않으려고 호출부가 사용 시점에 import()로 불러온다. throw하지 않는다.
 * 요청은 한 번만 보낸다(하루 무료 장수 1장, 서비스 예산 2단위). 요청 전에 걸러지는 경우(크기·비율)는 쓰지 않는다.
 */
import { generateStudioServerFreeImage, STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH } from "../workspace/server-ai-client";

import { aiErrorText } from "./studio-ai-error-i18n";
import { freeImageEnglishPrompt } from "./studio-ai-free-image";
import { fitReferencePalettePrompt, parseReferencePalettePrompt } from "./reference-palette/studio-reference-palette";

import type { StudioAiResult } from "./studio-ai-client";

/** 브라우저에서 한 번에 다룰 선화 픽셀 상한(무료 수리·확장과 같은 4096²). */
export const STUDIO_FREE_COLORIZE_MAX_PIXELS = 4096 * 4096;
/** 짧은 변 ÷ 긴 변 하한. 이보다 길쭉하면 정사각형 참조 안에서 그림이 너무 작아져 채색이 뭉개진다. */
export const STUDIO_FREE_COLORIZE_MIN_ASPECT = 1 / 4;
/** 참조는 공식 문서상 512²보다 작아야 해서 상한에서 8px 여유를 둔다(참조 준비 모듈과 같은 값). */
const REFERENCE_EDGE_MARGIN = 8;
const PNG_DATA_URL_PREFIX = "data:image/png;base64,";
/** 밝기가 이 값 이상인 픽셀이 표본의 절반 이상이면 그 픽셀들을 종이로 보고 종이 색에 맞춘다. */
const PAPER_CANDIDATE_LUMINANCE = 0.8;
const PAPER_CANDIDATE_RATIO = 0.5;
/** 종이 색에 맞춘 뒤 밝기 PAPER_LUMINANCE 이상을 종이로 센다. 종이가 PAINTED_MAX_PAPER_RATIO보다 적으면 칠한 그림이다. */
const PAPER_LUMINANCE = 0.85;
const PAINTED_MAX_PAPER_RATIO = 0.4;
/** 종이 색에 맞춘 채도(0~1, 최대−최소 채널)가 이 값을 넘는 3×3 면(선이 아닌 칠)이 이 비율을 넘으면 칠한 그림이다. */
const FILL_CHROMA = 0.12;
const PAINTED_MIN_FILL_RATIO = 0.02;
/** 선 계수: 종이 밝기보다 PAPER_GRAIN 안쪽으로만 어두우면 종이결로 보고 버리고, 거기서 LINE_KNEE만큼 넘어가며 선으로 섞는다. */
const PAPER_GRAIN = 0.04;
const LINE_KNEE = 0.08;
/** 선화의 종이 밝기는 밝기 분포의 이 백분위로 잡는다(선·톤보다 종이가 넓다). */
const PAPER_PERCENTILE = 0.9;

/** 선화를 정사각형 가운데 둔 자리(정사각형 한 변 = 선화의 긴 변). */
export interface StudioFreeColorizePlacement {
  readonly side: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** width×height 선화를 긴 변 크기 정사각형 가운데 둔 자리. */
export function planStudioFreeColorizePlacement(width: number, height: number): StudioFreeColorizePlacement | null {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) return null;
  const side = Math.max(width, height);
  return { side, x: Math.floor((side - width) / 2), y: Math.floor((side - height) / 2), width, height };
}

function luminanceOf(red: number, green: number, blue: number): number {
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
}

/** 히스토그램(값별 개수)에서 전체의 fraction 지점 값. */
function histogramQuantile(histogram: Uint32Array, total: number, fraction: number): number {
  const target = Math.max(1, Math.ceil(total * fraction));
  let seen = 0;
  for (let value = 0; value < histogram.length; value += 1) {
    seen += histogram[value]!;
    if (seen >= target) return value;
  }
  return histogram.length - 1;
}

/**
 * 흰 바탕 위 RGBA 표본의 종이 색. 밝은 픽셀(밝기 0.8 이상)이 절반 이상이면 그 픽셀들의 채널별 중앙값, 아니면 흰색.
 * 누런 종이 스캔이나 따뜻한 조명에서 찍은 선화를 흰 종이처럼 맞춰 보려고 쓴다.
 */
export function studioFreeColorizePaperColor(rgba: Uint8ClampedArray): readonly [number, number, number] {
  const pixels = Math.floor(rgba.length / 4);
  const histograms = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)] as const;
  let bright = 0;
  for (let offset = 0; offset < pixels * 4; offset += 4) {
    const red = rgba[offset]!;
    const green = rgba[offset + 1]!;
    const blue = rgba[offset + 2]!;
    if (luminanceOf(red, green, blue) < PAPER_CANDIDATE_LUMINANCE) continue;
    histograms[0][red] = (histograms[0][red] ?? 0) + 1;
    histograms[1][green] = (histograms[1][green] ?? 0) + 1;
    histograms[2][blue] = (histograms[2][blue] ?? 0) + 1;
    bright += 1;
  }
  if (pixels === 0 || bright < pixels * PAPER_CANDIDATE_RATIO) return [255, 255, 255];
  return [
    Math.max(1, histogramQuantile(histograms[0], bright, 0.5)),
    Math.max(1, histogramQuantile(histograms[1], bright, 0.5)),
    Math.max(1, histogramQuantile(histograms[2], bright, 0.5)),
  ];
}

/**
 * 흰 바탕 위 width×height RGBA 표본이 이미 칠한 그림(채색 그림·어두운 톤 그림)인지 본다. 종이 색에 맞춘 뒤
 * (1) 종이(밝기 0.85 이상)가 40%보다 적거나, (2) 채도 0.12를 넘는 픽셀이 주변 3×3까지 모두 그런 면(선이 아닌 칠)이
 * 2%를 넘으면 참이다. 그래서 누런 종이·갈색·남색 선으로 그린 선화와 회색 톤 선화는 거짓, 밤 장면·채도 낮은
 * 회상 장면 같은 어두운 그림과 채색 그림은 참이다.
 */
export function isStudioFreeColorizeSourcePainted(rgba: Uint8ClampedArray, width: number, height: number): boolean {
  const pixels = width * height;
  if (!Number.isSafeInteger(pixels) || pixels < 1 || rgba.length < pixels * 4) return false;
  const [paperRed, paperGreen, paperBlue] = studioFreeColorizePaperColor(rgba.subarray(0, pixels * 4));
  const chromatic = new Uint8Array(pixels);
  let paper = 0;
  for (let index = 0; index < pixels; index += 1) {
    const offset = index * 4;
    const red = Math.min(255, (rgba[offset]! * 255) / paperRed);
    const green = Math.min(255, (rgba[offset + 1]! * 255) / paperGreen);
    const blue = Math.min(255, (rgba[offset + 2]! * 255) / paperBlue);
    if (luminanceOf(red, green, blue) >= PAPER_LUMINANCE) paper += 1;
    if ((Math.max(red, green, blue) - Math.min(red, green, blue)) / 255 > FILL_CHROMA) chromatic[index] = 1;
  }
  if (paper / pixels < PAINTED_MAX_PAPER_RATIO) return true;
  let fills = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      let fill = true;
      for (let dy = -1; dy <= 1 && fill; dy += 1) {
        const row = (y + dy) * width + x;
        if (!chromatic[row - 1] || !chromatic[row] || !chromatic[row + 1]) fill = false;
      }
      if (fill) fills += 1;
    }
  }
  return fills / pixels > PAINTED_MIN_FILL_RATIO;
}

/** 흰 바탕 위 선화 RGBA의 종이 밝기(0~1): 밝기 분포의 90번째 백분위. */
export function studioFreeColorizePaperLuminance(lines: Uint8ClampedArray): number {
  const pixels = Math.floor(lines.length / 4);
  if (pixels === 0) return 1;
  const histogram = new Uint32Array(256);
  for (let offset = 0; offset < pixels * 4; offset += 4) {
    const bin = Math.round(luminanceOf(lines[offset]!, lines[offset + 1]!, lines[offset + 2]!) * 255);
    histogram[bin] = (histogram[bin] ?? 0) + 1;
  }
  return Math.max(0.5, histogramQuantile(histogram, pixels, PAPER_PERCENTILE) / 255);
}

/**
 * 흰 바탕 위 선화 픽셀 하나에서 결과에 곱할 선 계수(0~1). 종이 밝기보다 0.04 안쪽으로만 어두우면 1(종이결은 버린다),
 * 0.12 넘게 어두우면 종이 대비 원래 어둡기(L ÷ 종이 밝기) 그대로, 그 사이는 섞는다. 그래서 연필·안티에일리어싱 선도
 * 원래 어둡기로 돌아오고, 누런 종이 스캔의 종이는 결과를 물들이지 않는다.
 */
export function studioFreeColorizeLineFactor(red: number, green: number, blue: number, paperLuminance = 1): number {
  const luminance = luminanceOf(red, green, blue);
  const darkness = paperLuminance - luminance;
  if (darkness <= PAPER_GRAIN) return 1;
  const exact = Math.min(1, luminance / paperLuminance);
  if (darkness >= PAPER_GRAIN + LINE_KNEE) return exact;
  return 1 + ((darkness - PAPER_GRAIN) / LINE_KNEE) * (exact - 1);
}

/**
 * 결과 RGBA(제자리)에 같은 크기 선화 RGBA(흰 바탕 위)의 선 계수를 곱한다. 종이 밝기는 선화에서 한 번 잰다.
 * 불투명도는 그대로 두고, 계수 배열을 따로 만들지 않아 4096² 선화에서도 메모리를 한 장 분량 덜 쓴다.
 */
export function overlayStudioFreeColorizeLines(result: Uint8ClampedArray, lines: Uint8ClampedArray): void {
  const length = Math.min(result.length, lines.length) - (Math.min(result.length, lines.length) % 4);
  const paperLuminance = studioFreeColorizePaperLuminance(lines.subarray(0, length));
  for (let offset = 0; offset < length; offset += 4) {
    const factor = studioFreeColorizeLineFactor(lines[offset]!, lines[offset + 1]!, lines[offset + 2]!, paperLuminance);
    if (factor === 1) continue;
    result[offset] = Math.round(result[offset]! * factor);
    result[offset + 1] = Math.round(result[offset + 1]! * factor);
    result[offset + 2] = Math.round(result[offset + 2]! * factor);
  }
}

/**
 * 정사각형 결과(한 변 resultSide)에서 placement 자리를 결과 픽셀 경계로 안쪽 반올림한 사각형. 이 사각형만 1:1로
 * 떼어 늘리면 확대 필터가 여백 픽셀을 섞지 않는다(여백 색이 그림 가장자리에 번지지 않게).
 */
export function studioFreeColorizeResultCrop(
  placement: StudioFreeColorizePlacement,
  resultSide: number,
): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  const scale = resultSide / placement.side;
  const x = Math.max(0, Math.min(resultSide - 1, Math.ceil(placement.x * scale - 1e-9)));
  const y = Math.max(0, Math.min(resultSide - 1, Math.ceil(placement.y * scale - 1e-9)));
  const right = Math.max(x + 1, Math.min(resultSide, Math.floor((placement.x + placement.width) * scale + 1e-9)));
  const bottom = Math.max(y + 1, Math.min(resultSide, Math.floor((placement.y + placement.height) * scale + 1e-9)));
  return { x, y, width: right - x, height: bottom - y };
}

/** 브라우저 캔버스에 기대는 입출력. 테스트는 바꿔 끼운다. 실패하면 null을 돌려주거나 던진다. */
export interface StudioFreeColorizeImageIo {
  /** 선화의 원래 크기와, 흰 바탕에서 본 이미 칠한 그림인지. */
  readonly inspect: (dataUrl: string) => Promise<{ readonly width: number; readonly height: number; readonly painted: boolean } | null>;
  /** 흰 정사각형(edge×edge) 가운데에 placement대로 선화를 둔 JPEG base64. */
  readonly squareReference: (dataUrl: string, placement: StudioFreeColorizePlacement, edge: number) => Promise<string | null>;
  /**
   * 정사각형 결과에서 placement 자리를 잘라 선화 크기로 줄인 PNG data URL. lineOverlay면 원래 선화에서 고른 선을
   * 곱해 얹는다. 결과가 정사각형이 아니거나 그리는 중에 signal이 취소되면 null.
   */
  readonly compose: (
    resultDataUrl: string,
    lineArtDataUrl: string,
    placement: StudioFreeColorizePlacement,
    lineOverlay: boolean,
    signal?: AbortSignal,
  ) => Promise<string | null>;
}

function loadImage(source: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new globalThis.Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = source;
  });
}

function createContext(width: number, height: number): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d", { willReadFrequently: true });
}

function release(context: CanvasRenderingContext2D | null): void {
  if (!context) return;
  context.canvas.width = 0;
  context.canvas.height = 0;
}

/** 흰 바탕 위에 그림을 width×height로 그린 RGBA. */
function readOnWhite(image: HTMLImageElement, width: number, height: number): Uint8ClampedArray | null {
  const context = createContext(width, height);
  if (!context) return null;
  try {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  } finally {
    release(context);
  }
}

/** 칠한 그림 판별은 긴 변 512px로 줄인 사본으로 한다(전체 해상도를 훑지 않아도 비율은 같다). */
const INSPECT_EDGE = 512;

/** 기본 입출력: 브라우저 캔버스. data URL만 받으므로 캔버스가 다른 출처로 오염되지 않는다. */
export const STUDIO_FREE_COLORIZE_CANVAS_IO: StudioFreeColorizeImageIo = {
  async inspect(dataUrl) {
    const image = await loadImage(dataUrl);
    if (!image || image.naturalWidth < 1 || image.naturalHeight < 1) return null;
    const scale = Math.min(1, INSPECT_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const sampleWidth = Math.max(1, Math.round(image.naturalWidth * scale));
    const sampleHeight = Math.max(1, Math.round(image.naturalHeight * scale));
    const sample = readOnWhite(image, sampleWidth, sampleHeight);
    if (!sample) return null;
    return { width: image.naturalWidth, height: image.naturalHeight, painted: isStudioFreeColorizeSourcePainted(sample, sampleWidth, sampleHeight) };
  },
  async squareReference(dataUrl, placement, edge) {
    const image = await loadImage(dataUrl);
    if (!image) return null;
    const context = createContext(edge, edge);
    if (!context) return null;
    try {
      const scale = edge / placement.side;
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, edge, edge);
      context.drawImage(image, placement.x * scale, placement.y * scale, placement.width * scale, placement.height * scale);
      const jpeg = context.canvas.toDataURL("image/jpeg", 0.92);
      const prefix = "data:image/jpeg;base64,";
      return jpeg.startsWith(prefix) && jpeg.length > prefix.length ? jpeg.slice(prefix.length) : null;
    } finally {
      release(context);
    }
  },
  async compose(resultDataUrl, lineArtDataUrl, placement, lineOverlay, signal) {
    const [result, lineArt] = await Promise.all([loadImage(resultDataUrl), lineOverlay ? loadImage(lineArtDataUrl) : null]);
    if (signal?.aborted) return null;
    if (!result || (lineOverlay && !lineArt) || result.naturalWidth < 1 || result.naturalWidth !== result.naturalHeight) return null;
    // 결과 픽셀 경계 안쪽 사각형만 1:1로 떼어 낸 뒤 늘린다(확대 필터가 여백 색을 가장자리로 끌고 오지 않게).
    const crop = studioFreeColorizeResultCrop(placement, result.naturalWidth);
    const cropped = createContext(crop.width, crop.height);
    if (!cropped) return null;
    const context = createContext(placement.width, placement.height);
    if (!context) {
      release(cropped);
      return null;
    }
    try {
      cropped.drawImage(result, crop.x, crop.y, crop.width, crop.height, 0, 0, crop.width, crop.height);
      context.imageSmoothingQuality = "high";
      context.drawImage(cropped.canvas, 0, 0, placement.width, placement.height);
      release(cropped);
      if (lineArt) {
        const lines = readOnWhite(lineArt, placement.width, placement.height);
        if (!lines) return null;
        const colored = context.getImageData(0, 0, placement.width, placement.height);
        overlayStudioFreeColorizeLines(colored.data, lines);
        context.putImageData(colored, 0, 0);
      }
      if (signal?.aborted) return null;
      return context.canvas.toDataURL("image/png");
    } finally {
      release(cropped);
      release(context);
    }
  },
};

/**
 * 채색 프롬프트. 유지 지시를 앞에 두고 지시문은 서버 상한 안으로 자른다(긴 지시가 유지 지시를 밀어내지 않게).
 * recolor면 이미 채색된 그림을 다시 칠하는 문장으로 쓴다.
 */
export function composeStudioFreeColorizePrompt(instruction: string, recolor = false): string {
  const lines = (text: string) => [
    recolor
      ? "Image 0 is a colored webtoon panel, centered on a white square canvas."
      : "Image 0 is black-and-white line art of a webtoon panel, centered on a white square canvas.",
    recolor
      ? "Recolor the drawing with clean flat webtoon coloring and soft cel shading, replacing its current colors."
      : "Color the drawing with clean flat webtoon coloring and soft cel shading, filling colors inside the existing lines.",
    "Keep every line, shape, character, pose and the composition exactly as drawn, at the same position and size, and keep the white margins around the drawing white.",
    "Do not add text, captions, logos or watermarks.",
    `Coloring: ${text}`,
  ].join("\n");
  const room = Math.max(0, STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH - lines("").length);
  return lines(fitReferencePalettePrompt(instruction, room));
}

async function settle<T>(work: () => Promise<T> | T): Promise<T | null> {
  try {
    return await work();
  } catch {
    return null;
  }
}

/**
 * 선화를 무료 이미지 AI로 채색한다. 결과는 선화와 같은 크기의 PNG이며, 선화면 원래 선이 그대로 남는다.
 * 호출부(편집기 실행부)는 colorizeLineArt와 같은 모양으로 받는다.
 */
export async function colorizeLineArtWithFreeImage(
  lineArtSrc: string,
  prompt: string,
  opts: {
    readonly referenceMaxEdge: number;
    readonly signal?: AbortSignal;
    readonly io?: StudioFreeColorizeImageIo;
  },
): Promise<StudioAiResult<{ dataUrl: string }>> {
  const trimmed = prompt.normalize("NFKC").trim();
  if (!trimmed) return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.colorizePromptRequired", "채색 지시 프롬프트를 입력하세요.") };
  if (!lineArtSrc.startsWith("data:image/")) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.colorizeImageMissing", "채색할 이미지가 없어요.") };
  }
  const colorConditions = parseReferencePalettePrompt(trimmed);
  if (!colorConditions.ok) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.colorizeReferenceInvalid", "채색 지시의 색상 조건이 손상됐어요. 배색을 초기화하고 다시 적용해 주세요.") };
  }
  const io = opts.io ?? STUDIO_FREE_COLORIZE_CANVAS_IO;
  const cancelled = (): StudioAiResult<{ dataUrl: string }> => ({
    ok: false,
    code: "network_error",
    error: aiErrorText("studio.aiError.client.requestCancelled", "요청이 취소됐어요."),
  });
  const inspected = await settle(() => io.inspect(lineArtSrc));
  if (opts.signal?.aborted) return cancelled();
  const placement = inspected ? planStudioFreeColorizePlacement(inspected.width, inspected.height) : null;
  if (!inspected || !placement) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.imageReadFailed", "이미지를 읽지 못했어요.") };
  }
  // 요청 전에 거른다(하루 무료 장수를 쓰지 않는다).
  if (placement.width * placement.height > STUDIO_FREE_COLORIZE_MAX_PIXELS) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.colorizeImageTooLarge", "선화가 너무 커요. 4096×4096 픽셀 안으로 줄인 뒤 다시 채색해 주세요.") };
  }
  if (Math.min(placement.width, placement.height) / placement.side < STUDIO_FREE_COLORIZE_MIN_ASPECT) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.colorizeImageTooElongated", "아주 길쭉한 그림은 정사각형에 맞추면 너무 작아져 채색이 뭉개져요. 컷 하나씩 잘라 채색해 주세요.") };
  }
  const edge = Math.max(16, Math.floor(opts.referenceMaxEdge) - REFERENCE_EDGE_MARGIN);
  const reference = await settle(() => io.squareReference(lineArtSrc, placement, edge));
  if (opts.signal?.aborted) return cancelled();
  if (!reference) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.imageReadFailed", "이미지를 읽지 못했어요.") };
  }
  // 숫자 색상 조건은 번역·요약에 맡기지 않고 검증한 원문 그대로 전송한다.
  const englishBase = colorConditions.value.basePrompt
    ? await freeImageEnglishPrompt(colorConditions.value.basePrompt, opts.signal) : "";
  const englishInstruction = [englishBase, colorConditions.value.block].filter(Boolean).join("\n\n");
  if (opts.signal?.aborted) return cancelled();
  const generated = await generateStudioServerFreeImage(
    {
      prompt: composeStudioFreeColorizePrompt(englishInstruction, inspected.painted),
      references: [{ contentType: "image/jpeg", base64: reference }],
    },
    opts.signal,
  );
  if (!generated.ok) return generated;
  // 받은 뒤 취소됐으면 전체 크기 합성(메인 스레드)을 하지 않는다.
  if (opts.signal?.aborted) return cancelled();
  const dataUrl = await settle(() => io.compose(generated.data.dataUrl, lineArtSrc, placement, !inspected.painted, opts.signal));
  if (opts.signal?.aborted) return cancelled();
  if (!dataUrl?.startsWith(PNG_DATA_URL_PREFIX) || dataUrl.length <= PNG_DATA_URL_PREFIX.length) {
    return { ok: false, code: "parse_error", error: aiErrorText("studio.aiError.client.colorizeResultUnreadable", "채색 결과를 읽지 못했어요. 다시 시도해 주세요.") };
  }
  return { ok: true, data: { dataUrl } };
}
