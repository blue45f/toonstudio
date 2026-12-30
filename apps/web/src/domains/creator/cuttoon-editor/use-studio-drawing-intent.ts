import { useEffect, useEffectEvent, useRef } from "react";

import type { DrawingIntent, DrawingPanel } from "@/shared/navigation/drawing-intent";
import type { EditorForwardSlots } from "./host/editorForwardSlots";
import type { WorkspacePanelsSlice } from "./slices/useWorkspacePanelsSlice";

interface DrawingLaunch {
  readonly intent: DrawingIntent | null;
  readonly documentKey: string;
  readonly ready: boolean;
  readonly locked: boolean;
  readonly fillActive: boolean;
  readonly eyedropperActive: boolean;
  readonly panels: Pick<WorkspacePanelsSlice, "openInspectorRoute" | "openStudioQuickAccessPalette">;
  readonly setEraseToIntersection: (enabled: boolean) => void;
  readonly actions: Pick<EditorForwardSlots,
    "activatePrimaryCanvasTool" | "activatePixelSelectionToolFromInspector" | "disarmAllPixelTools" | "executeQuickAction">;
  readonly openPanel: (panel: DrawingPanel) => void;
  readonly selectHand: () => void;
  readonly showZoom: () => void;
}

/** Wait for document recovery. A link can select a tool, never insert or commit content. */
export function useStudioDrawingIntent(input: DrawingLaunch): void {
  const { documentKey, intent, ready, locked } = input;
  const handled = useRef<string | null>(null);
  const select = useEffectEvent((target: DrawingIntent) => {
    const { actions } = input;
    switch (target) {
      case "bubble":
      case "cut":
        return input.openPanel(target);
      case "pen":
      case "eraser":
        actions.activatePrimaryCanvasTool("draw", target, false, "launch");
        return;
      case "vector-eraser":
        actions.activatePrimaryCanvasTool("draw", "eraser", false, "launch");
        return input.setEraseToIntersection(true);
      case "layers":
      case "properties":
        return input.panels.openInspectorRoute({ primary: target }, undefined, { fromSearch: true });
      case "quick-access":
        void input.panels.openStudioQuickAccessPalette();
        return;
      case "select":
        actions.activatePrimaryCanvasTool("select", undefined, false, "launch");
        return;
      case "lasso":
      case "rect":
      case "circle":
        return actions.activatePixelSelectionToolFromInspector(target, "launch");
      case "hand":
        actions.disarmAllPixelTools();
        return input.selectHand();
      case "zoom":
        return input.showZoom();
      case "eyedropper":
        if (!input.eyedropperActive) actions.executeQuickAction("eyedropper");
        return;
      case "fill":
        if (!input.fillActive) actions.executeQuickAction("advanced-fill");
    }
  });

  useEffect(() => {
    if (!intent) {
      handled.current = null;
      return;
    }
    if (!ready) return;
    const key = `${documentKey}:${intent}`;
    if (handled.current === key) return;
    // A request made in read-only mode must not fire later when the lock is released.
    handled.current = key;
    if (!locked) select(intent);
  }, [documentKey, intent, ready, locked]);
}
