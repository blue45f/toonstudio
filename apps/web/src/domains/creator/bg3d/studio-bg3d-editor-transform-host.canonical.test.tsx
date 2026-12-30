// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { useRef, useState } from "react";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { attachStudioBg3dEditorSceneOpsHost } from "./studio-bg3d-editor-scene-ops-host";
import { sceneObjectPreviewRestoreRef } from "./studio-bg3d-scene-object-preview";
import { attachStudioBg3dEditorTransformHost } from "./studio-bg3d-editor-transform-host";
import {
  commitStudioBg3dHistoryTransition,
  resetStudioBg3dCommandHistory,
  stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { DEFAULT_STUDIO_BG3D_SNAP_SETTINGS } from "./studio-bg3d-object-ops";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dConstraintLayer } from "./studio-bg3d-scene-document";
import { scheduleStudioBg3dSceneHistoryCheckpoint } from "./studio-bg3d-scene-history-checkpoint";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { DEFAULT_STAGE_BODY_PROPORTIONS } from "../contracts/studio-stage-body-proportions";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { cloneStudioBg3dPoseRig } from "./studio-bg3d-pose-grounding";
import { stageStandingHeight } from "./studio-stage-actor-height";
import { commitStageBodyProportions } from "./studio-stage-body-fit";
import { stageBodyRig } from "./studio-stage-body-rig";
import { asset, cup, inspect, phone, setup } from "./studio-stage-grip.test-fixture";
import { readStageGripRig } from "./studio-stage-grip-rig";
import { commitStageHandProp, type planStageGripRelease } from "./studio-stage-hand-prop";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { useStudioBg3dCanonicalDocumentState } from "./useStudioBg3dCanonicalDocumentState";

// 큰 에디터 배럴 대신 변환 경로가 실제 소비하는 순수 구현만 제공한다. 정본 훅은 교체하지 않는다.
vi.mock("./studio-bg3d-editor-runtime-bindings", async () => {
  const { applyStudioBg3dSnapToTransform, isBgObjectLocked, isBgObjectTransformBlocked } = await import("./studio-bg3d-object-ops");
  const { createStudioBg3dHistorySnapshot, studioBg3dHistoryDocumentAtView } = await import("./studio-bg3d-editor-derivations");
  const { useRef } = await import("react");
  const { cloneBgCustomModelInstances, measureBg3dObjectSize } = await import("../workspace/background-3d-model");
  const { readStudioBg3dModelCacheEntry } = await import("./studio-bg3d-model-material-variant");
  const { planStudioBg3dModelPlacementRecipe } = await import("./studio-bg3d-placement-recipe");
  const { STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS } = await import("./studio-bg3d-surface-snap");
  const { clonePrimitives } = await import("../studio-background-3d-primitives");
  const { applyOrDeferStudioBg3dHistoryCamera } = await import("./studio-bg3d-camera-history-transition");
  const { isStudioBg3dPhysicsTransientPhase } = await import("./studio-bg3d-physics-ui");
  const { canSetStudioBg3dParent } = await import("./studio-bg3d-hierarchy");
  const { calculateStudioBg3dThreeReparentTransform } = await import("./studio-bg3d-three-hierarchy");
  return { applyStudioBg3dSnapToTransform, isBgObjectLocked, isBgObjectTransformBlocked, createStudioBg3dHistorySnapshot,
    measureBg3dObjectSize, readStudioBg3dModelCacheEntry, planStudioBg3dModelPlacementRecipe, STUDIO_BG3D_SURFACE_SNAP_MAX_MULTI_INPUTS,
    useRef, cloneBgCustomModelInstances, clonePrimitives, studioBg3dHistoryDocumentAtView, applyOrDeferStudioBg3dHistoryCamera, isStudioBg3dPhysicsTransientPhase,
    canSetStudioBg3dParent, calculateStudioBg3dThreeReparentTransform };
});

type TransformAction = (
  id: string,
  patchOrField: Partial<Pick<BgCustomModelInstance, "position" | "rotation" | "scale">> | "position" | "rotation" | "scale",
  optionsOrAxis?: { readonly snap?: boolean } | 0 | 1 | 2,
  axisValue?: number,
) => void;
interface TransformHost extends Record<string, unknown> {
  groundSelectedEntity?: StudioBg3dEditorHostBag["groundSelectedEntity"];
  reparentSceneEntity?: StudioBg3dEditorHostBag["reparentSceneEntity"];
  updateCustomModelTransform?: TransformAction;
  getCustomModels?: () => BgCustomModelInstance[];
  getSelectedCustomModel?: () => BgCustomModelInstance | null;
}
interface EditorOptions {
  readonly open: boolean;
  readonly rendererReady: boolean;
  readonly isRestoringScene: boolean;
  readonly dollyActive: boolean;
  readonly snap: boolean;
}

function importedModel(): BgCustomModelInstance {
  return { id: "imported-image-instance", modelId: "private-image-model", name: "이미지 캐릭터",
    position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, locked: false };
}
function transform(host: TransformHost, ...args: Parameters<TransformAction>) {
  const update = host.updateCustomModelTransform;
  if (!update) throw new Error("실제 모델 변환 액션을 연결하지 못했습니다.");
  update(...args);
}
function liveModels(host: TransformHost) {
  const read = host.getCustomModels;
  if (!read) throw new Error("모델 정본 조회 포트를 연결하지 못했습니다.");
  return read();
}
function selectedModel(host: TransformHost) {
  const read = host.getSelectedCustomModel;
  if (!read) throw new Error("선택 모델 조회 포트를 연결하지 못했습니다.");
  return read();
}

