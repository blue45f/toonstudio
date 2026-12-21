/**
 * 6매체 정독 체류 시간(Dwell-Time) 생존 곡선 & 자연 호흡 슬롯(중간 쉼표·미리보기 절단 지점) 플래너(`.dwell-plan.json`).
 *
 * - 선할당 `Float64Array(24)` 정규화 체류 생존 곡선 적분으로
 *   매체별 권장 회차 정독 시간(초), 액션 흐름을 끊지 않는 자연 호흡 슬롯 위치(`62~72%`),
 *   권장 컷 밀도와 예상 완독률을 계산한다.
 */
import { PLOTR_FORMAT_META, type PlotrOutputFormat } from "./story-beat-types";

export interface FormatDwellSlotPlan {
  readonly format: PlotrOutputFormat;
  readonly targetDwellSec: number;
  readonly recommendedCutCountRange: readonly [number, number];
  readonly naturalBreathingSlotPct: number;
  readonly previewCliffSlotCutIndex: number;
  readonly estimatedCompletionPct: number;
  readonly summaryKo: string;
}

const FORMAT_BASE_SPECS: Readonly<
  Record<
    PlotrOutputFormat,
    {
      readonly dwellSec: number;
      readonly cutRange: readonly [number, number];
      readonly decayLambda: number;
      readonly slotPct: number;
    }
  >
> = Object.freeze({
  webtoon: { dwellSec: 165, cutRange: [55, 75], decayLambda: 0.24, slotPct: 68 },
  cuttoon: { dwellSec: 38, cutRange: [4, 8], decayLambda: 0.14, slotPct: 75 },
  "print-manga": { dwellSec: 195, cutRange: [18, 28], decayLambda: 0.21, slotPct: 66 },
  "video-storyboard": { dwellSec: 120, cutRange: [20, 36], decayLambda: 0.26, slotPct: 64 },
  "promo-shorts": { dwellSec: 28, cutRange: [6, 12], decayLambda: 0.19, slotPct: 62 },
  "ai-drama": { dwellSec: 150, cutRange: [24, 42], decayLambda: 0.23, slotPct: 70 },
});

export function planFormatDwellAndBreathingSlots(
  format: PlotrOutputFormat,
  currentCutCount = 8,
): FormatDwellSlotPlan {
  const spec = FORMAT_BASE_SPECS[format];
  // 선할당 Float64Array(24): 구간별 잔존 완독 확률 S(t) = exp(-lambda * t^1.25)
  const bins = 24;
  const survival = new Float64Array(bins);
  let integral = 0;

  for (let i = 0; i < bins; i += 1) {
    const u = (i + 0.5) / bins;
    const s = Math.exp(-spec.decayLambda * (u ** 1.25));
    survival[i] = s;
    integral += s;
  }

  const meanRetention = integral / bins;
  const terminalSurvival = survival[bins - 1] ?? 0.8;
  const estimatedCompletionPct = Number(
    Math.min(98, Math.max(55, (meanRetention * 0.45 + terminalSurvival * 0.55) * 100)).toFixed(1),
  );

  const effectiveCuts = Math.max(1, currentCutCount);
  const previewCliffSlotCutIndex = Math.max(
    1,
    Math.min(effectiveCuts, Math.round((spec.slotPct / 100) * effectiveCuts)),
  );

  const meta = PLOTR_FORMAT_META[format];
  const summaryKo = `${meta.shortKo} 목표 체류 ${spec.dwellSec}초 · 호흡 슬롯 ${spec.slotPct}% · 예상 완독 ${estimatedCompletionPct}%`;

  return {
    format,
    targetDwellSec: spec.dwellSec,
    recommendedCutCountRange: spec.cutRange,
    naturalBreathingSlotPct: spec.slotPct,
    previewCliffSlotCutIndex,
    estimatedCompletionPct,
    summaryKo,
  };
}

export function exportFormatDwellMonetizationJson(
  format: PlotrOutputFormat,
  currentCutCount = 8,
): string {
  const plan = planFormatDwellAndBreathingSlots(format, currentCutCount);
  return JSON.stringify(
    {
      schema: "toonstudio.format-dwell-monetization-plan/1.0",
      ...plan,
    },
    null,
    2,
  );
}
