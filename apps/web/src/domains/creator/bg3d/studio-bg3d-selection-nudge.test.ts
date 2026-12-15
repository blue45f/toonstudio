import { describe, expect, it } from "vitest";

import type { BgPrimitive } from "../workspace/background-3d-metadata";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { planStudioBg3dSelectionNudge } from "./studio-bg3d-selection-nudge";
import { stageLiveSelectionIssue } from "./studio-stage-selection";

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

  it("비균일 부모 아래에서 회전 시 왜곡되거나 저장 범위를 넘으면 전부 유지한다", () => {
    const scene = stage();
    scene.primitives[0].scale[2] = 1;
    scene.customModels[0].parentId = "table";
    expect(planStudioBg3dSelectionNudge(scene, new Set(["cup"]), "turn", 1)).toBeNull();
    scene.primitives[0].position[0] = 10_000;
    expect(planStudioBg3dSelectionNudge(scene, both, "x", 1)).toBeNull();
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
