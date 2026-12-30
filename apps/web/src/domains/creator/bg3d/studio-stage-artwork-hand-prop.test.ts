// @vitest-environment node
import { DoubleSide, Euler, Matrix4, Ray, Vector3 } from "three";
import { MeshBVH } from "three-mesh-bvh";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { openStudioLocalDatabase } from "../workspace/local-database";
import {
  createStudioBg3dModelAttachment, getStoredBg3dModelV12, importVerifiedBg3dModelsAtomicallyV12, type Bg3dVerifiedStoredRecord,
} from "./bg3d-model-library";
import { createStudioBg3dLibrariesAuthority } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { readStudioBg3dArtworkPropMesh } from "./studio-bg3d-artwork-prop";
import { planBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { disposeSharedStudioBg3dValidationWorker } from "./studio-bg3d-glb-validation-worker-client";
import { StudioBg3dValidationWorkerTestFixture } from "./studio-bg3d-glb-validation-worker.test-fixture";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { loadStudioBg3dMetricAttachment } from "./studio-bg3d-model-metric-placement";
import { withStudioGeneric3dWorkflowMetadata } from "./studio-bg3d-model-runtime-admission";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, parseStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { calculateStudioBg3dThreeReparentTransform } from "./studio-bg3d-three-hierarchy";
import { readStageArtworkGrip, readStageArtworkRelease } from "./studio-stage-artwork-grip";
import { createStageArtworkGripFixture } from "./studio-stage-artwork-grip.test-fixture";
import { commitStageBodyProportions } from "./studio-stage-body-fit";
import { stageBodyRig } from "./studio-stage-body-rig";
import { readStageGripRig } from "./studio-stage-grip-rig";
import { asset, phone } from "./studio-stage-grip.test-fixture";
import {
  commitStageHandProp, planStageGripRelease, planStageHandProp, planStagePoseWithProps,
} from "./studio-stage-hand-prop";
import { planStageRecast } from "./studio-stage-recast";
import { captureStageRecast } from "./studio-stage-recast-target";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

let dispose: (() => void) | undefined;
// GLB 입장 검사만 대역으로 연결한다. Node의 Meshopt WASM은 전용 Worker가 없으면 원래 경로에서 실행한다.
class ArtworkValidationWorker extends StudioBg3dValidationWorkerTestFixture {
  constructor(_url: URL | string, options?: WorkerOptions) {
    super();
    if (options?.name !== "toonstudio-bg3d-glb-validator") throw new Error("검증 외 Worker는 사용할 수 없습니다.");
  }
}
beforeEach(() => { vi.stubGlobal("Worker", ArtworkValidationWorker); });
afterEach(() => {
  dispose?.();
  dispose = undefined;
  disposeSharedStudioBg3dValidationWorker();
  vi.unstubAllGlobals();
});

async function scene(depthScale = 0.09) {
  const artwork = await createStageArtworkGripFixture(depthScale);
  dispose = artwork.dispose;
  const actor = await asset(webtoonStageModel("hajun", "desktop"), "actor");
  const other = await asset(webtoonStageModel("seoyun", "mobile"), "receiver");
  const { host: source, model, record } = artwork;
  const cache = new Map<string, typeof actor | typeof artwork.entry>(source.modelRootCacheRef.current);
  const files = source.attachmentByStorageModelIdRef.current, ids = source.storageModelIdByAttachmentIdRef.current;
  for (const person of [actor, other]) {
    cache.set(studioBg3dModelCacheKey(person.record.id, "webgl"), person);
    files.set(person.record.id, withStudioGeneric3dWorkflowMetadata(person.attachment, {
      sourceFormat: "glb", classification: "character",
    }));
    ids.set(person.attachment.id, person.record.id);
    source.genericModelClassifications.set(person.record.id, "character");
  }
  actor.model.position = [2.1, 0.45, -1.4];
  actor.model.rotation = [0, 0.83, 0];
  other.model.position = [0.5, 0.45, -1.7];
  other.model.rotation = [0, -1.25, 0];
  model.name = "작가의 소품";
  model.position = [0.6, 0.8, -2];
  model.scale.fill(model.scale[0] * 1.04);
  const original = { customModels: [actor.model, model, other.model], primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT };
  const physicsRuntimeSourceRef = { current: original }, selectedIdsRef = { current: new Set([actor.model.id]) };
  const modelRootCacheRef = { current: cache };
  const editingHost = {
    ...source, modelRootCacheRef, physicsRuntimeSourceRef, selectedIdsRef,
    getSelectedCustomModel: () => physicsRuntimeSourceRef.current.customModels.find(item => selectedIdsRef.current.has(item.id)),
  };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const commit = vi.fn<Parameters<typeof commitStageHandProp>[0]["commitImmediateHistoryTransition"]>(
    (primitives, customModels, document, before, options) => {
      if (!before) throw new Error("변경 전 원고가 필요해요.");
      commitStudioBg3dHistoryTransition(refs, {
        before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }), commandId: options?.commandId,
      });
    });
  const host = {
    blocked: false, physicsRuntimeSourceRef, modelRootCacheRef, editingHost, commitImmediateHistoryTransition: commit,
    replaceCanonicalDocumentState: vi.fn(({ customModels }: { customModels: BgCustomModelInstance[] }) => {
      physicsRuntimeSourceRef.current = { ...physicsRuntimeSourceRef.current, customModels };
    }),
  };
  const request = {
    actorId: actor.model.id, actorModelId: actor.record.id, assetId: "artwork:" + record.contentHash,
    propId: model.id, propModelId: model.modelId, hand: "left",
  } as const;
  const passTo = {
    actorId: other.model.id, actorModelId: other.record.id, contentHash: other.record.contentHash,
    senderHash: actor.record.contentHash, hand: "right",
  } as const;
  return { artwork, actor, other, host, refs, request, passTo, original, files, ids, commit, selectedIdsRef };
}

