import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { Camera } from "three";
import { applyOrDeferStudioBg3dHistoryCamera } from "./studio-bg3d-camera-history-transition";
import { StudioBg3dCameraNavigationController } from "./studio-bg3d-camera-navigation-controller";
import { createStudioBg3dCameraNavigationInput } from "./studio-bg3d-camera-navigation-input";
import { parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument, type StudioBg3dCameraSettings, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { BgViewportApi } from "./studio-bg3d-camera-application";
import type { CaptureState } from "./StudioBackground3DTypes";

interface StudioBg3dCameraNavigationInput {
  readonly open: boolean;
  readonly sessionKey: string;
  readonly busy: boolean;
  readonly frameLocked?: boolean;
  readonly isBlocked?: () => boolean;
  readonly quadView: boolean;
  readonly immersive: boolean;
  readonly viewportRef: RefObject<BgViewportApi | null>;
  readonly captureRef: RefObject<CaptureState>;
  readonly captureInFlightRef: RefObject<boolean>;
  readonly pendingCameraRef: { current: StudioBg3dCameraSettings | null };
  readonly scopeRef: RefObject<HTMLElement | null>;
  readonly viewportHostRef: RefObject<HTMLElement | null>;
  readonly document: StudioBg3dSceneDocument;
  readonly setDocument: Dispatch<SetStateAction<StudioBg3dSceneDocument>>;
  readonly revision: number;
  readonly sourceRef: RefObject<{ readonly revision: number; readonly document: StudioBg3dSceneDocument }>;
  readonly sessionRef: RefObject<unknown>;
  readonly commitPan: (before: StudioBg3dCameraSettings, next: StudioBg3dSceneDocument) => boolean;
  readonly finishLens: () => void;
  readonly setError: (message: string | null) => void;
}

export function useStudioBg3dCameraNavigation(input: StudioBg3dCameraNavigationInput) {
  const live = useRef(input); live.current = input;
  const mounted = useRef(false);
  const [bindings] = useState(() => {
    const unavailable = () => {
      const h = live.current, engine = h.captureRef.current.adapter?.engineId;
      return !h.open || h.quadView || h.immersive || (engine !== undefined && engine !== "three");
    };
    const blocked = () => {
      const h = live.current, scene = h.sourceRef.current;
      return !mounted.current || unavailable() || h.busy || h.captureInFlightRef.current || Boolean(h.isBlocked?.())
        || h.document !== scene.document || h.revision !== scene.revision;
    };
    const captureOwner = () => {
      const h = live.current, source = h.sourceRef.current, session = h.sessionRef.current;
      const viewport = h.viewportRef.current, camera = h.captureRef.current.camera;
      if (!viewport || !camera || blocked() || h.pendingCameraRef.current) return null;
      return () => {
        const next = live.current;
        return mounted.current && next.sessionKey === h.sessionKey && next.sessionRef.current === session
          && next.sourceRef.current === source && next.viewportRef.current === viewport
          && next.captureRef.current.camera === camera && next.pendingCameraRef.current === null;
      };
    };
    const readView = () => {
      if (live.current.pendingCameraRef.current !== null) return null;
      const viewport = live.current.viewportRef.current, view = viewport?.readView(); if (!view) return null;
      const height = view.projection === "orthographic" && view.orthographicHeight === undefined ? viewport?.readFramingState()?.orthographicFrustumAtZoomOne?.height : undefined;
      return height === undefined ? view : { ...view, orthographicHeight: height };
    };
    const controller = new StudioBg3dCameraNavigationController({
      blocked, readView, captureOwner, readShotScope: () => live.current.sourceRef.current.document,
      apply(view) {
        if (blocked()) return false;
        const h = live.current, bytes = serializeStudioBg3dSceneDocument({ ...h.document, camera: view });
        const next = bytes === null ? null : parseStudioBg3dSceneDocument(bytes);
        if (!next) { h.setError("이전 카메라 구도를 정본에 안전하게 복원하지 못했어요."); return false; }
        h.setDocument(next); applyOrDeferStudioBg3dHistoryCamera(h.viewportRef.current, h.pendingCameraRef, next.camera); return true;
      },
      // 지도 입력은 포인터를 놓기 전까지 렌즈 타이머나 문서 이력을 만들지 않는다.
      preview(view) {
        const h = live.current;
        return !h.captureInFlightRef.current && !h.pendingCameraRef.current && h.viewportRef.current?.applyView(view) === true;
      },
      commitPan(before, view) {
        const owns = captureOwner();
        if (!owns) return false;
        const h = live.current, bytes = serializeStudioBg3dSceneDocument({ ...h.document, camera: view });
        const next = bytes === null ? null : parseStudioBg3dSceneDocument(bytes);
        return !!next && owns() && !blocked() && h.commitPan(before, next);
      },
      finishPreview: () => live.current.finishLens(),
      reportError: message => live.current.setError(message),
    });
    return { controller, blocked,
      readViewFor(camera: Camera) {
        const capture = live.current.captureRef.current;
        return capture.adapter?.engineId === "three" && capture.camera === camera ? readView() : null;
      },
      readLiveView: readView,
    };
  });
  const state = useSyncExternalStore(bindings.controller.subscribe, bindings.controller.getSnapshot, bindings.controller.getSnapshot);
  useLayoutEffect(() => {
    mounted.current = true;
    bindings.controller.reset();
    return () => {
      bindings.controller.endPan(true);
      mounted.current = false;
    };
  }, [bindings, input.open, input.sessionKey]);
  useLayoutEffect(() => {
    if (input.frameLocked || bindings.blocked()) bindings.controller.endPan(true);
  }, [bindings, input.busy, input.frameLocked, input.open, input.document, input.revision, input.quadView, input.immersive]);
  useEffect(() => {
    if (!input.open) return;
    const handlers = createStudioBg3dCameraNavigationInput({
      readScope: () => live.current.scopeRef.current, readViewport: () => live.current.viewportHostRef.current,
      frameLocked: () => live.current.frameLocked === true,
      active: () => live.current.open, step: direction => bindings.controller.step(direction),
    });
    window.addEventListener("keydown", handlers.keydown);
    window.addEventListener("pointerdown", handlers.mousedown, true);
    window.addEventListener("mousedown", handlers.mousedown, true);
    window.addEventListener("mouseup", handlers.finishMouse, true);
    window.addEventListener("pointerup", handlers.finishMouse, true);
    window.addEventListener("auxclick", handlers.finishMouse, true);
    return () => {
      window.removeEventListener("keydown", handlers.keydown);
      window.removeEventListener("pointerdown", handlers.mousedown, true);
      window.removeEventListener("mousedown", handlers.mousedown, true);
      window.removeEventListener("mouseup", handlers.finishMouse, true);
      window.removeEventListener("pointerup", handlers.finishMouse, true);
      window.removeEventListener("auxclick", handlers.finishMouse, true);
    };
  }, [bindings, input.open]);
  useEffect(() => {
    if (!state.restoring) return;
    const timer = setTimeout(() => bindings.controller.expireRestore(), 5_100); return () => clearTimeout(timer);
  }, [bindings, state.restoring]);
  const engine = input.captureRef.current.adapter?.engineId;
  const unavailableReason: "quad" | "immersive" | "engine" | null = input.quadView ? "quad" : input.immersive ? "immersive" : engine && engine !== "three" ? "engine" : null;
  return { ...bindings, state, unavailableReason, busy: input.busy || input.frameLocked === true || input.captureInFlightRef.current };
}

export type StudioBg3dCameraNavigation = ReturnType<typeof useStudioBg3dCameraNavigation>;
