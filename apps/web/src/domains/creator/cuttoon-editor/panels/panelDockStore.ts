import type { StudioMenu } from "../../workspace/editor-tool-model";
import type { StudioInspectorRoute } from "../../studio-inspector-layout";
import type { StudioMobileSheet } from "../../StudioMobileEditingDock";
import type { EditorTestTap } from "../runtime/testTap";
import { createStore } from "../state/createStore";

export type LazyPanelId =
  | "ai-super-suite"
  | "webtoon-assistant"
  | "checkpoint"
  | "timelapse";

export interface PanelDockPersistencePort {
  readonly read: (key: string) => string | null;
  readonly write: (key: string, value: string) => void;
}

export interface PanelDockState {
  readonly leftPanelOpen: boolean;
  readonly rightPanelOpen: boolean;
  readonly inspectorRoute: StudioInspectorRoute;
  readonly leftWidth: number;
  readonly rightWidth: number;
  readonly canvasWideMode: boolean;
  readonly maximized: boolean;
  readonly canvasOnlyMode: boolean;
  readonly menu: StudioMenu | null;
  readonly mobileSheet: StudioMobileSheet | null;
  readonly activeLazyPanel: LazyPanelId | null;
}

export interface PersistedDockLayout {
  readonly leftPanelOpen: boolean;
  readonly rightPanelOpen: boolean;
  readonly leftWidth: number;
  readonly rightWidth: number;
}

export interface PanelDockStore {
  readonly getState: () => PanelDockState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly togglePanel: (side: "left" | "right", route?: StudioInspectorRoute) => void;
  readonly setPanelOpen: (side: "left" | "right", open: boolean) => void;
  readonly setPanelWidth: (side: "left" | "right", width: number) => void;
  readonly setInspectorRoute: (route: StudioInspectorRoute) => void;
  readonly setMenu: (menu: StudioMenu | null) => void;
  readonly setMobileSheet: (sheet: StudioMobileSheet | null) => void;
  readonly setCanvasWideMode: (wide: boolean) => void;
  readonly setMaximized: (maximized: boolean) => void;
  readonly setCanvasOnlyMode: (canvasOnly: boolean) => void;
  readonly openLazyPanel: (id: LazyPanelId | null) => void;
  readonly applyPersistedLayout: (storageKey: string, storage: PanelDockPersistencePort | null) => void;
  readonly persistLayout: (storageKey: string, storage: PanelDockPersistencePort | null) => void;
}

const DEFAULT_PANEL_WIDTH = { left: 264, right: 320 } as const;
const MIN_PANEL_WIDTH = 200;
const MAX_PANEL_WIDTH = 520;

function clampPanelWidth(width: number, fallback: number): number {
  if (!Number.isFinite(width)) return fallback;
  return Math.max(MIN_PANEL_WIDTH, Math.min(MAX_PANEL_WIDTH, Math.round(width)));
}

export function createInitialPanelDockState(
  overrides: Partial<PanelDockState> = {},
): PanelDockState {
  return {
    leftPanelOpen: true,
    rightPanelOpen: true,
    inspectorRoute: { primary: "layers" },
    leftWidth: DEFAULT_PANEL_WIDTH.left,
    rightWidth: DEFAULT_PANEL_WIDTH.right,
    canvasWideMode: false,
    maximized: false,
    canvasOnlyMode: false,
    menu: null,
    mobileSheet: null,
    activeLazyPanel: null,
    ...overrides,
  };
}

export function parsePersistedDockLayout(raw: string | null): Partial<PersistedDockLayout> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const rec = parsed as Record<string, unknown>;
    return {
      ...(typeof rec.leftPanelOpen === "boolean" ? { leftPanelOpen: rec.leftPanelOpen } : {}),
      ...(typeof rec.rightPanelOpen === "boolean" ? { rightPanelOpen: rec.rightPanelOpen } : {}),
      ...(typeof rec.leftWidth === "number" ? { leftWidth: clampPanelWidth(rec.leftWidth, DEFAULT_PANEL_WIDTH.left) } : {}),
      ...(typeof rec.rightWidth === "number" ? { rightWidth: clampPanelWidth(rec.rightWidth, DEFAULT_PANEL_WIDTH.right) } : {}),
    };
  } catch {
    return null;
  }
}

