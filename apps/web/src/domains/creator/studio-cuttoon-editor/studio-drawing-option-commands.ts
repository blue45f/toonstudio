/**
 * 그리기 옵션 줄(행2) 토글 → 명령 id.
 *
 * 간단히·집중 밀도에서는 이 토글들이 행2에서 빠지고 `옵션 · N개 켜짐` 팝오버(그리기 옵션)나
 * 검색(F1·⌘K)으로만 닿는다. 그래서 토글마다 명령 카탈로그 행이 있어야 하고, 처음 카탈로그에
 * 들어온 행은 실행 바인딩도 여기서 만든다. 선언 데이터와 순수 함수만 둔다(React·상태 없음).
 * `zen`(캔버스만 보기)은 메뉴 행 `window.canvas-only`와 같은 명령이라 실행 바인딩을 메뉴 쪽 하나만 둔다.
 */
import type { StudioCommandExecutionBinding } from "../hardware/command-execution-registry";

export const STUDIO_DRAWING_OPTION_COMMANDS = Object.freeze({
  stabilizer: "brush.stabilizer-strength",
  pressure: "edit.pen-pressure",
  foley: "brush.stroke-sound",
  "nib-vfx": "brush.nib-effect",
  tactile: "brush.tactile-relief",
  quickshape: "brush.quickshape-snap",
  "size-lock": "brush.size-lock",
  flip: "view.flip-horizontal",
  symmetry: "view.symmetry-guide",
  perspective: "view.perspective-guide",
  "brush-lab": "brush.studio",
  "webtoon-guides": "canvas.webtoon-guides",
  "width-smaller": "brush.size-decrease",
  "width-larger": "brush.size-increase",
  "quick-wheel": "view.quick-wheel",
  "mini-dock": "view.mini-dock",
  zen: "window.canvas-only",
  handedness: "view.rail-handedness",
  color: "color.primary-picker",
} as const);

export type StudioDrawingOptionId = keyof typeof STUDIO_DRAWING_OPTION_COMMANDS;

/**
 * 이 줄에서 처음 카탈로그에 들어온 명령(카탈로그 출처 "drawing-options"). 나머지 토글은 이미
 * 메뉴·편집 메뉴 행이 있어 그 행의 실행 경로를 그대로 쓴다.
 */
export const STUDIO_DRAWING_OPTION_CATALOG_ROWS: readonly StudioDrawingOptionId[] = Object.freeze([
  "stabilizer",
  "quickshape",
  "size-lock",
  "foley",
  "nib-vfx",
  "tactile",
  "symmetry",
  "quick-wheel",
  "mini-dock",
  "handedness",
  "color",
]);

/** 편집 잠금(검수·페이지 잠금·권한) 중에 옵션 줄에서도 비활성인 토글. 보기 토글은 잠금과 무관하다. */
const LOCKED_WHILE_BLOCKED: ReadonlySet<StudioDrawingOptionId> = new Set<StudioDrawingOptionId>([
  "stabilizer", "quickshape", "foley", "nib-vfx", "tactile", "quick-wheel", "mini-dock", "color",
]);

/** 검색 결과에서 실행할 때 보이는 이름(ko, en). 카탈로그 행 이름과 같다. */
const CATALOG_ROW_LABELS: Readonly<Record<StudioDrawingOptionId, readonly [string, string]>> = Object.freeze({
  stabilizer: ["손떨림 보정 강도", "Stroke stabilizer strength"],
  pressure: ["펜 압력 설정…", "Pen pressure settings…"],
  foley: ["필기음", "Drawing sound"],
  "nib-vfx": ["펜촉 효과", "Nib feel effect"],
  tactile: ["실물 질감", "Tactile relief"],
  quickshape: ["도형 스냅", "QuickShape snap"],
  "size-lock": ["브러시 크기 고정", "Lock brush size"],
  flip: ["좌우 반전", "Flip view"],
  symmetry: ["대칭 그리기", "Symmetry guide"],
  perspective: ["원근 스냅", "Perspective snap"],
  "brush-lab": ["브러시 랩", "Brush Lab"],
  "webtoon-guides": ["모바일 폭 가이드", "Mobile width guide"],
  "width-smaller": ["브러시 크기 줄이기", "Decrease brush size"],
  "width-larger": ["브러시 크기 키우기", "Increase brush size"],
  "quick-wheel": ["퀵 휠 열기", "Open quick wheel"],
  "mini-dock": ["빠른 조절 바", "Quick adjustment dock"],
  zen: ["캔버스만 보기", "Canvas only"],
  handedness: ["도구 레일 좌우 바꾸기", "Swap tool rail side"],
  color: ["색", "Color"],
});

export function studioDrawingOptionLabel(id: StudioDrawingOptionId, lang: "ko" | "en"): string {
  const [ko, en] = CATALOG_ROW_LABELS[id];
  return lang === "en" ? en : ko;
}

export interface StudioDrawingOptionActions {
  /** 지금 옵션 줄의 실제 처리기를 부른다. 처리기가 없으면 false. */
  readonly run: (id: StudioDrawingOptionId) => boolean;
  readonly blocked: boolean;
  readonly blockedReason?: string;
}

/** 처음 카탈로그에 들어온 옵션 명령을 검색에서 바로 실행하게 한다. 잠금 중에는 이유와 함께 비활성. */
export function createStudioDrawingOptionCommandBindings(
  actions: StudioDrawingOptionActions | null,
  lang: "ko" | "en" = "ko",
): readonly StudioCommandExecutionBinding[] {
  if (!actions) return [];
  return STUDIO_DRAWING_OPTION_CATALOG_ROWS.map((id) => {
    const disabled = actions.blocked && LOCKED_WHILE_BLOCKED.has(id);
    return {
      commandId: STUDIO_DRAWING_OPTION_COMMANDS[id],
      label: studioDrawingOptionLabel(id, lang),
      execute: () => {
        actions.run(id);
      },
      disabled,
      ...(disabled && actions.blockedReason ? { unavailableReason: actions.blockedReason } : {}),
    };
  });
}
