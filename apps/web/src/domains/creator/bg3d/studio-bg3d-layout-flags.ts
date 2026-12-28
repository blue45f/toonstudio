import { createContext, useContext, useLayoutEffect, useMemo, useRef, type RefObject } from "react";

import { isStudioBg3dCanvasFactoryPending } from "./studio-bg3d-canvas-renderer-admission";
import type { StudioBg3dEngineRuntimeState } from "./useStudioBg3dEngineRuntime";

export type Bg3dEnginePanelState = "probing" | "unavailable" | "initializing";

export type Bg3dLayoutFlagName =
  | "floorPlacement"
  | "overheadPlan"
  | "locationBrowser"
  | "mobileScenePin"
  | "stageShortcuts";

export const BG3D_LAYOUT_FLAG_ATTRIBUTES: Readonly<Record<Bg3dLayoutFlagName, string>> = {
  floorPlacement: "data-stage-floor-placement-active",
  overheadPlan: "data-stage-overhead-plan-open",
  locationBrowser: "data-stage-location-browser-open",
  mobileScenePin: "data-stage-mobile-scene-pin",
  stageShortcuts: "data-has-stage-shortcuts",
};

export type RegisterBg3dLayoutFlag = (flag: Bg3dLayoutFlagName) => () => void;

export const Bg3dLayoutFlagsContext = createContext<RegisterBg3dLayoutFlag | null>(null);

export function resolveBg3dEnginePanelState(
  open: boolean,
  host: { readonly engineRuntime?: unknown; readonly modelRenderer?: unknown; readonly isRestoringScene?: boolean },
): Bg3dEnginePanelState | undefined {
  const runtime = host.engineRuntime as
    | Pick<StudioBg3dEngineRuntimeState, "phase" | "plan" | "glFactory" | "canvasStage">
    | undefined;
  if (!runtime?.plan) return undefined;
  const factoryPending = isStudioBg3dCanvasFactoryPending(runtime);
  if (runtime.phase === "probing" || factoryPending) return "probing";
  if (runtime.plan.status !== "available") return "unavailable";
  if (
    open
    && runtime.phase === "ready"
    && (host.modelRenderer == null || Boolean(host.isRestoringScene) || runtime.canvasStage !== "rendered")
  ) {
    return "initializing";
  }
  return undefined;
}

/**
 * Owns ref-counted `data-*` attributes on the workspace root element.
 * Must be called by the component that owns `rootRef` so `useLayoutEffect`
 * runs after the host element's ref attaches (before browser paint).
 */
export function useBg3dLayoutFlagsRegistry(
  rootRef: RefObject<HTMLElement | null>,
  active: boolean,
): RegisterBg3dLayoutFlag {
  const countsRef = useRef<Partial<Record<Bg3dLayoutFlagName, number>>>({});
  const register = useMemo<RegisterBg3dLayoutFlag>(() => (flag) => {
    const counts = countsRef.current;
    const next = (counts[flag] ?? 0) + 1;
    counts[flag] = next;
    if (next === 1) rootRef.current?.setAttribute(BG3D_LAYOUT_FLAG_ATTRIBUTES[flag], "true");
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const remaining = Math.max(0, (counts[flag] ?? 0) - 1);
      counts[flag] = remaining;
      if (remaining === 0) rootRef.current?.removeAttribute(BG3D_LAYOUT_FLAG_ATTRIBUTES[flag]);
    };
  }, [rootRef]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!active || !root) return;
    for (const [flag, count] of Object.entries(countsRef.current) as [Bg3dLayoutFlagName, number | undefined][]) {
      const attribute = BG3D_LAYOUT_FLAG_ATTRIBUTES[flag];
      if ((count ?? 0) > 0) root.setAttribute(attribute, "true");
      else root.removeAttribute(attribute);
    }
  }, [active, rootRef]);

  return register;
}

export function useBg3dLayoutFlag(flag: Bg3dLayoutFlagName, enabled: boolean): void {
  const register = useContext(Bg3dLayoutFlagsContext);
  useLayoutEffect(() => {
    if (!enabled || !register) return undefined;
    return register(flag);
  }, [enabled, flag, register]);
}
