import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { StudioBg3dDollyZoomController } from "./studio-bg3d-dolly-zoom-controller";
import type { BgViewportApi } from "./studio-bg3d-camera-application";
import type { CaptureState } from "./StudioBackground3DTypes";
import type { StudioBg3dCameraSettings, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

interface Input {
  readonly open: boolean;
  readonly sessionKey: string;
  readonly revision: number;
  readonly blocked: boolean;
  readonly document: StudioBg3dSceneDocument;
  readonly sessionRef: RefObject<unknown>;
  readonly sourceRef: RefObject<{ readonly revision: number; readonly primitives: readonly unknown[]; readonly customModels: readonly unknown[]; readonly document: StudioBg3dSceneDocument }>;
  readonly viewportRef: RefObject<BgViewportApi | null>;
  readonly captureRef: RefObject<CaptureState>;
  readonly pendingCameraRef: RefObject<StudioBg3dCameraSettings | null>;
  readonly isAvailable: () => boolean;
  readonly prepare: () => void;
  readonly readCanonical: () => StudioBg3dSceneDocument | null;
  readonly commit: (before: StudioBg3dCameraSettings, next: StudioBg3dSceneDocument) => boolean;
  readonly onViewportReady: (api: BgViewportApi | null) => void;
}

export function useStudioBg3dDollyZoom(input: Input) {
  const live = useRef(input); live.current = input;
  const previousScope = useRef(input.sessionKey);
  const [controller] = useState(() => new StudioBg3dDollyZoomController({
    available: () => {
      const h = live.current;
      return h.open && !h.blocked && h.isAvailable() && h.pendingCameraRef.current === null;
    },
    prepare: () => live.current.prepare(),
    readSource: () => {
      const h = live.current, viewport = h.viewportRef.current, capture = h.captureRef.current, source = h.sourceRef.current;
      return viewport && capture.camera && capture.adapter?.engineId === "three"
        ? { ...source, viewport, camera: capture.camera, session: h.sessionRef.current } : null;
    },
    readCanonical: () => live.current.readCanonical(),
    commit: (before, next) => live.current.commit(before, next),
  }));
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useLayoutEffect(() => {
    if (previousScope.current !== input.sessionKey) controller.cancel("changed");
    previousScope.current = input.sessionKey; controller.reconcile();
  }, [controller, input.open, input.sessionKey, input.revision, input.blocked, input.document]);
  useEffect(() => () => controller.cancel(), [controller]);
  const onViewportReady = useCallback((api: BgViewportApi | null) => {
    if (api !== live.current.viewportRef.current) controller.cancel();
    live.current.onViewportReady(api);
  }, [controller]);
  return { controller, state, isActive: controller.isActive, cancel: controller.cancel, onViewportReady,
    active: state.phase !== "idle", disabled: !input.open || input.blocked || input.document.camera.projection === "orthographic" };
}

export type StudioBg3dDollyZoom = ReturnType<typeof useStudioBg3dDollyZoom>;
