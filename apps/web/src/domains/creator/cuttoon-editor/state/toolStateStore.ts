import { planStudioDrawModeChange, planStudioStrokeWidthChange } from "../../brush/studio-brush-mode-width";
import { normalizeStudioBrushDynamicsSettings } from "../../brush/studio-brush-dynamics";
import type { EditorTestTap } from "../runtime/testTap";
import { createStore } from "./createStore";
import type {
  ActiveCatalogBrushInfo,
  HoverPointerSample,
  ToolStateSnapshot,
  ToolStateStore,
  StudioViewToolMode,
} from "./toolStateTypes";

const IDLE_HOVER: HoverPointerSample = Object.freeze({
  x: 0,
  y: 0,
  pressure: 0,
  tiltX: 0,
  tiltY: 0,
  active: false,
});

export function createInitialToolState(
  overrides: Partial<ToolStateSnapshot> = {},
): ToolStateSnapshot {
  const initialWidth = overrides.strokeWidth ?? 6;
  return {
    tool: "select",
    drawMode: "pen",
    drawShapeKind: "line",
    primaryColor: "#18181b",
    secondaryColor: "#ffffff",
    strokeWidth: initialWidth,
    lastNonPixelStrokeWidth: overrides.lastNonPixelStrokeWidth ?? initialWidth,
    brushOpacity: 1,
    brushId: "ink-gpen",
    activeCatalogBrush: { id: "ink-gpen", name: "G-Pen" },
    stabilizer: 0,
    stabilizerMode: "standard",
    postCorrection: 0,
    preserveCorners: true,
    pressureCurve: "standard",
    pressureMinSize: 0.15,
    useVelocityPressure: false,
    velocitySensitivity: 0.5,
    tiltEnabled: false,
    tipAngle: 0,
    tipRoundness: 1,
    brushDynamics: normalizeStudioBrushDynamicsSettings(undefined),
    brushEnginePrograms: null,
    stampTuning: null,
    viewTool: null,
    eyedropperActive: false,
    pixelTool: null,
    pixelSelection: null,
    liquifyActive: false,
    smudgeActive: false,
    dodgeBurnActive: false,
    wetMixActive: false,
    healCloneTool: null,
    nodeEditTool: null,
    puppetWarpActive: false,
    ...overrides,
  };
}

export function createToolStateStore(
  initialOverrides: Partial<ToolStateSnapshot> = {},
  tap?: EditorTestTap,
): ToolStateStore {
  const store = createStore<ToolStateSnapshot>(createInitialToolState(initialOverrides));
  // Ephemeral hover coordinates stay outside store notifications so high-frequency pointermove
  // never triggers React component re-renders.
  let hoverSample: HoverPointerSample = IDLE_HOVER;

  function patch(partial: Partial<ToolStateSnapshot>): void {
    store.setState((prev) => ({ ...prev, ...partial }));
  }

  function setTool(next: ToolStateSnapshot["tool"]): void {
    store.setState((prev) => (prev.tool === next ? prev : { ...prev, tool: next }));
    tap?.emit("tool", "tool.change", { tool: next });
  }

  function setDrawMode(next: ToolStateSnapshot["drawMode"]): void {
    store.setState((prev) => {
      const plan = planStudioDrawModeChange(prev, next);
      if (plan.drawMode === prev.drawMode && plan.strokeWidth === prev.strokeWidth) return prev;
      return {
        ...prev,
        drawMode: plan.drawMode,
        strokeWidth: plan.strokeWidth,
        lastNonPixelStrokeWidth: plan.lastNonPixelStrokeWidth,
      };
    });
    tap?.emit("tool", "drawMode.change", { drawMode: next });
  }

  function setStrokeWidth(requested: number): void {
    store.setState((prev) => {
      const plan = planStudioStrokeWidthChange(prev, requested);
      if (plan.strokeWidth === prev.strokeWidth && plan.lastNonPixelStrokeWidth === prev.lastNonPixelStrokeWidth) {
        return prev;
      }
      return {
        ...prev,
        strokeWidth: plan.strokeWidth,
        lastNonPixelStrokeWidth: plan.lastNonPixelStrokeWidth,
      };
    });
  }

  function setBrushOpacity(opacity: number): void {
    const clamped = Math.max(0.01, Math.min(1, Number.isFinite(opacity) ? opacity : 1));
    store.setState((prev) => (prev.brushOpacity === clamped ? prev : { ...prev, brushOpacity: clamped }));
  }

  function swapColors(): void {
    store.setState((prev) => ({
      ...prev,
      primaryColor: prev.secondaryColor,
      secondaryColor: prev.primaryColor,
    }));
    tap?.emit("tool", "color.swap");
  }

  function setBrushId(brushId: string, catalog?: ActiveCatalogBrushInfo): void {
    store.setState((prev) => ({
      ...prev,
      brushId,
      activeCatalogBrush: catalog ?? prev.activeCatalogBrush,
    }));
  }

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    getHoverSample: () => hoverSample,
    setHoverSample: (next) => {
      hoverSample = next;
    },
    setTool,
    setDrawMode,
    setDrawShapeKind: (drawShapeKind) => patch({ drawShapeKind }),
    setStrokeWidth,
    setBrushOpacity,
    setPrimaryColor: (primaryColor) => store.setState((p) => (p.primaryColor === primaryColor ? p : { ...p, primaryColor })),
    setSecondaryColor: (secondaryColor) => store.setState((p) => (p.secondaryColor === secondaryColor ? p : { ...p, secondaryColor })),
    swapColors,
    setBrushId,
    setStabilizer: (stabilizer, stabilizerMode) =>
      store.setState((p) => ({
        ...p,
        stabilizer,
        stabilizerMode: stabilizerMode ?? p.stabilizerMode,
      })),
    setViewTool: (viewTool: StudioViewToolMode) => store.setState((p) => (p.viewTool === viewTool ? p : { ...p, viewTool })),
    setEyedropperActive: (eyedropperActive) => store.setState((p) => (p.eyedropperActive === eyedropperActive ? p : { ...p, eyedropperActive })),
    setPixelTool: (pixelTool) => store.setState((p) => (p.pixelTool === pixelTool ? p : { ...p, pixelTool })),
    patch,
  };
}
