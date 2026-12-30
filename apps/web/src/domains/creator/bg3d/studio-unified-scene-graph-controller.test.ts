import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  applyUnifiedSceneLayoutAction,
  bindStagePropToCharacterSocket,
  gripStageHandProp,
  buildUnifiedSceneGraphTree,
  planUnifiedSceneLayoutAction,
} from "./studio-unified-scene-graph-controller";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";
import type { StageFormation } from "./studio-stage-formation";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { resolveStudioBg3dSharedCharacterGrounding } from "./studio-bg3d-shared-character-grounding";
import { studioShared3dCharacterStageTransformHash } from "../workspace/shared-3d-scene-runtime";

function makeHost(overrides: Record<string, unknown> = {}) {
  const host = {
    primitives: [{ id: "floor-1", name: "교실 바닥" }],
    customModels: [
      {
        id: "actor-a",
        modelId: "stage-vrm-lumi",
        name: "루미 캐릭터",
        position: [0.05, 0.35, 0.04] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      },
      {
        id: "actor-b",
        modelId: "stage-vrm-robert",
        name: "로버트 캐릭터",
        position: [0.1, 0.42, 0.05] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      },
      {
        id: "prop-phone",
        modelId: "meshy-prop-handheld-smartphone",
        name: "손 소품 스마트폰",
        position: [0.08, 0.2, 0.02] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      },
      {
        id: "env-room",
        modelId: "tripo-stage-classroom-kit",
        name: "한국 교실 가구 세트",
        position: [0, 0, -2] as [number, number, number],
        rotation: [0, 0, 0] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      },
    ],
    sharedCharacters: [],
    selectedCustomModel: {
      id: "actor-a",
      modelId: "stage-vrm-lumi",
      name: "루미 캐릭터",
      position: [0.05, 0.35, 0.04] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    },
    selectedModelJoints: [
      { key: "j-arm-r", name: "J_Bip_R_UpperArm" },
      { key: "j-elbow-r", name: "J_Bip_R_LowerArm" },
      { key: "j-hand-r", name: "J_Bip_R_Hand" },
    ],
    genericModelClassifications: new Map([
      ["stage-vrm-lumi", "character"],
      ["stage-vrm-robert", "character"],
    ]),
    sceneBaseDocument: { camera: { fovDegrees: 42 } },
    commitStageFormation: vi.fn<(formation: StageFormation) => boolean>(() => true),
    updateCustomModelTransform: vi.fn(),
    updateCustomModelPose: vi.fn(),
    groundSelectedEntity: vi.fn(),
    updateCameraLens: vi.fn(),
    applyCameraPreset: vi.fn(),
    focusSelectedEntity: vi.fn(),
    ...overrides,
  };
  const current = new Map<string, Group>();
  for (const model of host.customModels) {
    const root = new Group();
    rememberStageModelFootprint(root, new Box3(new Vector3(-0.2, 0, -0.2), new Vector3(0.2, 1.6, 0.2)));
    if (model.position) root.position.set(...model.position);
    if (model.rotation) root.rotation.set(...model.rotation);
    if (model.scale) root.scale.set(...model.scale);
    current.set(model.id, root);
  }
  return { primitiveObjectsRef: { current }, ...host };
}

