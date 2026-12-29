import { Box3, Euler, Group, Matrix4, Quaternion, SkinnedMesh, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { describe, expect, it, vi } from "vitest";

import { createStudioBg3dImplicitMaterialDefinition } from "../contracts/studio-bg3d-material-editing";
import { computeAutoFitScale, createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import { withStudioGeneric3dWorkflowMetadata } from "./studio-bg3d-model-runtime-admission";
import { stageImportScene } from "./studio-bg3d-selected-model-replacement";
import { applyStageActingPose, stageMirrorPosePatch } from "./studio-stage-character-controls";
import { buildStageActingHandOverrides } from "./studio-stage-acting-hand";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { STAGE_POINTING_HAND, STUDIO_STAGE_HAND_POSE_PRESETS } from "./studio-stage-proportion-ik-rig";
import { resolveStageCast } from "./studio-stage-dialogue-pair";
import { appendStageDialogueSequence } from "./studio-stage-dialogue-sequence";
import { planStageRecast } from "./studio-stage-recast";
import { captureStageRecast } from "./studio-stage-recast-target";
import { applyBgCustomModelPoseUpdate, planBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dGlbAttachment, normalizeStudioBg3dPoseLayer,
  parseStudioBg3dSceneDocument, STUDIO_BG3D_GLB_MIME,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { commitStudioBg3dModelImport, commitWithStageModelBindings, planImportedStageGrip } from "./studio-bg3d-stage-import";
import { calculateStudioBg3dThreeReparentTransform } from "./studio-bg3d-three-hierarchy";
import { commitStageHandProp, planStageHandProp, planStageGripRelease, planStagePoseWithProps, type StageHandPropRequest } from "./studio-stage-hand-prop";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { readStageGripRig } from "./studio-stage-grip-rig";
import { buildStagePropGripJointOverrides, STUDIO_STAGE_PROP_GRIP_PRESETS } from "./studio-stage-continuity";
import { stageFreeArmPreset } from "./studio-stage-grip-occupancy";
import { STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

const phone = "meshy-prop-handheld-smartphone", cup = "meshy-prop-iced-coffee-cup";
const bouquet = "webtoon-peony-bouquet";

// Node에서는 텍스처만 비워 두고 실제 좌표·바인드 행렬과 런타임의 2m 정규화를 재현한다.
async function asset(source: { assetUrl: string; sha256: string } | string, id: string) {
  const entry = typeof source === "string" ? STUDIO_STAGE_VERIFIED_PROP_PACK.find(e => e.id === source) : source;
  if (!entry) throw new Error("손에 들 소품을 찾지 못했어요.");
  const { root, byteLength } = await loadStageMesh(entry.assetUrl);
  const size = new Box3().setFromObject(root, true).getSize(new Vector3());
  const normalizationScale = computeAutoFitScale(size.toArray());
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const contentHash = `sha256:${entry.sha256}` as const;
  const model = createBgCustomModelInstance(id, 0);
  model.scale.fill(1 / normalizationScale);
  const attachment = normalizeStudioBg3dGlbAttachment({
    id: "attachment-" + id, name: id + ".glb", source: "local-library", byteSize: byteLength, hash: contentHash,
    mime: STUDIO_BG3D_GLB_MIME, rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!attachment) throw new Error("소품 첨부를 만들 수 없어요.");
  return { model, attachment, root, record: { id, contentHash, byteSize: byteLength }, normalizationScale, runtimeVariant: studioBg3dModelRuntimeVariant("webgl") };
}

async function setup(assetId: string, profile: "desktop" | "mobile") {
  const actor = await asset(webtoonStageModel(profile === "desktop" ? "hajun" : "miryeo", profile), "actor");
  const prop = await asset(assetId, "item");
  actor.model.position = [2.1, 0.45, -1.4];
  actor.model.rotation = [0, 0.83, 0];
  prop.model.position = [1.2, 0.85, -1.9];
  if (assetId === phone || assetId === bouquet) prop.model.scale.fill(1);
  const original = { customModels: [actor.model, prop.model], primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const commit = vi.fn<StudioBg3dEditorHostBag["commitImmediateHistoryTransition"]>(
    (primitives, customModels, document, before, options) => {
      if (!before) throw new Error("장면 변경 이전 상태가 필요해요.");
      commitStudioBg3dHistoryTransition(refs, {
        before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }), commandId: options?.commandId,
      });
    });
  const cache = new Map([actor, prop].map(item => [studioBg3dModelCacheKey(item.model.modelId, "webgl"), item]));
  const physicsRuntimeSourceRef = { current: original };
  const host = {
    blocked: false, physicsRuntimeSourceRef, modelRootCacheRef: { current: cache }, commitImmediateHistoryTransition: commit,
    replaceCanonicalDocumentState: vi.fn(({ customModels }: { customModels: BgCustomModelInstance[] }) => {
      physicsRuntimeSourceRef.current = { ...original, customModels };
    }),
  };
  const request: StageHandPropRequest = {
    actorId: actor.model.id, actorModelId: actor.model.modelId, propId: prop.model.id, propModelId: prop.model.modelId, assetId, hand: "left",
  };
  return { actor, prop, original, refs, host, request };
}

function inspect(root: Object3D, actor: BgCustomModelInstance, attached: BgCustomModelInstance, hand: string, assetId: string) {
  expect(attached.parentId).toBe(actor.id);
  expect(attached.handGrip?.side).toBe(hand);
  const prop = calculateStudioBg3dThreeReparentTransform([actor, attached], attached.id, null);
  if (!prop) throw new Error("손 소품의 공간 좌표가 없어요.");
  const copy = clone(root), group = new Group();
  group.rotation.set(...actor.rotation);
  group.position.fromArray(actor.position);
  group.scale.fromArray(actor.scale);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(actor.pose);
  group.add(copy);
  group.updateMatrixWorld(true);
  const meshes: SkinnedMesh[] = [];
  copy.traverse(node => { if (node instanceof SkinnedMesh) meshes.push(node); });
  const [mesh] = meshes;
  const rotation = new Quaternion().setFromEuler(new Euler(...prop.rotation));
  const local = new Matrix4().makeRotationFromQuaternion(rotation).setPosition(...prop.position).invert();
  if (assetId === phone) {
    const front = new Vector3(0, 0, 1).applyQuaternion(rotation);
    const body = new Vector3(...actor.position).sub(new Vector3(...prop.position)).setY(0).normalize();
    expect(front.dot(body)).toBeGreaterThan(0.48);
    expect(front.y).toBeGreaterThan(0.3);
  } else if (assetId === bouquet) {
    const facing = rotation.clone().premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -actor.rotation[1]));
    const axis = new Vector3(0, 1, 0).applyQuaternion(facing);
    expect(axis.y).toBeGreaterThan(0.9);
    expect(axis.z).toBeGreaterThan(0.1);
    expect(axis.x * (hand === "left" ? 1 : -1)).toBeGreaterThan(0);
    expect(new Vector3(0, 0, 1).applyQuaternion(facing).z).toBeGreaterThan(0.9);
  } else {
    expect(new Vector3(0, 1, 0).applyQuaternion(rotation).y).toBeCloseTo(1);
  }
  const prefix = hand === "left" ? "LeftHand" : "RightHand";
  const names = mesh.skeleton.bones.map(b => b.name.split(prefix)[1]);
  const indices = mesh.geometry.getAttribute("skinIndex"), weights = mesh.geometry.getAttribute("skinWeight");
  const v = new Vector3(), contacts = new Set<string>();
  for (let i = 0; i < indices.count; i++) {
    let strongest = 0, digit: string | undefined;
    for (let j = 0; j < 4; j++) {
      const value = weights.getComponent(i, j);
      if (value <= strongest) continue;
      strongest = value;
      digit = names[indices.getComponent(i, j)]?.replace(/\d/u, "");
    }
    if (!digit) continue;
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(local);
    if (assetId === bouquet ? v.y < 0.035 || v.y > 0.14 : v.y < 0 || v.y > (assetId === phone ? 0.155 : 0.13)) continue;
    const distance = assetId === phone ? Math.max(Math.abs(v.x) - 0.036, Math.abs(v.z) - 0.004)
      : Math.hypot(v.x, v.z) - (assetId === bouquet ? 0.03 : 0.031 + 0.098 * v.y);
    if (Math.abs(distance) < 0.008) contacts.add(digit);
  }
  expect(contacts.has("Thumb")).toBe(true);
  expect(contacts.size).toBeGreaterThanOrEqual(4);
}

describe("한 손으로 소품 들기", () => {
  it.each(["left", "right"] as const)("%s 손의 소품이 잠기거나 숨겨져도 반대쪽 팔과 손가락을 조절한다", async side => {
    const { actor, host, request } = await setup(phone, side === "left" ? "desktop" : "mobile");
    const { joints } = createStudioBg3dThreePoseController(actor.root);
    const free = stageHandRig(joints, side === "left" ? "right" : "left", true);
    const wrist = joints.find(j => j.name.endsWith(side === "left" ? "LeftHand" : "RightHand"));
    const spine = joints.find(j => j.name.endsWith("Spine"));
    const typing = STUDIO_STAGE_PROP_GRIP_PRESETS.find(p => p.id === "grip-both-desk-laptop");
    if (!free || !wrist || !spine || !typing) throw new Error("타이핑에 필요한 관절과 동작이 없습니다.");
    expect(commitStageHandProp(host, { ...request, hand: side })).toBe(true);
    const scene = host.physicsRuntimeSourceRef.current;
    const [person, prop] = scene.customModels;
    if (!person.pose) throw new Error("휴대폰을 쥔 자세가 필요합니다.");
    const fingers = free.pose({ curl01: 0.75, spread01: 0.65, thumbOpposition01: 0.9 });
    const arm = buildStagePropGripJointOverrides(joints, stageFreeArmPreset(typing, { [side]: prop }).preset);
    expect(arm).toHaveLength(3);
    const visible = new Set([person.id, prop.id]);
    const states = [
      [prop, visible], [{ ...prop, locked: true }, visible], [{ ...prop, visible: false }, visible], [{ ...prop }, new Set([person.id])],
    ] as const;
    for (const patch of [fingers, arm]) for (const [fixed, effectivelyVisibleLayerIds] of states) {
      const ctx = { ...host, effectivelyVisibleLayerIds };
      host.physicsRuntimeSourceRef.current = { ...scene, customModels: [person, fixed] };
      const edit = (update: Parameters<typeof planBgCustomModelPoseUpdate>[2]) =>
        planStagePoseWithProps(ctx, person.id, models => planBgCustomModelPoseUpdate(models, person.id, update));
      const dragging = fixed === prop;
      const plan = edit(current => ({ ...(dragging ? current : {}), joints: [...current.joints, ...patch] }));
      if (!plan) throw new Error("소품이 없는 팔과 손가락을 바꿀 수 없습니다.");
      const [next, item] = plan.customModels;
      expect(item).toBe(fixed);
      expect(next).toEqual(applyBgCustomModelPoseUpdate(person, { joints: [...person.pose.joints, ...patch] }));
      if (dragging) { expect(plan.command).toBeNull(); continue; }
      if (patch === fingers) inspect(actor.root, next, item, side, phone);
      expect(edit(null)).toBeNull();
      expect(edit(current => ({ ...current, weight: 0.5 }))).toBeNull();
      expect(edit(current => ({ joints: [...current.joints, { ...arm[0], jointKey: spine.key }] }))).toBeNull();
      expect(edit(current => ({ joints: [...current.joints.filter(j => j.jointKey !== wrist.key), ...fingers] }))).toBeNull();
      expect(planStageGripRelease(ctx, prop.id)).toBeNull();
      expect(planStagePoseWithProps(ctx, person.id, () => ({
        command: null, customModels: [{ ...next, position: [0, 1, 2] }, item],
      }))).toBeNull();
      host.physicsRuntimeSourceRef.current = { ...scene, customModels: [next, prop] };
      const released = planStageGripRelease(host, prop.id);
      expect(released?.[0].pose).toEqual(applyBgCustomModelPoseUpdate(actor.model, { joints: patch }).pose);
    }
  });

  it("시선만 바꾸면 저장한 꽃다발 각도와 양손 소품을 다시 맞추지 않고 한 번에 되돌린다", async () => {
    const { ctx, refs, actor, current } = await recastFixture("mobile", true, false, bouquet);
    const [, person, flowers, drink] = current.customModels;
    const rig = readStageGripRig(actor.root);
    if (!rig || !person.pose) throw new Error("양손을 쥔 자세가 필요합니다.");
    const gaze = rig.controller.joints.filter(j => j.name.endsWith("Neck") || j.name.endsWith("Head"))
      .map(j => ({ jointKey: j.key, rotationOffset: [0, Math.sin(0.1), 0, Math.cos(0.1)] as const }));
    expect(gaze).toHaveLength(2);
    const [x, y, z] = flowers.position, [a, b, c] = flowers.rotation;
    const saved: BgCustomModelInstance = { ...flowers, position: [x, y + 0.009, z], rotation: [a, b + 0.35, c] };
    current.customModels[2] = saved;
    const before = createStudioBg3dHistorySnapshot(current);
    resetStudioBg3dCommandHistory(refs, before);
    const fit = vi.spyOn(rig.copy, "updateMatrixWorld");
    const plan = planStagePoseWithProps(ctx, person.id, models => planBgCustomModelPoseUpdate(models, person.id,
      pose => ({ joints: [...pose.joints, ...gaze] })));
    expect(fit).not.toHaveBeenCalled();
    fit.mockRestore();
    if (!plan?.command) throw new Error("시선 변경 이력이 없습니다.");
    expect(plan.customModels[1].pose?.joints).toEqual([...person.pose.joints, ...gaze]);
    expect(plan.customModels[2]).toBe(saved);
    expect(plan.customModels[3]).toBe(drink);
    ctx.commitImmediateHistoryTransition(current.primitives, plan.customModels, current.document, before, plan.command);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(current.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(plan.customModels);
  });

  it.each([phone, cup, bouquet])("%s를 양손 각각에 맞추고 한 번에 취소·재실행하고 원고를 다시 연다", async assetId => {
    for (const profile of ["desktop", "mobile"] as const) {
      const { actor, prop, original, host, request, refs } = await setup(assetId, profile);
      for (const hand of ["left", "right"] as const) {
        const other = hand === "left" ? "RightHand" : "LeftHand";
        const joint = createStudioBg3dThreePoseController(actor.root).joints.find(j => j.name.endsWith(other + "Index1"));
        if (!joint) throw new Error("반대 손의 검지가 필요해요.");
        const untouched = { jointKey: joint.key, rotationOffset: [0, 0, Math.sin(0.2), Math.cos(0.2)] as const };
        actor.model.pose = { enabled: true, weight: 1, joints: [untouched] };
        resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(original));
        host.physicsRuntimeSourceRef.current = original;
        host.commitImmediateHistoryTransition.mockClear();
        host.replaceCanonicalDocumentState.mockClear();
        const command = { ...request, hand };
        expect(commitStageHandProp(host, command)).toBe(true);
        const models = host.physicsRuntimeSourceRef.current.customModels;
        expect(models[0].pose?.joints).toContainEqual(untouched);
        expect(models[0].pose?.joints).toHaveLength(19);
        expect(models[0].position).toEqual(actor.model.position);
        expect(models[0].rotation).toEqual(actor.model.rotation);
        expect(models[1].scale[0] * models[0].scale[0] * prop.normalizationScale).toBeCloseTo(1);
        expect(commitStageHandProp(host, command)).toBe(true);
        expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
        expect(host.replaceCanonicalDocumentState).toHaveBeenCalledOnce();
        expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(original.customModels);
        expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(models);
        const stored = adaptStudioBg3dRuntimeToDocument({
          baseDocument: original.document, customModels: models, primitives: [],
          attachmentByStorageModelId: new Map([actor, prop].map(item => [item.model.modelId, item.attachment])),
        });
        expect(stored.diagnostics).toEqual([]);
        const document = parseStudioBg3dSceneDocument(stored.serialized);
        if (!document) throw new Error("저장한 원고를 확인할 수 없어요.");
        expect(document.camera).toEqual(original.document.camera);
        const reopened = hydrateStudioBg3dDocumentToRuntime({
          document, storageModelIdByAttachmentId: new Map([actor, prop].map(item => [item.attachment.id, "other-" + item.model.modelId])),
        });
        expect(reopened.customModels).toHaveLength(2);
        inspect(actor.root, reopened.customModels[0], reopened.customModels[1], hand, assetId);
      }
    }
  });

  it.each([phone, cup, bouquet])("처음 추가하는 %s, 팔과 손가락을 한꺼번에 취소하며 인물 선택을 유지한다", async assetId => {
    const { actor, prop, original, refs, host, request } = await setup(assetId, "desktop");
    const scene = { ...original, customModels: [actor.model] };
    host.physicsRuntimeSourceRef.current = scene;
    resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(scene));
    const placements = [prop.model];
    const target = { actorId: request.actorId, actorModelId: request.actorModelId, hand: request.hand, assetId };
    const requested = [{ gripTarget: target }];
    expect(() => planImportedStageGrip(host, requested, placements, false)).toThrow();
    expect(() => planImportedStageGrip(host, requested, [...placements, ...placements], true)).toThrow();
    expect(() => planImportedStageGrip(host, [{ gripTarget: { ...target, actorModelId: "different" } }], placements, true)).toThrow();
    expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    const pair = planImportedStageGrip(host, requested, placements, true);
    const setSelectedIds = vi.fn();
    const replaceCanonicalDocumentState = vi.fn();
    commitStudioBg3dModelImport({
      commitImmediateHistoryTransition: host.commitImmediateHistoryTransition,
      replaceCanonicalDocumentState, setSelectedIds, setRefTick: vi.fn(),
    }, scene, placements, undefined, undefined, pair);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(setSelectedIds).toHaveBeenCalledWith(new Set([actor.model.id]));
    expect(replaceCanonicalDocumentState).toHaveBeenCalledWith({ customModels: pair });
    const undo = stepStudioBg3dCommandHistory(refs, "undo");
    expect(undo?.state.customModels).toEqual(scene.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(pair);
    if (!pair) throw new Error("소품을 든 팔이 없어요.");
    inspect(actor.root, pair[0], pair[1], "left", assetId);
  });

  it.each([phone, bouquet])("%s를 옮기고 분리하면 빈 팔의 원래 자세와 소품의 월드 위치를 보존한다", async assetId => {
    const { actor, host, request } = await setup(assetId, "mobile");
    const key = createStudioBg3dThreePoseController(actor.root).joints.find(j => j.name.endsWith("LeftHandRing2"))?.key;
    if (!key) throw new Error("왼손 약지를 찾을 수 없어요.");
    const before = { jointKey: key, rotationOffset: [0, 0, Math.sin(0.16), Math.cos(0.16)] as const };
    actor.model.pose = { enabled: true, weight: 1, joints: [before] };
    expect(commitStageHandProp(host, request)).toBe(true);
    const [posed, held] = host.physicsRuntimeSourceRef.current.customModels;
    expect(held.handGrip).toEqual({ side: "left", before: [before] });
    const moved = { ...posed, position: [0.5, 0, 0], rotation: [0, 0, 0] } satisfies BgCustomModelInstance;
    host.physicsRuntimeSourceRef.current.customModels = [moved, held];
    inspect(actor.root, moved, held, "left", assetId);
    const right = { ...request, hand: "right" } as const;
    expect(commitStageHandProp(host, right)).toBe(true);
    const [switched, heldRight] = host.physicsRuntimeSourceRef.current.customModels;
    expect(switched.pose?.joints).toContainEqual(before);
    inspect(actor.root, switched, heldRight, "right", assetId);
    const world = calculateStudioBg3dThreeReparentTransform([switched, heldRight], heldRight.id, null);
    expect(commitStageHandProp(host, { ...request, release: true })).toBe(false);
    expect(commitStageHandProp(host, { ...right, release: true })).toBe(true);
    const [empty, free] = host.physicsRuntimeSourceRef.current.customModels;
    expect(empty.pose).toEqual(actor.model.pose);
    expect(free).toMatchObject({ ...world, parentId: null });
    expect(free.handGrip).toBeUndefined();
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledTimes(3);
  });

  it("한 손에 겹쳐 쥐지 않으며 두 손에는 서로 다른 소품을 들 수 있다", async () => {
    const { actor, host, request } = await setup(phone, "desktop");
    expect(commitStageHandProp(host, request)).toBe(true);
    const coffee = await asset(cup, "coffee");
    host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(coffee.model.modelId, "webgl"), coffee);
    const next = { ...request, propId: coffee.model.id, propModelId: coffee.model.modelId, assetId: cup };
    expect(planStageHandProp(host, next, coffee.model)).toBeNull();
    const plan = planStageHandProp(host, { ...next, hand: "right" }, coffee.model);
    if (!plan) throw new Error("오른손의 커피가 빠졌어요.");
    const left = host.physicsRuntimeSourceRef.current.customModels[1];
    inspect(actor.root, plan[0], left, "left", phone);
    inspect(actor.root, plan[0], plan[1], "right", cup);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(host.physicsRuntimeSourceRef.current.customModels).toHaveLength(2);
  });

  it.each(["left", "right"] as const)("%s 손에 든 휴대폰을 유지하고 지목과 손가락을 한 번에 되돌린다", async hand => {
    const { actor, host, request, refs } = await setup(phone, "desktop");
    const { joints } = createStudioBg3dThreePoseController(actor.root);
    const point = STUDIO_STAGE_ACTING_POSE_PRESETS.find(preset => preset.id === "dramatic-point");
    const right = stageHandRig(joints, "right");
    if (!right || !point) throw new Error("지목할 수 있는 오른손이 필요합니다.");
    actor.model.pose = applyBgCustomModelPoseUpdate(actor.model, {
      joints: buildStageActingHandOverrides(joints, "relaxed-stand"),
    }).pose;
    expect(commitStageHandProp(host, { ...request, hand })).toBe(true);
    const before = host.physicsRuntimeSourceRef.current;
    resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(before));
    host.commitImmediateHistoryTransition.mockClear();
    const changed = applyStageActingPose({
      selectedCustomModel: before.customModels[0], selectedModelJoints: joints, customModels: before.customModels,
      modelLibrary: [actor.record],
      updateCustomModelPose(id, update) {
        const plan = planStagePoseWithProps(host, id, models => planBgCustomModelPoseUpdate(models, id, update));
        if (!plan?.command) throw new Error("지목과 소품을 함께 적용하지 못했습니다.");
        host.commitImmediateHistoryTransition(before.primitives, plan.customModels, before.document,
          createStudioBg3dHistorySnapshot(before), plan.command);
        host.replaceCanonicalDocumentState({ customModels: plan.customModels });
      },
    }, actor.model.id, point, buildStagePoseJointOverrides(joints, point));
    expect(changed).toBe(true);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    const after = host.physicsRuntimeSourceRef.current.customModels;
    inspect(actor.root, after[0], after[1], hand, phone);
    const released = planStageGripRelease(host, after[1].id);
    expect(readStageHand(right, released?.[0].pose?.joints ?? []).values)
      .toEqual(hand === "left" ? STAGE_POINTING_HAND : STUDIO_STAGE_HAND_POSE_PRESETS[0].spec);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(before.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(after);
  });

  it.each([phone, bouquet])("%s와 컵을 든 채 포즈를 바꾼 뒤 손을 펴면 새 자세의 팔로 돌아간다", async assetId => {
    const { actor, host, request } = await setup(assetId, "mobile");
    expect(commitStageHandProp(host, request)).toBe(true);
    const coffee = await asset(cup, "coffee");
    host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(coffee.model.modelId, "webgl"), coffee);
    const pair = planStageHandProp(host, {
      ...request, propId: coffee.model.id, propModelId: coffee.model.modelId, assetId: cup, hand: "right",
    }, coffee.model);
    if (!pair) throw new Error("두 번째 소품을 놓지 못했어요.");
    const previous = [pair[0], host.physicsRuntimeSourceRef.current.customModels[1], pair[1]];
    host.physicsRuntimeSourceRef.current.customModels = previous;
    const rig = createStudioBg3dThreePoseController(actor.root);
    const angle = (name: string, value: number) => {
      const joint = rig.joints.find(j => j.name.endsWith(name));
      if (!joint) throw new Error(name);
      return { jointKey: joint.key, rotationOffset: [0, Math.sin(value / 2), 0, Math.cos(value / 2)] as const };
    };
    const patches = [angle("Spine", 0.19), angle("LeftHand", 0.3), angle("RightHand", -0.15)];
    const pose = (models: readonly BgCustomModelInstance[]) => planBgCustomModelPoseUpdate(models, actor.model.id, current => {
      expect(current.joints).toHaveLength(0);
      return { joints: patches };
    });
    const result = planStagePoseWithProps(host, actor.model.id, pose);
    if (!result) throw new Error("두 손을 함께 맞출 수 없어요.");
    expect(result.command?.commandId).toBe("studio.bg3d.model.pose");
    const [person, leftProp, drink] = result.customModels;
    expect(leftProp.position).not.toEqual(previous[1].position);
    expect(person.pose?.joints).toContainEqual(patches[0]);
    expect(leftProp.handGrip?.before).toEqual([patches[1]]);
    expect(drink.handGrip?.before).toEqual([patches[2]]);
    inspect(actor.root, person, leftProp, "left", assetId);
    inspect(actor.root, person, drink, "right", cup);
    expect(host.physicsRuntimeSourceRef.current.customModels).toBe(previous);
    host.physicsRuntimeSourceRef.current.customModels = [person, leftProp, { ...drink, locked: true }];
    expect(planStagePoseWithProps(host, actor.model.id, () => null)).toBeNull();
    const released = planStageGripRelease(host, leftProp.id);
    expect(released?.[0].pose?.joints).toContainEqual(patches[1]);
    expect(released?.[0].pose?.joints).not.toContainEqual(patches[2]);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
  });

  it("두 손에 소품을 들고 몸을 반전한 다음 놓으면 손가락은 원래 모양으로 돌아간다", async () => {
    const { ctx, current, actor } = await recastFixture("mobile", true);
    const joints = createStudioBg3dThreePoseController(actor.root).joints;
    const spine = joints.find(item => item.name.endsWith("Spine"));
    if (!spine) throw new Error("상체가 없습니다.");
    const lean = { jointKey: spine.key, rotationOffset: [0, Math.sin(0.08), 0, Math.cos(0.08)] as const };
    const original = current.customModels[1];
    if (!original.pose) throw new Error("두 손의 관절이 없습니다.");
    current.customModels[1] = { ...original, pose: { ...original.pose, joints: [...original.pose.joints, lean] } };
    const plan = planStagePoseWithProps(ctx, original.id, models =>
      planBgCustomModelPoseUpdate(models, original.id, stageMirrorPosePatch(joints)));
    if (!plan) throw new Error("반전 후 양손을 다시 맞추지 못했습니다.");
    current.customModels = plan.customModels;
    for (const index of [2, 3]) {
      const prop = current.customModels[index];
      expect(prop.handGrip?.before ?? []).toEqual([]);
      const released = planStageGripRelease(ctx, prop.id);
      if (!released) throw new Error("반전 뒤 소품을 놓지 못했습니다.");
      current.customModels[1] = released[0];
      current.customModels[index] = released[1];
    }
    const after = current.customModels[1].pose?.joints;
    expect(after).toHaveLength(1);
    expect(after?.[0].jointKey).toBe(lean.jointKey);
    if (!spine.restWorldRotation || !after?.[0]) throw new Error("상체의 기준축과 반전한 자세가 필요합니다.");
    const basis = new Quaternion(...spine.restWorldRotation);
    const world = (offset: readonly [number, number, number, number]) =>
      basis.clone().multiply(new Quaternion(...offset)).multiply(basis.clone().invert()).normalize();
    const { x, y, z, w } = world(lean.rotationOffset);
    expect(world(after[0].rotationOffset).angleTo(new Quaternion(x, -y, -z, w))).toBeLessThan(1e-6);
  });

  it("몸을 기울이고 다른 물체를 연결해도 손을 펴고 자세 가중치와 소품의 위치를 유지한다", async () => {
    const { actor, host, request } = await setup(cup, "desktop");
    const head = createStudioBg3dThreePoseController(actor.root).joints.find(j => j.name.endsWith("Head"));
    if (!head) throw new Error("머리 관절을 찾을 수 없어요.");
    const look = { jointKey: head.key, rotationOffset: [0, Math.sin(0.1), 0, Math.cos(0.1)] as const };
    actor.model.pose = { enabled: true, weight: 1, joints: [look] };
    expect(commitStageHandProp(host, request)).toBe(true);
    const [person, held] = host.physicsRuntimeSourceRef.current.customModels;
    if (!person.pose) throw new Error("포즈가 없어요.");
    const turned: BgCustomModelInstance = {
      ...person, rotation: [0.04, 0.5, -0.17], pose: { ...person.pose, enabled: false, weight: 0.4 },
    };
    const book = { ...held, id: "book", handGrip: undefined };
    host.physicsRuntimeSourceRef.current.customModels = [turned, held, book];
    const world = calculateStudioBg3dThreeReparentTransform([turned, held], held.id, null);
    expect(planStageGripRelease({ ...host, blocked: true }, held.id)).toBeNull();
    expect(planStageGripRelease(host, held.id, { ...request, propModelId: "stale" })).toBeNull();
    expect(commitStageHandProp(host, { ...request, release: true })).toBe(true);
    const [empty, free, child] = host.physicsRuntimeSourceRef.current.customModels;
    expect(empty.pose).toEqual({ enabled: false, weight: 0.4, joints: [look] });
    expect(free).toMatchObject({ ...world, parentId: null });
    expect(free.handGrip).toBeUndefined();
    expect(child).toBe(book);
  });

  it("대상이 바뀌거나 잠기거나 손가락을 쓸 수 없으면 원고와 이력을 그대로 둔다", async () => {
    const { actor, prop, original, host, request } = await setup(cup, "mobile");
    expect(commitStageHandProp({ ...host, blocked: true }, request)).toBe(false);
    expect(commitStageHandProp({ ...host, readyCloneIds: new Set([actor.model.id]) }, request)).toBe(false);
    expect(commitStageHandProp({ ...host, failedCloneIds: new Set([actor.model.id]) }, request)).toBe(false);
    expect(commitStageHandProp({ ...host, backend: "webgpu" }, request)).toBe(false);
    expect(commitStageHandProp(host, { ...request, assetId: phone })).toBe(false);
    expect(commitStageHandProp(host, { ...request, assetId: bouquet })).toBe(false);
    expect(commitStageHandProp(host, { ...request, propModelId: "changed" })).toBe(false);
    for (const patch of [{ locked: true }, { visible: false }, { parentId: actor.model.id }, { linkedSourceId: actor.model.id }]) {
      host.physicsRuntimeSourceRef.current = { ...original, customModels: [actor.model, { ...prop.model, ...patch }] };
      expect(commitStageHandProp(host, request)).toBe(false);
    }
    host.physicsRuntimeSourceRef.current = original;
    actor.root.clear();
    expect(commitStageHandProp(host, request)).toBe(false);
    expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  });
});

