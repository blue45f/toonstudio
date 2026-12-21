/**
 * 손그림 콘티 컷 종횡비·상대 면적 기반 카메라 프레이밍(익스트림 슬릿 / 바스트 대화 / 와이드 설정 / 세로 액션) 자동 분류기,
 * 페이지 시각 무게중심(2D Visual Center of Mass) & 와플 격자 단조증(Area Gini Contrast) 감사기,
 * 겹침 0.0000 보장 클라이맥스 면적 계층 리밸런서 및 연출 샷 스케일 설계도(`.svg`).
 */
import { renumberSketchCuts, type SketchCutCandidate } from "../studio-sketch-storyboard";
import { regularizeContiPanelGrid } from "./story-conti-panel-grid-regularizer";

export type InferredContiShotScaleId =
  | "slit-eye-closeup"
  | "bust-dialogue"
  | "wide-establishing"
  | "vertical-scroll-action"
  | "hero-splash";

export interface ClassifiedContiPanelEntry {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly aspectRatio: number;
  readonly areaSharePct: number;
  readonly shotScaleId: InferredContiShotScaleId;
  readonly shotScaleLabelKo: string;
}

export interface ContiPageVisualEquilibriumReport {
  readonly panelCount: number;
  readonly centerOfMassX: number;
  readonly centerOfMassY: number;
  readonly centerDriftDistance: number;
  readonly areaGiniContrast: number;
  readonly isMonotonousWaffleGrid: boolean;
  readonly hierarchyScore: number;
  readonly panels: readonly ClassifiedContiPanelEntry[];
  readonly summaryKo: string;
}

const SHOT_SCALE_LABELS: Readonly<Record<InferredContiShotScaleId, string>> = Object.freeze({
  "slit-eye-closeup": "아이 슬릿 클로즈업",
  "bust-dialogue": "바스트 대화 컷",
  "wide-establishing": "와이드 공간 설정샷",
  "vertical-scroll-action": "세로 롱 액션 컷",
  "hero-splash": "클라이맥스 대컷(Splash)",
});

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function classifyPanelShotScale(
  aspectRatio: number,
  areaShare: number,
  panelCount: number,
): InferredContiShotScaleId {
  const expectedEqualShare = 1 / Math.max(1, panelCount);
  if (areaShare >= Math.max(0.36, expectedEqualShare * 1.65)) return "hero-splash";
  if (aspectRatio >= 2.35) return "slit-eye-closeup";
  if (aspectRatio >= 1.55) return "wide-establishing";
  if (aspectRatio <= 0.62) return "vertical-scroll-action";
  return "bust-dialogue";
}

/**
 * 콘티 페이지 컷 배열의 면적 가중 2D 시각 무게중심(CoM), 면적 지니 계수(와플 격자 단조증),
 * 컷별 종횡비 기반 권장 카메라 샷 스케일을 선할당 `Float64Array`로 정량 분석한다.
 */
