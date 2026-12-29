export type StudioCutProductionTabId = "cut" | "director" | "character" | "worldview" | "serial3d";

type PendingOpen = { readonly tab: StudioCutProductionTabId; readonly at: number };
let pendingOpen: PendingOpen | null = null;
const listeners = new Set<() => void>();

function publish(next: PendingOpen | null): void {
  pendingOpen = next;
  for (const listener of listeners) listener();
}

export function subscribeStudioCutProductionOpen(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getStudioCutProductionOpen(): PendingOpen | null {
  return pendingOpen;
}

export function takeStudioCutProductionOpen(now = Date.now()): StudioCutProductionTabId | null {
  const current = pendingOpen;
  publish(null);
  return current && now - current.at <= 60_000 ? current.tab : null;
}

/** 5단계 컷 작화 · 연재 3D 재촬영 모달 열기 요청만 전달한다. 수신기가 없으면 지연 팝업을 쌓지 않고 `false`를 반환한다. */
export function openStudioCutProductionDialog(tab: StudioCutProductionTabId = "cut"): boolean {
  if (listeners.size === 0) return false;
  publish({ tab, at: Date.now() });
  return true;
}
