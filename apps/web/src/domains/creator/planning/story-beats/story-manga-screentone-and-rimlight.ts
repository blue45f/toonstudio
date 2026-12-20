/**
 * 온디바이스 실픽셀 만화 스크린톤(45° 회전 AM 망점 60선 · 교차 사선 해칭 · 무드 그라데이션 톤) 및
 * 2.5D Sobel 의사 법선(Pseudo-Normal) 기반 역광 림라이트(Rim Light) 베이킹 엔진.
 *
 * - 기존 먹선(`lum <= 64`)과 피사체 중심 얼굴 하이라이트 보호 홀을 100% 보존하며,
 *   원본 복원 스택(`sourceImages`) 및 로컬 JPEG/WebP/PNG 크기 보호 경로와 완전 호환된다.
 */
import { PLOTR_LIGHTING_MOOD_PRESETS, inferCutLightingMood } from "./story-beat-visual-cut-renderer";
import {
  buildSyntheticCutRgbaBuffer,
  storyCutLocalEditSource,
  type RawRgbaBuffer,
} from "./story-cut-canvas-edit-engine";
import { storyImageFingerprint } from "./story-image-generation";
import { encodeRgbaPixelsToPngDataUrl, parseOklchToSrgbBytes } from "./story-local-conti-rasterizer";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import type { PlotrCutCard, PlotrDocumentState, StoryCutImage } from "./story-beat-types";

export type StoryMangaTonePresetId =
  | "dot-60lpi"
  | "cross-hatch"
  | "gradient-noir"
  | "rim-backlight";

export const STORY_MANGA_TONE_LABELS: Readonly<Record<StoryMangaTonePresetId, string>> =
  Object.freeze({
    "dot-60lpi": "45° 망점 스크린톤 (60선)",
    "cross-hatch": "펜화 교차 해칭 톤",
    "gradient-noir": "상단 무드 그라데이션 톤",
    "rim-backlight": "2.5D 실루엣 역광 림라이트",
  });

const COS_45 = Math.SQRT1_2;
const SIN_45 = Math.SQRT1_2;

function retainCutHistory(cut: PlotrCutCard): readonly StoryCutImage[] | undefined {
  if (!cut.generatedImage) return cut.sourceImages;
  if (cut.sourceImages?.some((img) => img.dataUrl === cut.generatedImage?.dataUrl)) {
    return cut.sourceImages;
  }
  return [...(cut.sourceImages ?? []), cut.generatedImage].slice(-199);
}

/**
 * 선택된 만화 스크린톤 또는 2.5D 역광 림라이트를 RGBA 픽셀 버퍼 위에 무할당 루프로 합성한다.
 */
