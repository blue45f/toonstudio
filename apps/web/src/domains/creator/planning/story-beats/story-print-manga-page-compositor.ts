/**
 * 출판만화 B5(182×257mm 비례 · 340×482px) 다단 칸 조판 · 사선(다이내믹) 거터 ·
 * 읽기 방향(좌→우 한국 출판만화 / 우→좌 일본 단행본) · SDF 말풍선 페이지 PNG 합성 엔진.
 */
import { buildSyntheticCutRgbaBuffer } from "./story-cut-canvas-edit-engine";
import { decodePngDataUrlToRgba, type KernelRgbaBuffer } from "./story-png-rgba-decoder";
import {
  encodeLargeRgbaToPngDataUrl,
  rasterizeSdfSpeechBalloonOnRgba,
} from "./story-sdf-speech-balloon-raster";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export type MangaReadingDirection = "ltr" | "rtl";

export interface PrintMangaPanelSlot {
  readonly cutId: string;
  readonly readingOrder: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly slantOffsetPx: number;
}

export interface RenderedPrintMangaPagePng {
  readonly pageNumber: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly readingDirection: MangaReadingDirection;
  readonly cutIds: readonly string[];
  readonly panelSlots: readonly PrintMangaPanelSlot[];
  readonly dataUrl: string;
}

const B5_PAGE_W = 340;
const B5_PAGE_H = 482;
const MARGIN_X = 18;
const MARGIN_Y = 20;
const GUTTER = 10;

function planPagePanelSlots(
  pageCuts: readonly PlotrCutCard[],
  readingDirection: MangaReadingDirection,
): readonly PrintMangaPanelSlot[] {
  const innerW = B5_PAGE_W - MARGIN_X * 2;
  const innerH = B5_PAGE_H - MARGIN_Y * 2;
  if (pageCuts.length === 0) return [];

  // 컷을 단(Tier: 1칸 전체폭 또는 2칸 분할폭)으로 묶는다.
  const tiers: PlotrCutCard[][] = [];
  let idx = 0;
  while (idx < pageCuts.length) {
    const cur = pageCuts[idx]!;
    const next = pageCuts[idx + 1];
    const wantsWide =
      cur.panelType === "establishing" ||
      cur.framingPreset === "full" ||
      pageCuts.length <= 2 ||
      (idx === pageCuts.length - 1 && tiers.length >= 2);
    if (!wantsWide && next) {
      tiers.push([cur, next]);
      idx += 2;
    } else {
      tiers.push([cur]);
      idx += 1;
    }
  }

  const totalGapY = GUTTER * Math.max(0, tiers.length - 1);
  const baseTierH = Math.floor((innerH - totalGapY) / Math.max(1, tiers.length));
  const slots: PrintMangaPanelSlot[] = [];
  let cursorY = MARGIN_Y;
  let orderCounter = 1;

  tiers.forEach((tier, tIdx) => {
    const tierH =
      tIdx === tiers.length - 1 ? MARGIN_Y + innerH - cursorY : baseTierH;
    if (tier.length === 1) {
      const cut = tier[0]!;
      slots.push({
        cutId: cut.id,
        readingOrder: orderCounter,
        x: MARGIN_X,
        y: cursorY,
        width: innerW,
        height: Math.max(48, tierH),
        slantOffsetPx: 0,
      });
      orderCounter += 1;
    } else {
      const first = tier[0]!;
      const second = tier[1]!;
      const halfW = Math.floor((innerW - GUTTER) * 0.5);
      const rightW = innerW - GUTTER - halfW;
      const dynamicSlant =
        first.tensionScore >= 76 || second.tensionScore >= 76 || first.effectLine !== "none"
          ? 10
          : 0;

      const leftSlotX = MARGIN_X;
      const rightSlotX = MARGIN_X + halfW + GUTTER;
      if (readingDirection === "ltr") {
        slots.push(
          {
            cutId: first.id,
            readingOrder: orderCounter,
            x: leftSlotX,
            y: cursorY,
            width: halfW,
            height: Math.max(48, tierH),
            slantOffsetPx: dynamicSlant,
          },
          {
            cutId: second.id,
            readingOrder: orderCounter + 1,
            x: rightSlotX,
            y: cursorY,
            width: rightW,
            height: Math.max(48, tierH),
            slantOffsetPx: -dynamicSlant,
          },
        );
      } else {
        // 우→좌(RTL) 일본 단행본 읽기 순서: 오른쪽 칸이 먼저 읽힘
        slots.push(
          {
            cutId: first.id,
            readingOrder: orderCounter,
            x: rightSlotX,
            y: cursorY,
            width: rightW,
            height: Math.max(48, tierH),
            slantOffsetPx: -dynamicSlant,
          },
          {
            cutId: second.id,
            readingOrder: orderCounter + 1,
            x: leftSlotX,
            y: cursorY,
            width: halfW,
            height: Math.max(48, tierH),
            slantOffsetPx: dynamicSlant,
          },
        );
      }
      orderCounter += 2;
    }
    cursorY += tierH + GUTTER;
  });

  return slots;
}

