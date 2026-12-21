/**
 * 세로 스크롤 웹툰 컷 세로 비중(`panelHeightWeight`) 극적 위계 & 클라이맥스 스플래시 호흡 조율기(`.panel-weights.svg`).
 *
 * - 선할당 `Float64Array(n * 3)` `[tension, currentWeight, idealWeight]` 위에서
 *   텐션 `>= 82` 하이라이트 컷이 평범한 설명 컷과 똑같은 `1.0x` 세로 비중을 갖는 균일 격자 단조증을 진단하고,
 *   원본 픽셀과 대사 원문은 100% 보존한 채 하이라이트 스플래시(`1.48x`)·스타카토 리액션(`0.84x`) 위계를 부여한다.
 */
import type { PlotrDocumentState } from "./story-beat-types";

export interface PanelHeightHierarchyReport {
  readonly heightWeightCv: number;
  readonly tensionHeightCorrelationR: number;
  readonly flatClimaxCutIds: readonly string[];
  readonly hierarchyScore: number;
  readonly needsSplashHierarchy: boolean;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function idealWeightForCut(tension: number, panelType?: string): number {
  if (panelType === "scroll-action" || tension >= 85) return 1.52;
  if (panelType === "establishing" || tension >= 78) return 1.32;
  if (panelType === "eye-closeup" || tension <= 38) return 0.84;
  return 1.0;
}

export function analyzePanelHeightDramaticHierarchy(
  doc: PlotrDocumentState,
): PanelHeightHierarchyReport {
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const n = cuts.length;
  if (n === 0) {
    return {
      heightWeightCv: 0,
      tensionHeightCorrelationR: 1,
      flatClimaxCutIds: [],
      hierarchyScore: 100,
      needsSplashHierarchy: false,
      summaryKo: "컷 세로 스플래시 위계 대기 중",
    };
  }

  // 선할당 Float64Array(n * 3): [tension, currentWeight, idealWeight]
  const buf = new Float64Array(n * 3);
  const flatClimaxCutIds: string[] = [];
  let sumT = 0;
  let sumW = 0;

  for (let i = 0; i < n; i += 1) {
    const c = cuts[i]!;
    const t = c.tensionScore;
    const w = c.panelHeightWeight ?? 1.0;
    const ideal = idealWeightForCut(t, c.panelType);
    const base = i * 3;
    buf[base] = t;
    buf[base + 1] = w;
    buf[base + 2] = ideal;
    sumT += t;
    sumW += w;

    if (t >= 80 && w < 1.2) {
      flatClimaxCutIds.push(c.id);
    }
  }

  const meanT = sumT / n;
  const meanW = sumW / n;
  let varT = 0;
  let varW = 0;
  let covTW = 0;

  for (let i = 0; i < n; i += 1) {
    const dt = (buf[i * 3] ?? meanT) - meanT;
    const dw = (buf[i * 3 + 1] ?? meanW) - meanW;
    varT += dt * dt;
    varW += dw * dw;
    covTW += dt * dw;
  }

  const heightWeightCv = meanW > 0 ? Number((Math.sqrt(varW / n) / meanW).toFixed(3)) : 0;
  const denom = Math.sqrt(varT * varW);
  const tensionHeightCorrelationR =
    denom > 1e-6 ? Number((covTW / denom).toFixed(3)) : heightWeightCv > 0.08 ? 0.6 : 0;

  const needsSplashHierarchy =
    flatClimaxCutIds.length > 0 || (n >= 3 && heightWeightCv < 0.08);

  const hierarchyScore = Math.max(
    30,
    Math.min(
      100,
      Math.round(
        62 +
          Math.min(0.28, heightWeightCv) * 90 +
          Math.max(0, tensionHeightCorrelationR) * 18 -
          flatClimaxCutIds.length * 14,
      ),
    ),
  );

  const summaryKo = needsSplashHierarchy
    ? `균일 세로비 주의 (클라이맥스 스플래시 미적용 ${flatClimaxCutIds.length}컷 · CV ${heightWeightCv})`
    : `세로 스플래시 위계 ${hierarchyScore}점 (CV ${heightWeightCv} · 텐션 상관 r=${tensionHeightCorrelationR})`;

  return {
    heightWeightCv,
    tensionHeightCorrelationR,
    flatClimaxCutIds,
    hierarchyScore,
    needsSplashHierarchy,
    summaryKo,
  };
}

export function orchestrateDramaticPanelHeightHierarchy(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly adjustedCutCount: number;
  readonly afterReport: PanelHeightHierarchyReport;
} {
  let adjustedCutCount = 0;
  const nextCuts = doc.cuts.map((cut) => {
    const targetWeight = idealWeightForCut(cut.tensionScore, cut.panelType);
    const current = cut.panelHeightWeight ?? 1.0;
    if (Math.abs(current - targetWeight) < 0.04) return cut;
    adjustedCutCount += 1;
    return {
      ...cut,
      panelHeightWeight: targetWeight,
    };
  });

  const nextDocument: PlotrDocumentState = { ...doc, cuts: nextCuts };
  return {
    nextDocument,
    adjustedCutCount,
    afterReport: analyzePanelHeightDramaticHierarchy(nextDocument),
  };
}

export function exportPanelHeightHierarchySvg(
  title: string,
  doc: PlotrDocumentState,
): string {
  const report = analyzePanelHeightDramaticHierarchy(doc);
  const cuts = [...doc.cuts].sort((a, b) => a.orderIndex - b.orderIndex);
  const width = 540;
  const height = 206;
  const n = Math.max(1, cuts.length);
  const slotW = Math.min(82, Math.floor(460 / n));

  const bars = cuts
    .map((c, idx) => {
      const w = c.panelHeightWeight ?? 1.0;
      const cx = 52 + idx * slotW + slotW * 0.4;
      const barH = Math.max(18, Math.min(108, Math.round(w * 64)));
      const y = 168 - barH;
      const tone = w >= 1.25 ? "oklch(0.68 0.19 38)" : "oklch(0.66 0.15 235)";
      return `<g data-cut-id="${escapeXml(c.id)}">
  <rect x="${(cx - 13).toFixed(1)}" y="${y}" width="26" height="${barH}" rx="5" fill="${tone}" />
  <text x="${cx.toFixed(1)}" y="${y - 4}" text-anchor="middle" font-size="9" font-weight="700" fill="oklch(0.92 0.01 255)">${w.toFixed(2)}x</text>
  <text x="${cx.toFixed(1)}" y="184" text-anchor="middle" font-size="9.5" fill="oklch(0.78 0.02 255)">#${idx + 1}</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-panel-height-hierarchy-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="18" y="25" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">${escapeXml(title || "에피소드")} · 세로 컷 스플래시 높이 비중 위계도</text>`,
    `  <text x="18" y="42" font-size="10.5" fill="oklch(0.76 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <line x1="30" y1="168" x2="510" y2="168" stroke="oklch(0.32 0.02 255)" />`,
    bars,
    `</svg>`,
  ].join("\n");
}
