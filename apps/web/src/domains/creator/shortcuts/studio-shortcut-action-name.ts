/** 작가가 키를 바꿀 수 있는 동작의 이름. */
import { studioShortcutActionLabel, type StudioShortcutActionId } from "../studio-app-settings";

/**
 * 언어 묶음에 이름이 없는 동작의 영어 이름. 묶음에 없는 이름을 그대로 찾으면 한국어 화면에도 다듬은 영문 키가 나온다.
 * 명령 목록에 있는 동작은 그 영어 이름과 같게 적는다.
 */
export const SHORTCUT_NAME_WITHOUT_PACK: Readonly<Partial<Record<StudioShortcutActionId, string>>> = {
  "correct-current-stroke": "Correct current stroke",
  "quick-hud": "Canvas Quick HUD",
  "zoom-to-selection": "Zoom to selection",
  "flip-selection-h": "Flip selection horizontally",
  "flip-selection-v": "Flip selection vertically",
  "toggle-transparent-color": "Toggle transparent color",
  "merge-layer-down": "Merge layer down",
  "duplicate-layer": "Duplicate layer",
  "group-layers": "Group selected layers",
  "fit-view": "Fit on screen",
  "actual-size-view": "Actual pixels (100%)",
};

export function studioShortcutActionName(
  actionId: StudioShortcutActionId,
  t: (key: string, fallback?: string) => string,
  pick: (ko: string, en: string) => string,
): string {
  const english = SHORTCUT_NAME_WITHOUT_PACK[actionId];
  return english === undefined
    ? studioShortcutActionLabel(actionId, t)
    : pick(studioShortcutActionLabel(actionId), english);
}
