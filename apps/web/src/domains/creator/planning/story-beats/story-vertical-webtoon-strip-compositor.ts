/**
 * 세로 스크롤 웹툰 통합 원고 PNG · 컷 관통 0건 스마트 여백 분할 PNG · 비파괴 4레이어(배경·컷원화·말풍선·효과음) 회차 PSD(8BPS) 합성 엔진.
 *
 * - 브라우저 `<canvas>` 없이 순수 TypedArray 위에서 동작하며, SDF 말풍선 레이어와 한글 SFX 효과음 레이어를
 *   원화 레이어와 각각 독립 분리해 포토샵·클립스튜디오에서 식자·효과음을 비파괴로 편집할 수 있다.
 */
import { loadCutEditSource } from "./story-cut-canvas-edit-engine";
import { solveCutBalloonPlacements } from "./story-korean-balloon-typesetter";
import {
  rasterizeKoreanSfxOnRgba,
  resolveCutSfxAnchor,
} from "./story-korean-sfx-lettering-raster";
import type { KernelRgbaBuffer } from "./story-png-rgba-decoder";
import {
  MAX_LARGE_PNG_DIM,
  encodeLargeRgbaToPngDataUrl,
  rasterizeSdfSpeechBalloonOnRgba,
  type SpeechBalloonDrawSpec,
} from "./story-sdf-speech-balloon-raster";
import {
  WEBTOON_STRIP_WIDTH_PX,
  computeSmartGutterSlices,
  type WebtoonSmartSliceChunk,
  type WebtoonStripPanelSpan,
} from "./story-webtoon-mobile-preflight";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export {
  encodeLargeRgbaToPngDataUrl,
  rasterizeSdfSpeechBalloonOnRgba,
  type SpeechBalloonDrawSpec,
};

function blitScaledPanelIntoStrip(
  src: KernelRgbaBuffer,
  dstRgba: Uint8Array,
  stripW: number,
  dstX0: number,
  dstY0: number,
  panelW: number,
  panelH: number,
  borderPx: number,
): void {
  const sw = src.width;
  const sh = src.height;
  for (let py = 0; py < panelH; py += 1) {
    const sy = Math.min(sh - 1, Math.floor((py / Math.max(1, panelH)) * sh));
    for (let px = 0; px < panelW; px += 1) {
      const isBorder =
        borderPx > 0 &&
        (px < borderPx || px >= panelW - borderPx || py < borderPx || py >= panelH - borderPx);
      const dstIdx = ((dstY0 + py) * stripW + (dstX0 + px)) * 4;
      if (isBorder) {
        dstRgba[dstIdx] = 22;
        dstRgba[dstIdx + 1] = 26;
        dstRgba[dstIdx + 2] = 36;
        dstRgba[dstIdx + 3] = 255;
      } else {
        const sx = Math.min(sw - 1, Math.floor((px / Math.max(1, panelW)) * sw));
        const srcIdx = (sy * sw + sx) * 4;
        dstRgba[dstIdx] = src.pixels[srcIdx] ?? 240;
        dstRgba[dstIdx + 1] = src.pixels[srcIdx + 1] ?? 242;
        dstRgba[dstIdx + 2] = src.pixels[srcIdx + 2] ?? 246;
        dstRgba[dstIdx + 3] = 255;
      }
    }
  }
}

export interface CompositedWebtoonSlicePng {
  readonly sliceIndex: number;
  readonly startY: number;
  readonly endY: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly cutIds: readonly string[];
  readonly dataUrl: string;
}

export interface CompositedVerticalWebtoonEpisode {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly scaleFactor: number;
  readonly midPanelViolationCount: number;
  readonly compositePngDataUrl: string;
  readonly compositeRgba: Uint8Array;
  readonly backgroundLayerRgba: Uint8ClampedArray;
  readonly panelsLayerRgba: Uint8ClampedArray;
  readonly balloonsLayerRgba: Uint8ClampedArray;
  readonly sfxLayerRgba: Uint8ClampedArray;
  readonly panelSpans: readonly WebtoonStripPanelSpan[];
  readonly slices: readonly CompositedWebtoonSlicePng[];
}

/**
 * 전체 컷을 세로 스크롤 웹툰 규격으로 배치하고, SDF 말풍선+꼬리 및 한글 SFX 타이포 합성본과
 * 컷 관통 0건 스마트 여백 슬라이스 PNG 묶음 및 4개 분리 레이어(배경여백·컷원화·말풍선·효과음)를 동기 생성한다.
 */
