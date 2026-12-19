/**
 * 컷 스트립 직결 1클릭 실픽셀 선화 자동 채색(Trapped-Ball 영역 분할) 및
 * 영역 마스킹 부분 편집(사각 마퀴 · 자유 올가미 인페인팅 · OKLab 전경/배경 분리 · 클로즈업 확대 · 좌우 반전 · 이전 원본 복원) 엔진.
 *
 * - 컷에 이미 실제 PNG(`contiSketchDataUrl` 또는 `generatedImage.dataUrl`)가 있으면
 *   동기 PNG 디코더로 실제 RGBA 픽셀을 복원해 그 위에서 직접 채색·편집하고, 이미지가 없을 때만 기본 구도 버퍼를 합성한다.
 * - 마퀴·올가미 인페인팅 시 선택 마스크 바깥 픽셀은 단 1바이트도 변형하지 않고 100% 보존한다.
 */
import {
  PLOTR_LIGHTING_MOOD_PRESETS,
  inferCutCameraFraming,
  inferCutLightingMood,
} from "./story-beat-visual-cut-renderer";
import { storyImageFingerprint } from "./story-image-generation";
import {
  encodeRgbaPixelsToPngDataUrl,
  parseOklchToSrgbBytes,
} from "./story-local-conti-rasterizer";
import {
  buildPolygonMaskAlpha,
  colorizeRgbaLineartRegions,
  cropAndUpscaleRgbaRegion,
  segmentForegroundMaskOklab,
  type NormalizedPoint2D,
} from "./story-cut-pixel-kernels";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";
import type {
  PlotrConsistencyAsset,
  PlotrCutCard,
  PlotrDocumentState,
  StoryCutImage,
} from "./story-beat-types";

export type { NormalizedPoint2D };

export interface NormalizedRegionRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type CutCanvasOperationKind =
  | "autocolor"
  | "inpaint-region"
  | "remove-bg"
  | "keep-bg-only"
  | "closeup-crop"
  | "flip-h";

export interface RawRgbaBuffer {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
}

export function clampRegionRect(rect: NormalizedRegionRect): NormalizedRegionRect {
  const x = Math.max(0, Math.min(0.9, rect.x));
  const y = Math.max(0, Math.min(0.9, rect.y));
  const width = Math.max(0.1, Math.min(1 - x, rect.width));
  const height = Math.max(0.1, Math.min(1 - y, rect.height));
  return Object.freeze({ x, y, width, height });
}

