import { BoxGeometry, Group, Mesh, PerspectiveCamera, Scene } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { beforeAll, describe, expect, it, vi } from "vitest";

import {
  computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize, type BgCustomModelInstance,
} from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { planStageFormationModels, type StageFormation } from "./studio-stage-formation";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { placedWorkshopSeat } from "./studio-stage-seat.test-fixture";
import { measureStageSeatSupport } from "./studio-stage-seat-support";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import {
  applyUnifiedSceneLayoutAction, buildUnifiedSceneGraphTree, planUnifiedSceneLayoutAction,
  type UnifiedSceneSocketBinding,
} from "./studio-unified-scene-graph-controller";

let source: Awaited<ReturnType<typeof loadStageActor>>;
beforeAll(async () => { source = await loadStageActor("seoyun", "mobile"); });

const stool = webtoonStageModel("linden-stool", "desktop");
const tea = webtoonStageModel("linden-tea", "mobile");
const bag = STUDIO_STAGE_MESHY_PROP_PACK.find(item => item.id === "meshy-prop-school-backpack")!;
const binding = (actorId: string): UnifiedSceneSocketBinding => ({
  actorId, propAssetId: bag.id, socketSlot: "backSpine", localOffsetMeters: bag.socketBinding!.localOffsetMeters,
});

function model(id: string, modelId: string, x = 0): BgCustomModelInstance {
  return { ...createBgCustomModelInstance(modelId, 0), id, position: [x, 0, 0] };
}

/** 실제 착석 스킨을 복제하고, 집기 메시의 원점은 좌판 중심이 아닌 바닥에 둔다. */
function room(pair = false) {
  const customModels: BgCustomModelInstance[] = [];
  const current = new Map<string, Group>();
  const add = (item: BgCustomModelInstance, body: Group) => {
    current.set(item.id, body);
    customModels.push(item);
    return item;
  };
  const fixture = (id: string, asset: string, x: number, height: number) => {
    const mesh = new Mesh(new BoxGeometry(0.4, height, 0.4));
    mesh.position.y = height / 2;
    const body = new Group().add(mesh);
    body.position.x = x;
    return add(model(id, asset, x), body);
  };
  const place = (id: string, x: number, yaw: number) => {
    const root = clone(source.root);
    const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
    root.scale.setScalar(normalizationScale);
    root.updateMatrixWorld(true);
    const item = placeStudioBg3dImportedModel(model(id, source.entry.id),
      { root, normalizationScale, joints: collectStudioBg3dThreeJoints(root) }, undefined, {
        classification: "character", heightMeters: source.entry.defaultHeightMeters ?? undefined,
        poseId: "chair-seated", position: [0, 0, 0], rotationYRadians: yaw,
      });
    const body = new Group().add(root);
    body.rotation.set(...item.rotation);
    body.scale.set(...item.scale);
    createStudioBg3dThreePoseController(root).applyFromRestPose(item.pose);
    body.updateMatrixWorld(true);
    const seat = measureStageSeatSupport(root);
    if (!seat) throw new Error("좌판 접점 누락");
    body.position.set(x - seat.center[0], -seat.floorY, -seat.center[2]);
    body.updateMatrixWorld(true);
    add({ ...item, position: body.position.toArray() }, body);
    const height = seat.center[1] - seat.floorY;
    fixture(id + "-chair", stool.id, x, height);
    return height;
  };
  const height = place("lead", pair ? -0.65 : 0, Math.PI / 2);
  if (pair) {
    place("friend", 0.65, -Math.PI / 2);
    fixture("tea", tea.id, 0, height * 1.74);
  }
  const host = {
    customModels, primitiveObjectsRef: { current },
    modelLibrary: [stool, tea, source.entry].map(entry => ({ id: entry.id, contentHash: "sha256:" + entry.sha256 })),
    commitStageFormation: vi.fn<(_: StageFormation) => boolean>(() => true),
    updateCustomModelTransform: vi.fn(),
  };
  return { host, current, add };
}

