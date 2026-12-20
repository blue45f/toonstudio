import {
  BufferAttribute, BufferGeometry, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, Raycaster,
  RepeatWrapping, SRGBColorSpace, Vector3,
} from "three";
import { describe, expect, it } from "vitest";

import { STUDIO_STAGE_SCENERY } from "../contracts/studio-bg3d-scene-document-constants";
import { normalizeBackground, normalizeShotBackgroundOverride } from "../contracts/studio-bg3d-scene-document-sections";

import { createStudioStagePaving } from "./studio-stage-paving";
import { createStudioStageScenery, studioStageMountainScale } from "./studio-stage-surroundings";

const places = STUDIO_STAGE_SCENERY.filter(id => id !== "plain");

describe("웹툰 장면의 입체 원경", () => {
  it("이전 원고에는 새 필드를 추가하지 않고 허용하지 않은 배경은 기본값으로 돌린다", () => {
    expect(normalizeBackground({})).not.toHaveProperty("stageScenery");
    expect(normalizeShotBackgroundOverride({})).toEqual({});
    for (const stageScenery of [...places, "plain", "__proto__", 0, null, {}]) {
      const accepted = STUDIO_STAGE_SCENERY.find(id => id === stageScenery) ?? "plain";
      expect(normalizeBackground({ stageScenery }).stageScenery).toBe(accepted);
      expect(normalizeShotBackgroundOverride({ stageScenery })).toEqual({ stageScenery: accepted });
    }
  });

  it("황궁의 기둥과 뒷마당을 지나서 산이 보이고 작은 장면은 그대로 유지한다", () => {
    const bounds = [14.002, 8.5, 18.0656] as const;
    const model = { position: [0, 0, 0], scale: [9, 9, 9] };
    const factor = studioStageMountainScale(bounds, model, 1 / 9);
    const { positions } = createStudioStageScenery("mountains", "apricot");
    let nearest = Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      nearest = Math.min(nearest, Math.hypot(positions[i], positions[i + 2]));
    }
    expect(nearest * factor).toBeGreaterThan(Math.hypot(bounds[0], bounds[2]) / 2 + 0.75);
    expect(factor).toBeCloseTo(2, 1);
    expect(studioStageMountainScale(bounds, { ...model, position: [-3, 0, 2] }, 1 / 9)).toBeGreaterThan(factor);
    expect(studioStageMountainScale([3, 6, 4], model, 1 / 9)).toBe(1);
    expect(studioStageMountainScale(bounds, model, Number.NaN)).toBe(1);
    expect(studioStageMountainScale(bounds, model, 1e5)).toBe(4);
  });

  it.each(places)("%s의 안쪽 면을 한 묶음으로 유지하고 캐릭터가 서는 공간은 비워 둔다", kind => {
    const { positions, colors, indices } = createStudioStageScenery(kind, "apricot");
    expect(positions.length).toBe(colors.length);
    expect(positions.length / 3).toBeLessThan(65536);
    expect(positions.every(Number.isFinite)).toBe(true);
    expect(colors.every(c => c >= 0 && c <= 1)).toBe(true);
    expect(indices.every(i => i < positions.length / 3)).toBe(true);
    expect(indices.length % 3).toBe(0);
    expect(indices.length / 3).toBeGreaterThan(500);
    expect(indices.length / 3).toBeLessThan(30_000);
    expect(positions.byteLength + colors.byteLength + indices.byteLength).toBeLessThan(1024 * 1024);
    // 카메라가 벽 바깥에 있어도 안쪽의 캐릭터는 보여야 한다. 뒤를 향한 면이나 납작한 삼각형도 거른다.
    let nearest = Infinity;
    let inward = Infinity;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
      const x = positions[a], y = positions[a + 1], z = positions[a + 2];
      const dy = positions[b + 1] - y, ey = positions[c + 1] - y;
      const nx = dy * (positions[c + 2] - z) - ey * (positions[b + 2] - z);
      const nz = (positions[b] - x) * ey - (positions[c] - x) * dy;
      nearest = Math.min(nearest, Math.hypot(x, z));
      inward = Math.min(inward, -nx * x - nz * z);
    }
    expect(nearest).toBeGreaterThan(3.9);
    expect(inward).toBeGreaterThan(0);
    const night = createStudioStageScenery(kind, "lilac");
    expect(Buffer.from(night.positions.buffer).equals(Buffer.from(positions.buffer))).toBe(true);
    expect(Buffer.from(night.colors.buffer).equals(Buffer.from(colors.buffer))).toBe(false);
  });

  it("산수는 이음매를 포함한 모든 방위에서 먼 산과 가까운 산이 겹치고 높은 하늘까지 이어진다", () => {
    const { positions, indices } = createStudioStageScenery("mountains", "mist");
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(positions, 3));
    geometry.setIndex(new BufferAttribute(indices, 1));
    const mesh = new Mesh(geometry, new MeshBasicMaterial());
    const ray = new Raycaster();
    const origin = new Vector3(0, 0.3, 0);
    try {
      for (let i = 0; i < 48; i++) {
        const angle = 2 * Math.PI * i / 48;
        const direction = new Vector3(Math.sin(angle), 0, -Math.cos(angle));
        ray.set(origin, direction);
        // 한 면의 공유 모서리가 두 번 잡혀도 별도 능선으로 세지 않는다.
        const distances = new Set(ray.intersectObject(mesh).map(hit => hit.distance.toFixed(1)));
        expect(distances.size).toBeGreaterThanOrEqual(4);
        ray.set(origin, direction.setY(0.72).normalize());
        expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
      }
    } finally {
      geometry.dispose();
      mesh.material.dispose();
    }
  });

  it("산수의 별은 여명에만 켜지고, 하늘을 바꿔도 능선·나무와 별의 위치가 유지된다", () => {
    const night = createStudioStageScenery("mountains", "lilac");
    const day = createStudioStageScenery("mountains", "mist");
    expect(Buffer.from(night.positions.buffer).equals(Buffer.from(day.positions.buffer))).toBe(true);
    expect(Buffer.from(night.indices.buffer).equals(Buffer.from(day.indices.buffer))).toBe(true);
    // 하늘 높은 곳의 밝은 점이 밤에는 각 방위에 나타나고, 낮에는 남지 않는지 인접 정점의 명도로 확인한다.
    const stars = ({ positions, indices, colors }: typeof night) => {
      const sectors = new Set<number>();
      const light = (i: number) => 0.2126 * colors[i] + 0.7152 * colors[i + 1] + 0.0722 * colors[i + 2];
      for (let i = 0; i < indices.length; i += 3) {
        const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2];
        if (Math.min(positions[a + 1], positions[b + 1], positions[c + 1]) < 5) continue;
        const peak = Math.max(light(a), light(b), light(c));
        if (peak - Math.min(light(a), light(b), light(c)) < 0.32) continue;
        sectors.add(Math.floor(Math.atan2(positions[a], -positions[a + 2]) * 6 / Math.PI));
      }
      return sectors.size;
    };
    expect(stars(night)).toBe(12);
    expect(stars(day)).toBe(0);
  });

  it.each(places)("%s 바닥 무늬는 카메라를 바꿔도 같은 위치에 있고 원경이 번쩍이지 않게 축소 단계를 쓴다", kind => {
    const floor = createStudioStagePaving(kind);
    const saved = createStudioStagePaving(kind);
    try {
      expect([floor.wrapS, floor.wrapT]).toEqual([RepeatWrapping, RepeatWrapping]);
      expect(floor.colorSpace).toBe(SRGBColorSpace);
      expect(floor.minFilter).toBe(LinearMipmapLinearFilter);
      expect(floor.generateMipmaps).toBe(true);
      if (!floor.image.data || !saved.image.data) throw new Error("바닥 무늬의 픽셀이 없습니다.");
      expect(floor.image.data.byteLength).toBe(256 * 256 * 4);
      expect(Buffer.from(floor.image.data.buffer).equals(Buffer.from(saved.image.data.buffer))).toBe(true);
    } finally {
      floor.dispose();
      saved.dispose();
    }
  });
});