const adjustedHand = { curl01: 0.72, spread01: 0.37, thumbOpposition01: 0.54, keepIndexExtended: true };

async function recastFixture(profile: "desktop" | "mobile", withGrips: boolean, dialogue = false, leftAsset = phone) {
  const { host, refs, actor, prop, request } = await setup(leftAsset, profile);
  const coffee = await asset(cup, "drink");
  const entry = webtoonStageModel(profile === "desktop" ? "miryeo" : "hajun", profile);
  const incoming = await asset(entry, "replacement");
  const all = [actor, prop, coffee, incoming];
  const classification = (item: typeof actor) => item === actor || item === incoming ? "character" as const : "prop" as const;
  const genericModelClassifications = new Map(all.map(item => [item.record.id, classification(item)]));
  const files = new Map(all.map(item => [item.record.id, withStudioGeneric3dWorkflowMetadata(item.attachment,
    { sourceFormat: "glb", classification: classification(item) })]));
  const storageIds = new Map(all.map(item => [item.attachment.id, item.record.id]));
  const currentFiles = new Map(files), currentIds = new Map(storageIds);
  currentFiles.delete(incoming.record.id);
  currentIds.delete(incoming.attachment.id);
  for (const item of [incoming, coffee]) host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(item.record.id, "webgl"), item);
  const { current } = host.physicsRuntimeSourceRef;
  const twin = { ...actor.model, id: "other-person", position: [3, 0, 0] as [number, number, number] };
  actor.model.name = "화자";
  if (leftAsset === bouquet) {
    const hand = stageHandRig(createStudioBg3dThreePoseController(actor.root).joints, "left");
    if (!hand) throw new Error("왼손을 조절할 수 없어요.");
    const joints = hand.pose(adjustedHand).map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
    const pose = normalizeStudioBg3dPoseLayer({ enabled: true, weight: 1, joints });
    if (!pose || !pose.joints.length) throw new Error("꽃다발을 쥐기 전 손 모양이 없습니다.");
    actor.model.pose = pose;
  }
  current.customModels = [twin, actor.model, prop.model];
  if (withGrips) {
    const left = planStageHandProp(host, request);
    if (!left) throw new Error("왼손에 소품을 들 수 없어요.");
    current.customModels = [twin, ...left];
    const right = planStageHandProp(host, {
      ...request, propId: coffee.model.id, propModelId: coffee.model.modelId, assetId: cup, hand: "right",
    }, coffee.model);
    if (!right) throw new Error("커피를 들 수 없어요.");
    current.customModels = [twin, right[0], left[1], right[1]];
  }
  current.document = adaptStudioBg3dRuntimeToDocument({
    primitives: [], customModels: current.customModels, baseDocument: current.document, attachmentByStorageModelId: currentFiles,
  }).document;
  const ctx = {
    ...host, genericModelClassifications,
    attachmentByStorageModelIdRef: { current: currentFiles }, storageModelIdByAttachmentIdRef: { current: currentIds },
    captureInFlightRef: { current: false }, sceneRestoreAbortRef: { current: null },
    destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() },
    selectedIdsRef: { current: new Set([actor.model.id]) }, beginStageImport: () => null,
  };
  if (dialogue) {
    const { actors } = resolveStageCast({ ...ctx, customModels: current.customModels });
    const first = actors.find(item => item.model?.id === actor.model.id), second = actors.find(item => item.model?.id === twin.id);
    if (!first || !second) throw new Error("대화 배역이 없습니다.");
    const { camera } = current.document;
    const saved = appendStageDialogueSequence(current.document, {
      cameras: [camera, camera, camera], actorKeys: profile === "desktop" ? [first.key, second.key] : [second.key, first.key],
      firstOnLeft: true, labels: ["함께", "화자", "친구"],
    });
    if (!saved) throw new Error("대화 구도를 저장할 수 없습니다.");
    current.document = saved;
  }
  const spec = { entry, replaceActorId: actor.model.id };
  const replacement = captureStageRecast(ctx, spec);
  if (!replacement) throw new Error("교체 대상을 읽을 수 없어요.");
  const budget = () => stageImportScene(ctx, replacement, [{ classification: "character", poseId: "relaxed-stand" }]);
  const plan = () => planStageRecast(ctx, replacement, [incoming.model], files, storageIds);
  return { ctx, refs, spec, plan, budget, replacement, current, incoming, actor, files, storageIds, coffee };
}

