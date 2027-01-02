import type {
  PlotrDocumentState,
  StoryWorkflowStageFilter,
} from "./story-beat-types";

export const WORKFLOW_STAGES: readonly {
  readonly id: StoryWorkflowStageFilter;
  readonly labelKo: string;
}[] = Object.freeze([
  { id: "all", labelKo: "전체 흐름" },
  { id: "script", labelKo: "01 대본 · 콘티" },
  { id: "assets", labelKo: "02 소재 · 화풍" },
  { id: "cuts", labelKo: "03 컷 · 부분편집" },
  { id: "output", labelKo: "04 채색 · 무비 · 출력" },
]);

export function resolveBeginnerGuideStep(doc: PlotrDocumentState): {
  readonly stepIndex: 1 | 2 | 3 | 4 | 5;
  readonly stepLabel: string;
  readonly messageKo: string;
} {
  if (!doc.rawScript.trim() && doc.cuts.length === 0) {
    return {
      stepIndex: 1,
      stepLabel: "1단계 · 시작",
      messageKo: "장르 샘플을 고르거나 대본·손그림 콘티를 넣어 보세요.",
    };
  }
  if (doc.cuts.length === 0) {
    return {
      stepIndex: 2,
      stepLabel: "2단계 · 컷 나누기",
      messageKo: "‘대본을 컷으로 나누기’를 누르면 장면 구도가 자동 생성돼요.",
    };
  }
  const emptyAssets = doc.assets.filter(
    (asset) =>
      !asset.visualNote.trim() &&
      !asset.referenceImageDataUrl &&
      !asset.generatedImage,
  ).length;
  if (emptyAssets > 0) {
    return {
      stepIndex: 3,
      stepLabel: "3단계 · 소재 고정",
      messageKo: `비어 있는 소재 ${emptyAssets}개를 채우거나 컷으로 끌어다 연결하세요.`,
    };
  }
  const unreadyCuts = doc.cuts.filter((c) => !c.generatedImage).length;
  if (unreadyCuts > 0) {
    return {
      stepIndex: 4,
      stepLabel: "4단계 · 작화 생성",
      messageKo: `남은 빈 컷 ${unreadyCuts}개를 AI 또는 로컬 콘티로 그려 보세요.`,
    };
  }
  return {
    stepIndex: 5,
    stepLabel: "5단계 · 인계 준비 완료",
    messageKo: "채색·무비·원고 파일을 내보내거나 2D 편집기로 넘기세요.",
  };
}
