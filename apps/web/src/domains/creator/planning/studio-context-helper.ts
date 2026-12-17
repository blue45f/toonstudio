/**
 * 화면 맥락 도우미 모델 — 지금 화면 상태에서 다음 행동을 제안한다.
 *
 * 제안은 규칙으로 계산한다. 화면 상태를 모르면 지어내지 않고, 아는
 * 범위에서만 제안한다. 실행은 호출자가 맡는다.
 */

export type ContextHelperStage =
  | "planning"
  | "storyboard"
  | "drawing"
  | "coloring"
  | "review"
  | "export";

export const CONTEXT_HELPER_STAGE_LABELS: Readonly<Record<ContextHelperStage, string>> =
  Object.freeze({
    planning: "기획",
    storyboard: "콘티",
    drawing: "작화",
    coloring: "채색",
    review: "검토",
    export: "출고",
  });

export interface ContextHelperState {
  readonly stage: ContextHelperStage;
  readonly hasScript: boolean;
  readonly sceneCount: number;
  readonly cutCount: number;
  readonly hasSelection: boolean;
  readonly pendingReviewCount: number;
  readonly hasCustomStyle: boolean;
}

export interface ContextHelperSuggestion {
  readonly id: string;
  readonly titleKo: string;
  readonly reasonKo: string;
  readonly actionLabelKo: string;
}

export function buildContextHelperSuggestions(
  state: ContextHelperState,
): readonly ContextHelperSuggestion[] {
  const suggestions: ContextHelperSuggestion[] = [];
  const add = (suggestion: ContextHelperSuggestion) => suggestions.push(suggestion);

  if (!state.hasScript && state.sceneCount === 0) {
    add({
      id: "start-script",
      titleKo: "대본이나 장면 카드부터",
      reasonKo: "아직 대본도 장면도 없어요.",
      actionLabelKo: "대본 쓰기",
    });
  }
  if (state.hasScript && state.sceneCount === 0) {
    add({
      id: "tag-scenes",
      titleKo: "씬 태깅으로 장면 나누기",
      reasonKo: "대본은 있지만 장면 카드가 없어요.",
      actionLabelKo: "씬 태그 보기",
    });
  }
  if (state.sceneCount > 0 && state.cutCount === 0) {
    add({
      id: "sketch-cuts",
      titleKo: "손그림 콘티로 컷 나누기",
      reasonKo: `장면 ${state.sceneCount}개가 있지만 컷이 없어요.`,
      actionLabelKo: "콘티 올리기",
    });
  }
  if (state.stage === "drawing" && state.hasSelection) {
    add({
      id: "separate-region",
      titleKo: "선택 영역 분리",
      reasonKo: "영역이 선택돼 있어 개체 분리나 배경만 남기기를 할 수 있어요.",
      actionLabelKo: "영역 도구 열기",
    });
  }
  if (state.stage === "coloring" && !state.hasCustomStyle) {
    add({
      id: "custom-style",
      titleKo: "커스텀 화풍 저장",
      reasonKo: "참조 이미지로 화풍을 저장하면 전 씬에 같은 결을 유지해요.",
      actionLabelKo: "화풍 만들기",
    });
  }
  if (state.pendingReviewCount > 0) {
    add({
      id: "review-pending",
      titleKo: "검토 대기 확인",
      reasonKo: `승인을 기다리는 항목이 ${state.pendingReviewCount}개 있어요.`,
      actionLabelKo: "승인함 열기",
    });
  }
  if (state.stage === "export" && state.cutCount > 0) {
    add({
      id: "cut-video",
      titleKo: "컷 영상으로 이어 보기",
      reasonKo: `컷 ${state.cutCount}개를 타임라인으로 이어 흐름을 확인할 수 있어요.`,
      actionLabelKo: "타임라인 열기",
    });
  }
  if (suggestions.length === 0) {
    add({
      id: "keep-going",
      titleKo: "지금 흐름 유지",
      reasonKo: `${CONTEXT_HELPER_STAGE_LABELS[state.stage]} 단계에서 막힌 곳이 없어요.`,
      actionLabelKo: "계속 작업",
    });
  }
  return Object.freeze(suggestions.map((suggestion) => Object.freeze(suggestion)));
}
