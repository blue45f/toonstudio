import { createContext, useContext, useEffect, type RefObject } from "react";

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
  readonly mobileProSearch?: RefObject<((query: string) => boolean) | null>;
  readonly panel: StudioDrawingClarityPanel | null;
  readonly open: (panel: StudioDrawingClarityPanel, trigger: HTMLElement) => void;
  readonly reveal: (panel: StudioDrawingClarityPanel, trigger: HTMLElement) => void;
  readonly close: (options?: { readonly preserveFocus?: boolean }) => void;
  readonly chooseSimple: () => void;
  readonly showSavedLayout: () => void;
}
export const DrawingClarityContext = createContext<DrawingClarityState | null>(null);

export function useStudioDrawingClarity() { return useContext(DrawingClarityContext); }

/**
 * 상단 옵션 줄이 떠 있어 선택 명령을 거기에 보이는 화면인지. 태블릿은 폭으로는 모바일이지만 이 줄이 있고 폰은 없다.
 * 옵션 줄과 엄지 막대가 이 답 하나를 나눠 쓰므로 선택 명령은 늘 한 곳에만 있다.
 */
export function studioSelectionCommandsInOptionRow(clarity: DrawingClarityState | null): boolean {
  return Boolean(clarity?.active && clarity.selectionHost);
}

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
