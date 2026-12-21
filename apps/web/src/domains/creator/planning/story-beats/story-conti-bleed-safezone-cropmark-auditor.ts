/**
 * 손그림 콘티 B5 인쇄 재단선(`3mm` Bleed · `12mm` 세이프존) & 모바일 곡면 베젤 안전 여백 침범 감사기 ·
 * 무겹침 안전 구역 인셋(Safe-Trim Inset) 클램프 솔버 및 ISO 재단 십자선(トンボ · Crop Marks) 오버레이(`.cropmarks.svg`) 출력기.
 *
 * - 선할당 `Float64Array(n * 5)` `[x, y, right, bottom, intrusionFlag]` 위에서
 *   의도된 전면 타치키리(Full-Bleed `width >= 0.94`)가 아님에도 대사·얼굴이 잘리기 쉬운
 *   가장자리 `4.5%` 재단 위험 구역에 걸친 어중간한 칸틀을 검출·보정한다.
 */
import type { SketchCutCandidate } from "../studio-sketch-storyboard";

export interface ContiSafeTrimAudit {
  readonly trimDangerCutIds: readonly string[];
  readonly intentionalFullBleedCutIds: readonly string[];
  readonly minEdgeMarginPct: number;
  readonly safeTrimScore: number;
  readonly isSafeTrimClean: boolean;
  readonly summaryKo: string;
}

const SAFE_MARGIN_X = 0.048;
const SAFE_MARGIN_Y = 0.042;
const FULL_BLEED_SPAN_THRESHOLD = 0.94;

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

export function auditContiBleedAndSafeTrimZone(
  cuts: readonly SketchCutCandidate[],
): ContiSafeTrimAudit {
  const n = cuts.length;
  if (n === 0) {
    return {
      trimDangerCutIds: [],
      intentionalFullBleedCutIds: [],
      minEdgeMarginPct: 100,
      safeTrimScore: 100,
      isSafeTrimClean: true,
      summaryKo: "재단 세이프존 정상 (칸 없음)",
    };
  }

  // 선할당 Float64Array: [leftMargin, topMargin, rightMargin, bottomMargin, flag]
  const buf = new Float64Array(n * 5);
  const trimDangerCutIds: string[] = [];
  const intentionalFullBleedCutIds: string[] = [];
  let minMargin = 1;

  for (let i = 0; i < n; i += 1) {
    const c = cuts[i]!;
    const leftM = c.rect.x;
    const topM = c.rect.y;
    const rightM = Math.max(0, 1 - (c.rect.x + c.rect.width));
    const botM = Math.max(0, 1 - (c.rect.y + c.rect.height));

    const isFullBleed =
      c.rect.width >= FULL_BLEED_SPAN_THRESHOLD ||
      c.rect.height >= FULL_BLEED_SPAN_THRESHOLD;

    const intrudesSafeZone =
      !isFullBleed &&
      (leftM < SAFE_MARGIN_X - 1e-4 ||
        rightM < SAFE_MARGIN_X - 1e-4 ||
        topM < SAFE_MARGIN_Y - 1e-4 ||
        botM < SAFE_MARGIN_Y - 1e-4);

    if (isFullBleed) {
      intentionalFullBleedCutIds.push(c.id);
    } else {
      minMargin = Math.min(minMargin, leftM, topM, rightM, botM);
      if (intrudesSafeZone) {
        trimDangerCutIds.push(c.id);
      }
    }

    const base = i * 5;
    buf[base] = leftM;
    buf[base + 1] = topM;
    buf[base + 2] = rightM;
    buf[base + 3] = botM;
    buf[base + 4] = intrudesSafeZone ? 1 : 0;
  }

  const minEdgeMarginPct =
    minMargin === 1 ? 10 : Number((minMargin * 100).toFixed(1));
  const safeTrimScore = Math.max(0, Math.min(100, 100 - trimDangerCutIds.length * 18));
  const isSafeTrimClean = trimDangerCutIds.length === 0;
  const summaryKo = isSafeTrimClean
    ? `재단 세이프존 통과 (최소 여백 ${minEdgeMarginPct}%)`
    : `재단 칼선 침범 주의 ${trimDangerCutIds.length}칸 (최소 여백 ${minEdgeMarginPct}%)`;

  return {
    trimDangerCutIds,
    intentionalFullBleedCutIds,
    minEdgeMarginPct,
    safeTrimScore,
    isSafeTrimClean,
    summaryKo,
  };
}

/**
 * 의도된 전면 타치키리 컷은 유지하고, 재단 위험 구역에 어중간하게 걸친 칸틀을 안전 세이프존 안쪽으로 깔끔히 수렴시킨다.
 */
