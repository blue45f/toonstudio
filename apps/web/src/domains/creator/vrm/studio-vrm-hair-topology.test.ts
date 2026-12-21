import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { describe, expect, it } from "vitest";

import { mergeStudioVrmAuthoredHairGeometry } from "./studio-vrm-authored-hair-geometry";
import {
  applyAvatarForgeHairStyleRecipe, buildAvatarForgeHairParts, createAvatarForgeState,
} from "./studio-vrm-avatar-forge";
import { expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts } from "./studio-vrm-avatar-forge-hair-object";
import { smoothStudioVrmCoincidentNormals } from "./studio-vrm-custom-part-geometry";
import { mergeHairSurfaces, setHairClumpGrid } from "./studio-vrm-hair-topology";

function trianglesOf(surface: THREE.BufferGeometry) {
  if (!surface.index) throw new Error("헤어 삼각형 인덱스가 없습니다.");
  return surface.index.array;
}

function requireSurface(surface: THREE.BufferGeometry | null) {
  if (!surface) throw new Error("헤어 병합 결과가 없습니다.");
  return surface;
}

describe("헤어 가닥의 격자와 이음매", () => {
  it("위치가 없거나 3차원이 아닌 가닥은 병합하지 않는다", () => {
    const surface = new THREE.BufferGeometry().setIndex([0, 1, 2]);
    expect(mergeHairSurfaces([surface])).toBeNull();
    surface.setAttribute("position", new THREE.Float32BufferAttribute(6, 2));
    expect(mergeHairSurfaces([surface])).toBeNull();
    surface.dispose();
  });

  it("한 가닥의 UV나 삼각형을 수정해도 다른 가닥과 다음 생성본에 남지 않는다", () => {
    const first = new THREE.BufferGeometry(), second = new THREE.BufferGeometry();
    setHairClumpGrid(first);
    setHairClumpGrid(second);
    const uv = first.getAttribute("uv").array.slice();
    const triangles = trianglesOf(first).slice();
    first.getAttribute("uv").array.fill(0);
    trianglesOf(first).fill(0);
    first.dispose();
    const next = new THREE.BufferGeometry();
    setHairClumpGrid(next);
    for (const part of [second, next]) {
      expect(part.getAttribute("uv").array.every((v, i) => v === uv[i])).toBe(true);
      expect(trianglesOf(part).every((v, i) => v === triangles[i])).toBe(true);
      part.dispose();
    }
  });

  it("머리 전체의 마지막 정점 번호가 65535부터는 32비트 인덱스를 사용한다", () => {
    const triangle = (count: number) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(count * 3, 3));
      geometry.setIndex([0, 1, count - 1]);
      return geometry;
    };
    for (const size of [65532, 65533]) {
      const inputs = [triangle(size), triangle(3)];
      const merged = requireSurface(mergeHairSurfaces(inputs));
      const reference = mergeGeometries(inputs);
      expect(trianglesOf(merged).constructor).toBe(trianglesOf(reference).constructor);
      expect(Array.from(trianglesOf(merged))).toEqual(Array.from(trianglesOf(reference)));
      for (const item of [...inputs, merged, reference]) item.dispose();
    }
  });

  it("기본 격자 밖의 좌표를 다른 이음매와 섞지 않고 예각을 구분한다", () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([
      1, 0, 0, 1, 0, 0, 0, 131072, 0, 0, 131072, 0,
    ], 3));
    const normal = new THREE.Float32BufferAttribute([
      1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1,
    ], 3);
    geometry.setAttribute("normal", normal);
    smoothStudioVrmCoincidentNormals(geometry, { tolerance: 1, creaseAngleDeg: 70 });
    expect(normal.getY(0)).toBe(0);
    smoothStudioVrmCoincidentNormals(geometry, { tolerance: 1, creaseAngleDeg: 180 });
    for (const i of [0, 1]) {
      expect(normal.getX(i)).toBeCloseTo(Math.SQRT1_2);
      expect(normal.getY(i)).toBeCloseTo(Math.SQRT1_2);
      expect(normal.getZ(i)).toBe(0);
    }
    expect(normal.getZ(2)).toBe(1);
    expect(normal.getZ(3)).toBe(1);
    geometry.dispose();
  });

  it("단발·크롭·올림머리를 따로 구부려 병합한 경우와 가닥의 모든 정점 속성이 같다", () => {
    for (const style of ["bob", "crop", "bun"] as const) {
      const hair = applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), style).hair;
      const parts = buildAvatarForgeHairParts({
        ...hair, sideTint: "#388799", backTint: "#5a2553", accentMode: "inner", accentColor: "#444bc8",
      }, expandAvatarForgeHairPartsForRender);
      const locks = fitAvatarForgeHairParts(parts, {
        source: "mesh", center: [0, 0.09, 0], radiusX: 0.1, radiusY: 0.13, radiusZ: 0.115,
        frontSign: 1, eyeCenter: [0, 0.06, 0.08], faceFront: 0.1, torsoRatio: 0.92,
      }).filter(lock => lock.spine && lock.part.primitive === "tapered-capsule");
      // 캡을 섞기 전 각 가닥의 색과 자리만 비교한다.
      expect(locks.length).toBeGreaterThan(1);
      const pieces = locks.map(lock => requireSurface(mergeStudioVrmAuthoredHairGeometry([lock])));
      const expected = mergeGeometries(pieces);
      const actual = requireSurface(mergeStudioVrmAuthoredHairGeometry(locks));
      const indices = trianglesOf(actual), reference = trianglesOf(expected);
      expect(indices.length).toBe(reference.length);
      expect(indices.every((v, i) => v === reference[i])).toBe(true);
      for (const name of ["position", "normal", "uv", "color"]) {
        const a = actual.getAttribute(name).array;
        const b = expected.getAttribute(name).array;
        expect(a.length).toBe(b.length);
        expect(a.every((v, i) => v === b[i]), style + " / " + name).toBe(true);
      }
      for (const item of [...pieces, actual, expected]) item.dispose();
    }
  });
});
