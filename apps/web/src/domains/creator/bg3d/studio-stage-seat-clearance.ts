import { Vector3 } from "three";

import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { readStageCafeFurniture, stageModelTransformCurrent, type FurnitureHost } from "./studio-stage-floor-contact";
import { stageFixtureRadius, type StageCafeFixture } from "./studio-stage-seat-fixtures";
import { readStageSeatObstacles } from "./studio-stage-seat-obstacles";

/** 의자 추가 요청과 반영 직전에만 읽는다. */
export function readStageSeatClearance(h: FurnitureHost, models: readonly StudioStageModel[]) {
  const layout = readStageSeatObstacles(h, models, stageModelTransformCurrent);
  if (!layout) return null;
  const { visible, obstacles, key } = layout;
  const existing = readStageCafeFurniture(h, visible);
  if (!existing) return null;
  type MeasuredSeat = Pick<StageCafeFixture, "position" | "heightMeters"> & { readonly radius: number };
  const blocksPlacement = (target: StageCafeFixture | MeasuredSeat) => {
    const [x, floor, z] = target.position;
    const radius = "kind" in target ? stageFixtureRadius(target) : target.radius;
    const center = new Vector3();
    return obstacles.some(({ bounds: { min, max }, project }) => {
      // 바닥에 닿은 경계와 다른 층의 가구, 좌판 반지름보다도 작은 모형은 제외한다.
      if (Math.min(max.y, floor + target.heightMeters) - Math.max(min.y, floor) <= 0.01) return false;
      if (Math.max(max.x - min.x, max.y - min.y, max.z - min.z) < radius) return false;
      center.set(x, floor, z).applyMatrix4(project);
      return Math.hypot(Math.max(min.x - center.x, 0, center.x - max.x), Math.max(min.z - center.z, 0, center.z - max.z)) < radius;
    });
  };
  return { existing, key: JSON.stringify(key), blocksPlacement };
}
