import { vi } from "vitest";
import { StudioBg3dDollyZoomController, type StudioBg3dDollyZoomSource } from "./studio-bg3d-dolly-zoom-controller";
import { copyStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dSceneDocument, type StudioBg3dCameraSettings, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { BgViewportApi } from "./studio-bg3d-camera-application";

export function createStudioBg3dDollyZoomFixture() {
  let document = normalizeStudioBg3dSceneDocument({ ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    camera: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, position: [0, 1, 8], target: [0, 1, 0], fovDegrees: 50 } });
  let view = copyStudioBg3dNavigationView(document.camera), blocked = false, rejectCommit = false, rejectApply = false;
  const viewport: BgViewportApi = {
    readView: () => view, applyView: vi.fn((next: StudioBg3dCameraSettings) => { if (rejectApply) return false; view = copyStudioBg3dNavigationView(next); return true; }),
    zoomBy: () => false, applyPreset: () => false, focusOn: () => {}, readFramingState: () => ({ view, viewportAspect: 1 }),
  };
  let source: StudioBg3dDollyZoomSource = { revision: 0, document, primitives: [], customModels: [], camera: {}, viewport, session: {} };
  const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
  const snapshot = (current = document) => createStudioBg3dHistorySnapshot({ document: current, primitives: [], customModels: [] });
  const timeline = resetStudioBg3dCommandHistory(refs, snapshot());
  const commit = vi.fn((before: StudioBg3dCameraSettings, next: StudioBg3dSceneDocument) => {
    if (rejectCommit) return false;
    commitStudioBg3dHistoryTransition(refs, { before: snapshot({ ...document, camera: before }), after: snapshot(next), commandId: "set-camera", label: "돌리 줌", source: "canvas" });
    document = next; source = { ...source, revision: source.revision + 1, document: next }; view = copyStudioBg3dNavigationView(next.camera); return true;
  });
  const controller = new StudioBg3dDollyZoomController({ available: () => !blocked, prepare: vi.fn(), readSource: () => source,
    readCanonical: () => document, commit });
  return { controller, commit, viewport, timeline, read: () => view, document: () => document, source: () => source,
    setBlocked: (value: boolean) => { blocked = value; }, rejectCommit: (value: boolean) => { rejectCommit = value; }, rejectApply: (value: boolean) => { rejectApply = value; },
    replaceSource: (patch: Partial<StudioBg3dDollyZoomSource>) => { source = { ...source, ...patch }; } };
}
