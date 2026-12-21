/**
 * 6종 멀티 포맷(`9:24` 웹툰 · `1:1` 컷만화 · `B5` 출판 · `16:9` 영상 · `9:16` 쇼츠 · `2.39:1` 시네마) 간
 * 팬-앤-스캔 크롭 손실률 행렬 계산기 & OSMU 공용 세이프 액션 프레임 가이드(`.aspect-matrix.svg`) 출력기.
 *
 * - 선할당 `Float64Array(6 * 6)` 종횡비 보존율 행렬 $R_{i,j} = \min(a_i/a_j, a_j/a_i)$ 위에서
 *   현재 제작 포맷을 다른 5개 매체로 원소스 멀티유즈 전환할 때 잘려 나가는 여백 비율과 중앙 안전 구역을 산출한다.
 */
import { PLOTR_FORMAT_META, type PlotrOutputFormat } from "./story-beat-types";

export interface FormatConversionLossItem {
  readonly targetFormat: PlotrOutputFormat;
  readonly targetLabelKo: string;
  readonly aspectNumerical: number;
  readonly retainedAreaPct: number;
  readonly croppedAreaPct: number;
  readonly cropAxis: "vertical-top-bottom" | "horizontal-left-right" | "none";
}

export interface CrossFormatSafeAspectReport {
  readonly sourceFormat: PlotrOutputFormat;
  readonly sourceAspectNumerical: number;
  readonly conversions: readonly FormatConversionLossItem[];
  readonly meanOsmuRetentionPct: number;
  readonly universalSafeBoxWidthPct: number;
  readonly universalSafeBoxHeightPct: number;
  readonly summaryKo: string;
}

const ORDERED_FORMATS: readonly PlotrOutputFormat[] = [
  "webtoon",
  "cuttoon",
  "print-manga",
  "video-storyboard",
  "promo-shorts",
  "ai-drama",
];

const FORMAT_ASPECT_RATIO: Readonly<Record<PlotrOutputFormat, number>> =
  Object.freeze({
    webtoon: 9 / 24,
    cuttoon: 1,
    "print-manga": 182 / 257,
    "video-storyboard": 16 / 9,
    "promo-shorts": 9 / 16,
    "ai-drama": 2.39,
  });

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

export function analyzeCrossFormatAspectConversions(
  sourceFormat: PlotrOutputFormat,
): CrossFormatSafeAspectReport {
  const n = ORDERED_FORMATS.length;
  // 선할당 Float64Array(36): 전쌍 센터-크롭 면적 보존율 행렬
  const matrix = new Float64Array(n * n);
  for (let i = 0; i < n; i += 1) {
    const ai = FORMAT_ASPECT_RATIO[ORDERED_FORMATS[i]!];
    for (let j = 0; j < n; j += 1) {
      const aj = FORMAT_ASPECT_RATIO[ORDERED_FORMATS[j]!];
      matrix[i * n + j] = Math.min(ai / aj, aj / ai);
    }
  }

  const srcIdx = Math.max(0, ORDERED_FORMATS.indexOf(sourceFormat));
  const srcAspect = FORMAT_ASPECT_RATIO[sourceFormat];
  const conversions: FormatConversionLossItem[] = [];
  let sumRetained = 0;

  for (let j = 0; j < n; j += 1) {
    const fmt = ORDERED_FORMATS[j]!;
    const aj = FORMAT_ASPECT_RATIO[fmt];
    const ratio = matrix[srcIdx * n + j] ?? 1;
    const retainedAreaPct = Math.round(ratio * 100);
    const croppedAreaPct = Math.max(0, 100 - retainedAreaPct);
    sumRetained += retainedAreaPct;

    let cropAxis: FormatConversionLossItem["cropAxis"] = "none";
    if (Math.abs(aj - srcAspect) > 1e-3) {
      cropAxis = aj > srcAspect ? "vertical-top-bottom" : "horizontal-left-right";
    }

    conversions.push({
      targetFormat: fmt,
      targetLabelKo: PLOTR_FORMAT_META[fmt].shortKo,
      aspectNumerical: Number(aj.toFixed(3)),
      retainedAreaPct,
      croppedAreaPct,
      cropAxis,
    });
  }

  const meanOsmuRetentionPct = Math.round(sumRetained / n);
  // 주요 세로/가로 매체 전환 시 인물 얼굴·말풍선이 절대 잘리지 않는 중앙 교집합 안전 박스(%)
  const universalSafeBoxWidthPct = srcAspect > 1.3 ? 54 : 78;
  const universalSafeBoxHeightPct = srcAspect < 0.7 ? 52 : 76;

  const summaryKo = `${PLOTR_FORMAT_META[sourceFormat].shortKo}(${PLOTR_FORMAT_META[sourceFormat].aspectRatioCode}) 기준 6매체 평균 화면 보존 ${meanOsmuRetentionPct}% · 공용 세이프존 ${universalSafeBoxWidthPct}×${universalSafeBoxHeightPct}%`;

  return {
    sourceFormat,
    sourceAspectNumerical: Number(srcAspect.toFixed(3)),
    conversions,
    meanOsmuRetentionPct,
    universalSafeBoxWidthPct,
    universalSafeBoxHeightPct,
    summaryKo,
  };
}

