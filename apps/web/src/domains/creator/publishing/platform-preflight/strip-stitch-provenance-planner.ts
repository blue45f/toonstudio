/**
 * 멀티 폭 세로 스트립 스티처(800px 글로벌 캔버스 / 690px / 720px / 무분할 롱 PNG) ·
 * 컷별 리롤 큐 · 플랫폼 AI 출처(C2PA / SynthID) 제출 정책 점검 플래너.
 *
 * - 외부 상용 서비스 코드·상표 의존 없는 100% 클린룸 순수 도메인 모듈.
 * - `smart-cut-safe-slicer.ts`의 말풍선·눈높이 보호 거터 최소선 분할 엔진과 결합한다.
 */

import type { EpisodeCutInput } from "./platform-publishing-specs";
import { planSmartCutSafeSlices, type SmartCutSafeSlicerPlan } from "./smart-cut-safe-slicer";

export type StripStitchPresetId =
  | "global-canvas-800"
  | "kr-mobile-690"
  | "page-hybrid-720"
  | "continuous-long-png";

export type StripBundleFormatId = "sliced-png-zip" | "long-vertical-png" | "storyboard-pdf" | "layered-psd";

export interface StripStitchPresetSpec {
  readonly id: StripStitchPresetId;
  readonly labelKo: string;
  readonly targetWidthPx: number;
  readonly maxSliceHeightPx: number | null;
  readonly defaultInterCutGutterPx: number;
  readonly bundleFormats: readonly StripBundleFormatId[];
  readonly notesKo: string;
}

export interface AiProvenanceChecklistInput {
  readonly humanAuthoredDirectionVerified: boolean;
  readonly preserveC2paAndWatermarkOnExport: boolean;
  readonly platformAiPolicyReviewed: boolean;
}

export interface StripStitchPackagePlan {
  readonly preset: StripStitchPresetSpec;
  readonly totalInputCuts: number;
  readonly normalizedTotalHeightPx: number;
  readonly totalOutputFiles: number;
  readonly slicePlan: SmartCutSafeSlicerPlan | null;
  readonly rerollQueuedCutIds: readonly string[];
  readonly provenanceReady: boolean;
  readonly provenanceMissingReasonsKo: readonly string[];
  readonly packageSummaryKo: string;
}

export const STRIP_STITCH_PRESETS: readonly StripStitchPresetSpec[] = Object.freeze([
  {
    id: "global-canvas-800",
    labelKo: "글로벌 웹툰 캔버스 (800×1,280px 슬라이스)",
    targetWidthPx: 800,
    maxSliceHeightPx: 1280,
    defaultInterCutGutterPx: 140,
    bundleFormats: ["sliced-png-zip", "storyboard-pdf", "layered-psd"],
    notesKo: "폭 800px 고정 · 1,280px 말풍선·눈높이 안전 슬라이스 ZIP + 페이지 PDF",
  },
  {
    id: "kr-mobile-690",
    labelKo: "국내 모바일 표준 (690×2,000px 슬라이스)",
    targetWidthPx: 690,
    maxSliceHeightPx: 2000,
    defaultInterCutGutterPx: 120,
    bundleFormats: ["sliced-png-zip", "layered-psd"],
    notesKo: "폭 690px 리샘플링 · 2,000px 이하 거터 최소선 분할",
  },
  {
    id: "page-hybrid-720",
    labelKo: "페이지·스크롤 겸용 (720×2,000px 슬라이스)",
    targetWidthPx: 720,
    maxSliceHeightPx: 2000,
    defaultInterCutGutterPx: 130,
    bundleFormats: ["sliced-png-zip", "storyboard-pdf"],
    notesKo: "폭 720px 고정 · sRGB 색공간 및 대사 여백 유지",
  },
  {
    id: "continuous-long-png",
    labelKo: "무분할 세로 마스터 롱 PNG + 컷별 ZIP",
    targetWidthPx: 800,
    maxSliceHeightPx: null,
    defaultInterCutGutterPx: 160,
    bundleFormats: ["long-vertical-png", "sliced-png-zip", "storyboard-pdf", "layered-psd"],
    notesKo: "피칭·검수용 단일 세로 스트립 PNG 1장 + 개별 컷 ZIP 동시 패키징",
  },
]);

