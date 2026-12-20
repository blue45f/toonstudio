import { createContext, useCallback, useContext, useId } from "react";

export type StageToolName = "cast" | "pose" | "hands" | "props";
export const StageToolAnchors = createContext<((tool: StageToolName, target: HTMLElement | null) => void) | null>(null);

/** 실제로 렌더된 도구만 제목 줄에 올린다. 양손이 차면 손가락 도구의 바로 가기도 사라진다. */
export function useStageToolAnchor(tool: StageToolName) {
  const register = useContext(StageToolAnchors);
  const id = useId();
  const ref = useCallback((node: HTMLElement | null) => register?.(tool, node), [tool, register]);
  // 도구 안에 포커스가 있는 동안 Delete와 Backspace가 장면의 선택 인물로 전달되지 않게 한다.
  return { "data-studio-shortcut-boundary": "true", ...(register ? { id, ref } : {}) };
}
