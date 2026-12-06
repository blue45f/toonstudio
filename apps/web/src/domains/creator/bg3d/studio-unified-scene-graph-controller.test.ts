import { describe, expect, it, vi } from "vitest";

import {
  applyUnifiedSceneLayoutAction,
  bindMeshyPropToCharacterSocket,
  buildUnifiedSceneGraphTree,
  planUnifiedSceneLayoutAction,
} from "./studio-unified-scene-graph-controller";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";

function makeHost(overrides: Record<string, unknown> = {}) {
  return {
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
    updateCustomModelTransform: vi.fn(),
    updateCustomModelPose: vi.fn(),
    groundSelectedEntity: vi.fn(),
    updateCameraLens: vi.fn(),
    applyCameraPreset: vi.fn(),
    focusSelectedEntity: vi.fn(),
    ...overrides,
  };
}

describe("studio-unified-scene-graph-controller", () => {
  it("캐릭터 + 3D 배경 + Meshy 소품 24종을 단일 통합 노드 트리로 구축하고 겹침을 검출한다", () => {
    const host = makeHost();
    const tree = buildUnifiedSceneGraphTree(host);

    expect(tree.meshyPropCatalogCount).toBe(24);
    expect(STUDIO_STAGE_MESHY_PROP_PACK).toHaveLength(24);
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

  it("원클릭 바닥 착지(Y=0) · 나란히 정렬 · 마주 보기 · 겹침 충돌 띄우기 · 카메라 프레임 맞춤을 실행한다", () => {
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
    expect(actorPatches[0]?.position[0]).toBe(-0.5);
    expect(actorPatches[1]?.position[0]).toBe(0.5);

    const face = applyUnifiedSceneLayoutAction(host, "face-each-other");
    expect(face.ok).toBe(true);
    expect(face.lighting?.lights).toHaveLength(3);
    expect(host.updateCustomModelTransform).toHaveBeenCalledWith("actor-a", "rotation", 1, Number((Math.PI / 2).toFixed(3)));
    expect(host.updateCustomModelTransform).toHaveBeenCalledWith("actor-b", "rotation", 1, Number((-Math.PI / 2).toFixed(3)));

    const separated = planUnifiedSceneLayoutAction(tree, "bounding-separation");
    expect(separated.overlapCountAfter).toBe(0);

    const framed = applyUnifiedSceneLayoutAction(host, "camera-fit");
    expect(framed.cameraFit).toBeDefined();
    expect(host.applyCameraPreset).toHaveBeenCalledWith("threeQuarter");
    expect(host.updateCameraLens).toHaveBeenCalled();
    expect(host.focusSelectedEntity).toHaveBeenCalled();
  });

  it("Meshy 소품(leftHand/rightHand/backSpine)을 캐릭터 소켓에 부착하고 앙상블 이동 시 함께 따라간다", () => {
    const host = makeHost({
      customModels: [
        ...makeHost().customModels,
        {
          id: "prop-backpack",
          modelId: "meshy-prop-school-backpack",
          name: "한국 교복 백팩",
          position: [0, 0, 0] as [number, number, number],
          rotation: [0, 0, 0] as [number, number, number],
          scale: [1, 1, 1] as [number, number, number],
        },
        {
          id: "prop-coffee",
          modelId: "meshy-prop-iced-coffee-cup",
          name: "테이크아웃 아이스 커피",
          position: [0, 0, 0] as [number, number, number],
          rotation: [0, 0, 0] as [number, number, number],
          scale: [1, 1, 1] as [number, number, number],
        },
      ],
    });

    const rightBind = bindMeshyPropToCharacterSocket(host, "meshy-prop-handheld-smartphone", "actor-a", "rightHand");
    const leftBind = bindMeshyPropToCharacterSocket(host, "meshy-prop-iced-coffee-cup", "actor-a", "leftHand");
    const backBind = bindMeshyPropToCharacterSocket(host, "meshy-prop-school-backpack", "actor-a", "backSpine");

    expect(rightBind.ok).toBe(true);
    expect(leftBind.ok).toBe(true);
    expect(backBind.ok).toBe(true);
    expect(host.updateCustomModelPose).toHaveBeenCalled();

    const bindings = {
      "prop-phone": rightBind.binding!,
      "prop-coffee": leftBind.binding!,
      "prop-backpack": backBind.binding!,
    };
    const treeWithSockets = buildUnifiedSceneGraphTree(host, bindings);
    expect(treeWithSockets.nodes["prop-backpack"]?.parentId).toBe("actor-a");
    const faceResult = planUnifiedSceneLayoutAction(treeWithSockets, "face-each-other");
    expect(faceResult.patches.some((p) => p.nodeId === "prop-phone")).toBe(true);
    expect(faceResult.patches.some((p) => p.nodeId === "prop-coffee")).toBe(true);
    expect(faceResult.patches.some((p) => p.nodeId === "prop-backpack")).toBe(true);
  });
});
