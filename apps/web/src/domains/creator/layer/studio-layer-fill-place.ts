import { mergeStudioPendingStrokeElements } from "../workspace/pending-stroke-durability";
import { inheritedDraftRole } from "./studio-draft-layers";

import type { El } from "../studio-element-model";

/**
 * 칠한 색이 들어갈 레이어. 칠한 뒤 다른 레이어를 골라도 칠할 때의 레이어(`remembered`)에 넣는다.
 * `null`은 레이어 밖에서 칠했다는 뜻이다. 그 레이어가 지워졌거나 기억한 것이 없으면 지금 고른 레이어에 넣는다.
 */
export function resolveStudioFillLayerId(
  remembered: string | null | undefined,
  groups: readonly { readonly id: string }[] | undefined,
  currentLayerId: string | undefined,
): string | undefined {
  if (remembered === null) return undefined;
  return groups?.some((group) => group.id === remembered) ? remembered : currentLayerId;
}

/**
 * 채우기 결과를 그리기 대상 레이어에 넣는다. 레이어 안에서는 선화(`lineArtIndex`부터)를 덮지 않는 가장 위 칸에,
 * 빈 레이어면 첫 획과 같은 자리에 놓는다. 대상이 없으면 선화 바로 아래다.
 */
export function insertStudioFillIntoLayer(
  elements: readonly El[],
  fill: El,
  lineArtIndex: number,
  layerId: string | undefined,
): El[] {
  const place = (index: number, element: El) => [...elements.slice(0, index), element, ...elements.slice(index)];
  if (!layerId) return place(lineArtIndex, fill);
  const filled = { ...fill, groupId: layerId, ...inheritedDraftRole(layerId, elements) };
  const members = elements.flatMap((element, index) => (element.groupId === layerId ? [index] : []));
  if (members.length === 0) return mergeStudioPendingStrokeElements(elements, [filled]) as El[];
  const under = members.filter((index) => index < lineArtIndex).at(-1);
  return place(under === undefined ? members[0]! : under + 1, filled);
}