export function compositeVerticalWebtoonEpisodeStrip(
  doc: PlotrDocumentState,
  options?: { readonly scaleFactor?: number; readonly gutterPx?: number; readonly targetSliceHeightPx?: number },
): CompositedVerticalWebtoonEpisode {
  const scale = Math.max(0.25, Math.min(1, options?.scaleFactor ?? 0.4));
  const basePlan = computeSmartGutterSlices(doc.cuts, options);

  if (doc.cuts.length === 0 || basePlan.totalStripHeightPx === 0) {
    const empty = new Uint8Array(16 * 16 * 4).fill(252);
    return {
      widthPx: 16,
      heightPx: 16,
      scaleFactor: scale,
      midPanelViolationCount: 0,
      compositePngDataUrl: encodeLargeRgbaToPngDataUrl(16, 16, empty),
      compositeRgba: empty,
      backgroundLayerRgba: new Uint8ClampedArray(empty),
      panelsLayerRgba: new Uint8ClampedArray(16 * 16 * 4),
      balloonsLayerRgba: new Uint8ClampedArray(16 * 16 * 4),
      sfxLayerRgba: new Uint8ClampedArray(16 * 16 * 4),
      panelSpans: [],
      slices: [],
    };
  }

  const maxAllowedScale = Math.min(
    scale,
    (MAX_LARGE_PNG_DIM - 16) / Math.max(basePlan.totalStripHeightPx, 1),
  );
  const effScale = Math.max(0.12, maxAllowedScale);
  const stripW = Math.max(120, Math.round(WEBTOON_STRIP_WIDTH_PX * effScale));
  const stripH = Math.max(120, Math.round(basePlan.totalStripHeightPx * effScale));
  const padX = Math.max(8, Math.round(18 * effScale));
  const panelW = Math.max(64, stripW - padX * 2);

  const bgLayer = new Uint8ClampedArray(stripW * stripH * 4);
  for (let i = 0; i < stripW * stripH; i += 1) {
    bgLayer[i * 4] = 248;
    bgLayer[i * 4 + 1] = 249;
    bgLayer[i * 4 + 2] = 252;
    bgLayer[i * 4 + 3] = 255;
  }
  const panelsBuf = new Uint8Array(stripW * stripH * 4);
  const balloonsLayer = new Uint8ClampedArray(stripW * stripH * 4);
  const sfxLayer = new Uint8ClampedArray(stripW * stripH * 4);

  const scaledSpans: WebtoonStripPanelSpan[] = basePlan.panelSpans.map((sp) => {
    const topY = Math.max(0, Math.min(stripH - 16, Math.round(sp.topY * effScale)));
    const bottomY = Math.max(topY + 16, Math.min(stripH, Math.round(sp.bottomY * effScale)));
    return { ...sp, topY, bottomY, heightPx: bottomY - topY };
  });

  const cutMap = new Map<string, PlotrCutCard>(doc.cuts.map((c) => [c.id, c]));
  for (const span of scaledSpans) {
    const cut = cutMap.get(span.cutId);
    if (!cut) continue;
    const src = loadCutEditSource(doc, cut, false);

    const borderPx =
      cut.panelBorderEnabled && doc.panelBorderEnabled
        ? Math.max(1, Math.round(cut.panelBorderWidthPx * effScale))
        : 0;
    blitScaledPanelIntoStrip(src, panelsBuf, stripW, padX, span.topY, panelW, span.heightPx, borderPx);

    if (cut.sfxText.trim().length > 0) {
      const sfxAnchor = resolveCutSfxAnchor(padX, span.topY, panelW, span.heightPx, cut.cameraSide);
      rasterizeKoreanSfxOnRgba(sfxLayer, stripW, stripH, {
        ...sfxAnchor,
        sfxText: cut.sfxText,
      });
    }

    if (cut.bubblesApplied && cut.dialogues.length > 0) {
      const solved = solveCutBalloonPlacements({
        panelLeftX: padX,
        panelTopY: span.topY,
        panelWidth: panelW,
        panelHeight: span.heightPx,
        cameraSide: cut.cameraSide,
        dialogues: cut.dialogues,
      });
      for (const pl of solved.placements) {
        rasterizeSdfSpeechBalloonOnRgba(balloonsLayer, stripW, stripH, {
          centerX: pl.centerX,
          centerY: pl.centerY,
          halfW: pl.halfW,
          halfH: pl.halfH,
          kind: pl.kind,
          tailDirection: pl.tailDirection,
          charCount: pl.charCount,
          lineCount: pl.lines.length,
        });
      }
    }
  }

  const compositeRgba = new Uint8Array(bgLayer);
  for (let i = 0; i < stripW * stripH; i += 1) {
    const p = i * 4;
    if ((panelsBuf[p + 3] ?? 0) > 0) {
      compositeRgba[p] = panelsBuf[p] ?? 0;
      compositeRgba[p + 1] = panelsBuf[p + 1] ?? 0;
      compositeRgba[p + 2] = panelsBuf[p + 2] ?? 0;
      compositeRgba[p + 3] = 255;
    }
    const sa = (sfxLayer[p + 3] ?? 0) / 255;
    if (sa > 0) {
      compositeRgba[p] = Math.round((sfxLayer[p] ?? 0) * sa + (compositeRgba[p] ?? 0) * (1 - sa));
      compositeRgba[p + 1] = Math.round((sfxLayer[p + 1] ?? 0) * sa + (compositeRgba[p + 1] ?? 0) * (1 - sa));
      compositeRgba[p + 2] = Math.round((sfxLayer[p + 2] ?? 0) * sa + (compositeRgba[p + 2] ?? 0) * (1 - sa));
      compositeRgba[p + 3] = 255;
    }
    const ba = (balloonsLayer[p + 3] ?? 0) / 255;
    if (ba > 0) {
      compositeRgba[p] = Math.round((balloonsLayer[p] ?? 0) * ba + (compositeRgba[p] ?? 0) * (1 - ba));
      compositeRgba[p + 1] = Math.round((balloonsLayer[p + 1] ?? 0) * ba + (compositeRgba[p + 1] ?? 0) * (1 - ba));
      compositeRgba[p + 2] = Math.round((balloonsLayer[p + 2] ?? 0) * ba + (compositeRgba[p + 2] ?? 0) * (1 - ba));
      compositeRgba[p + 3] = 255;
    }
  }

  const scaledSlices: CompositedWebtoonSlicePng[] = basePlan.slices.map(
    (sl: WebtoonSmartSliceChunk, sIdx: number) => {
      const startY = sIdx === 0 ? 0 : Math.max(0, Math.min(stripH - 1, Math.round(sl.startY * effScale)));
      const endY =
        sIdx === basePlan.slices.length - 1
          ? stripH
          : Math.max(startY + 1, Math.min(stripH, Math.round(sl.endY * effScale)));
      const sliceH = Math.max(1, endY - startY);
      const sub = compositeRgba.subarray(startY * stripW * 4, endY * stripW * 4);
      return {
        sliceIndex: sl.sliceIndex,
        startY,
        endY,
        widthPx: stripW,
        heightPx: sliceH,
        cutIds: sl.cutIds,
        dataUrl: encodeLargeRgbaToPngDataUrl(stripW, sliceH, sub),
      };
    },
  );

  let midPanelViolationCount = 0;
  for (const sl of scaledSlices) {
    for (const sp of scaledSpans) {
      if (sl.endY > sp.topY && sl.endY < sp.bottomY) midPanelViolationCount += 1;
    }
  }

  return {
    widthPx: stripW,
    heightPx: stripH,
    scaleFactor: effScale,
    midPanelViolationCount,
    compositePngDataUrl: encodeLargeRgbaToPngDataUrl(stripW, stripH, compositeRgba),
    compositeRgba,
    backgroundLayerRgba: bgLayer,
    panelsLayerRgba: new Uint8ClampedArray(panelsBuf),
    balloonsLayerRgba: balloonsLayer,
    sfxLayerRgba: sfxLayer,
    panelSpans: scaledSpans,
    slices: scaledSlices,
  };
}

