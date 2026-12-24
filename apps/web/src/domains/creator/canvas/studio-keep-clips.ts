/**
 * 컷의 모양이 바뀐 뒤에도 그림이 전과 같은 컷에 담기게 적는다.
 *
 * 연결을 적지 않은 그림은 놓인 자리로 담을 컷을 찾는다. 그래서 컷이 커지면 컷 밖에 있던 그림이 잘리고, 작아지면 다른 컷으로 넘어간다.
 */
import { isStudioLiveAdjustment } from "../live/live-adjustment";
import { createStudioPanelResolver } from "../workspace/element-geometry";
import { copyStudioSmartShapeSnapshot } from "../workspace/smart-shape-copy";

import type { El } from "../studio-element-model";

/** 자리로 담길 컷이 정해지는 것. 보정은 컷에 연결했을 때만 컷에 담긴다. */
export const findsCutByPlace = (element: El): boolean => element.type !== "frame" && element.type !== "adjustment" && !element.noClip && !isStudioLiveAdjustment(element);

/** 이 컷에 담는다. 도형으로 고친 획은 되돌릴 원래 획도 함께 들고 있어 거기에도 적는다. */
export const clipStudioElementTo = (element: El, cutId: string): El => copyStudioSmartShapeSnapshot(element, { ...element, frameClipId: cutId });

/** 어느 컷에도 잘리지 않게 한다. */
export const unclipStudioElement = (element: El): El => copyStudioSmartShapeSnapshot(element, { ...element, noClip: true });

/** `links`는 없어진 컷과 그 자리를 이어받은 컷이다. */
export function keepStudioClips(before: readonly El[], after: readonly El[], links: ReadonlyMap<string, string> = new Map()): El[] {
  const was = createStudioPanelResolver(before), is = createStudioPanelResolver(after);
  const originals = new Map(before.map((element) => [element.id, element]));
  return after.map((element) => {
    const original = originals.get(element.id);
    if (!original || !findsCutByPlace(element)) return element;
    const held = was(original)?.id, wanted = held === undefined ? undefined : links.get(held) ?? held;
    if (is(element)?.id === wanted) return element;
    return wanted === undefined ? unclipStudioElement(element) : clipStudioElementTo(element, wanted);
  });
}
