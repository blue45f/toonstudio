import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRMLoaderPlugin, type VRM } from "@pixiv/three-vrm";
import { BackSide, DoubleSide, FrontSide, Mesh, Ray, SkinnedMesh, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { characterSurfaceTopologyRevision } from "../character-platform/surface-ink/character-surface-ink-three-mesh";
import { studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { repairStudioVrmBlazerSurface } from "./studio-vrm-blazer-surface";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";
import { prepareStudioVrmShoulderSurface } from "./studio-vrm-shoulder-surface";

beforeEach(() => { vi.stubGlobal("self", globalThis); });
afterEach(() => { vi.unstubAllGlobals(); });

async function load(file: string) {
  const bundledUrl = "/vrm/toonstudio-hero-v1/" + file + ".vrm";
  const bytes = readFileSync(join(process.cwd(), "apps/web/public", bundledUrl));
  const contentHash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  const loader = new GLTFLoader().register(parser => new VRMLoaderPlugin(parser));
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  const { userData } = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  const vrm: VRM = userData.vrm;
  const root = vrm.scene;
  vrm.update(0);
  root.updateMatrixWorld(true);
  const part = (name: string) => {
    const mesh = root.getObjectByName("TS_HeroGar_" + name);
    if (!(mesh instanceof SkinnedMesh)) throw new Error(name + " 의상이 필요합니다.");
    return mesh;
  };
  return { root, vrm, part, bundledUrl, contentHash };
}

// 정점 보정 수식과 무관하게 스키닝된 실물 삼각형의 안쪽·바깥쪽까지 거리를 잰다.
function surface(mesh: SkinnedMesh) {
  const index = mesh.geometry.index;
  if (!index) throw new Error("의상 삼각형 누락");
  const vertices = Array.from({ length: mesh.geometry.getAttribute("position").count }, (_, i) =>
    mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld));
  const hit = new Vector3();
  return (ray: Ray) => {
    let outside = Infinity, inside = Infinity;
    for (let i = 0; i < index.count; i += 3) {
      const a = vertices[index.getX(i)]!, b = vertices[index.getX(i + 1)]!, c = vertices[index.getX(i + 2)]!;
      if (ray.intersectTriangle(a, b, c, true, hit)) outside = Math.min(outside, hit.distanceTo(ray.origin));
      if (ray.intersectTriangle(c, b, a, true, hit)) inside = Math.min(inside, hit.distanceTo(ray.origin));
    }
    return { outside, inside };
  };
}

it.each([
  ["romance-female", "knit-cardigan", 0.098, 1.363],
  ["romance-male", "trench-coat", 0.106, 1.514],
  ["rofan-duke", "imperial-uniform-coat", 0.098, 1.527],
  ["academy-female", "school-blazer", 0.094, 1.27],
  ["academy-female-blazer", "school-blazer", 0.094, 1.27],
] as const)("%s의 앞뒤 어깨는 안감 외곽선보다 겉감이 앞에 있고 펜선과 본은 유지된다", async (file, name, x, y) => {
  const { root, part, contentHash, bundledUrl } = await load(file);
  const jacket = part(name + "_main");
  const before = characterSurfaceTopologyRevision(file, jacket);
  const blazer = repairStudioVrmBlazerSurface(root, { contentHash });
  if (file === "romance-male") prepareStudioVrmPortraitSurface(root, { contentHash });
  const { geometry, material, skeleton } = jacket;
  const index = geometry.index?.array.slice();
  const uv = geometry.getAttribute("uv").array.slice();
  const weights = geometry.getAttribute("skinWeight").array.slice();
  prepareStudioVrmShoulderSurface(root, { contentHash }, blazer);
  const rows = studioVrmAuthoringPositionRows(geometry);
  if (!rows?.length) throw new Error("어깨 원본 정점 누락");
  expect(rows.length / 4).toBeLessThan(geometry.getAttribute("position").count / 10);
  prepareStudioVrmShoulderSurface(root, { bundledUrl }, blazer);
  expect(studioVrmAuthoringPositionRows(geometry)).toBe(rows);
  expect(characterSurfaceTopologyRevision(file, jacket)).toBe(before);
  expect(jacket.skeleton).toBe(skeleton);
  expect(jacket.material).toBe(material);
  // 도윤은 앞 단계에서 천을 양면으로 바꾼다. 어깨 보정은 천과 펜선을 그리는 면을 바꾸지 않는다.
  expect(Array.isArray(material) && material.map(m => m.side)).toEqual([file === "romance-male" ? DoubleSide : FrontSide, BackSide]);
  expect(jacket.geometry.index?.array).toEqual(index);
  expect(jacket.geometry.getAttribute("uv").array).toEqual(uv);
  expect(jacket.geometry.getAttribute("skinWeight").array).toEqual(weights);
  const fabric = surface(jacket);
  for (const side of [-1, 1]) {
    for (const front of [-1, 1]) {
      for (const dx of [-0.005, 0, 0.005]) {
        const ray = new Ray(new Vector3(side * (x + dx), y, front), new Vector3(0, 0, -front));
        const { outside, inside } = fabric(ray);
        expect(Number.isFinite(inside)).toBe(true);
        expect(outside + 0.0005).toBeLessThan(inside);
      }
    }
  }
});

it("공작의 양쪽 견장은 팔을 내리거나 들어도 군복에 닿고 금속판 윗면이 보인다", async () => {
  const { root, vrm, part, bundledUrl } = await load("rofan-duke");
  const shell = part("imperial-uniform-coat_main"), plate = part("imperial-uniform-coat_accent");
  const revision = characterSurfaceTopologyRevision("duke", plate);
  prepareStudioVrmShoulderSurface(root, { bundledUrl }, false);
  expect(characterSurfaceTopologyRevision("duke", plate)).toBe(revision);
  for (const degrees of [0, -65, 60]) {
    for (const side of ["left", "right"] as const) {
      const arm = vrm.humanoid.getNormalizedBoneNode(`${side}UpperArm`);
      if (!arm) throw new Error("위팔 관절 누락");
      arm.rotation.z = (side === "left" ? 1 : -1) * degrees * Math.PI / 180;
    }
    vrm.update(0);
    root.updateMatrixWorld(true);
    const fabric = surface(shell), gold = surface(plate);
    const point = (i: number) => plate.getVertexPosition(i, new Vector3()).applyMatrix4(plate.matrixWorld);
    for (const [a, b, c, d] of [[302, 320, 338, 362], [624, 642, 576, 600]] as const) {
      const inner = point(a).lerp(point(b), 0.5), outer = point(c).lerp(point(d), 0.5);
      for (const ratio of [0.4, 0.5, 0.55, 0.65, 0.8]) {
        const start = inner.clone().lerp(outer, ratio);
        start.y += 0.15;
        const ray = new Ray(start, new Vector3(0, -1, 0));
        const { outside, inside } = gold(ray);
        const cloth = fabric(ray).outside;
        expect(Number.isFinite(inside)).toBe(true);
        expect(outside).toBeLessThan(cloth);
        expect(inside).toBeGreaterThanOrEqual(cloth);
      }
    }
  }
});

it("외부 파일·틀린 해시·변경된 견장·다른 부위와 공유한 몸판은 보정하지 않는다", async () => {
  const { root, part, bundledUrl, contentHash } = await load("rofan-duke");
  const shell = part("imperial-uniform-coat_main"), plate = part("imperial-uniform-coat_accent");
  const pos = plate.geometry.getAttribute("position");
  const original = pos.getY(303);
  prepareStudioVrmShoulderSurface(root, { bundledUrl: "https://example.org" + bundledUrl }, false);
  prepareStudioVrmShoulderSurface(root, { contentHash: "sha256:" + "0".repeat(64) }, false);
  pos.setY(303, original + 0.001);
  prepareStudioVrmShoulderSurface(root, { contentHash }, false);
  pos.setY(303, original);
  root.add(new Mesh(shell.geometry, shell.material));
  prepareStudioVrmShoulderSurface(root, { bundledUrl }, false);
  expect(studioVrmAuthoringPositionRows(shell.geometry)).toBeUndefined();
  expect(studioVrmAuthoringPositionRows(plate.geometry)).toBeUndefined();
});
