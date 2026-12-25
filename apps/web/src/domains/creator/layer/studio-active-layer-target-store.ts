import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

import type { LayerGroup } from "./layers";

/**
 * 작가가 마지막으로 고른 «그리기 대상» 레이어. 레이어 패널이 이 값을 보여 주고 새 획이 이 값을 따른다.
 *
 * 캔버스 선택이 그룹 안에 들어가 있는지를 나타내는 `activeGroupId`와는 다른 값이다. 그쪽은 선택이나 원고
 * 기록이 바뀌면 풀리지만, 이 값은 작가가 레이어 패널에서 다른 레이어를 고르거나 레이어 밖으로 나갈 때만 바뀐다.
 */
type StudioActiveDrawingGroupListener = () => void;

let activeDrawingGroupId: string | null = null;
/** 그리기 대상을 고른 뒤에 작가가 직접 고른 그림. 다른 레이어를 고르면 잊는다. */
let pickedElementId: string | null = null;
const listeners = new Set<StudioActiveDrawingGroupListener>();

export function getStudioActiveDrawingGroupId(): string | null {
  return activeDrawingGroupId;
}

export function setStudioActiveDrawingGroupId(next: string | null): void {
  const normalized =
    typeof next === "string" && next.trim().length > 0 ? next : null;
  if (activeDrawingGroupId === normalized) return;
  activeDrawingGroupId = normalized;
  pickedElementId = null;
  for (const listener of listeners) listener();
}

/** 작가가 고른 그림을 적어 둔다. 도구가 스스로 고른 것은 `null`로 넘긴다. */
export function rememberStudioPickedElement(id: string | null): void {
  pickedElementId = id;
}

/** 작가가 레이어보다 나중에 고른 그림인가. 그렇다면 그 그림이 다른 레이어에 있어도 작업할 곳이다. */
export function isStudioPickedElement(id: string): boolean {
  return pickedElementId === id;
}

/** 이 페이지에서 새 획이 들어갈 레이어. 잠긴 레이어와 이 페이지에 없는 레이어는 대상이 아니다. */
export function resolveStudioDrawingTarget(groups: readonly LayerGroup[] | undefined): LayerGroup | null {
  return groups?.find((group) => group.id === activeDrawingGroupId && group.locked !== true) ?? null;
}

/** 이 페이지에서 작가가 고른 레이어. 잠겼거나 숨겨져 있어도 돌려주므로, 고른 레이어가 없는 것과 쓸 수 없는 것을 가릴 때 쓴다. */
export function findStudioChosenDrawingLayer(groups: readonly LayerGroup[] | undefined): LayerGroup | null {
  return groups?.find((group) => group.id === activeDrawingGroupId) ?? null;
}

export function subscribeStudioActiveDrawingGroupId(
  listener: StudioActiveDrawingGroupListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 편집기 안내를 바꾸는 함수. 지금 떠 있는 문구를 보고 정할 수 있다. */
export type StudioDrawingNoticeSetter = (
  next: string | null | ((current: string | null) => string | null),
) => void;

/** 안내 하나를 띄우고 거둔다. 띄운 문구를 기억해 두었다가 그것이 아직 떠 있을 때만 지우므로 그사이 뜬 다른 안내는 남는다. */
function createDrawingTargetNotice() {
  let shown: string | null = null;
  return {
    show(message: string, setError: StudioDrawingNoticeSetter): void {
      shown = message;
      setError(message);
    },
    clear(setError: StudioDrawingNoticeSetter): void {
      if (shown === null) return;
      const stale = shown;
      shown = null;
      setError((current) => (current === stale ? null : current));
    },
  };
}

const lockedNotice = createDrawingTargetNotice();
const hiddenNotice = createDrawingTargetNotice();

/** 잠긴 레이어에는 그릴 수 없다는 것과 할 일을 알린다. 그릴 수 있게 되면 그 안내를 거둔다. */
export function refuseLockedDrawingLayer(
  target: LayerGroup | undefined,
  setError: StudioDrawingNoticeSetter,
): boolean {
  if (target?.locked) {
    lockedNotice.show(translateBilingualPair(
      "studio.drawingTarget.locked",
      "잠긴 레이어예요. 자물쇠를 풀면 그릴 수 있어요.",
      "This layer is locked. Unlock it to draw on it.",
    ), setError);
    return true;
  }
  lockedNotice.clear(setError);
  return false;
}

/** 숨긴 레이어에 넣은 획이나 채우기는 저장돼도 보이지 않는다. 시작하지 않는 대신 이유와 할 일을 알리고, 넣을 수 있게 되면 그 안내를 거둔다. */
function refuseHiddenDrawingTarget(
  target: LayerGroup | null,
  setError: StudioDrawingNoticeSetter,
): boolean {
  if (target?.hidden) {
    hiddenNotice.show(formatI18nTemplate(translateBilingualPair(
      "studio.drawingTarget",
      "«{name}» 레이어가 숨겨져 있어서 그려도 보이지 않아요. 다시 표시하거나 다른 레이어를 그리기 대상으로 고르세요.",
      "The “{name}” layer is hidden, so anything you draw won't show. Show it again or choose another layer to draw on.",
    ), { name: target.name }), setError);
    return true;
  }
  hiddenNotice.clear(setError);
  return false;
}

/**
 * 고른 레이어가 잠겼거나 숨겨져 있으면 획이나 채우기를 시작하지 않고 할 일을 알린다.
 * 대신 다른 레이어나 레이어 밖에 그리면 작가가 고른 곳과 다른 데 그림이 남는다.
 * 칠한 뒤에 다른 레이어를 골랐으면, 칠할 때의 레이어를 `layerId`로 넘겨 그 레이어를 살핀다.
 */
export function refuseBlockedDrawingTarget(
  groups: readonly LayerGroup[] | undefined,
  setError: StudioDrawingNoticeSetter,
  layerId: string | null = activeDrawingGroupId,
): boolean {
  const chosen = groups?.find((group) => group.id === layerId);
  return refuseLockedDrawingLayer(chosen, setError) || refuseHiddenDrawingTarget(chosen ?? null, setError);
}

/** 자물쇠를 풀거나 다시 표시해서 고른 레이어에 그릴 수 있게 되면, 떠 있던 안내를 바로 거둔다. */
export function clearSettledDrawingTargetNotice(
  groups: readonly LayerGroup[],
  setError: StudioDrawingNoticeSetter,
): void {
  const chosen = groups.find((group) => group.id === activeDrawingGroupId);
  if (!chosen?.locked) lockedNotice.clear(setError);
  if (!chosen?.hidden) hiddenNotice.clear(setError);
}
