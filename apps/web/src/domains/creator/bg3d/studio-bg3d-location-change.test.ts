import { readFileSync } from "node:fs";
import { VRMLoaderPlugin, VRM } from "@pixiv/three-vrm";
import { BoxGeometry, Euler, Group, Mesh, PerspectiveCamera, Vector3, WebGLRenderer } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { bakeStudioVrmRuntimePose } from "../vrm/studio-vrm-pose-bake";
import { buildStudioVrmSpawnPose, findPoseById } from "../vrm/studio-vrm-poser-helpers";
import { applyPoseToVrm } from "../vrm/studio-vrm-poser-utils";
import { createStudioVrmSceneDocument, normalizeStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dModelAttachment, prepareVerifiedBg3dModelRecord } from "./bg3d-model-library";
import { copyStudioBg3dBundledEnvironmentLibraryEntries } from "./studio-bg3d-bundled-environment-library";
import { applyStudioBg3dViewToThreeCamera } from "./studio-bg3d-camera-application";
import { createCameraNavigationFixture } from "./studio-bg3d-camera-navigation.test-fixture";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import {
  commitStudioBg3dHistoryTransition, readStudioBg3dSharedPlacementStep, resetStudioBg3dCommandHistory,
  stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import {
  offerStudioBg3dInitialLocation, offerStudioBg3dLocationAlignment, offerStudioBg3dLocationChange, type StudioBg3dLocationHost,
} from "./studio-bg3d-location-offer";
import * as layout from "./studio-bg3d-location-layout";
import { studioBg3dModalOperationCoordinator as coordinator } from "./studio-bg3d-modal-operation-coordinator";
import { createStudioBg3dCacheTestEntry } from "./studio-bg3d-model-cache.test-fixture";
import * as library from "./studio-bg3d-model-library-loader";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import * as runtime from "./studio-bg3d-model-runtime-admission";
import { createStudioBg3dPlacementSession } from "./studio-bg3d-placement-session";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import {
  acquireStudioBg3dSharedCharacterCaptureAuthorityLease, verifyStudioBg3dSharedCharacterCaptureAuthorityLease,
} from "./studio-bg3d-shared-character-capture-authority";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { measureStudioBg3dVrmSoles } from "./studio-bg3d-vrm-sole";
import { getStageLocationMarks } from "./studio-stage-actor-marks";
import { createDefaultStudioBg3dSceneDocument, type StudioBg3dCameraSettings } from "./studio-bg3d-scene-document";
import { hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { readUneditedStudioStageView } from "./studio-bg3d-stage-import";
import { createStudioBg3dTrackedViewportApi } from "./studio-bg3d-viewport-mutation";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { normalizeVrmBytesToStageGlb } from "./studio-stage-actor-spawner";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";
import { createStudioBg3dViewportHostRef } from "./useStudioBg3dViewportHost";
import { frameStudioBg3dOpeningActor } from "./useStudioBg3dOpeningCamera";
import { studioBg3dCaptureCharacterAuthorityDraft } from "./useStudioBg3dCutVrmSession";

async function loadRoom(fileName: string) {
  const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(row => row.fileName === fileName);
  if (!asset) throw new Error(fileName);
  const bytes = readFileSync(new URL("../../../../public" + asset.url, import.meta.url));
  const record = await prepareVerifiedBg3dModelRecord({
    expectedSha256: asset.sha256,
    file: new File([Uint8Array.from(bytes)], fileName, { type: "model/gltf-binary" }),
    rights: { status: "public-domain", commercialUse: true, attributionRequired: false, licenseName: "CC0 1.0" },
  }, { executionBackend: "direct", now: 0, profile: "mobile", idFactory: () => asset.id });
  const { root } = await loadStageMesh(asset.url);
  return { record, root };
}

const cacheKey = (id: string) => studioBg3dModelCacheKey(id, "webgl");
let from: Awaited<ReturnType<typeof loadRoom>>, to: typeof from;
async function loadActor(name: string, index: 0 | 1) {
  const actor = await dialogueActor(name, index);
  const entry = findStudioStageActorCatalogEntry(actor.model.modelId);
  if (!entry) throw new Error(name);
  const bytes = readFileSync(new URL("../../../../public" + entry.assetUrl, import.meta.url));
  const record = await prepareVerifiedBg3dModelRecord({
    file: new File([normalizeVrmBytesToStageGlb(bytes)], name + ".glb", { type: "model/gltf-binary" }),
    expectedSha256: actor.contentHash, rights: { status: "owned", commercialUse: true, attributionRequired: false },
  }, { executionBackend: "direct", profile: "desktop", idFactory: () => entry.id });
  return { ...actor, record };
}
const actors: Awaited<ReturnType<typeof loadActor>>[] = [];
beforeAll(async () => {
  from = await loadRoom("webtoon_apartment_lobby_module.glb");
  to = await loadRoom("webtoon_rooftop_stairwell_entry.glb");
  actors.push(await loadActor("romance-female", 0), await loadActor("romance-male", 1));
});
afterEach(() => {
  vi.restoreAllMocks();
});

function scenario(count = 0, previous = from, destination = to) {
  const room = createBgCustomModelInstance(previous.record.id, 0);
  room.position = [4, 1, -2];
  room.rotation = [0, 0.35, 0];
  const models = [room, ...actors.slice(0, count).map(item => ({ ...item.model }))];
  const document = createDefaultStudioBg3dSceneDocument();
  const source = { current: { revision: 1, customModels: models, primitives: [], document } };
  const history: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(source.current));
  const viewport = {
    readView: vi.fn(() => document.camera), applyView: vi.fn((_view: StudioBg3dCameraSettings) => true),
    zoomBy: vi.fn(() => true), applyPreset: vi.fn(() => true), focusOn: vi.fn(),
    readFramingState: vi.fn<() => { view: StudioBg3dCameraSettings; viewportAspect: number } | null>(() => null),
  };
  const bindings = new Map([[room.modelId, createStudioBg3dModelAttachment(previous.record)]]);
  const originalCache = { ...createStudioBg3dCacheTestEntry(previous.record), root: previous.root, normalizationScale: 1 };
  const cache = new Map<string, runtime.StudioBg3dModelRootCacheEntry>([[cacheKey(room.modelId), originalCache]]);
  for (const actor of actors.slice(0, count)) {
    const { record } = actor;
    bindings.set(record.id, createStudioBg3dModelAttachment(record));
    cache.set(cacheKey(record.id), { ...createStudioBg3dCacheTestEntry(record), root: actor.root });
  }
  const next = { ...createStudioBg3dCacheTestEntry(destination.record), root: destination.root, normalizationScale: 1 };
  const get = vi.spyOn(library, "getStoredBg3dModelV12").mockResolvedValue(destination.record);
  const admit = vi.spyOn(runtime, "admitAndCacheStudioBg3dModel").mockImplementation(async args => {
    cache.set(cacheKey(destination.record.id), next);
    args.onCacheEntryCreated?.(destination.record.id, next);
    return next;
  });
  const selectedIds = new Set([room.id]);
  const session = coordinator.beginSession();
  const commit = vi.fn<StudioBg3dLocationHost["commitImmediateHistoryTransition"]>((primitives, customModels, document, before, command) => {
    if (!before) throw new Error("교체 전 상태 누락");
    commitStudioBg3dHistoryTransition(history, {
      ...command, before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }),
    });
  });
  const host: { -readonly [Key in keyof StudioBg3dLocationHost]: StudioBg3dLocationHost[Key] } = {
    open: true, operation: "insert", sharedStageSessionScopeKey: "scope", cutWorkId: "work", cutDocumentKey: "page",
    cameraFrameLocked: false, isRestoringScene: false, isCapturing: false, isTransforming: false, isUploadingModel: false,
    isBatchRenderingShots: false, isQuadView: false, applyingTemplateId: null, deletingModelId: null, physicsInteractionLocked: false,
    frozenCut: false, sharedStageUpdateBlockedReason: null, liveSharedSceneSession: undefined, sharedCharacters: [],
    modelRenderer: new (vi.fn<typeof WebGLRenderer>())(), materialBackend: "webgl", isMaterialBackendCurrent: () => true,
    isModalAssetSessionCurrent: value => coordinator.isCurrent(value), selectedIds,
    readyCloneIds: new Set(models.map(model => model.id)), failedCloneIds: new Set(), modelLibrary: copyStudioBg3dBundledEnvironmentLibraryEntries(),
    physicsRuntimeSourceRef: source, physicsPhaseRef: { current: "idle" },
    destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() }, sceneRestoreAbortRef: { current: null },
    captureInFlightRef: { current: false }, surfaceSnapArmedRef: { current: false }, placementSessionRef: { current: createStudioBg3dPlacementSession() },
    selectedIdsRef: { current: selectedIds }, modalAssetSessionRef: { current: session }, pendingInitialCameraRef: { current: null },
    cameraLensGestureBeforeViewRef: { current: null }, modelImportAbortRef: { current: null }, measurementActiveRef: { current: false },
    immersiveSceneActive: false, immersiveTransitionActive: false,
    viewportApiRef: { current: createStudioBg3dTrackedViewportApi(viewport).api }, viewportHostRef: createStudioBg3dViewportHostRef(),
    modelRootCacheRef: { current: cache }, modelLoadPendingRef: { current: new Map() }, genericModelClassifications: new Map(),
    attachmentByStorageModelIdRef: { current: bindings },
    storageModelIdByAttachmentIdRef: { current: new Map([...bindings].map(([id, item]) => [item.id, id])) },
    commitImmediateHistoryTransition: commit,
    replaceCanonicalDocumentState: patch => source.current = {
      ...source.current, revision: source.current.revision + 1, document: patch.document ?? document,
      customModels: [...(patch.customModels ?? source.current.customModels)],
    },
    setSelectedIds: vi.fn(), setRefTick: vi.fn(), setError: vi.fn(), setGenericModelSourceFormats: vi.fn(),
  };
  const change = (signal = new AbortController().signal) => offerStudioBg3dLocationChange(host)?.replace(destination.record.id, signal);
  return { host, source, room, bindings, cache, next, originalCache, history, get, admit, commit, change, viewport, session };
}

