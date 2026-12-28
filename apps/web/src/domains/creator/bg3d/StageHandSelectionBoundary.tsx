"use no memo";
// 같은 호스트에서 컷을 바꾸거나 장면을 복원할 수 있다.
import type { PropsWithChildren } from "react";

import { StageHandMemory, useStageHandMemory } from "./useStageHandSelection";

/** 도우미와 정밀 편집 사이를 오갈 때도 같은 인물의 손 선택을 유지한다. */
export function StageHandSelectionBoundary({ h, children }: PropsWithChildren<{ readonly h: Parameters<typeof useStageHandMemory>[0] }>) {
  const selection = useStageHandMemory(h);
  return <StageHandMemory.Provider value={selection}>{children}</StageHandMemory.Provider>;
}
