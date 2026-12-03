import { Ray, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { buildAvatarForgeHairParts, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { fitStudioVrmGeneratedHairLock } from "./studio-vrm-generated-hair-lock-fit";
import { eulerXyzMatrix, FULL_UV_RECT, SurfaceBuilder, type MeshVec3 } from "./studio-vrm-humanoid-mesh-geometry";

const head = { center: [0, 1.49, 0] as const, radiusX: 0.092, radiusY: 0.115, radiusZ: 0.099 };

function distance(a: MeshVec3, b: MeshVec3) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function fitted(preset: string, id: string) {
  const part = buildAvatarForgeHairParts(createAvatarForgeState(preset)).find((candidate) => candidate.id === id);
  if (!part) throw new Error(id);
  const transform = {
    translation: [head.radiusX * part.position[0] / 0.56, head.center[1] + head.radiusY * (part.position[1] - 0.18) / 0.46,
      head.radiusZ * (part.position[2] - 0.015) / 0.54] as const,
    rotation: eulerXyzMatrix(...part.rotation),
    scale: [head.radiusX * part.scale[0] / 0.56, head.radiusY * part.scale[1] / 0.46, head.radiusZ * part.scale[2] / 0.54] as const,
  };
  const fit = fitStudioVrmGeneratedHairLock(part, transform, head);
  if (!fit) throw new Error(id);
  const surface = new SurfaceBuilder();
  fit.write(surface, () => [[0, 1]], FULL_UV_RECT);
  return { fit, surface, ...surface.build() };
}

describe("생성 VRM의 긴 머리", () => {
  it.each([
    ["romance-long", "side-left"], ["wave-diva", "wavy-inner-right"],
    ["halfup-idol", "halfup-side-right"], ["hime-noble", "hime-lock-left"],
  ])("%s의 %s는 좁은 두피 접점에서 시작해 중간 폭을 남긴다", (preset, id) => {
    const { fit, surface } = fitted(preset, id);
    const width = (row: number) => distance(surface.positionAt(row * 18), surface.positionAt(row * 18 + 8));
    const root = fit.spineAt(0);
    expect(Math.hypot(root[0] / head.radiusX, (root[1] - head.center[1]) / head.radiusY, root[2] / head.radiusZ)).toBeLessThan(1);
    expect(width(0)).toBeLessThan(width(10) * 0.1);
    expect(width(10)).toBeGreaterThan(0.02);
    expect(fit.spineAt(1)[1]).toBeLessThan(head.center[1]);
  });

  it.each([["romance-long", "back", 1.55], ["mint-bob", "back", 1.68], ["wave-diva", "wavy-back", 1.57]] as const)(
    "%s의 뒷머리가 귀 앞과 귀 뒤를 덮고 목덜미 아래 옷깃과 등판을 비운다", (preset, id, upperBackDepth) => {
      const { indices, surface } = fitted(preset, id);
      const triangles = Array.from({ length: indices.length / 3 }, (_, i) =>
        indices.slice(i * 3, i * 3 + 3).map((index) => new Vector3(...surface.positionAt(index))));
      function nearest(origin: Vector3, direction: Vector3): Vector3 {
        const ray = new Ray(origin, direction), point = new Vector3();
        let hit: Vector3 | undefined;
        for (const [a, b, c] of triangles) {
          if (ray.intersectTriangle(a, b, c, false, point) && (!hit || origin.distanceToSquared(point) < origin.distanceToSquared(hit))) {
            hit = point.clone();
          }
        }
        if (!hit) throw new Error("모발 단면이 끊김");
        return hit;
      }
      for (const earDepth of [-0.18, 0, 0.18]) {
        const origin = new Vector3(2 * head.radiusX, head.center[1], earDepth * head.radiusZ);
        expect(nearest(origin, new Vector3(-1, 0, 0)).x).toBeGreaterThan(1.1 * head.radiusX);
      }
      const collar = new Vector3(0, head.center[1] - 1.22 * head.radiusY, -2 * head.radiusZ);
      expect(nearest(collar, new Vector3(0, 0, 1)).z).toBeLessThan(-1.28 * head.radiusZ);
      const upperBack = new Vector3(0, head.center[1] - 1.7 * head.radiusY, -2 * head.radiusZ);
      expect(nearest(upperBack, new Vector3(0, 0, 1)).z).toBeLessThan(-upperBackDepth * head.radiusZ);
    },
  );

  it.each([["romance-long", "side-left"], ["romance-long", "back"], ["wave-diva", "wavy-back"]])(
    "%s의 %s는 경계나 퇴화 삼각형이 없는 바깥 감김 폐곡면이다", (preset, id) => {
      const { indices, surface } = fitted(preset, id);
      const edges = new Map<string, number>();
      let volume = 0, minimumArea = Infinity;
      for (let i = 0; i < indices.length; i += 3) {
        const triangle = indices.slice(i, i + 3);
        const [a, b, c] = triangle.map((index) => surface.positionAt(index));
        const ab = b.map((value, j) => value - a[j]);
        const ac = c.map((value, j) => value - a[j]);
        const cross = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
        minimumArea = Math.min(minimumArea, Math.hypot(...cross) / 2);
        volume += (a[0] * cross[0] + a[1] * cross[1] + a[2] * cross[2]) / 6;
        triangle.forEach((start, j) => {
          const end = triangle[(j + 1) % 3];
          const key = [Math.min(start, end), Math.max(start, end)].join("/");
          edges.set(key, (edges.get(key) ?? 0) + 1);
        });
      }
      expect([...new Set(edges.values())]).toEqual([2]);
      expect(minimumArea).toBeGreaterThan(1e-13);
      expect(volume).toBeGreaterThan(0);
    },
  );
});