export function exportCrossFormatSafeReticleSvg(
  sourceFormat: PlotrOutputFormat,
): string {
  const report = analyzeCrossFormatAspectConversions(sourceFormat);
  const width = 540;
  const height = 248;
  const cx = 148;
  const cy = 136;
  const baseBoxH = 148;
  const baseBoxW = Math.min(
    236,
    Math.max(62, Math.round(baseBoxH * report.sourceAspectNumerical)),
  );
  const safeW = Math.round((baseBoxW * report.universalSafeBoxWidthPct) / 100);
  const safeH = Math.round((baseBoxH * report.universalSafeBoxHeightPct) / 100);

  const bars = report.conversions
    .map((item, idx) => {
      const y = 66 + idx * 28;
      const barW = Math.max(8, Math.round((item.retainedAreaPct / 100) * 140));
      const tone =
        item.retainedAreaPct >= 65
          ? "oklch(0.68 0.17 175)"
          : "oklch(0.72 0.17 65)";
      return `<g data-format="${item.targetFormat}">
  <text x="292" y="${y + 11}" font-size="10" font-weight="700" fill="oklch(0.90 0.01 255)">${escapeXml(item.targetLabelKo)}</text>
  <rect x="352" y="${y + 1}" width="${barW}" height="12" rx="4" fill="${tone}" />
  <text x="502" y="${y + 11}" font-size="9.5" fill="oklch(0.78 0.03 255)">${item.retainedAreaPct}%</text>
</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-aspect-reticle-svg">`,
    `  <rect width="${width}" height="${height}" rx="12" fill="oklch(0.15 0.015 255)" />`,
    `  <text x="18" y="25" font-size="13" font-weight="800" fill="oklch(0.96 0.01 255)">6매체 OSMU 화면비 크롭 보존율 &amp; 공용 세이프 액션 레티클</text>`,
    `  <text x="18" y="42" font-size="10.5" fill="oklch(0.76 0.03 255)">${escapeXml(report.summaryKo)}</text>`,
    `  <rect x="${cx - baseBoxW / 2}" y="${cy - baseBoxH / 2}" width="${baseBoxW}" height="${baseBoxH}" fill="oklch(0.22 0.02 255)" stroke="oklch(0.62 0.18 250)" stroke-width="1.8" />`,
    `  <rect x="${cx - safeW / 2}" y="${cy - safeH / 2}" width="${safeW}" height="${safeH}" fill="oklch(0.68 0.17 175)" fill-opacity="0.14" stroke="oklch(0.68 0.17 175)" stroke-dasharray="4 2" stroke-width="1.4" />`,
    `  <line x1="${cx - 8}" y1="${cy}" x2="${cx + 8}" y2="${cy}" stroke="oklch(0.86 0.15 80)" />`,
    `  <line x1="${cx}" y1="${cy - 8}" x2="${cx}" y2="${cy + 8}" stroke="oklch(0.86 0.15 80)" />`,
    bars,
    `</svg>`,
  ].join("\n");
}
