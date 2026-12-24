import { generativeAiOffMessage, generativeAiOffSignal, isGenerativeAiOffError, isGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

import {
  dataUrlToBlob,
  isStudioAiConfigured,
  type StudioAiResult,
  type StudioAiSettings,
} from "./studio-ai-client";
import { studioImageFormatField, studioImageResponseDataUrl } from "./studio-ai-image-format";
import { aiErrorText } from "./studio-ai-error-i18n-t4t5";

import type {
  ScenarioImageLayerManifest,
  ScenarioImageQualityFinding,
  ScenarioImageQualityReport,
  ScenarioImageRepairRecord,
} from "../workspace/scenario-layout";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import type { StudioFreeRepairRaster } from "./studio-ai-free-image-repair";

export type StudioAiComicRepairTarget = ScenarioImageRepairRecord["target"];

export interface StudioAiComicRepairCapabilities {
  readonly available: boolean;
  readonly maskEdit: boolean;
  readonly outpaint: boolean;
  readonly reason: string | null;
}

export interface StudioAiComicRepairResult {
  readonly imageDataUrl: string;
  readonly repair: ScenarioImageRepairRecord;
  /** 수리 결과 픽셀의 생성 출처(게시 AI 고지용). 무료 경로는 보내기 전에 확정해 싣는다. */
  readonly imageProvenance?: StudioPublishAiProvenance;
}

function buildUrl(base: string, path: string): string {
  const normalizedBase = base.replace(/\/+$/u, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

function providerLabel(settings: StudioAiSettings): string {
  try {
    return new URL(settings.baseUrl).hostname.slice(0, 120) || "custom";
  } catch {
    return settings.baseUrl.slice(0, 120) || "custom";
  }
}

function imageFromResponse(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const data = (value as Record<string, unknown>).data;
  if (!Array.isArray(data) || data.length === 0) return null;
  const first = data[0];
  if (!first || typeof first !== "object") return null;
  const entry = first as Record<string, unknown>;
  if (typeof entry.b64_json === "string" && entry.b64_json.length > 0) {
    return studioImageResponseDataUrl(entry.b64_json);
  }
  return typeof entry.url === "string" && entry.url.length > 0 ? entry.url : null;
}

function responseError(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const error = (value as Record<string, unknown>).error;
  if (typeof error === "string") return error;
  if (error && typeof error === "object") {
    const message = (error as Record<string, unknown>).message;
    if (typeof message === "string") return message;
  }
  return null;
}

/** 마스크 data URL의 짧은 지문(FNV-1a). 수리 기록에 마스크 원본 대신 남긴다. */
export function studioAiComicMaskFingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** 마스크를 칠했다고 보는 덮임(흰색 밝기 × 불투명도) 하한. 무료 수리·레이어 분리와 같은 값이다. */
const MASK_COVERAGE_THRESHOLD = 0.05;
/** 브라우저에서 한 번에 다룰 픽셀 상한(무료 수리와 같은 4096²). */
const REPAIR_MAX_PIXELS = 4096 * 4096;
const PNG_DATA_URL_PREFIX = "data:image/png;base64,";

/** 개인 키 수리의 픽셀 입출력. 기본은 브라우저 캔버스이고 테스트는 픽셀 배열로 바꿔 끼운다. 실패하면 null을 돌려주거나 던진다. */
export interface StudioAiComicRepairImageIo {
  /** data URL을 RGBA 픽셀로 읽는다. size를 주면 그 크기로 늘여 그린 픽셀을 돌려준다. */
  readonly read: (
    dataUrl: string,
    size?: { readonly width: number; readonly height: number },
  ) => Promise<StudioFreeRepairRaster | null>;
  /** RGBA 픽셀을 PNG data URL로 쓴다. */
  readonly write: (raster: StudioFreeRepairRaster) => string;
}

/**
 * 마스크 편집기의 마스크(투명 바탕 위 불투명 흰색 = 고칠 곳)를 OpenAI 호환 Images Edits 마스크로 뒤집는다.
 * 그 계약은 완전히 투명한(alpha 0) 곳을 편집할 곳으로 보므로, 칠한 픽셀(덮임 > 0.05)은 투명하게, 칠하지 않은
 * 픽셀은 불투명한 검정으로 바꾼다. 덮임 계산은 무료 수리·레이어 분리와 같다.
 */
export function invertStudioAiComicEditMaskPixels(pixels: Uint8ClampedArray): Uint8ClampedArray {
  const inverted = new Uint8ClampedArray(pixels.length);
  for (let offset = 0; offset + 3 < pixels.length; offset += 4) {
    const luminance = ((pixels[offset] ?? 0) + (pixels[offset + 1] ?? 0) + (pixels[offset + 2] ?? 0)) / (3 * 255);
    const coverage = luminance * ((pixels[offset + 3] ?? 0) / 255);
    // 칠한 곳은 투명 검정(0)으로 두고, 칠하지 않은 곳만 불투명 검정으로 막는다.
    if (coverage <= MASK_COVERAGE_THRESHOLD) inverted[offset + 3] = 255;
  }
  return inverted;
}

/** 기본 입출력: 브라우저 캔버스. data URL만 읽으므로 캔버스가 다른 출처로 오염되지 않는다. */
const STUDIO_AI_COMIC_REPAIR_CANVAS_IO: StudioAiComicRepairImageIo = {
  async read(dataUrl, size) {
    const image = await decodeImage(dataUrl);
    try {
      const width = size?.width ?? image.width;
      const height = size?.height ?? image.height;
      if (width < 1 || height < 1 || width * height > REPAIR_MAX_PIXELS) return null;
      const element = canvas(width, height);
      try {
        const context = context2d(element);
        context.imageSmoothingQuality = "high";
        context.drawImage(image.source, 0, 0, width, height);
        return { width, height, pixels: context.getImageData(0, 0, width, height).data };
      } finally {
        element.width = 0;
        element.height = 0;
      }
    } finally {
      image.dispose();
    }
  },
  write(raster) {
    const element = canvas(raster.width, raster.height);
    try {
      const context = context2d(element);
      const data = context.createImageData(raster.width, raster.height);
      data.data.set(raster.pixels);
      context.putImageData(data, 0, 0);
      return element.toDataURL("image/png");
    } finally {
      element.width = 0;
      element.height = 0;
    }
  },
};

async function settle<T>(work: () => Promise<T> | T): Promise<T | null> {
  try {
    return await work();
  } catch {
    return null;
  }
}

export function inspectStudioAiComicRepairCapabilities(
  settings: StudioAiSettings | null | undefined,
): StudioAiComicRepairCapabilities {
  if (!settings || !isStudioAiConfigured(settings)) {
    return {
      available: false,
      maskEdit: false,
      outpaint: false,
      reason: aiErrorText("studio.aiError.media.apiNotConnected", "이미지 편집 API가 연결되지 않았어요."),
    };
  }
  if (!settings.imageEditPath.trim()) {
    return {
      available: false,
      maskEdit: false,
      outpaint: false,
      reason: aiErrorText("studio.aiError.media.editPathMissing", "현재 연결에 이미지 편집 경로가 없어요."),
    };
  }
  return {
    available: true,
    maskEdit: true,
    outpaint: true,
    reason: null,
  };
}

/**
 * Performs one explicit OpenAI-compatible Images Edits request. It never retries or silently falls
 * back to whole-panel generation because either behaviour could double-charge the creator or
 * discard approved pixels.
 *
 * 마스크 편집기는 칠한 곳을 불투명 흰색으로 남기지만 Images Edits는 투명한 곳을 편집하므로, 보내기 전에 극성을
 * 뒤집는다(invertStudioAiComicEditMaskPixels). gpt-image 계열은 마스크를 참고로만 써 칠하지 않은 픽셀도 바꿀 수
 * 있어, data URL 결과는 원본 크기로 맞춘 뒤 무료 수리와 같은 비율로 칠한 영역 안쪽에만 섞는다(칠하지 않은 픽셀은
 * 원본과 같다). 다른 출처 URL 결과는 픽셀을 읽을 수 없어 그대로 돌려준다.
 */
export async function repairStudioAiComicImageRegion(input: {
  readonly settings: StudioAiSettings;
  readonly sourceImageDataUrl: string;
  readonly maskDataUrl: string;
  readonly prompt: string;
  readonly target: StudioAiComicRepairTarget;
  readonly parentCandidateId: string;
  readonly signal?: AbortSignal;
  /** 마스크 뒤집기와 결과 합성에 쓰는 픽셀 입출력(기본: 브라우저 캔버스). */
  readonly io?: StudioAiComicRepairImageIo;
}): Promise<StudioAiResult<StudioAiComicRepairResult>> {
  const turnedOff = () => ({ ok: false, code: "http_error", error: generativeAiOffMessage() }) as const;
  if (!isGenerativeAiOn()) return turnedOff();
  const capabilities = inspectStudioAiComicRepairCapabilities(input.settings);
  if (!capabilities.maskEdit) {
    return {
      ok: false,
      code: "not_configured",
      error: capabilities.reason ?? aiErrorText("studio.aiError.media.repairUnavailable", "마스크 영역 수리를 사용할 수 없어요."),
    };
  }
  const prompt = input.prompt.normalize("NFKC").trim();
  if (!prompt) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.media.repairPromptRequired", "수리 지시를 입력해 주세요.") };
  }
  let source: Blob;
  let mask: Blob;
  try {
    source = dataUrlToBlob(input.sourceImageDataUrl);
    mask = dataUrlToBlob(input.maskDataUrl);
  } catch (error) {
    return {
      ok: false,
      code: "invalid_input",
      error: error instanceof Error ? error.message : aiErrorText("studio.aiError.media.repairImageOrMaskInvalid", "수리 이미지 또는 마스크가 올바르지 않아요."),
    };
  }
  if (!source.type.startsWith("image/") || !mask.type.startsWith("image/")) {
    return {
      ok: false,
      code: "invalid_input",
      error: aiErrorText("studio.aiError.media.repairMustBeImages", "수리 원본과 마스크는 이미지여야 해요."),
    };
  }

  const invalidImages = (): StudioAiResult<StudioAiComicRepairResult> => ({
    ok: false,
    code: "invalid_input",
    error: aiErrorText("studio.aiError.media.repairImageOrMaskInvalid", "수리 이미지 또는 마스크가 올바르지 않아요."),
  });
  const io = input.io ?? STUDIO_AI_COMIC_REPAIR_CANVAS_IO;
  const [sourcePixels, maskPixels] = await Promise.all([
    settle(() => io.read(input.sourceImageDataUrl)),
    settle(() => io.read(input.maskDataUrl)),
  ]);
  if (input.signal?.aborted) {
    return { ok: false, code: "network_error", error: aiErrorText("studio.aiError.media.repairRequestCancelled", "수리 요청이 취소됐어요.") };
  }
  if (
    !sourcePixels || !maskPixels || sourcePixels.width !== maskPixels.width || sourcePixels.height !== maskPixels.height
    || sourcePixels.pixels.length !== sourcePixels.width * sourcePixels.height * 4
    || maskPixels.pixels.length !== sourcePixels.pixels.length
  ) {
    return invalidImages();
  }
  // 무료 수리의 섞음 계산을 그대로 쓴다. 그 모듈이 이 파일을 불러오므로 정적 순환을 피해 사용 시점에 불러온다.
  const repairMath = await settle(() => import("./studio-ai-free-image-repair"));
  if (!repairMath) {
    return { ok: false, code: "network_error", error: aiErrorText("studio.aiError.media.repairRequestFailed", "수리 요청에 실패했어요.") };
  }
  const paintedBounds = repairMath.findStudioFreeRepairMaskBounds(maskPixels);
  if (!paintedBounds) {
    return { ok: false, code: "invalid_input", error: aiErrorText("studio.aiError.media.repairMaskEmpty", "다시 그릴 영역을 먼저 칠해 주세요.") };
  }
  const editMaskDataUrl = await settle(() => io.write({
    width: maskPixels.width,
    height: maskPixels.height,
    pixels: invertStudioAiComicEditMaskPixels(maskPixels.pixels),
  }));
  let editMask: Blob;
  try {
    if (!editMaskDataUrl?.startsWith(PNG_DATA_URL_PREFIX)) return invalidImages();
    editMask = dataUrlToBlob(editMaskDataUrl);
  } catch {
    return invalidImages();
  }

  const form = new FormData();
  form.append("model", input.settings.imageModel);
  form.append("image", source, "comic-director-source.png");
  form.append("mask", editMask, "comic-director-mask.png");
  form.append("prompt", prompt);
  const formatField = studioImageFormatField(input.settings);
  if (formatField) form.set(formatField[0], formatField[1]);

  let response: Response;
  try {
    response = await fetch(
      buildUrl(input.settings.baseUrl, input.settings.imageEditPath),
      {
        method: "POST",
        headers: { Authorization: `Bearer ${input.settings.apiKey}` },
        body: form,
        signal: generativeAiOffSignal(input.signal),
      },
    );
  } catch (error) {
    if (isGenerativeAiOffError(error)) return turnedOff();
    return {
      ok: false,
      code: "network_error",
      error:
        input.signal?.aborted
          ? aiErrorText("studio.aiError.media.repairRequestCancelled", "수리 요청이 취소됐어요.")
          : error instanceof Error
            ? error.message
            : aiErrorText("studio.aiError.media.repairRequestFailed", "수리 요청에 실패했어요."),
    };
  }

  let rawText: string;
  try {
    rawText = await response.text();
  } catch {
    return { ok: false, code: "parse_error", error: aiErrorText("studio.aiError.media.repairResultUnparseable", "수리 결과를 해석하지 못했어요.") };
  }
  let body: unknown = null;
  let parsedJson = false;
  try {
    body = rawText ? JSON.parse(rawText) : null;
    parsedJson = true;
  } catch {
    // Non-JSON response body (e.g. HTML 502 error page) keeps body=null and parsedJson=false.
  }
  if (!response.ok) {
    return {
      ok: false,
      code: "http_error",
      error: aiErrorText("studio.aiError.media.repairRequestFailedWithStatus", { status: response.status, message: responseError(body) ?? response.statusText }, "수리 요청이 실패했어요 (HTTP {status}): {message}"),
    };
  }
  if (!parsedJson) {
    return { ok: false, code: "parse_error", error: aiErrorText("studio.aiError.media.repairResultUnparseable", "수리 결과를 해석하지 못했어요.") };
  }
  const providerImage = imageFromResponse(body);
  if (!providerImage) {
    return { ok: false, code: "parse_error", error: aiErrorText("studio.aiError.media.repairResultImageMissing", "수리 결과 이미지가 없어요.") };
  }
  let imageDataUrl = providerImage;
  if (providerImage.startsWith("data:image/")) {
    const { width, height } = sourcePixels;
    const edited = await settle(() => io.read(providerImage, { width, height }));
    if (!edited || edited.width !== width || edited.height !== height || edited.pixels.length !== width * height * 4) {
      return { ok: false, code: "parse_error", error: aiErrorText("studio.aiError.media.repairResultUnparseable", "수리 결과를 해석하지 못했어요.") };
    }
    const crop = repairMath.planStudioFreeRepairCrop(paintedBounds, width, height);
    const featherPx = repairMath.studioFreeRepairFeatherPx(crop);
    const window = repairMath.studioFreeRepairWindow(crop, width, height, Math.ceil(featherPx) + 1);
    const blended = repairMath.blendStudioFreeRepairPixels(
      repairMath.cutStudioFreeRepairRaster(sourcePixels, window).pixels,
      repairMath.cutStudioFreeRepairRaster(edited, window).pixels,
      repairMath.featherStudioFreeRepairMask(repairMath.cutStudioFreeRepairRaster(maskPixels, window), featherPx),
    );
    const pixels = new Uint8ClampedArray(sourcePixels.pixels);
    for (let row = 0; row < window.height; row += 1) {
      pixels.set(
        blended.subarray(row * window.width * 4, (row + 1) * window.width * 4),
        ((window.y + row) * width + window.x) * 4,
      );
    }
    const composed = await settle(() => io.write({ width, height, pixels }));
    if (!composed?.startsWith(PNG_DATA_URL_PREFIX) || composed.length <= PNG_DATA_URL_PREFIX.length) {
      return { ok: false, code: "parse_error", error: aiErrorText("studio.aiError.media.repairResultImageMissing", "수리 결과 이미지가 없어요.") };
    }
    imageDataUrl = composed;
  }
  return {
    ok: true,
    data: {
      imageDataUrl,
      repair: {
        version: 1,
        target: input.target,
        parentCandidateId: input.parentCandidateId,
        maskFingerprint: studioAiComicMaskFingerprint(input.maskDataUrl),
        prompt,
        provider: providerLabel(input.settings),
        model: input.settings.imageModel,
        createdAt: new Date().toISOString(),
      },
    },
  };
}

interface DecodedImage {
  readonly width: number;
  readonly height: number;
  readonly source: CanvasImageSource;
  readonly dispose: () => void;
}

async function decodeImage(dataUrl: string): Promise<DecodedImage> {
  const blob = dataUrlToBlob(dataUrl);
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob);
    return {
      width: bitmap.width,
      height: bitmap.height,
      source: bitmap,
      dispose: () => bitmap.close(),
    };
  }
  if (typeof document === "undefined") throw new Error(aiErrorText("studio.aiError.media.analysisBrowserOnly", "이미지 분석은 브라우저에서만 사용할 수 있어요."));
  const objectUrl = URL.createObjectURL(blob);
  const image = new Image();
  image.decoding = "async";
  image.src = objectUrl;
  await image.decode();
  return {
    width: image.naturalWidth,
    height: image.naturalHeight,
    source: image,
    dispose: () => URL.revokeObjectURL(objectUrl),
  };
}