export function createPanelDockStore(
  initial: Partial<PanelDockState> = {},
  tap?: EditorTestTap,
): PanelDockStore {
  const store = createStore<PanelDockState>(createInitialPanelDockState(initial));

  function togglePanel(side: "left" | "right", route?: StudioInspectorRoute): void {
    store.setState((prev) => {
      if (side === "left") {
        return { ...prev, leftPanelOpen: !prev.leftPanelOpen };
      }
      if (route) {
        return { ...prev, rightPanelOpen: true, inspectorRoute: route };
      }
      return { ...prev, rightPanelOpen: !prev.rightPanelOpen };
    });
    tap?.emit("panel-dock", "panel.toggle", { side, route });
  }

  function setPanelOpen(side: "left" | "right", open: boolean): void {
    store.setState((prev) => {
      if (side === "left") return prev.leftPanelOpen === open ? prev : { ...prev, leftPanelOpen: open };
      return prev.rightPanelOpen === open ? prev : { ...prev, rightPanelOpen: open };
    });
  }

  function setPanelWidth(side: "left" | "right", width: number): void {
    store.setState((prev) => {
      if (side === "left") {
        const clamped = clampPanelWidth(width, DEFAULT_PANEL_WIDTH.left);
        return prev.leftWidth === clamped ? prev : { ...prev, leftWidth: clamped };
      }
      const clamped = clampPanelWidth(width, DEFAULT_PANEL_WIDTH.right);
      return prev.rightWidth === clamped ? prev : { ...prev, rightWidth: clamped };
    });
  }

  function applyPersistedLayout(storageKey: string, storage: PanelDockPersistencePort | null): void {
    if (!storage) return;
    const restored = parsePersistedDockLayout(storage.read(storageKey));
    if (!restored) return;
    store.setState((prev) => ({ ...prev, ...restored }));
  }

  function persistLayout(storageKey: string, storage: PanelDockPersistencePort | null): void {
    if (!storage) return;
    const cur = store.getState();
    const payload: PersistedDockLayout = {
      leftPanelOpen: cur.leftPanelOpen,
      rightPanelOpen: cur.rightPanelOpen,
      leftWidth: cur.leftWidth,
      rightWidth: cur.rightWidth,
    };
    try {
      storage.write(storageKey, JSON.stringify(payload));
    } catch {
      // Storage quota or privacy mode failures are non-fatal for panel layout preferences.
    }
  }

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    togglePanel,
    setPanelOpen,
    setPanelWidth,
    setInspectorRoute: (inspectorRoute) => store.setState((p) => ({ ...p, inspectorRoute, rightPanelOpen: true })),
    setMenu: (menu) => store.setState((p) => (p.menu === menu ? p : { ...p, menu })),
    setMobileSheet: (mobileSheet) => store.setState((p) => (p.mobileSheet === mobileSheet ? p : { ...p, mobileSheet })),
    setCanvasWideMode: (canvasWideMode) => store.setState((p) => (p.canvasWideMode === canvasWideMode ? p : { ...p, canvasWideMode })),
    setMaximized: (maximized) => store.setState((p) => (p.maximized === maximized ? p : { ...p, maximized })),
    setCanvasOnlyMode: (canvasOnlyMode) => store.setState((p) => (p.canvasOnlyMode === canvasOnlyMode ? p : { ...p, canvasOnlyMode })),
    openLazyPanel: (activeLazyPanel) => {
      store.setState((p) => (p.activeLazyPanel === activeLazyPanel ? p : { ...p, activeLazyPanel }));
      tap?.emit("panel-dock", "panel.lazy.open", { id: activeLazyPanel });
    },
    applyPersistedLayout,
    persistLayout,
  };
}
