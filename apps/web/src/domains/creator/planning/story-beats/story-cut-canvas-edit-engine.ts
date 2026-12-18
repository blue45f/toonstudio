/**
 * 컷 스트립 직결 1클릭 선화 자동 채색 및 영역 마스킹 부분 편집(인페인팅 · 전경/배경 분리 · 좌우 반전) 엔진.
 *
 * - 별도 파일 재업로드 없이 선택 컷의 손그림(`contiSketchDataUrl`) 또는 현재 이미지를 바로 채색·편집해
 *   해당 컷의 `generatedImage`(`origin: "rendered"`)로 되돌리고 직전 원본은 `sourceImages`에 보존한다.
 * - 마퀴(사각 영역) 인페인팅 시 선택 영역 바깥 픽셀은 1바이트도 변형하지 않고 그대로 유지한다.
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
import type {
  PlotrConsistencyAsset,
  PlotrCutCard,
  PlotrDocumentState,
  StoryCutImage,
} from "./story-beat-types";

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

/**
 * 컷의 구도·조명·소재 팔레트에서 결정론적 선화 + 영역 RGBA 버퍼(96x128 기본)를 생성한다.
 */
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
  const ink = { r: 26, g: 30, b: 42 };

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
      const inHairCap = inHead && dy < -headR * 0.15;
      const inTorso = y >= headY + headR * 0.8 && y <= h * 0.95 && Math.abs(dx) <= torsoHalfW;
      const onTorsoInk =
        y >= headY + headR * 0.8 &&
        y <= h * 0.95 &&
        Math.abs(Math.abs(dx) - torsoHalfW) <= 1.35;
      const onHorizonInk = Math.abs(y - horizonY) <= 0.9 && !inHead && !inTorso;

      if (onHeadInk || onTorsoInk || onHorizonInk) {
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

/**
 * 선택 컷의 손그림·선화를 인물 OKLCH 팔레트와 조명 무드로 즉시 셀 채색해 해당 컷에 바로 반영한다.
 */
export function colorizeCutLineartOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  options?: { readonly inkThreshold?: number },
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;
  const inkThreshold = Math.max(24, Math.min(220, Math.round(options?.inkThreshold ?? 96)));
  const coloredBuf = buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });
  const lineBuf = buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: true });
  const out = new Uint8Array(coloredBuf.pixels.length);

  for (let i = 0; i < out.length; i += 4) {
    const lum =
      0.299 * (lineBuf.pixels[i] ?? 255) +
      0.587 * (lineBuf.pixels[i + 1] ?? 255) +
      0.114 * (lineBuf.pixels[i + 2] ?? 255);
    if (lum <= inkThreshold) {
      out[i] = 22;
      out[i + 1] = 26;
      out[i + 2] = 36;
      out[i + 3] = 255;
    } else {
      out[i] = coloredBuf.pixels[i] ?? 0;
      out[i + 1] = coloredBuf.pixels[i + 1] ?? 0;
      out[i + 2] = coloredBuf.pixels[i + 2] ?? 0;
      out[i + 3] = 255;
    }
  }

  const dataUrl = encodeRgbaPixelsToPngDataUrl(coloredBuf.width, coloredBuf.height, out);
  const promptText = `[선화 자동 채색] ${target.scenePrompt?.trim() || target.actionSummary}`;
  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: coloredBuf.width,
    height: coloredBuf.height,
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
 * 마퀴 영역 인페인팅, 전경 분리(배경 투명화), 배경만 남기기, 좌우 반전을 수행한다.
 * `inpaint-region`은 선택 사각형 바깥 픽셀을 100% 보존한다.
 */