function fixture(options: Partial<EditorOptions> = {}, modelRootCacheRef?: Parameters<typeof planStageGripRelease>[0]["modelRootCacheRef"],
  history?: StudioBg3dHistoryCommandRefs) {
  const model = importedModel();
  const immediateHistory = vi.fn<StudioBg3dEditorHostBag["commitImmediateHistoryTransition"]>();
  const initialProps: EditorOptions = { open: true, rendererReady: true, isRestoringScene: false,
    dollyActive: false, snap: false, ...options };
  const view = renderHook((props: EditorOptions) => {
    const canonical = useStudioBg3dCanonicalDocumentState({ initialDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT });
    const objects = useRef(new Map<string, Group>());
    const selected = useRef(new Set([model.id]));
    const [, setRefTick] = useState(0);
    const host = useRef<TransformHost>({}).current;
    Object.assign(host, {
      ...canonical, open: props.open, modelRenderer: props.rendererReady ? {} : null,
      isRestoringScene: props.isRestoringScene, dollyZoom: { isActive: () => props.dollyActive },
      physicsRuntimeSourceRef: canonical.liveSceneRef, primitiveObjectsRef: objects, modelRootCacheRef,
      selectedIdsRef: selected, selectedIds: selected.current, setRefTick,
      selectedEntities: canonical.customModels.filter(item => selected.current.has(item.id)),
      snapSettings: { ...DEFAULT_STUDIO_BG3D_SNAP_SETTINGS, enabled: props.snap },
      commitImmediateHistoryTransition: immediateHistory,
    });
    const editor = host as unknown as StudioBg3dEditorHostBag;
    if (history) {
      Object.assign(host, history, { viewportApiRef: { current: null }, pendingInitialCameraRef: { current: null },
        physicsPhaseRef: { current: "idle" }, setCanUndo: vi.fn(), setCanRedo: vi.fn() });
      attachStudioBg3dEditorSceneOpsHost(editor);
    }
    attachStudioBg3dEditorTransformHost(editor);
    return { canonical, host, editor, objects: objects.current, selected: selected.current };
  }, { initialProps });
  act(() => { view.result.current.canonical.replaceCanonicalDocumentState({ customModels: [model] }); });
  return { ...view, model, immediateHistory };
}

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("원고 인물이 들고 있는 원화 소품의 편집 경계", () => {
  it("다중 선택과 이전 콜백도 같은 인스턴스만 보호하고 해제 뒤 다시 편집한다", () => {
    const refs: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    const { result, model } = fixture({}, undefined, refs);
    const h = result.current.editor;
    const other = { ...model, id: "같은 파일의 별도 배치" };
    act(() => { h.replaceCanonicalDocumentState({ customModels: [model, other] }); });
    const before = h.physicsRuntimeSourceRef.current;
    const error = vi.fn();
    const heldArtwork = { propNodeId: model.id, hash: "sha256:" + "b".repeat(64), side: "left" };
    const move = h.updateCustomModelTransform;
    Object.assign(h, { sharedCharacters: [{ elementId: "원고 배우", heldArtwork }], setError: error });
    act(() => {
      move(model.id, { position: [1, 2, 3] });
      move(model.id, "scale", 0, 2);
      h.updateCustomModelConstraints(model.id, current => ({ ...current, enabled: true }));
      h.toggleCustomModelFlag(model.id, "visible");
      h.reparentSceneEntity(model.id, other.id);
      h.reparentSceneEntity(other.id, model.id);
      expect(h.groundSelectedEntity().status).toBe("unavailable");
      expect(h.removeSceneEntities(new Set([model.id]))).toBe(false);
      result.current.selected.add(other.id);
      h.duplicateSelected();
      h.duplicateSelectedLinked();
      h.nudgeSceneSelection("x", 1);
      h.commitImmediateHistoryTransition([], [other], before.document);
    });
    expect(error).toHaveBeenCalledWith(expect.stringContaining("제자리로"));
    expect(h.physicsRuntimeSourceRef.current).toBe(before);
    expect(refs.historyRef.current).toHaveLength(0);
    act(() => move(other.id, "position", 0, 3));
    expect(h.getCustomModels()[1].position[0]).toBe(3);
    Object.assign(h, { sharedCharacters: [{ elementId: "원고 배우", heldArtwork: null }] });
    act(() => move(model.id, "position", 0, 2));
    expect(h.getCustomModels()[0].position[0]).toBe(2);
  });
});