export function getStripStitchPreset(presetId: StripStitchPresetId): StripStitchPresetSpec {
  return (
    STRIP_STITCH_PRESETS.find((item) => item.id === presetId) ??
    STRIP_STITCH_PRESETS[0]!
  );
}

/**
 * 에피소드 컷 시퀀스를 선택한 폭·슬라이스 프리셋으로 스티칭하고 C2PA/AI 출처 고지 준비도를 검증한다.
 */
export function buildStripStitchPackagePlan(input: {
  readonly presetId: StripStitchPresetId;
  readonly cuts: readonly EpisodeCutInput[];
  readonly customGutterPx?: number;
  readonly rerollQueuedCutIds?: readonly string[];
  readonly provenanceChecklist: AiProvenanceChecklistInput;
}): StripStitchPackagePlan {
  const preset = getStripStitchPreset(input.presetId);
  const gutterPx = Math.max(
    0,
    Math.min(800, Math.round(input.customGutterPx ?? preset.defaultInterCutGutterPx)),
  );
  const sorted = [...input.cuts].sort((a, b) => a.order - b.order);

  const gutterNormalizedCuts: EpisodeCutInput[] = sorted.map((cut, idx) => ({
    ...cut,
    blankGapBelowPx: idx < sorted.length - 1 ? gutterPx : 0,
  }));

  let normalizedTotalHeightPx = 0;
  for (let idx = 0; idx < gutterNormalizedCuts.length; idx += 1) {
    const cut = gutterNormalizedCuts[idx]!;
    const scale = cut.widthPx > 0 ? preset.targetWidthPx / cut.widthPx : 1;
    normalizedTotalHeightPx += Math.max(1, Math.round(cut.heightPx * scale));
    if (idx < gutterNormalizedCuts.length - 1) {
      normalizedTotalHeightPx += Math.round(gutterPx * scale);
    }
  }

  const slicePlan =
    preset.maxSliceHeightPx !== null
      ? planSmartCutSafeSlices(gutterNormalizedCuts, {
          targetWidthPx: preset.targetWidthPx,
          targetSliceHeightPx: preset.maxSliceHeightPx,
          maxSliceHeightPx: preset.maxSliceHeightPx,
          includeInterCutGutters: true,
        })
      : null;

  const totalOutputFiles =
    slicePlan !== null ? slicePlan.totalSlices : sorted.length > 0 ? 1 : 0;

  const validCutIds = new Set(sorted.map((c) => c.cutId));
  const rerollQueuedCutIds = [...new Set(input.rerollQueuedCutIds ?? [])].filter((id) =>
    validCutIds.has(id),
  );

  const missingReasons: string[] = [];
  if (!input.provenanceChecklist.humanAuthoredDirectionVerified) {
    missingReasons.push("원작·각색 권리 및 작가 연출 기여 확인이 필요해요.");
  }
  if (!input.provenanceChecklist.preserveC2paAndWatermarkOnExport) {
    missingReasons.push("재저장 시 C2PA·비가시 출처 메타데이터 보존 옵션을 켜 주세요.");
  }
  if (!input.provenanceChecklist.platformAiPolicyReviewed) {
    missingReasons.push("연재 플랫폼별 AI 보조 창작물 표기 규정을 확인해 주세요.");
  }

  const provenanceReady = missingReasons.length === 0;
  const packageSummaryKo = `${preset.targetWidthPx}px 폭 · 총 높이 ${normalizedTotalHeightPx.toLocaleString("ko-KR")}px · 출력 ${totalOutputFiles}장 · 거터 ${gutterPx}px${rerollQueuedCutIds.length > 0 ? ` · 재작업 예약 ${rerollQueuedCutIds.length}컷` : ""}`;

  return Object.freeze({
    preset,
    totalInputCuts: sorted.length,
    normalizedTotalHeightPx,
    totalOutputFiles,
    slicePlan,
    rerollQueuedCutIds: Object.freeze(rerollQueuedCutIds),
    provenanceReady,
    provenanceMissingReasonsKo: Object.freeze(missingReasons),
    packageSummaryKo,
  });
}
