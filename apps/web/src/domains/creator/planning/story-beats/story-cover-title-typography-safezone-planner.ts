/**
 * 대표 썸네일·표지 타이틀 로고 세이프존(플랫폼 UP/신작/연령 뱃지 비가림 구역) &
 * 160px 모바일 격자 다운샘플 획 생존성·2행 어절 균형 타이포그래피 플래너(`.title-safezone.svg`).
 *
 * - 선할당 `Float64Array(n * 3)` 글자별 `[emWidth, strokeComplexity, cumulativeEm]` 버퍼에서
 *   어절 경계 기준 상·하 2행 시각 폭 편차(`|w_top - w_bottom|`)를 최소화하고,
 *   160px 모바일 썸네일 축소 시 최소 획 두께(`>= 3.2px`) 생존 여부를 계산한다.
 */
import { PLOTR_FORMAT_META, type PlotrOutputFormat } from "./story-beat-types";

export interface CoverTitleSafezonePlan {
  readonly format: PlotrOutputFormat;
  readonly normalizedTitle: string;
  readonly topLine: string;
  readonly bottomLine: string;
  readonly lineBalanceScore: number;
  readonly topBadgeDeadzonePct: number;
  readonly bottomCounterDeadzonePct: number;
  readonly safeTitleTopPct: number;
  readonly safeTitleBottomPct: number;
  readonly safeHorizontalInsetPct: number;
  readonly estimatedStrokePxAt160Thumb: number;
  readonly isThumbLegible: boolean;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

function charVisualEmAndStroke(ch: string): readonly [number, number] {
  const code = ch.codePointAt(0) ?? 32;
  if (ch === " ") return [0.34, 1];
  // 한글 음절 가..힣: 초·중·종성 유무로 획 밀도 추정
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    return [1.0, jong > 0 ? 1.28 : 1.05];
  }
  if ((code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a)) {
    return [0.68, 1.0];
  }
  return [0.58, 0.95];
}

export function planCoverTitleTypographySafezone(
  format: PlotrOutputFormat,
  rawTitle: string,
): CoverTitleSafezonePlan {
  const normalizedTitle = rawTitle.trim().replace(/\s+/gu, " ") || "신작 대표 타이틀";
  const chars = Array.from(normalizedTitle);
  const n = chars.length;

  // 선할당 Float64Array(n * 3): [emWidth, strokeComplexity, cumulativeEm]
  const metrics = new Float64Array(Math.max(1, n) * 3);
  let totalEm = 0;
  let maxComplexity = 1;

  for (let i = 0; i < n; i += 1) {
    const [em, comp] = charVisualEmAndStroke(chars[i]!);
    totalEm += em;
    if (comp > maxComplexity) maxComplexity = comp;
    const base = i * 3;
    metrics[base] = em;
    metrics[base + 1] = comp;
    metrics[base + 2] = totalEm;
  }

  let topLine = normalizedTitle;
  let bottomLine = "";
  let lineBalanceScore = 100;

  if (totalEm > 7.5 && n >= 6) {
    const halfEm = totalEm * 0.5;
    let bestSplit = Math.floor(n * 0.5);
    let bestCost = Number.POSITIVE_INFINITY;

    for (let i = 2; i < n - 1; i += 1) {
      const leftEm = metrics[(i - 1) * 3 + 2] ?? halfEm;
      const rightEm = totalEm - leftEm;
      const isSpaceBoundary = chars[i] === " ";
      const imbalance = Math.abs(leftEm - rightEm);
      const cost = imbalance + (isSpaceBoundary ? 0 : 1.15);
      if (cost < bestCost) {
        bestCost = cost;
        bestSplit = i;
      }
    }

    topLine = chars.slice(0, bestSplit).join("").trim();
    bottomLine = chars.slice(bestSplit).join("").trim();
    const topRatio = Math.max(0.1, (metrics[(bestSplit - 1) * 3 + 2] ?? halfEm) / Math.max(1, totalEm));
    lineBalanceScore = Math.max(55, Math.min(100, Math.round(100 - Math.abs(topRatio - 0.48) * 110)));
  }

  const isVertical = format === "webtoon" || format === "promo-shorts" || format === "print-manga";
  const topBadgeDeadzonePct = isVertical ? 15 : 12;
  const bottomCounterDeadzonePct = isVertical ? 12 : 10;
  const safeTitleTopPct = isVertical ? 60 : 62;
  const safeTitleBottomPct = 100 - bottomCounterDeadzonePct;
  const safeHorizontalInsetPct = isVertical ? 8 : 10;

  const maxLineEm = Math.max(
    3.5,
    bottomLine
      ? Math.max(Array.from(topLine).length * 0.92, Array.from(bottomLine).length * 0.92)
      : totalEm,
  );
  // 160px 썸네일 가로폭의 84% 안전폭 안에서 글자당 픽셀과 획 두께 계산
  const glyphPxAt160 = (160 * (1 - (safeHorizontalInsetPct * 2) / 100)) / maxLineEm;
  const estimatedStrokePxAt160Thumb = Number(((glyphPxAt160 * 0.24) / maxComplexity).toFixed(2));
  const isThumbLegible = estimatedStrokePxAt160Thumb >= 3.2;

  const meta = PLOTR_FORMAT_META[format];
  const summaryKo = isThumbLegible
    ? `${meta.shortKo} 로고 세이프 ${safeTitleTopPct}~${safeTitleBottomPct}% · 160px 획 ${estimatedStrokePxAt160Thumb}px`
    : `${meta.shortKo} 썸네일 획 뭉개짐 주의 (${estimatedStrokePxAt160Thumb}px < 3.2px · 2행 개행 권장)`;

  return {
    format,
    normalizedTitle,
    topLine,
    bottomLine,
    lineBalanceScore,
    topBadgeDeadzonePct,
    bottomCounterDeadzonePct,
    safeTitleTopPct,
    safeTitleBottomPct,
    safeHorizontalInsetPct,
    estimatedStrokePxAt160Thumb,
    isThumbLegible,
    summaryKo,
  };
}