describe("정밀 편집의 배역 배치 정리", () => {
  type Entry = Awaited<ReturnType<typeof asset>>;
  function arrangeFixture(entries: Entry[], models: BgCustomModelInstance[]) {
    const refs: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    const cache = new Map(entries.map(item => [studioBg3dModelCacheKey(item.record.id, "webgl"), item]));
    const { result } = fixture({}, { current: cache }, refs);
    const { editor: h, selected } = result.current;
    selected.clear();
    for (const model of models) selected.add(model.id);
    const error = vi.fn(), status = vi.fn();
    h.setError = error;
    h.setSurfaceSnapStatus = status;
    h.readyCloneIds = new Set(selected);
    h.attachmentByStorageModelIdRef = { current: new Map(entries.map(item => [item.record.id, item.attachment])) };
    act(() => { h.replaceCanonicalDocumentState({ customModels: models }); });
    const timeline = resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(h.physicsRuntimeSourceRef.current));
    return { h, timeline, error, status, read: () => h.physicsRuntimeSourceRef.current.customModels };
  }

  function measured(actor: Entry, model: BgCustomModelInstance) {
    const rig = stageBodyRig(actor.root, actor.record.contentHash, model.bodyProportions);
    const copy = rig && cloneStudioBg3dPoseRig(rig)?.copy;
    if (!copy || !rig) throw new Error("배역의 골격을 읽지 못했어요.");
    const group = new Group().add(copy);
    group.position.fromArray(model.position);
    group.rotation.set(...model.rotation);
    group.scale.fromArray(model.scale);
    createStudioBg3dThreePoseController(copy).applyFromRestPose(model.pose);
    group.updateMatrixWorld(true);
    const skin = findStageWebtoonSkin(copy);
    if (!skin) throw new Error("신발이 있는 배역이 필요해요.");
    return { rig, floor: measureStageWebtoonSoleY(skin), height: stageStandingHeight(rig) * model.scale[1] };
  }

  it.each([["mobile", 0.86], ["desktop", 1.16]] as const)(
    "%s 서윤의 다리 비율 %s에서 키·방향은 그대로 두고 밑창만 접지한 뒤 한 번에 되돌린다", async (profile, legRatio) => {
      const actor = await asset(webtoonStageModel("seoyun", profile), "actor");
      const { model } = actor;
      model.bodyProportions = { ...DEFAULT_STAGE_BODY_PROPORTIONS, legRatio };
      model.position = [1.1, 1.5, -0.6];
      model.rotation = [0, 0.78, 0];
      model.scale.fill(2.1 / stageStandingHeight(measured(actor, model).rig));
      const { h, read, timeline } = arrangeFixture([actor], [model]);
      const camera = h.sceneBaseDocument.camera;
      act(() => h.placeSelectedModelRecipe());
      const next = read()[0];
      expect(next.position).toEqual([model.position[0], expect.any(Number), model.position[2]]);
      expect(next).toEqual({ ...model, position: next.position });
      expect(measured(actor, next).floor).toBeCloseTo(0, 6);
      expect(measured(actor, next).height).toBeCloseTo(2.1, 6);
      expect(h.sceneBaseDocument.camera).toEqual(camera);
      act(() => h.placeSelectedModelRecipe());
      expect(timeline.cursor).toBe(1);
      act(() => h.doUndo());
      expect(read()).toEqual([model]);
      act(() => h.doRedo());
      expect(read()).toEqual([next]);
    },
  );

  it("휴대폰과 컵을 쥔 두 팔은 배역을 따라가고 한 손을 잠그면 모두 제자리에 남는다", async () => {
    const { actor, prop, host, request, original } = await setup(phone, "desktop");
    const drink = await asset(cup, "drink");
    host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(drink.record.id, "webgl"), drink);
    original.customModels.push(drink.model);
    expect(commitStageHandProp(host, request)).toBe(true);
    expect(commitStageHandProp(host, {
      ...request, hand: "right", assetId: cup, propId: drink.model.id, propModelId: drink.record.id,
    })).toBe(true);
    expect(commitStageBodyProportions(host, {
      ...request, heightMeters: 1.86,
      proportions: { shoulderRatio: 1.12, torsoRatio: 1.02, armRatio: 1.06, legRatio: 1.14, headScale: 0.89 },
    })).toBe(true);
    const before = host.physicsRuntimeSourceRef.current.customModels;
    const { h, read, error } = arrangeFixture([actor, prop, drink], before);
    act(() => h.placeSelectedModelRecipe());
    const [person, left, right] = read();
    const { rig, floor } = measured(actor, person);
    expect(floor).toBeCloseTo(0, 6);
    expect(left).toBe(before[1]);
    expect(right).toBe(before[2]);
    inspect(rig, person, left, "left", phone);
    inspect(rig, person, right, "right", cup);
    const locked = [before[0], before[1], { ...before[2], locked: true }];
    act(() => { h.replaceCanonicalDocumentState({ customModels: locked }); });
    act(() => h.placeSelectedModelRecipe());
    expect(read()).toEqual(locked);
    expect(error).toHaveBeenLastCalledWith(expect.any(String));
  });

  it("착석·연결·미측정 배역과 잠근 모델을 건너뛰고 일반 모델만 맞춘 뒤 한 번에 취소한다", async () => {
    const actor = await asset(webtoonStageModel("seoyun", "mobile"), "actor");
    const pose = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === "chair-seated");
    if (!pose) throw new Error("의자에 앉는 자세가 필요해요.");
    const person = actor.model;
    person.position = [-1, 0.62, 0];
    person.bodyProportions = { ...DEFAULT_STAGE_BODY_PROPORTIONS, legRatio: 0.86 };
    const joints = buildStagePoseJointOverrides(createStudioBg3dThreePoseController(actor.root).joints, pose)
      .map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
    const models: BgCustomModelInstance[] = [
      { ...person, id: "seated", pose: { enabled: true, weight: 1, joints } },
      { ...person, id: "linked", linkedSourceId: "seated" },
      { ...person, id: "loading" }, { ...person, id: "absent", modelId: "absent" },
      { ...importedModel(), id: "locked", locked: true }, { ...importedModel(), scale: [4, 4, 4] },
    ];
    const { h, timeline, read, status } = arrangeFixture([actor], models);
    h.readyCloneIds.delete("loading");
    act(() => h.placeSelectedModelRecipe());
    expect(read().slice(0, 5)).toEqual(models.slice(0, 5));
    expect(read()[5]).toMatchObject({ position: [0, 1, 0], scale: [1, 1, 1] });
    expect(status).toHaveBeenLastCalledWith(expect.objectContaining({ tone: "info", message: expect.stringContaining("1개") }));
    expect(timeline.cursor).toBe(1);
    act(() => h.doUndo());
    expect(read()).toEqual(models);
  });
});

