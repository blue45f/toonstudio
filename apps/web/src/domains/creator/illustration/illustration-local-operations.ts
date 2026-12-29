import { isGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import {
  assertIllustrationSeparationBudget,
  separateIllustrationLayers,
  type IllustrationPixelLayer,
} from "./illustration-layer-separation";
import {
  illustrationPngByteLength,
  ILLUSTRATION_MAX_RESULT_BYTES,
  readIllustrationOutputPixels,
  verifyIllustrationOutputImage,
} from "./illustration-output-validation";
import {
  assertIllustrationDimensions,
  assertIllustrationRaster,
  decodeIllustrationImage,
  encodeIllustrationPng,
  ILLUSTRATION_MAX_OUTPUT_PIXELS,
  throwIfIllustrationAborted,
  type IllustrationRaster,
} from "./illustration-raster";
import { shadeIllustrationPixels, type IllustrationLightOptions } from "./illustration-shading";

export type LocalIllustrationTool =
  | "shading"
  | "remove-background"
  | "separate-layers"
  | "upscale"
  | "blue-sketch"
  | "clean-lineart";

const BLUE_SKETCH_RGB = [0x3b, 0x82, 0xc4] as const;
const CLEAN_LINEART_RGB = [0x1e, 0x1c, 0x24] as const;
const BLUE_SUPPRESSION_DELTA = 28;
const PAPER_LUMA_THRESHOLD = 230;
const INK_LUMA_THRESHOLD = 135;

/** Luminance를 계산해 에지(Sobel)와 농도를 청색 연필(#3B82C4) 톤으로 변환한다. 원본 픽셀은 보존한다. */
function convertToBlueSketchPixels(source: IllustrationRaster, signal?: AbortSignal): IllustrationRaster {
  const { width, height, data: src } = source;
  const luma = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    throwIfIllustrationAborted(signal);
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const alpha = src[offset + 3] / 255;
      if (alpha === 0) {
        luma[y * width + x] = 255;
        continue;
      }
      const gray = 0.299 * src[offset] + 0.587 * src[offset + 1] + 0.114 * src[offset + 2];
      luma[y * width + x] = gray * alpha + 255 * (1 - alpha);
    }
  }
  const sample = (x: number, y: number) =>
    luma[Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))];
  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < height; y += 1) {
    throwIfIllustrationAborted(signal);
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const alpha = src[offset + 3];
      if (alpha === 0) continue;
      const tl = sample(x - 1, y - 1), t = sample(x, y - 1), tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y), r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1), b = sample(x, y + 1), br = sample(x + 1, y + 1);
      const gx = -tl + tr - 2 * l + 2 * r - bl + br;
      const gy = -tl - 2 * t - tr + bl + 2 * b + br;
      const edge = Math.min(255, Math.hypot(gx, gy) * 0.65);
      const tone = (255 - luma[y * width + x]) * 0.55;
      const ratio = Math.min(1, Math.max(0, (edge * 0.9 + tone) / 255));
      out[offset] = Math.round(255 + (BLUE_SKETCH_RGB[0] - 255) * ratio);
      out[offset + 1] = Math.round(255 + (BLUE_SKETCH_RGB[1] - 255) * ratio);
      out[offset + 2] = Math.round(255 + (BLUE_SKETCH_RGB[2] - 255) * ratio);
      out[offset + 3] = alpha;
    }
  }
  return { width, height, data: out };
}

/** 청색 밑그림(b - max(r, g) > 28)을 투명하게 억제하고 남은 잉크를 #1E1C24 투명 배경 선화로 정리한다. */
function cleanLineartPixels(source: IllustrationRaster, signal?: AbortSignal): IllustrationRaster {
  const { width, height, data: src } = source;
  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < height; y += 1) {
    throwIfIllustrationAborted(signal);
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      const r = src[offset], g = src[offset + 1], b = src[offset + 2], a = src[offset + 3];
      if (a === 0 || b - Math.max(r, g) > BLUE_SUPPRESSION_DELTA) continue;
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      const eff = gray * (a / 255) + 255 * (1 - a / 255);
      if (eff >= PAPER_LUMA_THRESHOLD) continue;
      const strength = eff <= INK_LUMA_THRESHOLD
        ? 1
        : (PAPER_LUMA_THRESHOLD - eff) / (PAPER_LUMA_THRESHOLD - INK_LUMA_THRESHOLD);
      const outAlpha = Math.round(Math.min(1, Math.max(0, strength)) * a);
      if (outAlpha === 0) continue;
      out[offset] = CLEAN_LINEART_RGB[0];
      out[offset + 1] = CLEAN_LINEART_RGB[1];
      out[offset + 2] = CLEAN_LINEART_RGB[2];
      out[offset + 3] = outAlpha;
    }
  }
  return { width, height, data: out };
}

