import { Bone, BufferGeometry, Float32BufferAttribute, Group, Skeleton, SkinnedMesh, Uint16BufferAttribute } from "three";
import { expect, it } from "vitest";

import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { captureStageFloorPropImport } from "./studio-stage-companion-placement";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";

function scene(body: Group) {
  const model: StudioStageModel = { id: "lead", modelId: "person", position: [0, 0, 0], rotation: [0, 0, 0], locked: true };
  return {
    customModels: [model],
    primitiveObjectsRef: { current: new Map([[model.id, body]]) },
    genericModelClassifications: new Map([["person", "character"]]),
    selectedIdsRef: { current: new Set<string>() },
  };
}

function furniture(h: ReturnType<typeof scene>, name = "vending-machine") {
  const entry = findStudioStageActorCatalogEntry("stage-prop-" + name);
  if (!entry?.besideCast) throw new Error("인물 옆에 놓을 소품이 없습니다. " + name);
  const result = captureStageFloorPropImport(h, [{ entry }], true);
  if (!result?.positionOffset) throw new Error("가구를 놓을 자리가 없습니다. " + name);
  expect(result.isCurrent()).toBe(true);
  return { position: result.positionOffset, isCurrent: result.isCurrent };
}

it("비스듬히 펼친 긴 옷은 낮은 책상 위의 빈 공간을 막지 않고 실제로 내려오면 재검사한다", () => {
  const body = new Group(), low = new Bone(), high = new Bone();
  body.add(low, high);
  const h = scene(body);
  const desk = furniture(h, "school-desk"), vending = furniture(h);
  const [x, , z] = desk.position;
  const geometry = new BufferGeometry();
  // 아래쪽 옷자락은 반대쪽이고 위쪽 끝만 책상 위로 뻗는다. 하나의 긴 삼각형으로 띠 경계를 가로지른다.
  geometry.setAttribute("position", new Float32BufferAttribute([-0.55, 0.08, z - 0.15, -0.55, 0.08, z + 0.15, x, 1.8, z], 3));
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0], 4));
  geometry.setAttribute("skinWeight", new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const cloth = new SkinnedMesh(geometry);
  body.add(cloth);
  body.updateMatrixWorld(true);
  cloth.bind(new Skeleton([low, high]));
  const models = JSON.stringify(h.customModels);
  expect(desk.isCurrent()).toBe(true);
  expect(furniture(h, "school-desk").position).toEqual(desk.position);
  expect(vending.isCurrent()).toBe(false);
  // 같은 모델과 아래쪽 뼈는 유지하고 위쪽 옷자락만 현재 책상 높이까지 내린다.
  high.position.y = -1.1;
  expect(desk.isCurrent()).toBe(false);
  const shifted = furniture(h, "school-desk");
  expect(shifted.position).not.toEqual(desk.position);
  expect(shifted.isCurrent()).toBe(true);
  expect(JSON.stringify(h.customModels)).toBe(models);
});
