/**
 * 출판 단행본(Tankōbon · B5 182×257mm / A5 148×210mm + 사방 3mm 재단 도련)
 * 16쪽 접지 대첩 조판(Signature Imposition) · 용지 평량별 책등(Spine) 두께 캘리퍼 ·
 * 제책 노도(Gutter) 크리프(Creep) 보정 및 표지·날개 펼침 칼선(`.cover-template.svg`) 플래너.
 */
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export type TankobonTrimSizeId = "b5-182x257" | "a5-148x210";
export type TankobonPaperStockId = "cream-80g" | "snow-100g" | "arte-120g";

export interface TankobonPaperSpec {
  readonly id: TankobonPaperStockId;
  readonly labelKo: string;
  readonly sheetCaliperMm: number;
  readonly coverCaliperMm: number;
}

export const TANKOBON_PAPER_SPECS: Readonly<Record<TankobonPaperStockId, TankobonPaperSpec>> =
  Object.freeze({
    "cream-80g": Object.freeze({
      id: "cream-80g",
      labelKo: "미색모조지 80g",
      sheetCaliperMm: 0.105,
      coverCaliperMm: 0.28,
    }),
    "snow-100g": Object.freeze({
      id: "snow-100g",
      labelKo: "스노우지 100g",
      sheetCaliperMm: 0.098,
      coverCaliperMm: 0.3,
    }),
    "arte-120g": Object.freeze({
      id: "arte-120g",
      labelKo: "아르떼 120g",
      sheetCaliperMm: 0.132,
      coverCaliperMm: 0.32,
    }),
  });

export interface SignatureSheetFolioPair {
  readonly signatureIndex: number;
  readonly sheetDepthIndex: number;
  readonly frontFolioPair: readonly [number, number];
  readonly backFolioPair: readonly [number, number];
  readonly creepShiftMm: number;
}

export interface TankobonPageAssignment {
  readonly pageNumber: number;
  readonly isDoubleTruckSpread: boolean;
  readonly cutNumbers: readonly number[];
}

