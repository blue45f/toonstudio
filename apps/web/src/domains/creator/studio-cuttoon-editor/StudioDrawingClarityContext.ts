import { createContext, useContext, useEffect } from "react";

export type StudioDrawingClarityPanel = "layers" | "brush" | "pages" | "commands";
export type StudioExclusiveSurfaceOwner =
  | "clarity-panel"
  | "brush-catalog"
  | "brush-studio"
  | "history-panel";

const exclusiveSurfaceListeners = new Set<(owner: StudioExclusiveSurfaceOwner) => void>();

export function broadcastStudioExclusiveSurfaceOpen(owner: StudioExclusiveSurfaceOwner): void {
  for (const listener of exclusiveSurfaceListeners) {
    listener(owner);
  }
}

export function subscribeStudioExclusiveSurfaceOpen(
  listener: (owner: StudioExclusiveSurfaceOwner) => void,
): () => void {
  exclusiveSurfaceListeners.add(listener);
  return () => {
    exclusiveSurfaceListeners.delete(listener);
  };
}

export interface DrawingClarityState {
  readonly active: boolean;
  readonly available: boolean;
  readonly presentation?: "integrated" | "app";
  readonly selectionHost?: HTMLDivElement | null;
  readonly setSelectionHost?: (host: HTMLDivElement | null) => void;
  readonly panel: StudioDrawingClarityPanel | null;
  readonly open: (panel: StudioDrawingClarityPanel, trigger: HTMLElement) => void;
  readonly reveal: (panel: StudioDrawingClarityPanel, trigger: HTMLElement) => void;
  readonly close: (options?: { readonly preserveFocus?: boolean }) => void;
  readonly chooseSimple: () => void;
  readonly showSavedLayout: () => void;
}
export const DrawingClarityContext = createContext<DrawingClarityState | null>(null);

export function useStudioDrawingClarity() { return useContext(DrawingClarityContext); }

export function useStudioExclusiveSurfaceSync(
  historyPanelOpen: boolean,
  setBrushCatalogSession: (value: null) => void,
  setHistoryPanelOpen: (value: boolean) => void,
): void {
  useEffect(() => {
    if (historyPanelOpen) broadcastStudioExclusiveSurfaceOpen("history-panel");
  }, [historyPanelOpen]);
  useEffect(() => subscribeStudioExclusiveSurfaceOpen((owner) => {
    if (owner !== "brush-catalog") setBrushCatalogSession(null);
    if (owner !== "history-panel") setHistoryPanelOpen(false);
  }), [setBrushCatalogSession, setHistoryPanelOpen]);
}
