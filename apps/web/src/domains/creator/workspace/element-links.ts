/**
 * 같은 페이지의 다른 요소를 ID로 가리키는 연결: 속을 자르는 컷, 글자를 흘려 넣는 도형, 말풍선 꼬리가 향하는 요소.
 *
 * 요소를 새 ID로 복사하거나 컷을 지우면 연결도 함께 옮겨야 한다. 화면은 연결된 컷이 없는 레이어를 그리지 않으므로,
 * 옛 연결을 남겨 두면 컷에 담긴 내용이 사라지고 SVG·PSD 내보내기가 멈춘다.
 */
import type { El } from "../studio-element-model";

const LINK_KEYS = ["frameClipId", "flowShapeId", "tailAnchorId"] as const;

interface LinkedElement {
  readonly id: string;
  readonly frameClipId?: unknown;
  readonly flowShapeId?: unknown;
  readonly tailAnchorId?: unknown;
  readonly extraTailAnchorIds?: unknown;
}

/** 선택 밖으로 향하는 실제 연결만 센다. 빈 보조 꼬리 목록은 끊길 연결이 아니다. */
export function hasExternalStudioElementLink(element: LinkedElement, selected: ReadonlySet<string>): boolean {
  const external = (target: unknown) => typeof target === "string" && target.length > 0 && !selected.has(target);
  return LINK_KEYS.some((key) => external(element[key]))
    || (Array.isArray(element.extraTailAnchorIds) && element.extraTailAnchorIds.some(external));
}

/**
 * 요소의 연결을 대상의 새 ID로 바꾼다. 새 ID가 없는 요소를 가리키는 연결은 그 요소가 있는 페이지에 놓을 때(`keepsOthers`)만
 * 남기고, 아니면 푼다. 바뀐 연결이 없으면 받은 요소를 그대로 준다.
 */
export function followStudioElementLinks<T extends LinkedElement>(
  element: T, idMap: ReadonlyMap<string, string>, keepsOthers: boolean,
): T {
  const follow = (target: string): string | undefined => idMap.get(target) ?? (keepsOthers ? target : undefined);
  const changes = new Map<string, string | readonly string[] | undefined>();
  for (const key of LINK_KEYS) {
    const target = element[key];
    if (typeof target === "string" && follow(target) !== target) changes.set(key, follow(target));
  }
  if (Array.isArray(element.extraTailAnchorIds)) {
    const targets: readonly string[] = element.extraTailAnchorIds;
    const ids = targets.flatMap((target) => follow(target) ?? []);
    if (ids.length === 0) changes.set("extraTailAnchorIds", undefined);
    else if (ids.length < targets.length || ids.some((id, index) => id !== targets[index])) changes.set("extraTailAnchorIds", ids);
  }
  if (changes.size === 0) return element;
  const next = { ...element };
  for (const [key, value] of changes) {
    if (value === undefined) Reflect.deleteProperty(next, key);
    else Reflect.set(next, key, value);
  }
  return next;
}

/** 없어진 컷에 연결된 요소의 연결을 푼다. 그 뒤로는 놓인 자리로 컷을 찾는 여느 요소와 같다. */
export function releaseStudioPanelLinks(elements: readonly El[], removedIds: ReadonlySet<string>): El[] {
  return elements.map((element) => {
    if (element.frameClipId === undefined || !removedIds.has(element.frameClipId)) return element;
    const next = { ...element };
    delete next.frameClipId;
    return next;
  });
}
