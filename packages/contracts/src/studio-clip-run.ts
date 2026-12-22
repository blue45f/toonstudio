/** 클리핑 묶음을 셀 때 보는 요소의 두 칸. */
export interface StudioClipRunItem {
  /** 아래 기준의 알파로 잘리는 요소인지(`clipBelow`, 문서 조정 레이어는 `clipToBelow`). */
  readonly clipped: boolean;
  /** 속한 그룹. 그룹 밖이면 null. */
  readonly groupId: string | null;
}

/**
 * 요소마다 클리핑 기준 요소의 위치를 센다(칠하는 순서, 맨 아래가 0). 클리핑하지 않는 요소와 기준이 없는 요소는 null이다.
 *
 * 잇달아 놓인 클리핑 요소는 한 묶음이고, 모두 묶음 바로 아래에 있는 요소의 알파로 잘린다. PSD와 클립 스튜디오도 이렇게 자른다.
 * 바로 아래 요소만 보면 묶음의 둘째 요소부터 앞 요소의 그림 안으로 잘린다. 묶음은 그룹 경계를 넘지 않으므로, 다른 그룹의 클리핑 요소가
 * 바로 아래에 있으면 그 요소가 기준이다.
 */
export function studioClipBaseIndexes(items: readonly StudioClipRunItem[]): readonly (number | null)[] {
  const bases: (number | null)[] = [];
  items.forEach((item, index) => {
    const below = items[index - 1];
    if (!item.clipped || below === undefined) bases.push(null);
    else bases.push(below.clipped && below.groupId === item.groupId ? bases[index - 1] ?? null : index - 1);
  });
  return bases;
}