function placement(actor: BgCustomModelInstance, prop: BgCustomModelInstance, scale: number) {
  const world = calculateStudioBg3dThreeReparentTransform([actor, prop], prop.id, null);
  if (!world) throw new Error("손에 든 소품의 월드 좌표가 필요해요.");
  for (const value of world.scale) expect(value).toBeCloseTo(scale, 7);
  return world;
}

/** 계산기와 독립적으로 GLB 양면에 광선을 쏴 실제로 변형된 피부의 바깥(+)·안쪽(-)을 mm로 잰다. */
function measurePlate(
  source: Awaited<ReturnType<typeof asset>>, artwork: Awaited<ReturnType<typeof createStageArtworkGripFixture>>,
  actor: BgCustomModelInstance, held: BgCustomModelInstance,
) {
  const { root } = artwork.entry;
  const mesh = readStudioBg3dArtworkPropMesh(root, { normalizationScale: root.scale.x });
  const body = stageBodyRig(source.root, source.record.contentHash, actor.bodyProportions);
  const rig = body && readStageGripRig(body), side = held.handGrip?.side;
  if (!mesh || !rig || !side) throw new Error("손과 원화의 실제 표면이 필요해요.");
  const world = placement(actor, held, artwork.model.scale[0]);
  rig.controller.applyFromRestPose(actor.pose);
  rig.copy.updateMatrixWorld(true);
  const metres = world.scale[0] * root.scale.x;
  const local = new Matrix4().makeRotationFromEuler(new Euler(...world.rotation)).setPosition(...world.position)
    .scale(new Vector3().setScalar(metres)).multiply(mesh.matrix).invert()
    .multiply(new Matrix4().makeRotationFromEuler(new Euler(...actor.rotation)).setPosition(...actor.position)
      .scale(new Vector3().setScalar(actor.scale[0] * source.root.scale.x)))
    .multiply(rig.skin.matrixWorld);
  const surface = new MeshBVH(mesh.geometry.clone());
  const point = new Vector3(), ray = new Ray(), mm = 1000 * metres;
  const nearest = new Array<number>(6).fill(Infinity);
  let front = Infinity, back = Infinity, palm = Infinity, finger = Infinity;
  for (const { vertex, digit } of rig[side].vertices) {
    rig.skin.getVertexPosition(vertex, point).applyMatrix4(local);
    const distance = surface.closestPointToPoint(point, undefined, 0, 0.03)?.distance;
    if (distance === undefined) continue;
    ray.origin.set(point.x, point.y, 1);
    ray.direction.set(0, 0, -1);
    const near = surface.raycastFirst(ray, DoubleSide);
    ray.origin.z = -1;
    ray.direction.z = 1;
    const far = surface.raycastFirst(ray, DoubleSide);
    const inside = !!near && !!far && point.z < near.point.z && point.z > far.point.z;
    nearest[digit + 1] = Math.min(nearest[digit + 1], distance * mm * (inside ? -1 : 1));
    if (!near || !far) continue;
    const a = (point.z - near.point.z) * mm, b = (far.point.z - point.z) * mm;
    if (digit === 0 && a >= b) front = Math.min(front, a);
    if (digit !== 0 && b > a) {
      back = Math.min(back, b);
      if (digit < 0) palm = Math.min(palm, b);
      else finger = Math.min(finger, b);
    }
  }
  return { front, back, palm, finger, nearest };
}

