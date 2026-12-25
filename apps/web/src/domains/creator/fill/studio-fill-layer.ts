import type { StudioAdvancedFillReferenceScope } from "./advanced-fill-settings";

/** 채우기가 벡터 선화 아래에 스스로 만든 색 레이어의 id 앞부분. */
export const STUDIO_FILL_LAYER_ID_PREFIX = "advanced-fill-vector-";

/** 채우기가 만든 색 레이어인가. 색만 들어 있어서 이 레이어만 보고는 선화의 경계를 알 수 없다. */
export const isStudioFillLayer = (id: string): boolean => id.startsWith(STUDIO_FILL_LAYER_ID_PREFIX);

/** 실제로 경계로 쓰는 범위. 채우기가 만든 색 레이어는 «현재 레이어»로 두어도 화면에 보이는 선화를 경계로 쓴다. */
export const studioFillBoundaryScope = (
  scope: StudioAdvancedFillReferenceScope,
  targetId: string | null,
): StudioAdvancedFillReferenceScope => (scope === "current" && targetId !== null && isStudioFillLayer(targetId) ? "all-visible" : scope);

interface FillableElement { readonly id: string; readonly groupId?: string }

/** 같은 선화를 다시 칠해도 앞의 색 레이어와 id가 겹치지 않게 한다. */
export function studioFillLayerId(key: string, elements: readonly FillableElement[]): string {
  const id = `${STUDIO_FILL_LAYER_ID_PREFIX}${key}`;
  const taken = new Set(elements.map((element) => element.id));
  let next = id;
  for (let copy = 2; taken.has(next); copy += 1) next = `${id}-${copy}`;
  return next;
}

const srcOf = (element: FillableElement | undefined): unknown => (element as { readonly src?: unknown } | undefined)?.src;

/**
 * 편집 전 색과 같은 레이어의 그림을 앵커로 삼는다. 레이어가 남았으면 그 레이어의 그림만 따라가고,
 * 레이어를 풀었으면 옮겨간 그림을 따라간다. 레이어와 그림이 함께 지워졌으면 `null`이다.
 */
function followLayerMembers<Element extends FillableElement>(
  fill: Element,
  index: number,
  after: readonly Element[],
  carried: readonly Element[],
  layerRemains: boolean,
): { readonly fill: Element; readonly at: number } | null {
  const memberAt = (elements: readonly Element[]): number => {
    for (const { id, groupId } of elements) {
      if (groupId !== fill.groupId) continue;
      const at = carried.findIndex((kept) => kept.id === id && (!layerRemains || kept.groupId === groupId));
      if (at >= 0) return at;
    }
    return -1;
  };
  const above = memberAt(after.slice(index + 1));
  const below = memberAt(after.slice(0, index).reverse());
  // 유지된 레이어에서는 원래 바로 아래 그림을 우선한다. 풀린 레이어는 선화 바로 아래를 우선한다.
  const useAbove = layerRemains ? below < 0 : above >= 0;
  const beside = useAbove ? above : below;
  if (beside < 0) return null;
  const at = useAbove ? beside : beside + 1;
  if (layerRemains) return { fill, at };
  const { groupId: _gone, ...loose } = fill;
  const groupId = carried[beside]?.groupId;
  return { fill: (groupId === undefined ? loose : { ...loose, groupId }) as Element, at };
}

/**
 * 채우기를 넣기 전(`before`)의 원고로 만든 편집(`next`)을, 채우기를 넣은 뒤(`after`)의 원고에 맞춘다.
 * `layers`는 편집한 뒤 남은 레이어다. 레이어를 바꾸지 않는 편집이면 비워 둔다.
 */
export function carryStudioFill<Element extends FillableElement>(
  next: Element[],
  before: readonly Element[],
  after: readonly Element[],
  layers?: readonly { readonly id: string }[],
): Element[] {
  if (before === after) return next;
  const was = new Map(before.map((element) => [element.id, element]));
  const now = new Map(after.map((element) => [element.id, element]));
  const carried = next.map((element) => {
    const src = srcOf(now.get(element.id));
    const painted = src !== undefined && src !== srcOf(was.get(element.id)) && srcOf(element) === srcOf(was.get(element.id));
    return painted ? { ...element, src } : element;
  });
  after.forEach((element, index) => {
    if (was.has(element.id)) return;
    if (element.groupId !== undefined) {
      const layerRemains = layers === undefined || layers.some(({ id }) => id === element.groupId);
      const followed = followLayerMembers(element, index, after, carried, layerRemains);
      if (followed) {
        carried.splice(followed.at, 0, followed.fill);
        return;
      }
      if (!layerRemains) return;
    }
    // 바로 아래에 있던 요소 위에 둔다. 그 요소가 지워졌으면 그 아래, 아무것도 없으면 맨 아래다.
    const under = after.slice(0, index).reverse().find(({ id }) => carried.some((kept) => kept.id === id));
    let at = under ? carried.findIndex(({ id }) => id === under.id) + 1 : 0;
    // 다른 레이어가 옮겨졌더라도 그 연속 구간을 쪼개지 않는다.
    const anchorGroup = carried[at - 1]?.groupId;
    if (anchorGroup !== undefined && anchorGroup !== element.groupId) {
      while (carried[at]?.groupId === anchorGroup) at += 1;
    }
    carried.splice(at, 0, element);
  });
  return carried;
}
