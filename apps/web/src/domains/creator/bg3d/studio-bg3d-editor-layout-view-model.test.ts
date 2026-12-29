import { expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { groupStudioBg3dStaticInstances } from "./studio-bg3d-editor-layout-view-model";
import { STAGE_COMPANIONS_BY_MODEL, STAGE_GELATO } from "./studio-stage-character-props";

vi.mock("./studio-bg3d-editor-runtime-bindings", () => ({}));

const gelato = "sha256:" + STAGE_GELATO.sha256;
const other = "sha256:" + STAGE_COMPANIONS_BY_MODEL["ribbon-cat"].sha256;

function model(index: number, height = 0): BgCustomModelInstance {
  return {
    id: `prop-${index}`, modelId: "same-file", position: [index, height, 0],
    rotation: [0, 0, 0], scale: [1, 1, 1],
  };
}

it("마지막 선택을 풀어 세 개가 돼도 바닥에 세운 젤라토는 받침을 그리는 개별 모델로 남긴다", () => {
  const floor = [model(0), model(1), model(2)];
  expect(groupStudioBg3dStaticInstances(floor, gelato)).toEqual([]);
  expect(groupStudioBg3dStaticInstances(floor.slice(0, 2), other)).toEqual([]);
  expect(groupStudioBg3dStaticInstances(floor, other)).toEqual([floor]);
});

it("받침이 필요한 복제본을 뺀 뒤에도 세 개가 남으면 원래 순서로 묶는다", () => {
  const standing = model(0);
  const raised = model(1, 0.5);
  const tilted = model(2);
  tilted.rotation[0] = 0.3;
  const held = model(3);
  held.handGrip = { side: "right", before: [] };
  expect(groupStudioBg3dStaticInstances([raised, standing, tilted], gelato)).toEqual([]);
  expect(groupStudioBg3dStaticInstances([raised, standing, tilted, held], gelato)).toEqual([[raised, tilted, held]]);
});

it("한 묶음은 1,024개까지 만들고 두 개 이하인 나머지는 개별 모델로 둔다", () => {
  const props = Array.from({ length: 1_027 }, (_, index) => model(index));
  expect(groupStudioBg3dStaticInstances(props.slice(0, -1), other).map(group => group.length)).toEqual([1_024]);
  expect(groupStudioBg3dStaticInstances(props, other).map(group => group.length)).toEqual([1_024, 3]);
});