function expectPlateContact(contact: ReturnType<typeof measurePlate>, values = JSON.stringify(contact)) {
  const { front, back, nearest } = contact;
  expect(Math.min(front, back, ...nearest), values).toBeGreaterThan(-1.8);
  expect(Math.max(front, back), values).toBeLessThan(2.5);
  expect(Math.max(...nearest), values).toBeLessThan(4.5);
}

async function archiveRecord(original: Bg3dVerifiedStoredRecord) {
  const db = await openStudioLocalDatabase({ vfs: "memory", memoryFilename: "archive-" + crypto.randomUUID() + ".sqlite3" });
  try {
    const assets = createStudioOpfsAssetStore({ fs: createStudioOpfsMemoryFileSystem() });
    const authority = createStudioBg3dLibrariesAuthority({
      acquireDatabase: async () => db, acquireAssetStore: async () => assets,
      allowNonDurableAssetStoreForTests: true, runExclusive: task => task(),
    });
    const [imported] = await importVerifiedBg3dModelsAtomicallyV12([{
      file: { name: "paper.glb", type: original.mime, size: original.byteSize, arrayBuffer: () => original.blob.arrayBuffer() },
      rights: original.rights, expectedSha256: original.contentHash, ingress: { kind: "archive" },
    }], { authority });
    const record = await getStoredBg3dModelV12(imported.id, { authority });
    if (!record) throw new Error("가져온 소품을 보관함에서 다시 열지 못했어요.");
    return record;
  } finally {
    await db.close();
  }
}