export interface TankobonImpositionPlan {
  readonly trimSizeId: TankobonTrimSizeId;
  readonly trimWidthMm: number;
  readonly trimHeightMm: number;
  readonly bleedMm: number;
  readonly wingFlapMm: number;
  readonly paper: TankobonPaperSpec;
  readonly episodePageCount: number;
  readonly signatureAlignedEpisodePages: number;
  readonly episodesPerVolume: number;
  readonly volumePageCount: number;
  readonly spineWidthMm: number;
  readonly fullCoverWrapWidthMm: number;
  readonly fullCoverWrapHeightMm: number;
  readonly doubleTruckSpreadCount: number;
  readonly gutterRiskCutNumbers: readonly number[];
  readonly pages: readonly TankobonPageAssignment[];
  readonly signatureFolios: readonly SignatureSheetFolioPair[];
  readonly printReady: boolean;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function isSpreadClimaxCandidate(cut: PlotrCutCard): boolean {
  return (
    cut.tensionScore >= 86 ||
    cut.panelType === "establishing" ||
    cut.panelType === "scroll-action"
  );
}

export function planTankobonImpositionAndSpine(
  doc: PlotrDocumentState,
  options?: {
    readonly trimSizeId?: TankobonTrimSizeId;
    readonly paperStockId?: TankobonPaperStockId;
    readonly episodesPerVolume?: number;
  },
): TankobonImpositionPlan {
  const trimSizeId = options?.trimSizeId ?? "b5-182x257";
  const trimWidthMm = trimSizeId === "b5-182x257" ? 182 : 148;
  const trimHeightMm = trimSizeId === "b5-182x257" ? 257 : 210;
  const bleedMm = 3;
  const wingFlapMm = 90;
  const paper = TANKOBON_PAPER_SPECS[options?.paperStockId ?? "cream-80g"];
  const episodesPerVolume = Math.max(1, Math.min(30, Math.round(options?.episodesPerVolume ?? 12)));

  const ordered = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const pages: TankobonPageAssignment[] = [];
  const gutterRiskCutNumbers: number[] = [];
  let doubleTruckSpreadCount = 0;

  let cursor = 0;
  while (cursor < ordered.length) {
    const cut = ordered[cursor]!;
    const cutNum = cursor + 1;
    const nextPageNum = pages.length + 1;

    // 클라이맥스·와이드 설정샷은 짝수-홀수 마주보는 미히라키(2쪽 스프레드)로 우선 배정
    if (isSpreadClimaxCandidate(cut) && nextPageNum % 2 === 0) {
      doubleTruckSpreadCount += 1;
      pages.push(
        { pageNumber: nextPageNum, isDoubleTruckSpread: true, cutNumbers: [cutNum] },
        { pageNumber: nextPageNum + 1, isDoubleTruckSpread: true, cutNumbers: [cutNum] },
      );
      const centerBalloonRisk =
        cut.cameraSide === "center" && cut.dialogues.some((d) => d.kind === "speech");
      if (!cut.panelBorderEnabled || cut.panelBorderWidthPx < 2 || centerBalloonRisk) {
        gutterRiskCutNumbers.push(cutNum);
      }
      cursor += 1;
      continue;
    }

    const bucket: number[] = [];
    let weightAcc = 0;
    while (cursor < ordered.length && bucket.length < 4 && weightAcc < 3.4) {
      const item = ordered[cursor]!;
      if (bucket.length > 0 && isSpreadClimaxCandidate(item) && (pages.length + 2) % 2 === 0) {
        break;
      }
      const cNum = cursor + 1;
      bucket.push(cNum);
      if (!item.panelBorderEnabled || item.panelBorderWidthPx < 2) {
        gutterRiskCutNumbers.push(cNum);
      }
      weightAcc += Math.max(0.75, Math.min(1.8, item.panelHeightWeight ?? 1));
      cursor += 1;
    }
    pages.push({
      pageNumber: nextPageNum,
      isDoubleTruckSpread: false,
      cutNumbers: bucket,
    });
  }

  const episodePageCount = Math.max(1, pages.length);
  const signatureAlignedEpisodePages = Math.max(16, Math.ceil(episodePageCount / 16) * 16);
  const rawVolumePages = episodePageCount * episodesPerVolume;
  const volumePageCount = Math.max(128, Math.ceil(rawVolumePages / 16) * 16);

  // 책등 두께 공식: (총 쪽수 / 2) * 내지 두께 + 2 * 표지 두께
  const spineWidthMm = Number(
    ((volumePageCount / 2) * paper.sheetCaliperMm + 2 * paper.coverCaliperMm).toFixed(2),
  );
  const fullCoverWrapWidthMm = Number(
    (bleedMm * 2 + wingFlapMm * 2 + trimWidthMm * 2 + spineWidthMm).toFixed(2),
  );
  const fullCoverWrapHeightMm = trimHeightMm + bleedMm * 2;

  // 16쪽 접지 대첩(Signature) 4장(겉장→속장) 폴리오 쌍 및 선할당 Float64Array 크리프 보정량 계산
  const sigCount = signatureAlignedEpisodePages / 16;
  const creepLut = new Float64Array(4);
  for (let depth = 0; depth < 4; depth += 1) {
    creepLut[depth] = Number(((paper.sheetCaliperMm * Math.PI * 0.5) * depth).toFixed(3));
  }

  const signatureFolios: SignatureSheetFolioPair[] = [];
  for (let s = 0; s < sigCount; s += 1) {
    const base = s * 16;
    for (let depth = 0; depth < 4; depth += 1) {
      const lowA = base + 1 + depth * 2;
      const highA = base + 16 - depth * 2;
      const lowB = base + 2 + depth * 2;
      const highB = base + 15 - depth * 2;
      signatureFolios.push({
        signatureIndex: s + 1,
        sheetDepthIndex: depth,
        frontFolioPair: [highA, lowA],
        backFolioPair: [lowB, highB],
        creepShiftMm: creepLut[depth] ?? 0,
      });
    }
  }

  const uniqueRiskCuts = Array.from(new Set(gutterRiskCutNumbers));
  const printReady =
    uniqueRiskCuts.length === 0 &&
    doc.panelBorderEnabled &&
    doc.panelBorderWidthPx >= 2;
  const summaryKo = `단행본(${trimWidthMm}×${trimHeightMm}mm, ${paper.labelKo}) ${volumePageCount}p 기준 책등 ${spineWidthMm}mm · 미히라키 ${doubleTruckSpreadCount}곳 · 제책 여백 주의 ${uniqueRiskCuts.length}컷`;

  return {
    trimSizeId,
    trimWidthMm,
    trimHeightMm,
    bleedMm,
    wingFlapMm,
    paper,
    episodePageCount,
    signatureAlignedEpisodePages,
    episodesPerVolume,
    volumePageCount,
    spineWidthMm,
    fullCoverWrapWidthMm,
    fullCoverWrapHeightMm,
    doubleTruckSpreadCount,
    gutterRiskCutNumbers: uniqueRiskCuts,
    pages,
    signatureFolios,
    printReady,
    summaryKo,
  };
}

export function prepareDocumentForTankobonPrint(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly adjustedCutCount: number;
  readonly afterPlan: TankobonImpositionPlan;
} {
  const before = planTankobonImpositionAndSpine(doc);
  const riskSet = new Set(before.gutterRiskCutNumbers);
  let adjustedCutCount = 0;

  const nextCuts = doc.cuts.map((cut, idx) => {
    const cutNum = idx + 1;
    const needsBorder = !cut.panelBorderEnabled || cut.panelBorderWidthPx < 2;
    const needsGutterShift = riskSet.has(cutNum) && cut.cameraSide === "center";
    if (!needsBorder && !needsGutterShift) return cut;
    adjustedCutCount += 1;
    return {
      ...cut,
      panelBorderEnabled: true,
      panelBorderWidthPx: Math.max(2, cut.panelBorderWidthPx),
      cameraSide: needsGutterShift ? "left" : cut.cameraSide,
    };
  });

  const nextDocument: PlotrDocumentState = {
    ...doc,
    panelBorderEnabled: true,
    panelBorderWidthPx: Math.max(2, doc.panelBorderWidthPx),
    cuts: nextCuts,
  };

  return {
    nextDocument,
    adjustedCutCount,
    afterPlan: planTankobonImpositionAndSpine(nextDocument),
  };
}

export function exportTankobonImpositionBlueprintJson(doc: PlotrDocumentState): string {
  const plan = planTankobonImpositionAndSpine(doc);
  return JSON.stringify(
    {
      schemaVersion: 1,
      standard: "ToonStudio-Tankobon-Imposition-16P",
      title: doc.title,
      trimSizeId: plan.trimSizeId,
      trimMm: [plan.trimWidthMm, plan.trimHeightMm],
      bleedMm: plan.bleedMm,
      wingFlapMm: plan.wingFlapMm,
      paperStock: plan.paper,
      volumePageCount: plan.volumePageCount,
      spineWidthMm: plan.spineWidthMm,
      fullCoverWrapMm: [plan.fullCoverWrapWidthMm, plan.fullCoverWrapHeightMm],
      doubleTruckSpreadCount: plan.doubleTruckSpreadCount,
      pages: plan.pages,
      signatureFolios: plan.signatureFolios,
    },
    null,
    2,
  );
}

export function exportTankobonCoverSpineWrapSvg(
  doc: PlotrDocumentState,
  plan = planTankobonImpositionAndSpine(doc),
): string {
  const w = Number(plan.fullCoverWrapWidthMm.toFixed(1));
  const h = Number(plan.fullCoverWrapHeightMm.toFixed(1));
  const b = plan.bleedMm;
  const flap = plan.wingFlapMm;
  const trimW = plan.trimWidthMm;
  const spine = plan.spineWidthMm;

  const xBackFlap = b;
  const xBackCover = b + flap;
  const xSpine = xBackCover + trimW;
  const xFrontCover = xSpine + spine;
  const xFrontFlap = xFrontCover + trimW;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}mm" height="${h}mm" data-generator="toonstudio-tankobon-cover-svg">`,
    `  <rect width="${w}" height="${h}" fill="oklch(0.96 0.01 90)" />`,
    `  <rect x="${b}" y="${b}" width="${(w - b * 2).toFixed(2)}" height="${plan.trimHeightMm}" fill="oklch(0.99 0.005 90)" stroke="oklch(0.55 0.18 25)" stroke-width="0.4" />`,
    `  <rect x="${xSpine.toFixed(2)}" y="${b}" width="${spine}" height="${plan.trimHeightMm}" fill="oklch(0.92 0.04 250)" stroke="oklch(0.45 0.16 250)" stroke-width="0.45" />`,
    `  <line x1="${xBackCover}" y1="0" x2="${xBackCover}" y2="${h}" stroke="oklch(0.48 0.12 250)" stroke-width="0.35" stroke-dasharray="2 1.5" />`,
    `  <line x1="${xFrontFlap.toFixed(2)}" y1="0" x2="${xFrontFlap.toFixed(2)}" y2="${h}" stroke="oklch(0.48 0.12 250)" stroke-width="0.35" stroke-dasharray="2 1.5" />`,
    `  <text x="${xBackFlap + flap / 2}" y="${h / 2}" text-anchor="middle" font-size="6" fill="oklch(0.35 0.02 255)">뒷날개 ${flap}mm</text>`,
    `  <text x="${xBackCover + trimW / 2}" y="${h / 2}" text-anchor="middle" font-size="8" font-weight="700" fill="oklch(0.25 0.02 255)">뒤표지 ${trimW}×${plan.trimHeightMm}mm</text>`,
    `  <text x="${(xSpine + spine / 2).toFixed(2)}" y="${h / 2}" text-anchor="middle" font-size="5" font-weight="800" fill="oklch(0.22 0.05 250)">책등 ${spine}mm</text>`,
    `  <text x="${(xFrontCover + trimW / 2).toFixed(2)}" y="${h / 2 - 8}" text-anchor="middle" font-size="9" font-weight="800" fill="oklch(0.20 0.03 255)">${escapeXml(doc.title || "단행본 제1권")}</text>`,
    `  <text x="${(xFrontCover + trimW / 2).toFixed(2)}" y="${h / 2 + 6}" text-anchor="middle" font-size="6.5" fill="oklch(0.38 0.03 255)">앞표지 ${trimW}×${plan.trimHeightMm}mm · ${escapeXml(plan.paper.labelKo)} ${plan.volumePageCount}p</text>`,
    `  <text x="${(xFrontFlap + flap / 2).toFixed(2)}" y="${h / 2}" text-anchor="middle" font-size="6" fill="oklch(0.35 0.02 255)">앞날개 ${flap}mm</text>`,
    `</svg>`,
  ].join("\n");
}
