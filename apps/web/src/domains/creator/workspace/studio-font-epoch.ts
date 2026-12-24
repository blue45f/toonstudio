import { useSyncExternalStore } from "react";

/**
 * 글꼴은 글자를 처음 그린 뒤에 도착한다. 캔버스와 줄 나누기는 그전 글꼴로 잰 폭을 들고 있어, 다시 칠하기만 하면
 * 새 글꼴이 옛 자리에 놓인다. 글꼴이 도착할 때마다 회차를 올려 모두 다시 재게 한다.
 */
let epoch = 0;
const listeners = new Set<() => void>();

export function advanceStudioFontEpoch(): void {
  epoch += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * 캔버스에 줄 글꼴 이름. 회차가 바뀌면 이름 끝에 아무 글꼴도 아닌 이름을 붙인다.
 * 이름이 달라지므로 캔버스와 줄 나누기가 다시 재고, 앞의 글꼴이 있으므로 모양은 같다.
 */
export function useStudioCanvasFontFamily(family: string): string {
  const current = useSyncExternalStore(subscribe, () => epoch, () => 0);
  return current === 0 ? family : `${family}, studio-font-${current}`;
}
