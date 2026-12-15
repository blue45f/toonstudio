import { vi } from "vitest";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import {
  createDefaultStudioBg3dSceneDocument, type StudioBg3dCameraSettings, type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { createStudioBg3dAtmospherePorts } from "./studio-bg3d-atmosphere-ports";
import { createStudioBg3dTrackedViewportApi } from "./studio-bg3d-viewport-mutation";

/** 실제 정본과 history adapter를 사용한다. GPU·전체 제품 검증을 대신하지 않는다. */
export function createAtmosphereFixture(initial = createDefaultStudioBg3dSceneDocument()) {
  const source = { current: { revision: 0, document: initial,
    primitives: [] as BgPrimitive[], customModels: [] as BgCustomModelInstance[] } };
  const session = { current: {} as object | null };
  const capture = { current: false };
  const cameraGesture = { current: null as StudioBg3dCameraSettings | null };
  const state = { open: true, locked: false, accept: true, dolly: false, placement: false,
    restoring: false, transforming: false, camera: null as StudioBg3dCameraSettings | null };
  const history: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(source.current));
  const replace = (document: StudioBg3dSceneDocument) => {
    source.current = { ...source.current, revision: source.current.revision + 1, document };
  };
  const commit = vi.fn((before: StudioBg3dSceneDocument, after: StudioBg3dSceneDocument,
    _options?: { readonly preserveEditingState?: boolean }) => {
    if (!state.accept) return false;
    commitStudioBg3dHistoryTransition(history, {
      before: createStudioBg3dHistorySnapshot({ ...source.current, document: before }),
      after: createStudioBg3dHistorySnapshot({ ...source.current, document: after }),
      commandId: "bg3d.history.immediate-edit", label: "기상 조명 변경",
    });
    replace(after);
    return true;
  });
  const viewport = createStudioBg3dTrackedViewportApi({
    readView: () => state.camera ?? source.current.document.camera, readFramingState: () => null,
    applyView: (camera) => { state.camera = camera; return true; },
    applyPreset: () => false, zoomBy: () => false, focusOn: () => {},
  });
  const host = {
    get open() { return state.open; },
    get sceneBaseDocument() { return source.current.document; },
    physicsRuntimeSourceRef: source,
    modalAssetSessionRef: session,
    captureInFlightRef: capture,
    cameraLensGestureBeforeViewRef: cameraGesture,
    viewportApiRef: { current: viewport.api },
    dollyZoom: { isActive: () => state.dolly },
    get placementActive() { return state.placement; },
    get isRestoringScene() { return state.restoring; },
    get isTransforming() { return state.transforming; },
    cameraLensInteractionLocked: () => state.locked,
    readCurrentCanonicalSceneForShot: (): StudioBg3dSceneDocument | null => source.current.document,
    commitAppliedShot: commit,
  };
  const restore = (direction: "undo" | "redo") => {
    const step = stepStudioBg3dCommandHistory(history, direction);
    if (step?.status === "applied") replace(step.state.document);
    return step;
  };
  return { host, source, session, capture, cameraGesture, state, history, viewport, commit, replace, restore,
    ports: () => createStudioBg3dAtmospherePorts(host), read: () => source.current.document };
}
