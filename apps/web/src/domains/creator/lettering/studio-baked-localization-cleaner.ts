/**
 * 구워진 말풍선·효과음 자동 클리닝 및 편집 가능 말풍선 승격 엔진.
 *
 * - ONNX OCR 블록(`bubble-text`)은 `eraseStudioComicOcrBlocks`를 동적 import로 호출해 지운다.
 * - 서버 비전 OCR 블록 및 말풍선 밖 자유 글자/효과음(`free-text`)은 ROI를 잘라
 *   `extractSfxAlphaMask` + `reconstructCleanPlateBehindSfx`를 동적 import로 호출해 배경을 복원한다.
 * - 명시적 권리 확인(`rightsConfirmed === true`)이 없으면 fail-closed 오류를 던진다.
 * - 원본 그림은 바로 아래 숨김·잠금 레이어(`${id}-ocr-original`)로 보존하고, 1클릭 복원 함수를 제공한다.
 */
import {
  STUDIO_COMIC_OCR_LIMITS,
  type StudioComicOcrBlock,
  type StudioComicOcrBox,
  type StudioComicOcrRgb,
} from "../onnx-comic-ocr/studio-comic-ocr-types";
import type { StudioComicOcrNaturalSize } from "../onnx-comic-ocr/studio-comic-ocr-geometry";
import type { PageState } from "../project/page-state";
import type { BubbleEl, El, ImageEl } from "../studio-element-model";

import { createOcrImportBubbleElement, type OcrImportBubbleSource } from "./studio-dialogue-ocr-element";
import type { StudioDialogueOcrDraftSources } from "./studio-dialogue-ocr-commit-plan";
import { normalizeOcrText, ocrElementIdForDraft, type OcrImportDraft } from "./studio-dialogue-ocr-import";
import { inspectStudioDialogueOcrSource, studioDialogueOcrBackupId } from "./studio-dialogue-ocr-source";
import type { VisionOcrBlock } from "./studio-dialogue-vision-ocr";

const BACKUP_SUFFIX = "-ocr-original";
const DEFAULT_INK_RGB: StudioComicOcrRgb = Object.freeze({ r: 17, g: 17, b: 17 });
const DEFAULT_BG_RGB: StudioComicOcrRgb = Object.freeze({ r: 255, g: 255, b: 255 });

export interface RgbaImageBuffer {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface BakedOnnxOcrPageSource {
  readonly kind: "onnx";
  readonly sources: StudioDialogueOcrDraftSources;
  readonly drafts?: readonly OcrImportDraft[];
}

export interface BakedVisionOcrPageSource {
  readonly kind: "vision";
  readonly sourceElementId: string;
  readonly sourceSrc?: string;
  readonly blocks: readonly VisionOcrBlock[];
  readonly natural?: StudioComicOcrNaturalSize;
}

export type BakedPageOcrSource = BakedOnnxOcrPageSource | BakedVisionOcrPageSource;

export interface CleanBakedPagesInput {
  readonly pages: readonly PageState[];
  readonly ocrSourcesByPageId: Readonly<Record<string, BakedPageOcrSource | readonly BakedPageOcrSource[]>>;
  readonly rightsConfirmed: boolean;
  readonly preserveOriginalBackup?: boolean;
  readonly masterEditMode?: boolean;
  readonly backupLayerName?: string;
  readonly signal?: AbortSignal;
}

export interface BakedLocalizationCleanerDeps {
  readonly eraseOnnxBlocks?: (
    src: string,
    blocks: readonly StudioComicOcrBlock[],
    options?: { readonly signal?: AbortSignal },
  ) => Promise<{ readonly src: string; readonly width: number; readonly height: number }>;
  readonly decodeImageRgba?: (src: string, signal?: AbortSignal) => Promise<RgbaImageBuffer>;
  readonly encodeRgbaToPngDataUrl?: (panel: RgbaImageBuffer, signal?: AbortSignal) => Promise<string>;
}

export interface CleanedBakedPageSummary {
  readonly pageId: string;
  readonly sourceElementId: string;
  readonly lane: "onnx" | "vision-cleanplate" | "mixed";
  readonly cleanedBlockCount: number;
  readonly promotedBubbleIds: readonly string[];
  readonly backupCreated: boolean;
  readonly imageReplaced: boolean;
}

export interface BakedLocalizationCleaningIssue {
  readonly pageId: string;
  readonly sourceElementId: string;
  readonly error: string;
}

export interface CleanBakedPagesResult {
  readonly pages: readonly PageState[];
  readonly promotedBubbleCount: number;
  readonly cleanedImageCount: number;
  readonly summaries: readonly CleanedBakedPageSummary[];
  readonly issues: readonly BakedLocalizationCleaningIssue[];
}

export class BakedLocalizationCleanerError extends Error {
  readonly code: "rights_required" | "decode_failed" | "encode_failed" | "too_large";

