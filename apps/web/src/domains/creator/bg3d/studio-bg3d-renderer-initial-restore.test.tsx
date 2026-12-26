// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { collectCharacterEyeHighlightOverlays } from "../character-platform/runtime/character-eye-highlight-runtime";
import { DEFAULT_CHARACTER_EYE_HIGHLIGHT, editCharacterEyeHighlight } from "../contracts/character-document/character-eye-highlight";
import { useStudioBg3dSharedCharacterStatus } from "../scene-3d/useStudioBg3dSharedCharacterStatus";
import { encodeBg3dSceneWithModelsHash } from "../workspace/background-3d-model";
import { captureStudioBg3dShot } from "../contracts/studio-bg3d-scene-document-shots";
import { createStudioShared3dSceneSession, studioShared3dCharacterStageTransformHash } from "../workspace/shared-3d-scene-bridge";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { normalizeStudioBg3dSceneDocument, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";
import { createSceneGlbFixture, deferredSceneGlb, disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import { studioBg3dSceneForCut } from "./studio-bg3d-opening";
import { useStudioBg3dEditorRestoreEffects } from "./useStudioBg3dEditorRestoreEffects";
import { useStudioBg3dCanonicalDocumentState } from "./useStudioBg3dCanonicalDocumentState";
import { commitStudioBg3dMeasurementEditorDocument, type StudioBg3dMeasurementEditorHost } from "./studio-bg3d-measurement-editor-host";
import { setStudioBg3dMeasurementUnit } from "./studio-bg3d-measurement";
import { readStudioBg3dSceneMeasurements } from "./studio-bg3d-scene-measurements";
import { StudioBg3dEngineRecoveryActions } from "./StudioBg3dEngineRecoveryActions";
import { createStudioActorDrawing, studioActorVisibleDrawing } from "./studio-bg3d-actor-drawing";
import { applyOrDeferStudioBg3dHistoryCamera, rememberStudioBg3dCameraBeforeViewportRemount } from "./studio-bg3d-camera-history-transition";
import { acquireStudioBg3dSharedCharacterCaptureAuthorityLease, verifyStudioBg3dSharedCharacterCaptureAuthorityLease } from "./studio-bg3d-shared-character-capture-authority";
import { createStudioBg3dLinkedCharacterCapture } from "./studio-bg3d-shared-stage-projection";
import { studioBg3dCaptureCharacterAuthorityDraft } from "./useStudioBg3dCutVrmSession";
import { useStudioBg3dEngineRuntime, type UseStudioBg3dEngineRuntimeOptions } from "./useStudioBg3dEngineRuntime";

import type { BgPrimitive } from "../workspace/background-3d-metadata";
import type { Bg3dModelHashResolution } from "./bg3d-model-library";
import type { StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import type { StudioBg3dModelAttachment, StudioBg3dSceneDocument } from "./studio-bg3d-scene-document-types";
import type { StudioBg3dMeasurementCommandHost } from "./studio-bg3d-measurement-command";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dCanonicalDocumentMutation } from "./useStudioBg3dCanonicalDocumentState";

const ports = vi.hoisted(() => ({ wait: vi.fn<() => Promise<void>>(),
  resolve: vi.fn<typeof import("./bg3d-model-library")["resolveBg3dModelHashV12"]>(),
  admit: vi.fn<typeof import("./studio-bg3d-model-runtime-admission")["admitAndCacheStudioBg3dModel"]>(), parse: vi.fn() }));
vi.mock("./studio-bg3d-editor-runtime-bindings", async () => {
  const react = await import("react"), document = await import("./studio-bg3d-scene-document"), derivations = await import("./studio-bg3d-editor-derivations");
  const runtime = await import("./studio-bg3d-scene-runtime"), admission = await import("./studio-bg3d-model-runtime-admission"), model = await import("../workspace/background-3d-model");
  const removal = await import("./studio-bg3d-scene-removal"), material = await import("./studio-bg3d-model-material-variant");
  return { ...react, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT: document.DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    canonicalSceneDocument: derivations.canonicalSceneDocument, createStudioBg3dHistorySnapshot: derivations.createStudioBg3dHistorySnapshot,
    studioBg3dHistoryDocumentAtView: derivations.studioBg3dHistoryDocumentAtView,
    hydrateStudioBg3dDocumentToRuntime: runtime.hydrateStudioBg3dDocumentToRuntime,
    resolveBg3dModelHash: ports.resolve, admitAndCacheModel: ports.admit,
    attachmentMatchesRecord: admission.attachmentMatchesRecord, bindModelAttachment: admission.bindModelAttachment,
    disposeModelCache: admission.disposeStudioBg3dModelCache, readGenericWorkflowMapsFromAttachments: admission.readGenericWorkflowMapsFromAttachments,
    readStudioBg3dModelCacheEntry: material.readStudioBg3dModelCacheEntry,
    planStudioBg3dDeletedAttachmentReconciliation: removal.planStudioBg3dDeletedAttachmentReconciliation,
    parseBg3dSceneWithModelsFromDataUrl: (value: string | undefined) => { ports.parse(value); return model.parseBg3dSceneWithModelsFromDataUrl(value); },
    studioBg3dModalOperationCoordinator: { waitForSceneMutationLane: ports.wait }, resolveDeviceQuality: derivations.resolveDeviceQuality,
  };
});
function historyRefs(): StudioBg3dHistoryCommandRefs {
  return { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
}
interface RestoreProps { readonly renderer: object | null; readonly session: object; readonly initialScene?: StudioBg3dSceneDocument; readonly initialDataUrl?: string; readonly recoveryCeiling?: boolean; readonly openingScene?: StudioBg3dSceneDocument }

/** 실제 hook·canonical parser·hydrate·binding·history를 쓰고 저장/renderer admission만 대기시킨다. */
function useRestoreFixture(props: RestoreProps) {
  const { primitives, setPrimitives, customModels, setCustomModels, sceneBaseDocument: base, setSceneBaseDocument,
    liveSceneRef: live } = useStudioBg3dCanonicalDocumentState({ initialDocument: props.initialScene ?? DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT });
  const [busy, setBusy] = useState(true), [error, setError] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false), [, setCanRedo] = useState(false), [, setSelectedIds] = useState(new Set<string>()), [, setRefTick] = useState(0);
  const history = useRef(historyRefs()).current, session = useRef(props.session); session.current = props.session;
  const cache = useRef(new Map<string, StudioBg3dModelRootCacheEntry>()), pending = useRef(new Map<string, unknown>());
  const attachments = useRef(new Map<string, StudioBg3dModelAttachment>()), storageIds = useRef(new Map<string, string>());
  const restoreAbort = useRef<AbortController | null>(null), cameraPending = useRef<StudioBg3dSceneDocument["camera"] | null>(null), viewport = useRef({ applyView: () => true, readView: () => base.camera, readFramingState: () => null });
  const adapted = tryAdaptStudioBg3dRuntimeToDocument({ primitives, customModels, baseDocument: base, attachmentByStorageModelId: attachments.current });
  const document = adapted.ok ? adapted.value.document : base;
  const host = useRef<Record<string, unknown>>({ physicsGenerationRef: { current: 0 }, physicsAbortRef: { current: null }, physicsAnimationFrameRef: { current: null },
    physicsSessionRef: { current: null }, latestPhysicsSamplesRef: { current: [] }, physicsPhaseRef: { current: "idle" },
    setPhysicsPhase: vi.fn(), setPhysicsProgress: vi.fn(), setPhysicsCurrentSeconds: vi.fn(), setPhysicsError: vi.fn(), setFailedCloneIds: vi.fn(), setReadyCloneIds: vi.fn(),
    setGenericModelSourceFormats: vi.fn(), setGenericModelClassifications: vi.fn(), viewportHostRef: { current: null },
    captureInFlightRef: { current: false }, cameraLensGestureBeforeViewRef: { current: null } });
  Object.assign(host.current, { open: true, operation: "update", modelRenderer: props.renderer, initialScene: props.initialScene, initialDataUrl: props.initialDataUrl, openingScene: props.openingScene,
    recoveryQuality: { active: props.recoveryCeiling === true },
    modalAssetSessionRef: session, sceneRestoreAbortRef: restoreAbort, isModalAssetSessionCurrent: (candidate: object) => candidate === session.current,
    ...history, modelRootCacheRef: cache, modelLoadPendingRef: pending, attachmentByStorageModelIdRef: attachments, storageModelIdByAttachmentIdRef: storageIds,
    physicsRuntimeSourceRef: live, pendingInitialCameraRef: cameraPending, viewportApiRef: viewport,
    primitives, customModels, sceneBaseDocument: document, isRestoringScene: busy, isBatchRenderingShots: false,
    setPrimitives, setCustomModels, setSceneBaseDocument, setIsRestoringScene: setBusy, setSceneRecoveryError: setError, setError: vi.fn(),
    setSelectedIds, setCanUndo, setCanRedo, setRefTick });
  const editor = host.current as unknown as StudioBg3dEditorHostBag;
  useStudioBg3dEditorRestoreEffects(editor);
  return { primitives, customModels, document, base, busy, error, canUndo, history, restoreAbort, attachments,
    editor, viewport, cameraPending, changed: () => editor.hasUnappliedUpdate?.(), setSceneBaseDocument, setPrimitives,
    editX(x: number) {
      setPrimitives((current) => current.map((primitive, index) => index === 0 ? { ...primitive, position: [x, primitive.position[1], primitive.position[2]] } : primitive));
      setSceneBaseDocument(normalizeStudioBg3dSceneDocument({ ...document,
        nodes: document.nodes.map((node, index) => index === 0 ? { ...node, transform: { ...node.transform, position: [x, node.transform.position[1], node.transform.position[2]] } } : node) }));
    } };
}
async function flush() { await act(async () => { for (let index = 0; index < 12; index += 1) await Promise.resolve(); }); }
async function fourNodeFixture() {
  const f = await createSceneGlbFixture();
  f.runtime.current = { ...f.runtime.current, primitives: [f.primitive, { ...f.primitive, id: "second-box", position: [3, 0.5, 0] }, { ...f.primitive, id: "third-box", position: [-2, 0.5, 0] }] }; f.refresh();
  if (!f.entry || !f.record) throw Error("실제 검증 모델 필요");
  const entry = f.entry, record = f.record;
  ports.resolve.mockResolvedValue({ record, deletionReceipt: null });
  ports.admit.mockImplementation(async (args) => {
    if (!args.isActive() || args.signal?.aborted) throw Error("오래된 renderer 요청");
    const cloned = { ...entry, root: entry.root.clone(true), dispose: vi.fn() }; args.cache.set(record.id, cloned); return cloned;
  });
  return { ...f, record, entry, initialScene: f.runtime.current.document };
}
beforeEach(() => {
  // Node WebCrypto가 만든 foreign ArrayBuffer를 DOM realm의 복사본으로 돌려준다. 실제 SHA 계산은 유지한다.
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  vi.spyOn(crypto.subtle, "digest").mockImplementation(async (algorithm, data) => {
    const value = await digest(algorithm, data), copy = new ArrayBuffer(value.byteLength); new Uint8Array(copy).set(new Uint8Array(value)); return copy;
  });
  ports.wait.mockReset().mockResolvedValue(undefined); ports.resolve.mockReset(); ports.admit.mockReset(); ports.parse.mockClear();
});
afterEach(() => { cleanup(); disposeSceneGlbFixtures(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("실제 restore hook의 초기 renderer 교체", () => {
  it("눈빛을 꾸민 배우를 추가한 뒤 WebGL2로 계속하면 현재 구도와 같은 배우가 원고 삽입까지 유지된다", async () => {
    const initialScene = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, session = {};
    const renderers = { webgpu: {}, webgl2: {} }, savePreference = vi.fn(async () => undefined);
    const options: UseStudioBg3dEngineRuntimeOptions = {
      enabled: true, deviceProfile: "desktop", antialias: true, createWebGpuRenderer: vi.fn(),
      loadPreference: async () => "webgpu", savePreference,
      probe: async () => ({ supported: true, reason: "available", computeSupported: true, timestampQuerySupported: false, limits: {} }),
      probeWebgl2: () => ({ supported: true, reason: "available" }),
    };
    const eyeHighlight = editCharacterEyeHighlight(DEFAULT_CHARACTER_EYE_HIGHLIGHT, {
      look: { mirror: true }, spot: { shape: "heart-glint", offsetX: 0.2, size: 1.4 },
    });
    const stageTransform = { position: [1.2, 0, -2] as const, rotationY: .5 };
    const cast = createStudioShared3dSceneSession([{
      elementId: "hero", stageId: "garden", stageTransform,
      scene: {
        ...createStudioVrmSceneDocument({ source: "bundled", id: "sample", name: "루미" }),
        characterDocumentId: "character:artist",
        characterDrawing: {
          version: 1, modelKey: "sample", groom: { version: 1, topologyRevision: "sample:eyes", groups: [] },
          ink: [], materials: [], hairBase: null, originalHair: null, outline: null, eyeHighlight,
        },
      },
    }]);
    const view = renderHook(({ added }) => {
      const stage = useStudioBg3dSharedCharacterStatus({
        open: true, operation: "insert", scopeKey: "page", initialScene, sceneSession: added ? cast : undefined,
      });
      const engine = useStudioBg3dEngineRuntime({
        ...options, observedWebglOnlyFeatures: { vrmCharacters: stage.sharedCharacters.length > 0 },
      });
      const renderer = engine.plan.status === "available" ? renderers[engine.plan.backend] : null;
      const editor = useRestoreFixture({ renderer, session, initialScene });
      return { editor, engine, stage };
    }, { initialProps: { added: false } });
    await waitFor(() => expect(view.result.current.editor.busy).toBe(false));
    const before = view.result.current.editor;
    expect(view.result.current.engine.plan).toMatchObject({ backend: "webgpu", status: "available" });
    const edited = { ...before.base.camera, fovDegrees: 41 };
    act(() => before.setSceneBaseDocument({ ...before.base, camera: edited }));
    // 캔버스가 사라질 때 아직 원고에 쓰지 않은 마지막 확대까지 다음 뷰포트로 넘긴다.
    const live = { ...edited, zoom: 1.6 };
    before.viewport.current.readView = () => live;
    rememberStudioBg3dCameraBeforeViewportRemount(before.viewport.current, before.cameraPending);
    view.rerender({ added: true });
    const blocked = view.result.current.engine;
    expect(blocked.plan).toMatchObject({ backend: "webgpu", status: "unavailable", reason: "webgl-only-vrm-character" });
    expect(blocked.glFactory).toBeNull();
    expect(savePreference).not.toHaveBeenCalled();
    const authority = () => {
      const stage = view.result.current.stage;
      return { revision: 1, ...studioBg3dCaptureCharacterAuthorityDraft(stage.includeSharedCharactersInCapture,
        stage.sharedCharacters, stage.sharedCharacterCaptureReadiness, stage.sharedCharacterStatuses) };
    };
    expect(acquireStudioBg3dSharedCharacterCaptureAuthorityLease(authority()).ok).toBe(false);
    const actions = render(<StudioBg3dEngineRecoveryActions preference={blocked.preference}
      webgl2Supported={blocked.webgl2Probe.supported} onPreferenceChange={blocked.setPreference} />);
    fireEvent.click(actions.getByRole("button", { name: "WebGL2로 계속" }));
    await flush();
    const { engine, editor, stage } = view.result.current;
    expect(engine.plan).toMatchObject({ backend: "webgl2", status: "available" });
    expect(savePreference).toHaveBeenCalledWith("webgl2");
    expect(editor.busy).toBe(false);
    expect(editor.document.camera).toEqual(edited);
    const pending = editor.cameraPending.current, applyView = vi.fn(() => true);
    if (!pending) throw new Error("전환할 카메라가 없어요.");
    applyOrDeferStudioBg3dHistoryCamera({ applyView }, editor.cameraPending, pending);
    expect(applyView).toHaveBeenCalledWith(live);
    expect(editor.cameraPending.current).toBeNull();
    const [hero] = stage.sharedCharacters;
    const drawing = studioActorVisibleDrawing(hero?.scene.characterDrawing);
    if (!hero || !drawing) throw new Error("전환 후 눈 하이라이트가 사라졌어요.");
    expect(drawing.eyeHighlight).toEqual(eyeHighlight);
    const vrm = createAuthoringPoseVrm(), geometry = new PlaneGeometry(.02, .02), iris = new MeshBasicMaterial({ name: "EyeIris" });
    for (const x of [-.032, .032]) {
      const surface = new Mesh(geometry, iris);
      surface.position.set(x, 1.5, .09);
      vrm.scene.add(surface);
    }
    const loaded = Promise.withResolvers<void>();
    const actor = createStudioActorDrawing(vrm, drawing, engine.plan.backend === "webgpu", loaded.resolve);
    try {
      expect(actor.check()).toBe("loading");
      await loaded.promise;
      expect(actor.check()).toBe("ready");
      expect(collectCharacterEyeHighlightOverlays(vrm.scene)).toHaveLength(2);
      act(() => stage.updateSharedCharacterStatus(hero.runtimeKey, "ready"));
      const result = acquireStudioBg3dSharedCharacterCaptureAuthorityLease(authority());
      if (!result.ok) throw new Error("배우가 준비된 뒤에도 원고 삽입이 막혔어요.");
      expect(verifyStudioBg3dSharedCharacterCaptureAuthorityLease(result.lease, authority(), "raster").ok).toBe(true);
      const receipt = verifyStudioBg3dSharedCharacterCaptureAuthorityLease(result.lease, authority(), "receipt");
      if (!receipt.ok) throw new Error("삽입 시점의 배우를 확인하지 못했어요.");
      expect(createStudioBg3dLinkedCharacterCapture(receipt.captureElementIds, view.result.current.stage.sharedCharacters))
        .toMatchObject({ elementIds: ["hero"], stagePlacements: [{ expectedRuntimeKey: cast.characters[0]?.runtimeKey, transform: stageTransform }] });
    } finally {
      actor.dispose();
      geometry.dispose();
      iris.dispose();
    }
  });

  it.each([false, true])("초기 복원과 renderer 재마운트의 모델 admission이 recovery=%s 상한을 유지한다", async recoveryCeiling => {
    const f = await fourNodeFixture(), session = {};
    const props = { renderer: {}, session, initialScene: f.initialScene, recoveryCeiling };
    const view = renderHook(useRestoreFixture, { initialProps: props });
    for (const remount of [false, true]) {
      if (remount) { ports.admit.mockClear(); view.rerender({ ...props, renderer: {} }); }
      await flush(); expect(view.result.current.busy).toBe(false); expect(ports.admit).toHaveBeenCalledOnce();
      const quality = ports.admit.mock.calls[0]?.[0].quality;
      expect(quality?.reasons.some(reason => reason.code === "session-recovery-ceiling")).toBe(recoveryCeiling);
      expect(quality?.antialias).toBe(!recoveryCeiling && f.initialScene.render.antialias);
      if (recoveryCeiling) {
        expect(quality?.profile).toBe("mobile"); expect(quality?.effectiveDpr).toBeLessThanOrEqual(0.75);
        expect(quality?.shadows).toBe(false);
      }
    }
  });

  it("새로 열면 고른 컷의 비율로 시작하고, 그 비율을 되돌릴 수 있는 변경으로 남기지 않는다", async () => {
    const openingScene = studioBg3dSceneForCut(DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, { x: 60, y: 100, width: 600, height: 400 });
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: {}, session: {}, openingScene } });
    await flush();
    expect(view.result.current.document.output.exportAspectRatio).toBe(1.5);
    expect(view.result.current.history.historyRef.current.map(({ document }) => document?.output.exportAspectRatio)).toEqual([1.5]);
    expect(view.result.current.canUndo).toBe(false);
  });

  it("재개방 직후와 편집을 되돌린 뒤에는 묻지 않고, GPU 교체 중에는 실제 변경을 잊지 않는다", async () => {
    const { initialScene } = await fourNodeFixture(), session = {};
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: {}, session, initialScene } });
    await flush();
    const before = view.result.current;
    expect(before.changed()).toBe(false);
    act(() => before.editX(7));
    expect(before.changed()).toBe(true);
    view.rerender({ renderer: {}, session, initialScene });
    await flush();
    expect(view.result.current.changed()).toBe(true);
    act(() => {
      before.setPrimitives(before.primitives.map(item => ({ ...item })));
      before.setSceneBaseDocument({ ...before.base });
    });
    expect(view.result.current.changed()).toBe(false);
    act(() => before.setSceneBaseDocument({ ...before.base, output: { ...before.base.output, exportAspectRatio: 9 / 16 } }));
    expect(view.result.current.changed()).toBe(true);
    view.rerender({ renderer: {}, session: {}, initialScene });
    await flush();
    expect(view.result.current.changed()).toBe(false);
  });

  it("뷰포트 초기화와 패널·선택 변경은 무시하고 실제 카메라와 저장 구도는 보호한다", async () => {
    const initialScene = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: {}, session: {}, initialScene } });
    await flush();
    const f = view.result.current, camera = f.base.camera;
    const state = { ready: false, restoring: false };
    Object.assign(f.editor, { cameraNavigation: { state }, selectedIds: new Set(["desk"]), activePanelTab: "models" });
    f.viewport.current.readView = () => ({ ...camera, zoom: 2 });
    expect(f.changed()).toBe(false);
    state.ready = true;
    f.cameraPending.current = camera;
    expect(f.changed()).toBe(false);
    f.cameraPending.current = null;
    expect(f.changed()).toBe(true);
    f.viewport.current.readView = () => ({ ...camera, fovDegrees: camera.fovDegrees + 1e-12 });
    expect(f.changed()).toBe(false);
    const shot = captureStudioBg3dShot(f.base, { id: "next", name: "다음 컷" }, "camera");
    if (!shot) throw new Error("구도를 저장하지 못했어요.");
    act(() => f.setSceneBaseDocument(shot));
    expect(f.changed()).toBe(true);
    act(() => f.setSceneBaseDocument(f.base));
    expect(f.changed()).toBe(false);
  });

  it("원고 캐릭터 연결이 늦어져도 실제 배치를 바꾼 동안에만 확인한다", async () => {
    const initialScene = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: {}, session: {}, initialScene } });
    await flush();
    const f = view.result.current;
    const cast = createStudioShared3dSceneSession([{
      elementId: "hero", label: "주인공", stageId: "greenhouse", scene: createStudioVrmSceneDocument(),
      stageTransform: { position: [0, 0, 0], rotationY: 0 },
    }]);
    const hero = cast.characters[0];
    if (!hero) throw new Error("연결 인물이 필요해요.");
    Object.assign(f.editor, { sharedSceneSession: cast, sharedCharacters: [hero] });
    expect(f.changed()).toBe(false);
    const moved = { ...hero.stageTransform, position: [1, 0, 0] as const };
    Object.assign(f.editor, { sharedCharacters: [{ ...hero, stageTransform: moved, placementHash: studioShared3dCharacterStageTransformHash(moved) }] });
    expect(f.changed()).toBe(true);
    Object.assign(f.editor, { sharedCharacters: [hero] });
    expect(f.changed()).toBe(false);
  });

  it("renderer 재생성 완료 뒤 자기 복원 잠금을 해제해 실제 측정 단위 명령을 커밋한다", async () => {
    const f = await fourNodeFixture(), session = {}, firstRenderer = {}, nextRenderer = {};
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: firstRenderer, session, initialScene: f.initialScene } });
    await flush();
    const lane = deferredSceneGlb<void>();
    ports.wait.mockReturnValueOnce(lane.promise);
    view.rerender({ renderer: nextRenderer, session, initialScene: f.initialScene });
    await flush();
    expect(view.result.current.busy).toBe(true);
    expect(view.result.current.restoreAbort.current).toBeInstanceOf(AbortController);
    await act(async () => { lane.resolve(); await lane.promise; });
    await flush();
    expect(view.result.current.busy).toBe(false);
    expect(view.result.current.restoreAbort.current).toBeNull();

    // 실제 복원 결과와 controller ref를 실제 측정 command/codec에 연결한다.
    const restored = view.result.current;
    const live = { current: { primitives: restored.primitives, customModels: restored.customModels, document: restored.document, revision: 0 } };
    const commit = vi.fn<StudioBg3dMeasurementCommandHost["commitImmediateHistoryTransition"]>();
    const replace = vi.fn((mutation: StudioBg3dCanonicalDocumentMutation) => {
      live.current = { ...live.current, document: mutation.document ?? live.current.document, revision: live.current.revision + 1 };
      return live.current;
    });
    const host: StudioBg3dMeasurementEditorHost = {
      open: true, modelRenderer: nextRenderer, isRestoringScene: restored.busy,
      isCapturing: false, isBatchRenderingShots: false, physicsInteractionLocked: false,
      sceneRestoreAbortRef: restored.restoreAbort, captureInFlightRef: { current: false },
      modalAssetSessionRef: { current: session }, physicsRuntimeSourceRef: live,
      attachmentByStorageModelIdRef: restored.attachments,
      commitImmediateHistoryTransition: commit, replaceCanonicalDocumentState: replace,
    };
    const current = readStudioBg3dSceneMeasurements(live.current.document);
    const next = setStudioBg3dMeasurementUnit(current, "mm");
    if (!next.ok) throw Error("측정 단위 변경 입력이 필요합니다.");
    expect(commitStudioBg3dMeasurementEditorDocument(host, next.document, current))
      .toMatchObject({ ok: true, changed: true, document: { unit: "mm" } });
    expect(commit).toHaveBeenCalledOnce();expect(replace).toHaveBeenCalledOnce();
    expect(readStudioBg3dSceneMeasurements(live.current.document).unit).toBe("mm");
  });

  it("늦게 끝난 이전 renderer 재생성은 새 renderer의 복원 controller와 잠금을 해제하지 않는다", async () => {
    const f = await fourNodeFixture(), session = {};
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: {}, session, initialScene: f.initialScene } });
    await flush();
    const previous = deferredSceneGlb<void>(), latest = deferredSceneGlb<void>();
    ports.wait.mockReturnValueOnce(previous.promise).mockReturnValueOnce(latest.promise);
    view.rerender({ renderer: {}, session, initialScene: f.initialScene });
    await flush();
    const previousController = view.result.current.restoreAbort.current;
    expect(previousController).toBeInstanceOf(AbortController);
    view.rerender({ renderer: {}, session, initialScene: f.initialScene });
    await flush();
    const latestController = view.result.current.restoreAbort.current;
    expect(latestController).toBeInstanceOf(AbortController);
    expect(latestController).not.toBe(previousController);
    await act(async () => { previous.resolve(); await previous.promise; });
    await flush();
    expect(view.result.current.restoreAbort.current).toBe(latestController);
    expect(latestController?.signal.aborted).toBe(false);
    expect(view.result.current.busy).toBe(true);
    await act(async () => { latest.resolve(); await latest.promise; });
    await flush();
    expect(view.result.current.restoreAbort.current).toBeNull();
    expect(view.result.current.busy).toBe(false);
  });

  it("pending 원본 4node를 새 renderer에서 다시 hydrate하고 늦은 이전 요청은 완료를 발행하지 않는다", async () => {
    const f = await fourNodeFixture(), old = deferredSceneGlb<Bg3dModelHashResolution>(), session = {}, gpu = {}, webgl = {};
    ports.resolve.mockReturnValueOnce(old.promise); vi.useFakeTimers();
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: gpu, session, initialScene: f.initialScene } }); await flush();
    expect(ports.resolve).toHaveBeenCalledOnce(); expect(view.result.current.busy).toBe(true); expect(view.result.current.primitives).toHaveLength(0);
    view.rerender({ renderer: webgl, session, initialScene: f.initialScene }); await flush();
    expect(view.result.current.busy).toBe(false); expect(view.result.current.error).toBeNull();
    expect(view.result.current.primitives).toHaveLength(3); expect(view.result.current.customModels).toHaveLength(1); expect(view.result.current.document.nodes).toHaveLength(4);
    expect(ports.admit.mock.calls.map(([args]) => args.renderer)).toEqual([webgl]);
    act(() => view.result.current.editX(7)); act(() => vi.advanceTimersByTime(450));
    const history = structuredClone(view.result.current.history.historyRef.current), index = view.result.current.history.historyIndexRef.current;
    await act(async () => { old.resolve({ record: f.record, deletionReceipt: null }); await old.promise; }); await flush();
    expect(view.result.current.primitives[0].position[0]).toBe(7); expect(view.result.current.error).toBeNull();
    view.rerender({ renderer: {}, session, initialScene: f.initialScene }); await flush();
    expect(view.result.current.primitives[0].position[0]).toBe(7); expect(view.result.current.customModels).toHaveLength(1);
    expect(view.result.current.history.historyRef.current).toEqual(history); expect(view.result.current.history.historyIndexRef.current).toBe(index);
    expect(view.result.current.canUndo).toBe(true);
  });

  it("실패한 canonical 복원은 완료가 아니며 다음 renderer에서 원래 모델을 다시 읽는다", async () => {
    const f = await fourNodeFixture(), session = {};
    ports.resolve.mockResolvedValueOnce({ record: null, deletionReceipt: null }); vi.useFakeTimers();
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: {}, session, initialScene: f.initialScene } }); await flush();
    expect(view.result.current.error).toBeTypeOf("string"); expect(view.result.current.customModels).toHaveLength(0);
    view.rerender({ renderer: {}, session, initialScene: f.initialScene }); await flush();
    expect(view.result.current.error).toBeNull(); expect(view.result.current.primitives).toHaveLength(3); expect(view.result.current.customModels).toHaveLength(1);
    expect(ports.resolve).toHaveBeenCalledTimes(2);
  });

  it("마지막 이전 조회가 reject해도 삭제 reconciliation이 새 renderer의 편집 문서를 덮지 않는다", async () => {
    const f = await fourNodeFixture(), session = {}, attachment = f.initialScene.attachments[0];
    if (!attachment) throw Error("원본 첨부 필요");
    const hash: `sha256:${string}` = `sha256:${"a".repeat(64)}`;
    const deleted: StudioBg3dModelAttachment = { ...attachment, id: "already-deleted-attachment", hash };
    const deletion: Bg3dModelHashResolution = { record: null, deletionReceipt: { id: hash, contentHash: hash, storageModelId: "deleted-storage", deletedAt: 1 } };
    const initialScene = normalizeStudioBg3dSceneDocument({ ...f.initialScene, attachments: [deleted, attachment] });
    let rejectOld: (reason: Error) => void = () => undefined;
    const old = new Promise<Bg3dModelHashResolution>((_resolve, reject) => { rejectOld = reject; });
    ports.resolve.mockImplementation(async (hash) => hash === deleted.hash ? deletion : { record: f.record, deletionReceipt: null });
    ports.resolve.mockResolvedValueOnce(deletion).mockReturnValueOnce(old); vi.useFakeTimers();
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: {}, session, initialScene } }); await flush();
    expect(ports.resolve).toHaveBeenCalledTimes(2); expect(view.result.current.busy).toBe(true);
    view.rerender({ renderer: {}, session, initialScene }); await flush();
    expect(view.result.current.error).toBeNull(); expect(view.result.current.document.nodes).toHaveLength(4);
    act(() => view.result.current.editX(11));
    const base = view.result.current.base, history = structuredClone(view.result.current.history.historyRef.current);
    await act(async () => { rejectOld(Error("이전 renderer의 마지막 조회 실패")); }); await flush();
    expect(view.result.current.base).toBe(base); expect(view.result.current.primitives[0].position[0]).toBe(11);
    expect(view.result.current.error).toBeNull(); expect(view.result.current.history.historyRef.current).toEqual(history);
  });

  it("canonical 복원과 완료 후 renderer 재생성 모두 로컬 출처를 명시한다", async () => {
    const f = await fourNodeFixture(), session = {};
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: {}, session, initialScene: f.initialScene } }); await flush();
    expect(view.result.current.error).toBeNull(); expect(view.result.current.customModels).toHaveLength(1);
    expect(ports.resolve).toHaveBeenLastCalledWith(f.record.contentHash, expect.objectContaining({ source: "local-library", signal: expect.any(AbortSignal) }));
    ports.resolve.mockClear();
    view.rerender({ renderer: {}, session, initialScene: f.initialScene }); await flush();
    expect(ports.resolve).toHaveBeenCalledOnce();
    expect(ports.resolve).toHaveBeenLastCalledWith(f.record.contentHash, expect.objectContaining({ source: "local-library", signal: expect.any(AbortSignal) }));
    expect(view.result.current.error).toBeNull(); expect(view.result.current.customModels).toHaveLength(1);
  });

  it("로컬 원본의 권리가 첨부와 다르면 렌더링과 업데이트를 계속 차단한다", async () => {
    const f = await fourNodeFixture(), session = {}, attachment = f.initialScene.attachments[0];
    if (!attachment) throw Error("모델 첨부가 필요합니다.");
    const initialScene = normalizeStudioBg3dSceneDocument({ ...f.initialScene, attachments: [{ ...attachment,
      rights: { ...attachment.rights, commercialUse: !attachment.rights.commercialUse } }] });
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: {}, session, initialScene } }); await flush();
    expect(view.result.current.error).toBeTypeOf("string"); expect(view.result.current.customModels).toHaveLength(0);
    expect(ports.admit).not.toHaveBeenCalled();
  });

  it("legacy pending도 원래 payload를 다시 읽고 완료 뒤 remount는 로컬 편집을 유지한다", async () => {
    const f = await createSceneGlbFixture(false), lane = deferredSceneGlb<void>(), session = {};
    const primitives = Array.from({ length: 4 }, (_, index): BgPrimitive => ({ ...f.primitive, id: `legacy-${index}`, position: [index, 0.5, 0] }));
    const initialDataUrl = `data:image/png;base64,AA==#${encodeBg3dSceneWithModelsHash(primitives, [])}`;
    ports.wait.mockReturnValueOnce(lane.promise); vi.useFakeTimers();
    const view = renderHook(useRestoreFixture, { initialProps: { renderer: {}, session, initialDataUrl } }); await flush();
    expect(view.result.current.busy).toBe(true); expect(ports.parse).not.toHaveBeenCalled();
    view.rerender({ renderer: {}, session, initialDataUrl }); await flush();
    expect(view.result.current.primitives).toHaveLength(4); expect(view.result.current.busy).toBe(false); expect(ports.parse).toHaveBeenCalledOnce();
    act(() => view.result.current.editX(9));
    await act(async () => { lane.resolve(); await lane.promise; }); await flush();
    view.rerender({ renderer: {}, session, initialDataUrl }); await flush();
    expect(view.result.current.primitives[0].position[0]).toBe(9); expect(ports.parse).toHaveBeenCalledOnce();
  });
});