/** 공유 IllustrationOptions와 구조 호환된다. 생성 모델의 옵션은 여기서 읽지 않는다. */
export interface LocalIllustrationOptions extends IllustrationLightOptions {
  readonly separateBackground: boolean;
  readonly upscaleFactor: 2 | 4;
  readonly transparentOutput: boolean;
}

export interface LocalIllustrationLayer {
  readonly name: string;
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly blendMode: "normal" | "multiply" | "screen";
}

export interface LocalIllustrationResult {
  /** 원고와 같은 위→아래 순서다. */
  readonly layers: readonly LocalIllustrationLayer[];
  readonly model: string;
  readonly note?: string;
  readonly previewDataUrl?: string;
  readonly resampling?: "nearest";
}

function resultFromPixels(
  pixels: readonly IllustrationPixelLayer[],
  model: string,
  preview: IllustrationRaster,
  note: string,
  signal?: AbortSignal,
): LocalIllustrationResult {
  let bytes = 0;
  const layers = pixels.map((layer): LocalIllustrationLayer => {
    throwIfIllustrationAborted(signal);
    const dataUrl = encodeIllustrationPng(layer);
    bytes += illustrationPngByteLength(dataUrl);
    if (bytes > ILLUSTRATION_MAX_RESULT_BYTES) throw new RangeError("결과 레이어 전체가 72MiB 한도를 넘었어요.");
    return { name: layer.name, dataUrl, width: layer.width, height: layer.height, blendMode: layer.blendMode };
  });
  const previewDataUrl = pixels.length === 1 ? layers[0].dataUrl : encodeIllustrationPng(preview);
  illustrationPngByteLength(previewDataUrl);
  throwIfIllustrationAborted(signal);
  return { layers, model, note, previewDataUrl };
}

async function foregroundPixels(sourceDataUrl: string, source: IllustrationRaster, signal?: AbortSignal): Promise<IllustrationRaster> {
  throwIfIllustrationAborted(signal);
  const { removeBackgroundWithGeneralSubject } = await import("../wasm64/onnx-foreground");
  throwIfIllustrationAborted(signal);
  const dataUrl = await removeBackgroundWithGeneralSubject(sourceDataUrl, { signal });
  throwIfIllustrationAborted(signal);
  const segmented = await readIllustrationOutputPixels(dataUrl, source.width, source.height, signal);
  assertIllustrationRaster(segmented);
  if (segmented.width !== source.width || segmented.height !== source.height) {
    throw new RangeError("전경 결과 크기가 원본과 달라요.");
  }
  // 원래 색은 유지하고, 기존 알파를 줄이는 방향으로만 모델의 마스크를 적용한다.
  const data = new Uint8ClampedArray(source.data);
  for (let pixel = 0; pixel < source.width * source.height; pixel += 1) {
    if (pixel % source.width === 0) throwIfIllustrationAborted(signal);
    const index = pixel * 4 + 3;
    data[index] = Math.min(source.data[index], segmented.data[index]);
  }
  return { width: source.width, height: source.height, data };
}

