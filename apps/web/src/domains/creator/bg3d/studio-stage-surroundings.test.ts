import { LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from "three";
import { describe, expect, it } from "vitest";

import { STUDIO_STAGE_SCENERY } from "../contracts/studio-bg3d-scene-document-constants";
import { normalizeBackground, normalizeShotBackgroundOverride } from "../contracts/studio-bg3d-scene-document-sections";

import { createStudioStagePaving } from "./studio-stage-paving";
import { createStudioStageScenery } from "./studio-stage-surroundings";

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
