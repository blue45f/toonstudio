import { Ray, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { buildAvatarForgeHairParts, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { createLocalStudioVrmGenerateMcpHost, generateStudioVrmCharacter } from "./studio-vrm-generate-mcp";
import { buildStudioVrmGenerateAuthoringSnapshot, createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe } from "./studio-vrm-generate-recipe";
import { fitStudioVrmGeneratedHairLock, seatGeneratedHairKnot, shapeGeneratedLock } from "./studio-vrm-generated-hair-lock-fit";
import { eulerXyzMatrix, FULL_UV_RECT, SurfaceBuilder, type MeshVec3 } from "./studio-vrm-humanoid-mesh-geometry";

const head = { center: [0, 1.49, 0] as const, radiusX: 0.092, radiusY: 0.115, radiusZ: 0.099 };

function distance(a: MeshVec3, b: MeshVec3) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function planned(preset: string, id: string, scalpFit: boolean) {
  const source = buildAvatarForgeHairParts(createAvatarForgeState(preset)).find((candidate) => candidate.id === id);
  if (!source) throw new Error(id);
  const part = scalpFit ? shapeGeneratedLock(source) : source;
  const transform = {
    translation: [head.radiusX * part.position[0] / 0.56, head.center[1] + head.radiusY * (part.position[1] - 0.18) / 0.46,
      head.radiusZ * (part.position[2] - 0.015) / 0.54] as const,
    rotation: eulerXyzMatrix(...part.rotation),
    scale: [head.radiusX * part.scale[0] / 0.56, head.radiusY * part.scale[1] / 0.46, head.radiusZ * part.scale[2] / 0.54] as const,
  };
  return { part, transform };
}

function fitted(preset: string, id: string, scalpFit = false) {
  const { part, transform } = planned(preset, id, scalpFit);
  const fit = fitStudioVrmGeneratedHairLock(part, transform, head, scalpFit);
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

describe("작업실에서 새로 생성하는 VRM 헤어", () => {
  it("저장한 레시피로 삐침머리를 다시 만들고 본과 재질의 이름·수는 유지한다", async () => {
    const state = createAvatarForgeState("halfup-idol");
    state.hair = { ...state.hair, shadowColor: "#773355" };
    const result = await generateStudioVrmCharacter({ state }, { host: createLocalStudioVrmGenerateMcpHost() });
    if (result.status !== "ok") throw new Error(result.message);
    expect(result.recipe.hairFit).toBe("scalp");
    const replay = structuredClone(result.recipe);
    expect(Buffer.from(exportStudioVrmFromGenerateRecipe(replay)).equals(result.bytes)).toBe(true);
    const before = createStudioVrmGenerateRecipe({ state }, "srgb");
    expect(before).not.toHaveProperty("hairFit");
    const original = buildStudioVrmGenerateAuthoringSnapshot(before);
    const current = buildStudioVrmGenerateAuthoringSnapshot(replay);
    expect(current.nodes.map(node => node.name)).toEqual(original.nodes.map(node => node.name));
    expect(current.materials?.map(material => material.name)).toEqual(original.materials?.map(material => material.name));
    const hair = current.materials?.find(material => material.name === "Hair")?.mtoon;
    expect(hair?.outlineWidthFactor).toBeLessThanOrEqual(0.00125);
    expect(hair?.shadeColorFactor).not.toEqual(original.materials?.find(material => material.name === "Hair")?.mtoon?.shadeColorFactor);
    const rise = (i: number) => current.nodes.find(node => node.name === `HairJoint_ahoge_${i}`)?.translation?.[1];
    expect(rise(1)).toBeGreaterThan(0);
    expect(rise(3)).toBeLessThan(0);
  });

  it("삐침머리의 굵은 뿌리를 정수리 안에 심고 가는 끝을 옆으로 숙인다", () => {
    const { fit, surface } = fitted("halfup-idol", "ahoge", true);
    const [x, y, z] = fit.spineAt(0);
    expect(Math.hypot(x / head.radiusX, (y - head.center[1]) / head.radiusY, z / head.radiusZ)).toBeLessThan(1);
    const tip = fit.spineAt(1);
    expect(tip[0]).toBeGreaterThan(0.4 * head.radiusX);
    expect(tip[1]).toBeGreaterThan(head.center[1] + head.radiusY);
    expect(fit.spineAt(0.5)[1]).toBeGreaterThan(tip[1]);
    const edge = surface.vertexCount - 14;
    expect(distance(surface.positionAt(edge), surface.positionAt(edge + 6)))
      .toBeLessThan(0.1 * distance(surface.positionAt(0), surface.positionAt(6)));
  });

  it("번의 매듭은 옆머리보다 높고 두상에 붙는다", () => {
    const { part, transform } = planned("elegant-bun", "bun", true);
    const knot = seatGeneratedHairKnot(part, transform, head);
    if (!knot) throw new Error("번 매듭 누락");
    const [x, y, z] = knot.translation;
    expect((y - head.center[1]) / head.radiusY).toBeGreaterThan(0.8);
    expect(Math.hypot(x / head.radiusX, (y - head.center[1]) / head.radiusY, z / head.radiusZ)).toBeCloseTo(1);
  });

  it.each([
    ["pop-twin", "twin-left", "twin-right", -1],
    ["romance-long", "side-left", "side-right", 1],
  ] as const)("%s의 가닥이 좌우 대칭으로 어깨를 지난다", (preset, left, right, facing) => {
    const a = fitted(preset, left, true);
    const b = fitted(preset, right, true);
    for (const t of [0, 1 / 3, 2 / 3, 1]) {
      const [x, y, z] = a.fit.spineAt(t);
      const other = b.fit.spineAt(t);
      expect(other[0]).toBeCloseTo(-x, 7);
      expect(other[1]).toBeCloseTo(y, 7);
      expect(other[2]).toBeCloseTo(z, 7);
    }
    const tip = a.fit.spineAt(1);
    expect(tip[1]).toBeLessThan(head.center[1] - 1.25 * head.radiusY);
    expect(tip[2] * facing).toBeGreaterThan((facing > 0 ? 1 : 1.4) * head.radiusZ);
    expect(a.positions.every(Number.isFinite)).toBe(true);
  });
});
