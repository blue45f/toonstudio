/**
 * 숏폼 변환 기반 모델 (골격).
 *
 * 컷 목록을 세로 영상 계획으로 바꾸는 계산만 다룬다.
 * 영상 렌더링과 업로드는 이 파일에 없다.
 */

export interface ShortformSourceCut {
  readonly id: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly hasDialogue: boolean;
}

export interface ShortformPlanItem {
  readonly cutId: string;
  /** 세로 화면에서 컷을 얼마나 확대해야 하는지(1 = 그대로). */
  readonly scaleToFill: number;
  /** 잘리는 가로 비율(0..1). 무엇이 잘리는지 미리 보여 주는 수치. */
  readonly croppedWidthRatio: number;
  readonly durationSeconds: number;
  readonly captionRequired: boolean;
}

export interface ShortformPlan {
  readonly targetWidthPx: 1080;
  readonly targetHeightPx: 1920;
  readonly items: readonly ShortformPlanItem[];
  readonly totalDurationSeconds: number;
  /** 목표 길이를 넘으면 컷을 줄이거나 속도를 올려야 한다는 신호. */
  readonly overTargetDuration: boolean;
}

export const SHORTFORM_TARGET_SECONDS = 60;
export const SHORTFORM_BASE_CUT_SECONDS = 2.5;
export const SHORTFORM_DIALOGUE_CUT_SECONDS = 4;

export function planShortformConversion(cuts: readonly ShortformSourceCut[]): ShortformPlan {
  const targetWidthPx = 1080 as const;
  const targetHeightPx = 1920 as const;
  const items = cuts.map((cut) => {
    const width = Math.max(1, cut.widthPx || 1);
    const height = Math.max(1, cut.heightPx || 1);
    const scaleToFill = Math.max(targetWidthPx / width, targetHeightPx / height);
    const scaledWidth = width * scaleToFill;
    const croppedWidthRatio = Math.max(0, Math.min(1, (scaledWidth - targetWidthPx) / scaledWidth));
    return {
      cutId: cut.id,
      scaleToFill,
      croppedWidthRatio,
      durationSeconds: cut.hasDialogue ? SHORTFORM_DIALOGUE_CUT_SECONDS : SHORTFORM_BASE_CUT_SECONDS,
      captionRequired: cut.hasDialogue,
    };
  });
  const totalDurationSeconds = items.reduce((sum, item) => sum + item.durationSeconds, 0);
  return {
    targetWidthPx,
    targetHeightPx,
    items,
    totalDurationSeconds,
    overTargetDuration: totalDurationSeconds > SHORTFORM_TARGET_SECONDS,
  };
}

/** 자막 안전 영역: 아래쪽 플랫폼 UI와 겹치지 않게 비워 두는 비율. */
export const SHORTFORM_CAPTION_SAFE_BOTTOM_RATIO = 0.18;
export const SHORTFORM_CAPTION_SAFE_TOP_RATIO = 0.08;

export function shortformCaptionBand(plan: Pick<ShortformPlan, "targetHeightPx">): {
  readonly topPx: number;
  readonly bottomPx: number;
} {
  return {
    topPx: Math.round(plan.targetHeightPx * SHORTFORM_CAPTION_SAFE_TOP_RATIO),
    bottomPx: Math.round(plan.targetHeightPx * (1 - SHORTFORM_CAPTION_SAFE_BOTTOM_RATIO)),
  };
}