describe("studio-unified-scene-graph-controller", () => {
  it.each(["left", "right"] as const)("휴대폰을 든 %s 손과 소품을 한 번에 기록한다", hand => {
    const commit = vi.fn<NonNullable<StudioUnifiedStageHostLike["commitStageHandProp"]>>(() => true);
    const host = makeHost({ commitStageHandProp: commit });
    expect(gripStageHandProp(host, "actor-a", "prop-phone", phoneId, hand)).toBe(true);
    expect(commit).toHaveBeenCalledOnce();
    expect(commit).toHaveBeenCalledWith({
      actorId: "actor-a", actorModelId: "stage-vrm-lumi", propId: "prop-phone", propModelId: phoneId, assetId: phoneId, hand,
    });
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(host.updateCustomModelPose).not.toHaveBeenCalled();
  });

  it("원고 배우가 들고 있는 인스턴스만 자동 정렬과 다른 배우의 쥐기에서 제외한다", () => {
    const commit = vi.fn(() => true);
    const heldArtwork = { propNodeId: "prop-phone", hash: "sha256:" + "a".repeat(64), side: "left" };
    const host = makeHost({ sharedCharacters: [{ ...linked, heldArtwork }], commitStageHandProp: commit });
    const prop = host.customModels.find(model => model.id === heldArtwork.propNodeId);
    if (!prop) throw new Error("소품 누락");
    host.customModels.push({ ...prop, id: "other-phone" });
    const tree = buildUnifiedSceneGraphTree(host);
    expect(tree.nodes["prop-phone"]?.locked).toBe(true);
    expect(tree.nodes["other-phone"]?.locked).toBe(false);
    expect(tree.nodes["actor-a"]?.locked).toBe(false);
    expect(gripStageHandProp(host, "actor-a", "prop-phone", phoneId, "right")).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    expect(gripStageHandProp(host, "actor-a", "other-phone", phoneId, "right")).toBe(true);
    expect(commit).toHaveBeenCalledOnce();
    host.sharedCharacters = [];
    expect(buildUnifiedSceneGraphTree(host).nodes["prop-phone"]?.locked).toBe(false);
  });

  it("정밀 쥐기를 지원하지 않는 인체 리그는 기존 손 위치 맞추기를 쓴다", () => {
    const host = makeHost();
    expect(bindStagePropToCharacterSocket(host, phoneId, "actor-a", "leftHand").ok).toBe(true);
    expect(host.updateCustomModelTransform).toHaveBeenCalled();
  });

  it("원고를 다시 열어도 정렬은 손에 쥔 폰의 부모만 옮기며 구도는 폰의 월드 위치를 쓴다", () => {
    const host = makeHost();
    const models = host.customModels.map(item => item.id === "prop-phone" ? {
      ...item, position: [0.2, 0.85, 0.12] as const, parentId: "actor-a", handGrip: { side: "left" as const },
    } : item);
    const tree = buildUnifiedSceneGraphTree({ ...host, customModels: models });
    expect(tree.nodes["group:props"]?.childIds).not.toContain("prop-phone");
    expect(tree.nodes["actor-a"]?.childIds).toContain("prop-phone");
    expect(tree.nodes["prop-phone"]?.gripSide).toBe("left");
    expect(tree.nodes["prop-phone"]?.position[1]).toBeCloseTo(1.2);
    for (const action of ["ground-floor", "side-by-side", "bounding-separation"] as const) {
      expect(planUnifiedSceneLayoutAction(tree, action).patches.some(p => p.nodeId === "prop-phone")).toBe(false);
    }
  });

  it.each([true, false])("잠긴 소품의 순서와 무관하게 다른 손만 분리한다 · 잠긴 쪽 먼저 %s", lockedFirst => {
    const actor = makeHost().selectedCustomModel;
    const phone = { id: "phone", modelId: phoneId, parentId: actor.id, handGrip: { side: "left" as const } };
    const cup = { id: "cup", modelId: "meshy-prop-iced-coffee-cup", parentId: actor.id,
      handGrip: { side: "right" as const }, locked: true };
    const commit = vi.fn(() => true);
    const host = makeHost({
      commitStageHandProp: commit, customModels: [actor, ...lockedFirst ? [cup, phone] : [phone, cup]],
    });
    const tree = buildUnifiedSceneGraphTree(host);
    expect(tree.nodes[actor.id]?.locked).toBe(true);
    expect(tree.nodes[phone.id]?.locked).toBe(false);
    expect(gripStageHandProp(host, actor.id, cup.id, cup.modelId, "right", true)).toBe(false);
    expect(gripStageHandProp(host, actor.id, phone.id, phoneId, "right", true)).toBe(false);
    expect(gripStageHandProp(host, actor.id, phone.id, phoneId, "left", true)).toBe(true);
    const locked = makeHost({ commitStageHandProp: commit, customModels: [{ ...actor, locked: true }, cup, phone] });
    expect(gripStageHandProp(locked, actor.id, phone.id, phoneId, "left", true)).toBe(false);
    expect(commit).toHaveBeenCalledOnce();
  });

  it("관절을 확인할 수 없거나 인물이 바뀌면 추정 위치로 소품을 옮기지 않는다", () => {
    const commit = vi.fn(() => false);
    const sample = makeHost();
    const actor = { ...sample.selectedCustomModel, modelId: "lead", name: "하준" };
    const host = makeHost({
      commitStageHandProp: commit, selectedCustomModel: actor, customModels: [actor, ...sample.customModels.slice(1)],
      modelLibrary: [{ id: actor.modelId, contentHash: webtoonStageModel("hajun", "desktop").sha256 }],
    });
    expect(gripStageHandProp(host, "actor-a", "prop-phone", phoneId, "left")).toBe(false);
    expect(gripStageHandProp(host, "actor-b", "prop-phone", phoneId, "left")).toBe(false);
    expect(gripStageHandProp(host, "actor-a", "prop-phone", "meshy-prop-iced-coffee-cup", "left")).toBe(false);
    expect(bindStagePropToCharacterSocket(host, phoneId, "actor-a", "leftHand").ok).toBe(false);
    expect(commit).toHaveBeenCalledOnce();
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(host.updateCustomModelPose).not.toHaveBeenCalled();
  });

  it("캐릭터 + 3D 배경 + Meshy 소품 38종을 단일 통합 노드 트리로 구축하고 겹침을 검출한다", () => {
    const host = makeHost();
    const tree = buildUnifiedSceneGraphTree(host);

    expect(tree.propCatalogCount).toBe(43);
    expect(STUDIO_STAGE_MESHY_PROP_PACK).toHaveLength(41);
    expect(tree.environmentIds).toEqual(["prim:floor-1", "env-room"]);
    expect(tree.characterIds).toEqual(["actor-a", "actor-b"]);
    expect(tree.propIds).toEqual(["prop-phone"]);
    expect(tree.overlapCount).toBeGreaterThan(0);
    expect(tree.nodes["stage-root"]?.childIds).toEqual([
      "group:environments",
      "group:characters",
      "group:props",
    ]);
  });

  it("바닥 착지 · 제자리 정렬 · 마주 보기 · 겹침 분리 · 카메라 프레임 맞춤을 실행한다", () => {
    const host = makeHost();
    const tree = buildUnifiedSceneGraphTree(host);

    const grounded = planUnifiedSceneLayoutAction(tree, "ground-floor");
    expect(grounded.ok).toBe(true);
    for (const patch of grounded.patches) {
      expect(patch.position[1]).toBe(0);
    }

    const sideBySide = planUnifiedSceneLayoutAction(tree, "side-by-side", { spacingMeters: 1.0 });
    expect(sideBySide.overlapCountAfter).toBe(0);
    const actorPatches = sideBySide.patches.filter((p) => p.nodeId.startsWith("actor-"));
    expect(actorPatches[0]?.position).toEqual([-0.425, 0.35, 0.045]);
    expect(actorPatches[1]?.position).toEqual([0.575, 0.42, 0.045]);

    const face = applyUnifiedSceneLayoutAction(host, "face-each-other");
    expect(face.ok).toBe(true);
    expect(face.lighting?.lights).toHaveLength(3);
    expect(host.commitStageFormation).toHaveBeenCalledOnce();
    expect(host.commitStageFormation.mock.calls[0][0].models).toMatchObject([
      { id: "actor-a", after: { rotationY: Math.PI / 2, position: [-0.575, 0.35, 0.045] } },
      { id: "actor-b", after: { rotationY: -Math.PI / 2, position: [0.725, 0.42, 0.045] } },
    ]);
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();

    const separated = planUnifiedSceneLayoutAction(tree, "bounding-separation");
    expect(separated.overlapCountAfter).toBe(0);

    const framed = applyUnifiedSceneLayoutAction(host, "camera-fit");
    expect(framed.cameraFit).toBeDefined();
    expect(host.updateCameraLens).toHaveBeenCalledTimes(1);
    const applyLens = host.updateCameraLens.mock.calls[0]![0];
    expect(applyLens({ fovDegrees: 32, projection: "perspective", nearClip: 0.1 })).toEqual({
      position: framed.cameraFit!.position, target: framed.cameraFit!.target, fovDegrees: 42, projection: "perspective", nearClip: 0.1,
    });
    expect(applyLens({ projection: "orthographic" })).toMatchObject({ orthoHalfHeight: framed.cameraFit!.orthoHalfHeight });
    expect(host.applyCameraPreset).not.toHaveBeenCalled();
    expect(host.focusSelectedEntity).not.toHaveBeenCalled();
  });

  it("Meshy 소품(leftHand/rightHand/backSpine)을 캐릭터 소켓에 부착하고 앙상블 이동 시 함께 따라간다", () => {
    const host = makeHost({
      customModels: [
        ...withAccessories(),
        {
          id: "prop-backpack",
          modelId: "meshy-prop-school-backpack",
          name: "한국 교복 백팩",
          position: [0, 0, 0] as [number, number, number],
          rotation: [0, 0, 0] as [number, number, number],
          scale: [1, 1, 1] as [number, number, number],
        },
        {
          id: "prop-light",
          modelId: "meshy-prop-idol-lightstick",
          name: "아이돌 콘서트 응원봉",
          position: [0, 0, 0] as [number, number, number],
          rotation: [0, 0, 0] as [number, number, number],
          scale: [1, 1, 1] as [number, number, number],
        },
      ],
    });

    const rightBind = bindStagePropToCharacterSocket(host, "meshy-prop-clear-umbrella", "actor-a", "rightHand");
    const leftBind = bindStagePropToCharacterSocket(host, "meshy-prop-idol-lightstick", "actor-a", "leftHand");
    const backBind = bindStagePropToCharacterSocket(host, "meshy-prop-school-backpack", "actor-a", "backSpine");

    expect(rightBind).toMatchObject({ ok: true, propModelId: "prop-umbrella" });
    expect(leftBind).toMatchObject({ ok: true, propModelId: "prop-light" });
    expect(backBind).toMatchObject({ ok: true, propModelId: "prop-backpack" });
    if (!rightBind.ok || !leftBind.ok || !backBind.ok) throw new Error("장면의 소품을 연결하지 못했습니다.");
    expect(host.updateCustomModelPose).toHaveBeenCalled();

    const bindings = {
      [rightBind.propModelId]: rightBind.binding,
      [leftBind.propModelId]: leftBind.binding,
      [backBind.propModelId]: backBind.binding,
    };
    const treeWithSockets = buildUnifiedSceneGraphTree(host, bindings);
    expect(treeWithSockets.nodes["prop-backpack"]?.parentId).toBe("actor-a");
    const faceResult = planUnifiedSceneLayoutAction(treeWithSockets, "face-each-other");
    expect(faceResult.patches.some((p) => p.nodeId === "prop-umbrella")).toBe(true);
    expect(faceResult.patches.some((p) => p.nodeId === "prop-light")).toBe(true);
    expect(faceResult.patches.some((p) => p.nodeId === "prop-backpack")).toBe(true);
    host.updateCustomModelTransform.mockClear();
    host.commitStageFormation.mockReturnValue(false);
    const refused = applyUnifiedSceneLayoutAction(host, "face-each-other", bindings);
    expect(refused).toMatchObject({ ok: false, patches: [], overlapCountAfter: treeWithSockets.overlapCount });
    expect(host.commitStageFormation).toHaveBeenCalledOnce();
    expect(host.commitStageFormation.mock.calls[0][0].models.map(({ id }) => id))
      .toEqual(faceResult.patches.map(({ nodeId }) => nodeId));
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
  });
});