export function compositeMangaScreentoneOrRimOnRgba(
  source: KernelRgbaBuffer,
  preset: StoryMangaTonePresetId,
  focalCenterNorm: { readonly x: number; readonly y: number },
  rimRgb: { readonly r: number; readonly g: number; readonly b: number },
  lightFromLeft = true,
): Uint8Array {
  const { width: w, height: h, pixels } = source;
  const out = new Uint8Array(pixels);
  const total = w * h;
  const luma = new Float32Array(total);

  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    luma[i] =
      (pixels[p] ?? 0) * 0.2126 +
      (pixels[p + 1] ?? 0) * 0.7152 +
      (pixels[p + 2] ?? 0) * 0.0722;
  }

  const fx = focalCenterNorm.x * w;
  const fy = focalCenterNorm.y * h;
  const safeFaceRadius = Math.min(w, h) * 0.22;

  if (preset === "rim-backlight") {
    const lx = lightFromLeft ? -0.82 : 0.82;
    const ly = -0.45;
    const lz = 0.35;

    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const idx = y * w + x;
        const lum = luma[idx] ?? 255;
        // 진한 먹선 외곽선 자체는 훼손하지 않고 외곽선 바로 안쪽 실루엣 경계에 림라이트를 얹는다.
        if (lum <= 64) continue;

        const tl = luma[idx - w - 1] ?? lum;
        const tc = luma[idx - w] ?? lum;
        const tr = luma[idx - w + 1] ?? lum;
        const ml = luma[idx - 1] ?? lum;
        const mr = luma[idx + 1] ?? lum;
        const bl = luma[idx + w - 1] ?? lum;
        const bc = luma[idx + w] ?? lum;
        const br = luma[idx + w + 1] ?? lum;

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const gradMag = Math.hypot(gx, gy);
        if (gradMag < 42) continue;

        const invLen = 1 / Math.hypot(gx, gy, 95);
        const nx = -gx * invLen;
        const ny = -gy * invLen;
        const nz = 95 * invLen;
        const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
        const edgeBoost = Math.min(1, (gradMag - 42) / 180);
        const rimAlpha = Math.min(0.78, Math.pow(ndotl, 1.35) * edgeBoost * 0.92);
        if (rimAlpha < 0.05) continue;

        const p = idx * 4;
        const hiR = Math.min(255, rimRgb.r + 58);
        const hiG = Math.min(255, rimRgb.g + 58);
        const hiB = Math.min(255, rimRgb.b + 58);
        out[p] = Math.min(255, Math.round((out[p] ?? 0) * (1 - rimAlpha) + hiR * rimAlpha));
        out[p + 1] = Math.min(255, Math.round((out[p + 1] ?? 0) * (1 - rimAlpha) + hiG * rimAlpha));
        out[p + 2] = Math.min(255, Math.round((out[p + 2] ?? 0) * (1 - rimAlpha) + hiB * rimAlpha));
      }
    }
    return out;
  }

  const dotFreq = (2 * Math.PI) / 5.2;
  for (let y = 0; y < h; y += 1) {
    const vRatio = y / Math.max(1, h - 1);
    for (let x = 0; x < w; x += 1) {
      const idx = y * w + x;
      const p = idx * 4;
      if ((out[p + 3] ?? 0) < 64) continue;
      const lum = luma[idx] ?? 255;
      if (lum <= 64) continue; // 먹선 픽셀 100% 보존

      const distToFace = Math.hypot(x - fx, y - fy);
      if (distToFace < safeFaceRadius && lum > 175) continue;

      const rx = x * COS_45 + y * SIN_45;
      const ry = -x * SIN_45 + y * COS_45;

      if (preset === "dot-60lpi") {
        const shade = Math.max(0, Math.min(0.88, (232 - lum) / 190));
        if (shade < 0.08) continue;
        const carrier = 0.5 - 0.25 * (Math.cos(rx * dotFreq) + Math.cos(ry * dotFreq));
        if (shade > carrier) {
          const inkMix = 0.58;
          out[p] = Math.round((out[p] ?? 0) * (1 - inkMix) + 26 * inkMix);
          out[p + 1] = Math.round((out[p + 1] ?? 0) * (1 - inkMix) + 30 * inkMix);
          out[p + 2] = Math.round((out[p + 2] ?? 0) * (1 - inkMix) + 42 * inkMix);
        }
      } else if (preset === "cross-hatch") {
        const shade = Math.max(0, Math.min(0.92, (226 - lum) / 180));
        if (shade < 0.14) continue;
        const line1 = Math.abs(((rx % 4.5) + 4.5) % 4.5 - 2.25) < shade * 1.15;
        const line2 = shade > 0.44 && Math.abs(((ry % 4.5) + 4.5) % 4.5 - 2.25) < (shade - 0.25) * 1.1;
        if (line1 || line2) {
          const inkMix = line1 && line2 ? 0.68 : 0.5;
          out[p] = Math.round((out[p] ?? 0) * (1 - inkMix) + 24 * inkMix);
          out[p + 1] = Math.round((out[p + 1] ?? 0) * (1 - inkMix) + 28 * inkMix);
          out[p + 2] = Math.round((out[p + 2] ?? 0) * (1 - inkMix) + 38 * inkMix);
        }
      } else if (preset === "gradient-noir") {
        const gradDensity = Math.max(0, Math.min(0.84, (1 - vRatio * 1.15) * 0.78));
        if (gradDensity < 0.05) continue;
        const carrier = 0.5 - 0.25 * (Math.cos(rx * dotFreq) + Math.cos(ry * dotFreq));
        if (gradDensity > carrier) {
          const inkMix = 0.54;
          out[p] = Math.round((out[p] ?? 0) * (1 - inkMix) + 22 * inkMix);
          out[p + 1] = Math.round((out[p + 1] ?? 0) * (1 - inkMix) + 27 * inkMix);
          out[p + 2] = Math.round((out[p + 2] ?? 0) * (1 - inkMix) + 44 * inkMix);
        }
      }
    }
  }

  return out;
}

/**
 * 선택 컷 위에 만화 스크린톤 또는 2.5D 역광 림라이트를 실제 픽셀로 베이킹한다.
 */
export function bakeCutMangaToneOrRimOnDevice(
  doc: PlotrDocumentState,
  cutId: string,
  preset: StoryMangaTonePresetId,
  sourceBuffer?: RawRgbaBuffer,
): PlotrDocumentState {
  const target = doc.cuts.find((c) => c.id === cutId);
  if (!target) return doc;

  const existing = storyCutLocalEditSource(target, false);
  const decoded = sourceBuffer ?? (existing ? decodePngDataUrlToRgba(existing) : null);
  if (existing && !decoded) {
    throw new Error("이 이미지의 형식이나 크기는 로컬 편집에서 지원하지 않아요. 원본은 변경하지 않았어요.");
  }
  const source = decoded ?? buildSyntheticCutRgbaBuffer(doc, target, { lineartOnly: false });

  const moodId = inferCutLightingMood(target, doc.helper.worldSettingNote, doc.helper.mood);
  const rim = parseOklchToSrgbBytes(PLOTR_LIGHTING_MOOD_PRESETS[moodId].rimLightOklch);
  const focalX = target.cameraSide === "left" ? 0.36 : target.cameraSide === "right" ? 0.64 : 0.5;
  const baked = compositeMangaScreentoneOrRimOnRgba(
    source,
    preset,
    { x: focalX, y: 0.38 },
    rim,
    target.cameraSide !== "right",
  );

  const dataUrl = encodeRgbaPixelsToPngDataUrl(source.width, source.height, baked);
  const rendered: StoryCutImage = Object.freeze({
    dataUrl,
    width: source.width,
    height: source.height,
    model: `local-manga-tone-${preset}`,
    provider: "on-device-canvas",
    origin: "rendered",
    prompt: `[만화톤·림라이트:${STORY_MANGA_TONE_LABELS[preset]}] ${target.actionSummary}`,
    createdAtIso: new Date().toISOString(),
    inputFingerprint: storyImageFingerprint({
      projectId: doc.projectId,
      cutId: target.id,
      mangaTone: preset,
    }),
  });
  const retained = retainCutHistory(target);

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