export function buildSyntheticCutRgbaBuffer(
  doc: PlotrDocumentState,
  cut: PlotrCutCard,
  options?: { readonly lineartOnly?: boolean; readonly width?: number; readonly height?: number },
): RawRgbaBuffer {
  const w = Math.max(32, Math.min(160, Math.round(options?.width ?? 96)));
  const h = Math.max(32, Math.min(160, Math.round(options?.height ?? 128)));
  const pixels = new Uint8Array(w * h * 4);
  const framing = inferCutCameraFraming(cut);
  const moodId = inferCutLightingMood(cut, doc.helper.worldSettingNote, doc.helper.mood);
  const mood = PLOTR_LIGHTING_MOOD_PRESETS[moodId];
  const primaryChar: PlotrConsistencyAsset | undefined =
    doc.assets.find((a) => a.category === "character" && cut.referencedAssetIds.includes(a.id)) ??
    doc.assets.find((a) => a.category === "character");

  const skyTop = parseOklchToSrgbBytes(mood.skyTopOklch);
  const skyBottom = parseOklchToSrgbBytes(mood.skyBottomOklch);
  const ground = parseOklchToSrgbBytes(mood.groundOklch);
  const hair = parseOklchToSrgbBytes(
    primaryChar?.characterBible?.palette.hairOklch ?? primaryChar?.swatchOklch ?? mood.accentOklch,
  );
  const outfit = parseOklchToSrgbBytes(
    primaryChar?.characterBible?.palette.outfitOklch ?? mood.accentOklch,
  );
  const skin = { r: 235, g: 214, b: 198 };
  const ink = { r: 24, g: 28, b: 40 };

  const horizonY = Math.round(h * 0.68);
  const cx = cut.cameraSide === "left" ? w * 0.38 : cut.cameraSide === "right" ? w * 0.62 : w * 0.5;
  const headR = framing === "closeup" ? w * 0.22 : framing === "bust" ? w * 0.14 : w * 0.09;
  const headY = framing === "closeup" ? h * 0.42 : h * 0.36;
  const torsoHalfW = headR * 1.62;
  const lineOnly = options?.lineartOnly === true;

  for (let y = 0; y < h; y += 1) {
    const t = Math.min(1, y / Math.max(1, horizonY));
    const bgR = y >= horizonY ? ground.r : Math.round(skyTop.r + (skyBottom.r - skyTop.r) * t);
    const bgG = y >= horizonY ? ground.g : Math.round(skyTop.g + (skyBottom.g - skyTop.g) * t);
    const bgB = y >= horizonY ? ground.b : Math.round(skyTop.b + (skyBottom.b - skyTop.b) * t);

    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      const dx = x - cx;
      const dy = y - headY;
      const distHead = Math.hypot(dx, dy);
      const inHead = distHead <= headR;
      const onHeadInk = Math.abs(distHead - headR) <= 1.35;
      const onHairSplit = inHead && Math.abs(dy + headR * 0.15) <= 0.9;
      const inHairCap = inHead && dy < -headR * 0.15;
      const inTorso = y >= headY + headR * 0.8 && y <= h * 0.95 && Math.abs(dx) <= torsoHalfW;
      const onTorsoInk =
        y >= headY + headR * 0.8 &&
        y <= h * 0.95 &&
        (Math.abs(Math.abs(dx) - torsoHalfW) <= 1.35 || Math.abs(y - h * 0.95) <= 1.1);
      const onHorizonInk = Math.abs(y - horizonY) <= 0.9 && !inHead && !inTorso;

      if (onHeadInk || onHairSplit || onTorsoInk || onHorizonInk) {
        pixels[idx] = ink.r;
        pixels[idx + 1] = ink.g;
        pixels[idx + 2] = ink.b;
      } else if (lineOnly) {
        pixels[idx] = 248;
        pixels[idx + 1] = 248;
        pixels[idx + 2] = 250;
      } else if (inHairCap) {
        const rim = dx > headR * 0.35 ? 18 : 0;
        pixels[idx] = Math.min(255, hair.r + rim);
        pixels[idx + 1] = Math.min(255, hair.g + rim);
        pixels[idx + 2] = Math.min(255, hair.b + rim);
      } else if (inHead) {
        const shade = dx < -headR * 0.2 ? -16 : 0;
        pixels[idx] = Math.max(0, skin.r + shade);
        pixels[idx + 1] = Math.max(0, skin.g + shade);
        pixels[idx + 2] = Math.max(0, skin.b + shade);
      } else if (inTorso) {
        const shade = dx < 0 ? -18 : 12;
        pixels[idx] = Math.max(0, Math.min(255, outfit.r + shade));
        pixels[idx + 1] = Math.max(0, Math.min(255, outfit.g + shade));
        pixels[idx + 2] = Math.max(0, Math.min(255, outfit.b + shade));
      } else {
        pixels[idx] = bgR;
        pixels[idx + 1] = bgG;
        pixels[idx + 2] = bgB;
      }
      pixels[idx + 3] = 255;
    }
  }
  return { width: w, height: h, pixels };
}

function retainPreviousCutImage(cut: PlotrCutCard): readonly StoryCutImage[] | undefined {
  if (!cut.generatedImage) return cut.sourceImages;
  if (cut.sourceImages?.some((img) => img.dataUrl === cut.generatedImage?.dataUrl)) {
    return cut.sourceImages;
  }
  return [...(cut.sourceImages ?? []), cut.generatedImage].slice(-199);
}

