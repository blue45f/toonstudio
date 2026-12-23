import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type { LayerGroup } from "./layers";

/**
 * 작가가 마지막으로 고른 «그리기 대상» 레이어. 레이어 패널이 이 값을 보여 주고 새 획이 이 값을 따른다.
 *
 * 캔버스 선택이 그룹 안에 들어가 있는지를 나타내는 `activeGroupId`와는 다른 값이다. 그쪽은 선택이나 원고
 * 기록이 바뀌면 풀리지만, 이 값은 작가가 레이어 패널에서 다른 레이어를 고르거나 레이어 밖으로 나갈 때만 바뀐다.
 */
type StudioActiveDrawingGroupListener = () => void;

let activeDrawingGroupId: string | null = null;
const listeners = new Set<StudioActiveDrawingGroupListener>();

export function getStudioActiveDrawingGroupId(): string | null {
  return activeDrawingGroupId;
}

export function setStudioActiveDrawingGroupId(next: string | null): void {
  const normalized =
    typeof next === "string" && next.trim().length > 0 ? next : null;
  if (activeDrawingGroupId === normalized) return;
  activeDrawingGroupId = normalized;
  for (const listener of listeners) listener();
}

/** 이 페이지에서 새 획이 들어갈 레이어. 잠긴 레이어와 이 페이지에 없는 레이어는 대상이 아니다. */
export function resolveStudioDrawingTarget(groups: readonly LayerGroup[] | undefined): LayerGroup | null {
  return groups?.find((group) => group.id === activeDrawingGroupId && group.locked !== true) ?? null;
}

export function subscribeStudioActiveDrawingGroupId(
  listener: StudioActiveDrawingGroupListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let lockedNoticeShown = false;

/** 잠긴 레이어를 그리기 대상으로 고르면 대상을 그대로 두고 이유를 알린다. 다음에 고를 수 있게 되면 그 안내를 거둔다. */
export function refuseLockedDrawingLayer(
  target: LayerGroup | undefined,
  setError: (message: string | null) => void,
): boolean {
  if (target?.locked) {
    lockedNoticeShown = true;
    setError(translateBilingualPair(
      "studio.drawingTarget.locked",
      "잠긴 레이어예요. 자물쇠를 풀면 그릴 수 있어요.",
      "This layer is locked. Unlock it to draw on it.",
    ));
    return true;
  }
  if (lockedNoticeShown) setError(null);
  lockedNoticeShown = false;
  return false;
}
