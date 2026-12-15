import type { StudioToolHintSpec } from "../studio-tool-hints";

/**
 * Canonical copy and motion-coach routing for every persistent canvas-view
 * control. Keep HUD, tool-belt, status-bar, and mobile fallbacks on this one
 * vocabulary so identical actions never promise different behavior.
 */
export const STUDIO_VIEW_ACTION_HINTS = {
  zoomOut: {
    id: "view:zoom-out",
    title: "축소",
    description:
      "캔버스 보기 배율을 한 단계 줄여 더 넓은 범위를 봐요.",
    shortcut: "−",
    preview: "zoom-view",
    previewVariant: "zoom-out",
    tip: "포인터가 있는 위치를 기준으로 확대·축소하려면 Ctrl/Cmd를 누른 채 휠을 움직이세요.",
  },
  zoomIn: {
    id: "view:zoom-in",
    title: "확대",
    description:
      "캔버스 보기 배율을 한 단계 키워 선과 픽셀을 자세히 봐요.",
    shortcut: "=",
    preview: "zoom-view",
    previewVariant: "zoom-in",
    tip: "포인터가 있는 위치를 기준으로 확대·축소하려면 Ctrl/Cmd를 누른 채 휠을 움직이세요.",
  },
  actualSize: {
    id: "view:actual-size",
    title: "실제 픽셀 100%",
    description:
      "화면의 CSS 1px과 문서 1px이 같아지게 맞춰, 선명도와 픽셀 경계를 있는 그대로 봐요.",
    shortcut: "End",
    preview: "zoom-view",
    previewVariant: "actual-size",
    tip: "브러시 가장자리나 래스터 효과를 마지막으로 점검할 때 쓰세요.",
  },
  fitWidth: {
    id: "view:fit-width",
    title: "너비에 맞춤",
    description:
      "작업 영역의 가로 폭에 캔버스가 딱 들어오게 보기 배율을 자동으로 맞춰요.",
    shortcut: "Home",
    preview: "zoom-view",
    previewVariant: "fit-width",
    tip: "긴 세로 원고를 위에서 아래로 검토할 때 가로 스크롤을 없앨 수 있어요.",
  },
  fitViewport: {
    id: "view:fit-viewport",
    title: "화면에 전체 맞춤",
    description:
      "캔버스 전체가 작업 영역 안에 들어오게 가로와 세로 배율을 함께 맞춰요.",
    preview: "zoom-view",
    previewVariant: "fit-width",
    tip: "브라우저 확대를 바꾸지 않고 전체 구도와 브러시 좌표를 같은 편집 배율에서 확인하세요.",
  },
  fitSelection: {
    id: "view:fit-selection",
    title: "선택 영역에 맞춤",
    description:
      "선택한 요소가 모두 작업 영역에 들어오게 배율과 스크롤 위치를 함께 맞춰요.",
    tip: "작은 소품이나 여러 컷을 선택한 뒤 바로 살펴볼 때 쓰세요.",
  },
  reset: {
    id: "view:reset",
    title: "보기 초기화",
    description:
      "배율, 회전, 좌우 반전, 스크롤 위치를 기본 보기로 되돌려요. 원고 데이터와 내보내기 결과는 바뀌지 않아요.",
    preview: "zoom-view",
    previewVariant: "reset",
    tip: "보는 방향을 잃었을 때 원고는 그대로 두고 보기만 되돌려요.",
  },
  rotateLeft: {
    id: "view:rotate-left",
    title: "왼쪽으로 90° 회전",
    description:
      "캔버스 보기만 시계 반대 방향으로 90° 돌려요. 원고 좌표와 내보내기 방향은 그대로예요.",
    preview: "rotate-view",
    previewVariant: "rotate-left",
  },
  rotateRight: {
    id: "view:rotate-right",
    title: "오른쪽으로 90° 회전",
    description:
      "캔버스 보기만 시계 방향으로 90° 돌려요. 원고 좌표와 내보내기 방향은 그대로예요.",
    preview: "rotate-view",
    previewVariant: "rotate-right",
  },
  flip: {
    id: "view:flip",
    title: "좌우 반전",
    description:
      "그림의 균형을 점검할 수 있게 캔버스 보기만 거울처럼 뒤집어요. 원고 픽셀은 바뀌지 않아요.",
    preview: "flip-view",
    previewVariant: "flip",
    tip: "얼굴 비대칭이나 구도 치우침을 찾은 뒤 다시 눌러 원래 방향으로 돌아오세요.",
  },
  restoreFlip: {
    id: "view:restore-flip",
    title: "좌우 반전 해제",
    description:
      "거울 보기를 끄고 캔버스를 원래 좌우 방향으로 되돌려요. 원고 픽셀은 바뀌지 않아요.",
    preview: "flip-view",
    previewVariant: "restore",
  },
  close: {
    id: "view:close-tools",
    title: "보기 도구 닫기",
    description:
      "확대·축소나 회전 HUD를 닫고, HUD를 연 보기 도구로 포커스를 돌려보내요. 그 도구가 없으면 캔버스로 이동하고, 바꾼 보기 상태는 그대로 남아요.",
    shortcut: "Esc",
    preview: "dismiss",
  },
} as const satisfies Readonly<Record<string, StudioToolHintSpec>>;

export function studioViewFlipHint(flipped: boolean): StudioToolHintSpec {
  return flipped
    ? STUDIO_VIEW_ACTION_HINTS.restoreFlip
    : STUDIO_VIEW_ACTION_HINTS.flip;
}