function canvas(width: number, height: number): HTMLCanvasElement {
  if (typeof document === "undefined") throw new Error(aiErrorText("studio.aiError.media.workBrowserOnly", "이 작업은 브라우저에서만 사용할 수 있어요."));
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return element;
}

function context2d(element: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = element.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error(aiErrorText("studio.aiError.media.context2dUnavailable", "2D 이미지 처리 컨텍스트를 만들지 못했어요."));
  return context;
}

/** Measures only observable pixels. Semantic identity, anatomy and story correctness stay unknown. */
export async function analyzeStudioAiComicCandidate(
  imageDataUrl: string,
): Promise<ScenarioImageQualityReport> {
  const decoded = await decodeImage(imageDataUrl);
  try {
    const scale = Math.min(1, 256 / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const surface = canvas(width, height);
    const context = context2d(surface);
    context.drawImage(decoded.source, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    let opaque = 0;
    let edgeOpaque = 0;
    let luminanceSum = 0;
    let luminanceSquared = 0;
    let nearBlack = 0;
    let nearWhite = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4;
        const alpha = pixels[offset + 3]! / 255;
        if (alpha > 0.05) opaque += 1;
        if (alpha > 0.5 && (x === 0 || y === 0 || x === width - 1 || y === height - 1)) {
          edgeOpaque += 1;
        }
        const luminance = (
          0.2126 * pixels[offset]!
          + 0.7152 * pixels[offset + 1]!
          + 0.0722 * pixels[offset + 2]!
        ) / 255;
        luminanceSum += luminance;
        luminanceSquared += luminance * luminance;
        if (luminance < 0.025) nearBlack += 1;
        if (luminance > 0.975) nearWhite += 1;
      }
    }
    const sampleCount = width * height;
    const meanLuminance = luminanceSum / sampleCount;
    const variance = Math.max(0, luminanceSquared / sampleCount - meanLuminance ** 2);
    const contrast = Math.sqrt(variance);
    const edgePixels = Math.max(1, width * 2 + height * 2 - 4);
    const opaqueCoverage = opaque / sampleCount;
    const edgeOccupancy = edgeOpaque / edgePixels;
    const findings: ScenarioImageQualityFinding[] = [];
    if (decoded.width < 768 || decoded.height < 768) {
      findings.push({
        id: "resolution",
        severity: "review",
        category: "resolution",
        message: aiErrorText("studio.aiError.media.findingResolution", { width: decoded.width, height: decoded.height }, "원본 크기는 {width}×{height}px예요. 최종 원고를 확대하기 전에 확인하세요."),
      });
    }
    if (opaqueCoverage < 0.9) {
      findings.push({
        id: "alpha",
        severity: "info",
        category: "alpha",
        message: aiErrorText("studio.aiError.media.findingAlpha", "투명 픽셀이 포함되어 있어요. 합성 순서와 배경을 확인하세요."),
      });
    }
    if (edgeOccupancy > 0.82) {
      findings.push({
        id: "edge-clipping",
        severity: "review",
        category: "edge-clipping",
        message: aiErrorText("studio.aiError.media.findingEdgeClipping", "불투명 피사체가 이미지 가장자리에 많이 닿아 있어 잘림을 확인해야 해요."),
      });
    }
    if (contrast < 0.09) {
      findings.push({
        id: "contrast",
        severity: "review",
        category: "contrast",
        message: aiErrorText("studio.aiError.media.findingContrast", "명암 대비가 낮아 작은 화면에서 인물과 배경이 합쳐 보일 수 있어요."),
      });
    }
    if (nearBlack / sampleCount > 0.35 || nearWhite / sampleCount > 0.35) {
      findings.push({
        id: "exposure",
        severity: "review",
        category: "exposure",
        message: aiErrorText("studio.aiError.media.findingExposure", "매우 어둡거나 밝은 픽셀 비중이 높아요. 디테일 손실을 확인하세요."),
      });
    }
    findings.push({
      id: "semantic-unknown",
      severity: "info",
      category: "semantic-unknown",
      message: aiErrorText("studio.aiError.media.findingSemanticUnknown", "캐릭터 정체성, 손, 해부 구조, 이야기 정확성은 자동 픽셀 검사로 확정하지 않아요."),
    });
    return {
      version: 1,
      width: decoded.width,
      height: decoded.height,
      pixelCount: decoded.width * decoded.height,
      opaqueCoverage,
      edgeOccupancy,
      meanLuminance,
      contrast,
      confidence: "measured",
      findings,
      analyzedAt: new Date().toISOString(),
    };
  } finally {
    decoded.dispose();
  }
}