describe("장면에 놓은 원화 소품과 배역의 손", () => {
  it.each([0.05, 0.09])("판형 원화의 실제 앞뒤 단면에 양손을 맞춘다 (두께 %s)", async depth => {
    const { host, actor, other, artwork, request, passTo } = await scene(depth);
    expect(commitStageHandProp(host, request)).toBe(true);
    const [first, held] = host.physicsRuntimeSourceRef.current.customModels;
    const left = measurePlate(actor, artwork, first, held);
    expect(commitStageHandProp(host, { ...request, passTo })).toBe(true);
    const [, passed, receiver] = host.physicsRuntimeSourceRef.current.customModels;
    const right = measurePlate(other, artwork, receiver, passed);
    const values = JSON.stringify({ left, right });
    expectPlateContact(left, values);
    expectPlateContact(right, values);
  });

  it("빈 보관함으로 옮긴 원고는 검증된 손 연결만 풀고 원본 권리와 두 손의 이력을 보존한다", async () => {
    const { actor, artwork, host, request, passTo, files, ids, refs, commit } = await scene();
    const live = host.physicsRuntimeSourceRef;
    expect(commitStageHandProp(host, request)).toBe(true);
    const saved = adaptStudioBg3dRuntimeToDocument({
      customModels: live.current.customModels, primitives: [], baseDocument: live.current.document, attachmentByStorageModelId: files,
    });
    const document = parseStudioBg3dSceneDocument(saved.serialized);
    if (!document) throw new Error("원고를 읽을 수 없어요.");
    const original = artwork.record;
    const record = await archiveRecord(original);
    const restriction = record.sourceRestriction;
    expect(record.sourceRestriction).toMatchObject({ origin: null, parent: null, modelFileExport: "unknown" });
    const cache = host.modelRootCacheRef.current, key = studioBg3dModelCacheKey(record.id, "webgl");
    cache.delete(artwork.key);
    cache.set(key, { ...artwork.entry, record });
    ids.set(artwork.attachment.id, record.id);
    files.clear();
    for (const attachment of document.attachments) {
      const id = ids.get(attachment.id);
      if (!id) throw new Error("소품 파일 연결 누락");
      files.set(id, attachment);
    }
    const reopened = hydrateStudioBg3dDocumentToRuntime({ document, storageModelIdByAttachmentId: ids });
    expect(reopened.diagnostics).toEqual([]);
    live.current = { ...live.current, document, customModels: [...reopened.customModels] };
    const before = createStudioBg3dHistorySnapshot(live.current);
    resetStudioBg3dCommandHistory(refs, before);
    commit.mockClear();
    const [person, held] = live.current.customModels;
    const world = placement(person, held, artwork.model.scale[0]);
    expectPlateContact(measurePlate(actor, artwork, person, held));
    const release = { ...request, propModelId: record.id, assetId: "detach:" + record.contentHash, release: true };
    const read = () => readStageArtworkRelease(host.editingHost, held);
    expect(readStageArtworkGrip(host.editingHost, held)).toBeNull();
    expect(read()?.id).toBe(release.assetId);
    expect(readStageArtworkRelease({ ...host.editingHost, recoveryScope: { durability: "durable", authUserId: "other" } }, held)).toBeNull();
    expect(commitStageHandProp(host, { ...release, release: false })).toBe(false);
    expect(commitStageHandProp(host, { ...release, release: false, passTo })).toBe(false);
    expect(commitStageHandProp(host, { ...release, hand: "right" })).toBe(false);
    expect(commitStageHandProp(host, { ...release, assetId: request.assetId })).toBe(false);
    const grip = held.handGrip;
    if (!grip) throw new Error("복원된 손 연결 누락");
    held.handGrip = { ...grip, side: "right" };
    expect(read()).toBeNull();
    held.handGrip = grip;
    const locked = held.locked;
    held.locked = true;
    expect(commitStageHandProp(host, release)).toBe(false);
    held.locked = locked;
    ids.delete(artwork.attachment.id);
    expect(commitStageHandProp(host, release)).toBe(false);
    ids.set(artwork.attachment.id, record.id);
    const attachment = files.get(record.id);
    if (!attachment) throw new Error("소품 첨부 누락");
    files.set(record.id, { ...attachment, rights: { ...attachment.rights, commercialUse: true } });
    expect(read()).toBeNull();
    files.set(record.id, attachment);
    expect(commit).not.toHaveBeenCalled();
    expect(commitStageHandProp(host, release)).toBe(true);
    const [restored, free] = live.current.customModels;
    expect(commit).toHaveBeenCalledOnce();
    expect(restored.pose).toEqual(actor.model.pose);
    expect(free.handGrip).toBeUndefined();
    expect(free.parentId).toBeNull();
    expect(readStageArtworkRelease(host.editingHost, free)).toBeNull();
    expect(readStageArtworkGrip(host.editingHost, free)).toBeNull();
    expect(record.sourceRestriction).toEqual(restriction);
    expect(record.rights).toEqual(original.rights);
    for (const field of ["position", "scale", "rotation"] as const) {
      world[field].forEach((value, index) => expect(free[field][index]).toBeCloseTo(value, 6));
    }
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(before.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(live.current.customModels);
  });

  it("판형 소품을 들어 체형과 몸통 자세를 바꾼 뒤 건네고 한 번에 되돌리며 다시 열어 놓는다", async () => {
    const { actor, other, artwork, host, refs, request, passTo, files, ids, commit, selectedIdsRef } = await scene();
    const live = host.physicsRuntimeSourceRef, size = artwork.model.scale[0];
    expect(commitStageHandProp(host, request)).toBe(true);
    const [first, held] = live.current.customModels;
    expect(held.parentId).toBe(actor.model.id);
    expect(held.handGrip?.side).toBe("left");
    placement(first, held, size);
    const spine = collectStudioBg3dThreeJoints(actor.root).find(joint => joint.name.endsWith("Spine"));
    if (!spine) throw new Error("몸통 관절을 찾지 못했어요.");
    const turn = { jointKey: spine.key, rotationOffset: [0, Math.sin(0.1), 0, Math.cos(0.1)] as const };
    const pose = planStagePoseWithProps(host, first.id, models =>
      planBgCustomModelPoseUpdate(models, first.id, { joints: [turn] }));
    if (!pose) throw new Error("몸통을 돌릴 수 없어요.");
    const [turned, repositioned] = pose.customModels;
    expect(turned.pose?.joints.some(joint => joint.jointKey === turn.jointKey)).toBe(true);
    expect(repositioned.position).not.toEqual(held.position);
    placement(turned, repositioned, size);
    live.current = { ...live.current, customModels: pose.customModels };
    const proportions = { shoulderRatio: 0.94, torsoRatio: 1, armRatio: 0.9, legRatio: 1, headScale: 1.1 };
    expect(commitStageBodyProportions(host, {
      actorId: first.id, actorModelId: first.modelId, proportions,
    })).toBe(true);
    const [adjusted, fitted] = live.current.customModels;
    expect(adjusted.bodyProportions).toEqual(proportions);
    placement(adjusted, fitted, size);
    expectPlateContact(measurePlate(actor, artwork, adjusted, fitted));
    const before = createStudioBg3dHistorySnapshot(live.current);
    resetStudioBg3dCommandHistory(refs, before);
    commit.mockClear();
    expect(commitStageHandProp(host, { ...request, passTo })).toBe(true);
    const [empty, passed, receiver] = live.current.customModels;
    expect(empty.bodyProportions).toEqual(proportions);
    expect(empty.pose?.joints.map(joint => joint.jointKey)).toEqual([turn.jointKey]);
    expect(passed.parentId).toBe(other.model.id);
    expect(passed.handGrip?.side).toBe("right");
    const world = placement(receiver, passed, size);
    const art = readStageArtworkGrip(host.editingHost, passed), rig = readStageGripRig(other.root);
    if (!art || !rig) throw new Error("건넨 원화의 쥐는 부분과 손가락을 확인할 수 없어요.");
    const center = new Vector3(...art.geometry.center).multiplyScalar(art.normalizationScale * world.scale[0])
      .applyEuler(new Euler(...world.rotation)).add(new Vector3(...world.position));
    rig.controller.applyFromRestPose(receiver.pose);
    rig.copy.updateMatrixWorld(true);
    // 부모가 새 배역으로만 바뀌고 소품이 원래 자리에 남는 경우를 잡는다.
    for (const finger of [rig.right.fingers[0], rig.right.fingers[2]]) {
      const tip = finger[2].bone.getWorldPosition(new Vector3()).multiplyScalar(receiver.scale[0] * other.root.scale.x)
        .applyEuler(new Euler(...receiver.rotation)).add(new Vector3(...receiver.position));
      expect(tip.distanceTo(center)).toBeLessThan(0.08);
    }
    expect(commit).toHaveBeenCalledOnce();
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(before.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(live.current.customModels);

    const saved = adaptStudioBg3dRuntimeToDocument({
      customModels: live.current.customModels, primitives: [], baseDocument: live.current.document, attachmentByStorageModelId: files,
    });
    expect(saved.diagnostics).toEqual([]);
    const document = parseStudioBg3dSceneDocument(saved.serialized);
    if (!document) throw new Error("원화 소품을 든 장면을 저장할 수 없어요.");
    const reopened = hydrateStudioBg3dDocumentToRuntime({ document, storageModelIdByAttachmentId: ids });
    expect(reopened.diagnostics).toEqual([]);
    expect(reopened.customModels[1].handGrip).toEqual(passed.handGrip);
    expect(reopened.customModels[1].modelId).toBe(artwork.record.id);
    expectPlateContact(measurePlate(other, artwork, reopened.customModels[2], reopened.customModels[1]));
    live.current = { ...live.current, document, customModels: [...reopened.customModels] };
    selectedIdsRef.current = new Set([receiver.id]);
    expect(commitStageHandProp(host, {
      ...request, actorId: receiver.id, actorModelId: receiver.modelId, hand: "right", release: true,
    })).toBe(true);
    const [, free, restored] = live.current.customModels;
    expect(free.parentId).toBeNull();
    expect(free.handGrip).toBeUndefined();
    expect(restored.pose).toEqual(other.model.pose);
    for (const key of ["position", "scale", "rotation"] as const) {
      world[key].forEach((value, index) => expect(free[key][index]).toBeCloseTo(value, 6));
    }
  });

  it.each([
    { kind: "원통형", route: "직접 배치", depth: 0.55 },
    { kind: "원통형", route: "보관함", depth: 0.55 },
    { kind: "판형", route: "보관함", depth: 0.09 },
  ])("$kind 원화 소품을 든 배역을 교체할 때 같은 첨부와 실제 크기를 지킨다 ($route)", async ({ kind, route, depth }) => {
    const { actor, artwork, host, request, refs, files, ids } = await scene(depth);
    const { record } = artwork;
    // 보관함에서 처음 꺼낼 때는 GLB 형식만 있고 장면의 사용자 분류는 없다.
    const attachment = route === "직접 배치" ? artwork.attachment : await loadStudioBg3dMetricAttachment(
      withStudioGeneric3dWorkflowMetadata(createStudioBg3dModelAttachment(record), { sourceFormat: "glb", classification: null }),
      undefined, record.contentHash, artwork.entry,
    );
    if (route === "보관함") {
      host.editingHost.genericModelClassifications.delete(record.id);
      ids.delete(artwork.attachment.id);
      ids.set(attachment.id, record.id);
      files.set(record.id, attachment);
      expect(parseStudioGeneric3dWorkflowMetadata(attachment)?.classification).toBeNull();
    }
    expect(commitStageHandProp(host, request)).toBe(true);
    const live = host.physicsRuntimeSourceRef.current;
    const context = { ...host.editingHost, ...refs, beginStageImport: () => null };
    const entry = webtoonStageModel("miryeo", "desktop");
    const incoming = await asset(entry, "replacement");
    const replacement = captureStageRecast(context, { entry, replaceActorId: actor.model.id });
    if (!replacement) throw new Error("교체할 배역이 필요해요.");
    const nextFiles = new Map(files), nextIds = new Map(ids);
    nextFiles.set(incoming.record.id, withStudioGeneric3dWorkflowMetadata(incoming.attachment, {
      sourceFormat: "glb", classification: "character",
    }));
    nextIds.set(incoming.attachment.id, incoming.record.id);
    host.modelRootCacheRef.current.set(studioBg3dModelCacheKey(incoming.record.id, "webgl"), incoming);
    const plan = () => planStageRecast(context, replacement, [incoming.model], nextFiles, nextIds);
    const result = plan();
    if (!result) throw new Error("배역을 바꾸지 못했어요.");
    const [nextActor, held] = result.customModels;
    expect(nextActor.modelId).toBe(incoming.record.id);
    expect(held.modelId).toBe(artwork.record.id);
    expect(held.parentId).toBe(nextActor.id);
    expect(held.handGrip?.side).toBe("left");
    const world = placement(nextActor, held, artwork.model.scale[0]);
    expect(result.document.attachments.find(file => file.id === attachment.id)).toEqual(attachment);
    nextIds.delete(attachment.id);
    expect(plan).toThrow();
    nextIds.set(attachment.id, record.id);
    nextFiles.set(record.id, withStudioGeneric3dWorkflowMetadata(attachment, { sourceFormat: "glb", classification: "character" }));
    expect(plan).toThrow();
    nextFiles.set(record.id, { ...attachment, rights: { ...attachment.rights, commercialUse: true } });
    expect(plan).toThrow();
    nextFiles.set(record.id, attachment);
    expect(host.physicsRuntimeSourceRef.current).toBe(live);
    expect(ids.get(attachment.id)).toBe(record.id);

    const saved = adaptStudioBg3dRuntimeToDocument({
      customModels: result.customModels, primitives: [], baseDocument: result.document, attachmentByStorageModelId: nextFiles,
    });
    expect(saved.diagnostics).toEqual([]);
    const document = parseStudioBg3dSceneDocument(saved.serialized);
    if (!document) throw new Error("배역을 교체한 원고를 읽을 수 없어요.");
    expect(document.attachments.find(file => file.id === attachment.id)).toEqual(attachment);
    const restored = hydrateStudioBg3dDocumentToRuntime({ document, storageModelIdByAttachmentId: nextIds });
    expect(restored.diagnostics).toEqual([]);
    const [recast, item] = restored.customModels;
    expect(recast.modelId).toBe(incoming.record.id);
    expect(item.parentId).toBe(recast.id);
    expect(item.handGrip).toEqual(held.handGrip);
    if (kind === "판형") expectPlateContact(measurePlate(incoming, artwork, recast, item));
    host.editingHost.genericModelClassifications.set(recast.modelId, "character");
    host.editingHost.attachmentByStorageModelIdRef.current = nextFiles;
    host.editingHost.storageModelIdByAttachmentIdRef.current = nextIds;
    host.physicsRuntimeSourceRef.current = { ...live, document, customModels: [...restored.customModels] };
    resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(host.physicsRuntimeSourceRef.current));
    if (kind === "판형") {
      const before = host.physicsRuntimeSourceRef.current;
      expect(commitStageHandProp(host, { ...request, actorModelId: recast.modelId })).toBe(true);
      expect(host.physicsRuntimeSourceRef.current).toBe(before);
    }
    expect(commitStageHandProp(host, { ...request, actorModelId: recast.modelId, release: true })).toBe(true);
    const free = host.physicsRuntimeSourceRef.current.customModels[1];
    expect(free.handGrip).toBeUndefined();
    expect(free.parentId).toBeNull();
    for (const key of ["position", "rotation", "scale"] as const) {
      world[key].forEach((value, index) => expect(free[key][index]).toBeCloseTo(value, 6));
    }
  });

  it("원본을 바꿔치기하거나 선택이 바뀌면 잡기·건네기·분리에서 이력을 남기지 않는다", async () => {
    const { host, artwork, request, passTo, selectedIdsRef, actor, other, original, files, ids, commit } = await scene();
    const live = host.physicsRuntimeSourceRef;
    const { model, record, attachment } = artwork;
    expect(commitStageHandProp({ ...host, editingHost: undefined }, request)).toBe(false);
    expect(commitStageHandProp(host, { ...request, assetId: phone })).toBe(false);
    expect(commitStageHandProp(host, { ...request, assetId: "artwork:" + actor.record.contentHash })).toBe(false);
    selectedIdsRef.current = new Set([other.model.id]);
    expect(planStageHandProp(host, request)).toBeNull();
    expect(commitStageHandProp(host, request)).toBe(false);
    selectedIdsRef.current = new Set([actor.model.id]);
    live.current = { ...original, customModels: [actor.model, other.model] };
    expect(planStageHandProp(host, request, model)).toBeNull();
    expect(commitStageHandProp(host, request)).toBe(false);
    // 장면에서 크게 배치한 원화를 카탈로그 단독 반입처럼 2m에서 자동 축소하지 않는다.
    const invalidStates: Partial<BgCustomModelInstance>[] = [
      { scale: [1, 1, 1] }, { locked: true }, { visible: false }, { linkedSourceId: other.model.id },
    ];
    for (const patch of invalidStates) {
      const invalid = { ...model, ...patch };
      live.current = { ...original, customModels: [actor.model, invalid, other.model] };
      expect(commitStageHandProp(host, request)).toBe(false);
    }
    live.current = original;
    expect(commit).not.toHaveBeenCalled();
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
    expect(commitStageHandProp(host, request)).toBe(true);
    const held = live.current;
    // 동일한 GLB의 단면이 캐시돼 있어도 다른 계정으로 넘어가면 쥐기나 건네기를 다시 허용하지 않는다.
    const switched = { ...host, editingHost: {
      ...host.editingHost, recoveryScope: { durability: "durable", authUserId: "other" },
    } };
    expect(commitStageHandProp(switched, request)).toBe(false);
    expect(commitStageHandProp(switched, { ...request, passTo })).toBe(false);
    ids.delete(attachment.id);
    expect(planStageGripRelease(host, model.id)).toBeNull();
    expect(commitStageHandProp(host, { ...request, passTo })).toBe(false);
    ids.set(attachment.id, record.id);
    files.set(record.id, { ...attachment, rights: { ...attachment.rights, commercialUse: true } });
    expect(commitStageHandProp(host, { ...request, release: true })).toBe(false);
    expect(commitStageHandProp(host, { ...request, passTo })).toBe(false);
    expect(planStagePoseWithProps(host, actor.model.id, models => ({
      customModels: [...models], command: null,
    }))).toBeNull();
    expect(live.current).toBe(held);
    expect(commit).toHaveBeenCalledOnce();
    expect(host.replaceCanonicalDocumentState).toHaveBeenCalledOnce();
    files.set(record.id, attachment);
    expect(commitStageHandProp(host, { ...request, release: true })).toBe(true);
  });
});