  constructor(code: "rights_required" | "decode_failed" | "encode_failed" | "too_large", message: string) {
    super(message);
    this.name = "BakedLocalizationCleanerError";
    this.code = code;
  }
}

interface CleanplateRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function clampInt(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : Math.round(value);
}

function normalizeSourceList(
  entry: BakedPageOcrSource | readonly BakedPageOcrSource[] | undefined,
): readonly BakedPageOcrSource[] {
  if (!entry) return [];
  return Array.isArray(entry) ? entry : [entry as BakedPageOcrSource];
}

function loadBrowserImageElement(src: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    if (typeof Image === "undefined") {
      reject(new BakedLocalizationCleanerError("decode_failed", "이 환경에서는 이미지를 디코드할 수 없어요."));
      return;
    }
    const image = new Image();
    if (!src.startsWith("data:") && !src.startsWith("blob:")) image.crossOrigin = "anonymous";
    const onAbort = () => {
      cleanup();
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    const cleanup = () => {
      image.onload = null;
      image.onerror = null;
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    image.onload = () => {
      cleanup();
      resolve(image);
    };
    image.onerror = () => {
      cleanup();
      reject(new BakedLocalizationCleanerError("decode_failed", "이미지를 불러오지 못했어요."));
    };
    image.src = src;
  });
}

async function decodeBrowserImageToRgba(src: string, signal?: AbortSignal): Promise<RgbaImageBuffer> {
  const image = await loadBrowserImageElement(src, signal);
  signal?.throwIfAborted();
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new BakedLocalizationCleanerError("decode_failed", "이미지 크기를 읽지 못했어요.");
  }
  if (width * height > STUDIO_COMIC_OCR_LIMITS.eraseMaxPixels) {
    throw new BakedLocalizationCleanerError("too_large", "이미지 해상도가 클리닝 상한(4096×4096)을 넘었어요.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new BakedLocalizationCleanerError("decode_failed", "2D 캔버스 컨텍스트를 만들지 못했어요.");
    ctx.drawImage(image, 0, 0, width, height);
    const data = new Uint8ClampedArray(ctx.getImageData(0, 0, width, height).data);
    return { width, height, data };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function encodeBrowserRgbaToPngDataUrl(panel: RgbaImageBuffer, signal?: AbortSignal): Promise<string> {
  signal?.throwIfAborted();
  const canvas = document.createElement("canvas");
  canvas.width = panel.width;
  canvas.height = panel.height;
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new BakedLocalizationCleanerError("encode_failed", "PNG 인코딩 컨텍스트를 만들지 못했어요.");
    const imageData = ctx.createImageData(panel.width, panel.height);
    imageData.data.set(panel.data);
    ctx.putImageData(imageData, 0, 0);
    if (typeof canvas.toBlob === "function") {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      signal?.throwIfAborted();
      if (blob) {
        return await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => (typeof reader.result === "string"
            ? resolve(reader.result)
            : reject(new BakedLocalizationCleanerError("encode_failed", "PNG 데이터 URL 변환에 실패했어요.")));
          reader.onerror = () => reject(new BakedLocalizationCleanerError("encode_failed", "PNG 읽기에 실패했어요."));
          reader.readAsDataURL(blob);
        });
      }
    }
    return canvas.toDataURL("image/png");
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function estimateCutoutInkRgb(cutoutRgba: Uint8ClampedArray): StudioComicOcrRgb {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  for (let offset = 0; offset + 3 < cutoutRgba.length; offset += 4) {
    if ((cutoutRgba[offset + 3] ?? 0) < 64) continue;
    rSum += cutoutRgba[offset] ?? 0;
    gSum += cutoutRgba[offset + 1] ?? 0;
    bSum += cutoutRgba[offset + 2] ?? 0;
    count += 1;
  }
  if (count === 0) return DEFAULT_INK_RGB;
  return {
    r: Math.round(rSum / count),
    g: Math.round(gSum / count),
    b: Math.round(bSum / count),
  };
}

function clampNaturalRect(box: StudioComicOcrBox, imgW: number, imgH: number): CleanplateRect | null {
  const x1 = clampInt(Math.min(box.x1, box.x2), 0, imgW - 1);
  const y1 = clampInt(Math.min(box.y1, box.y2), 0, imgH - 1);
  const x2 = clampInt(Math.max(box.x1, box.x2), x1, imgW);
  const y2 = clampInt(Math.max(box.y1, box.y2), y1, imgH);
  const width = x2 - x1;
  const height = y2 - y1;
  return width >= 1 && height >= 1 ? { x: x1, y: y1, width, height } : null;
}

function normalizedVisionBoxToNaturalBox(
  box: NonNullable<VisionOcrBlock["box"]>,
  natural: StudioComicOcrNaturalSize,
): StudioComicOcrBox {
  const x1 = clampInt(box.x * natural.width, 0, Math.max(0, natural.width - 1));
  const y1 = clampInt(box.y * natural.height, 0, Math.max(0, natural.height - 1));
  const x2 = clampInt((box.x + box.width) * natural.width, x1 + 1, natural.width);
  const y2 = clampInt((box.y + box.height) * natural.height, y1 + 1, natural.height);
  return { x1, y1, x2, y2 };
}

async function cleanRoisWithCleanplateInpainter(
  src: string,
  boxes: readonly StudioComicOcrBox[],
  deps: BakedLocalizationCleanerDeps,
  signal?: AbortSignal,
): Promise<{
  readonly src: string;
  readonly natural: StudioComicOcrNaturalSize;
  readonly cleanedCount: number;
  readonly sampledColors: readonly { readonly ink: StudioComicOcrRgb; readonly background: StudioComicOcrRgb }[];
}> {
  signal?.throwIfAborted();
  const decoded = await (deps.decodeImageRgba ?? decodeBrowserImageToRgba)(src, signal);
  signal?.throwIfAborted();
  if (decoded.width * decoded.height > STUDIO_COMIC_OCR_LIMITS.eraseMaxPixels) {
    throw new BakedLocalizationCleanerError("too_large", "이미지 해상도가 클리닝 상한(4096×4096)을 넘었어요.");
  }
  const { extractSfxAlphaMask, reconstructCleanPlateBehindSfx } = await import(
    "../wasm64/multilingual-sfx-cleanplate/sfx-mask-and-cleanplate-inpainter"
  );
  signal?.throwIfAborted();

  const working = new Uint8ClampedArray(decoded.data);
  const sampledColors: { readonly ink: StudioComicOcrRgb; readonly background: StudioComicOcrRgb }[] = [];
  let cleanedCount = 0;

  for (const box of boxes) {
    signal?.throwIfAborted();
    const rect = clampNaturalRect(box, decoded.width, decoded.height);
    if (!rect) {
      sampledColors.push({ ink: DEFAULT_INK_RGB, background: DEFAULT_BG_RGB });
      continue;
    }
    const pad = clampInt(Math.max(rect.width, rect.height) * 0.15, 12, 24);
    const roiX = Math.max(0, rect.x - pad);
    const roiY = Math.max(0, rect.y - pad);
    const roiRight = Math.min(decoded.width, rect.x + rect.width + pad);
    const roiBottom = Math.min(decoded.height, rect.y + rect.height + pad);
    const roiW = Math.max(1, roiRight - roiX);
    const roiH = Math.max(1, roiBottom - roiY);

    const roiData = new Uint8ClampedArray(roiW * roiH * 4);
    for (let ly = 0; ly < roiH; ly += 1) {
      const srcOffset = ((roiY + ly) * decoded.width + roiX) * 4;
      roiData.set(working.subarray(srcOffset, srcOffset + roiW * 4), ly * roiW * 4);
    }

    const localRect: CleanplateRect = {
      x: rect.x - roiX,
      y: rect.y - roiY,
      width: Math.min(roiW - (rect.x - roiX), rect.width),
      height: Math.min(roiH - (rect.y - roiY), rect.height),
    };
    const roiPanel = { width: roiW, height: roiH, data: roiData };
    let mask = extractSfxAlphaMask(roiPanel, { regionRect: localRect, dilateRadiusPx: 2 });
    if (mask.maskedPixelCount === 0) {
      mask = extractSfxAlphaMask(roiPanel, {
        regionRect: localRect,
        contrastThreshold: 18,
        edgeMagnitudeThreshold: 32,
        dilateRadiusPx: 1,
      });
    }
    const bgRgb: StudioComicOcrRgb = {
      r: mask.estimatedBackgroundRgb[0],
      g: mask.estimatedBackgroundRgb[1],
      b: mask.estimatedBackgroundRgb[2],
    };
    sampledColors.push({ ink: estimateCutoutInkRgb(mask.sfxCutoutRgba), background: bgRgb });
    if (mask.maskedPixelCount === 0) continue;

    const restored = reconstructCleanPlateBehindSfx(roiPanel, mask, {
      contextPaddingPx: Math.min(14, pad),
      maxIterations: 120,
      enableLineContinuation: true,
      enableScreentonePatchMatch: true,
    });
    for (let ly = 0; ly < roiH; ly += 1) {
      const dstOffset = ((roiY + ly) * decoded.width + roiX) * 4;
      working.set(restored.restoredPanel.data.subarray(ly * roiW * 4, (ly + 1) * roiW * 4), dstOffset);
    }
    cleanedCount += 1;
  }

  const natural = { width: decoded.width, height: decoded.height };
  if (cleanedCount === 0) return { src, natural, cleanedCount: 0, sampledColors };
  const cleanedSrc = await (deps.encodeRgbaToPngDataUrl ?? encodeBrowserRgbaToPngDataUrl)(
    { width: decoded.width, height: decoded.height, data: working },
    signal,
  );
  return { src: cleanedSrc, natural, cleanedCount, sampledColors };
}

function createBackupImageLayer(original: ImageEl, backupName: string): ImageEl {
  const { livingInkReceipt: _livingInk, autoColorLayerPair: _autoColor, ...rest } = original;
  return {
    ...rest,
    id: studioDialogueOcrBackupId(original.id),
    name: backupName,
    hidden: true,
    locked: true,
  };
}

function buildVisionBubbleElement(input: {
  readonly elementId: string;
  readonly name: string;
  readonly block: VisionOcrBlock;
  readonly sourceText: string;
  readonly element: ImageEl;
  readonly natural: StudioComicOcrNaturalSize;
  readonly colors?: { readonly ink: StudioComicOcrRgb; readonly background: StudioComicOcrRgb };
  readonly fallbackIndex: number;
}): BubbleEl {
  const { block, sourceText, element, natural } = input;
  const fallbackPlacement = {
    x: element.x + 24,
    y: element.y + 24 + input.fallbackIndex * 84,
    width: Math.max(80, Math.min(240, element.width - 48)),
    height: 72,
    source: "stacked" as const,
  };
  if (!block.box) {
    const bubble = createOcrImportBubbleElement({
      id: input.elementId,
      name: input.name,
      draft: { sourceText, translation: sourceText, placement: fallbackPlacement },
    });
    return block.writingMode === "vertical-rl" ? { ...bubble, vertical: true } : bubble;
  }
  const textBox = normalizedVisionBoxToNaturalBox(block.box, natural);
  const lineCount = Math.max(1, sourceText.split("\n").length);
  const vertical = block.writingMode === "vertical-rl";
  const lineHeight = vertical
    ? Math.max(12, (textBox.x2 - textBox.x1) / lineCount)
    : Math.max(12, (textBox.y2 - textBox.y1) / lineCount);
  const source: OcrImportBubbleSource = {
    element,
    natural,
    block: {
      kind: block.kind ?? "bubble-text",
      textBox,
      ...(block.kind !== "free-text" ? { container: textBox } : {}),
      lineHeight,
      colors: {
        ink: input.colors?.ink ?? DEFAULT_INK_RGB,
        background: input.colors?.background ?? DEFAULT_BG_RGB,
        backgroundSpread: 0,
      },
    },
  };
  const bubble = createOcrImportBubbleElement({
    id: input.elementId,
    name: input.name,
    draft: { sourceText, translation: sourceText, placement: fallbackPlacement },
    source,
  });
  return vertical ? { ...bubble, vertical: true } : bubble;
}

/**
 * 구워진 PNG/JPG 페이지의 말풍선·효과음을 지우고, 감지된 텍스트를 편집 가능한 `BubbleEl`로 승격한다.
 * 명시적 권리 확인(`rightsConfirmed === true`)이 없으면 아무 작업도 하지 않고 즉시 오류를 던진다.
 */
export async function cleanBakedPagesAndPromoteOcrBubbles(
  input: CleanBakedPagesInput,
  deps: BakedLocalizationCleanerDeps = {},
): Promise<CleanBakedPagesResult> {
  if (input.rightsConfirmed !== true) {
    throw new BakedLocalizationCleanerError(
      "rights_required",
      "원본 이미지 편집 권리를 확인해야 구워진 말풍선·효과음을 지울 수 있어요.",
    );
  }
  input.signal?.throwIfAborted();

  const preserveBackup = input.preserveOriginalBackup ?? true;
  const masterEditMode = input.masterEditMode ?? false;
  const backupLayerName = input.backupLayerName ?? "클리닝 전 원본";

  let onnxEraseFn = deps.eraseOnnxBlocks;
  const ensureOnnxErase = async () => {
    if (!onnxEraseFn) {
      const runtime = await import("../onnx-comic-ocr/studio-comic-ocr-runtime");
      onnxEraseFn = runtime.eraseStudioComicOcrBlocks;
    }
    return onnxEraseFn;
  };

  const summaries: CleanedBakedPageSummary[] = [];
  const issues: BakedLocalizationCleaningIssue[] = [];
  let promotedBubbleCount = 0;
  let cleanedImageCount = 0;
  const nextPages: PageState[] = [];

  for (const page of input.pages) {
    input.signal?.throwIfAborted();
    const sourcesForPage = normalizeSourceList(input.ocrSourcesByPageId[page.id]);
    if (sourcesForPage.length === 0) {
      nextPages.push(page);
      continue;
    }

    const existingIds = new Set(page.elements.map((el) => el.id));
    const replacedSrcByImageId = new Map<string, string>();
    const promotedBubbles: BubbleEl[] = [];

    for (const source of sourcesForPage) {
      input.signal?.throwIfAborted();
      if (source.kind === "onnx") {
        const draftTextById = new Map((source.drafts ?? []).map((d) => [d.id, d.sourceText] as const));
        const grouped = new Map<
          string,
          {
            natural: StudioComicOcrNaturalSize;
            knownSrcs: ReadonlySet<string>[];
            items: { draftId: string; block: StudioComicOcrBlock; text: string }[];
          }
        >();
        for (const [draftId, entry] of source.sources) {
          if (entry.pageId !== page.id) continue;
          const text = normalizeOcrText(draftTextById.get(draftId) ?? entry.block.text);
          if (!text) continue;
          const group = grouped.get(entry.sourceElementId) ?? { natural: entry.natural, knownSrcs: [], items: [] };
          group.knownSrcs.push(entry.knownSrcs);
          group.items.push({ draftId, block: entry.block, text });
          grouped.set(entry.sourceElementId, group);
        }

        for (const [sourceElementId, group] of grouped) {
          const element = page.elements.find((el): el is ImageEl => el.id === sourceElementId && el.type === "image");
          const refusal = inspectStudioDialogueOcrSource(element, {
            purpose: "erase",
            keepBackup: preserveBackup,
            masterEditMode,
            groups: page.groups ?? [],
            natural: group.natural,
          });
          if (!element || refusal !== null) {
            issues.push({ pageId: page.id, sourceElementId, error: `이미지 클리닝을 건너뛰었어요(${refusal ?? "notImage"}).` });
            continue;
          }
          // OCR 출처에 기록된 이미지와 현재 요소의 src가 다르면 교체된 원고이므로 지우기와 대사 승격을 모두 막는다.
          if (!group.knownSrcs.every((known) => known.has(element.src))) {
            issues.push({
              pageId: page.id,
              sourceElementId,
              error: "원본 이미지가 OCR 이후 바뀌어 클리닝을 건너뛰었어요. 다시 OCR 인식을 실행해 주세요.",
            });
            continue;
          }

          let currentSrc = replacedSrcByImageId.get(sourceElementId) ?? element.src;
          const bubbleBlocks = group.items.filter((it) => it.block.kind === "bubble-text").map((it) => it.block);
          const freeTextBlocks = group.items.filter((it) => it.block.kind === "free-text").map((it) => it.block);
          let cleanedBlocks = 0;

          if (bubbleBlocks.length > 0) {
            const eraseOnnx = await ensureOnnxErase();
            const erased = await eraseOnnx(currentSrc, bubbleBlocks, { signal: input.signal });
            if (erased.src !== currentSrc) {
              currentSrc = erased.src;
              cleanedBlocks += bubbleBlocks.length;
            }
          }
          if (freeTextBlocks.length > 0) {
            const cleanplate = await cleanRoisWithCleanplateInpainter(
              currentSrc,
              freeTextBlocks.map((b) => b.textBox),
              deps,
              input.signal,
            );
            if (cleanplate.src !== currentSrc) {
              currentSrc = cleanplate.src;
              cleanedBlocks += cleanplate.cleanedCount;
            }
          }

          const imageReplaced = currentSrc !== element.src;
          if (imageReplaced) {
            replacedSrcByImageId.set(sourceElementId, currentSrc);
            cleanedImageCount += 1;
          }

          const promotedIds: string[] = [];
          group.items.forEach((item, index) => {
            const elementId = ocrElementIdForDraft(item.draftId);
            if (existingIds.has(elementId)) return;
            existingIds.add(elementId);
            const bubble = createOcrImportBubbleElement({
              id: elementId,
              name: `OCR 식자 ${index + 1}`,
              draft: {
                sourceText: item.text,
                translation: item.text,
                placement: { x: element.x, y: element.y, width: 160, height: 64, source: "ocr-box" },
              },
              source: { block: item.block, element, natural: group.natural },
            });
            promotedBubbles.push(bubble);
            promotedIds.push(bubble.id);
          });
          promotedBubbleCount += promotedIds.length;
          const lane = bubbleBlocks.length > 0 && freeTextBlocks.length > 0
            ? "mixed"
            : freeTextBlocks.length > 0
              ? "vision-cleanplate"
              : "onnx";
          summaries.push({
            pageId: page.id,
            sourceElementId,
            lane,
            cleanedBlockCount: cleanedBlocks,
            promotedBubbleIds: promotedIds,
            backupCreated: imageReplaced && preserveBackup && !existingIds.has(studioDialogueOcrBackupId(sourceElementId)),
            imageReplaced,
          });
        }
        continue;
      }

      // Vision OCR / 자유 글자 / 효과음 경로
      const sourceElementId = source.sourceElementId;
      const element = page.elements.find((el): el is ImageEl => el.id === sourceElementId && el.type === "image");
      const refusal = inspectStudioDialogueOcrSource(element, {
        purpose: "erase",
        keepBackup: preserveBackup,
        masterEditMode,
        groups: page.groups ?? [],
        ...(source.natural ? { natural: source.natural } : {}),
      });
      if (!element || refusal !== null) {
        issues.push({ pageId: page.id, sourceElementId, error: `이미지 클리닝을 건너뛰었어요(${refusal ?? "notImage"}).` });
        continue;
      }
      if (source.sourceSrc !== undefined && source.sourceSrc !== element.src) {
        issues.push({
          pageId: page.id,
          sourceElementId,
          error: "원본 이미지가 OCR 이후 바뀌어 클리닝을 건너뛰었어요. 다시 OCR 인식을 실행해 주세요.",
        });
        continue;
      }
      const validBlocks = source.blocks
        .map((block, index) => ({ block, index, text: normalizeOcrText(block.text) }))
        .filter((entry) => entry.text.length > 0);
      if (validBlocks.length === 0) continue;

      let currentSrc = replacedSrcByImageId.get(sourceElementId) ?? element.src;
      let resolvedNatural: StudioComicOcrNaturalSize = source.natural ?? {
        width: Math.max(1, Math.round(element.width)),
        height: Math.max(1, Math.round(element.height)),
      };
      const boxedEntries = validBlocks.filter((entry) => entry.block.box !== undefined);
      const colorByIndex = new Map<number, { readonly ink: StudioComicOcrRgb; readonly background: StudioComicOcrRgb }>();
      let cleanedBlocks = 0;

      if (boxedEntries.length > 0) {
        // 먼저 이미지를 디코드해 실제 자연 해상도를 맞춘 뒤 정규화 박스를 자연 픽셀 ROI로 변환한다.
        const decoded = await (deps.decodeImageRgba ?? decodeBrowserImageToRgba)(currentSrc, input.signal);
        resolvedNatural = { width: decoded.width, height: decoded.height };
        const naturalBoxes = boxedEntries.map((entry) => normalizedVisionBoxToNaturalBox(entry.block.box!, resolvedNatural));
        const cleanplate = await cleanRoisWithCleanplateInpainter(
          currentSrc,
          naturalBoxes,
          { ...deps, decodeImageRgba: async () => decoded },
          input.signal,
        );
        resolvedNatural = cleanplate.natural;
        if (cleanplate.src !== currentSrc) {
          currentSrc = cleanplate.src;
          cleanedBlocks = cleanplate.cleanedCount;
        }
        boxedEntries.forEach((entry, idx) => {
          const color = cleanplate.sampledColors[idx];
          if (color) colorByIndex.set(entry.index, color);
        });
      }

      const imageReplaced = currentSrc !== element.src;
      if (imageReplaced) {
        replacedSrcByImageId.set(sourceElementId, currentSrc);
        cleanedImageCount += 1;
      }

      const promotedIds: string[] = [];
      validBlocks.forEach((entry, order) => {
        const draftId = `${sourceElementId}-vision-${entry.index + 1}`;
        const elementId = ocrElementIdForDraft(draftId);
        if (existingIds.has(elementId)) return;
        existingIds.add(elementId);
        const bubble = buildVisionBubbleElement({
          elementId,
          name: `비전 식자 ${order + 1}`,
          block: entry.block,
          sourceText: entry.text,
          element,
          natural: resolvedNatural,
          colors: colorByIndex.get(entry.index),
          fallbackIndex: order,
        });
        promotedBubbles.push(bubble);
        promotedIds.push(bubble.id);
      });
      promotedBubbleCount += promotedIds.length;
      summaries.push({
        pageId: page.id,
        sourceElementId,
        lane: "vision-cleanplate",
        cleanedBlockCount: cleanedBlocks,
        promotedBubbleIds: promotedIds,
        backupCreated: imageReplaced && preserveBackup && !existingIds.has(studioDialogueOcrBackupId(sourceElementId)),
        imageReplaced,
      });
    }

    if (replacedSrcByImageId.size === 0 && promotedBubbles.length === 0) {
      nextPages.push(page);
      continue;
    }

    const pageExistingIds = new Set(page.elements.map((el) => el.id));
    const updatedElements: El[] = [];
    for (const el of page.elements) {
      const cleanedSrc = replacedSrcByImageId.get(el.id);
      if (cleanedSrc === undefined || el.type !== "image") {
        updatedElements.push(el);
        continue;
      }
      if (preserveBackup && !pageExistingIds.has(studioDialogueOcrBackupId(el.id))) {
        updatedElements.push(createBackupImageLayer(el, backupLayerName));
      }
      updatedElements.push({ ...el, src: cleanedSrc });
    }
    updatedElements.push(...promotedBubbles);
    nextPages.push({ ...page, elements: updatedElements });
  }

  return {
    pages: nextPages,
    promotedBubbleCount,
    cleanedImageCount,
    summaries,
    issues,
  };
}

/** 문서 안에 복원 가능한 `${id}-ocr-original` 원본 백업 레이어가 하나라도 있는지 확인한다. */
export function hasOriginalBakedBackups(pages: readonly PageState[]): boolean {
  return pages.some((page) => {
    const imageIds = new Set(page.elements.filter((el) => el.type === "image").map((el) => el.id));
    return page.elements.some(
      (el) => el.type === "image" && el.id.endsWith(BACKUP_SUFFIX) && imageIds.has(el.id.slice(0, -BACKUP_SUFFIX.length)),
    );
  });
}

function omitRecordKeys<V>(
  map: Record<string, V> | undefined,
  removedIds: ReadonlySet<string>,
): Record<string, V> | undefined {
  if (!map || removedIds.size === 0) return map;
  let mutated = false;
  const next: Record<string, V> = {};
  for (const [key, value] of Object.entries(map)) {
    if (removedIds.has(key)) {
      mutated = true;
      continue;
    }
    next[key] = value;
  }
  if (!mutated) return map;
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * 숨김·잠금 백업 레이어(`${id}-ocr-original`)에서 원본 `ImageEl.src`를 1클릭으로 되돌리고
 * 백업 레이어(및 기본값으로 승격된 OCR 식자 말풍선)를 깔끔히 정리한다(순수·불변).
 */
export function restoreOriginalBakedPages(
  pages: readonly PageState[],
  options: { readonly removePromotedBubbles?: boolean } = {},
): readonly PageState[] {
  const removePromoted = options.removePromotedBubbles ?? true;
  let changed = false;

  const restored = pages.map((page): PageState => {
    const backupByTargetId = new Map<string, ImageEl>();
    const imageIds = new Set(page.elements.filter((el) => el.type === "image").map((el) => el.id));
    for (const el of page.elements) {
      if (el.type !== "image" || !el.id.endsWith(BACKUP_SUFFIX)) continue;
      const targetId = el.id.slice(0, -BACKUP_SUFFIX.length);
      if (imageIds.has(targetId)) backupByTargetId.set(targetId, el);
    }
    if (backupByTargetId.size === 0) return page;

    changed = true;
    const backupIds = new Set([...backupByTargetId.values()].map((b) => b.id));
    const promotedPrefixes = [...backupByTargetId.keys()].map((id) => `ocr:${id}-`);
    const removedBubbleIds = new Set<string>();
    const elements: El[] = [];

    for (const el of page.elements) {
      if (backupIds.has(el.id)) continue;
      if (removePromoted && el.type === "bubble" && promotedPrefixes.some((prefix) => el.id.startsWith(prefix))) {
        removedBubbleIds.add(el.id);
        continue;
      }
      if (el.type === "image") {
        const backup = backupByTargetId.get(el.id);
        if (backup) {
          elements.push({ ...el, src: backup.src });
          continue;
        }
      }
      elements.push(el);
    }

    const dialogueI18n = omitRecordKeys(page.dialogueI18n, removedBubbleIds);
    const dialogueReview = omitRecordKeys(page.dialogueReview, removedBubbleIds);
    const { dialogueI18n: _prevI18n, dialogueReview: _prevReview, ...rest } = page;
    return {
      ...rest,
      elements,
      ...(dialogueI18n ? { dialogueI18n } : {}),
      ...(dialogueReview ? { dialogueReview } : {}),
    };
  });

  return changed ? restored : pages;
}
