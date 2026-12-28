type RestoreRef = { current: ((entityIds?: Iterable<string>) => void) | null };

// 장면 그래프와 편집 명령의 바인딩 순서와 관계없이 같은 뷰포트만 공유한다.
const restoreByRegistry = new WeakMap<object, RestoreRef>();

export function sceneObjectPreviewRestoreRef(registry: object): RestoreRef {
  let ref = restoreByRegistry.get(registry);
  if (!ref) {
    ref = { current: null };
    restoreByRegistry.set(registry, ref);
  }
  return ref;
}

export function restoreSceneObjectPreviews(registry: object): void {
  restoreByRegistry.get(registry)?.current?.();
}

/** 상위 개체는 좌표계만 고정한다. 변환·이력·전송 대상은 기존 선택에 한정한다. */
export function gizmoDragSpaceIds(
  firstId: string,
  selectedIds: ReadonlySet<string>,
  parentById: ReadonlyMap<string, string | null>,
): ReadonlySet<string> {
  const result = new Set<string>();
  function includeChain(id: string): void {
    let cursor: string | null | undefined = id;
    while (cursor && !result.has(cursor)) {
      result.add(cursor);
      cursor = parentById.get(cursor);
    }
  }
  includeChain(firstId);
  selectedIds.forEach(includeChain);
  return result;
}
