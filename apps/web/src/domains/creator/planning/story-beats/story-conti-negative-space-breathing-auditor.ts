/**
 * 손그림 콘티 페이지 칸 면적 점유율 vs 게터 여백 호흡("여백의 미 · 페이지 과밀 질식 방지") 감사기 &
 * 중심 보존 칸 인셋 여백 조율기(`.whitespace.svg`).
 *
 * - 선할당 `Float64Array(n * 4)` `[x, y, area, inkWeight]` 위에서
 *   페이지 전체 대비 칸 합산 점유율이 `84%`를 초과해 시선이 숨 쉴 여백이 사라진 과밀 조판을 진단하고,
 *   시선 순서(Z-Flow)를 보존한 채 각 칸 중심 기준 비례 여백을 확보한다.
 */
import type { SketchCutCandidate } from "../studio-sketch-storyboard";

export interface ContiBreathingWhitespaceReport {
  readonly panelCoveragePct: number;
  readonly negativeSpacePct: number;
  readonly weightedInkDensityPct: number;
  readonly breathingScore: number;
  readonly isClaustrophobic: boolean;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

export function auditContiNegativeSpaceBreathing(
  cuts: readonly SketchCutCandidate[],
): ContiBreathingWhitespaceReport {
  const n = cuts.length;
  if (n === 0) {
    return {
      panelCoveragePct: 0,
      negativeSpacePct: 100,
      weightedInkDensityPct: 0,
      breathingScore: 100,
      isClaustrophobic: false,
      summaryKo: "페이지 여백 호흡 대기 중",
    };
  }

  // 선할당 Float64Array(n * 4): [cx, cy, area, inkMass]
  const buf = new Float64Array(n * 4);
  let areaSum = 0;
  let inkMassSum = 0;

  for (let i = 0; i < n; i += 1) {
    const c = cuts[i]!;
    const area = Math.max(0, c.rect.width * c.rect.height);
    const inkMass = area * Math.max(0.02, Math.min(1, c.inkRatio ?? 0.25));
    const base = i * 4;
    buf[base] = c.rect.x + c.rect.width * 0.5;
    buf[base + 1] = c.rect.y + c.rect.height * 0.5;
    buf[base + 2] = area;
    buf[base + 3] = inkMass;
    areaSum += area;
    inkMassSum += inkMass;
  }

  const clampedArea = Math.min(1, areaSum);
  const panelCoveragePct = Number((clampedArea * 100).toFixed(1));
  const negativeSpacePct = Number(((1 - clampedArea) * 100).toFixed(1));
  const weightedInkDensityPct = Number((Math.min(1, inkMassSum) * 100).toFixed(1));

  // 다중 컷(>= 2) 페이지에서 게터·테두리 여백이 16% 미만이면 답답함(과밀 질식) 경보
  const isClaustrophobic = n >= 2 && panelCoveragePct > 84;
  const deviation = Math.abs(panelCoveragePct - 72);
  const breathingScore = Math.max(
    30,
    Math.min(100, Math.round(100 - Math.max(0, deviation - 6) * 2.1)),
  );

  const summaryKo = isClaustrophobic
    ? `과밀 조판 주의 (칸 점유 ${panelCoveragePct}% · 여백 ${negativeSpacePct}%)`
    : `페이지 여백 호흡 ${breathingScore}점 (여백 ${negativeSpacePct}% · 먹밀도 ${weightedInkDensityPct}%)`;

  return {
    panelCoveragePct,
    negativeSpacePct,
    weightedInkDensityPct,
    breathingScore,
    isClaustrophobic,
    summaryKo,
  };
}

/**
 * 각 칸의 무게중심과 읽는 순서를 유지한 채, 페이지 점유율을 황금 호흡(`~74%`)으로 수축해 게터 여백을 확보한다.
 */
export function rebalanceContiPageBreathingWhitespace(
  cuts: readonly SketchCutCandidate[],
): {
  readonly nextCuts: readonly SketchCutCandidate[];
  readonly adjustedCount: number;
  readonly afterReport: ContiBreathingWhitespaceReport;
} {
  const before = auditContiNegativeSpaceBreathing(cuts);
  if (!before.isClaustrophobic || cuts.length === 0) {
    return {
      nextCuts: cuts,
      adjustedCount: 0,
      afterReport: before,
    };
  }

  const targetCoverage = 74;
  const linearScale = Math.max(
    0.78,
    Math.min(0.95, Math.sqrt(targetCoverage / Math.max(1, before.panelCoveragePct))),
  );

  const nextCuts: SketchCutCandidate[] = cuts.map((c) => {
    const cx = c.rect.x + c.rect.width * 0.5;
    const cy = c.rect.y + c.rect.height * 0.5;
    const nw = Number(Math.max(0.12, c.rect.width * linearScale).toFixed(4));
    const nh = Number(Math.max(0.12, c.rect.height * linearScale).toFixed(4));
    const nx = Number(Math.max(0.03, Math.min(0.97 - nw, cx - nw * 0.5)).toFixed(4));
    const ny = Number(Math.max(0.03, Math.min(0.97 - nh, cy - nh * 0.5)).toFixed(4));
    return {
      ...c,
      rect: { x: nx, y: ny, width: nw, height: nh },
    };
  });

  return {
    nextCuts,
    adjustedCount: nextCuts.length,
    afterReport: auditContiNegativeSpaceBreathing(nextCuts),
  };
}

export function exportContiWhitespaceGuideSvg(
  fileName: string,
  cuts: readonly SketchCutCandidate[],
): string {
  const report = auditContiNegativeSpaceBreathing(cuts);
  const w = 360;
  const h = 508;
  const rects = cuts
    .map((c, idx) => {
      const rx = (c.rect.x * w).toFixed(1);
      const ry = (c.rect.y * h).toFixed(1);
      const rw = (c.rect.width * w).toFixed(1);
      const rh = (c.rect.height * h).toFixed(1);
      return `<g data-cut="${idx + 1}">
  <rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="oklch(0.66 0.14 235)" fill-opacity="0.24" stroke="oklch(0.74 0.16 235)" stroke-width="1.6" />
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" data-generator="toonstudio-conti-whitespace-svg">`,
    `  <rect width="${w}" height="${h}" rx="8" fill="oklch(0.97 0.01 95)" />`,
    `  <text x="14" y="22" font-size="11" font-weight="800" fill="oklch(0.22 0.02 255)">${escapeXml(fileName || "콘티")} · ${escapeXml(report.summaryKo)}</text>`,
    rects,
    `</svg>`,
  ].join("\n");
}