describe("앉은 사람을 보존하는 장면 겹침 분리", () => {
  it.each([false, true])("착석과 연결된 소품은 겹침으로 세지 않고 원래 인물 위치로 조명을 계산한다 · 맞은편 %s", pair => {
    const { host, add } = room(pair);
    add(model("bag", bag.id), new Group());
    const bindings = { bag: binding("lead") };
    const tree = buildUnifiedSceneGraphTree(host, bindings);
    expect(tree.overlapCount).toBe(0);
    const result = applyUnifiedSceneLayoutAction(host, "bounding-separation", bindings);
    expect(result).toMatchObject({ ok: true, patches: [], overlapCountAfter: 0 });
    const xs = tree.characterIds.map(id => tree.nodes[id].position[0]);
    expect(result.lighting?.ensembleCentroid[0]).toBeCloseTo(xs.reduce((sum, x) => sum + x, 0) / xs.length);
    expect(result.lighting?.lights).toHaveLength(3);
    expect(host.commitStageFormation).not.toHaveBeenCalled();
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
  });

  it.each([false, true])("작업 의자와 기존 의자 사이의 찻상을 한 자리로 묶고 분리할 때 가구를 옮기지 않는다 · 가방 동반 %s", async withBag => {
    const { host, current, add } = room(true);
    const lead = current.get("lead");
    const seat = lead && measureStageSeatSupport(lead);
    if (!seat) throw new Error("주연의 좌판을 찾지 못했습니다.");
    const { entry, model: chair, group } = await placedWorkshopSeat({ ...seat, rotationY: -0.91 });
    const index = host.customModels.findIndex(item => item.id === "lead-chair");
    host.customModels[index] = { ...chair, id: "lead-chair" };
    current.set("lead-chair", group);
    host.modelLibrary.push({ id: entry.id, contentHash: "sha256:" + entry.sha256 });
    expect(buildUnifiedSceneGraphTree(host, {}).overlapCount).toBe(0);
    expect(applyUnifiedSceneLayoutAction(host, "bounding-separation", {})).toMatchObject({ ok: true, patches: [] });
    expect(host.commitStageFormation).not.toHaveBeenCalled();
    const visitor = add(model("visitor", "stage-vrm-robert"), new Group());
    const bindings: Record<string, UnifiedSceneSocketBinding> = {};
    if (withBag) {
      add(model("bag", bag.id), new Group());
      bindings.bag = binding(visitor.id);
    }
    const result = applyUnifiedSceneLayoutAction(host, "bounding-separation", bindings);
    expect(result).toMatchObject({ ok: true, overlapCountAfter: 0 });
    // 한 명만 움직이면 바뀐 축만 갱신하고, 연결된 가방도 움직이면 한 번에 되돌릴 수 있게 기록한다.
    if (!withBag) {
      expect(result.patches.map(item => item.nodeId)).toEqual(["visitor"]);
      expect(host.commitStageFormation).not.toHaveBeenCalled();
      const [patch] = result.patches;
      expect(host.updateCustomModelTransform).toHaveBeenCalled();
      expect(host.updateCustomModelTransform.mock.calls).toEqual(patch.position.flatMap((value, axis) =>
        value === visitor.position[axis] ? [] : [[visitor.id, "position", axis, value]]));
      return;
    }
    expect(result.patches.map(item => item.nodeId)).toEqual(["visitor", "bag"]);
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    expect(host.commitStageFormation).toHaveBeenCalledOnce();
    const formation = host.commitStageFormation.mock.calls[0][0];
    const after = planStageFormationModels(host.customModels, formation.models, "redo", {});
    if (!after) throw new Error("겹침 분리 실패");
    expect(after.filter(item => item.id !== visitor.id && item.id !== "bag"))
      .toEqual(host.customModels.filter(item => item.id !== visitor.id && item.id !== "bag"));
    expect(planStageFormationModels(after, formation.models, "undo", {})).toEqual(host.customModels);
  });

  it("의자와 찻상 사이에 선 인물과 가방만 한 번에 옮기고 되돌린다", () => {
    const { host, current, add } = room(true);
    add(model("visitor", "stage-vrm-robert"), new Group());
    add(model("bag", bag.id), new Group());
    const bindings = { bag: binding("visitor") };
    const tree = buildUnifiedSceneGraphTree(host, bindings);
    expect(tree.overlapCount).toBe(1);
    const result = applyUnifiedSceneLayoutAction(host, "bounding-separation", bindings);
    expect(result).toMatchObject({ ok: true, overlapCountAfter: 0 });
    expect(result.patches.map(patch => patch.nodeId)).toEqual(["visitor", "bag"]);
    expect(host.commitStageFormation).toHaveBeenCalledOnce();
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
    const formation = host.commitStageFormation.mock.calls[0][0];
    const after = planStageFormationModels(host.customModels, formation.models, "redo", {});
    if (!after) throw new Error("배치 실패");
    expect(planStageFormationModels(after, formation.models, "undo", {})).toEqual(host.customModels);
    for (const item of after) current.get(item.id)?.position.set(...item.position);
    const updated = { ...host, customModels: after };
    expect(buildUnifiedSceneGraphTree(updated, bindings).overlapCount).toBe(0);
    expect(applyUnifiedSceneLayoutAction(updated, "bounding-separation", bindings).patches).toEqual([]);
    expect(host.commitStageFormation).toHaveBeenCalledOnce();
  });

  it("잠긴 소켓 소품과 그 인물을 고정하고 자유 소품만 옮긴다", () => {
    const { host, add } = room();
    add({ ...model("bag", bag.id), locked: true }, new Group());
    add(model("cup", "meshy-prop-iced-coffee-cup"), new Group());
    const bindings = { bag: binding("lead") };
    const tree = buildUnifiedSceneGraphTree(host, bindings);
    expect(tree.nodes.lead.locked).toBe(true);
    expect(tree.overlapCount).toBe(1);
    const result = planUnifiedSceneLayoutAction(tree, "bounding-separation");
    expect(result.overlapCountAfter).toBe(0);
    expect(result.patches.map(patch => patch.nodeId)).toEqual(["cup"]);
  });

  it("원고의 주연과 상대역, 양쪽 좌판과 찻상은 그대로 두고 추가된 인물만 옮긴다", () => {
    const { host, current, add } = room(true);
    const [lead] = host.customModels.splice(0, 1);
    const { characters: [hero] } = createStudioShared3dSceneSession([{
      elementId: "hero", scene: createStudioVrmSceneDocument(), label: "주연",
      stageTransform: { position: lead.position, rotationY: lead.rotation[1] },
    }]);
    if (!hero) throw new Error("원고 인물 누락");
    add(model("visitor", "stage-vrm-robert"), new Group());
    const camera = new PerspectiveCamera();
    new Scene().add(camera, ...current.values());
    const body = current.get(lead.id)!;
    body.userData.studioShared3dCharacterElementId = hero.elementId;
    const remove = registerStudioSixPassActor(body, hero);
    if (!remove) throw new Error("원고 인물을 장면에 등록하지 못했습니다.");
    const linked = {
      ...host, captureRef: { current: { camera } },
      sharedCharacters: [hero], sharedCharacterCaptureElementIds: [hero.elementId],
      sharedCharacterStatuses: { [hero.runtimeKey]: "ready" as const }, commitSharedCharacterTransform: vi.fn(),
    };
    try {
      expect(buildUnifiedSceneGraphTree(linked).overlapCount).toBe(1);
      const result = applyUnifiedSceneLayoutAction(linked, "bounding-separation");
      expect(result.overlapCountAfter).toBe(0);
      expect(result.patches.map(patch => patch.nodeId)).toEqual(["visitor"]);
      expect(linked.commitSharedCharacterTransform).not.toHaveBeenCalled();
      expect(new Set(host.updateCustomModelTransform.mock.calls.map(([id]) => id))).toEqual(new Set(["visitor"]));
      remove();
      expect(applyUnifiedSceneLayoutAction(linked, "bounding-separation")).toMatchObject({ ok: false, patches: [] });
    } finally { remove(); }
  });

  it("배치 이력 기록을 거부하면 이동하는 인물과 연결 소품을 따로 옮기지 않는다", () => {
    const { host, add } = room();
    add(model("visitor", "stage-vrm-robert"), new Group());
    add(model("bag", bag.id), new Group());
    const bindings = { bag: binding("visitor") };
    host.commitStageFormation.mockReturnValue(false);
    for (const commitStageFormation of [host.commitStageFormation, undefined]) {
      const result = applyUnifiedSceneLayoutAction({ ...host, commitStageFormation }, "bounding-separation", bindings);
      expect(result).toMatchObject({ ok: false, patches: [], overlapCountAfter: 1 });
    }
    expect(host.commitStageFormation).toHaveBeenCalledOnce();
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
  });

  it.each(["누락", "중복", "잠금", "높이 변경", "인물 이동", "로딩 중", "기록 불일치"])("%s인 접점은 장면 전체를 보존한다", problem => {
    const { host, current, add } = room();
    const chair = host.customModels[1];
    const chairBody = current.get(chair.id)!;
    if (problem === "누락") host.customModels.splice(1);
    if (problem === "중복") add({ ...chair, id: "extra" }, chairBody.clone());
    if (problem === "잠금") host.customModels[1] = { ...chair, locked: true };
    if (problem === "높이 변경") chairBody.position.y += 0.06;
    if (problem === "기록 불일치") host.customModels[1] = { ...chair, position: [0, 0, 0.2] };
    if (problem === "인물 이동") current.get("lead")!.position.x += 0.3;
    if (problem === "로딩 중") current.delete(chair.id);
    add(model("visitor", "stage-vrm-robert"), new Group());
    const result = applyUnifiedSceneLayoutAction(host, "bounding-separation");
    expect(result).toMatchObject({ ok: false, patches: [] });
    expect(result.summaryKo).toMatch(/의자|가구/u);
    expect(host.commitStageFormation).not.toHaveBeenCalled();
    expect(host.updateCustomModelTransform).not.toHaveBeenCalled();
  });
});
