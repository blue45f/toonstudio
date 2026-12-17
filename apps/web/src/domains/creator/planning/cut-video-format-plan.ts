/**
 * 컷 영상·애니매틱·숏폼 변환 실행 골격.
 * 기존 컷 영상 타임라인 위에 형식별 변환 계획과 견적·승인 자리만
 * 세운다. 변환 실행과 과금은 승인 게이트 뒤 단계이며, 단가가 없으면
 * 견적을 지어내지 않는다.
 */
import type { CutVideoTimeline } from "./studio-cut-video";

export type CutVideoFormat = "cut-video" | "animatic" | "short-form";

export const CUT_VIDEO_FORMATS: readonly {
  readonly id: CutVideoFormat;
  readonly labelKo: string;
  readonly aspectLabelKo: string;
  readonly noteKo: string;
}[] = [
  {
    id: "cut-video", labelKo: "컷 영상", aspectLabelKo: "원본 비율",
    noteKo: "컷을 이어 붙인 영상이에요. 자막은 선택이에요.",
  },
  {
    id: "animatic", labelKo: "애니매틱", aspectLabelKo: "원본 비율",
    noteKo: "콘티 타이밍을 확인하는 미리보기 영상이에요.",
  },
  {
    id: "short-form", labelKo: "숏폼", aspectLabelKo: "세로 9:16",
    noteKo: "세로 화면에 맞춰 컷을 재배치해요. 자막 자리 확인이 필요해요.",
  },
];

export interface CutVideoFormatPlan {
  readonly format: CutVideoFormat;
  readonly clipCount: number;
  readonly totalDurationSec: number;
  readonly estimatedCredits: number | null;
  readonly checklist: readonly {
    readonly id: string;
    readonly labelKo: string;
    readonly done: boolean;
  }[];
  readonly requiresApproval: true;
  readonly summaryKo: string;
}

export function buildCutVideoFormatPlan(input: {
  readonly format: CutVideoFormat;
  readonly timeline: CutVideoTimeline;
  readonly hasCaptions?: boolean;
  readonly unitCreditPerSecond?: number | null;
}): CutVideoFormatPlan {
  const unit = input.unitCreditPerSecond != null
    && Number.isFinite(input.unitCreditPerSecond)
    && input.unitCreditPerSecond > 0
    ? input.unitCreditPerSecond
    : null;
  const format = CUT_VIDEO_FORMATS.find((entry) => entry.id === input.format)
    ?? CUT_VIDEO_FORMATS[0]!;
  const clipCount = input.timeline.clips.length;
  return {
    format: format.id,
    clipCount,
    totalDurationSec: input.timeline.totalDurationSec,
    estimatedCredits: unit === null
      ? null
      : Math.ceil(unit * input.timeline.totalDurationSec),
    checklist: [
      { id: "clips", labelKo: "컷 클립 준비", done: clipCount > 0 },
      {
        id: "captions",
        labelKo: format.id === "short-form" ? "세로 화면 자막 자리" : "자막 준비",
        done: input.hasCaptions === true,
      },
      { id: "estimate", labelKo: "변환 견적 확인", done: unit !== null },
      { id: "approval", labelKo: "실행 승인", done: false },
    ],
    requiresApproval: true,
    summaryKo: clipCount === 0
      ? "변환할 컷이 없어요."
      : `${format.labelKo} 변환 계획이에요. 서버 실행은 승인 뒤에 해요.`,
  };
}
