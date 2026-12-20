/**
 * 선택 컷 4레이어 비파괴 분리(배경 · 인물 셀 채색 · 스펙트럼 조명 글레이즈 · Live Ink 곱하기 선화) 및
 * 표준 Adobe Photoshop `.psd`(8BPS 매직 헤더) 바이너리 인코더.
 */
import {
  PLOTR_LIGHTING_MOOD_PRESETS,
  inferCutLightingMood,
} from "./story-beat-visual-cut-renderer";
import { buildSyntheticCutRgbaBuffer, storyCutLocalEditSource } from "./story-cut-canvas-edit-engine";
import { segmentForegroundMaskOklab } from "./story-cut-pixel-kernels";
import { parseOklchToSrgbBytes } from "./story-local-conti-rasterizer";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { writeKubelkaMunkMixedRgbBytes } from "./story-spectral-and-spline-kernels";
import type { PlotrConsistencyAsset, PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface SeparatedCutStudioLayer {
  readonly id: "background" | "character-flat" | "spectral-glaze" | "live-ink";
  readonly nameKo: string;
  readonly blendMode: "normal" | "multiply";
  readonly opacity: number;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
}

export interface SeparatedCutStudioPack {
  readonly width: number;
  readonly height: number;
  readonly compositeRgba: Uint8ClampedArray;
  readonly layers: readonly SeparatedCutStudioLayer[];
}

/**
 * 컷의 현재 PNG 또는 손그림 스케치 픽셀을 디코딩해 배경·셀채색·스펙트럼 글레이즈·Live Ink 선화 4개 레이어로 분해한다.
 */
export function separateCutIntoStudioLayers(
  doc: PlotrDocumentState,
  cut: PlotrCutCard,
  inkThreshold = 96,
): SeparatedCutStudioPack {
  const existing = storyCutLocalEditSource(cut, false);
  const decodedExisting = existing ? decodePngDataUrlToRgba(existing) : null;
  if (existing && !decodedExisting) {
    throw new Error("이 이미지의 형식이나 크기는 로컬 편집에서 지원하지 않아요. 원본은 변경하지 않았어요.");
  }
  const decoded: KernelRgbaBuffer =
    decodedExisting ?? buildSyntheticCutRgbaBuffer(doc, cut, { lineartOnly: false });

  const { width: w, height: h, pixels } = decoded;
  const count = w * h;
  const fgMask = segmentForegroundMaskOklab(decoded);
  const moodId = inferCutLightingMood(cut, doc.helper.worldSettingNote, doc.helper.mood);
  const mood = PLOTR_LIGHTING_MOOD_PRESETS[moodId];
  const primaryChar: PlotrConsistencyAsset | undefined =
    doc.assets.find((a) => a.category === "character" && cut.referencedAssetIds.includes(a.id)) ??
    doc.assets.find((a) => a.category === "character");

  const skyTop = parseOklchToSrgbBytes(mood.skyTopOklch);
  const skyBottom = parseOklchToSrgbBytes(mood.skyBottomOklch);
  const ground = parseOklchToSrgbBytes(mood.groundOklch);
  const outfit = parseOklchToSrgbBytes(
    primaryChar?.characterBible?.palette.outfitOklch ?? primaryChar?.swatchOklch ?? mood.accentOklch,
  );
  const rim = parseOklchToSrgbBytes(mood.rimLightOklch);

  const bgRgba = new Uint8ClampedArray(count * 4);
  const flatRgba = new Uint8ClampedArray(count * 4);
  const glazeRgba = new Uint8ClampedArray(count * 4);
  const inkRgba = new Uint8ClampedArray(count * 4);
  const compositeRgba = new Uint8ClampedArray(pixels);
  const kmRgb = new Uint8Array(3);

  const horizonY = Math.round(h * 0.68);
  const thresh = Math.max(24, Math.min(220, Math.round(inkThreshold)));
  const lightFromRight = cut.cameraSide !== "left";

  for (let y = 0; y < h; y += 1) {
    const t = Math.min(1, y / Math.max(1, horizonY));
    const gradR = y >= horizonY ? ground.r : Math.round(skyTop.r + (skyBottom.r - skyTop.r) * t);
    const gradG = y >= horizonY ? ground.g : Math.round(skyTop.g + (skyBottom.g - skyTop.g) * t);
    const gradB = y >= horizonY ? ground.b : Math.round(skyTop.b + (skyBottom.b - skyTop.b) * t);

    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const p = idx * 4;
      const sr = pixels[p] ?? 255;
      const sg = pixels[p + 1] ?? 255;
      const sb = pixels[p + 2] ?? 255;
      const sa = pixels[p + 3] ?? 255;
      const lum = sr * 0.2126 + sg * 0.7152 + sb * 0.0722;
      const isInk = sa > 32 && lum <= thresh;
      const isFg = (fgMask[idx] ?? 0) > 0;

      // 1) 배경 레이어: 전경 뒤쪽 빈자리도 자연스러운 환경 그라데이션으로 메움
      if (!isFg && !isInk) {
        bgRgba[p] = sr;
        bgRgba[p + 1] = sg;
        bgRgba[p + 2] = sb;
        bgRgba[p + 3] = 255;
      } else {
        bgRgba[p] = gradR;
        bgRgba[p + 1] = gradG;
        bgRgba[p + 2] = gradB;
        bgRgba[p + 3] = 255;
      }

      // 2) 인물 셀 채색 레이어 (전경 피사체만 알파 분리)
      if (isFg) {
        flatRgba[p] = isInk ? outfit.r : sr;
        flatRgba[p + 1] = isInk ? outfit.g : sg;
        flatRgba[p + 2] = isInk ? outfit.b : sb;
        flatRgba[p + 3] = 255;

        // 3) Kubelka-Munk 분광 림라이트·음영 글레이즈 레이어
        const normX = x / Math.max(1, w - 1);
        const rimSide = lightFromRight ? normX > 0.62 : normX < 0.38;
        if (rimSide) {
          writeKubelkaMunkMixedRgbBytes({ r: flatRgba[p]!, g: flatRgba[p + 1]!, b: flatRgba[p + 2]! }, rim, 0.42, kmRgb, 0);
          glazeRgba[p] = kmRgb[0] ?? rim.r;
          glazeRgba[p + 1] = kmRgb[1] ?? rim.g;
          glazeRgba[p + 2] = kmRgb[2] ?? rim.b;
          glazeRgba[p + 3] = 148;
        }
      }

      // 4) Live Ink 곱하기(Multiply) 선화 독립 레이어
      if (isInk) {
        const inkAlpha = Math.max(96, Math.min(255, Math.round(((thresh - lum + 24) / (thresh + 24)) * 255)));
        inkRgba[p] = 20;
        inkRgba[p + 1] = 24;
        inkRgba[p + 2] = 36;
        inkRgba[p + 3] = inkAlpha;
      }
    }
  }

  const layers: readonly SeparatedCutStudioLayer[] = Object.freeze([
    {
      id: "background",
      nameKo: "01_배경_환경판",
      blendMode: "normal",
      opacity: 1,
      width: w,
      height: h,
      rgba: bgRgba,
    },
    {
      id: "character-flat",
      nameKo: "02_인물_셀채색",
      blendMode: "normal",
      opacity: 1,
      width: w,
      height: h,
      rgba: flatRgba,
    },
    {
      id: "spectral-glaze",
      nameKo: "03_스펙트럼_조명글레이즈",
      blendMode: "normal",
      opacity: 0.72,
      width: w,
      height: h,
      rgba: glazeRgba,
    },
    {
      id: "live-ink",
      nameKo: "04_라이브잉크_선화",
      blendMode: "multiply",
      opacity: 1,
      width: w,
      height: h,
      rgba: inkRgba,
    },
  ]);

  return { width: w, height: h, compositeRgba, layers };
}