function blitMangaPanelSlot(
  pageRgba: Uint8Array,
  src: KernelRgbaBuffer,
  slot: PrintMangaPanelSlot,
  borderPx: number,
): void {
  const { x: x0, y: y0, width: pw, height: ph, slantOffsetPx } = slot;
  for (let py = 0; py < ph; py += 1) {
    const vNorm = py / Math.max(1, ph - 1) - 0.5;
    const shift = Math.round(vNorm * slantOffsetPx);
    const leftEdge = slantOffsetPx > 0 ? 0 : Math.max(0, -shift);
    const rightEdge = slantOffsetPx > 0 ? Math.min(pw, pw - Math.max(0, shift)) : pw;

    const sy = Math.min(src.height - 1, Math.floor((py / Math.max(1, ph)) * src.height));
    for (let px = leftEdge; px < rightEdge; px += 1) {
      const gx = x0 + px;
      const gy = y0 + py;
      if (gx < 0 || gx >= B5_PAGE_W || gy < 0 || gy >= B5_PAGE_H) continue;
      const onBorder =
        px - leftEdge < borderPx ||
        rightEdge - 1 - px < borderPx ||
        py < borderPx ||
        ph - 1 - py < borderPx;
      const dp = (gy * B5_PAGE_W + gx) * 4;
      if (onBorder) {
        pageRgba[dp] = 18;
        pageRgba[dp + 1] = 20;
        pageRgba[dp + 2] = 28;
        pageRgba[dp + 3] = 255;
      } else {
        const sx = Math.min(src.width - 1, Math.floor((px / Math.max(1, pw)) * src.width));
        const sp = (sy * src.width + sx) * 4;
        pageRgba[dp] = src.pixels[sp] ?? 238;
        pageRgba[dp + 1] = src.pixels[sp + 1] ?? 240;
        pageRgba[dp + 2] = src.pixels[sp + 2] ?? 244;
        pageRgba[dp + 3] = 255;
      }
    }
  }
}

/**
 * 전체 컷을 B5 출판만화 페이지 단위(기본 페이지당 4컷)로 조판해 사선 액션 거터와 SDF 말풍선이 포함된 PNG 페이지 묶음을 생성한다.
 */
export function compositePrintMangaPagesPng(
  doc: PlotrDocumentState,
  options?: { readonly readingDirection?: MangaReadingDirection; readonly cutsPerPage?: number },
): readonly RenderedPrintMangaPagePng[] {
  const readingDirection: MangaReadingDirection = options?.readingDirection ?? "ltr";
  const perPage = Math.max(2, Math.min(6, Math.round(options?.cutsPerPage ?? 4)));
  if (doc.cuts.length === 0) return [];

  const cutMap = new Map<string, PlotrCutCard>(doc.cuts.map((c) => [c.id, c]));
  const pages: RenderedPrintMangaPagePng[] = [];

  for (let start = 0; start < doc.cuts.length; start += perPage) {
    const chunk = doc.cuts.slice(start, start + perPage);
    const pageNumber = pages.length + 1;
    const rgba = new Uint8Array(B5_PAGE_W * B5_PAGE_H * 4);
    // 인쇄 종이 오프화이트 지면 배경
    for (let i = 0; i < B5_PAGE_W * B5_PAGE_H; i += 1) {
      rgba[i * 4] = 251;
      rgba[i * 4 + 1] = 250;
      rgba[i * 4 + 2] = 247;
      rgba[i * 4 + 3] = 255;
    }

    const slots = planPagePanelSlots(chunk, readingDirection);
    const borderPx = doc.panelBorderEnabled ? Math.max(2, Math.min(4, doc.panelBorderWidthPx)) : 2;

    for (const slot of slots) {
      const cut = cutMap.get(slot.cutId);
      if (!cut) continue;
      const src =
        decodePngDataUrlToRgba(cut.generatedImage?.dataUrl) ??
        decodePngDataUrlToRgba(cut.contiSketchDataUrl) ??
        buildSyntheticCutRgbaBuffer(doc, cut, { lineartOnly: false });

      blitMangaPanelSlot(rgba, src, slot, borderPx);

      if (cut.bubblesApplied && cut.dialogues[0]) {
        const dlg = cut.dialogues[0];
        const halfW = Math.max(22, Math.min(Math.round(slot.width * 0.36), 18 + dlg.text.length * 2));
        const halfH = Math.max(12, Math.min(20, Math.round(slot.height * 0.14)));
        const bubbleX =
          readingDirection === "rtl"
            ? slot.x + slot.width - halfW - 10
            : slot.x + halfW + 10;
        const bubbleY = slot.y + halfH + 8;
        rasterizeSdfSpeechBalloonOnRgba(rgba, B5_PAGE_W, B5_PAGE_H, {
          centerX: bubbleX,
          centerY: bubbleY,
          halfW,
          halfH,
          kind: dlg.kind,
          tailDirection: cut.cameraSide,
          charCount: dlg.text.trim().length,
        });
      }
    }

    pages.push({
      pageNumber,
      widthPx: B5_PAGE_W,
      heightPx: B5_PAGE_H,
      readingDirection,
      cutIds: chunk.map((c) => c.id),
      panelSlots: slots,
      dataUrl: encodeLargeRgbaToPngDataUrl(B5_PAGE_W, B5_PAGE_H, rgba),
    });
  }

  return pages;
}
