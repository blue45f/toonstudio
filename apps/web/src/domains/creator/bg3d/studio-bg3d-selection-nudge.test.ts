import { Group } from "three";
import { describe, expect, it } from "vitest";

import { WORKSHOP_STOOL } from "../contracts/studio-bg3d-attributed-props";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { planStudioBg3dSelectionNudge } from "./studio-bg3d-selection-nudge";
import { stageScreenRight, stageTowardCamera } from "./studio-stage-floor-axis";
import { placedWorkshopSeat } from "./studio-stage-seat.test-fixture";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { stageHeldPropNudgeIssue, stageLiveSelectionIssue } from "./studio-stage-selection";

function stage() {
  const table: BgPrimitive = {
    id: "table", kind: "box", color: "#446688", position: [1, 0.8, 0],
    rotation: [0, 0, 0], scale: [2, 0.1, 2],
  };
  const cup: BgCustomModelInstance = {
    id: "cup", modelId: "cup-file", position: [-1, 0.9, 0], rotation: [0, Math.PI, 0], scale: [0.09, 0.08, 0.09],
  };
  return { primitives: [table], customModels: [cup], document: createDefaultStudioBg3dSceneDocument() };
}

describe("함께 고른 물체의 미세 배치", () => {
  const both = new Set(["cup", "table"]);
  it("여러 물체의 회전축은 각자 원점이 아니라 묶음의 중심이며 간격·기울기·높이를 유지한다", () => {
    const scene = stage();
    const turn = Math.PI / 12;
    const changed = planStudioBg3dSelectionNudge(scene, both, "turn", 1);
    expect(changed?.primitives[0].position[0]).toBeCloseTo(Math.cos(turn));
    expect(changed?.primitives[0].position[2]).toBeCloseTo(-Math.sin(turn));
    expect(changed?.customModels[0].position[0]).toBeCloseTo(-Math.cos(turn));
    expect(changed?.customModels[0].position[2]).toBeCloseTo(Math.sin(turn));
    expect(changed?.customModels[0].position[1]).toBe(0.9);
    expect(changed?.customModels[0].rotation).toEqual([0, expect.closeTo(-Math.PI + turn), 0]);
    expect(changed?.customModels[0].scale).toEqual(scene.customModels[0].scale);
    expect(scene.customModels[0].position).toEqual([-1, 0.9, 0]);
    expect(scene.primitives[0].rotation).toEqual([0, 0, 0]);
  });

  it("작업 의자의 해시가 맞을 때만 좌판을 축으로 삼고 다른 가구와 함께 돌리면 묶음 중심을 쓴다", async () => {
    const { model, group } = await placedWorkshopSeat({
      center: [-0.8, 0.4427, 0.4], floorY: 0, width: 0.32, depth: 0.32, rotationY: 0,
    });
    const scene = { ...stage(), customModels: [model] };
    const objects = new Map([[model.id, group]]);
    const one = new Set([model.id]);
    const pair = new Set([model.id, "table"]);
    const turn = (ids: ReadonlySet<string>, contentHash: string) =>
      planStudioBg3dSelectionNudge(scene, ids, "turn", 1, objects, { modelLibrary: [{ id: model.modelId, contentHash }] });
    const turned = turn(one, WORKSHOP_STOOL.sha256);
    expect(turned?.customModels[0].position[0]).toBeCloseTo(-0.8 - Math.sin(Math.PI / 12) * 0.02118855, 6);
    for (const hash of ["sha256:" + "1".repeat(64), "sha256:" + webtoonStageModel("linden-tea", "desktop").sha256]) {
      expect(turn(one, hash)?.customModels[0].position).toEqual(model.position);
    }
    const ordinary = planStudioBg3dSelectionNudge(scene, pair, "turn", 1, objects);
    expect(ordinary).not.toBeNull();
    expect(turn(pair, WORKSHOP_STOOL.sha256)).toEqual(ordinary);
    group.position.z += 0.2;
    expect(turn(one, WORKSHOP_STOOL.sha256)).toBeNull();
  });

  it("축이 돌아간 부모 밑에서도 10 cm만 이동하고 함께 선택한 자식에는 이동량을 더하지 않는다", () => {
    const scene = stage();
    scene.primitives[0].rotation[1] = Math.PI / 2;
    scene.customModels[0].parentId = "table";
    const local = planStudioBg3dSelectionNudge(scene, new Set(["cup"]), "x", 1);
    expect(local?.customModels[0].position[2]).toBeCloseTo(0.05);
    expect(local?.customModels[0].rotation).toEqual(scene.customModels[0].rotation);
    expect(local?.primitives[0]).toBe(scene.primitives[0]);
    const group = planStudioBg3dSelectionNudge(scene, both, "z", -1);
    expect(group?.customModels[0]).toBe(scene.customModels[0]);
    expect(group?.primitives[0].position).toEqual([1, 0.8, -0.1]);
  });

  it.each(["left", "right"] as const)("%s 손에 고정된 컵은 팔과 함께만 옮기고 손에서 놓은 뒤에는 따로 조절한다", side => {
    const scene = stage();
    const actor: BgCustomModelInstance = {
      id: "actor", modelId: "guest", position: [0, 0, 0], rotation: [0, 0.5, 0], scale: [1, 1, 1],
    };
    const cup = { ...scene.customModels[0], parentId: actor.id, handGrip: { side, before: [] } };
    const holding = { ...scene, customModels: [actor, cup] };
    const group = new Set([actor.id, cup.id]);
    expect(stageHeldPropNudgeIssue(holding.customModels, group)).toBeNull();
    expect(stageHeldPropNudgeIssue(holding.customModels, new Set([cup.id]))).toBe("held-prop");
    for (const axis of ["x", "z", "turn", { x: 0.6, z: 0.8 }] as const) {
      expect(planStudioBg3dSelectionNudge(holding, new Set([cup.id]), axis, 1)).toBeNull();
      expect(planStudioBg3dSelectionNudge(holding, both, axis, 1)).toBeNull();
      const together = planStudioBg3dSelectionNudge(holding, group, axis, 1);
      const person = planStudioBg3dSelectionNudge(holding, new Set([actor.id]), axis, 1);
      expect(together?.customModels[1]).toBe(cup);
      expect(together?.customModels[0]).not.toEqual(actor);
      expect(together).toEqual(person);
      expect(planStudioBg3dSelectionNudge(scene, new Set([cup.id]), axis, 1)).not.toBeNull();
      const locked = { ...holding, customModels: [actor, { ...cup, locked: true }] };
      expect(planStudioBg3dSelectionNudge(locked, new Set([actor.id]), axis, 1)).toBeNull();
      expect(planStudioBg3dSelectionNudge(locked, new Set([actor.id, "table"]), axis, 1)).toBeNull();
      expect(planStudioBg3dSelectionNudge(locked, new Set(["table"]), axis, 1)).not.toBeNull();
    }
  });

  it("이동·회전·배율을 반영하지 못한 직전 프레임의 좌판을 회전축으로 사용하지 않는다", () => {
    const scene = stage();
    const [actor] = scene.customModels;
    const group = new Group();
    const ids = new Set([actor.id]);
    const turn = () => planStudioBg3dSelectionNudge(scene, ids, "turn", 1, new Map([[actor.id, group]]));
    group.position.fromArray(actor.position);
    group.rotation.set(...actor.rotation);
    expect(turn()).toBeNull();
    group.scale.fromArray(actor.scale);
    const first = turn();
    if (!first) throw new Error("첫 회전 실패");
    const next = { ...scene, customModels: first.customModels };
    const repeat = () => planStudioBg3dSelectionNudge(next, ids, "turn", 1, new Map([[actor.id, group]]));
    expect(repeat()).toBeNull();
    group.rotation.set(...first.customModels[0].rotation);
    group.position.x += 0.1;
    expect(repeat()).toBeNull();
    group.position.fromArray(first.customModels[0].position);
    expect(repeat()?.customModels[0].rotation[1]).toBeCloseTo(-Math.PI + Math.PI / 6);
  });

  it("비균일 부모 아래에서 회전 시 왜곡되거나 저장 범위를 넘으면 전부 유지한다", () => {
    const scene = stage();
    scene.primitives[0].scale[2] = 1;
    scene.customModels[0].parentId = "table";
    expect(planStudioBg3dSelectionNudge(scene, new Set(["cup"]), "turn", 1)).toBeNull();
    scene.primitives[0].position[0] = 10_000;
    expect(planStudioBg3dSelectionNudge(scene, both, "x", 1)).toBeNull();
  });

  it("화면에서 45도 비스듬한 촬영축을 따라 두 물체를 한 번에 옮기고 원래 위치로 돌린다", () => {
    const scene = stage();
    const right = stageScreenRight({ position: [4, 2, 4], target: [0, 1, 0] });
    if (!right) throw new Error("화면 축 누락");
    const closer = stageTowardCamera(right);
    expect(right.x).toBeCloseTo(Math.SQRT1_2, 10);
    expect(right.z).toBeCloseTo(-Math.SQRT1_2, 10);
    const moved = planStudioBg3dSelectionNudge(scene, both, closer, 1);
    if (!moved) throw new Error("카메라 기준 이동 실패");
    const [x, y, z] = moved.primitives[0].position;
    expect(Math.hypot(x - 1, z)).toBeCloseTo(0.1, 8);
    expect(x - 1).toBeCloseTo(Math.SQRT1_2 * 0.1, 8);
    expect(z).toBeCloseTo(x - 1, 8);
    expect(y).toBe(0.8);
    expect(x - moved.customModels[0].position[0]).toBeCloseTo(2, 8);
    expect(moved.customModels[0].rotation).toEqual(scene.customModels[0].rotation);
    const restored = planStudioBg3dSelectionNudge({ ...scene, ...moved }, both, closer, -1);
    expect(restored?.customModels[0].position[0]).toBeCloseTo(-1, 8);
    expect(restored?.customModels[0].position[2]).toBeCloseTo(0, 8);
    expect(scene.primitives[0].position).toEqual([1, 0.8, 0]);
  });

  it("수직 시점이나 잘못된 바닥축에는 이동을 제안하지 않는다", () => {
    expect(stageScreenRight({ position: [1, 8, 1], target: [1, 0, 1] })).toBeNull();
    expect(stageScreenRight({ position: [1, 8, 1], target: [1, 0, NaN] })).toBeNull();
    for (const axis of [{ x: 0, z: 0 }, { x: 1, z: 1 }, { x: NaN, z: 0 }]) {
      expect(planStudioBg3dSelectionNudge(stage(), both, axis, 1)).toBeNull();
    }
  });

  it("평면도에서 반전한 가로축은 깊이를 바꾸지 않고, 부모와 자식을 함께 골라도 한 번만 이동한다", () => {
    const scene = stage();
    scene.customModels[0].parentId = "table";
    const drag = { kind: "plan", right: { x: -1, z: 0 }, toward: { x: 0, z: 1 }, across: 4, depth: -3 } as const;
    const moved = planStudioBg3dSelectionNudge(scene, both, drag, 1);
    expect(moved?.primitives[0].position).toEqual([expect.closeTo(0.6), 0.8, expect.closeTo(-0.3)]);
    expect(moved?.customModels[0]).toBe(scene.customModels[0]);
    for (const invalid of [{ across: 0, depth: 0 }, { across: 1.5 }, { depth: Infinity },
      { toward: drag.right }, { right: { x: 2, z: 0 } }, { right: { x: 1, z: NaN } }]) {
      expect(planStudioBg3dSelectionNudge(scene, both, { ...drag, ...invalid }, 1)).toBeNull();
    }
  });

  it("태그·부모 숨김과 잠금 및 깨진 참조를 구분하고 보이는 물체만 따로 움직이지 않는다", () => {
    const scene = stage();
    const linked = { ...scene.customModels[0], parentId: "table" };
    const child = new Set(["cup"]);
    const hidden = {
      ...scene, primitives: [{ ...scene.primitives[0], tags: ["밤"] }], customModels: [linked],
      document: { ...scene.document, meta: { ...scene.document.meta, hiddenTags: ["밤"] } },
    };
    expect(stageLiveSelectionIssue(hidden, child)).toBe("hidden");
    expect(planStudioBg3dSelectionNudge(hidden, both, "z", 1)).toBeNull();
    scene.primitives[0].locked = true;
    expect(stageLiveSelectionIssue({ ...scene, customModels: [linked] }, child)).toBe("locked");
    expect(planStudioBg3dSelectionNudge(scene, both, "x", -1)).toBeNull();
    expect(stageLiveSelectionIssue({ ...scene, primitives: [], customModels: [linked] }, child)).toBe("stale");
    scene.primitives[0].locked = false;
    scene.primitives[0].parentId = "cup";
    expect(stageLiveSelectionIssue({ ...scene, customModels: [linked] }, child)).toBe("stale");
    expect(stageLiveSelectionIssue(scene, new Set(["missing"]))).toBe("stale");
  });
});
