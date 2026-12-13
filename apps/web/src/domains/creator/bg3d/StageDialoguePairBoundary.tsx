import { useState, type PropsWithChildren } from "react";

import { StageDialogueSelectionContext, type StageDialogueMemory } from "./useStageDialoguePair";

/** 한 컷의 도우미와 정밀 편집이 배역 키만 공유한다. 모델과 준비 상태는 각 화면에서 다시 확인한다. */
export function StageDialoguePairBoundary({ children }: PropsWithChildren) {
  const memory = useState<StageDialogueMemory>();
  return <StageDialogueSelectionContext.Provider value={memory}>{children}</StageDialogueSelectionContext.Provider>;
}
