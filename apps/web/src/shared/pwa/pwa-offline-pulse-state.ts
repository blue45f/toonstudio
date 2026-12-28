const listeners = new Set<() => void>();
let offlinePulseActive = false;

/** PwaConnectionPulse가 오프라인 상태 배지를 띄운 동안 중복 연결 배너를 숨기기 위한 가벼운 상태 채널. */
export function isPwaOfflinePulseActive(): boolean {
  return offlinePulseActive;
}

export function setPwaOfflinePulseActive(active: boolean): void {
  if (offlinePulseActive === active) return;
  offlinePulseActive = active;
  for (const listener of listeners) listener();
}

export function subscribePwaOfflinePulse(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