function aborted(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

async function upscale(
  sourceDataUrl: string,
  source: IllustrationRaster,
  factor: 2 | 4,
  signal?: AbortSignal,
): Promise<LocalIllustrationResult> {
  const width = source.width * factor, height = source.height * factor;
  // 모델을 읽거나 출력 버퍼를 할당하기 전에 결과 픽셀 예산을 확인한다.
  assertIllustrationDimensions(width, height, ILLUSTRATION_MAX_OUTPUT_PIXELS);
  let image: { readonly width: number; readonly height: number; readonly dataUrl: string } | undefined;
  let model = "nanopixel";
  let note = "기기 안 픽셀 보간으로 2배 확대했어요. AI가 새 세부를 추정한 결과는 아니에요.";
  if (factor === 4 && !isGenerativeAiOn()) {
    note = translateBilingualPair("generativeAiSwitch",
      "생성형 AI를 꺼 두어서 기기 안 픽셀 보간으로 4배 확대했어요. AI 세부 복원 결과는 아니에요.",
      "Generative AI is turned off, so this was enlarged 4× on this device by filling in pixels. No detail was added by AI.");
  } else if (factor === 4) {
    try {
      const { upscaleImageOnDevice } = await import("../wasm64/onnx-upscale");
      throwIfIllustrationAborted(signal);
      image = await upscaleImageOnDevice(sourceDataUrl, { signal });
      model = "Real-ESRGAN";
      note = "기기 안 Real-ESRGAN으로 4배 확대했어요. 원본 크기는 저장한 PNG에 유지돼요.";
    } catch (error) {
      throwIfIllustrationAborted(signal);
      if (aborted(error)) throw error;
      note = "AI 확대 모델을 실행하지 못해 기기 안 픽셀 보간으로 4배 확대했어요. AI 세부 복원 결과는 아니에요.";
    }
  }
  throwIfIllustrationAborted(signal);
  if (!image) {
    const { upscaleCanvasPixelsWithNanopixel } = await import("../export/studio-nanopixel-browser-runner");
    throwIfIllustrationAborted(signal);
    image = await upscaleCanvasPixelsWithNanopixel(new Uint8ClampedArray(source.data), source.width, source.height, {
      scale: factor, edgeSharpenStrength: 0.25, paperReliefStrength: 0, granulationStrength: 0, signal,
    });
  }
  throwIfIllustrationAborted(signal);
  if (image.width !== width || image.height !== height) throw new RangeError("확대한 이미지의 크기가 요청한 배율과 달라요.");
  // 결과는 실제 PNG 헤더와 디코드 크기까지 확인한다. 원본용 4MP 제한을 출력에 적용하지 않는다.
  await verifyIllustrationOutputImage(image.dataUrl, width, height, signal);
  throwIfIllustrationAborted(signal);
  return {
    layers: [{ name: factor + "배 확대", dataUrl: image.dataUrl, width, height, blendMode: "normal" }],
    model, note, previewDataUrl: image.dataUrl,
  };
}

/** 원본 픽셀은 바꾸지 않고 결과만 반환한다. 무거운 모델은 실행한 도구에 한해서 지연 로드한다. */
export async function runLocalIllustrationOperation(input: {
  readonly tool: LocalIllustrationTool;
  readonly sourceDataUrl: string;
  readonly options: LocalIllustrationOptions;
  readonly signal?: AbortSignal;
}): Promise<LocalIllustrationResult> {
  const { tool, sourceDataUrl, options, signal } = input;
  throwIfIllustrationAborted(signal);
  if (!["shading", "remove-background", "separate-layers", "upscale", "blue-sketch", "clean-lineart"].includes(tool)) {
    throw new TypeError("지원하지 않는 로컬 작화 도구예요.");
  }
  if (typeof options.separateBackground !== "boolean" || typeof options.transparentOutput !== "boolean"
    || options.upscaleFactor !== 2 && options.upscaleFactor !== 4) throw new RangeError("작화 옵션이 올바르지 않아요.");
  const source = await decodeIllustrationImage(sourceDataUrl, signal);
  assertIllustrationRaster(source);
  throwIfIllustrationAborted(signal);
  if (tool === "blue-sketch") {
    const sketch = convertToBlueSketchPixels(source, signal);
    return resultFromPixels([{ ...sketch, name: "청색 스케치", blendMode: "multiply" }], "blue-pencil sketch", sketch,
      "기기 안에서 원본의 명도와 윤곽을 #3B82C4 청색 연필 러프 스케치 톤으로 변환했어요. 원본 픽셀은 바뀌지 않아요.", signal);
  }
  if (tool === "clean-lineart") {
    const lineart = cleanLineartPixels(source, signal);
    return resultFromPixels([{ ...lineart, name: "정리 선화", blendMode: "normal" }], "blue-suppression lineart", lineart,
      "청색 밑그림 성분(b - max(r, g) > 28)을 지우고 투명 배경 위 #1E1C24 선화로 정리했어요. 원본 픽셀은 바뀌지 않아요.", signal);
  }
  if (tool === "upscale") return upscale(sourceDataUrl, source, options.upscaleFactor, signal);
  if (tool === "shading") {
    const shaded = shadeIllustrationPixels(source, options, signal);
    return resultFromPixels(shaded.layers, "silhouette lighting", shaded.preview,
      "실루엣에서 추정한 입체 명암 초안이에요. 실제 깊이를 읽은 AI·3D 조명 결과가 아니며 반투명 경계는 원래 알파로 유지돼요.", signal);
  }
  if (tool === "remove-background") {
    const foreground = await foregroundPixels(sourceDataUrl, source, signal);
    return resultFromPixels([{ ...foreground, name: "배경 제거", blendMode: "normal" }], "U-2-Netp", foreground,
      "기기 안 피사체 분리 모델로 만든 투명 PNG예요. 원본의 색과 해상도를 유지해요.", signal);
  }
  assertIllustrationSeparationBudget(source, options.separateBackground ? 8 : 4);
  let foregroundAlpha: Uint8ClampedArray | undefined;
  if (options.separateBackground) {
    const foreground = await foregroundPixels(sourceDataUrl, source, signal);
    foregroundAlpha = new Uint8ClampedArray(source.width * source.height);
    for (let pixel = 0; pixel < foregroundAlpha.length; pixel += 1) foregroundAlpha[pixel] = foreground.data[pixel * 4 + 3];
  }
  const layers = separateIllustrationLayers(source, { foregroundAlpha, signal });
  return {
    ...resultFromPixels(layers, options.separateBackground ? "U-2-Netp + tonal separation" : "tonal separation", source,
      "색·명도와 어두운 경계로 나눈 편집용 근사 레이어예요. 합성 시 원본 알파와 색을 보존하지만 원본 PSD 레이어나 가려진 배경을 복원한 것은 아니에요.", signal),
    resampling: "nearest",
  };
}
