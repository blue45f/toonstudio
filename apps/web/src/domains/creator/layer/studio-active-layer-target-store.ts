/**
 * Reactive bridge for the currently active drawing target layer group (`activeGroupId`).
 * Synchronized by `studio-layer-operations` and `studio-cuttoon-stage-pointers-down-draw`
 * so `StudioLayerNavigator` reflects the live drawing target immediately without requiring
 * extra prop threading through unrelated shell containers.
 */
type StudioActiveDrawingGroupListener = () => void;

let activeDrawingGroupId: string | null = null;
const listeners = new Set<StudioActiveDrawingGroupListener>();

export function getStudioActiveDrawingGroupId(): string | null {
  return activeDrawingGroupId;
}

export function setStudioActiveDrawingGroupId(next: string | null): void {
  const normalized =
    typeof next === "string" && next.trim().length > 0 ? next : null;
  if (activeDrawingGroupId === normalized) return;
  activeDrawingGroupId = normalized;
  for (const listener of listeners) listener();
}

export function subscribeStudioActiveDrawingGroupId(
  listener: StudioActiveDrawingGroupListener,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
