import { describe, expect, it } from "vitest";

import { buildStudioVrmGarmentGeometry } from "./studio-vrm-skinned-garment";
import {
  buildGarmentParts, createWardrobeEquip, FALLBACK_WARDROBE_METRICS, mergeWardrobeCostumeVisibility,
  type WardrobeMetrics,
} from "./studio-vrm-wardrobe";

const measured: WardrobeMetrics = {
  ...FALLBACK_WARDROBE_METRICS,
  torsoForward: [0, 0, 1],
  torso: {
    source: "measured", version: 1, measuredRingCount: 6, sampleCount: 1200,
    rings: [
      { t: 0.05, halfWidth: 0.14, halfDepth: 0.115, centerX: 0, centerZ: -0.009 },
      { t: 0.22, halfWidth: 0.118, halfDepth: 0.096, centerX: 0.002, centerZ: 0.004 },
      { t: 0.42, halfWidth: 0.128, halfDepth: 0.105, centerX: 0.003, centerZ: 0.019 },
      { t: 0.63, halfWidth: 0.164, halfDepth: 0.114, centerX: 0.003, centerZ: 0.034 },
      { t: 0.79, halfWidth: 0.142, halfDepth: 0.111, centerX: 0.001, centerZ: 0.023 },
      { t: 0.96, halfWidth: 0.053, halfDepth: 0.065, centerX: 0, centerZ: 0.002 },
    ],
  },
};

describe("몸판을 따라 재단한 여밈과 주머니", () => {
  it.each([
    ["cardigan", ["knit-inset", "knit-edge", "knit-pockets", "knit-buttons", "knit-hem"]],
    ["hoodie", ["folded-hood", "zip-tape", "zip-teeth", "zip-pockets", "knit-hem"]],
    ["sweater", ["rib-lines", "knit-hem"]],
    ["pants", ["side-pockets", "seat-inset", "waistband", "fly"]],
    ["wide", ["side-pockets", "seat-inset", "waistband", "fly"]],
    ["jeans", ["side-pockets", "seat-inset", "waistband", "fly"]],
  ] as const)("%s 장식은 품과 단면이 바뀌어도 겉감과 같은 본·중심·스킨 범위를 쓴다", (id, names) => {
    for (const fit of [0.8, 1, 1.4]) {
      const [shell, ...pieces] = buildGarmentParts(id, measured, fit);
      if (shell?.shape.kind !== "lathe") throw new Error("몸판이 없습니다.");
      const details: string[] = [];
      let triangles = 0;
      for (const part of pieces) {
        if (part.shape.kind !== "lathe" || !part.shape.detail) continue;
        details.push(part.shape.detail);
        expect(part.bone).toBe(shell.bone);
        expect(part.skinMode).toBe(shell.skinMode);
        expect(part.forward).toEqual(shell.forward);
        expect(part.align).toEqual(shell.align);
        expect(part.offset).toEqual(shell.offset);
        expect(part.shape.profile).toEqual(shell.shape.profile);
        const geometry = buildStudioVrmGarmentGeometry(part.shape);
        try {
          const position = geometry.getAttribute("position");
          const normal = geometry.getAttribute("normal");
          const index = geometry.getIndex();
          if (!index) throw new Error("재단한 면이 없습니다.");
          expect(index.count).toBeGreaterThan(0);
          expect(index.array.every(i => i < position.count)).toBe(true);
          expect(position.array.every(Number.isFinite)).toBe(true);
          expect(normal.array.every(Number.isFinite)).toBe(true);
          triangles += index.count / 3;

          // 편향된 타원 단면을 직접 보간해 안으로 묻힌 장식과 중심에서 멀리 떠 있는 장식을 검출한다.
          const profile = shell.shape.profile;
          let min = Infinity, max = 0;
          for (let i = 0; i < position.count; i++) {
            const y = position.getY(i);
            let j = 1;
            while (j < profile.length - 1 && profile[j]!.y < y) j++;
            const a = profile[j - 1]!, b = profile[j]!;
            const t = Math.max(0, Math.min(1, (y - a.y) / (b.y - a.y)));
            const x = position.getX(i) - (1 - t) * (a.centerX ?? 0) - t * (b.centerX ?? 0);
            const z = position.getZ(i) - (1 - t) * (a.centerZ ?? 0) - t * (b.centerZ ?? 0);
            const width = a.radius * (1 - t) + b.radius * t;
            const depth = a.radius * (a.depth ?? 1) * (1 - t) + b.radius * (b.depth ?? 1) * t;
            const fraction = Math.hypot(x / width, z / depth);
            min = Math.min(min, fraction);
            max = Math.max(max, fraction);
          }
          if (part.shape.detail === "seat-inset") {
            expect(min).toBeCloseTo(0.13, 4);
            expect(max).toBeCloseTo(1, 4);
            geometry.computeBoundingBox();
            expect(geometry.boundingBox!.max.y).toBeCloseTo(profile[0]!.y, 5);
          } else if (part.shape.detail !== "folded-hood") {
            expect(min, part.shape.detail).toBeGreaterThan(1);
            expect(max, part.shape.detail).toBeLessThan(1.18);
          }
        } finally {
          geometry.dispose();
        }
      }
      expect(details).toEqual(names);
      expect(triangles).toBeLessThan(6000);
    }
  });

  it.each(["cardigan", "hoodie"])("%s를 입을 때만 기존 셔츠 소매를 가린다", (id) => {
    const original = { hidden: ["scarf"], recolor: { blouse: "#db8084" } };
    const meshes = [
      { slot: "tops", key: "blouse" }, { slot: "bottoms", key: "denim" }, { slot: "shoes", key: "boots" },
    ] as const;
    const equipped = { outer: createWardrobeEquip(id)! };
    expect(mergeWardrobeCostumeVisibility(original, equipped, meshes, true).hidden).toEqual(["scarf", "blouse"]);
    expect(mergeWardrobeCostumeVisibility(original, equipped, meshes, false)).toEqual(original);
    expect(mergeWardrobeCostumeVisibility(original, {}, meshes, true)).toEqual(original);
    expect(mergeWardrobeCostumeVisibility(original, { outer: createWardrobeEquip("blazer")! }, meshes, true)).toEqual(original);
    expect(original.hidden).toEqual(["scarf"]);
  });
});
