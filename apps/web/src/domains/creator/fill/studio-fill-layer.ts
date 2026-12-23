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

interface FillableElement { readonly id: string }
const srcOf = (element: FillableElement | undefined): unknown => (element as { readonly src?: unknown } | undefined)?.src;

/** 채우기를 넣기 전(`before`)의 원고로 만든 편집(`next`)을, 채우기를 넣은 뒤(`after`)의 원고에 맞춘다. */
export function carryStudioFill<Element extends FillableElement>(
  next: Element[],
  before: readonly Element[],
  after: readonly Element[],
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
    // 바로 아래에 있던 요소 위에 둔다. 그 요소가 지워졌으면 그 아래, 아무것도 없으면 맨 아래다.
    const under = after.slice(0, index).reverse().find(({ id }) => carried.some((kept) => kept.id === id));
    carried.splice(under ? carried.findIndex(({ id }) => id === under.id) + 1 : 0, 0, element);
  });
  return carried;
}
