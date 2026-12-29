export type StudioCutProductionTabId = "cut" | "script" | "mannequin" | "director" | "character" | "worldview" | "serial3d";

type PendingOpen = { readonly tab: StudioCutProductionTabId; readonly at: number };
let pendingOpen: PendingOpen | null = null;
const listeners = new Set<() => void>();

function publish(next: PendingOpen | null): void {
  pendingOpen = next;
  for (const listener of listeners) listener();
}

export function subscribeStudioCutProductionOpen(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getStudioCutProductionOpen(): PendingOpen | null {
  return pendingOpen;
}

export function takeStudioCutProductionOpen(now = Date.now()): StudioCutProductionTabId | null {
  const current = pendingOpen;
  publish(null);
  return current && now - current.at <= 60_000 ? current.tab : null;
}

export function openStudioCutProductionDialog(tab: StudioCutProductionTabId = "cut"): boolean {
  if (listeners.size === 0) return false;
  publish({ tab, at: Date.now() });
  return true;
}