describe("모델 변환 호스트와 실제 정본 훅의 게시 경계", () => {
  it.each([{ enabled: false, weight: 0.6 }, { enabled: true, weight: 0 }])(
    "손 프리셋을 눌러 포즈를 다시 켜고 즉시 되돌린다 (활성 $enabled, 강도 $weight)", state => {
      const refs: StudioBg3dHistoryCommandRefs = {
        historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
      };
      const { result, model } = fixture({}, undefined, refs);
      const h = result.current.editor;
      const before = { ...state, joints: [] };
      act(() => { h.replaceCanonicalDocumentState({ customModels: [{ ...model, pose: before }] }); });
      const timeline = resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(h.physicsRuntimeSourceRef.current));
      const joints = [{ jointKey: "skin-0:joint-1", rotationOffset: [0.6, 0, 0, 0.8] as const }];
      const next = { enabled: true, weight: 1, joints };
      act(() => { h.updateCustomModelPose(model.id, () => next); });
      expect(timeline.cursor).toBe(1);
      expect(h.getSelectedCustomModel()?.pose).toEqual(next);
      act(() => h.doUndo());
      expect(h.getSelectedCustomModel()?.pose).toEqual(before);
      act(() => h.doRedo());
      expect(h.getSelectedCustomModel()?.pose).toEqual(next);
    },
  );

  it("손 한쪽의 프리셋과 반대 손의 드래그를 나눠 즉시 실행 취소하고 마지막 값까지 다시 실행한다", () => {
    const refs: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    const { result, model } = fixture({}, undefined, refs);
    const h = result.current.editor;
    const timeline = resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(h.physicsRuntimeSourceRef.current));
    const left = { jointKey: "skin-0:joint-1", rotationOffset: [0.6, 0, 0, 0.8] } as const;
    const read = () => h.getSelectedCustomModel();
    const drag = (angle: number) => act(() => {
      expect(h.updateCustomModelPose(model.id, current => ({ ...current, joints: [
        left, { jointKey: "skin-0:joint-2", rotationOffset: [0, Math.sin(angle), 0, Math.cos(angle)] },
      ] }), "hand-drag")).toBe(true);
    });
    act(() => { h.updateCustomModelPose(model.id, () => ({ joints: [left] })); });
    const preset = read()?.pose;
    expect(preset?.joints).toEqual([left]);
    drag(0.1);
    drag(0.2);
    drag(0.3);
    const both = read()?.pose;
    expect(both?.joints).toHaveLength(2);
    expect(timeline.cursor).toBe(1);
    expect(h.stageCharacterGesture?.current).toBe(h.physicsRuntimeSourceRef.current);
    act(() => h.doUndo());
    expect(read()?.pose).toEqual(preset);
    expect(timeline.canRedo).toBe(true);
    act(() => h.finishStageHandGesture?.(model.id));
    act(() => h.doRedo());
    expect(read()?.pose).toEqual(both);
    expect(timeline.cursor).toBe(2);

    drag(0.4);
    const edited = read()?.pose;
    act(() => { h.updateCustomModelMorph(model.id, () => ({ weights: [{ key: "joy", weight: 0.6 }] }), "expression-drag"); });
    expect(timeline.cursor).toBe(3);
    act(() => h.finishStageHandGesture?.(model.id));
    expect(h.stageCharacterGesture?.kind).toBe("face");
    act(() => { h.updateCustomModelPose(model.id, () => ({ joints: [left] })); });
    expect(timeline.cursor).toBe(5);
    act(() => h.doUndo());
    expect(read()?.pose).toEqual(edited);
    expect(read()?.morph?.targets[0]?.weightOffset).toBe(0.6);
    act(() => h.doUndo());
    expect(read()?.morph).toBeUndefined();
    expect(read()?.pose).toEqual(edited);
    act(() => h.doUndo());
    expect(read()?.pose).toEqual(both);
    drag(0.5);
    const restored = { ...model, pose: preset };
    act(() => { result.current.canonical.replaceCanonicalDocumentState({ customModels: [restored] }); });
    act(() => h.finishStageHandGesture?.(model.id));
    expect(read()?.pose).toEqual(preset);
    expect(timeline.cursor).toBe(2);
    expect(h.stageCharacterGesture).toBeNull();
  });

  it("손에 든 소품만 좌표·회전·크기·접지로 움직일 수 없고 인물과 함께 이동하거나 분리한 뒤에는 움직인다", async () => {
    const phone = STUDIO_STAGE_VERIFIED_PROP_PACK.find(prop => prop.id === "meshy-prop-handheld-smartphone");
    if (!phone) throw new Error("휴대폰 원본이 필요합니다.");
    const { root, entry } = await loadStageActor("hajun", "mobile");
    const assets = [[entry.id, root, entry.sha256], [importedModel().modelId, (await loadStageMesh(phone.assetUrl)).root, phone.sha256]] as const;
    const cache = new Map(assets.map(([id, root, hash]) => [studioBg3dModelCacheKey(id, "webgl"), {
      record: { id, contentHash: "sha256:" + hash }, root, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    }]));
    const { result, model, immediateHistory } = fixture({ snap: true }, { current: cache });
    const actor = { ...model, id: "actor", modelId: entry.id };
    const held = { ...model, parentId: actor.id, handGrip: { side: "right" as const, before: [] } };
    act(() => { result.current.canonical.replaceCanonicalDocumentState({ customModels: [actor, held] }); });
    const before = result.current.canonical.liveSceneRef.current;
    expect(result.current.host.hasGroundTarget).toBe(false);
    act(() => {
      const host = result.current.host;
      transform(host, held.id, { position: [4, 0, 0], rotation: [0.4, 0, 0], scale: [3, 1, 1] });
      transform(host, held.id, "position", 0, 5);
      transform(host, held.id, "rotation", 2, 0.9);
      transform(host, held.id, "scale", 1, 1.5);
      host.groundSelectedEntity?.();
    });
    expect(result.current.canonical.liveSceneRef.current).toBe(before);
    expect(immediateHistory).not.toHaveBeenCalled();
    act(() => { transform(result.current.host, actor.id, "scale", 0, 1.25); });
    expect(liveModels(result.current.host)[0].scale).toEqual([1.25, 1.25, 1.25]);
    act(() => { transform(result.current.host, actor.id, { scale: [1.25, 1, 1.25] }); });
    expect(liveModels(result.current.host)[0].scale).toEqual([1, 1, 1]);
    act(() => { transform(result.current.host, actor.id, { position: [2, 1, 3] }, { snap: false }); });
    const [moved, item] = liveModels(result.current.host);
    expect(moved.position).toEqual([2, 1, 3]);
    expect(item).toEqual(held);
    act(() => { result.current.host.reparentSceneEntity?.(item.id, null); });
    expect(immediateHistory).toHaveBeenCalledOnce();
    expect(selectedModel(result.current.host)).toMatchObject({ parentId: null, position: [2, 1, 3] });
    expect(selectedModel(result.current.host)?.handGrip).toBeUndefined();
    act(() => { transform(result.current.host, model.id, "position", 0, 0.75); });
    expect(selectedModel(result.current.host)?.position).toEqual([0.75, 1, 3]);
  });

  it.each(["actor", "table", "parent", "child-first", "thin"] as const)(
    "소품을 쥔 인물이 있으면 %s 순서로 드래그해도 배율을 한 번만 상속하고 취소하면 처음으로 돌아온다",
    order => {
      const { result, model, immediateHistory, rerender } = fixture({ snap: true });
      const nested = order === "parent" || order === "child-first";
      const thickness = order === "thin" ? 0.01 : 1;
      const table = { ...model, id: "table", scale: [2, thickness, 1] as [number, number, number] };
      const actor = { ...model, id: "actor", parentId: nested ? table.id : undefined };
      const phone = { ...model, id: "phone", parentId: actor.id, rotation: [0.3, 0, 0.45] as [number, number, number],
        handGrip: { side: "right" as const, before: [] } };
      const selected = order === "child-first" || order === "thin" ? [actor, table] : order === "table" ? [table, actor]
        : order === "parent" ? [table] : [actor];
      const [driver] = selected;
      const { editor: h, objects } = result.current;
      act(() => h.replaceCanonicalDocumentState({ customModels: [actor, table, phone] }));
      const start = h.physicsRuntimeSourceRef.current;
      const driverObject = new Group(), other = new Group();
      const frame = driver.id === actor.id ? other : driverObject;
      const person = driver.id === actor.id ? driverObject : other;
      objects.set(table.id, frame);
      objects.set(actor.id, person);
      frame.scale.fromArray(table.scale);
      if (nested) frame.add(person);
      frame.updateMatrixWorld(true);
      person.updateMatrixWorld(true);
      const ids = result.current.selected;
      ids.clear();
      for (const item of selected) ids.add(item.id);
      const initial = (object: Group) => ({ worldMatrix: object.matrixWorld.clone() });
      Object.assign(h, {
        firstSelectedId: driver.id, selectedIds: ids, selectedIdsRef: { current: ids }, transformMode: "scale",
        primitiveById: new Map(), customModelById: new Map(start.customModels.map(item => [item.id, item])),
        dragInitialFirstTransformRef: { current: initial(driverObject) },
        dragInitialSelectedTransformsRef: { current: new Map([[actor.id, initial(person)], [table.id, initial(frame)]]) },
        gizmoDragBeforeHistoryRef: { current: createStudioBg3dHistorySnapshot(start) },
      });
      rerender({ open: true, rendererReady: true, isRestoringScene: false, dollyActive: false, snap: true });
      const delta = h.applyMultiSelectDelta;
      const drag = (by: number) => {
        driverObject.scale.fromArray(driver.scale);
        driverObject.scale.x *= by;
        act(() => { delta(false); delta(true); });
        const [changed, base, item] = h.physicsRuntimeSourceRef.current.customModels;
        const factor = order === "actor" ? 1 : by;
        expect(base.scale).toEqual([2 * factor, thickness * factor, factor]);
        expect(changed.scale).toEqual(nested ? [1, 1, 1] : [by, by, by]);
        expect(item).toEqual(start.customModels[2]);
        expect(driverObject.scale.toArray()).toEqual(driver.id === actor.id ? changed.scale : base.scale);
      };
      drag(1.5);
      drag(0.75);
      if (order === "thin") {
        const last = h.physicsRuntimeSourceRef.current;
        const reject = (raw: number) => {
          driverObject.scale.set(raw, 1, 1);
          act(() => { delta(false); delta(true); });
          expect(h.physicsRuntimeSourceRef.current).toBe(last);
          expect(driverObject.scale.toArray()).toEqual([0.75, 0.75, 0.75]);
          expect(driverObject.matrixWorld.elements[0]).toBeCloseTo(0.75, 9);
        };
        reject(0.05); // 두 번째 물체의 두께가 0.0005가 되어 저장 후 달라진다.
        reject(600); // 두 번째 물체의 가로 길이도 정본 범위를 지켜야 한다.
        const singular = new Group();
        singular.scale.y = 0;
        singular.add(frame);
        reject(1.25);
        singular.remove(frame);
        objects.delete(table.id);
        reject(1.25);
        objects.set(table.id, frame);
      }
      drag(1);
      expect(immediateHistory).not.toHaveBeenCalled();
    },
  );

  it("두 손의 소품을 모두 분리해야 에임·IK를 켤 수 있고 분리를 취소하면 다시 보호한다", async () => {
    const { root, entry } = await loadStageActor("hajun", "mobile");
    const rig = readStageGripRig(root);
    const phone = STUDIO_STAGE_VERIFIED_PROP_PACK.find(item => item.id === "meshy-prop-handheld-smartphone");
    const cup = STUDIO_STAGE_VERIFIED_PROP_PACK.find(item => item.id === "meshy-prop-iced-coffee-cup");
    if (!rig || !phone || !cup) throw new Error("양손 관절과 휴대폰·커피 원본이 필요합니다.");
    const assets = [[entry, root], [phone, (await loadStageMesh(phone.assetUrl)).root], [cup, (await loadStageMesh(cup.assetUrl)).root]] as const;
    const cache = new Map(assets.map(([asset, mesh]) => [studioBg3dModelCacheKey(asset.id, "webgl"), {
      record: { id: asset.id, contentHash: "sha256:" + asset.sha256 }, root: mesh, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    }]));
    const refs: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    const { result, model } = fixture({}, { current: cache }, refs);
    const h = result.current.editor;
    const live = () => h.physicsRuntimeSourceRef.current;
    const aim: StudioBg3dConstraintLayer = { enabled: true, twoBoneIks: [],
      aims: [{ jointKey: rig.left.elbow.key, target: [1, 1, 0], axis: "+z", weight: 1 }] };
    const ik: StudioBg3dConstraintLayer = { enabled: true, aims: [], twoBoneIks: [{
      upperJointKey: rig.right.shoulder.key, middleJointKey: rig.right.elbow.key, endJointKey: rig.right.wrist.key,
      target: [0, 1, 1], poleTarget: [1, 0, 0], weight: 1,
    }] };
    const disabled = { ...aim, enabled: false };
    const actor = { ...model, modelId: entry.id, constraints: disabled,
      pose: { enabled: true, weight: 1, joints: [{ jointKey: rig.left.elbow.key,
        rotationOffset: [0, 0, 0, 1] as [number, number, number, number] }] } };
    const left = { actorId: actor.id, actorModelId: entry.id, propId: "phone", propModelId: phone.id, assetId: phone.id, hand: "left" } as const;
    const right = { ...left, propId: "cup", propModelId: cup.id, assetId: cup.id, hand: "right" } as const;
    act(() => { h.replaceCanonicalDocumentState({ customModels: [
      actor, { ...model, id: left.propId, modelId: phone.id }, { ...model, id: right.propId, modelId: cup.id },
    ] }); });
    const timeline = resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(live()));
    const update = h.updateCustomModelConstraints;
    const expectBlocked = () => {
      const before = live();
      update(actor.id, current => ({ ...current, enabled: true }));
      update(actor.id, ik);
      h.bakeCustomModelRigConstraints(actor.id);
      expect(h.updateCustomModelPose(actor.id, null)).toBe(false);
      expect(h.updateCustomModelPose(actor.id, current => ({ ...current, weight: 0.5 }))).toBe(false);
      expect(h.updateCustomModelPose(actor.id, current => ({ ...current, enabled: false }))).toBe(false);
      expect(live()).toBe(before);
      expect(h.getSelectedCustomModel()?.constraints).toEqual(disabled);
    };
    act(() => {
      expect(h.commitStageHandProp(left)).toBe(true);
      expect(h.commitStageHandProp(right)).toBe(true);
      expectBlocked();
    });
    const both = live().customModels;
    expect(timeline.cursor).toBe(2);
    act(() => {
      expect(h.commitStageHandProp({ ...left, release: true })).toBe(true);
      expectBlocked();
    });
    const one = live().customModels;
    expect(one[1].handGrip).toBeUndefined();
    expect(one[2].handGrip?.side).toBe("right");
    act(() => { expect(h.commitStageHandProp({ ...right, release: true })).toBe(true); });
    expect(timeline.cursor).toBe(4);
    act(() => { h.doUndo(); expectBlocked(); });
    expect(live().customModels).toEqual(one);
    act(() => h.doUndo());
    expect(live().customModels).toEqual(both);
    act(() => h.doRedo());
    act(() => h.doRedo());
    act(() => update(actor.id, current => ({ ...current, enabled: true })));
    expect(h.getSelectedCustomModel()?.constraints).toEqual(aim);
    act(() => update(actor.id, ik));
    expect(h.getSelectedCustomModel()?.constraints).toEqual(ik);
    act(() => { expect(h.commitStageHandProp(right)).toBe(false); });
    expect(timeline.cursor).toBe(4);
  });

  it("숨겨 둔 소품도 손을 점유하지만 기존 제약을 끄거나 지울 수 있고 다른 인물은 편집한다", () => {
    const { result, model } = fixture();
    const h = result.current.editor;
    const constraints: StudioBg3dConstraintLayer = { enabled: true, twoBoneIks: [],
      aims: [{ jointKey: "skin-0:joint-1", target: [0, 1, 1], axis: "+z", weight: 1 }] };
    const other = { ...model, id: "other" };
    act(() => { h.replaceCanonicalDocumentState({ customModels: [
      { ...model, constraints }, other, { ...model, id: "hidden", locked: true, visible: false,
        parentId: model.id, handGrip: { side: "left", before: [] } },
    ] }); });
    act(() => {
      h.updateCustomModelConstraints(model.id, current => ({ ...current, enabled: false }));
      h.updateCustomModelConstraints(model.id, constraints);
      h.updateCustomModelConstraints(other.id, constraints);
    });
    expect(h.getSelectedCustomModel()?.constraints).toEqual({ ...constraints, enabled: false });
    expect(h.getCustomModels().find(item => item.id === other.id)?.constraints).toEqual(constraints);
    act(() => h.updateCustomModelConstraints(model.id, null));
    expect(h.getSelectedCustomModel()?.constraints).toBeUndefined();
  });

  it("접지 전에 선택한 인물과 받침의 원격 위치를 동시에 복원하고 확정 위치만 기록한다", () => {
    const { result, model, immediateHistory } = fixture();
    const room = { ...model, id: "room", modelId: "ts-bg3d-compact_apartment_interior-v1" };
    const actor = new Group(), support = new Group();
    const geometry = new BoxGeometry(), material = new MeshBasicMaterial();
    const floor = new Mesh(geometry, material);
    const registry = result.current.editor.primitiveObjectsRef;
    const ref = sceneObjectPreviewRestoreRef(registry);
    try {
      actor.add(new Mesh(geometry, material));
      floor.scale.set(8, 0.25, 8);
      floor.position.y = 0.125;
      const wall = floor.clone();
      wall.position.set(0, 1.5, 3);
      wall.scale.set(5, 3, 0.1);
      support.add(floor, wall);
      result.current.objects.set(model.id, actor).set(room.id, support);
      act(() => result.current.canonical.replaceCanonicalDocumentState({
        customModels: [{ ...model, position: [0, 2, 0] }, room],
      }));
      actor.position.set(5, 2, -3);
      support.position.y = 0.4;
      const restore = vi.fn(() => {
        actor.position.set(0, 2, 0);
        support.position.y = 0;
      });
      ref.current = restore;
      act(() => {
        expect(result.current.host.groundSelectedEntity?.().status).toBe("moved");
      });
      expect(restore).toHaveBeenCalledExactlyOnceWith();
      expect(result.current.canonical.customModels[0]?.position).toEqual([0, 0.75, 0]);
      expect(immediateHistory.mock.calls[0]?.[1][0]?.position).toEqual([0, 0.75, 0]);
      expect(immediateHistory.mock.calls[0]?.[3]?.customModels[0]?.position).toEqual([0, 2, 0]);
    } finally {
      ref.current = null;
      geometry.dispose();
      material.dispose();
    }
  });

  it("배경 바닥의 실제 높이까지 한 번만 접지하고 원고 이력의 실행 취소·다시 실행으로 복원한다", () => {
    const { result, model, immediateHistory } = fixture();
    const room = { ...model, id: "room", modelId: "ts-bg3d-compact_apartment_interior-v1" };
    const actor = new Group(), environment = new Group();
    const geometry = new BoxGeometry(), material = new MeshBasicMaterial();
    const floor = new Mesh(geometry, material), wall = floor.clone();
    floor.scale.set(8, 0.25, 8);
    floor.position.y = 0.125;
    wall.position.set(0, 1.5, 3);
    wall.scale.set(5, 3, 0.1);
    environment.add(floor, wall);
    actor.add(new Mesh(geometry, material));
    actor.position.y = 2;
    result.current.objects.set(model.id, actor).set(room.id, environment);
    act(() => { result.current.canonical.replaceCanonicalDocumentState({
      customModels: [{ ...model, position: [0, 2, 0] }, room],
    }); });
    expect(result.current.host.hasGroundTarget).toBe(true);
    const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 },
      historyCommandTimelineRef: { current: null } };
    resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(result.current.canonical.liveSceneRef.current));
    immediateHistory.mockImplementation((primitives, customModels, document, before, options) => {
      if (!before) throw new Error("접지 전 장면을 기록해야 합니다.");
      commitStudioBg3dHistoryTransition(refs, { before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }),
        commandId: options?.commandId, label: options?.label, source: options?.source });
    });
    act(() => {
      expect(result.current.host.groundSelectedEntity?.()).toEqual({ status: "moved", moved: 1, deltaY: -1.25, skipped: 0 });
    });
    expect(result.current.canonical.customModels[0]?.position).toEqual([0, 0.75, 0]);
    expect(result.current.canonical.customModels[1]?.position).toEqual(room.position);
    actor.position.y = 0.75;
    const grounded = result.current.canonical.liveSceneRef.current;
    expect(result.current.host.groundSelectedEntity?.()).toEqual({ status: "already", skipped: 0 });
    expect(result.current.canonical.liveSceneRef.current).toBe(grounded);
    expect(immediateHistory).toHaveBeenCalledOnce();
    expect(immediateHistory.mock.calls[0]?.[4]?.commandId).toBe("studio.bg3d.transform.ground");
    expect(refs.historyRef.current).toHaveLength(2);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels[0]?.position).toEqual([0, 2, 0]);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels[0]?.position).toEqual([0, 0.75, 0]);
    geometry.dispose();
    material.dispose();
  });

  it("선택 없음·잠김·숨김·배경·미측정·편집 제한을 구별하며 가짜 보정이나 이력을 남기지 않는다", () => {
    const { result, model, immediateHistory } = fixture();
    const ground = () => result.current.host.groundSelectedEntity?.().status;
    result.current.selected.clear();
    expect(ground()).toBe("empty");
    result.current.selected.add(model.id);
    expect(ground()).toBe("unavailable");
    for (const [status, patch] of [
      ["locked", { locked: true }], ["hidden", { visible: false }],
      ["background", { modelId: "ts-bg3d-compact_apartment_interior-v1" }],
    ] as const) {
      act(() => { result.current.canonical.replaceCanonicalDocumentState({ customModels: [{ ...model, ...patch }] }); });
      const before = result.current.canonical.liveSceneRef.current;
      expect(result.current.host.hasGroundTarget).toBe(false);
      expect(ground()).toBe(status);
      expect(result.current.canonical.liveSceneRef.current).toBe(before);
    }
    Object.assign(result.current.host, { physicsInteractionLocked: true });
    expect(ground()).toBe("busy");
    expect(immediateHistory).not.toHaveBeenCalled();
  });

  it("같은 이벤트의 연속 변환을 즉시 조회와 React 모델 배열에 같은 revision으로 게시한다", () => {
    const { result, model, immediateHistory } = fixture();
    const before = result.current.canonical.liveSceneRef.current;
    act(() => {
      const host = result.current.host;
      transform(host, model.id, { position: [2.1, 0.5, -3] }, { snap: false });
      expect(liveModels(host)[0]?.position).toEqual([2.1, 0.5, -3]);
      expect(selectedModel(host)?.id).toBe(model.id);
      expect(result.current.canonical.liveSceneRef.current.revision).toBe(before.revision + 1);
      transform(host, model.id, { scale: [2, 3, 1] });
      expect(selectedModel(host)?.scale).toEqual([2, 3, 1]);
    });
    const state = result.current.canonical;
    expect(state.customModels).toBe(state.liveSceneRef.current.customModels);
    expect(state.canonicalRevision).toBe(before.revision + 2);
    expect(state.customModels[0]).toMatchObject({ modelId: model.modelId, position: [2.1, 0.5, -3], scale: [2, 3, 1] });
    expect(before.customModels[0]?.position).toEqual([0, 0, 0]);
    expect(before.customModels[0]?.scale).toEqual([1, 1, 1]);
    expect(immediateHistory).not.toHaveBeenCalled();
  });

  it("기존 축별 배치 호출도 앞선 변환을 보존하며 렌더링할 모델 상태를 갱신한다", () => {
    const { result, model } = fixture({ snap: true });
    const revision = result.current.canonical.canonicalRevision;
    act(() => {
      transform(result.current.host, model.id, "position", 0, 1.13);
      transform(result.current.host, model.id, "position", 2, -2.27);
      transform(result.current.host, model.id, "rotation", 1, 0.2);
    });
    expect(result.current.canonical.customModels[0]).toMatchObject({ position: [1.13, 0, -2.27], rotation: [0, 0.2, 0] });
    expect(result.current.canonical.canonicalRevision).toBe(revision + 3);
    expect(liveModels(result.current.host)).toBe(result.current.canonical.customModels);
  });

  it("패치 방식의 스냅과 명시적인 스냅 해제 동작을 보존한다", () => {
    const { result, model } = fixture({ snap: true });
    act(() => { transform(result.current.host, model.id, { position: [1.13, 0.12, -2.27] }); });
    expect(result.current.canonical.customModels[0]?.position).toEqual([1.25, 0, -2.25]);
    act(() => { transform(result.current.host, model.id, { position: [1.13, 0.12, -2.27] }, { snap: false }); });
    expect(result.current.canonical.customModels[0]?.position).toEqual([1.13, 0.12, -2.27]);
  });

  const unavailable: readonly { readonly label: string; readonly options: Partial<EditorOptions> }[] = [
    { label: "닫힌 편집기", options: { open: false } },
    { label: "렌더러 준비 전", options: { rendererReady: false } },
    { label: "장면 복원 중", options: { isRestoringScene: true } },
    { label: "돌리 줌 중", options: { dollyActive: true } },
  ];
  it.each(unavailable)("$label에는 정본과 렌더 모델을 변경하지 않는다", ({ options }) => {
    const { result, model } = fixture(options);
    const before = result.current.canonical.liveSceneRef.current;
    act(() => { transform(result.current.host, model.id, { position: [4, 5, 6] }); });
    expect(result.current.canonical.liveSceneRef.current).toBe(before);
    expect(result.current.canonical.customModels).toBe(before.customModels);
    expect(result.current.canonical.canonicalRevision).toBe(before.revision);
  });

  it("렌더 모델의 연속 편집을 실제 400ms 이력으로 기록하고 한 번씩 undo와 redo한다", () => {
    vi.useFakeTimers();
    const { result, model, immediateHistory } = fixture();
    const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 },
      historyCommandTimelineRef: { current: null } };
    resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(result.current.canonical.liveSceneRef.current));
    act(() => {
      transform(result.current.host, model.id, { position: [4, 2, 1] });
      transform(result.current.host, model.id, "scale", 1, 2);
    });
    const rendered = result.current.canonical;
    const onCommit = vi.fn();
    scheduleStudioBg3dSceneHistoryCheckpoint({ refs,
      scene: { primitives: rendered.primitives, customModels: rendered.customModels, document: rendered.sceneBaseDocument },
      isBlocked: () => false, readView: () => null, onCommit });
    act(() => { vi.advanceTimersByTime(399); });
    expect(refs.historyRef.current).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(1); });
    expect(onCommit).toHaveBeenCalledOnce();
    expect(refs.historyRef.current).toHaveLength(2);
    expect(immediateHistory).not.toHaveBeenCalled();

    const undo = stepStudioBg3dCommandHistory(refs, "undo");
    if (!undo) throw new Error("변환 실행 취소 이력이 없습니다.");
    act(() => { result.current.canonical.replaceCanonicalDocumentState(undo.state); });
    expect(result.current.canonical.customModels[0]).toMatchObject({ id: model.id, position: [0, 0, 0], scale: [1, 1, 1] });
    expect(result.current.canonical.canonicalRevision).toBe(rendered.canonicalRevision + 1);
    expect(refs.historyCommandTimelineRef.current?.canUndo).toBe(false);

    const redo = stepStudioBg3dCommandHistory(refs, "redo");
    if (!redo) throw new Error("변환 다시 실행 이력이 없습니다.");
    act(() => { result.current.canonical.replaceCanonicalDocumentState(redo.state); });
    expect(result.current.canonical.customModels[0]).toMatchObject({ id: model.id, position: [4, 2, 1], scale: [1, 2, 1] });
    expect(result.current.canonical.customModels).toBe(result.current.canonical.liveSceneRef.current.customModels);
    expect(result.current.canonical.canonicalRevision).toBe(rendered.canonicalRevision + 2);
    expect(refs.historyCommandTimelineRef.current?.canRedo).toBe(false);
  });
});
