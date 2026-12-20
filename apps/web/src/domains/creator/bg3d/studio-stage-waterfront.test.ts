import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { createStudioStagePaving } from "./studio-stage-paving";
import { createStudioStageScenery } from "./studio-stage-surroundings";
import { STUDIO_STAGE_DECK_RADIUS } from "./studio-stage-waterfront";

describe("웹툰 장면의 물가 원경", () => {
  it.each(["river", "coast"] as const)("%s에서 카메라를 한 바퀴 돌려도 하늘과 수면이 이어진다", kind => {
    const { positions, indices } = createStudioStageScenery(kind, "mist");
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setIndex(new BufferAttribute(indices, 1));
    const mesh = new Mesh(geometry, new MeshBasicMaterial());
    const ray = new Raycaster();
    const origin = new Vector3(0, 1.57, 0);
    try {
      for (let i = 0; i < 24; i++) {
        const angle = Math.PI * 2 * i / 24;
        const direction = new Vector3(Math.sin(angle), 0, -Math.cos(angle));
        ray.set(origin, direction.setY(0.58).normalize());
        expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
        // 난간을 살짝 넘어서는 시선에서 반사광 아래 실제 수면도 검출해야 한다.
        ray.set(origin, direction.setY(-0.111).normalize());
        const water = ray.intersectObject(mesh).some(({ distance, point }) =>
          distance > 9 && distance < 16 && point.y >= 0 && point.y < 0.1);
        expect(water).toBe(true);
      }
    } finally {
      geometry.dispose();
      mesh.material.dispose();
    }
  });

  it("해안 원경과 물결을 등대 세트의 기존 수면 아래에 두고 가운데 인물과 소품은 가리지 않는다", () => {
    const { positions } = createStudioStageScenery("coast", "mist");
    let closest = Infinity;
    let level = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      const radius = Math.hypot(positions[i], positions[i + 2]);
      const height = positions[i + 1];
      closest = Math.min(closest, radius);
      if (radius <= 22 && height < 2) level = Math.max(level, height);
    }
    expect(closest).toBeGreaterThan(5);
    expect(closest).toBeLessThan(STUDIO_STAGE_DECK_RADIUS);
    expect(level).toBeGreaterThan(0);
    expect(level).toBeLessThan(0.32);
  });

  it.each(["river", "coast"] as const)("%s의 바닥을 줄여도 4m마다 같은 판재 무늬를 반복한다", kind => {
    const paving = createStudioStagePaving(kind);
    try {
      const count = STUDIO_STAGE_DECK_RADIUS * 2 / 4;
      expect(paving.repeat.toArray()).toEqual([count, count]);
    } finally {
      paving.dispose();
    }
  });
});