function writeLayerPixels(
  source: Uint8ClampedArray,
  mask: Uint8ClampedArray,
  foreground: Uint8ClampedArray,
  background: Uint8ClampedArray,
): void {
  for (let offset = 0; offset < source.length; offset += 4) {
    const maskLuminance = (
      mask[offset]! + mask[offset + 1]! + mask[offset + 2]!
    ) / (3 * 255);
    const maskAlpha = mask[offset + 3]! / 255;
    const coverage = Math.max(0, Math.min(1, maskLuminance * maskAlpha));
    foreground[offset] = source[offset]!;
    foreground[offset + 1] = source[offset + 1]!;
    foreground[offset + 2] = source[offset + 2]!;
    foreground[offset + 3] = Math.round(source[offset + 3]! * coverage);
    background[offset] = source[offset]!;
    background[offset + 1] = source[offset + 1]!;
    background[offset + 2] = source[offset + 2]!;
    background[offset + 3] = Math.round(source[offset + 3]! * (1 - coverage));
  }
}

/** Creates real foreground/background PNG layers from an explicit user-reviewed mask. */
export async function decomposeStudioAiComicCandidate(input: {
  readonly sourceImageDataUrl: string;
  readonly maskDataUrl: string;
  readonly sourceCandidateId: string;
}): Promise<ScenarioImageLayerManifest> {
  const [source, mask] = await Promise.all([
    decodeImage(input.sourceImageDataUrl),
    decodeImage(input.maskDataUrl),
  ]);
  try {
    if (source.width !== mask.width || source.height !== mask.height) {
      throw new Error(aiErrorText("studio.aiError.media.maskSizeMismatch", "레이어 분리 마스크 크기가 원본 이미지와 달라요."));
    }
    const sourceCanvas = canvas(source.width, source.height);
    const sourceContext = context2d(sourceCanvas);
    sourceContext.drawImage(source.source, 0, 0);
    const maskCanvas = canvas(mask.width, mask.height);
    const maskContext = context2d(maskCanvas);
    maskContext.drawImage(mask.source, 0, 0);
    const sourcePixels = sourceContext.getImageData(0, 0, source.width, source.height);
    const maskPixels = maskContext.getImageData(0, 0, mask.width, mask.height);
    const foregroundPixels = sourceContext.createImageData(source.width, source.height);
    const backgroundPixels = sourceContext.createImageData(source.width, source.height);
    writeLayerPixels(
      sourcePixels.data,
      maskPixels.data,
      foregroundPixels.data,
      backgroundPixels.data,
    );
    const foregroundCanvas = canvas(source.width, source.height);
    context2d(foregroundCanvas).putImageData(foregroundPixels, 0, 0);
    const backgroundCanvas = canvas(source.width, source.height);
    context2d(backgroundCanvas).putImageData(backgroundPixels, 0, 0);
    const createdAt = new Date().toISOString();
    return {
      version: 1,
      method: "manual-mask",
      editable: true,
      sourceCandidateId: input.sourceCandidateId,
      layers: [
        {
          id: `${input.sourceCandidateId}:background`,
          name: "AI 컷 배경",
          role: "background",
          imageDataUrl: backgroundCanvas.toDataURL("image/png"),
          sourceCandidateId: input.sourceCandidateId,
        },
        {
          id: `${input.sourceCandidateId}:foreground`,
          name: "AI 컷 전경",
          role: "foreground",
          imageDataUrl: foregroundCanvas.toDataURL("image/png"),
          sourceCandidateId: input.sourceCandidateId,
        },
      ],
      createdAt,
    };
  } finally {
    source.dispose();
    mask.dispose();
  }
}

export function singleLayerStudioAiComicManifest(
  sourceCandidateId: string,
  imageDataUrl: string,
  limitation = aiErrorText("studio.aiError.media.singleLayerLimitation", "분리 가능한 공급자 레이어나 검토된 마스크가 없어 단일 장면 레이어로 유지해요."),
): ScenarioImageLayerManifest {
  return {
    version: 1,
    method: "single-layer",
    editable: false,
    sourceCandidateId,
    layers: [
      {
        id: `${sourceCandidateId}:scene`,
        name: "AI 장면 이미지",
        role: "provider-layer",
        imageDataUrl,
        sourceCandidateId,
      },
    ],
    createdAt: new Date().toISOString(),
    limitation,
  };
}