export function exportCoverTitleSafezoneBlueprintSvg(
  format: PlotrOutputFormat,
  rawTitle: string,
): string {
  const plan = planCoverTitleTypographySafezone(format, rawTitle);
  const w = 360;
  const h = format === "cuttoon" ? 360 : format === "video-storyboard" || format === "ai-drama" ? 220 : 480;
  const topDeadH = Math.round((plan.topBadgeDeadzonePct / 100) * h);
  const botDeadY = Math.round(((100 - plan.bottomCounterDeadzonePct) / 100) * h);
  const safeX = Math.round((plan.safeHorizontalInsetPct / 100) * w);
  const safeW = w - safeX * 2;
  const safeY = Math.round((plan.safeTitleTopPct / 100) * h);
  const safeH = Math.max(32, botDeadY - safeY);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" data-generator="toonstudio-cover-title-safezone-svg">`,
    `  <rect width="${w}" height="${h}" rx="12" fill="oklch(0.18 0.02 255)" />`,
    `  <rect x="0" y="0" width="${w}" height="${topDeadH}" fill="oklch(0.62 0.19 25)" fill-opacity="0.24" />`,
    `  <text x="14" y="${Math.max(16, Math.round(topDeadH * 0.62))}" font-size="11" font-weight="700" fill="oklch(0.86 0.11 35)">상단 플랫폼 UP·신작·연령 뱃지 금지 구역 (${plan.topBadgeDeadzonePct}%)</text>`,
    `  <rect x="${safeX}" y="${safeY}" width="${safeW}" height="${safeH}" rx="8" fill="oklch(0.68 0.15 160)" fill-opacity="0.18" stroke="oklch(0.76 0.16 160)" stroke-width="1.8" stroke-dasharray="6 4" />`,
    `  <text x="${Math.round(w * 0.5)}" y="${safeY + Math.round(safeH * 0.44)}" text-anchor="middle" font-size="15" font-weight="800" fill="oklch(0.97 0.01 95)">${escapeXml(plan.topLine)}</text>`,
    plan.bottomLine
      ? `  <text x="${Math.round(w * 0.5)}" y="${safeY + Math.round(safeH * 0.78)}" text-anchor="middle" font-size="15" font-weight="800" fill="oklch(0.97 0.01 95)">${escapeXml(plan.bottomLine)}</text>`
      : "",
    `  <rect x="0" y="${botDeadY}" width="${w}" height="${h - botDeadY}" fill="oklch(0.62 0.19 25)" fill-opacity="0.22" />`,
    `  <text x="14" y="${h - 10}" font-size="10" fill="oklch(0.84 0.04 255)">${escapeXml(plan.summaryKo)}</text>`,
    `</svg>`,
  ]
    .filter(Boolean)
    .join("\n");
}
