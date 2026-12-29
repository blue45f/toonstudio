import { readFileSync } from "node:fs";
import { Box3, BoxGeometry, Group, Mesh, PerspectiveCamera, Scene, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { isStillStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import { resolveStudioBg3dCaptureFrame } from "./studio-bg3d-capture-frame-geometry";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { captureArrivingFloorPropCamera } from "./studio-bg3d-floor-prop-camera";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dImportedInstances } from "./studio-bg3d-import-placement";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as defaults, parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument, type StudioBg3dCameraSettings,
} from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { commitStudioBg3dModelImport, readUneditedStudioStageView, type StudioStageImportCameraContext } from "./studio-bg3d-stage-import";
import { createStudioBg3dTrackedViewportApi } from "./studio-bg3d-viewport-mutation";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { floorPropTarget, placeArrivingFloorProp, type FloorPropHost } from "./studio-stage-floor-prop-arrival";
import { canFrameIncomingCast } from "./studio-stage-linked-cast";

const portrait: StudioBg3dCameraSettings = { ...defaults.camera, position: [0, 0.85, 2.8], target: [0, 0.85, 0], fovDegrees: 36 };
const page = { id: "page", canvasW: 720, canvasH: 1280, bg: "#fff", bgGrad: null, groups: [], elements: [] };
const fetchAsset: typeof fetch = async input => {
  const path = new URL(String(input), "https://toonstudio.test").pathname;
  return new Response(Uint8Array.from(readFileSync(new URL("../../../../public" + path, import.meta.url))));
};

function fixture(previewAspectRatio?: number | null, camera = portrait) {
  const session = createStudioShared3dSceneSession([{
    elementId: "lead", label: "주연", scene: createStudioVrmSceneDocument(),
    stageTransform: { position: [0, 0, 0], rotationY: 0 },
  }]);
  const lead = session.characters[0];
  if (!lead) throw new Error("주연 누락");
  const body = new Mesh(new BoxGeometry(0.58, 1.7, 0.39));
  body.position.y = 0.85;
  const hidden = new Mesh(new BoxGeometry(50, 50, 50));
  hidden.visible = false;
  const actor = new Group().add(body, hidden);
  actor.userData.studioShared3dCharacterElementId = lead.elementId;
  rememberStagePortraitRig(actor, { getRawBoneNode: () => null });
  registerStudioSixPassActor(actor, lead);
  const cameraObject = new PerspectiveCamera();
  new Scene().add(cameraObject, actor);
  const document = { ...defaults, camera, output: { ...defaults.output, exportAspectRatio: 9 / 16 } };
  const scene = { primitives: [], customModels: [], document, revision: 1 };
  const history: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(scene));
  const frame = { view: camera, viewportAspect: 1 };
  const applyView = vi.fn((view: StudioBg3dCameraSettings) => { frame.view = view; return true; });
  const viewport = createStudioBg3dTrackedViewportApi({
    readView: () => frame.view, readFramingState: () => ({ ...frame }), applyView,
    zoomBy: () => true, applyPreset: () => true, focusOn: vi.fn(),
  });
  const importer = vi.fn<NonNullable<FloorPropHost["importMarketplaceModelFiles"]>>();
  const stageCamera: StudioStageImportCameraContext = {
    viewportApiRef: { current: viewport.api }, pendingInitialCameraRef: { current: null },
    readHistoryCamera: () => history.historyCommandTimelineRef.current?.readState().document.camera,
    readOpeningCamera: () => host.readOpeningCamera?.(), isFresh: () => !host.cameraFrameLocked && canFrameIncomingCast(host),
  };
  const host: FloorPropHost = {
    open: true, operation: "insert", sharedStageSessionScopeKey: "page", historyCommandTimelineRef: history.historyCommandTimelineRef,
    liveSharedSceneSession: { ...session, enteringElementId: lead.elementId }, sharedCharacters: session.characters,
    sharedCharacterStatuses: { [lead.runtimeKey]: "ready" }, effectiveSelectedSharedCharacterElementId: lead.elementId,
    sharedCharacterCaptureElementIds: [lead.elementId], captureRef: { current: { camera: cameraObject } },
    engineRuntime: { plan: { status: "available" } }, readinessState: { phase: "ready" }, physicsRuntimeSourceRef: { current: scene },
    viewportApiRef: { current: viewport.api }, pendingInitialCameraRef: stageCamera.pendingInitialCameraRef,
    readOpeningCamera: camera === portrait ? () => portrait : undefined,
    cutCopy: previewAspectRatio === undefined ? null : { source: { page, bundleId: "copy" }, frameId: null, previewAspectRatio },
    beginStageImport: () => ({
      signal: new AbortController().signal, isCurrent: () => true, allowInitialCamera: !!readUneditedStudioStageView(stageCamera, scene),
    }),
    importMarketplaceModelFiles: importer,
  };
  const target = floorPropTarget(host, "stage-prop-vending-machine");
  if (!target) throw new Error("첫 가구 누락");
  const { entry } = target;
  const record = createStudioBg3dCacheTestRecord("storage", `sha256:${entry.sha256}`);
  const cached = createStudioBg3dCacheTestEntry({ ...record, byteSize: entry.byteLength }, "webgpu");
  cached.root.add(new Mesh(new BoxGeometry(0.9, 1.9, 0.7)));
  const key = studioBg3dModelCacheKey(record.id, "webgpu");
  const cache = new Map([[key, cached]]);
  const ctx = {
    stageCamera, modelRootCacheRef: { current: cache }, materialBackend: "webgpu" as const,
    commitImmediateHistoryTransition: vi.fn<StudioBg3dModelImportActionsContext["commitImmediateHistoryTransition"]>(),
    replaceCanonicalDocumentState: vi.fn<StudioBg3dModelImportActionsContext["replaceCanonicalDocumentState"]>(),
    setSelectedIds: vi.fn(), setRefTick: vi.fn(),
  };
  return { host, target, scene, history, body, viewport, frame, applyView, ctx, importer, cached, cache, key };
}