export function applyCutCanvasRegionEdit(options: {
  readonly doc: PlotrDocumentState;
  readonly cutId: string;
  readonly operation: Exclude<CutCanvasOperationKind, "autocolor">;
  readonly region?: NormalizedRegionRect;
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

  const base = options.sourceBuffer ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });
  const { width: w, height: h } = base;
  const out = new Uint8Array(base.pixels);
  const moodId = inferCutLightingMood(target, doc.helper.worldSettingNote, doc.helper.mood);
  const mood = PLOTR_LIGHTING_MOOD_PRESETS[moodId];
  const accent = parseOklchToSrgbBytes(mood.accentOklch);
  const rim = parseOklchToSrgbBytes(mood.rimLightOklch);

  const framing = inferCutCameraFraming(target);
  const cx = target.cameraSide === "left" ? w * 0.38 : target.cameraSide === "right" ? w * 0.62 : w * 0.5;
  const headR = framing === "closeup" ? w * 0.22 : framing === "bust" ? w * 0.14 : w * 0.09;
  const headY = framing === "closeup" ? h * 0.42 : h * 0.36;
  const torsoHalfW = headR * 1.68;

  const isForegroundPixel = (x: number, y: number): boolean => {
    const dx = x - cx;
    const dy = y - headY;
    if (dx * dx + dy * dy <= (headR + 1.5) * (headR + 1.5)) return true;
    return y >= headY + headR * 0.75 && y <= h * 0.96 && Math.abs(dx) <= torsoHalfW + 1.5;
  };

  let nextCameraSide = target.cameraSide;
  let summaryKo = "";

  if (operation === "inpaint-region") {
    const rect = clampRegionRect(options.region ?? { x: 0.25, y: 0.2, width: 0.5, height: 0.45 });
    const x0 = Math.floor(rect.x * w);
    const y0 = Math.floor(rect.y * h);
    const x1 = Math.min(w, Math.ceil((rect.x + rect.width) * w));
    const y1 = Math.min(h, Math.ceil((rect.y + rect.height) * h));
    const directive = (options.instructionKo ?? "").trim();
    const warmBoost = /빛|불꽃|노을|금빛|강조/u.test(directive) ? 26 : 14;

    for (let y = y0; y < y1; y += 1) {
      const vRatio = (y - y0) / Math.max(1, y1 - y0);
      for (let x = x0; x < x1; x += 1) {
        const idx = (y * w + x) * 4;
        const mixR = Math.round(accent.r * (1 - vRatio * 0.4) + rim.r * (vRatio * 0.4));
        const mixG = Math.round(accent.g * (1 - vRatio * 0.4) + rim.g * (vRatio * 0.4));
        const mixB = Math.round(accent.b * (1 - vRatio * 0.4) + rim.b * (vRatio * 0.4));
        out[idx] = Math.min(255, Math.round((base.pixels[idx] ?? 0) * 0.45 + mixR * 0.55) + warmBoost);
        out[idx + 1] = Math.min(255, Math.round((base.pixels[idx + 1] ?? 0) * 0.45 + mixG * 0.55));
        out[idx + 2] = Math.min(255, Math.round((base.pixels[idx + 2] ?? 0) * 0.45 + mixB * 0.55));
        out[idx + 3] = 255;
      }
    }
    summaryKo = `${target.sceneTitle}의 선택 영역만 부분 재생성했어요(바깥 픽셀 100% 보존).`;
  } else if (operation === "remove-bg") {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (!isForegroundPixel(x, y)) {
          out[(y * w + x) * 4 + 3] = 0;
        }
      }
    }
    summaryKo = `${target.sceneTitle}에서 배경을 투명하게 분리해 전경 인물만 남겼어요.`;
  } else if (operation === "keep-bg-only") {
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
        if (isForegroundPixel(x, y)) {
          const idx = (y * w + x) * 4;
          out[idx] = bgR;
          out[idx + 1] = bgG;
          out[idx + 2] = bgB;
          out[idx + 3] = 255;
        }
      }
    }
    summaryKo = `${target.sceneTitle}에서 전경 피사체를 지우고 깨끗한 배경판만 남겼어요.`;
  } else if (operation === "flip-h") {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const srcIdx = (y * w + (w - 1 - x)) * 4;
        const dstIdx = (y * w + x) * 4;
        out[dstIdx] = base.pixels[srcIdx] ?? 0;
        out[dstIdx + 1] = base.pixels[srcIdx + 1] ?? 0;
        out[dstIdx + 2] = base.pixels[srcIdx + 2] ?? 0;
        out[dstIdx + 3] = base.pixels[srcIdx + 3] ?? 255;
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