function withAccessories() {
  return makeHost().customModels.map(item => item.id === "prop-phone"
    ? { ...item, id: "prop-umbrella", modelId: "meshy-prop-clear-umbrella", name: "투명 비닐우산" }
    : item);
}

const backpack = STUDIO_STAGE_MESHY_PROP_PACK.find((entry) => entry.id === "meshy-prop-school-backpack")!;
const phoneId = "meshy-prop-handheld-smartphone";
const bag = { id: "instance-bag", modelId: "opfs-bag", name: "한국 교복 백팩 1" };
const actor = makeHost().customModels[0]!;
const linked = {
  elementId: "linked", label: "원고 인물", runtimeKey: "vrm-runtime", placementHash: "sha256:origin",
  stageTransform: { position: [0.05, 0.35, 0.04], rotationY: 0.35 },
};

describe("현재 배경 안에서 인물과 소품을 일괄 배치한다", () => {
  const meshes: Mesh<BoxGeometry, MeshBasicMaterial>[] = [];
  function box(width: number, height: number, depth: number, x: number, y: number, z: number) {
    const mesh = new Mesh(new BoxGeometry(width, height, depth), new MeshBasicMaterial());
    mesh.position.set(x, y, z);
    meshes.push(mesh);
    return mesh;
  }
  afterEach(() => {
    for (const mesh of meshes.splice(0)) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });

  function apartment() {
    const room = { id: "room", modelId: "ts-bg3d-compact_apartment_interior-v1", name: "실내", position: [4, 0.6, -3] as const };
    const root = new Group();
    root.position.set(...room.position);
    root.add(box(7, 0.2, 6, 0, 0.1, 0), box(7, 3.2, 0.1, 0, 1.6, -2.95), box(0.65, 0.16, 2, 0.5, 0.28, 0));
    const current = new Map([[room.id, root]]);
    const person = (id: string, x: number, y: number, offset = 0, footZ = 0) => {
      const group = new Group();
      const body = box(0.35, 1.6, 0.22, 0, 0.8 - offset, footZ);
      group.add(body);
      group.updateMatrixWorld();
      rememberStageModelFootprint(group, new Box3().setFromObject(body, true), body);
      group.position.set(x, y, -3);
      current.set(id, group);
      return { ...actor, id, position: [x, y, -3] as const };
    };
    return { room, person, primitiveObjectsRef: { current } };
  }

  it("높이를 바꾼 실내의 바닥과 단상에 각각 발을 맞추고 손에 든 소품은 측정과 독립 이동에서 뺀다", () => {
    const { room, person, primitiveObjectsRef } = apartment();
    const a = person("a", 3.1, 1.43, 0.32), b = person("b", 4.5, 1.21);
    const phone = { id: "phone", modelId: phoneId, parentId: "a", handGrip: { side: "right" }, position: [0.1, 0.5, 0] };
    const held = box(0.1, 0.1, 0.1, 0, -0.7, 0);
    held.userData.studioBg3dEntityId = phone.id;
    primitiveObjectsRef.current.get(a.id)?.add(held);
    const host = makeHost({ customModels: [a, b, room, phone], primitiveObjectsRef });
    const result = applyUnifiedSceneLayoutAction(host, "ground-floor");
    expect(result.ok).toBe(true);
    expect(result.patches.map(p => p.nodeId)).toEqual(["a", "b"]);
    expect(result.patches[0]?.position[1]).toBeCloseTo(1.12);
    expect(result.patches[1]?.position[1]).toBeCloseTo(0.96);
    expect(host.commitStageFormation).toHaveBeenCalledOnce();
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
  });

  it("나란히 옮길 때 지면에 닿은 발만 새 단상을 따르며 직접 띄운 인물은 드래그한 높이를 유지한다", () => {
    const { room, person, primitiveObjectsRef } = apartment();
    const a = person("a", 3.1, 1.324567), b = person("b", 4.9, 0.8);
    const host = makeHost({ customModels: [b, room, a], primitiveObjectsRef });
    const result = applyUnifiedSceneLayoutAction(host, "side-by-side");
    expect(result.patches.map(p => p.nodeId)).toEqual(["b", "a"]);
    expect(result.patches[0]?.position[0]).toBeCloseTo(4.475);
    expect(result.patches[0]?.position[1]).toBeCloseTo(0.96);
    expect(result.patches[1]?.position).toEqual([3.525, 1.324567, -3]);
    expect(host.commitStageFormation).toHaveBeenCalledOnce();
  });

  it("대화 방향만 바꿔도 피벗 밖의 발이 단상 위로 오면 높이를 맞춘다", () => {
    const { room, person, primitiveObjectsRef } = apartment();
    const a = person("a", 4, 0.8, 0, 0.45), b = person("b", 5.6, 0.8);
    const host = makeHost({ customModels: [a, room, b], primitiveObjectsRef });

    const result = applyUnifiedSceneLayoutAction(host, "face-each-other");
    const placement = result.patches.find(patch => patch.nodeId === a.id);
    expect(result.ok).toBe(true);
    expect(placement?.rotationY).toBeCloseTo(Math.PI / 2);
    expect(placement?.position[0]).toBe(4);
    expect(placement?.position[2]).toBe(-3);
    expect(placement?.position[1]).toBeCloseTo(0.96);
    expect(host.commitStageFormation).toHaveBeenCalledOnce();
  });

  it("이미 접지했으면 새 이력을 만들지 않고 실측할 수 없는 모델은 원점으로 내리지 않는다", () => {
    const { room, person, primitiveObjectsRef } = apartment();
    const a = person("a", 3.1, 1.12, 0.32);
    const host = makeHost({ customModels: [a, room], primitiveObjectsRef });
    expect(applyUnifiedSceneLayoutAction(host, "ground-floor")).toMatchObject({ ok: true, patches: [], summaryKo: expect.stringContaining("이미") });
    primitiveObjectsRef.current.delete(a.id);
    expect(applyUnifiedSceneLayoutAction(host, "ground-floor")).toMatchObject({ ok: false, patches: [] });
    expect(applyUnifiedSceneLayoutAction({ ...host, primitiveObjectsRef: undefined }, "ground-floor")).toMatchObject({ ok: false, patches: [] });
    expect(host.commitStageFormation).not.toHaveBeenCalled();
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
  });

  it("배경을 드래그한 직후에는 현재 행렬로 단상 높이를 다시 읽고 바뀐 축만 기록한다", () => {
    const { room, person, primitiveObjectsRef } = apartment();
    const a = person("a", 6.5, 1.7);
    primitiveObjectsRef.current.get(room.id)?.position.set(6, 0.8, -3);
    const host = makeHost({
      primitiveObjectsRef, getCustomModels: () => [a, { ...room, position: [6, 0.8, -3] }],
    });
    const result = applyUnifiedSceneLayoutAction(host, "ground-floor");
    expect(result.patches).toHaveLength(1);
    expect(result.patches[0]?.position[1]).toBeCloseTo(1.16);
    expect(host.updateCustomModelTransform).toHaveBeenCalledExactlyOnceWith(a.id, "position", 1, result.patches[0]?.position[1]);
  });

  it("잠긴 소켓 소품을 분리하거나 숨긴 부모의 자식 좌표를 월드 위치로 저장하지 않는다", () => {
    const attachment = bindStagePropToCharacterSocket(makeHost({ customModels: [actor, bag] }), backpack.id, actor.id);
    if (!attachment.ok) throw new Error(attachment.summaryKo);
    const host = makeHost({
      customModels: [actor, { ...bag, locked: true }, { ...actor, id: "child", parentId: "shelf" }, { ...actor, id: "hidden" }],
      effectivelyVisibleLayerIds: new Set([actor.id, bag.id, "child"]),
    });
    const bindings = { [bag.id]: attachment.binding };
    for (const action of ["ground-floor", "side-by-side", "face-each-other"] as const) {
      expect(applyUnifiedSceneLayoutAction(host, action, bindings)).toMatchObject({ ok: false, patches: [] });
    }
    expect(host.commitStageFormation).not.toHaveBeenCalled();
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
  });

  it("세 사람이 한곳에 겹치면 중심을 유지하며 서로를 보고 다음 실행에서도 같은 구도를 쓴다", () => {
    const cast = [0.6, 0.9, 0.7].map((y, index) => ({ ...actor, id: String(index), position: [4, y, -3] }));
    const first = applyUnifiedSceneLayoutAction(makeHost({ customModels: cast }), "face-each-other");
    expect(first.patches).toHaveLength(3);
    expect(first.overlapCountAfter).toBe(0);
    expect(first.patches.map(p => p.position[1])).toEqual([0.6, 0.9, 0.7]);
    expect(first.patches.reduce((sum, p) => sum + p.position[2], 0)).toBeCloseTo(-9);
    expect(first.patches[1]?.rotationY).toBe(Math.PI);
    const models = first.patches.map(p => ({ ...actor, id: p.nodeId, position: p.position, rotation: [0, p.rotationY, 0] }));
    const updated = makeHost({ customModels: models });
    const second = applyUnifiedSceneLayoutAction(updated, "face-each-other");
    expect(second.patches).toEqual(first.patches);
    const lagging = updated.primitiveObjectsRef.current.get(models[0].id);
    if (!lagging) throw new Error("장면 인물 누락");
    lagging.rotation.y = 0;
    expect(applyUnifiedSceneLayoutAction(updated, "face-each-other")).toMatchObject({ ok: false, patches: [] });
    expect(updated.commitStageFormation).toHaveBeenCalledOnce();
  });

  it("연동 VRM은 현재 원고의 발과 신발 간격을 사용하고 예전 배치의 실측값으로 쓰지 않는다", () => {
    const { room, person, primitiveObjectsRef } = apartment();
    const a = person("a", 4.5, 1.22);
    const stageTransform = { position: [3, 1.18, -3], rotationY: 0.35 } as const;
    const placementHash = studioShared3dCharacterStageTransformHash(stageTransform);
    const character = { ...linked, stageTransform, placementHash, modelRuntimeKey: "model-vrm" };
    const measurement = resolveStudioBg3dSharedCharacterGrounding({
      identity: { elementId: linked.elementId, modelRuntimeKey: character.modelRuntimeKey, placementHash },
      placementY: 1.18, anchors: [{ kind: "left-foot", point: [3, 1.05, -3] }], options: { soleClearanceMeters: 0.02 },
      surfaceHit: { source: "background-surface", targetEntityId: room.id, point: [3, 0.8, -3], normal: [0, 1, 0] },
    });
    expect(measurement.ok).toBe(true);
    const host = makeHost({
      customModels: [room, a], primitiveObjectsRef, sharedCharacters: [character],
      sharedCharacterGroundings: { [character.runtimeKey]: measurement },
    });
    expect(applyUnifiedSceneLayoutAction(host, "ground-floor").ok).toBe(true);
    expect(host.commitStageFormation.mock.calls[0]?.[0].linked[0]?.after.position[1]).toBeCloseTo(0.95);
    const commitSharedCharacterTransform = vi.fn(() => ({ ok: true }));
    const platform = makeHost({ ...host, primitives: [{ id: room.id }], customModels: [], commitSharedCharacterTransform });
    expect(applyUnifiedSceneLayoutAction(platform, "ground-floor").patches[0]?.position[1]).toBeCloseTo(0.95);
    expect(commitSharedCharacterTransform).toHaveBeenCalledOnce();
    const stale = makeHost({ ...host, sharedCharacters: [{ ...character, modelRuntimeKey: "other" }] });
    expect(applyUnifiedSceneLayoutAction(stale, "ground-floor")).toMatchObject({ ok: false, patches: [] });
    expect(host.commitStageFormation).toHaveBeenCalledOnce();
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
  });

  it("회전한 카메라에서 좌우 순서와 그룹 중심을 유지하고 마주 볼 때 현재 좌표는 바꾸지 않는다", () => {
    const first = { ...actor, position: [3, 1.234567, -5] };
    const second = { ...actor, id: "other", position: [5, 0.8, -1] };
    const host = makeHost({
      customModels: [first, second],
      viewportApiRef: { current: { readFramingState: () => ({ view: { position: [10, 2, -3], target: [4, 1, -3] } }) } },
    });
    const aligned = applyUnifiedSceneLayoutAction(host, "side-by-side");
    expect(aligned.patches).toMatchObject([
      { position: [4, 1.234567, -3.475], rotationY: Math.PI / 2 },
      { position: [4, 0.8, -2.525], rotationY: Math.PI / 2 },
    ]);
    const face = applyUnifiedSceneLayoutAction(host, "face-each-other");
    expect(face.patches).toMatchObject([
      { position: first.position, rotationY: Math.atan2(2, 4) },
      { position: second.position, rotationY: Math.atan2(-2, -4) },
    ]);
  });

  it.each(["side-by-side", "ground-floor", "face-each-other"] as const)("%s 명령은 원고 잠금과 일괄 저장 거부를 개별 수정으로 우회하지 않는다", action => {
    const host = makeHost();
    host.commitStageFormation.mockReturnValue(false);
    expect(applyUnifiedSceneLayoutAction(host, action)).toMatchObject({ ok: false, patches: [] });
    expect(applyUnifiedSceneLayoutAction({ ...host, frozenCut: true }, action)).toMatchObject({ ok: false, patches: [] });
    expect(host.commitStageFormation).toHaveBeenCalledOnce();
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
  });
});