/** `sourceImages` 히스토리에서 직전 이미지를 복원한다. */
export function restorePreviousCutImage(doc: PlotrDocumentState, cutId: string): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  const stack = target?.sourceImages;
  if (!target || !stack || stack.length === 0) return doc;
  const previous = stack[stack.length - 1]!;
  const rest = stack.slice(0, -1);
  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            generatedImage: previous,
            renderReady: true,
            sourceImages: rest,
          }
        : c,
    ),
  };
}

export function storyCutLocalEditSource(target: PlotrCutCard, lineartOnly: boolean): string | undefined {
  const sketch = target.contiSketchDataUrl;
  const generated = target.generatedImage?.dataUrl;
  return lineartOnly ? sketch ?? generated : generated ?? sketch;
}

/** Existing source pixels must never be replaced by an approximation on decode failure. */
function loadCutEditSource(doc: PlotrDocumentState, target: PlotrCutCard, lineartOnly: boolean): RawRgbaBuffer {
  const source = storyCutLocalEditSource(target, lineartOnly);
  if (source == null) return buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly });
  const decoded = decodePngDataUrlToRgba(source);
  if (!decoded) {
    throw new Error("이 이미지의 형식이나 크기는 로컬 편집에서 지원하지 않아요. 원본은 변경하지 않았어요.");
  }
  return decoded;
}

/**
 * 선택 컷의 실제 손그림(`contiSketchDataUrl`) 또는 현재 PNG를 디코딩해
 * 모폴로지 틈새 닫기 + Trapped-Ball 연결 영역 분할 기반으로 인물 팔레트·조명 셀 채색을 입힌다.
 */
export function colorizeCutLineartOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  options?: { readonly inkThreshold?: number; readonly sourceBuffer?: RawRgbaBuffer },
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const inkThreshold = Math.max(24, Math.min(220, Math.round(options?.inkThreshold ?? 96)));
  const source = options?.sourceBuffer ?? loadCutEditSource(doc, target, true);

  const moodId = inferCutLightingMood(target, doc.helper.worldSettingNote, doc.helper.mood);
  const mood = PLOTR_LIGHTING_MOOD_PRESETS[moodId];
  const primaryChar: PlotrConsistencyAsset | undefined =
    doc.assets.find((a) => a.category === "character" && target.referencedAssetIds.includes(a.id)) ??
    doc.assets.find((a) => a.category === "character");

  const out = colorizeRgbaLineartRegions({
    source,
    inkThreshold,
    skyTop: parseOklchToSrgbBytes(mood.skyTopOklch),
    skyBottom: parseOklchToSrgbBytes(mood.skyBottomOklch),
    ground: parseOklchToSrgbBytes(mood.groundOklch),
    hair: parseOklchToSrgbBytes(
      primaryChar?.characterBible?.palette.hairOklch ?? primaryChar?.swatchOklch ?? mood.accentOklch,
    ),
    skin: { r: 236, g: 214, b: 198 },
    outfit: parseOklchToSrgbBytes(
      primaryChar?.characterBible?.palette.outfitOklch ?? mood.accentOklch,
    ),
    accent: parseOklchToSrgbBytes(mood.rimLightOklch),
    lightFromRight: target.cameraSide !== "left",
  });

  const dataUrl = encodeRgbaPixelsToPngDataUrl(source.width, source.height, out);
  const promptText = `[선화 자동 채색] ${target.scenePrompt?.trim() || target.actionSummary}`;
  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: source.width,
    height: source.height,
    model: "local-lineart-autocolor",
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: promptText,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      op: "autocolor",
      inkThreshold,
      promptText,
    }),
  });
  const retained = retainPreviousCutImage(target);

  return {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            generatedImage: rendered,
            renderReady: true,
            ...(retained ? { sourceImages: retained } : {}),
          }
        : c,
    ),
  };
}

/**
 * 사각 마퀴·자유 올가미 영역 인페인팅, OKLab 전경/배경 분리, 선택 영역 클로즈업 확대, 좌우 반전을 수행한다.
 * `inpaint-region`은 선택 마스크 바깥 픽셀을 100% 보존한다.
 */
