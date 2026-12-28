import * as THREE from "three";
import { expect, it } from "vitest";

import { createStudioVrmGarmentMToonMaterial, disposeStudioVrmGarmentOwnedMatcap } from "./studio-vrm-custom-part-material";
import { applyGarmentRegionMaterial } from "./studio-vrm-garment-region-material";
import { paintStudioVrmGarmentSeams } from "./studio-vrm-garment-seams";
import { buildStudioVrmGarmentGeometry } from "./studio-vrm-skinned-garment";
import { buildGarmentParts, createWardrobeEquip, FALLBACK_WARDROBE_METRICS } from "./studio-vrm-wardrobe";

it("접힌 부분의 음영은 좌우 이음매를 잇고 색·무늬를 바꿔도 다시 만들지 않는다", () => {
  const equip = createWardrobeEquip("shirt");
  const part = buildGarmentParts("shirt", FALLBACK_WARDROBE_METRICS)[0];
  if (!part || !equip) throw new Error("셔츠 누락");
  const geometry = buildStudioVrmGarmentGeometry(part.shape);
  const material = createStudioVrmGarmentMToonMaterial(part, "#152035", equip.fabricId, null);
  try {
    if (!geometry.index) throw new Error("셔츠 인덱스 누락");
    geometry.addGroup(0, geometry.index.count, 0);
    paintStudioVrmGarmentSeams(geometry, [part], [material]);
    const colors = geometry.getAttribute("color");
    const coords = geometry.getAttribute("uv");
    expect(material.vertexColors).toBe(true);
    expect(material.ignoreVertexColor).toBe(false);
    expect(colors.array).toBeInstanceOf(Uint8Array);
    expect(colors.normalized).toBe(true);
    expect(colors.count).toBe(coords.count);
    const start: number[] = [], end: number[] = [];
    const brightness = Array.from({ length: colors.count }, (_, index) => {
      const value = colors.getX(index);
      if (coords.getX(index) === 0) start.push(value);
      if (coords.getX(index) === 1) end.push(value);
      return value;
    });
    expect(start.length).toBeGreaterThan(2);
    expect(start).toEqual(end);
    expect(Math.min(...brightness)).toBeGreaterThan(0.21);
    expect(Math.max(...brightness) - Math.min(...brightness)).toBeGreaterThan(0.23);
    const before = Uint8Array.from(colors.array);
    applyGarmentRegionMaterial({ geometry, material }, { ...equip, color: "#fafafa" }, null);
    applyGarmentRegionMaterial({ geometry, material }, { ...equip, regions: {
      body: { pattern: { kind: "tartan", colors: ["#915b62", "#27364c"], scale: 1, projection: "uv",
        density: 0.5, rotation: 0, offset: [0, 0] } },
    } }, null);
    expect(material.map).toBeInstanceOf(THREE.DataTexture);
    expect(geometry.getAttribute("color")).toBe(colors);
    expect(colors.array).toEqual(before);
  } finally {
    geometry.dispose();
    disposeStudioVrmGarmentOwnedMatcap(material);
    material.dispose();
  }
});

it.each(["cotton", "steel", "knit"] as const)("어두운 %s에서 그림자가 바탕보다 밝아지지 않는다", fabric => {
  const part = buildGarmentParts("shirt", FALLBACK_WARDROBE_METRICS)[0];
  if (!part) throw new Error("셔츠 누락");
  const material = createStudioVrmGarmentMToonMaterial(part, "#131c27", fabric, null);
  try {
    for (const channel of ["r", "g", "b"] as const) {
      expect(material.shadeColorFactor[channel]).toBeLessThan(material.color[channel]);
    }
  } finally {
    disposeStudioVrmGarmentOwnedMatcap(material);
    material.dispose();
  }
});