/**
 * 4개 분리 레이어를 실제 Adobe Photoshop `.psd` 바이너리(8BPS 시그니처)로 직렬화한다.
 */
export async function exportCutSeparatedPsdBytes(
  doc: PlotrDocumentState,
  cut: PlotrCutCard,
  inkThreshold = 96,
): Promise<Uint8Array> {
  const separated = separateCutIntoStudioLayers(doc, cut, inkThreshold);
  const { width, height, compositeRgba, layers } = separated;
  const { writePsdUint8Array } = await import("ag-psd");

  const children = layers.map((layer) => ({
    name: layer.nameKo,
    blendMode: layer.blendMode,
    opacity: layer.opacity,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    imageData: {
      width,
      height,
      data: layer.rgba,
    },
  }));

  const bytes = writePsdUint8Array(
    {
      width,
      height,
      imageData: { width, height, data: compositeRgba },
      children,
    },
    {
      generateThumbnail: false,
      trimImageData: false,
      noBackground: true,
      compress: true,
    },
  );

  if (bytes[0] !== 56 || bytes[1] !== 66 || bytes[2] !== 80 || bytes[3] !== 83) {
    throw new Error("PSD(8BPS) 레이어 파일 헤더를 확인하지 못했어요.");
  }
  return bytes;
}

export function triggerStoryPsdDownload(filename: string, psdBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const copy = new Uint8Array(psdBytes.byteLength);
    copy.set(psdBytes);
    const blob = new Blob([copy.buffer], { type: "image/vnd.adobe.photoshop" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    return true;
  } catch {
    return false;
  }
}