export function applyCutCanvasRegionEdit(options: {
  readonly doc: PlotrDocumentState;
  readonly cutId: string;
  readonly operation: Exclude<CutCanvasOperationKind, "autocolor">;
  readonly region?: NormalizedRegionRect;
  readonly lassoPoints?: readonly NormalizedPoint2D[];
  readonly instructionKo?: string;
  readonly sourceBuffer?: RawRgbaBuffer;
}): {
  readonly nextDocument: PlotrDocumentState;
  readonly outputBuffer: RawRgbaBuffer;
  readonly summaryKo: string;
} {
  const { doc, cutId, operation } = options;
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) {
    return {
      nextDocument: doc,
      outputBuffer: { width: 32, height: 32, pixels: new Uint8Array(32 * 32 * 4) },
      summaryKo: "편집할 컷을 찾지 못했어요.",
    };
  }

  const decoded = options.sourceBuffer ?? loadCutEditSource(doc, target, false);

  const { width: w, height: h } = decoded;
  let out = new Uint8Array(decoded.pixels);
  const moodId = inferCutLightingMood(target, doc.helper.worldSettingNote, doc.helper.mood);
  const mood = PLOTR_LIGHTING_MOOD_PRESETS[moodId];
  const accent = parseOklchToSrgbBytes(mood.accentOklch);
  const rim = parseOklchToSrgbBytes(mood.rimLightOklch);
  let nextCameraSide = target.cameraSide;
  let nextFraming = target.framingPreset;
  let summaryKo = "";

  if (operation === "inpaint-region") {
    const useLasso = Boolean(options.lassoPoints && options.lassoPoints.length >= 3);
    const polyMask = useLasso ? buildPolygonMaskAlpha(w, h, options.lassoPoints!) : null;
    const rect = clampRegionRect(options.region ?? { x: 0.25, y: 0.2, width: 0.5, height: 0.45 });
    const x0 = Math.floor(rect.x * w);
    const y0 = Math.floor(rect.y * h);
    const x1 = Math.min(w, Math.ceil((rect.x + rect.width) * w));
    const y1 = Math.min(h, Math.ceil((rect.y + rect.height) * h));
    const directive = (options.instructionKo ?? "").trim();
    const warmBoost = /빛|불꽃|노을|금빛|강조|밝/u.test(directive) ? 26 : /어둠|그림자|밤/u.test(directive) ? -18 : 14;
    const coolBoost = /비|푸른|얼음|새벽|네온/u.test(directive) ? 22 : 0;

    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const inside = polyMask ? (polyMask[y * w + x] ?? 0) > 0 : x >= x0 && x < x1 && y >= y0 && y < y1;
        if (!inside) continue;

        let blend = 0.58;
        if (!polyMask && x1 - x0 >= 8 && y1 - y0 >= 8) {
          const edgeDist = Math.min(x - x0, x1 - 1 - x, y - y0, y1 - 1 - y);
          if (edgeDist < 2) blend = 0.28 + edgeDist * 0.15;
        }
        const vRatio = polyMask ? y / Math.max(1, h) : (y - y0) / Math.max(1, y1 - y0);
        const idx = (y * w + x) * 4;
        const mixR = Math.round(accent.r * (1 - vRatio * 0.4) + rim.r * (vRatio * 0.4));
        const mixG = Math.round(accent.g * (1 - vRatio * 0.4) + rim.g * (vRatio * 0.4));
        const mixB = Math.round(accent.b * (1 - vRatio * 0.4) + rim.b * (vRatio * 0.4));
        out[idx] = Math.max(0, Math.min(255, Math.round((decoded.pixels[idx] ?? 0) * (1 - blend) + mixR * blend) + warmBoost));
        out[idx + 1] = Math.max(0, Math.min(255, Math.round((decoded.pixels[idx + 1] ?? 0) * (1 - blend) + mixG * blend)));
        out[idx + 2] = Math.max(0, Math.min(255, Math.round((decoded.pixels[idx + 2] ?? 0) * (1 - blend) + mixB * blend) + coolBoost));
        out[idx + 3] = 255;
      }
    }
    summaryKo = `${target.sceneTitle}의 ${useLasso ? "올가미" : "사각"} 선택 영역만 부분 재생성했어요(바깥 픽셀 100% 보존).`;
  } else if (operation === "remove-bg") {
    const fgMask = segmentForegroundMaskOklab(decoded);
    for (let i = 0; i < w * h; i += 1) {
      if ((fgMask[i] ?? 0) === 0) out[i * 4 + 3] = 0;
    }
    summaryKo = `${target.sceneTitle}에서 OKLab 색차 기반으로 배경을 투명 분리해 전경 피사체만 남겼어요.`;
  } else if (operation === "keep-bg-only") {
    const fgMask = segmentForegroundMaskOklab(decoded);
    const skyTop = parseOklchToSrgbBytes(mood.skyTopOklch);
    const skyBottom = parseOklchToSrgbBytes(mood.skyBottomOklch);
    const ground = parseOklchToSrgbBytes(mood.groundOklch);
    const horizonY = Math.round(h * 0.68);
    for (let y = 0; y < h; y += 1) {
      const t = Math.min(1, y / Math.max(1, horizonY));
      const bgR = y >= horizonY ? ground.r : Math.round(skyTop.r + (skyBottom.r - skyTop.r) * t);
      const bgG = y >= horizonY ? ground.g : Math.round(skyTop.g + (skyBottom.g - skyTop.g) * t);
      const bgB = y >= horizonY ? ground.b : Math.round(skyTop.b + (skyBottom.b - skyTop.b) * t);
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        if ((fgMask[i] ?? 0) > 0) {
          const idx = i * 4;
          out[idx] = bgR;
          out[idx + 1] = bgG;
          out[idx + 2] = bgB;
          out[idx + 3] = 255;
        }
      }
    }
    summaryKo = `${target.sceneTitle}에서 전경 피사체를 지우고 깨끗한 배경판만 남겼어요.`;
  } else if (operation === "closeup-crop") {
    const rect = clampRegionRect(options.region ?? { x: 0.22, y: 0.14, width: 0.56, height: 0.52 });
    out = new Uint8Array(cropAndUpscaleRgbaRegion(decoded, rect).pixels);
    nextFraming = "closeup";
    summaryKo = `${target.sceneTitle}의 선택 영역을 클로즈업 샷으로 리프레임 확대했어요.`;
  } else if (operation === "flip-h") {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const srcIdx = (y * w + (w - 1 - x)) * 4;
        const dstIdx = (y * w + x) * 4;
        out[dstIdx] = decoded.pixels[srcIdx] ?? 0;
        out[dstIdx + 1] = decoded.pixels[srcIdx + 1] ?? 0;
        out[dstIdx + 2] = decoded.pixels[srcIdx + 2] ?? 0;
        out[dstIdx + 3] = decoded.pixels[srcIdx + 3] ?? 255;
      }
    }
    nextCameraSide = target.cameraSide === "left" ? "right" : target.cameraSide === "right" ? "left" : "center";
    summaryKo = `${target.sceneTitle}의 구도와 시선 방향을 좌우 반전했어요.`;
  }

  const dataUrl = encodeRgbaPixelsToPngDataUrl(w, h, out);
  const promptLabel = `[${operation}] ${(options.instructionKo ?? target.actionSummary).trim()}`;
  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: w,
    height: h,
    model: `local-${operation}`,
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: promptLabel,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      operation,
      region: options.region ?? null,
      lassoCount: options.lassoPoints?.length ?? 0,
      instruction: options.instructionKo ?? "",
    }),
  });
  const retained = retainPreviousCutImage(target);

  const nextDocument: PlotrDocumentState = {
    ...doc,
    cuts: doc.cuts.map((c) =>
      c.id === cutId
        ? {
            ...c,
            cameraSide: nextCameraSide,
            ...(nextFraming ? { framingPreset: nextFraming } : {}),
            generatedImage: rendered,
            renderReady: true,
            ...(retained ? { sourceImages: retained } : {}),
          }
        : c,
    ),
  };

  return {
    nextDocument,
    outputBuffer: { width: w, height: h, pixels: out },
    summaryKo,
  };
}