describe("장면 개체와 보관함 파일의 연결", () => {
  it.each([
    { name: "여행 가방", row: { name: "백팩 파일", contentHash: `sha256:${backpack.sha256}` } },
    { name: "여행 가방", row: { name: "백팩 파일", contentHash: backpack.sha256.toUpperCase() } },
    { name: "한국 교복 백팩 1", row: { name: "가방.glb" } },
    { name: "Korean School Backpack 12", row: { name: "bag.glb" } },
    { name: "가방", row: { name: "meshy-prop-school-backpack.glb" } },
    { name: "meshy-prop-school-backpack.glb 2", row: { name: "bag.glb" } },
  ])("보관함 파일과 개체를 정확히 연결한다 ($name)", ({ name, row }) => {
    const host = makeHost({
      customModels: [actor, { ...bag, name }],
      modelLibrary: [{ id: bag.modelId, ...row }],
    });
    const result = bindStagePropToCharacterSocket(host, backpack.id, actor.id);
    expect(result).toMatchObject({ ok: true, propModelId: bag.id });
    if (!result.ok) throw new Error(result.summaryKo);
    expect(host.updateCustomModelTransform).toHaveBeenCalledTimes(4);
    expect(host.updateCustomModelTransform).toHaveBeenCalledWith(bag.id, "position", 1, result.worldPosition[1]);
    expect(host.updateCustomModelPose).not.toHaveBeenCalled();
    const tree = buildUnifiedSceneGraphTree(host, { [result.propModelId]: result.binding });
    expect(tree.nodes[actor.id]?.childIds).toEqual([bag.id]);
    expect(tree.nodes["group:props"]?.childIds).toEqual([]);
    expect(tree.nodes[bag.id]?.propAssetId).toBe(backpack.id);
  });

  it("복제한 소품은 개체를 명시해야 하며 저장 ID나 다른 종류를 대신 사용하지 않는다", () => {
    const clone = { ...bag, id: "copy-bag", name: "한국 교복 백팩 2" };
    const host = makeHost({ customModels: [actor, bag, clone] });
    expect(bindStagePropToCharacterSocket(host, backpack.id, actor.id).ok).toBe(false);
    expect(bindStagePropToCharacterSocket(host, backpack.id, actor.id, undefined, bag.modelId).ok).toBe(false);
    expect(bindStagePropToCharacterSocket(host, phoneId, actor.id, undefined, clone.id).ok).toBe(false);
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(bindStagePropToCharacterSocket(host, backpack.id, actor.id, undefined, clone.id)).toMatchObject({
      ok: true, propModelId: clone.id,
    });
    expect(host.updateCustomModelTransform.mock.calls.map(([id]) => id)).toEqual(Array(4).fill(clone.id));
  });

  it.each([
    { customModels: [actor] },
    { customModels: [actor, { ...bag, id: actor.id }] },
    { customModels: [actor, { ...bag, modelId: "" }] },
    { customModels: [actor, { ...bag, name: "한국 교복 백팩 보관함 1" }] },
    { customModels: [actor, { ...bag, modelId: phoneId }] },
    { customModels: [actor, { ...bag, visible: false }] },
    { customModels: [actor, { ...bag, locked: true }] },
    { customModels: [actor, { ...bag, position: [0, Infinity, 0] }] },
    { customModels: [{ ...actor, locked: true }, bag] },
    { customModels: [{ ...actor, visible: false }, bag] },
    { getCustomModels: () => [actor] },
    { modelLibrary: [{ id: bag.modelId, contentHash: `sha256:${"0".repeat(64)}` }] },
    { modelLibrary: [{ id: bag.modelId, canUse: false }] },
    { modelLibrary: [{ id: bag.modelId }, { id: bag.modelId }] },
    { failedCloneIds: new Set([bag.id]) },
    { readyCloneIds: new Set([actor.id]) },
    { genericModelClassifications: new Map([[actor.modelId, "character"], [bag.modelId, "character"]]) },
    { isCapturing: true },
    { isRestoringScene: true },
    { modelRenderer: null },
  ])("누락·모호함·잠금·불일치 상태에는 소품과 포즈를 그대로 둔다 (#%#)", (overrides) => {
    const host = makeHost({ customModels: [actor, bag], ...overrides });
    expect(bindStagePropToCharacterSocket(host, backpack.id, actor.id)).toMatchObject({ ok: false });
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(host.updateCustomModelPose).not.toHaveBeenCalled();
  });

  it("허용되지 않는 위치나 없는 인물은 소품이나 손가락을 바꾸지 않는다", () => {
    const host = makeHost();
    expect(bindStagePropToCharacterSocket(host, phoneId, actor.id, "floorSnap").ok).toBe(false);
    expect(bindStagePropToCharacterSocket(host, phoneId, "env-room").ok).toBe(false);
    expect(bindStagePropToCharacterSocket(host, phoneId, "prop-phone").ok).toBe(false);
    expect(bindStagePropToCharacterSocket(host, phoneId, "missing").ok).toBe(false);
    expect(bindStagePropToCharacterSocket(host, "missing", actor.id).ok).toBe(false);
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(host.updateCustomModelPose).not.toHaveBeenCalled();
  });

  it("이동 기능이 없거나 호스트가 거부하면 성공이나 포즈 변경을 남기지 않는다", () => {
    for (const update of [undefined, vi.fn(() => false), vi.fn(() => { throw new Error("편집 중단"); })]) {
      const host = makeHost({ updateCustomModelTransform: update, commitStageFormation: undefined });
      expect(bindStagePropToCharacterSocket(host, phoneId, actor.id).ok).toBe(false);
      expect(applyUnifiedSceneLayoutAction(host, "ground-floor")).toMatchObject({ ok: false, patches: [] });
      expect(host.updateCustomModelPose).not.toHaveBeenCalled();
    }
  });

  it("연결된 개체가 교체되거나 인물이 사라지면 이전 연결을 그래프에 남기지 않는다", () => {
    const host = makeHost({ customModels: withAccessories() });
    const result = bindStagePropToCharacterSocket(host, "meshy-prop-clear-umbrella", actor.id);
    if (!result.ok) throw new Error(result.summaryKo);
    const bindings = { [result.propModelId]: result.binding };
    const replaced = makeHost({ customModels: [actor, { ...bag, id: result.propModelId }] });
    const removed = makeHost({ customModels: host.customModels.slice(1) });
    for (const changed of [replaced, removed]) {
      const tree = buildUnifiedSceneGraphTree(changed, bindings);
      expect(tree.nodes[result.propModelId]?.socketBinding).toBeUndefined();
      expect(tree.nodes["group:props"]?.childIds).toContain(result.propModelId);
    }
  });
});