/** 본 이름을 추측하지 않고 실제 원고 VRM의 스킨·골격을 로드한다. 재질 이미지만 메모리에서 제외한다. */
async function linkedScene(previous = from, destination = to, startingPose?: "spawn" | "xp_wave_greeting") {
  const test = scenario(0, previous, destination);
  const { host, history, room } = test;
  const bytes = readFileSync(new URL("../../../../public/vrm/toonstudio-hero-v1/romance-female.vrm", import.meta.url));
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.toString("utf8", 20, 20 + length)) as { materials: unknown[] };
  json.materials = json.materials.map(() => ({}));
  const encoded = JSON.stringify(json);
  expect(Buffer.byteLength(encoded)).toBeLessThanOrEqual(length);
  bytes.fill(32, 20, 20 + length);
  bytes.write(encoded, 20, length);
  const loader = new GLTFLoader().register(parser => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  const vrm: unknown = gltf.userData.vrm;
  if (!(vrm instanceof VRM)) throw new Error("VRM 골격을 읽을 수 없습니다.");
  const base = createStudioVrmSceneDocument({ source: "bundled", id: "ts-vrm-hero-v1-romance-female", name: "주인공" });
  if (startingPose) {
    if (base.model.source !== "bundled") throw new Error("기본 인물 등록 누락");
    const preset = startingPose === "spawn" ? buildStudioVrmSpawnPose(vrm, base.model.id) : findPoseById(startingPose);
    if (!preset || !applyPoseToVrm(vrm, preset.bones, 0)) throw new Error("첫 인물의 자세 적용 실패");
    vrm.update(0);
  }
  const baked = startingPose && bakeStudioVrmRuntimePose(vrm);
  if (startingPose && !baked) throw new Error("원고 자세 저장 실패");
  const scene = normalizeStudioVrmSceneDocument({
    ...base, pose: { ...base.pose, ...baked, fingerOverrides: { leftIndexDistal: [0.4, 0.5, 0.6] } },
    appearance: startingPose ? base.appearance
      : { ...base.appearance, bodyScale: { ...base.appearance.bodyScale, width: 0.93, height: 1.12 } },
  });
  const session = createStudioShared3dSceneSession([{
    elementId: "page-hero", scene, stageTransform: startingPose
      ? { position: [0, 0, 0], rotationY: 0 } : { position: [1.2, 0.4, -0.7], rotationY: 0.12 },
  }]);
  const actor = session.characters[0];
  if (!actor) throw new Error("연결할 원고 인물이 없습니다.");
  const { position, rotationY } = actor.stageTransform;
  const group = new Group(), camera = new PerspectiveCamera(), stage = new Group();
  stage.add(camera, group);
  group.add(vrm.scene);
  vrm.scene.position.set(...position);
  vrm.scene.rotation.y = rotationY;
  if (!startingPose) vrm.scene.scale.set(0.93, 1.12, 0.93);
  vrm.scene.userData.studioShared3dCharacterElementId = actor.elementId;
  rememberStagePortraitRig(vrm.scene, vrm.humanoid);
  const remove = registerStudioSixPassActor(group, actor);
  host.captureRef = { current: { adapter: null, camera } };
  host.liveSharedSceneSession = { ...session, enteringElementId: actor.elementId };
  host.sharedCharacters = [{ ...actor, placementAuthority: "stage-override" }];
  host.sharedStageMutationKind = "connect";
  host.sharedStageMaterializationKind = "editable-lt-bundle";
  host.sharedCharacterCaptureElementIds = [actor.elementId];
  const statuses = { [actor.runtimeKey]: "ready" } as const;
  host.sharedCharacterStatuses = statuses;
  host.includeSharedCharactersInCapture = true;
  host.historyCommandTimelineRef = history.historyCommandTimelineRef;
  const authority = { revision: 1, ...studioBg3dCaptureCharacterAuthorityDraft(true, host.sharedCharacters, {
    phase: "ready", capturableElementIds: [actor.elementId], previewOnlyElementIds: [],
  }, statuses) };
  host.acquireSharedCharacterCaptureAuthority = () => acquireStudioBg3dSharedCharacterCaptureAuthorityLease(authority);
  host.verifySharedCharacterCaptureAuthority = (lease, checkpoint) => verifyStudioBg3dSharedCharacterCaptureAuthorityLease(lease, authority, checkpoint);
  room.scale = [1.15, 1.15, 1.15];
  const cameraView: StudioBg3dCameraSettings = {
    ...test.source.current.document.camera, position: [1.2, 1.82, 1.45], target: [1.2, 1.65, -0.7],
  };
  test.viewport.readView.mockReturnValue(cameraView);
  const placement = { owner: {}, runtimeKey: actor.runtimeKey, elementId: actor.elementId,
    before: { position: [0, 0, 0] as const, rotationY: 0 }, after: actor.stageTransform };
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot({
    ...test.source.current, document: { ...test.source.current.document, camera: cameraView }, sharedPlacement: placement,
  }));
  return { ...test, actor, vrm, authority, remove, cameraView, placement };
}

