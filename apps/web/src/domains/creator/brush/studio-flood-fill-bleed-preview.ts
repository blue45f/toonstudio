/**
 * studio-flood-fill-bleed-preview.ts
 *
 * Pure geometric model for Flood Fill / Color Assist (채색 보조):
 * - Visualizes live area expansion / bleed range (`expansionPx` + `tolerance`)
 * - Visualizes lineart gap sealing (`closeGapPx`)
 * - Flags leak risk when wide expansion/tolerance is paired with 0px gap closing
 */

import { toleranceToPercent } from "../studio-colordrop-gesture";
import type { StudioAdvancedFillSettings } from "../fill/advanced-fill-settings";

import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

/** 문구를 화면 언어로 고르고 값을 끼운다. 넘기지 않으면 한국어로 적는다. */
type Say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => string;
const koreanOnly: Say = (ko, _en, values) => formatI18nTemplate(ko, values);

export type FloodFillBleedRiskLevel = "safe" | "moderate" | "wide";

export interface StudioFloodFillBleedPreviewMetrics {
  readonly baseRadiusSvg: number;
  readonly bleedRingRadiusSvg: number;
  readonly gapBridgeStrokeWidthSvg: number;
  readonly gapSealed: boolean;
  readonly tolerancePercent: number;
  readonly bleedDeltaPx: number;
  readonly riskLevel: FloodFillBleedRiskLevel;
  readonly summaryText: string;
}

export function computeStudioFloodFillBleedPreview(
  settings: Pick<
    StudioAdvancedFillSettings,
    "tolerance" | "expansionPx" | "closeGapPx" | "antiAlias" | "leakGuard"
  >,
  say: Say = koreanOnly,
): StudioFloodFillBleedPreviewMetrics {
  const baseRadiusSvg = 22;
  const tolerancePercent = toleranceToPercent(settings.tolerance);
  const expansionPx = Number.isFinite(settings.expansionPx) ? settings.expansionPx : 0;
  const closeGapPx = Number.isFinite(settings.closeGapPx) ? Math.max(0, settings.closeGapPx) : 0;

  const rawDeltaSvg = expansionPx * 0.65 + (tolerancePercent / 100) * 3.5;
  const clampedDeltaSvg = Math.max(-9, Math.min(11, rawDeltaSvg));
  const bleedRingRadiusSvg = Math.round((baseRadiusSvg + clampedDeltaSvg) * 10) / 10;

  const gapSealed = closeGapPx > 0;
  const gapBridgeStrokeWidthSvg = gapSealed
    ? Math.round(Math.min(7.5, 1.5 + closeGapPx * 0.3) * 10) / 10
    : 0;

  let riskLevel: FloodFillBleedRiskLevel = "safe";
  if ((tolerancePercent >= 65 || expansionPx >= 8) && closeGapPx === 0) {
    riskLevel = "wide";
  } else if (tolerancePercent >= 45 || expansionPx >= 4) {
    riskLevel = "moderate";
  }

  const expansionPhrase =
    expansionPx > 0
      ? say("선 안쪽 +{px}px 번짐", "Spreads +{px}px under the lines", { px: expansionPx })
      : expansionPx < 0
        ? say("경계 안쪽 {px}px 축소", "Stops {px}px inside the lines", { px: expansionPx })
        : say("경계 정밀 밀착", "Meets the lines exactly", {});
  const gapPhrase = gapSealed ? say("틈 닫기 {px}px", "Close gaps {px}px", { px: closeGapPx }) : say("틈 닫기 꺼짐", "Close gaps off", {});

  return {
    baseRadiusSvg,
    bleedRingRadiusSvg,
    gapBridgeStrokeWidthSvg,
    gapSealed,
    tolerancePercent,
    bleedDeltaPx: expansionPx,
    riskLevel,
    summaryText: `${expansionPhrase} · ${gapPhrase} · ${say("오차 {percent}%", "Tolerance {percent}%", { percent: tolerancePercent })}`,
  };
}
