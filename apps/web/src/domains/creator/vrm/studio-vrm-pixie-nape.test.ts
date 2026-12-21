import { DoubleSide, Ray, Vector3 } from "three";
import { MeshBVH } from "three-mesh-bvh";
import { expect, it } from "vitest";

import { HAIR_COMBINATIONS, hairCombinationPlan } from "../character-platform/sculpt-workspace/character-hair-combinations";

import { mergeStudioVrmAuthoredHairGeometry, studioVrmHairShapeKey } from "./studio-vrm-authored-hair-geometry";
import { buildAvatarForgeHairParts, type AvatarForgeHairParams, type AvatarForgeHairPart } from "./studio-vrm-avatar-forge";
import { expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts } from "./studio-vrm-avatar-forge-hair-object";
import { fitStudioVrmGeneratedHairLock, shapeGeneratedLock } from "./studio-vrm-generated-hair-lock-fit";
import type { StudioVrmHeadFit } from "./studio-vrm-head-fit";
import { eulerXyzMatrix, FULL_UV_RECT, SurfaceBuilder } from "./studio-vrm-humanoid-mesh-geometry";

function crop(change: Partial<AvatarForgeHairParams> = {}, detailed = true) {
  const entry = HAIR_COMBINATIONS.find(item => item.id === "crop");
  if (!entry) throw new Error("가르마 숏컷 조합이 필요합니다.");
  return buildAvatarForgeHairParts(
    { ...hairCombinationPlan(entry).preview, ...change },
    detailed ? expandAvatarForgeHairPartsForRender : undefined,
  );
}

const isNape = (part: AvatarForgeHairPart) => part.sectionCut === "tapered-nape";

// 두상 실측값으로 정면 축이 반대인 모델과 가로세로 비율이 다른 모델을 함께 확인한다.
const heads: readonly StudioVrmHeadFit[] = [
  { source: "mesh", frontSign: 1, center: [0, 0.08566, -0.00309], eyeCenter: [0, 0.06264, 0.02144],
    radiusX: 0.10246, radiusY: 0.1358, radiusZ: 0.11854, faceFront: 0.10238 },
  { source: "mesh", frontSign: -1, center: [0, 0.08539, 0.00199], eyeCenter: [0, 0.06215, -0.02836],
    radiusX: 0.10481, radiusY: 0.13849, radiusZ: 0.12093, faceFront: 0.10454 },
  { source: "mesh", frontSign: 1, center: [0, 0.11032, -0.00606], eyeCenter: [0, 0.08133, 0.10558],
    radiusX: 0.17903, radiusY: 0.18798, radiusZ: 0.18981, faceFront: 0.14759, torsoRatio: 0.548 },
];

it.each(heads)("가르마 숏컷이 뒤통수를 덮고 귀를 비워 둔다 · 두상 반경 $radiusX", fit => {
  const { center: [cx, cy, cz], radiusX, radiusY, radiusZ, frontSign } = fit;
  const locks = fitAvatarForgeHairParts(crop().filter(isNape), fit);
  const geometry = mergeStudioVrmAuthoredHairGeometry(locks);
  if (!geometry) throw new Error("목덜미 가닥이 없습니다.");
  try {
    const surface = new MeshBVH(geometry);
    const ray = new Ray(new Vector3(), new Vector3(0, 0, frontSign));
    for (const y of [-0.39, -0.47, -0.53]) {
      for (let col = -10; col <= 10; col++) {
        ray.origin.set(cx + col * 0.05 * radiusX, cy + y * radiusY, cz - frontSign * 2 * radiusZ);
        expect(surface.raycastFirst(ray, DoubleSide, 0, 1.9 * radiusZ)).not.toBeNull();
      }
    }
    for (const side of [-1, 1]) {
      ray.direction.set(-side, 0, 0);
      for (const y of [-0.1, -0.2, -0.3, -0.37]) {
        for (const depth of [-0.24, -0.16, -0.08, 0]) {
          ray.origin.set(cx + side * 2 * radiusX, cy + y * radiusY, cz + frontSign * depth * radiusZ);
          expect(surface.raycastFirst(ray, DoubleSide)).toBeNull();
        }
      }
    }
    const tips = locks.map(({ spine }) => {
      const point = spine?.points.at(-1);
      if (!point) throw new Error("목덜미 끝점이 없습니다.");
      return (point.y - cy) / radiusY;
    });
    expect(Math.min(...tips)).toBeGreaterThan(-0.8);
    expect(Math.max(...tips) - Math.min(...tips)).toBeGreaterThan(0.23);
  } finally {
    geometry.dispose();
  }
});

it("편집과 생성 VRM에서 같은 중심선으로 목덜미를 굽고 염색과 길이 조절을 유지한다", () => {
  const fit = heads[0];
  const rendered = crop().filter(isNape);
  const baked = crop({}, false).filter(isNape);
  expect(baked).toEqual(rendered);
  expect(rendered).toHaveLength(11);
  expect(rendered.some(part => part.id === "pixie-nape")).toBe(true);
  expect(rendered.every(part => part.role === "back" && part.id.startsWith("pixie-nape"))).toBe(true);
  expect(new Set(rendered.map(part => part.id)).size).toBe(rendered.length);
  const builder = new SurfaceBuilder();
  const fitted = fitAvatarForgeHairParts(rendered, fit);
  baked.forEach((source, i) => {
    const part = shapeGeneratedLock(source);
    expect(part).toEqual(source);
    const transform = { translation: fit.center, rotation: eulerXyzMatrix(...part.rotation), scale: part.scale };
    const lock = fitStudioVrmGeneratedHairLock(part, transform, fit, true);
    const spine = fitted[i].spine;
    if (!lock || !spine) throw new Error("작업실 또는 내보내기에서 갈래가 빠졌습니다.");
    for (const index of [0, 12, 20, 24]) expect(lock.spineAt(index / 24)).toEqual(spine.points[index].toArray());
    lock.write(builder, () => [[0, 1]], FULL_UV_RECT);
  });
  const exported = builder.build();
  expect(exported.indices.length).toBeGreaterThan(0);
  expect(exported.positions.every(Number.isFinite)).toBe(true);
  expect(exported.normals.every(Number.isFinite)).toBe(true);
  const colored = crop({ backTint: "#915442" }).filter(isNape);
  expect(colored.every(part => part.baseColor === "#915442")).toBe(true);
  expect(studioVrmHairShapeKey(colored)).toBe(studioVrmHairShapeKey(rendered));
  const long = crop({ length: 0.9 }).filter(isNape);
  expect(long[0].shortLock?.end).toBeGreaterThan(rendered[0].shortLock?.end ?? Infinity);
});

it("뒷머리만 교체하면 앞·옆머리가 유지되고 다른 조합에는 숏컷 목덜미가 붙지 않는다", () => {
  const base = crop();
  const swapped = crop({ backPart: "back-high-ponytail" });
  const notBack = (part: AvatarForgeHairPart) => part.role === "side" || part.role === "bang";
  expect(swapped.filter(notBack)).toEqual(base.filter(notBack));
  expect(swapped.some(isNape)).toBe(false);
  for (const item of HAIR_COMBINATIONS) {
    if (item.id === "crop") continue;
    expect(buildAvatarForgeHairParts(hairCombinationPlan(item).preview, expandAvatarForgeHairPartsForRender).some(isNape)).toBe(false);
  }
});
