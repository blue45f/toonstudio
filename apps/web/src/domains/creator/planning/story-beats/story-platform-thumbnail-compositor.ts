/**
 * 웹툰 플랫폼 출고용 하이라이트 히어로 컷 자동 선별 및
 * 3종 공식 비율(`1:1` 정사각 대표 · `16:10` 회차 목록 · `3:4` 세로 포스터) 키아트 썸네일 무할당 TypedArray 합성기.
 *
 * - 브라우저 `<canvas>` 없이 순수 TypedArray 위에서 인물 초점 중심(Focal Saliency Crop) 스마트 크롭,
 *   시네마 비네팅, 하단 그라데이션 스크림, OKLab 액센트 이중 프레임, `EP.01` 5×7 비트맵 배지를 무손실 PNG로 합성한다.
 */
import { loadCutEditSource } from "./story-cut-canvas-edit-engine";
import { parseOklchToSrgbBytes } from "./story-local-conti-rasterizer";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";
import { encodeLargeRgbaToPngDataUrl } from "./story-sdf-speech-balloon-raster";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface PlatformThumbnailAsset {
  readonly formatId: "square-1x1" | "episode-16x10" | "poster-3x4";
  readonly labelKo: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly heroCutId: string;
  readonly heroCutNumber: number;
  readonly dataUrl: string;
}

export interface EpisodePlatformThumbnailPack {
  readonly heroCutId: string;
  readonly heroCutNumber: number;
  readonly heroSceneTitle: string;
  readonly episodeBadgeText: string;
  readonly thumbnails: readonly [
    PlatformThumbnailAsset,
    PlatformThumbnailAsset,
    PlatformThumbnailAsset,
  ];
}