export function analyzeContiPageVisualEquilibrium(
  cuts: readonly SketchCutCandidate[],
): ContiPageVisualEquilibriumReport {
  const n = cuts.length;
  if (n === 0) {
    return {
      panelCount: 0,
      centerOfMassX: 0.5,
      centerOfMassY: 0.5,
      centerDriftDistance: 0,
      areaGiniContrast: 0,
      isMonotonousWaffleGrid: false,
      hierarchyScore: 100,
      panels: [],
      summaryKo: "감지된 콘티 컷이 없어요.",
    };
  }

  const areas = new Float64Array(n);
  const aspects = new Float64Array(n);
  let totalArea = 0;
  let weightedCx = 0;
  let weightedCy = 0;

  for (let i = 0; i < n; i += 1) {
    const r = cuts[i]!.rect;
    const inkBoost = 1 + (cuts[i]!.inkRatio ?? 0.15) * 0.35;
    const area = Math.max(1e-5, r.width * r.height);
    const visualMass = area * inkBoost;
    areas[i] = area;
    aspects[i] = r.width / Math.max(1e-4, r.height);
    totalArea += visualMass;
    weightedCx += (r.x + r.width * 0.5) * visualMass;
    weightedCy += (r.y + r.height * 0.5) * visualMass;
  }

  const comX = Number((weightedCx / Math.max(1e-6, totalArea)).toFixed(3));
  const comY = Number((weightedCy / Math.max(1e-6, totalArea)).toFixed(3));
  const centerDriftDistance = Number(Math.hypot(comX - 0.5, comY - 0.52).toFixed(3));

  // 면적 지니 계수 계산 (와플 격자 단조증: 모든 칸 면적이 거의 같아 Gini < 0.055 인 경우)
  const sortedAreas = new Float64Array(areas).sort();
  let rawAreaSum = 0;
  let giniWeighted = 0;
  for (let i = 0; i < n; i += 1) {
    const a = sortedAreas[i]!;
    rawAreaSum += a;
    giniWeighted += (2 * (i + 1) - n - 1) * a;
  }
  const areaGiniContrast =
    n > 1 && rawAreaSum > 0
      ? Number(Math.max(0, giniWeighted / (n * rawAreaSum)).toFixed(3))
      : 0.18;

  const isMonotonousWaffleGrid = n >= 3 && areaGiniContrast < 0.06;

  const panels: ClassifiedContiPanelEntry[] = cuts.map((cut, idx) => {
    const share = rawAreaSum > 0 ? (areas[idx]! / rawAreaSum) : 1 / n;
    const shotScaleId = classifyPanelShotScale(aspects[idx]!, share, n);
    return {
      cutId: cut.id,
      cutNumber: idx + 1,
      aspectRatio: Number(aspects[idx]!.toFixed(2)),
      areaSharePct: Math.round(share * 100),
      shotScaleId,
      shotScaleLabelKo: SHOT_SCALE_LABELS[shotScaleId],
    };
  });

  const distinctShots = new Set(panels.map((p) => p.shotScaleId)).size;
  const giniBonus = Math.min(34, Math.round((areaGiniContrast / 0.20) * 34));
  const varietyBonus = Math.min(24, distinctShots * 8);
  const balancePenalty = Math.round(Math.max(0, centerDriftDistance - 0.08) * 110);
  const wafflePenalty = isMonotonousWaffleGrid ? 18 : 0;
  const hierarchyScore = Math.max(
    22,
    Math.min(100, 48 + giniBonus + varietyBonus - balancePenalty - wafflePenalty),
  );

  const summaryKo = isMonotonousWaffleGrid
    ? `균일 와플 격자 감지(Gini ${areaGiniContrast}) · 클라이맥스 대컷 강약 조율 권장`
    : `연출 계층 ${hierarchyScore}점 · 면적 대비 ${areaGiniContrast} · 무게중심(${comX}, ${comY})`;

  return {
    panelCount: n,
    centerOfMassX: comX,
    centerOfMassY: comY,
    centerDriftDistance,
    areaGiniContrast,
    isMonotonousWaffleGrid,
    hierarchyScore,
    panels,
    summaryKo,
  };
}

export interface RebalancedContiHierarchyResult {
  readonly nextCuts: readonly SketchCutCandidate[];
  readonly beforeReport: ContiPageVisualEquilibriumReport;
  readonly afterReport: ContiPageVisualEquilibriumReport;
}

/**
 * 와플 격자처럼 면적이 단조로운 콘티 페이지의 단(Row) 및 칸 폭에 황금 강약 계층(도입 압축 · 후반 75% 클라이맥스 대컷 확장)을
 * 부여하면서 모든 칸 여백을 정렬하고 겹침 `0.0000` 불변식을 보장한다.
 */
export function rebalanceContiDramaticPanelHierarchy(
  cuts: readonly SketchCutCandidate[],
): RebalancedContiHierarchyResult {
  const beforeReport = analyzeContiPageVisualEquilibrium(cuts);
  if (cuts.length < 2) {
    return { nextCuts: cuts, beforeReport, afterReport: beforeReport };
  }

  // 먼저 기본 레일 규격화로 행 클러스터를 정렬한 뒤 행별·열별 극적 가중치를 재분배한다.
  const baseGrid = regularizeContiPanelGrid(cuts);
  const reg = baseGrid.regularizedCuts;

  // Y 시작점 기준 행 그룹핑
  const rows: SketchCutCandidate[][] = [];
  for (const cut of reg) {
    const existingRow = rows.find((r) => Math.abs(r[0]!.rect.y - cut.rect.y) < 0.02);
    if (existingRow) existingRow.push(cut);
    else rows.push([cut]);
  }

  const rowCount = rows.length;
  const climaxRowIdx = Math.max(0, Math.min(rowCount - 1, Math.floor(rowCount * 0.72)));
  const rowWeights = new Float64Array(rowCount);
  let weightSum = 0;
  for (let r = 0; r < rowCount; r += 1) {
    const w = r === climaxRowIdx ? 1.58 : r === 0 ? 0.74 : 0.92;
    rowWeights[r] = w;
    weightSum += w;
  }

  const marginX = 0.04;
  const marginY = 0.04;
  const gutterX = 0.022;
  const gutterY = 0.026;
  const usableW = 1 - marginX * 2;
  const usableH = 1 - marginY * 2 - Math.max(0, rowCount - 1) * gutterY;

  const rebuilt: SketchCutCandidate[] = [];
  let cursorY = marginY;
  rows.forEach((rowCuts, rIdx) => {
    const rowH = usableH * ((rowWeights[rIdx] ?? 1) / Math.max(1e-6, weightSum));
    const cols = rowCuts.length;
    const colWeights = new Float64Array(cols);
    let colSum = 0;
    for (let c = 0; c < cols; c += 1) {
      const isFocalCol = rIdx === climaxRowIdx ? c === cols - 1 : c === 0;
      const cw = cols === 1 ? 1 : isFocalCol ? 1.42 : 0.78;
      colWeights[c] = cw;
      colSum += cw;
    }
    const rowUsableW = usableW - Math.max(0, cols - 1) * gutterX;
    let cursorX = marginX;
    rowCuts.forEach((cut, cIdx) => {
      const cellW = rowUsableW * ((colWeights[cIdx] ?? 1) / Math.max(1e-6, colSum));
      rebuilt.push(
        Object.freeze({
          ...cut,
          source: "manual" as const,
          rect: Object.freeze({
            x: Number(cursorX.toFixed(4)),
            y: Number(cursorY.toFixed(4)),
            width: Number(cellW.toFixed(4)),
            height: Number(rowH.toFixed(4)),
          }),
        }),
      );
      cursorX += cellW + gutterX;
    });
    cursorY += rowH + gutterY;
  });

  const nextCuts = renumberSketchCuts(rebuilt);
  return {
    nextCuts,
    beforeReport,
    afterReport: analyzeContiPageVisualEquilibrium(nextCuts),
  };
}