describe("장면에 처음 도착한 인물과 가구의 구도", () => {
  it.each([
    [16 / 9, undefined, portrait], [375 / 812, 16 / 9, portrait], [16 / 9, null, portrait], [1, undefined, defaults.camera],
  ] as const)("뷰포트 %f와 복제 비율 %s에서 발끝과 실제 자판기를 함께 담고 한 번에 되돌린다", async (aspect, preview, start) => {
    const { host, target, scene, history, body, frame, applyView, ctx, importer, cached, cache, key } = fixture(preview, start);
    const { root } = await loadStageMesh(target.entry.assetUrl);
    root.scale.setScalar(0.5);
    root.position.set(0.1, -0.15, 0.2);
    cache.clear();
    ctx.commitImmediateHistoryTransition.mockImplementation((primitives, customModels, document, before, options) => {
      if (!before || !options?.preserveBeforeCamera) throw new Error("가구를 놓기 직전 구도가 없습니다.");
      commitStudioBg3dHistoryTransition(history, {
        before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }), commandId: options.commandId,
      });
    });
    importer.mockImplementation(async (_files, _rights, _signal, mount, placements, initialCamera, _replacement, current, placed) => {
      if (!current?.()) return false;
      const loaded = { ...cached, root, normalizationScale: 0.5 };
      cache.set(key, loaded);
      frame.viewportAspect = aspect;
      const models = createStudioBg3dImportedInstances(cached.record.id, 0, [1, 1, 1], loaded, mount, placements?.[0]);
      commitStudioBg3dModelImport(ctx, scene, models, initialCamera);
      placed?.();
      return true;
    });
    const done = vi.fn();
    expect(await placeArrivingFloorProp(host, target, new AbortController().signal, done, fetchAsset)).toBe(true);
    expect(done).toHaveBeenCalledTimes(1);
    expect(ctx.commitImmediateHistoryTransition).toHaveBeenCalledTimes(1);
    const [, [model], document] = ctx.commitImmediateHistoryTransition.mock.calls[0];
    expect(applyView).toHaveBeenCalledExactlyOnceWith(document.camera);
    expect(ctx.replaceCanonicalDocumentState).toHaveBeenCalledExactlyOnceWith({ customModels: [model], document });
    expect(document).toEqual({ ...scene.document, camera: frame.view });
    expect(document.camera).not.toHaveProperty("fitArrivingFloorProp");
    const encoded = serializeStudioBg3dSceneDocument(document);
    const restored = encoded && parseStudioBg3dSceneDocument(encoded);
    if (!restored) throw new Error("구도를 저장할 수 없습니다.");
    expect(isStillStudioBg3dNavigationView(restored.camera, frame.view)).toBe(true);
    expect(root.parent).toBeNull();
    const placed = new Group().add(root.clone());
    placed.position.fromArray(model.position);
    placed.rotation.set(...model.rotation);
    placed.scale.fromArray(model.scale);
    const furniture = new Box3().setFromObject(placed, true);
    expect(furniture.min.y).toBeCloseTo(0);
    expect(furniture.max.y).toBeCloseTo(target.entry.besideCast?.heightMeters ?? 0);
    const size = { width: aspect * 1000, height: 1000 };
    const safe = resolveStudioBg3dCaptureFrame({ viewportWidth: size.width, viewportHeight: size.height,
      aspectRatio: preview === undefined ? 9 / 16 : preview });
    if (!safe) throw new Error("촬영 범위 누락");
    const camera = new PerspectiveCamera(50, aspect);
    expect(applyStudioBg3dViewToThreeCamera(camera, null, restored.camera, size)).toBe(true);
    let extent = 0;
    for (const { min, max } of [new Box3().setFromObject(body, true), furniture]) {
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
        const point = new Vector3(x, y, z).project(camera);
        expect(Math.abs(point.z)).toBeLessThan(1);
        extent = Math.max(extent, Math.abs(point.x) * safe.scaleX, Math.abs(point.y) * safe.scaleY);
      }
    }
    expect(extent).toBeGreaterThan(0.6);
    expect(extent).toBeLessThan(0.94);
    expect(stepStudioBg3dCommandHistory(history, "undo")?.state).toMatchObject({ customModels: [], document: scene.document });
    expect(history.historyCommandTimelineRef.current?.canUndo).toBe(false);
    expect(stepStudioBg3dCommandHistory(history, "redo")?.state).toMatchObject({ customModels: [model], document });
  });

  it("초안, 사용자 구도, 편집 이력과 잠금이 있으면 시작할 때와 확정할 때 모두 보존한다", () => {
    const { host, target, scene, cached, frame } = fixture();
    const model = createBgCustomModelInstance(cached.record.id, 0);
    const changes: Partial<FloorPropHost>[] = [
      { initialScene: scene.document }, { openedUnappliedDraft: { document: scene.document, savedAt: 1, lineArtPreview: false } },
      { cameraFrameLocked: true }, { cameraLensGestureBeforeViewRef: { current: portrait } },
      { cameraNavigation: { state: { count: 2, restoring: false, mapOpen: false, activeShotId: null } } },
      { dollyZoom: { isActive: () => true } }, { pendingInitialCameraRef: { current: portrait } },
      { canUndo: true }, { canRedo: true }, { historyCommandTimelineRef: { current: null } },
      { viewportApiRef: { current: null } },
    ];
    for (const change of changes) {
      const live = { ...host };
      const camera = captureArrivingFloorPropCamera(live, target.entry);
      expect(camera?.fitArrivingFloorProp?.(model, cached, frame)).toBeTruthy();
      Object.assign(live, change);
      expect(captureArrivingFloorPropCamera(live, target.entry)).toBeUndefined();
      expect(camera?.fitArrivingFloorProp?.(model, cached, frame)).toBeNull();
    }
  });

  it.each(["시점 복귀", "렌즈", "출력 비율", "이력 변경", "뷰포트 해제", "카메라 없음", "캐시 없음",
    "캐시 비움", "다른 원본", "다른 백엔드", "인물 측정 실패", "가구 측정 실패"])(
    "가져오는 도중 %s 상황에서는 가구만 추가한다", mode => {
      const { host, target, scene, ctx, frame, applyView, viewport, history, cached, cache, key, body } = fixture();
      const camera = captureArrivingFloorPropCamera(host, target.entry);
      expect(camera?.fitArrivingFloorProp).toBeTypeOf("function");
      if (mode === "시점 복귀") viewport.markInteraction();
      if (mode === "렌즈") frame.view = { ...portrait, zoom: 1 + 1e-12 };
      if (mode === "출력 비율") Object.assign(host, { cutCopy: { source: { page, bundleId: "copy" }, frameId: null, previewAspectRatio: null } });
      if (mode === "이력 변경") resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(scene));
      if (mode === "뷰포트 해제") Object.assign(ctx.stageCamera.viewportApiRef, { current: null });
      if (mode === "캐시 비움") cache.clear();
      if (mode === "다른 원본") cache.set(key, { ...cached, record: { ...cached.record, byteSize: 32 } });
      if (mode === "인물 측정 실패") body.visible = false;
      if (mode === "가구 측정 실패") cached.root.clear();
      const models = [createBgCustomModelInstance(cached.record.id, 0)];
      const options = {
        ...ctx, stageCamera: mode === "카메라 없음" ? undefined : ctx.stageCamera,
        modelRootCacheRef: mode === "캐시 없음" ? undefined : ctx.modelRootCacheRef,
        materialBackend: mode === "다른 백엔드" ? "webgl" as const : ctx.materialBackend,
      };
      commitStudioBg3dModelImport(options, scene, models, camera);
      expect(applyView).not.toHaveBeenCalled();
      expect(ctx.stageCamera.pendingInitialCameraRef.current).toBeNull();
      expect(ctx.replaceCanonicalDocumentState).toHaveBeenCalledExactlyOnceWith({ customModels: models });
      expect(ctx.commitImmediateHistoryTransition.mock.calls[0][2]).toBe(scene.document);
      expect(ctx.commitImmediateHistoryTransition.mock.calls[0][4]?.preserveBeforeCamera).toBeUndefined();
    });

  it("가구를 이력에 기록하지 못하면 구도를 먼저 움직이거나 예약하지 않는다", () => {
    const { host, target, scene, ctx, cached, applyView } = fixture();
    const camera = captureArrivingFloorPropCamera(host, target.entry);
    ctx.commitImmediateHistoryTransition.mockImplementation(() => { throw new Error("기록 실패"); });
    expect(() => commitStudioBg3dModelImport(ctx, scene, [createBgCustomModelInstance(cached.record.id, 0)], camera)).toThrow("기록 실패");
    expect(ctx.commitImmediateHistoryTransition.mock.calls[0][4]?.preserveBeforeCamera).toBe(true);
    expect(ctx.replaceCanonicalDocumentState).not.toHaveBeenCalled();
    expect(applyView).not.toHaveBeenCalled();
    expect(ctx.stageCamera.pendingInitialCameraRef.current).toBeNull();
  });
});