export function insetContiPanelsToSafeTrimZone(
  cuts: readonly SketchCutCandidate[],
): {
  readonly nextCuts: readonly SketchCutCandidate[];
  readonly adjustedCount: number;
  readonly afterReport: ContiSafeTrimAudit;
} {
  let adjustedCount = 0;
  const nextCuts = cuts.map((c) => {
    const isFullBleed =
      c.rect.width >= FULL_BLEED_SPAN_THRESHOLD ||
      c.rect.height >= FULL_BLEED_SPAN_THRESHOLD;
    if (isFullBleed) return c;

    const x0 = Math.max(SAFE_MARGIN_X, c.rect.x);
    const y0 = Math.max(SAFE_MARGIN_Y, c.rect.y);
    const x1 = Math.min(1 - SAFE_MARGIN_X, c.rect.x + c.rect.width);
    const y1 = Math.min(1 - SAFE_MARGIN_Y, c.rect.y + c.rect.height);

    const nextW = Number(Math.max(0.12, x1 - x0).toFixed(4));
    const nextH = Number(Math.max(0.1, y1 - y0).toFixed(4));
    const nextX = Number(Math.min(1 - SAFE_MARGIN_X - nextW, x0).toFixed(4));
    const nextY = Number(Math.min(1 - SAFE_MARGIN_Y - nextH, y0).toFixed(4));

    if (
      Math.abs(nextX - c.rect.x) > 1e-4 ||
      Math.abs(nextY - c.rect.y) > 1e-4 ||
      Math.abs(nextW - c.rect.width) > 1e-4 ||
      Math.abs(nextH - c.rect.height) > 1e-4
    ) {
      adjustedCount += 1;
      return {
        ...c,
        rect: { x: nextX, y: nextY, width: nextW, height: nextH },
      };
    }
    return c;
  });

  return {
    nextCuts,
    adjustedCount,
    afterReport: auditContiBleedAndSafeTrimZone(nextCuts),
  };
}

export function exportContiTrimCropMarksSvg(
  pageTitle: string,
  cuts: readonly SketchCutCandidate[],
): string {
  const report = auditContiBleedAndSafeTrimZone(cuts);
  const w = 516;
  const h = 728;
  const trimPad = 18;
  const safeX = Math.round(trimPad + (w - trimPad * 2) * SAFE_MARGIN_X);
  const safeY = Math.round(trimPad + (h - trimPad * 2) * SAFE_MARGIN_Y);
  const innerW = w - trimPad * 2;
  const innerH = h - trimPad * 2;
  const dangerSet = new Set(report.trimDangerCutIds);

  const panels = cuts
    .map((c, idx) => {
      const px = Number((trimPad + c.rect.x * innerW).toFixed(1));
      const py = Number((trimPad + c.rect.y * innerH).toFixed(1));
      const pw = Number((c.rect.width * innerW).toFixed(1));
      const ph = Number((c.rect.height * innerH).toFixed(1));
      const stroke = dangerSet.has(c.id)
        ? "oklch(0.64 0.21 27)"
        : "oklch(0.58 0.16 240)";
      return `<g data-cut-id="${escapeXml(c.id)}">
  <rect x="${px}" y="${py}" width="${pw}" height="${ph}" fill="oklch(0.58 0.16 240)" fill-opacity="0.08" stroke="${stroke}" stroke-width="1.8" />
  <text x="${px + 8}" y="${py + 16}" font-size="11" font-weight="800" fill="${stroke}">#${idx + 1}</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" data-generator="toonstudio-conti-cropmarks-svg">`,
    `  <rect width="${w}" height="${h}" fill="oklch(0.98 0.005 250)" />`,
    `  <!-- B5 재단선(Trim Box) & 12mm 안전 내곽(Safe Zone) -->`,
    `  <rect x="${trimPad}" y="${trimPad}" width="${innerW}" height="${innerH}" fill="none" stroke="oklch(0.35 0.03 250)" stroke-width="1" />`,
    `  <rect x="${safeX}" y="${safeY}" width="${w - safeX * 2}" height="${h - safeY * 2}" fill="none" stroke="oklch(0.66 0.15 235)" stroke-dasharray="4 3" stroke-width="1.1" />`,
    `  <!-- 네 모서리 일본/한국 인쇄 표준 재단 돔보(Crop Marks) -->`,
    `  <path d="M 4 ${trimPad} H 14 M ${trimPad} 4 V 14 M ${w - 14} ${trimPad} H ${w - 4} M ${w - trimPad} 4 V 14 M 4 ${h - trimPad} H 14 M ${trimPad} ${h - 14} V ${h - 4} M ${w - 14} ${h - trimPad} H ${w - 4} M ${w - trimPad} ${h - 14} V ${h - 4}" stroke="oklch(0.20 0.02 250)" stroke-width="1.1" />`,
    panels,
    `  <text x="${safeX}" y="${h - 6}" font-size="9.5" fill="oklch(0.40 0.03 250)">${escapeXml(pageTitle)} · ${escapeXml(report.summaryKo)}</text>`,
    `</svg>`,
  ].join("\n");
}
