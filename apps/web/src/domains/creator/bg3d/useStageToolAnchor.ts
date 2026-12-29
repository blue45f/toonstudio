import { createContext, useCallback, useContext, useId } from "react";
import { stageToolScrollPanel } from "./useStageAssistantSheet";

export type StageToolName = "cast" | "pose" | "face" | "hands" | "props" | "detail";
interface Anchors {
  readonly register: (tool: StageToolName, target: HTMLElement | null) => void;
  readonly showTools: boolean;
}
export const StageToolAnchors = createContext<Anchors | null>(null);

/** 촬영 화면과 단계 버튼을 밀지 않고 도구 제목부터 보이도록 패널 안에서만 이동한다. */
export function alignStageTool(target: HTMLElement, content = target.closest<HTMLElement>(".scene-assistant__panel-scroll")) {
  if (!content) return;
  const panel = stageToolScrollPanel(content);
  panel.scrollTop += target.getBoundingClientRect().top - panel.getBoundingClientRect().top - 2;
}

/** 실제로 렌더된 도구만 제목 줄에 올린다. 양손이 차면 손가락 도구의 바로 가기도 사라진다. */
export function useStageToolAnchor(tool: StageToolName, expanded = false) {
  const anchors = useContext(StageToolAnchors);
  const register = anchors?.register;
  const id = useId();
  const ref = useCallback((node: HTMLElement | null) => register?.(tool, node), [tool, register]);
  // 모달은 캡처 단계에 닫힌다. 검색을 접거나 바로 가기로 돌아갈 수 있는 동안만 Escape를 안쪽에 맡긴다.
  return {
    "data-studio-shortcut-boundary": "true",
    "data-studio-escape-scope": expanded || anchors?.showTools ? "true" : undefined,
    ...(register ? { id, ref } : {}),
  };
}