describe("웹툰 배역 교체와 손에 든 소품", () => {
  const cases = (["desktop", "mobile"] as const).flatMap(profile => [phone, bouquet].map(leftAsset => ({ profile, leftAsset })));
  it.each(cases)("$profile에서 $leftAsset 및 컵을 새 골격에 맞춰 한 번에 교체한다", async ({ profile, leftAsset }) => {
    const { ctx, refs, budget, plan, current, incoming, actor, storageIds, files } = await recastFixture(profile, true, true, leftAsset);
    const prior = createStudioBg3dHistorySnapshot(current);
    resetStudioBg3dCommandHistory(refs, prior);
    const interim = budget();
    expect(interim.customModels.map(model => model.id)).toEqual(current.customModels.filter(model => model.id !== actor.model.id).map(model => model.id));
    const next = plan();
    if (!next) throw new Error("교체 결과가 없습니다.");
    const setSelectedIds = vi.fn(), replaceCanonicalDocumentState = vi.fn();
    commitStudioBg3dModelImport({
      commitImmediateHistoryTransition: ctx.commitImmediateHistoryTransition, replaceCanonicalDocumentState, setSelectedIds, setRefTick: vi.fn(),
    }, interim, [incoming.model], undefined, current, undefined, next);
    expect(current.customModels).toEqual(prior.customModels);
    expect(ctx.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(replaceCanonicalDocumentState).toHaveBeenCalledWith({ document: next.document, customModels: next.customModels });
    expect(setSelectedIds).toHaveBeenCalledWith(new Set([actor.model.id]));
    expect(next.customModels.map(model => model.id)).toEqual(current.customModels.map(model => model.id));
    expect(next.customModels[0]).toBe(current.customModels[0]);
    expect(next.customModels[1]).toMatchObject({ name: "화자", modelId: incoming.record.id, rotation: actor.model.rotation });
    const reverted = stepStudioBg3dCommandHistory(refs, "undo");
    expect(reverted?.state.customModels).toEqual(prior.customModels);
    expect(reverted?.state.document).toEqual(prior.document);
    const redone = stepStudioBg3dCommandHistory(refs, "redo");
    expect(redone?.state.customModels).toEqual(next.customModels);
    expect(redone?.state.document).toEqual(next.document);
    const slot = profile === "desktop" ? 0 : 1;
    expect(next.document.shots).toHaveLength(3);
    for (const [index, shot] of (next.document.shots ?? []).entries()) {
      const original = prior.document.shots?.[index];
      if (!original?.dialogue || !shot.dialogue) throw new Error("대화 구도가 없어졌습니다.");
      const pair = shot.dialogue.actorKeys;
      expect(pair[slot]).not.toBe(original.dialogue.actorKeys[slot]);
      expect(pair[1 - slot]).toBe(original.dialogue.actorKeys[1 - slot]);
      expect(shot).toEqual({ ...original, dialogue: { ...original.dialogue, actorKeys: pair } });
      const restored = resolveStageCast({
        ...ctx, customModels: next.customModels, attachmentByStorageModelIdRef: { current: files },
      }, pair);
      expect(restored.stale).toBe(false);
      expect(restored.slots[slot]?.model?.modelId).toBe(incoming.record.id);
      expect(restored.slots[1 - slot]?.model?.modelId).toBe(actor.model.modelId);
    }
    expect(next.document.camera).toEqual(current.document.camera);
    const reopened = hydrateStudioBg3dDocumentToRuntime({ document: next.document, storageModelIdByAttachmentId: storageIds });
    expect(reopened.diagnostics).toEqual([]);
    expect(reopened.customModels.map(model => model.modelId)).toEqual(next.customModels.map(model => model.modelId));
    const [, cast, left, drink] = reopened.customModels;
    inspect(incoming.root, cast, left, "left", leftAsset);
    inspect(incoming.root, cast, drink, "right", cup);
    if (leftAsset === bouquet) {
      const scene = { ...current, document: next.document, customModels: [...reopened.customModels] };
      const released = planStageGripRelease({ ...ctx, physicsRuntimeSourceRef: { current: scene } }, left.id);
      const hand = stageHandRig(createStudioBg3dThreePoseController(incoming.root).joints, "left");
      if (!released || !hand) throw new Error("배역을 교체한 뒤 꽃다발을 놓을 수 없습니다.");
      expect(readStageHand(hand, released[0].pose?.joints ?? []).values).toEqual(adjustedHand);
      inspect(incoming.root, released[0], drink, "right", cup);
    }
  });

  it("양손 소품과 마지막 표정을 함께 넘기고 검증 전이나 다른 원본이면 한 번도 교체하지 않는다", async () => {
    const { current, actor, incoming, ctx, files, storageIds, spec, refs } = await recastFixture("mobile", true);
    const morph = { enabled: true, weight: 0.75, targets: [{ targetKey: "mesh-0:target-0", weightOffset: 0.85 }] };
    // 직전 표정 조작이 저장 노드에 아직 반영되지 않은 상태다.
    current.customModels[1].morph = morph;
    const replacement = captureStageRecast(ctx, spec);
    if (!replacement) throw new Error("표정이 있는 인물의 교체 대상을 찾지 못했어요.");
    const budget = () => stageImportScene(ctx, replacement, [{ classification: "character", poseId: "relaxed-stand" }]);
    const plan = () => planStageRecast(ctx, replacement, [incoming.model], files, storageIds);
    const prior = createStudioBg3dHistorySnapshot(current);
    resetStudioBg3dCommandHistory(refs, prior);
    expect(budget).toThrow(/배역/u);
    prepareStageFaceOffsets(actor.root, actor.record.contentHash);
    const interim = budget();
    expect(plan).toThrow(/배역/u);
    const cache = ctx.modelRootCacheRef.current;
    const key = studioBg3dModelCacheKey(actor.record.id, "webgl");
    cache.set(key, { ...actor, record: { ...actor.record, byteSize: actor.record.byteSize + 1 } });
    expect(budget).toThrow(/배역/u);
    cache.set(key, actor);
    expect(ctx.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    expect(current.customModels).toEqual(prior.customModels);
    prepareStageFaceOffsets(incoming.root, incoming.record.contentHash);
    const next = plan();
    if (!next) throw new Error("표정이 있는 배역을 바꾸지 못했어요.");
    commitStudioBg3dModelImport({
      commitImmediateHistoryTransition: ctx.commitImmediateHistoryTransition, replaceCanonicalDocumentState: vi.fn(),
      setSelectedIds: vi.fn(), setRefTick: vi.fn(),
    }, interim, [incoming.model], undefined, current, undefined, next);
    expect(ctx.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(prior.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(next.customModels);
    const reopened = hydrateStudioBg3dDocumentToRuntime({ document: next.document, storageModelIdByAttachmentId: storageIds });
    expect(reopened.diagnostics).toEqual([]);
    const [other, cast, left, right] = reopened.customModels;
    expect(other.morph).toBeUndefined();
    expect(cast.morph).toEqual(morph);
    inspect(incoming.root, cast, left, "left", phone);
    inspect(incoming.root, cast, right, "right", cup);
  });

  it("맨손 인물의 이름과 위치, 동일 원본을 사용하는 상대역을 보존한다", async () => {
    const { current, plan, incoming } = await recastFixture("mobile", false);
    const next = plan();
    expect(next?.customModels).toHaveLength(current.customModels.length);
    expect(next?.customModels[1]).toMatchObject({ id: current.customModels[1].id, name: "화자", modelId: incoming.record.id });
    expect(next?.customModels[0]).toBe(current.customModels[0]);
    expect(next?.customModels[2]).toBe(current.customModels[2]);
  });

  it("열어 둔 장면에서 잠금과 숨김을 푼 뒤 바로 바꿔도 현재 묶음과 좌표를 유지한다", async () => {
    const { current, plan, budget, actor, storageIds, incoming, ctx, spec, files } = await recastFixture("mobile", false);
    const id = actor.model.id;
    current.document = {
      ...current.document,
      nodes: current.document.nodes.map(node => node.id === id
        ? { ...node, locked: true, visible: false }
        : { ...node, parentId: id }),
    };
    const componentRef = { id: "duet", name: "친구" };
    current.customModels = current.customModels.map(model => ({ ...model, componentRef }));
    // 실제 교체는 요청 직전의 선택과 조작 상태를 고정한다.
    const selection = captureStageRecast(ctx, spec);
    if (!selection) throw new Error("교체할 인물이 없습니다.");
    expect(budget).toThrow();
    const scene = stageImportScene(ctx, selection, [{ classification: "character", poseId: "relaxed-stand" }]);
    expect(scene.customModels).toHaveLength(2);
    const next = planStageRecast(ctx, selection, [incoming.model], files, storageIds);
    if (!next) throw new Error("교체 결과가 없습니다.");
    const reopened = hydrateStudioBg3dDocumentToRuntime({ document: next.document, storageModelIdByAttachmentId: storageIds });
    expect(reopened.diagnostics).toEqual([]);
    expect(reopened.customModels[1]).toMatchObject({ id, modelId: incoming.record.id, componentRef });
    expect(reopened.customModels[1].locked).toBeFalsy();
    expect(reopened.customModels[1].visible).not.toBe(false);
    expect(reopened.customModels.every(model => !model.parentId)).toBe(true);
    expect(plan).toThrow();
  });

  it("현재 장면 잠금과 첨부 충돌은 이전 문서가 편집 가능해도 교체 전에 거부한다", async () => {
    const { current, spec, ctx, actor, budget } = await recastFixture("mobile", false);
    const id = actor.model.id;
    const { document, customModels } = current;
    current.document = {
      ...document,
      nodes: document.nodes.map(node => node.id === id && node.kind === "model"
        ? { ...node, attachmentId: "wrong-file" } : node),
    };
    expect(budget).toThrow();
    current.document = document;
    expect(captureStageRecast(ctx, spec)).not.toBeNull();
    for (const flag of [{ locked: true }, { visible: false }]) {
      current.customModels = customModels.map(model => model.id === id ? { ...model, ...flag } : model);
      expect(captureStageRecast(ctx, spec)).toBeNull();
    }
    expect(ctx.commitImmediateHistoryTransition).not.toHaveBeenCalled();
  });

  it("이력을 기록하지 못하면 두 첨부 목록과 선택을 원래대로 유지한다", async () => {
    const { ctx, files, storageIds, plan, current, incoming } = await recastFixture("mobile", true);
    const recast = plan();
    if (!recast) throw new Error("교체 계획이 없습니다.");
    const refs = ctx.attachmentByStorageModelIdRef.current, ids = ctx.storageModelIdByAttachmentIdRef.current;
    const initial = [...refs], initialIds = [...ids];
    const apply = vi.fn(), select = vi.fn();
    const commit = () => commitStudioBg3dModelImport({
      commitImmediateHistoryTransition: () => {
        expect(refs.get(incoming.record.id)?.id).toBe(incoming.attachment.id);
        expect(ids.get(incoming.attachment.id)).toBe(incoming.record.id);
        throw new Error("이력 기록 실패");
      },
      replaceCanonicalDocumentState: apply, setSelectedIds: select, setRefTick: vi.fn(),
    }, current, [incoming.model], undefined, current, undefined, recast);
    expect(() => commitWithStageModelBindings(ctx, files, storageIds, commit)).toThrow("이력 기록 실패");
    expect(ctx.attachmentByStorageModelIdRef.current).toBe(refs);
    expect(ctx.storageModelIdByAttachmentIdRef.current).toBe(ids);
    expect([...refs]).toEqual(initial);
    expect([...ids]).toEqual(initialIds);
    expect(apply).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  it("인물이 같은 원본을 공유해도 이미 칠한 재질은 교체로 지우지 않는다", async () => {
    const { current, replacement, budget, ctx } = await recastFixture("mobile", false);
    if (!replacement.cast) throw new Error("배역 입력이 없습니다.");
    const definition = createStudioBg3dImplicitMaterialDefinition({
      attachmentHash: replacement.cast.sourceHash, materialKey: "material:0",
    });
    current.document = { ...current.document, materialEditing: { version: 1, definitions: [definition] } };
    expect(budget).toThrow(/재질 편집/u);
    expect(current.document.materialEditing?.definitions).toEqual([definition]);
    expect(ctx.commitImmediateHistoryTransition).not.toHaveBeenCalled();
  });

  it("선택·연결·잠금·한 손만 바뀌어도 원고와 저장 연결을 부분 수정하지 않는다", async () => {
    const { ctx, current, budget, plan, spec, replacement, incoming, actor, files, storageIds, coffee } = await recastFixture("desktop", true);
    const before = createStudioBg3dHistorySnapshot(current);
    const bindings = [...ctx.attachmentByStorageModelIdRef.current];
    const selection = ctx.selectedIdsRef.current;
    expect(captureStageRecast({ ...ctx, sceneRecoveryError: "복구하지 못한 첨부가 있어요." }, spec)).toBeNull();
    expect(captureStageRecast(ctx, { ...spec, poseId: "relaxed-stand" })).toBeNull();
    expect(captureStageRecast(ctx, { ...spec, entry: webtoonStageModel("hajun", "mobile") })).toBeNull();
    expect(captureStageRecast(ctx, { ...spec, entry: { ...spec.entry, id: "other" } })).toBeNull();
    selection.clear();
    expect(budget).toThrow();
    expect(plan).toThrow();
    selection.add(actor.model.id);
    ctx.selectedIdsRef.current = new Set(selection);
    expect(budget).toThrow();
    ctx.selectedIdsRef.current = selection;
    expect(captureStageRecast({ ...ctx, placementActive: true }, spec)).toBeNull();
    expect(captureStageRecast({ ...ctx, failedCloneIds: new Set([coffee.model.id]) }, spec)).toBeNull();
    ctx.captureInFlightRef.current = true;
    expect(budget).toThrow();
    ctx.captureInFlightRef.current = false;
    const prop = current.customModels[3];
    prop.locked = true;
    expect(budget).toThrow();
    delete prop.locked;
    const alternate = { ...current, customModels: [...current.customModels] };
    ctx.physicsRuntimeSourceRef.current = alternate;
    expect(budget).toThrow();
    ctx.physicsRuntimeSourceRef.current = current;
    expect(() => planStageRecast(ctx, replacement, [incoming.model, incoming.model], files, storageIds)).toThrow();
    storageIds.set(incoming.attachment.id, actor.record.id);
    expect(plan).toThrow();
    storageIds.set(incoming.attachment.id, incoming.record.id);
    ctx.modelRootCacheRef.current.delete(studioBg3dModelCacheKey(coffee.record.id, "webgl"));
    expect(plan).toThrow();
    expect(current.customModels).toEqual(before.customModels);
    expect([...ctx.attachmentByStorageModelIdRef.current]).toEqual(bindings);
    expect(ctx.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    expect(ctx.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  });
});