/** 화면을 그릴 때마다 궤도 카메라가 멈춘 좌표를 다시 계산해 끝자리만 바뀐다. */
function driftingView(view: StudioBg3dCameraSettings) {
  let frame = 0;
  return () => {
    const [x, y, z] = view.position;
    return { ...view, position: [x, y, z * (1 + Number.EPSILON * frame++)] as const };
  };
}

async function incomingActor(pose: "spawn" | "xp_wave_greeting" = "spawn") {
  const glasshouse = await loadRoom("botanical_glasshouse.glb");
  const test = await linkedScene(from, glasshouse, pose);
  const { host, history, source, actor, bindings, cache } = test;
  source.current = { ...source.current, customModels: [] };
  host.selectedIds.clear();
  host.readyCloneIds = new Set();
  host.effectiveSelectedSharedCharacterElementId = actor.elementId;
  host.canAdmitSceneNodes = vi.fn(() => true);
  bindings.clear();
  host.storageModelIdByAttachmentIdRef.current.clear();
  cache.clear();
  test.viewport.readView.mockReturnValue(source.current.document.camera);
  resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(source.current));
  return { ...test, glasshouse };
}

describe("빈 공간에 있는 원고 인물에게 첫 장소 맞춤", () => {
  it.each([1440 / 900, 375 / 812])("첫 무대에서만 전신을 담고 첫 장소까지 한 번에 취소한다 (화면 %f)", async viewportAspect => {
    const test = await incomingActor("xp_wave_greeting");
    const host: Parameters<typeof frameStudioBg3dOpeningActor>[0] = Object.assign(test.host, test.history, {
      unappliedDraftEligible: true, openedUnappliedDraft: null,
    });
    const f = createCameraNavigationFixture();
    f.camera.aspect = viewportAspect;
    f.controller.connect(f.owner);
    const apply = (view: StudioBg3dCameraSettings) => applyStudioBg3dViewToThreeCamera(f.camera, f.controls, view);
    const before = test.source.current.document.camera;
    expect(apply(before)).toBe(true);
    test.viewport.readView.mockImplementation(f.read);
    test.viewport.applyView.mockImplementation(apply);
    test.viewport.readFramingState.mockImplementation(() => ({ view: f.read(), viewportAspect }));
    const start = () => frameStudioBg3dOpeningActor(host, f.controller);
    expect(start()).toBe(false);
    f.frames();
    test.host.cameraFrameLocked = true;
    expect(start()).toBe(false);
    test.host.cameraFrameLocked = false;
    test.host.initialScene = test.source.current.document;
    expect(start()).toBe(false);
    test.host.initialScene = undefined;
    const untouched = test.source.current;
    const { document } = untouched;
    test.source.current = { ...untouched,
      document: { ...document, render: { ...document.render, exposure: 0.76 } } };
    expect(start()).toBe(false);
    test.source.current = untouched;
    const manual = { ...f.read(), zoom: 1 + 1e-12 };
    test.viewport.readView.mockReturnValue(manual);
    test.viewport.readFramingState.mockReturnValue({ view: manual, viewportAspect });
    expect(start()).toBe(false);
    test.viewport.readView.mockImplementation(f.read);
    test.viewport.readFramingState.mockImplementation(() => ({ view: f.read(), viewportAspect }));
    expect(f.controller.beginGesture()).toBe(true);
    expect(start()).toBe(false);
    f.controller.endGesture();
    f.frames(70, 5);
    expect(test.viewport.applyView).not.toHaveBeenCalled();
    expect(start()).toBe(true);
    f.frames(180, 10);
    const view = f.read();
    expect(view.fovDegrees).toBe(40);
    expect(f.controller.getSnapshot()).toMatchObject({ count: 1, canBack: false });
    expect(host.historyRef.current).toHaveLength(1);
    expect(host.historyCommandTimelineRef.current?.canUndo).toBe(false);
    expect(test.source.current.customModels).toEqual([]);
    expect(test.viewport.applyView).toHaveBeenCalledOnce();
    expect(test.get).not.toHaveBeenCalled();
    expect(test.host.setSelectedIds).not.toHaveBeenCalled();
    expect(start()).toBe(false);
    const opening = readUneditedStudioStageView({ ...host, isFresh: () => true }, test.source.current);
    expect(opening?.view).toEqual(view);
    const { bounds } = measureStudioBg3dVrmSoles(test.vrm, false);
    const top = bounds.max.clone().project(f.camera).y, bottom = bounds.min.clone().project(f.camera).y;
    expect(top - bottom).toBeGreaterThan(1);
    expect(Math.max(Math.abs(top), Math.abs(bottom))).toBeLessThan(0.92);
    expect(await offerStudioBg3dInitialLocation(host)?.place(test.glasshouse.record.id, new AbortController().signal)).toBe(true);
    expect(test.viewport.applyView).toHaveBeenCalledOnce();
    expect(host.historyRef.current).toHaveLength(2);
    expect(host.readOpeningCamera?.()).toBeUndefined();
    const undo = stepStudioBg3dCommandHistory(host, "undo");
    expect(undo?.state.customModels).toEqual([]);
    expect(undo?.state.document.camera.fovDegrees).toBe(view.fovDegrees);
    expect(stepStudioBg3dCommandHistory(host, "redo")?.state.customModels).toHaveLength(1);
    f.dispose();
  });
  it.each([
    ["spawn", 1440 / 900], ["xp_wave_greeting", 375 / 812],
  ] as const)("%s 자세로 온실에 전신을 담고 등대로 바꿔도 원고·구도·선택을 보존한다", async (pose, viewportAspect) => {
    const { host, actor, source, get, admit, commit, cache, viewport, glasshouse, history, vrm } = await incomingActor(pose);
    const before = JSON.stringify(actor);
    const selection = host.selectedIds;
    const view = source.current.document.camera;
    viewport.readFramingState.mockReturnValue({ view, viewportAspect });
    const sole = measureStudioBg3dVrmSoles(vrm, false);
    const mark = getStageLocationMarks("botanical_glasshouse.glb")?.wide.solo;
    if (!sole.left || !sole.right || !mark) throw new Error("실제 발 위치 또는 보행면 누락");
    const offer = offerStudioBg3dInitialLocation(host);
    expect(offer?.accepts(glasshouse.record.id)).toBe(true);
    expect(offer?.accepts("imported")).toBe(false);
    expect(offer?.accepts(actors[0].record.id)).toBe(false);
    expect(get).not.toHaveBeenCalled();
    expect(admit).not.toHaveBeenCalled();
    expect(host.canAdmitSceneNodes).not.toHaveBeenCalled();
    expect(await offer?.place(glasshouse.record.id, new AbortController().signal)).toBe(true);
    expect(offerStudioBg3dInitialLocation(host)).toBeUndefined();
    expect(commit).toHaveBeenCalledOnce();
    const [room] = source.current.customModels;
    expect(source.current.customModels).toMatchObject([{ modelId: glasshouse.record.id, scale: [1, 1, 1] }]);
    const contact = new Vector3(...mark).applyEuler(new Euler(...room.rotation)).add(new Vector3(...room.position));
    const center = sole.left.point.clone().lerp(sole.right.point, 0.5);
    expect(contact.x).toBeCloseTo(center.x, 5);
    expect(contact.z).toBeCloseTo(center.z, 5);
    expect(Math.abs(contact.y - center.y)).toBeLessThan(0.045);
    expect(host.selectedIdsRef.current).toBe(selection);
    expect(host.effectiveSelectedSharedCharacterElementId).toBe(actor.elementId);
    const portrait = source.current.document.camera;
    expect(portrait.fovDegrees).toBe(40);
    expect(viewport.applyView).toHaveBeenCalledExactlyOnceWith(portrait);
    const preview = new PerspectiveCamera(portrait.fovDegrees, viewportAspect);
    preview.position.set(...portrait.position);
    preview.lookAt(...portrait.target);
    preview.updateMatrixWorld(true);
    for (const x of [sole.bounds.min.x, sole.bounds.max.x]) {
      for (const y of [sole.bounds.min.y, sole.bounds.max.y]) {
        for (const z of [sole.bounds.min.z, sole.bounds.max.z]) {
          const projected = new Vector3(x, y, z).project(preview);
          expect(Math.max(Math.abs(projected.x), Math.abs(projected.y))).toBeLessThan(0.91);
        }
      }
    }
    expect(source.current.document.attachments).toHaveLength(1);
    expect(readStudioBg3dSharedPlacementStep(history, "undo")).toBeNull();
    expect(stepStudioBg3dCommandHistory(history, "undo")?.state).toMatchObject({ customModels: [], document: { camera: view } });
    expect(stepStudioBg3dCommandHistory(history, "redo")?.state).toMatchObject({ customModels: [room], document: { camera: portrait } });

    const coast = await loadRoom("coastal_signal_station.glb");
    const next = { ...createStudioBg3dCacheTestEntry(coast.record), root: coast.root, normalizationScale: 1 };
    get.mockResolvedValueOnce(coast.record);
    admit.mockImplementationOnce(async args => {
      cache.set(cacheKey(coast.record.id), next);
      args.onCacheEntryCreated?.(coast.record.id, next);
      return next;
    });
    viewport.readView.mockReturnValue(portrait);
    viewport.readFramingState.mockReturnValue({ view: portrait, viewportAspect });
    host.selectedIds = new Set([room.id]);
    host.selectedIdsRef.current = host.selectedIds;
    host.effectiveSelectedSharedCharacterElementId = null;
    host.readyCloneIds = new Set([room.id]);
    expect(await offerStudioBg3dLocationChange(host)?.replace(coast.record.id, new AbortController().signal)).toBe(true);
    expect(source.current.customModels).toMatchObject([{ modelId: coast.record.id, id: room.id, rotation: room.rotation }]);
    expect(source.current.document.camera).toEqual(portrait);
    expect(host.setSelectedIds).not.toHaveBeenCalled();
    expect(viewport.applyView).toHaveBeenCalledOnce();
    expect(JSON.stringify(actor)).toBe(before);
    expect(host.sharedCharacters).toHaveLength(1);
    expect(host.sharedCharacters[0].scene).toBe(actor.scene);
    expect(history.historyRef.current).toHaveLength(3);
    expect(stepStudioBg3dCommandHistory(history, "undo")?.state.customModels).toEqual([room]);
  });

  it.each(["잠금", "사용자 렌즈", "이력", "뷰포트 미확정"])("%s 상태에서는 첫 장소도 사용자 구도를 바꾸지 않는다", async reason => {
    const { host, source, viewport, glasshouse, next } = await incomingActor();
    const initial = source.current.document.camera;
    const view = reason === "사용자 렌즈" ? { ...initial, fovDegrees: initial.fovDegrees + 1e-12 } : initial;
    viewport.readView.mockReturnValue(view);
    if (reason !== "뷰포트 미확정") viewport.readFramingState.mockReturnValue({ view, viewportAspect: 375 / 812 });
    host.cameraFrameLocked = reason === "잠금";
    host.canUndo = reason === "이력";
    host.effectiveSelectedSharedCharacterElementId = null;
    next.root.scale.setScalar(0.5);
    next.root.position.set(0.22, -0.82, 0.18);
    next.normalizationScale = 0.5;
    expect(await offerStudioBg3dInitialLocation(host)?.place(glasshouse.record.id, new AbortController().signal)).toBe(true);
    expect(source.current.customModels).toMatchObject([{ modelId: glasshouse.record.id, scale: [2, 2, 2] }]);
    expect(source.current.document.camera).toEqual(view);
    expect(viewport.applyView).not.toHaveBeenCalled();
    expect(host.setSelectedIds).not.toHaveBeenCalled();
  });

  it("받는 동안 멈춘 카메라의 끝자리만 바뀌면 첫 장소와 전신 구도를 그대로 놓는다", async () => {
    const { host, source, viewport, glasshouse } = await incomingActor("xp_wave_greeting");
    const read = driftingView(source.current.document.camera);
    viewport.readView.mockImplementation(read);
    viewport.readFramingState.mockImplementation(() => ({ view: read(), viewportAspect: 375 / 812 }));
    expect(await offerStudioBg3dInitialLocation(host)?.place(glasshouse.record.id, new AbortController().signal)).toBe(true);
    expect(source.current.customModels).toMatchObject([{ modelId: glasshouse.record.id }]);
    expect(read().position).not.toEqual(viewport.readView.mock.results[0]?.value.position);
    expect(viewport.applyView).toHaveBeenCalledExactlyOnceWith(source.current.document.camera);
  });

  it("일반 소품·잠긴 인물·기존 노드·참고용 원고·남은 첨부는 자동 맞춤을 제안하지 않는다", async () => {
    const { host, source, glasshouse, room, get } = await incomingActor();
    const offer = () => offerStudioBg3dInitialLocation(host);
    const prop = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(asset => asset.kind === "prop");
    if (!prop) throw new Error("내장 소품 누락");
    expect(offer()?.accepts(prop.id)).toBe(false);
    const lead = host.sharedCharacters[0];
    host.sharedCharacters = [{ ...lead, locked: true }];
    expect(offer()).toBeUndefined();
    host.sharedCharacters = [lead];
    host.includeSharedCharactersInCapture = false;
    expect(offer()).toBeUndefined();
    host.includeSharedCharactersInCapture = true;
    const live = source.current;
    source.current = { ...live, customModels: [room] };
    expect(offer()).toBeUndefined();
    source.current = { ...live, document: {
      ...live.document, attachments: [createStudioBg3dModelAttachment(glasshouse.record)],
    } };
    expect(offer()).toBeUndefined();
    source.current = live;
    host.modelLibrary = host.modelLibrary.map(card => card.id === glasshouse.record.id ? { ...card, canUse: false } : card);
    expect(offer()?.accepts(glasshouse.record.id)).toBe(false);
    expect(get).not.toHaveBeenCalled();
  });

  it("추가 예산이 없거나 원본 권리가 다르면 첫 장소를 가져오지 않는다", async () => {
    const { host, glasshouse, get, admit, commit } = await incomingActor();
    const { record } = glasshouse;
    const place = () => offerStudioBg3dInitialLocation(host)?.place(record.id, new AbortController().signal);
    host.canAdmitSceneNodes = () => false;
    expect(await place()).toBe(false);
    expect(get).not.toHaveBeenCalled();
    host.canAdmitSceneNodes = () => true;
    get.mockResolvedValueOnce({ ...record, rights: { ...record.rights, commercialUse: false } });
    expect(await place()).toBe(false);
    expect(admit).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it.each(["인물 선택", "화면 비율", "추가 예산", "취소", "발판 누락"])("배치 직전 %s 변경 시 중복 호출·첨부·카메라 이력을 남기지 않는다", async reason => {
    const { host, glasshouse, viewport, next, source, commit, cache, bindings, history, get } = await incomingActor();
    const before = source.current;
    const view = before.document.camera;
    viewport.readFramingState.mockReturnValue({ view, viewportAspect: 375 / 812 });
    const controller = new AbortController();
    const offer = offerStudioBg3dInitialLocation(host);
    const place = () => offer?.place(glasshouse.record.id, controller.signal);
    if (reason === "발판 누락") {
      // 크기를 잴 메시만 남긴다. 전신 구도와 기존 구도 모두 양발 아래가 비어 있다.
      const wall = new Mesh(new BoxGeometry(0.1, 2, 2));
      wall.position.set(3, 1, 0);
      next.root.clear().add(wall);
    }
    const fit = layout.fitLocationToLinkedActor;
    const checked = vi.spyOn(layout, "fitLocationToLinkedActor").mockImplementationOnce((...args) => {
      const result = fit(...args);
      if (reason === "인물 선택") host.effectiveSelectedSharedCharacterElementId = null;
      if (reason === "화면 비율") viewport.readFramingState.mockReturnValue({ view, viewportAspect: 1440 / 900 });
      if (reason === "추가 예산") host.canAdmitSceneNodes = () => false;
      if (reason === "취소") controller.abort();
      return result;
    });
    const pending = place();
    expect(await place()).toBe(false);
    expect(await pending).toBe(false);
    expect(checked).toHaveBeenCalled();
    if (reason === "발판 누락") expect(checked).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledOnce();
    expect(viewport.applyView).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(history.historyRef.current).toHaveLength(1);
    expect(source.current).toBe(before);
    expect(bindings.size).toBe(0);
    expect(cache.size).toBe(0);
    expect(next.dispose).toHaveBeenCalledOnce();
  });
});

describe("원고 인물의 위치에 장소 맞춤", () => {
  it("선택하지 않은 장소도 새로 받지 않고 발밑에 맞춘 뒤 한 번에 취소한다", async () => {
    const t = await linkedScene(to, from);
    t.host.selectedIds.clear();
    expect(await offerStudioBg3dLocationAlignment(t.host)?.move(new AbortController().signal)).toBe(true);
    expect(t.get).not.toHaveBeenCalled();
    expect(t.viewport.applyView).not.toHaveBeenCalled();
    expect(t.source.current.customModels[0]?.position).not.toEqual(t.room.position);
    expect(stepStudioBg3dCommandHistory(t.history, "undo")?.state.customModels).toEqual([t.room]);
  });

  it.each([
    ["botanical_glasshouse.glb", "coastal_signal_station.glb"],
    ["coastal_signal_station.glb", "botanical_glasshouse.glb"],
  ])("%s에서 %s로 바꿀 때 원고 인물을 복제하지 않고 높이가 다른 보행면에 맞춘다", async (previous, destination) => {
    const next = await loadRoom(destination);
    const test = await linkedScene(await loadRoom(previous), next);
    test.next.root.scale.setScalar(0.5);
    test.next.normalizationScale = 0.5;
    test.next.root.position.set(0.22, -0.82, 0.18);
    expect(await test.change()).toBe(true);
    expect(test.source.current.customModels).toMatchObject([{ id: test.room.id, modelId: next.record.id, scale: [2.3, 2.3, 2.3] }]);
    expect(test.source.current.document.camera).toEqual(test.cameraView);
    expect(test.host.sharedCharacters).toHaveLength(1);
    expect(test.host.sharedCharacters[0].stageTransform).toBe(test.actor.stageTransform);
    expect(test.viewport.applyView).not.toHaveBeenCalled();
  });

  it("수동 배율을 반영한 두 발과 촬영 구도를 고정하고 장소만 한 번에 취소·재실행한다", async () => {
    const test = await linkedScene();
    const { actor, host, vrm, cameraView, placement, history } = test;
    const source = JSON.stringify(actor);
    const selection = host.selectedIds;
    const feet = measureStudioBg3dVrmSoles(vrm, false);
    const mark = getStageLocationMarks("webtoon_rooftop_stairwell_entry.glb")?.wide.solo;
    if (!feet.left || !feet.right || !mark) throw new Error("검수 위치 누락");
    expect(actor.scene.pose.fingerOverrides).toMatchObject({ leftIndexDistal: [0.4, 0.5, 0.6] });
    expect(offerStudioBg3dLocationChange(host)).toMatchObject({ keepLinkedActor: true, actorCount: 1 });
    expect(await test.change()).toBe(true);
    const state = test.source.current;
    expect(state.customModels).toHaveLength(1);
    const [room] = state.customModels;
    expect(room).toMatchObject({ id: test.room.id, modelId: to.record.id, scale: test.room.scale, rotation: test.room.rotation });
    const contact = new Vector3(...mark).multiply(new Vector3(...room.scale)).applyEuler(new Euler(...room.rotation)).add(new Vector3(...room.position));
    const center = feet.left.point.clone().lerp(feet.right.point, 0.5);
    expect(contact.x).toBeCloseTo(center.x, 5);
    expect(contact.z).toBeCloseTo(center.z, 5);
    expect(Math.abs(contact.y - center.y)).toBeLessThan(0.045);
    expect(state.document.camera).toEqual(cameraView);
    expect(host.setSelectedIds).not.toHaveBeenCalled();
    expect(host.selectedIdsRef.current).toBe(selection);
    expect(test.viewport.applyView).not.toHaveBeenCalled();
    expect(history.historyRef.current).toHaveLength(2);
    expect(readStudioBg3dSharedPlacementStep(history, "undo")).toBeNull();
    const undo = stepStudioBg3dCommandHistory(history, "undo");
    expect(undo?.state.customModels).toEqual([test.room]);
    expect(undo?.state.sharedPlacement).toBe(placement);
    expect(readStudioBg3dSharedPlacementStep(history, "redo")).toBeNull();
    const redo = stepStudioBg3dCommandHistory(history, "redo");
    expect(redo?.state.document.camera).toEqual(cameraView);
    expect(redo?.state.sharedPlacement).toBe(placement);
    expect(redo?.state.customModels).toEqual([room]);
    expect(JSON.stringify(actor)).toEqual(source);
    expect(host.sharedCharacters[0]?.scene).toBe(actor.scene);
    expect(host.sharedCharacters[0]?.stageTransform).toBe(actor.stageTransform);
    const reopened = hydrateStudioBg3dDocumentToRuntime({
      document: state.document, storageModelIdByAttachmentId: host.storageModelIdByAttachmentIdRef.current,
    });
    expect(reopened.diagnostics).toEqual([]);
    expect(reopened.customModels).toMatchObject([{ ...room, rotation: [0, expect.closeTo(room.rotation[1], 12), 0] }]);
  });

  it("저장한 장면의 기존 연결도 한 명만 갱신하며 잠금·미리보기·누락·다중 인물은 거절한다", async () => {
    const { host, actor, change, get, commit } = await linkedScene();
    const [lead] = host.sharedCharacters;
    const session = host.liveSharedSceneSession;
    if (!session) throw new Error("원고 세션 누락");
    host.operation = "update";
    host.liveSharedSceneSession = { ...session, enteringElementId: undefined };
    host.sharedStageMutationKind = "refresh";
    host.sharedStageResolution = {
      phase: "ready", backgroundBundleId: "bundle", backgroundElementId: "background",
      linkedCharacterElementIds: [actor.elementId], updatedCharacterElementIds: [],
      missingCharacterElementIds: [], replacedCharacterElementIds: [], message: "",
    };
    const offer = () => offerStudioBg3dLocationChange(host);
    host.sharedCharacters = [{ ...lead, locked: true }];
    expect(offer()).toBeUndefined();
    host.sharedCharacters = [{ ...lead, compatibility: { ...lead.compatibility,
      previewOmissions: [{ code: "costume", label: "의상" }] } }];
    expect(offer()).toBeUndefined();
    host.sharedCharacters = [lead, lead];
    expect(offer()).toBeUndefined();
    host.sharedCharacters = [lead];
    host.sharedCharacterCaptureElementIds = [];
    expect(offer()).toBeUndefined();
    host.sharedCharacterCaptureElementIds = [actor.elementId];
    host.liveSharedSceneSession = { ...session, omittedCharacterCount: 1 };
    expect(offer()).toBeUndefined();
    host.liveSharedSceneSession = { ...session, enteringElementId: undefined };
    expect(get).not.toHaveBeenCalled();
    expect(await change()).toBe(true);
    expect(commit).toHaveBeenCalledOnce();
    expect(host.sharedCharacters).toEqual([lead]);
  });

  it.each(["가림", "발판 없음", "비균일 장소 배율", "미장착"])("안전하지 않은 %s 상태에서 기존 장면을 유지한다", async reason => {
    const test = await linkedScene();
    const { next, host, room, remove, change } = test;
    const root = next.root.clone(true);
    if (reason === "가림") {
      const wall = new Mesh(new BoxGeometry(10, 4, 0.08));
      wall.position.set(0, 2, 1.65);
      root.add(wall);
    }
    if (reason === "발판 없음") root.clear();
    if (reason === "비균일 장소 배율") room.scale = [0.9, 1.15, 1.15];
    if (reason === "미장착") remove?.();
    next.root = root;
    const before = test.source.current;
    expect(await change()).toBe(false);
    expect(test.source.current).toBe(before);
    expect(test.commit).not.toHaveBeenCalled();
    expect(test.viewport.applyView).not.toHaveBeenCalled();
    expect(host.setSelectedIds).not.toHaveBeenCalled();
    expect(test.cache.has(cacheKey(to.record.id))).toBe(false);
    expect(test.bindings.size).toBe(1);
  });

  it("멈춘 카메라의 끝자리만 바뀌면 장소를 바꾸고 누를 때의 구도를 남긴다", async () => {
    const test = await linkedScene();
    test.viewport.readView.mockImplementation(driftingView(test.cameraView));
    expect(await test.change()).toBe(true);
    expect(test.source.current.document.camera).toEqual(test.cameraView);
    expect(test.viewport.applyView).not.toHaveBeenCalled();
  });

  it.each(["원고", "배치", "렌즈", "시점", "실제 골격", "권한"])("최종 승인 직전 %s 변경 시 첨부와 이력에 쓰지 않는다", async reason => {
    const test = await linkedScene();
    const { host, vrm, cameraView, authority } = test;
    const fit = layout.fitLocationToLinkedActor;
    const checked = vi.spyOn(layout, "fitLocationToLinkedActor").mockImplementationOnce((...args) => {
      const result = fit(...args);
      if (!result) throw new Error("안전한 원본 구도를 만들 수 없습니다.");
      if (reason === "원고") host.cutDocumentKey = "different";
      if (reason === "배치") host.sharedCharacters = [{ ...host.sharedCharacters[0], placementHash: test.actor.sourceHash }];
      if (reason === "렌즈") test.viewport.readView.mockReturnValue({ ...cameraView, fovDegrees: cameraView.fovDegrees + 1e-12 });
      if (reason === "시점") test.viewport.readView.mockReturnValue({ ...cameraView, position: [1.2 + 1e-7, 1.82, 1.45] });
      if (reason === "실제 골격") vrm.scene.position.x += 0.1;
      if (reason === "권한") authority.revision += 1;
      return result;
    });
    expect(await test.change()).toBe(false);
    expect(checked).toHaveReturnedWith(expect.objectContaining({ camera: cameraView }));
    expect(test.commit).not.toHaveBeenCalled();
    expect(test.next.dispose).toHaveBeenCalledOnce();
    expect(test.bindings.size).toBe(1);
    expect(test.history.historyRef.current).toHaveLength(1);
    expect(test.source.current.customModels).toEqual([test.room]);
  });
});

describe("선택한 장소의 단일 이력 교체", () => {
  it.each([0, 1, 2])("인물 %i명의 위치와 카메라, 원본 연결을 한 번에 실행 취소하고 재실행한다", async count => {
    const test = scenario(count);
    const before = test.source.current;
    expect(await test.change()).toBe(true);
    const changed = test.source.current;
    expect(test.commit).toHaveBeenCalledOnce();
    expect(changed.customModels[0]).toMatchObject({ id: test.room.id, modelId: to.record.id });
    expect(test.viewport.applyView).toHaveBeenCalledWith(changed.document.camera);
    expect(changed.document.camera.position).not.toEqual(before.document.camera.position);
    expect(test.history.historyRef.current).toHaveLength(2);
    expect(test.bindings.has(from.record.id)).toBe(true);
    expect(test.bindings.get(to.record.id)?.source).toBe("bundled");
    expect(changed.document.attachments.map(a => a.hash)).not.toContain(from.record.contentHash);
    expect(test.host.setSelectedIds).toHaveBeenCalledWith(new Set([test.room.id]));
    const undo = stepStudioBg3dCommandHistory(test.history, "undo");
    expect(undo?.state.customModels).toEqual(before.customModels);
    expect(undo?.state.document.camera).toEqual(before.document.camera);
    const redo = stepStudioBg3dCommandHistory(test.history, "redo");
    expect(redo?.state.customModels).toEqual(changed.customModels);
    expect(redo?.state.document.camera).toEqual(changed.document.camera);
    const reopened = hydrateStudioBg3dDocumentToRuntime({
      document: changed.document, storageModelIdByAttachmentId: test.host.storageModelIdByAttachmentIdRef.current,
    });
    expect(reopened.diagnostics).toEqual([]);
    expect(reopened.customModels.map(m => m.position)).toEqual(changed.customModels.map(m => m.position));
    expect(test.originalCache.dispose).not.toHaveBeenCalled();
  });

  it("카메라가 잠겼으면 실제 구도를 보존하고 뷰포트에 쓰지 않는다", async () => {
    const test = scenario();
    test.host.cameraFrameLocked = true;
    const view: StudioBg3dCameraSettings = { ...test.source.current.document.camera, position: [12, 4, 3] };
    test.viewport.readView.mockReturnValue(view);
    expect(await test.change()).toBe(true);
    expect(test.source.current.document.camera.position).toEqual(view.position);
    expect(test.viewport.applyView).not.toHaveBeenCalled();
  });

  it("잠금·연결·중복 선택·소품·권리 충돌·불러오기에 실패한 모델은 교체에 쓰지 않는다", () => {
    const test = scenario(1);
    const { host, room } = test;
    const offer = () => offerStudioBg3dLocationChange(host);
    expect(offer()?.accepts(room.modelId)).toBe(false);
    expect(offer()?.accepts("my-file.glb")).toBe(false);
    host.selectedIds.add("extra");
    expect(offer()).toBeUndefined();
    host.selectedIds.delete("extra");
    room.locked = true;
    expect(offer()).toBeUndefined();
    room.locked = false;
    room.linkedSourceId = "other";
    expect(offer()).toBeUndefined();
    delete room.linkedSourceId;
    host.failedCloneIds.add(room.id);
    expect(offer()).toBeUndefined();
    host.failedCloneIds.clear();
    host.modelLibrary = host.modelLibrary.map(row => row.id === to.record.id ? { ...row, canUse: false } : row);
    expect(offer()?.accepts(to.record.id)).toBe(false);
    test.source.current.customModels.push(createBgCustomModelInstance("prop", 2));
    expect(offer()).toBeUndefined();
    expect(test.get).not.toHaveBeenCalled();
  });

  it("미확정 렌즈와 XR 전환, 파일 수신이 끝날 때까지 이전 장면을 보호한다", async () => {
    const test = scenario();
    const { host } = test;
    host.cameraLensGestureBeforeViewRef.current = test.source.current.document.camera;
    expect(await test.change()).toBe(false);
    host.cameraLensGestureBeforeViewRef.current = null;
    host.immersiveTransitionActive = true;
    expect(await test.change()).toBe(false);
    host.immersiveTransitionActive = false;
    host.modelImportAbortRef.current = new AbortController();
    expect(await test.change()).toBe(false);
    expect(test.get).not.toHaveBeenCalled();
    expect(test.commit).not.toHaveBeenCalled();
    host.modelImportAbortRef.current = null;
    expect(await test.change()).toBe(true);
    expect(test.commit).toHaveBeenCalledOnce();
  });

  it("원본 수신 중 취소하면 다운로드가 끝나기 전에도 다음 장면 편집을 허용한다", async () => {
    const test = scenario();
    const download = Promise.withResolvers<library.Bg3dVerifiedStoredRecord>();
    const started = Promise.withResolvers<void>();
    test.get.mockImplementationOnce(() => { started.resolve(); return download.promise; });
    const controller = new AbortController();
    const operation = test.change(controller.signal);
    await started.promise;
    controller.abort();
    expect(await operation).toBe(false);
    await coordinator.waitForSceneMutationLane();
    expect(test.admit).not.toHaveBeenCalled();
    expect(test.commit).not.toHaveBeenCalled();
    download.resolve(to.record);
    expect(await test.change()).toBe(true);
    expect(test.commit).toHaveBeenCalledOnce();
  });

  it("현재 기기 캐시는 보존하고 해시·사용 조건이 다른 신규 원본은 렌더 전에 거부한다", async () => {
    const test = scenario();
    test.cache.set(cacheKey(to.record.id), test.next);
    test.get.mockResolvedValueOnce({ ...to.record, contentHash: from.record.contentHash });
    expect(await test.change()).toBe(false);
    test.get.mockResolvedValueOnce({ ...to.record, rights: { ...to.record.rights, commercialUse: false } });
    expect(await test.change()).toBe(false);
    expect(test.admit).not.toHaveBeenCalled();
    expect(test.commit).not.toHaveBeenCalled();
    expect(test.next.dispose).not.toHaveBeenCalled();
    expect(test.cache.get(cacheKey(to.record.id))).toBe(test.next);
  });

  it.each(["취소", "선택", "원고", "편집", "잠금", "카메라", "동일 구도 재선택", "렌즈 미리보기", "세션", "권리", "이력 오류"])(
    "불러온 직후 %s 변경은 새 연결과 새 캐시만 폐기한다", async reason => {
      const test = scenario();
      const { host, source, room, bindings, next, cache } = test;
      const controller = new AbortController();
      const pending = Promise.withResolvers<runtime.StudioBg3dModelRootCacheEntry>();
      const started = Promise.withResolvers<void>();
      test.admit.mockImplementationOnce(async args => {
        cache.set(cacheKey(to.record.id), next);
        args.onCacheEntryCreated?.(to.record.id, next);
        started.resolve();
        return pending.promise;
      });
      const operation = test.change(controller.signal);
      if (!operation) throw new Error("교체 대상을 선택할 수 없습니다.");
      await Promise.race([started.promise, operation.then(() => { throw new Error("디코드가 시작되기 전에 요청이 끝났습니다."); })]);
      if (reason === "취소") controller.abort();
      if (reason === "선택") host.selectedIdsRef.current = new Set(["other"]);
      if (reason === "원고") host.cutDocumentKey = "other";
      if (reason === "편집") source.current = { ...source.current, revision: 3 };
      if (reason === "잠금") room.locked = true;
      if (reason === "카메라") test.viewport.readView.mockReturnValue({ ...source.current.document.camera, position: [0, 8, 4] });
      if (reason === "동일 구도 재선택") {
        host.viewportApiRef.current?.zoomBy(2);
        host.viewportApiRef.current?.zoomBy(0.5);
      }
      if (reason === "렌즈 미리보기") host.cameraLensGestureBeforeViewRef.current = source.current.document.camera;
      if (reason === "세션") coordinator.endSession(test.session);
      if (reason === "권리") host.modelLibrary = host.modelLibrary.map(row => row.id === to.record.id ? { ...row, canUse: false } : row);
      if (reason === "이력 오류") test.commit.mockImplementationOnce(() => { throw new Error("commit"); });
      pending.resolve(next);
      expect(await operation).toBe(false);
      await coordinator.waitForSceneMutationLane();
      expect(source.current.customModels[0].modelId).toBe(from.record.id);
      expect(host.storageModelIdByAttachmentIdRef.current.size).toBe(1);
      expect([...bindings.keys()]).toEqual([from.record.id]);
      expect(cache.has(cacheKey(to.record.id))).toBe(false);
      expect(next.dispose).toHaveBeenCalledOnce();
      expect(test.originalCache.dispose).not.toHaveBeenCalled();
      expect(test.viewport.applyView).not.toHaveBeenCalled();
      expect(test.history.historyRef.current).toHaveLength(1);
    },
  );
});
