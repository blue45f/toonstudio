import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { repaintStudioVrmHair, studioVrmHairShapeKey, type StudioVrmHairColorLayer } from "./studio-vrm-authored-hair-geometry";
import {
  applyAvatarForgeHairStyleRecipe, buildAvatarForgeHairParts, createAvatarForgeState, type AvatarForgeHairParams,
} from "./studio-vrm-avatar-forge";
import { addAvatarForgeHairParts, disposeAvatarForgeObject, expandAvatarForgeHairPartsForRender } from "./studio-vrm-avatar-forge-hair-object";

import type { StudioVrmHeadFit } from "./studio-vrm-head-fit";

const partsOf = (hair: AvatarForgeHairParams) => buildAvatarForgeHairParts(hair, expandAvatarForgeHairPartsForRender);

describe("생성 헤어의 정점색 편집", () => {
  it("색이 다른 뒷머리도 정수리와 맞닿는 곳에서만 이어지고 아래에는 선택한 색이 남는다", () => {
    const hair: AvatarForgeHairParams = {
      ...applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), "wavy").hair,
      baseColor: "#fa180d", backPart: "back-long-wave", backTint: "#0724fe", tipColor: "#1624ec",
      shadowColor: "#121322", shine: 0, accentMode: undefined,
    };
    const parts = partsOf(hair), layers: StudioVrmHairColorLayer[] = [];
    const current = new THREE.Group();
    try {
      const live = addAvatarForgeHairParts(current, hair, {
        source: "mesh", center: [0, 0.09, 0], radiusX: 0.1, radiusY: 0.13, radiusZ: 0.115,
        frontSign: 1, eyeCenter: [0, 0.06, 0.08], faceFront: 0.1, torsoRatio: 0.92, backClearance: 0.35, collarClearance: 0.12, collarTop: 0.8,
      }, undefined, undefined, { parts, layers });
      if (!live) throw new Error("뒷머리를 만들지 못했습니다.");
      const colors = live.mesh.geometry.getAttribute("color");
      let roots = 0, ends = 0;
      for (const { source, roots: samples, offset } of layers) {
        if (!samples || parts[source].role !== "back") continue;
        for (let i = 0; i < samples.length; i += 4) {
          const index = offset + samples[i], weight = samples[i + 3];
          if (weight > 0.9 && colors.getX(index) > colors.getZ(index)) roots++;
          if (weight < 0.1 && colors.getZ(index) > colors.getX(index)) ends++;
        }
      }
      expect(roots).toBeGreaterThan(100);
      expect(ends).toBeGreaterThan(20);
    } finally {
      disposeAvatarForgeObject(current);
    }
  });

  for (const [style, frontSign] of [["wavy", 1], ["twintail", -1], ["twin-braid", 1], ["pixie", -1], ["comma", 1], ["crop", -1], ["quiff", 1]] as const) {
    it(`${style}의 염색과 복원이 새로 만든 메시의 정점색과 일치한다`, () => {
      const fit: StudioVrmHeadFit = {
        source: "mesh", center: [0, 0.09, 0], radiusX: 0.1, radiusY: 0.13, radiusZ: 0.115, frontSign,
        eyeCenter: [0, 0.06, 0.08 * frontSign], faceFront: 0.1, torsoRatio: 0.92,
        backClearance: 0.35, collarClearance: 0.12, collarTop: 0.8,
      };
      const hair = applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), style).hair;
      const original: AvatarForgeHairParams = { ...hair, frontPart: "front-see-through", sideTint: "#407481" };
      const next: AvatarForgeHairParams = {
        ...original, baseColor: "#407481", tipColor: "#eba467", shadowColor: "#2f303a", frontTint: "#38529c", shine: 0.88,
        gradientPosition: 0.29, gradientSoftness: 0.14, accentColor: "#a03b95", accentMode: frontSign > 0 ? "inner" : "streak",
      };
      const parts = partsOf(original);
      const nextParts = partsOf(next);
      expect(studioVrmHairShapeKey(nextParts)).toBe(studioVrmHairShapeKey(parts));
      const current = new THREE.Group(), reference = new THREE.Group();
      const layers: StudioVrmHairColorLayer[] = [];
      try {
        const live = addAvatarForgeHairParts(current, original, fit, undefined, undefined, { parts, layers });
        const fresh = addAvatarForgeHairParts(reference, next, fit);
        if (!live || !fresh) throw new Error("비교할 헤어가 없습니다.");
        const main = live.mesh.geometry, outline = live.outline.geometry;
        const colors = main.getAttribute("color");
        const before = colors.array.slice();
        expect(layers.some(layer => layer.roots?.length)).toBe(true);
        repaintStudioVrmHair(main, outline, nextParts, layers);
        expect(main.getAttribute("color")).toBe(colors);
        expect(colors.array.some((v, i) => v !== before[i])).toBe(true);
        for (const key of ["mesh", "outline"] as const) {
          for (const attribute of ["position", "normal", "color"]) {
            const actual = live[key].geometry.getAttribute(attribute).array;
            const expected = fresh[key].geometry.getAttribute(attribute).array;
            expect(actual.length).toBe(expected.length);
            expect(actual.every((v, i) => v === expected[i]), `${key} / ${attribute}`).toBe(true);
          }
        }
        repaintStudioVrmHair(main, outline, parts, layers);
        expect(colors.array.every((v, i) => v === before[i])).toBe(true);
        expect(outline.getAttribute("color").array.every((v, i) => v === before[i])).toBe(true);
      } finally {
        disposeAvatarForgeObject(current);
        disposeAvatarForgeObject(reference);
      }
    });
  }

  it("수치·커트·레이어 순서를 바꾸면 이전 색 버퍼의 위치를 재사용하지 않는다", () => {
    const original = applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), "long").hair;
    const parts = partsOf(original);
    const key = studioVrmHairShapeKey(parts);
    for (const change of [{ length: 0.88 }, { volume: 0.88 }, { frontPart: "front-m-bang" }, { sidePart: "side-none" }] as const) {
      expect(studioVrmHairShapeKey(partsOf({ ...original, ...change }))).not.toBe(key);
    }
    expect(studioVrmHairShapeKey([...parts].reverse())).not.toBe(key);
  });
});
