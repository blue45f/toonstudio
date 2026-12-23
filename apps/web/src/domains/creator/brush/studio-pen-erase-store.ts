import { useSyncExternalStore } from "react";

/**
 * 펜의 뒤쪽이나 단추로 지우고 있는지.
 *
 * 고른 도구는 펜 그대로라서, 지우는 획을 시작하는 쪽이 알려 주어야 화면이 안다. 펜이 아닌 도구로 바꿀 때까지
 * 켜 두어, 번갈아 긋고 지울 때마다 화면을 다시 만들지 않는다.
 */
let erases = false;
const listeners = new Set<() => void>();

export function setStudioPenErases(next: boolean): void {
  if (erases === next) return;
  erases = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useStudioPenErases(): boolean {
  return useSyncExternalStore(subscribe, () => erases, () => false);
}
