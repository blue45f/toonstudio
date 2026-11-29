/**
 * 개인 이미지 키가 없을 때의 AI 자동 채색 — 선화를 서버 무료 참조 편집(FLUX.2 klein)으로 채색하되, 원래 선은
 * 그대로 남긴다.
 *
 * 무료 이미지는 1024×1024 정사각형이라 선화를 흰 정사각형 가운데 두고(참조 상한 안의 JPEG) 보낸 뒤, 돌려받은
 * 결과에서 선화 자리만 잘라 원래 크기로 되돌린다. 모델이 선을 조금 옮겨 그려도 결과가 흐트러지지 않게, 원래 선화에서
 * 선만 골라(밝은 회색·종이결은 버리는 레벨 보정) 결과에 곱해 선을 원본 그대로 남긴다. 이미 채색된 그림을 다시
 * 채색하면 이전 색이 곱해져 검게 겹치므로, 보내기 전에 색이 있는 그림인지 확인해 그때는 선을 얹지 않고 모델 결과를
 * 그대로 쓴다(프롬프트도 다시 칠하기로 바꾼다). 투명 배경 선화는 흰 바탕으로 본다.
 *
 * 스튜디오 진입 그래프에 넣지 않으려고 호출부가 사용 시점에 import()로 불러온다. throw하지 않는다.
 * 요청은 한 번만 보낸다(하루 무료 장수 1장, 서비스 예산 2단위). 요청 전에 걸러지는 경우(크기·비율)는 쓰지 않는다.
 */
import { generateStudioServerFreeImage, STUDIO_SERVER_FREE_IMAGE_PROMPT_MAX_LENGTH } from "../studio-server-ai-client";

import { aiErrorText } from "./studio-ai-error-i18n";
import { freeImageEnglishPrompt } from "./studio-ai-free-image";

import type { StudioAiResult } from "./studio-ai-client";

/** 브라우저에서 한 번에 다룰 선화 픽셀 상한(무료 수리·확장과 같은 4096²). */
export const STUDIO_FREE_COLORIZE_MAX_PIXELS = 4096 * 4096;
/** 짧은 변 ÷ 긴 변 하한. 이보다 길쭉하면 정사각형 참조 안에서 그림이 너무 작아져 채색이 뭉개진다. */
export const STUDIO_FREE_COLORIZE_MIN_ASPECT = 1 / 4;
/** 참조는 공식 문서상 512²보다 작아야 해서 상한에서 8px 여유를 둔다(참조 준비 모듈과 같은 값). */
const REFERENCE_EDGE_MARGIN = 8;
const PNG_DATA_URL_PREFIX = "data:image/png;base64,";
/** 이 채도(0~1, 최대−최소 채널) 넘는 픽셀이 이 비율을 넘으면 이미 채색된 그림으로 본다. */
const COLORED_PIXEL_CHROMA = 0.12;
const COLORED_PIXEL_RATIO = 0.02;
/** 선 레벨: 밝기가 LINE_WHITE 이상이면 선이 아니고(종이·밝은 회색), LINE_BLACK 이하면 온전한 선이다. */
const LINE_WHITE = 0.85;
const LINE_BLACK = 0.2;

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

/**
 * 흰 바탕 위 RGBA(불투명)에서 색이 있는 그림인지 본다. 채도가 COLORED_PIXEL_CHROMA를 넘는 픽셀이
 * COLORED_PIXEL_RATIO보다 많으면 참이다(회색 선화·스크린톤은 거짓).
 */
export function isStudioFreeColorizeSourceColored(rgba: Uint8ClampedArray): boolean {
  const pixels = Math.floor(rgba.length / 4);
  if (pixels === 0) return false;
  let colored = 0;
  for (let offset = 0; offset < pixels * 4; offset += 4) {
    const red = rgba[offset]!;
    const green = rgba[offset + 1]!;
    const blue = rgba[offset + 2]!;
    if ((Math.max(red, green, blue) - Math.min(red, green, blue)) / 255 > COLORED_PIXEL_CHROMA) colored += 1;
  }
  return colored / pixels > COLORED_PIXEL_RATIO;
}

/**
 * 흰 바탕 위 선화 픽셀 하나에서 결과에 곱할 선 계수(0~1). 밝기 L이 LINE_WHITE 이상이면 1(그대로), LINE_BLACK
 * 이하면 L(원래 선의 어둡기 그대로), 그 사이는 선 세기를 0→1로 올리며 섞는다. 그래서 밝은 회색·종이결은 결과를
 * 어둡게 하지 않고, 선은 원래 어둡기로 남는다.
 */
export function studioFreeColorizeLineFactor(red: number, green: number, blue: number): number {
  const luminance = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
  const strength = Math.min(1, Math.max(0, (LINE_WHITE - luminance) / (LINE_WHITE - LINE_BLACK)));
  return 1 - strength * (1 - luminance);
}

/**
 * 결과 RGBA(제자리)에 같은 크기 선화 RGBA(흰 바탕 위)의 선 계수를 곱한다. 불투명도는 그대로 둔다.
 * 계수 배열을 따로 만들지 않아 4096² 선화에서도 메모리를 한 장 분량 덜 쓴다.
 */
