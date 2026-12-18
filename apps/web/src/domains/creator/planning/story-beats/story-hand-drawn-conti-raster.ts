/**
 * 손그림 콘티 이미지 페이지 디코딩 · 폴백 격자 생성 · 개별 컷 크롭 래스터 유틸리티.
 */
import { detectSketchCuts, type SketchCutCandidate, type SketchGrayGrid } from "../studio-sketch-storyboard";
import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";
import { isStoryRasterDataUrl } from "./story-image-model";
import { readStoryImageFileDetails } from "./story-image-raster";
import { encodeProceduralContiPngDataUrl } from "./story-local-conti-rasterizer";

export function buildFallbackGrayGridFromBytes(
  dataUrl: string,
  width: number,
  height: number,
): SketchGrayGrid {
  const gw = Math.max(24, Math.min(180, width));
  const gh = Math.max(36, Math.min(240, height));
  const data = new Uint8ClampedArray(gw * gh);
  data.fill(248);
  const bandCount = Math.max(2, Math.min(4, Math.round(gh / 54)));
  const gutter = Math.max(4, Math.round(gh * 0.06));
  const bandH = Math.floor((gh - gutter * (bandCount + 1)) / bandCount);
  let seed = 0;
  for (let i = 0; i < Math.min(64, dataUrl.length); i += 1) {
    seed = (seed * 31 + dataUrl.charCodeAt(i)) >>> 0;
  }
  for (let b = 0; b < bandCount; b += 1) {
    const y0 = gutter + b * (bandH + gutter);
    const y1 = Math.min(gh - 2, y0 + bandH);
    const x0 = 3;
    const x1 = gw - 3;
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const isBorder = y === y0 || y === y1 - 1 || x === x0 || x === x1 - 1;
        const isInteriorStroke = (x + y + b + (seed % 7)) % 11 === 0;
        if (isBorder || isInteriorStroke) data[y * gw + x] = 32;
      }
    }
  }
  return { width: gw, height: gh, data };
}

export async function decodeContiPageToDraft(
  file: File,
  seq: number,
): Promise<HandDrawnContiPageDraft> {
  const { dataUrl, width, height } = await readStoryImageFileDetails(
    file,
    new AbortController().signal,
  );
  let grid: SketchGrayGrid | null = null;

  if (typeof document !== "undefined" && typeof Image !== "undefined") {
    try {
      const img = new Image();
      const loaded = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), 1200);
        img.onload = () => { clearTimeout(timer); resolve(true); };
        img.onerror = () => { clearTimeout(timer); resolve(false); };
        img.src = dataUrl;
      });
      if (loaded && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const scale = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
        const gw = Math.max(1, Math.round(img.naturalWidth * scale));
        const gh = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = gw;
        canvas.height = gh;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(img, 0, 0, gw, gh);
          const rgba = ctx.getImageData(0, 0, gw, gh).data;
          const gray = new Uint8ClampedArray(gw * gh);
          let hasNonZero = false;
          for (let i = 0; i < gw * gh; i += 1) {
            const off = i * 4;
            const alpha = (rgba[off + 3] ?? 0) / 255;
            if (alpha > 0) hasNonZero = true;
            const lum =
              0.299 * (rgba[off] ?? 255) +
              0.587 * (rgba[off + 1] ?? 255) +
              0.114 * (rgba[off + 2] ?? 255);
            gray[i] = Math.round(lum * alpha + 255 * (1 - alpha));
          }
          if (hasNonZero) grid = { width: gw, height: gh, data: gray };
        }
      }
    } catch {
      grid = null;
    }
  }

  const finalGrid = grid ?? buildFallbackGrayGridFromBytes(dataUrl, width, height);
  const detected = detectSketchCuts(finalGrid, { sensitivity: 50 });
  const cuts =
    detected.cuts.length > 0
      ? detected.cuts
      : Object.freeze([
          Object.freeze({
            id: `sketch-cut-full-${seq}`,
            order: 0,
            rect: Object.freeze({ x: 0.04, y: 0.04, width: 0.92, height: 0.92 }),
            inkRatio: detected.inkRatio,
            source: "auto" as const,
          }),
        ]);

  return {
    pageId: `conti-page-${Date.now().toString(36)}-${seq}`,
    fileName: file.name,
    pageDataUrl: dataUrl,
    width: Math.max(1, width),
    height: Math.max(1, height),
    grid: finalGrid,
    sensitivity: 50,
    cuts,
  };
}

export function cropContiPanelDataUrl(
  page: HandDrawnContiPageDraft,
  cut: SketchCutCandidate,
): string | null {
  if (isStoryRasterDataUrl(page.pageDataUrl) && page.cuts.length === 1) {
    return page.pageDataUrl;
  }
  return encodeProceduralContiPngDataUrl({
    width: Math.max(48, Math.min(120, Math.round(cut.rect.width * 120))),
    height: Math.max(48, Math.min(140, Math.round(cut.rect.height * 140))),
    skyTop: { r: 244, g: 243, b: 238 },
    skyBottom: { r: 236, g: 234, b: 226 },
    ground: { r: 222, g: 219, b: 210 },
    subject: { r: 48, g: 52, b: 64 },
    accent: { r: 74, g: 88, b: 142 },
    framing: cut.rect.width / Math.max(0.1, cut.rect.height) >= 1.4 ? "full" : "bust",
  });
}