/**
 * 컷별 카메라 샷 스케일 라벨, Z-오더 시선 궤적, 페이지 시각 무게중심(CoM) 십자선을
 * 순수 OKLCH 연출 청사진(`.svg`)으로 출고한다.
 */
export function exportContiShotScaleBlueprintSvg(
  pageTitle: string,
  cuts: readonly SketchCutCandidate[],
): string {
  const report = analyzeContiPageVisualEquilibrium(cuts);
  const width = 620;
  const height = 860;
  const padTop = 64;
  const stageW = width - 48;
  const stageH = height - padTop - 36;
  const ox = 24;

  const boxes: string[] = [];
  const centers: string[] = [];
  cuts.forEach((cut, idx) => {
    const p = report.panels[idx]!;
    const x = Number((ox + cut.rect.x * stageW).toFixed(1));
    const y = Number((padTop + cut.rect.y * stageH).toFixed(1));
    const w = Number((cut.rect.width * stageW).toFixed(1));
    const h = Number((cut.rect.height * stageH).toFixed(1));
    const cx = Number((x + w * 0.5).toFixed(1));
    const cy = Number((y + h * 0.5).toFixed(1));
    centers.push(`${cx},${cy}`);
    const isHero = p.shotScaleId === "hero-splash";
    const stroke = isHero ? "oklch(0.56 0.20 28)" : "oklch(0.54 0.16 248)";

    boxes.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="oklch(0.96 0.01 248)" fill-opacity="0.55" stroke="${stroke}" stroke-width="${isHero ? "2.6" : "1.8"}" />`,
      `<text x="${(x + 10).toFixed(1)}" y="${(y + 20).toFixed(1)}" font-size="11" font-weight="700" fill="${stroke}">#${p.cutNumber} ${escapeXml(p.shotScaleLabelKo)} (${p.areaSharePct}%)</text>`,
    );
  });

  const comPxX = Number((ox + report.centerOfMassX * stageW).toFixed(1));
  const comPxY = Number((padTop + report.centerOfMassY * stageH).toFixed(1));

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-conti-equilibrium-svg">`,
    `<rect width="${width}" height="${height}" rx="14" fill="oklch(0.99 0.003 250)" />`,
    `<text x="24" y="28" font-size="14" font-weight="700" fill="oklch(0.20 0.02 255)">${escapeXml(pageTitle || "콘티 페이지")} · 샷 스케일 계층 &amp; 시각 무게중심 설계도</text>`,
    `<text x="24" y="46" font-size="11" fill="oklch(0.44 0.02 255)">${escapeXml(report.summaryKo)}</text>`,
    ...boxes,
    centers.length > 1
      ? `<polyline fill="none" stroke="oklch(0.60 0.17 160)" stroke-width="2" stroke-dasharray="5 4" points="${centers.join(" ")}" />`
      : "",
    `<circle cx="${comPxX}" cy="${comPxY}" r="8" fill="none" stroke="oklch(0.56 0.20 28)" stroke-width="2" />`,
    `<line x1="${comPxX - 13}" y1="${comPxY}" x2="${comPxX + 13}" y2="${comPxY}" stroke="oklch(0.56 0.20 28)" stroke-width="1.6" />`,
    `<line x1="${comPxX}" y1="${comPxY - 13}" x2="${comPxX}" y2="${comPxY + 13}" stroke="oklch(0.56 0.20 28)" stroke-width="1.6" />`,
    `</svg>`,
  ].join("\n");
}
