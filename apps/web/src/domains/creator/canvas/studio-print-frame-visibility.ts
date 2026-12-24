/** 재단 안내선을 화면에 보일지. 보는 사람마다 고르는 값이라 문서에 적지 않고, 창을 다시 열면 보이는 상태로 돌아온다. */

let isVisible = true;
const listeners = new Set<() => void>();

export function readStudioPrintFramesVisible(): boolean {
  return isVisible;
}

export function subscribeStudioPrintFramesVisible(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setStudioPrintFramesVisible(next: boolean): void {
  if (next === isVisible) return;
  isVisible = next;
  for (const listener of listeners) listener();
}