/**
 * 세로 스크롤 웹툰 통합 원고를 배경여백 · 컷패널 원화 · SDF 말풍선 · 한글 SFX 타이포 4개 독립 레이어 `.psd`(8BPS)로 직렬화한다.
 */
export async function exportVerticalWebtoonEpisodePsdBytes(
  doc: PlotrDocumentState,
  options?: { readonly scaleFactor?: number; readonly gutterPx?: number },
): Promise<Uint8Array> {
  const episode = compositeVerticalWebtoonEpisodeStrip(doc, options);
  const { widthPx: width, heightPx: height } = episode;
  const { writePsdUint8Array } = await import("ag-psd");

  const bytes = writePsdUint8Array(
    {
      width,
      height,
      imageData: { width, height, data: new Uint8ClampedArray(episode.compositeRgba) },
      children: [
        {
          name: "01_세로원고_배경여백",
          blendMode: "normal",
          opacity: 1,
          left: 0,
          top: 0,
          right: width,
          bottom: height,
          imageData: { width, height, data: episode.backgroundLayerRgba },
        },
        {
          name: "02_컷패널_합성원화",
          blendMode: "normal",
          opacity: 1,
          left: 0,
          top: 0,
          right: width,
          bottom: height,
          imageData: { width, height, data: episode.panelsLayerRgba },
        },
        {
          name: "03_말풍선_식자레이어",
          blendMode: "normal",
          opacity: 1,
          left: 0,
          top: 0,
          right: width,
          bottom: height,
          imageData: { width, height, data: episode.balloonsLayerRgba },
        },
        {
          name: "04_효과음_타이포레이어",
          blendMode: "normal",
          opacity: 1,
          left: 0,
          top: 0,
          right: width,
          bottom: height,
          imageData: { width, height, data: episode.sfxLayerRgba },
        },
      ],
    },
    { generateThumbnail: false, trimImageData: false, noBackground: true, compress: true },
  );

  if (bytes[0] !== 56 || bytes[1] !== 66 || bytes[2] !== 80 || bytes[3] !== 83) {
    throw new Error("세로 웹툰 PSD(8BPS) 헤더를 확인하지 못했어요.");
  }
  return bytes;
}