// 5x7 미니 비트맵 글리프 ('E', 'P', '.', '0'~'9')
const GLYPH_5X7: Readonly<Record<string, readonly number[]>> = Object.freeze({
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  ".": [0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x0c],
  "0": [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  "1": [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  "2": [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  "3": [0x1e, 0x01, 0x01, 0x0e, 0x01, 0x01, 0x1e],
  "4": [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  "5": [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  "6": [0x0e, 0x10, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  "7": [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  "8": [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  "9": [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x01, 0x0e],
});

/**
 * 텐션 점수, 클로즈업/인물 임팩트, 실제 렌더링 완료 여부를 종합해 대표 썸네일용 히어로 컷을 자동 선정한다.
 */
export function selectEpisodeHeroKeyArtCut(
  doc: PlotrDocumentState,
  preferredCutId?: string,
): { readonly cut: PlotrCutCard; readonly cutNumber: number } | null {
  if (doc.cuts.length === 0) return null;
  if (preferredCutId) {
    const idx = doc.cuts.findIndex((c) => c.id === preferredCutId);
    if (idx >= 0) return { cut: doc.cuts[idx]!, cutNumber: idx + 1 };
  }

  let bestIdx = 0;
  let bestScore = -Infinity;
  doc.cuts.forEach((cut, idx) => {
    const framingBonus =
      cut.framingPreset === "closeup"
        ? 16
        : cut.framingPreset === "bust"
          ? 12
          : 4;
    const imageBonus = cut.generatedImage ? 22 : cut.contiSketchDataUrl ? 10 : 0;
    const castBonus = Math.min(14, cut.referencedAssetIds.length * 6);
    const score = cut.tensionScore * 0.65 + framingBonus + imageBonus + castBonus;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });

  return { cut: doc.cuts[bestIdx]!, cutNumber: bestIdx + 1 };
}

function estimateFocalCenterNorm(
  src: KernelRgbaBuffer,
  cut: PlotrCutCard,
): { readonly fx: number; readonly fy: number } {
  const { width: w, height: h, pixels } = src;
  const fallbackX = cut.cameraSide === "left" ? 0.36 : cut.cameraSide === "right" ? 0.64 : 0.5;
  const fallbackY = 0.36;

  let weightSum = 0;
  let sumX = 0;
  let sumY = 0;

  for (let y = 0; y < h; y += 2) {
    // 상중단(얼굴·상반신 구역)에 시각 가중치 부여
    const yBias = y < h * 0.62 ? 1.35 : 0.65;
    for (let x = 0; x < w; x += 2) {
      const p = (y * w + x) * 4;
      const r = pixels[p] ?? 240;
      const g = pixels[p + 1] ?? 240;
      const b = pixels[p + 2] ?? 240;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      const lum = r * 0.2126 + g * 0.7152 + b * 0.0722;
      // 유채색 피사체와 선화 밀집 영역을 초점 질량으로 합산
      const sal = (sat * 1.4 + (lum < 110 ? 65 : 0)) * yBias;
      if (sal > 18) {
        weightSum += sal;
        sumX += x * sal;
        sumY += y * sal;
      }
    }
  }

  if (weightSum < 500) return { fx: fallbackX, fy: fallbackY };
  return {
    fx: Math.max(0.22, Math.min(0.78, (sumX / weightSum / Math.max(1, w - 1)) * 0.65 + fallbackX * 0.35)),
    fy: Math.max(0.24, Math.min(0.56, (sumY / weightSum / Math.max(1, h - 1)) * 0.6 + fallbackY * 0.4)),
  };
}

function drawEpisodeBadgeOnRgba(
  rgba: Uint8Array,
  canvasW: number,
  canvasH: number,
  badgeText: string,
  accentRgb: { readonly r: number; readonly g: number; readonly b: number },
): void {
  const clean = badgeText.toUpperCase().slice(0, 6);
  const scale = canvasW >= 180 ? 2 : 1;
  const glyphW = 5 * scale;
  const glyphH = 7 * scale;
  const gap = 2 * scale;
  const padX = 6 * scale;
  const padY = 4 * scale;

  const textW = clean.length * glyphW + Math.max(0, clean.length - 1) * gap;
  const pillW = textW + padX * 2;
  const pillH = glyphH + padY * 2;
  const x0 = Math.max(6, 10);
  const y0 = Math.max(6, canvasH - pillH - 10);

  // 둥근 배지 캡슐 배경
  for (let py = 0; py < pillH; py += 1) {
    const y = y0 + py;
    if (y >= canvasH) continue;
    for (let px = 0; px < pillW; px += 1) {
      const x = x0 + px;
      if (x >= canvasW) continue;
      const isCorner =
        (px < 2 && py < 2) ||
        (px >= pillW - 2 && py < 2) ||
        (px < 2 && py >= pillH - 2) ||
        (px >= pillW - 2 && py >= pillH - 2);
      if (isCorner) continue;
      const isBorder = px === 0 || px === pillW - 1 || py === 0 || py === pillH - 1;
      const p = (y * canvasW + x) * 4;
      rgba[p] = isBorder ? accentRgb.r : 20;
      rgba[p + 1] = isBorder ? accentRgb.g : 24;
      rgba[p + 2] = isBorder ? accentRgb.b : 34;
      rgba[p + 3] = 255;
    }
  }

  // 5x7 비트맵 문자 렌더링
  for (let idx = 0; idx < clean.length; idx += 1) {
    const ch = clean[idx]!;
    const rows = GLYPH_5X7[ch];
    if (!rows) continue;
    const gx0 = x0 + padX + idx * (glyphW + gap);
    const gy0 = y0 + padY;
    for (let r = 0; r < 7; r += 1) {
      const mask = rows[r] ?? 0;
      for (let c = 0; c < 5; c += 1) {
        if (((mask >> (4 - c)) & 1) === 0) continue;
        for (let sy = 0; sy < scale; sy += 1) {
          for (let sx = 0; sx < scale; sx += 1) {
            const tx = gx0 + c * scale + sx;
            const ty = gy0 + r * scale + sy;
            if (tx < canvasW && ty < canvasH) {
              const p = (ty * canvasW + tx) * 4;
              rgba[p] = 250;
              rgba[p + 1] = 251;
              rgba[p + 2] = 254;
              rgba[p + 3] = 255;
            }
          }
        }
      }
    }
  }
}

function renderSmartCroppedThumbnail(
  src: KernelRgbaBuffer,
  focal: { readonly fx: number; readonly fy: number },
  dstW: number,
  dstH: number,
  accentRgb: { readonly r: number; readonly g: number; readonly b: number },
  badgeText: string,
): string {
  const targetAspect = dstW / dstH;
  const srcAspect = src.width / src.height;

  let cropW = src.width;
  let cropH = src.height;
  if (srcAspect > targetAspect) {
    cropW = Math.max(16, Math.round(src.height * targetAspect));
  } else {
    cropH = Math.max(16, Math.round(src.width / targetAspect));
  }

  const cropX0 = Math.max(0, Math.min(src.width - cropW, Math.round(focal.fx * src.width - cropW * 0.5)));
  const cropY0 = Math.max(0, Math.min(src.height - cropH, Math.round(focal.fy * src.height - cropH * 0.42)));

  const out = new Uint8Array(dstW * dstH * 4);
  for (let y = 0; y < dstH; y += 1) {
    const ny = y / Math.max(1, dstH - 1);
    const sy = Math.min(src.height - 1, cropY0 + Math.floor(ny * cropH));
    // 하단 타이틀 가독성 스크림
    const scrim = ny > 0.68 ? ((ny - 0.68) / 0.32) * 0.52 : 0;

    for (let x = 0; x < dstW; x += 1) {
      const nx = x / Math.max(1, dstW - 1);
      const isOuterFrame = x < 2 || x >= dstW - 2 || y < 2 || y >= dstH - 2;
      const isAccentLine =
        !isOuterFrame && (x === 3 || x === dstW - 4 || y === 3 || y === dstH - 4);
      const p = (y * dstW + x) * 4;

      if (isOuterFrame) {
        out[p] = 18;
        out[p + 1] = 22;
        out[p + 2] = 32;
        out[p + 3] = 255;
        continue;
      }
      if (isAccentLine) {
        out[p] = accentRgb.r;
        out[p + 1] = accentRgb.g;
        out[p + 2] = accentRgb.b;
        out[p + 3] = 255;
        continue;
      }

      const sx = Math.min(src.width - 1, cropX0 + Math.floor(nx * cropW));
      const sp = (sy * src.width + sx) * 4;
      const radDist = Math.hypot(nx - 0.5, ny - 0.5);
      const vignette = Math.max(0.68, 1 - Math.max(0, radDist - 0.36) * 0.55);
      const shade = vignette * (1 - scrim);

      out[p] = Math.round((src.pixels[sp] ?? 235) * shade + 16 * scrim);
      out[p + 1] = Math.round((src.pixels[sp + 1] ?? 238) * shade + 20 * scrim);
      out[p + 2] = Math.round((src.pixels[sp + 2] ?? 245) * shade + 30 * scrim);
      out[p + 3] = 255;
    }
  }

  drawEpisodeBadgeOnRgba(out, dstW, dstH, badgeText, accentRgb);
  return encodeLargeRgbaToPngDataUrl(dstW, dstH, out);
}

/**
 * 히어로 컷을 자동 선별해 네이버·카카오·글로벌 웹툰 출고에 필요한 3종 키아트 썸네일 PNG 묶음을 합성한다.
 */
export function compositeEpisodePlatformThumbnails(
  doc: PlotrDocumentState,
  options?: { readonly preferredCutId?: string; readonly episodeNumber?: number },
): EpisodePlatformThumbnailPack {
  const hero = selectEpisodeHeroKeyArtCut(doc, options?.preferredCutId);
  const epNum = Math.max(1, Math.min(99, Math.round(options?.episodeNumber ?? 1)));
  const badgeText = `EP.${String(epNum).padStart(2, "0")}`;

  const primaryAsset = doc.assets.find((a) => a.category === "character") ?? doc.assets[0];
  const accentRgb = parseOklchToSrgbBytes(
    primaryAsset?.characterBible?.palette.outfitOklch ??
      primaryAsset?.swatchOklch ??
      "oklch(0.66 0.16 250)",
  );

  const src: KernelRgbaBuffer = hero
    ? loadCutEditSource(doc, hero.cut, false)
    : { width: 64, height: 64, pixels: new Uint8Array(64 * 64 * 4).fill(236) };
  const focal = hero ? estimateFocalCenterNorm(src, hero.cut) : { fx: 0.5, fy: 0.4 };
  const heroCutId = hero?.cut.id ?? "none";
  const heroCutNumber = hero?.cutNumber ?? 1;

  const square1x1: PlatformThumbnailAsset = {
    formatId: "square-1x1",
    labelKo: "작품 대표 정사각 (1:1)",
    widthPx: 180,
    heightPx: 180,
    heroCutId,
    heroCutNumber,
    dataUrl: renderSmartCroppedThumbnail(src, focal, 180, 180, accentRgb, badgeText),
  };

  const episode16x10: PlatformThumbnailAsset = {
    formatId: "episode-16x10",
    labelKo: "회차 목록 썸네일 (16:10)",
    widthPx: 208,
    heightPx: 130,
    heroCutId,
    heroCutNumber,
    dataUrl: renderSmartCroppedThumbnail(src, focal, 208, 130, accentRgb, badgeText),
  };

  const poster3x4: PlatformThumbnailAsset = {
    formatId: "poster-3x4",
    labelKo: "세로 포스터 표지 (3:4)",
    widthPx: 168,
    heightPx: 224,
    heroCutId,
    heroCutNumber,
    dataUrl: renderSmartCroppedThumbnail(src, focal, 168, 224, accentRgb, badgeText),
  };

  return {
    heroCutId,
    heroCutNumber,
    heroSceneTitle: hero?.cut.sceneTitle ?? doc.title,
    episodeBadgeText: badgeText,
    thumbnails: [square1x1, episode16x10, poster3x4],
  };
}
