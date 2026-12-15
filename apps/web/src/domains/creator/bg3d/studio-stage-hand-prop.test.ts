import { Box3, Euler, Group, Matrix4, Quaternion, SkinnedMesh, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { describe, expect, it, vi } from "vitest";

import { computeAutoFitScale, createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { planBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dGlbAttachment, parseStudioBg3dSceneDocument, STUDIO_BG3D_GLB_MIME,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { commitStudioBg3dModelImport, planImportedStageGrip } from "./studio-bg3d-stage-import";
import { calculateStudioBg3dThreeReparentTransform } from "./studio-bg3d-three-hierarchy";
import { commitStageHandProp, planStageHandProp, planStageGripRelease, planStagePoseWithProps, type StageHandPropRequest } from "./studio-stage-hand-prop";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

const phone = "meshy-prop-handheld-smartphone", cup = "meshy-prop-iced-coffee-cup";

// Node에서는 텍스처만 비워 두고 실제 좌표·바인드 행렬과 런타임의 2m 정규화를 재현한다.
async function asset(entry: { assetUrl: string; sha256: string }, id: string) {
  const { root, byteLength } = await loadStageMesh(entry.assetUrl);
  const size = new Box3().setFromObject(root, true).getSize(new Vector3());
  const normalizationScale = computeAutoFitScale(size.toArray());
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const contentHash = "sha256:" + entry.sha256;
  const model = createBgCustomModelInstance(id, 0);
  model.scale.fill(1 / normalizationScale);
  const attachment = normalizeStudioBg3dGlbAttachment({
    id: "attachment-" + id, name: id + ".glb", source: "local-library", byteSize: byteLength, hash: contentHash,
    mime: STUDIO_BG3D_GLB_MIME, rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!attachment) throw new Error("소품 첨부를 만들 수 없어요.");
  return { model, attachment, root, record: { id, contentHash }, normalizationScale, runtimeVariant: studioBg3dModelRuntimeVariant("webgl") };
}

async function setup(assetId: string, profile: "desktop" | "mobile") {
  const entry = STUDIO_STAGE_MESHY_PROP_PACK.find(e => e.id === assetId);
  if (!entry) throw new Error("손에 들 소품을 찾지 못했어요.");
  const actor = await asset(webtoonStageModel(profile === "desktop" ? "hajun" : "miryeo", profile), "actor");
  const prop = await asset(entry, "item");
  actor.model.position = [2.1, 0.45, -1.4];
  actor.model.rotation = [0, 0.83, 0];
  prop.model.position = [1.2, 0.85, -1.9];
  if (assetId === phone) prop.model.scale.fill(1);
  const original = { customModels: [actor.model, prop.model], primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const commit = vi.fn<Parameters<typeof commitStageHandProp>[0]["commitImmediateHistoryTransition"]>(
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

function inspect(root: Object3D, actor: BgCustomModelInstance, attached: BgCustomModelInstance, hand: string, isPhone: boolean) {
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
  if (isPhone) {
    const front = new Vector3(0, 0, 1).applyQuaternion(rotation);
    const body = new Vector3(...actor.position).sub(new Vector3(...prop.position)).setY(0).normalize();
    expect(front.dot(body)).toBeGreaterThan(0.48);
    expect(front.y).toBeGreaterThan(0.3);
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
    if (v.y < 0 || v.y > (isPhone ? 0.155 : 0.13)) continue;
    const distance = isPhone ? Math.max(Math.abs(v.x) - 0.036, Math.abs(v.z) - 0.004)
      : Math.hypot(v.x, v.z) - (0.031 + 0.098 * v.y);
    if (Math.abs(distance) < 0.008) contacts.add(digit);
  }
  expect(contacts.has("Thumb")).toBe(true);
  expect(contacts.size).toBeGreaterThanOrEqual(4);
}

describe("한 손으로 소품 들기", () => {
  it.each([phone, cup])("%s를 양손 각각에 맞추고 한 번에 취소·재실행하고 원고를 다시 연다", async assetId => {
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
        inspect(actor.root, reopened.customModels[0], reopened.customModels[1], hand, assetId === phone);
      }
    }
  });

  it.each([phone, cup])("처음 추가하는 %s, 팔과 손가락을 한꺼번에 취소하며 인물 선택을 유지한다", async assetId => {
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
    inspect(actor.root, pair[0], pair[1], "left", assetId === phone);
  });

  it("소품을 들고 나란히 서서 손을 바꾼 뒤 분리하면 빈 팔의 원래 자세와 소품의 월드 위치를 보존한다", async () => {
    const { actor, host, request } = await setup(phone, "mobile");
    const key = createStudioBg3dThreePoseController(actor.root).joints.find(j => j.name.endsWith("LeftHandRing2"))?.key;
    if (!key) throw new Error("왼손 약지를 찾을 수 없어요.");
    const before = { jointKey: key, rotationOffset: [0, 0, Math.sin(0.16), Math.cos(0.16)] as const };
    actor.model.pose = { enabled: true, weight: 1, joints: [before] };
    expect(commitStageHandProp(host, request)).toBe(true);
    const [posed, held] = host.physicsRuntimeSourceRef.current.customModels;
    expect(held.handGrip).toEqual({ side: "left", before: [before] });
    const moved = { ...posed, position: [0.5, 0, 0], rotation: [0, 0, 0] } satisfies BgCustomModelInstance;
    host.physicsRuntimeSourceRef.current.customModels = [moved, held];
    inspect(actor.root, moved, held, "left", true);
    const right = { ...request, hand: "right" } as const;
    expect(commitStageHandProp(host, right)).toBe(true);
    const [switched, phoneRight] = host.physicsRuntimeSourceRef.current.customModels;
    expect(switched.pose?.joints).toContainEqual(before);
    inspect(actor.root, switched, phoneRight, "right", true);
    const world = calculateStudioBg3dThreeReparentTransform([switched, phoneRight], phoneRight.id, null);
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
    const item = STUDIO_STAGE_MESHY_PROP_PACK.find(entry => entry.id === cup);
    if (!item) throw new Error("커피를 찾을 수 없어요.");
    const coffee = await asset(item, "coffee");
    host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(coffee.model.modelId, "webgl"), coffee);
    const next = { ...request, propId: coffee.model.id, propModelId: coffee.model.modelId, assetId: cup };
    expect(planStageHandProp(host, next, coffee.model)).toBeNull();
    const plan = planStageHandProp(host, { ...next, hand: "right" }, coffee.model);
    if (!plan) throw new Error("오른손의 커피가 빠졌어요.");
    const left = host.physicsRuntimeSourceRef.current.customModels[1];
    inspect(actor.root, plan[0], left, "left", true);
    inspect(actor.root, plan[0], plan[1], "right", false);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(host.physicsRuntimeSourceRef.current.customModels).toHaveLength(2);
  });

  it("새 포즈와 양손의 접촉을 함께 계산하고 손을 펴면 새 자세의 팔로 돌아간다", async () => {
    const { actor, host, request } = await setup(phone, "mobile");
    expect(commitStageHandProp(host, request)).toBe(true);
    const item = STUDIO_STAGE_MESHY_PROP_PACK.find(entry => entry.id === cup);
    if (!item) throw new Error("커피를 찾을 수 없어요.");
    const coffee = await asset(item, "coffee");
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
    const [person, cell, drink] = result.customModels;
    expect(cell.position).not.toEqual(previous[1].position);
    expect(person.pose?.joints).toContainEqual(patches[0]);
    expect(cell.handGrip?.before).toEqual([patches[1]]);
    expect(drink.handGrip?.before).toEqual([patches[2]]);
    inspect(actor.root, person, cell, "left", true);
    inspect(actor.root, person, drink, "right", false);
    expect(host.physicsRuntimeSourceRef.current.customModels).toBe(previous);
    host.physicsRuntimeSourceRef.current.customModels = [person, cell, { ...drink, locked: true }];
    expect(planStagePoseWithProps(host, actor.model.id, () => null)).toBeNull();
    const released = planStageGripRelease(host, cell.id);
    expect(released?.[0].pose?.joints).toContainEqual(patches[1]);
    expect(released?.[0].pose?.joints).not.toContainEqual(patches[2]);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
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