describe("장면 일괄 배치의 권한과 실제 결과", () => {
  it("프로필과 표시명이 달라도 같은 웹툰 배경은 고정하고 실제 등장인물만 정렬한다", () => {
    const station = webtoonStageModel("station", "desktop");
    const garden = webtoonStageModel("garden", "mobile");
    const seoyun = webtoonStageModel("seoyun", "mobile");
    const host = makeHost({
      customModels: [
        { id: "bus", modelId: "storage-1", name: "거리" },
        { id: "stall", modelId: "storage-2", name: "꽃집" },
        { id: "machine", modelId: "webtoon-mint", name: "달빛 자판기 1" },
        { id: "girl", modelId: "storage-3", name: "주인공", position: [0, 0.12, 0] },
        { id: "boy", modelId: "storage-4", name: "도진 1", position: [0, 0.14, 0] },
      ],
      modelLibrary: [
        { id: "storage-1", contentHash: `sha256:${station.sha256}` },
        { id: "storage-2", contentHash: `sha256:${garden.sha256}` },
        { id: "storage-3", contentHash: `sha256:${seoyun.sha256}` },
      ],
    });
    const tree = buildUnifiedSceneGraphTree(host);
    expect(tree.environmentIds).toEqual(["prim:floor-1", "bus", "stall", "machine"]);
    expect(tree.characterIds).toEqual(["girl", "boy"]);
    for (const action of ["ground-floor", "side-by-side", "face-each-other", "bounding-separation"] as const) {
      const result = applyUnifiedSceneLayoutAction(host, action);
      expect(result.patches.map(({ nodeId }) => nodeId)).toEqual(["girl", "boy"]);
    }
    expect(host.commitStageFormation).toHaveBeenCalledTimes(4);
    expect(host.commitStageFormation.mock.calls[3]?.[0].models.map(item => item.id)).toEqual(["girl", "boy"]);
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(host.groundSelectedEntity).not.toHaveBeenCalled();
  });

  it.each([
    { sharedCharacters: [{ ...linked, locked: true }] },
    { sharedCharacterCaptureElementIds: [] },
    { sharedCharacterStatuses: {} },
    { sharedCharacterStatuses: { linked: "unavailable" } },
    { sharedCharacterStatuses: { [linked.runtimeKey]: "loading" } },
    { sharedStageUpdateBlockedReason: "공유 배치 변경 불가" },
  ])("원고가 고정됐거나 인물을 편집할 수 없으면 소품을 붙이거나 정렬하지 않는다 (#%#)", (blocked) => {
    const commit = vi.fn();
    const host = makeHost({
      customModels: [actor, bag], sharedCharacters: [linked], commitSharedCharacterTransform: commit, ...blocked,
    });
    expect(bindStagePropToCharacterSocket(host, backpack.id, linked.elementId).ok).toBe(false);
    expect(applyUnifiedSceneLayoutAction(host, "face-each-other").ok).toBe(false);
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    for (const action of ["ground-floor", "side-by-side", "bounding-separation"] as const) {
      const result = applyUnifiedSceneLayoutAction(host, action);
      expect(result.ok).toBe(true);
      expect(result.patches.map(({ nodeId }) => nodeId)).not.toContain(linked.elementId);
    }
    expect(commit).not.toHaveBeenCalled();
  });

  it("잠긴 인물과 연결된 소품은 그대로 두고 겹친 인물만 같은 높이에서 분리한다", () => {
    const linkedProp = bindStagePropToCharacterSocket(makeHost({ customModels: withAccessories() }), "meshy-prop-clear-umbrella", actor.id);
    if (!linkedProp.ok) throw new Error(linkedProp.summaryKo);
    const bindings = { [linkedProp.propModelId]: linkedProp.binding };
    const host = makeHost({
      customModels: [{ ...actor, locked: true }, ...withAccessories().slice(1)],
    });
    const result = applyUnifiedSceneLayoutAction(host, "bounding-separation", bindings);
    expect(result.overlapCountAfter).toBe(0);
    expect(result.patches.map(({ nodeId }) => nodeId)).toEqual(["actor-b"]);
    expect(result.patches[0]?.position[1]).toBe(0.42);
    expect(new Set(host.updateCustomModelTransform.mock.calls.map(([id]) => id))).toEqual(new Set(["actor-b"]));
  });

  it("잠긴 개체와 자유 소품까지 포함해 배치 후 남은 겹침을 다시 계산한다", () => {
    const host = makeHost({
      customModels: [actor, { ...actor, id: "fixed", position: [0, 0, 0], locked: true }],
    });
    const tree = buildUnifiedSceneGraphTree(host);
    const arranged = planUnifiedSceneLayoutAction(tree, "side-by-side");
    expect(arranged.patches.map(({ nodeId }) => nodeId)).toEqual([actor.id]);
    expect(arranged.overlapCountAfter).toBe(1);
    const locked = makeHost({ customModels: host.customModels.map((item) => ({ ...item, locked: true })) });
    expect(applyUnifiedSceneLayoutAction(locked, "bounding-separation")).toMatchObject({ ok: false, patches: [], overlapCountAfter: 1 });
    expect(locked.updateCustomModelTransform).not.toHaveBeenCalled();
  });

  it("원고 측이 변경을 거부하면 다른 소품과 인물을 이동시키지 않고 거부 이유를 반환한다", () => {
    const commit = vi.fn(() => ({ ok: false, code: "locked-source", message: "원고 레이어 잠김" }));
    const host = makeHost({ sharedCharacters: [linked], commitSharedCharacterTransform: commit, commitStageFormation: undefined });
    const result = applyUnifiedSceneLayoutAction(host, "side-by-side");
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({
      elementId: linked.elementId, expectedRuntimeKey: linked.runtimeKey, expectedPlacementHash: linked.placementHash,
    }));
    expect(result).toMatchObject({ ok: false, patches: [], summaryKo: "원고 레이어 잠김" });
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(applyUnifiedSceneLayoutAction(makeHost({ sharedCharacters: [linked] }), "ground-floor").ok).toBe(false);
  });

  it("원고 일부만 배치된 경우 실제로 반영된 변경만 돌려준다", () => {
    const commit = vi.fn().mockReturnValueOnce({ ok: true }).mockReturnValueOnce({ ok: false, message: "원본 변경" });
    const host = makeHost({ sharedCharacters: [linked, { ...linked, elementId: "second" }], commitSharedCharacterTransform: commit, commitStageFormation: undefined });
    const result = applyUnifiedSceneLayoutAction(host, "side-by-side");
    expect(result.ok).toBe(false);
    expect(result.patches.map(({ nodeId }) => nodeId)).toEqual([linked.elementId]);
    expect(result.summaryKo).toContain("원본 변경");
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
  });

  it("카메라 배치가 거부되거나 프레임에 담을 개체가 없으면 기존 화면을 유지한다", () => {
    const host = makeHost({ updateCameraLens: vi.fn(() => false) });
    expect(applyUnifiedSceneLayoutAction(host, "camera-fit").ok).toBe(false);
    expect(host.focusSelectedEntity).not.toHaveBeenCalled();
    expect(host.applyCameraPreset).not.toHaveBeenCalled();
    const empty = makeHost({ customModels: [] });
    expect(applyUnifiedSceneLayoutAction(empty, "camera-fit").ok).toBe(false);
    expect(empty.updateCameraLens).not.toHaveBeenCalled();
  });
});
