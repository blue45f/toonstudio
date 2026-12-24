/** 3D 화면 단추의 도움말 풍선. 그림 · 단축키와 ko/en 문구를 한곳에서 묶는다. */
import { useMemo } from "react";

import { defineStudioVrmTexts } from "./studio-vrm-i18n";

import type { StudioToolHintSpec } from "../studio-tool-hints";

const { useText } = defineStudioVrmTexts("studio.vrmViewportHint.", {
  undoTitle: "캐릭터 작업 실행 취소",
  undo: "직전에 적용한 포즈, 표정, 조형 또는 장면 설정을 한 단계 되돌려요.",
  redoTitle: "캐릭터 작업 다시 실행",
  redo: "실행 취소한 캐릭터 편집을 다시 적용해요.",
  zoomInTitle: "캐릭터 화면 확대",
  zoomIn: "카메라를 캐릭터 쪽으로 이동해 얼굴, 손과 의상 디테일을 크게 확인해요.",
  zoomOutTitle: "캐릭터 화면 축소",
  zoomOut: "카메라를 뒤로 이동해 전신 포즈와 소품이 프레임 안에 들어오는지 확인해요.",
  resetTitle: "캐릭터 시점 초기화",
  reset: "카메라의 회전과 거리를 선택한 구도 프리셋의 기본 시점으로 되돌려요.",
  startTitle: "턴테이블 회전 시작",
  start: "다음 클릭으로 카메라가 캐릭터 주위를 자동으로 돌며 포즈와 소품 결합을 모든 방향에서 보여줘요.",
  startTip: "의상 관통이나 뒤쪽 소품 정렬을 빠르게 점검할 때 사용하세요.",
  stopTitle: "턴테이블 회전 중지",
  stop: "다음 클릭으로 캐릭터 주위를 도는 자동 카메라를 멈추고 현재 시점에서 수동 조작을 이어가요.",
  stopTip: "필요할 때 같은 버튼으로 현재 시점부터 자동 회전을 다시 시작할 수 있어요.",
}, {
  undoTitle: "Undo a character edit",
  undo: "Takes back the last pose, expression, sculpt, or scene change by one step.",
  redoTitle: "Redo a character edit",
  redo: "Applies the character edit you undid again.",
  zoomInTitle: "Zoom in on the character",
  zoomIn: "Moves the camera closer so you can check the face, hands, and outfit details.",
  zoomOutTitle: "Zoom out from the character",
  zoomOut: "Moves the camera back so you can check that the whole pose and the props fit in the frame.",
  resetTitle: "Reset the view of the character",
  reset: "Returns the camera angle and distance to the default of the selected shot preset.",
  startTitle: "Start the turntable",
  start: "Click to let the camera circle the character and show the pose and attached props from every side.",
  startTip: "Use it to quickly check for outfits that clip and props placed at the back.",
  stopTitle: "Stop the turntable",
  stop: "Click to stop the camera circling the character and keep working from the current view.",
  stopTip: "Press the same button whenever you want to start turning again from the current view.",
});

export function useStudioVrmViewportHints(turntable: boolean) {
  const text = useText();
  return useMemo(() => ({
    undo: { id: "vrm:history:undo", title: text("undoTitle"), description: text("undo"), shortcut: "⌘Z", preview: "undo" },
    redo: { id: "vrm:history:redo", title: text("redoTitle"), description: text("redo"), shortcut: "⌘⇧Z", preview: "redo" },
    zoomIn: { id: "vrm:camera:zoom-in", title: text("zoomInTitle"), description: text("zoomIn"), preview: "camera-zoom" },
    zoomOut: { id: "vrm:camera:zoom-out", title: text("zoomOutTitle"), description: text("zoomOut"), preview: "camera-zoom" },
    resetView: { id: "vrm:camera:reset", title: text("resetTitle"), description: text("reset"), preview: "camera-reset" },
    turntable: turntable
      ? { id: "vrm:camera:turntable", title: text("stopTitle"), description: text("stop"), preview: "camera-orbit", previewVariant: "stop", tip: text("stopTip") }
      : { id: "vrm:camera:turntable", title: text("startTitle"), description: text("start"), preview: "camera-orbit", previewVariant: "start", tip: text("startTip") },
  } satisfies Record<string, StudioToolHintSpec>), [text, turntable]);
}
