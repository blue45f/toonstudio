import { Box3, Euler, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { planStageHandPropPose } from "./studio-stage-hand-prop-pose";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { WEBTOON_STAGE_CAST } from "./studio-stage-webtoon-scenes";

async function corners(id: string) {
  const prop = STUDIO_STAGE_MESHY_PROP_PACK.find(item => item.id === id);
  if (!prop) throw new Error("손 소품이 없습니다.");
  const { root } = await loadStageMesh(prop.assetUrl);
  const box = new Box3().setFromObject(root, true);
  return Array.from({ length: 8 }, (_, index) => new Vector3(
    index & 1 ? box.min.x : box.max.x, index & 2 ? box.min.y : box.max.y, index & 4 ? box.min.z : box.max.z));
}

// 빨대까지 포함한 소품의 외접 상자를 거리 2m의 카메라에 투영해 인물 중심면의 미터 단위로 비교한다.
function span(points: Vector3[], prop: BgCustomModelInstance, angle: number) {
  const turn = new Euler(0, angle * Math.PI / 180, 0);
  const position = new Vector3(...prop.position);
  const rotation = new Euler(...prop.rotation);
  const xs = points.map(point => {
    const { x, z } = point.clone().applyEuler(rotation).add(position).applyEuler(turn);
    return 2 * x / (2 - z);
  });
  return [Math.min(...xs), Math.max(...xs)];
}

describe("인물 클로즈업에서 손 소품 구분", () => {
  it.each(["desktop", "mobile"] as const)("%s 배역 22명의 양손 소품이 정면과 사선에서 겹치지 않는다", async profile => {
    const edges = {
      phone: await corners("meshy-prop-handheld-smartphone"),
      cup: await corners("meshy-prop-iced-coffee-cup"),
    };
    const samples: { name: string; angle: number; gap: number }[] = [];
    for (const name of WEBTOON_STAGE_CAST) {
      const { root } = await loadStageActor(name, profile);
      const actor = createBgCustomModelInstance(name, 0);
      actor.position = [0, 0, 0];
      for (const first of ["phone", "cup"] as const) {
        const left = planStageHandPropPose(root, actor, createBgCustomModelInstance(first, 1), first, "left");
        if (!left) throw new Error(name + " 왼손 배치 실패");
        for (const second of ["phone", "cup"] as const) {
          const right = planStageHandPropPose(root, left[0], createBgCustomModelInstance(second, 2), second, "right");
          if (!right) throw new Error(name + " 오른손 배치 실패");
          for (const angle of [-35, -25, 0, 25, 35]) {
            const [a, b] = span(edges[first], left[1], angle), [c, d] = span(edges[second], right[1], angle);
            samples.push({ name: [name, first, second].join("/"), angle, gap: Math.max(a - d, c - b) });
          }
        }
      }
    }
    expect(samples).toHaveLength(440);
    const closest = samples.reduce((a, b) => a.gap < b.gap ? a : b);
    expect(closest.gap, JSON.stringify(closest)).toBeGreaterThan(0.012);
  }, 60_000);
});