export function overlayStudioFreeColorizeLines(result: Uint8ClampedArray, lines: Uint8ClampedArray): void {
  const length = Math.min(result.length, lines.length) - (Math.min(result.length, lines.length) % 4);
  for (let offset = 0; offset < length; offset += 4) {
    const factor = studioFreeColorizeLineFactor(lines[offset]!, lines[offset + 1]!, lines[offset + 2]!);
    if (factor === 1) continue;
    result[offset] = Math.round(result[offset]! * factor);
    result[offset + 1] = Math.round(result[offset + 1]! * factor);
    result[offset + 2] = Math.round(result[offset + 2]! * factor);
  }
}

/** 브라우저 캔버스에 기대는 입출력. 테스트는 바꿔 끼운다. 실패하면 null을 돌려주거나 던진다. */
export interface StudioFreeColorizeImageIo {
  /** 선화의 원래 크기와, 흰 바탕에서 본 색이 있는 그림인지. */
  readonly inspect: (dataUrl: string) => Promise<{ readonly width: number; readonly height: number; readonly colored: boolean } | null>;
  /** 흰 정사각형(edge×edge) 가운데에 placement대로 선화를 둔 JPEG base64. */
  readonly squareReference: (dataUrl: string, placement: StudioFreeColorizePlacement, edge: number) => Promise<string | null>;
  /**
   * 정사각형 결과에서 placement 자리를 잘라 선화 크기로 줄인 PNG data URL. lineOverlay면 원래 선화에서 고른 선을
   * 곱해 얹는다. 결과가 정사각형이 아니면 null.
   */
  readonly compose: (
    resultDataUrl: string,
    lineArtDataUrl: string,
    placement: StudioFreeColorizePlacement,
    lineOverlay: boolean,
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

/** 색 판별은 긴 변 512px로 줄인 사본으로 한다(전체 해상도를 훑지 않아도 비율은 같다). */
const INSPECT_EDGE = 512;

/** 기본 입출력: 브라우저 캔버스. data URL만 받으므로 캔버스가 다른 출처로 오염되지 않는다. */
export const STUDIO_FREE_COLORIZE_CANVAS_IO: StudioFreeColorizeImageIo = {
  async inspect(dataUrl) {
    const image = await loadImage(dataUrl);
    if (!image || image.naturalWidth < 1 || image.naturalHeight < 1) return null;
    const scale = Math.min(1, INSPECT_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const sample = readOnWhite(image, Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale)));
    if (!sample) return null;
    return { width: image.naturalWidth, height: image.naturalHeight, colored: isStudioFreeColorizeSourceColored(sample) };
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
  async compose(resultDataUrl, lineArtDataUrl, placement, lineOverlay) {
    const [result, lineArt] = await Promise.all([loadImage(resultDataUrl), lineOverlay ? loadImage(lineArtDataUrl) : null]);
    if (!result || (lineOverlay && !lineArt) || result.naturalWidth < 1 || result.naturalWidth !== result.naturalHeight) return null;
    const context = createContext(placement.width, placement.height);
    if (!context) return null;
    try {
      const scale = result.naturalWidth / placement.side;
      context.imageSmoothingQuality = "high";
      context.drawImage(
        result,
        placement.x * scale, placement.y * scale, placement.width * scale, placement.height * scale,
        0, 0, placement.width, placement.height,
      );
      if (lineArt) {
        const lines = readOnWhite(lineArt, placement.width, placement.height);
        if (!lines) return null;
        const colored = context.getImageData(0, 0, placement.width, placement.height);
        overlayStudioFreeColorizeLines(colored.data, lines);
        context.putImageData(colored, 0, 0);
      }
      return context.canvas.toDataURL("image/png");
    } finally {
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
  return lines(instruction.trim().slice(0, room).trim());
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
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.colorizeImageMissing", "채색할 이미지가 없습니다.") };
  }
  const io = opts.io ?? STUDIO_FREE_COLORIZE_CANVAS_IO;
  const cancelled = (): StudioAiResult<{ dataUrl: string }> => ({
    ok: false,
    code: "network_error",
    error: aiErrorText("studio.aiError.client.requestCancelled", "요청이 취소되었습니다."),
  });
  const inspected = await settle(() => io.inspect(lineArtSrc));
  if (opts.signal?.aborted) return cancelled();
  const placement = inspected ? planStudioFreeColorizePlacement(inspected.width, inspected.height) : null;
  if (!inspected || !placement) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.imageReadFailed", "이미지를 읽지 못했습니다.") };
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
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.client.imageReadFailed", "이미지를 읽지 못했습니다.") };
  }
  const englishInstruction = await freeImageEnglishPrompt(trimmed, opts.signal);
  if (opts.signal?.aborted) return cancelled();
  const generated = await generateStudioServerFreeImage(
    {
      prompt: composeStudioFreeColorizePrompt(englishInstruction, inspected.colored),
      references: [{ contentType: "image/jpeg", base64: reference }],
    },
    opts.signal,
  );
  if (!generated.ok) return generated;
  const dataUrl = await settle(() => io.compose(generated.data.dataUrl, lineArtSrc, placement, !inspected.colored));
  if (!dataUrl?.startsWith(PNG_DATA_URL_PREFIX) || dataUrl.length <= PNG_DATA_URL_PREFIX.length) {
    return { ok: false, code: "parse_error", error: aiErrorText("studio.aiError.client.colorizeResultUnreadable", "채색 결과를 읽지 못했어요. 다시 시도해 주세요.") };
  }
  return { ok: true, data: { dataUrl } };
}
