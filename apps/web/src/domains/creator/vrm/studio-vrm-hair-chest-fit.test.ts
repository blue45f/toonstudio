import { readFileSync } from "node:fs";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";

import { HAIR_COMBINATIONS, hairCombinationPlan } from "../character-platform/sculpt-workspace/character-hair-combinations";

import { mergeStudioVrmAuthoredHairGeometry } from "./studio-vrm-authored-hair-geometry";
import { buildAvatarForgeHairParts } from "./studio-vrm-avatar-forge";
import { expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts } from "./studio-vrm-avatar-forge-hair-object";
import { clearStudioVrmHairCollar } from "./studio-vrm-hair-lock-spine";
import type { StudioVrmHeadFit } from "./studio-vrm-head-fit";
import { measureStudioVrmHeadFit } from "./studio-vrm-head-measure";

afterEach(() => { vi.unstubAllGlobals(); });

async function loadCharacter(file: string) {
  vi.stubGlobal("self", globalThis);
  const loader = new GLTFLoader();
  loader.register(() => ({ name: "의상 표면 측정", loadTexture: async () => new THREE.Texture() }));
  loader.register(parser => new VRMLoaderPlugin(parser));
  const bytes = readFileSync("apps/web/public/vrm/" + file);
  const gltf = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  const vrm = gltf.userData.vrm as VRM;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  return vrm;
}

/** 본체와 귀·상의 삼각형을 모발과 같은 머리 좌표계에 옮긴다. 원본 뒷머리 재질은 제외한다. */
function bodySurface(vrm: VRM, head: THREE.Object3D) {
  const local = head.matrixWorld.clone().invert();
  const vertices: number[] = [], triangles: number[] = [];
  const p = new THREE.Vector3();
  vrm.scene.traverse(node => {
    if (!(node instanceof THREE.SkinnedMesh) || !/^(body|cloth|face|TS_Body|TS_HeroGar_)/i.test(node.name) || node.name.includes("tiara")) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    if (materials.some(material => /_HAIR/.test(material.name))) return;
    const index = node.geometry.getIndex()!;
    const toHead = local.clone().multiply(node.matrixWorld);
    const seen = new Map<number, number>();
    for (let i = 0; i < index.count; i++) {
      const vertex = index.getX(i);
      let offset = seen.get(vertex);
      if (offset === undefined) {
        node.getVertexPosition(vertex, p).applyMatrix4(toHead);
        offset = vertices.length / 3;
        vertices.push(p.x, p.y, p.z);
        seen.set(vertex, offset);
      }
      triangles.push(offset);
    }
  });
  const surface = new THREE.BufferGeometry();
  surface.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  surface.setIndex(triangles);
  return new MeshBVH(surface);
}

/** 좌우 측면에서 두상 바깥쪽 귀가 옆머리 위로 뚫고 나오지 않아야 한다. */
function checkEars(fit: StudioVrmHeadFit, surface: MeshBVH, locks: ReturnType<typeof fitAvatarForgeHairParts>) {
  const { center, radiusX, radiusY, radiusZ, frontSign } = fit;
  const hair = new MeshBVH(mergeStudioVrmAuthoredHairGeometry(locks)!);
  for (const side of [-1, 1]) {
    const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(-side, 0, 0));
    let samples = 0, exposed = 0;
    for (let drop = 0.14; drop < 0.4; drop += 0.02) {
      for (let depth = -0.32; depth <= 0; depth += 0.02) {
        ray.origin.set(center[0] + 0.4 * side, center[1] - drop * radiusY, center[2] + frontSign * depth * radiusZ);
        const ear = surface.raycastFirst(ray, THREE.DoubleSide, 0, 0.4);
        if (!ear || (ear.point.x - center[0]) * side <= radiusX) continue;
        samples++;
        const lock = hair.raycastFirst(ray, THREE.DoubleSide, 0, 0.4);
        if (!lock || lock.distance > ear.distance) exposed++;
      }
    }
    expect(samples).toBeGreaterThan(10);
    expect(exposed).toBe(0);
  }
  hair.geometry.dispose();
}

it.each(["sample.vrm", "Sendagaya_Shibu.vrm"])("%s에서 커튼 웨이브가 귀를 덮고 상의 앞면 밖으로 이어진다", async file => {
  const vrm = await loadCharacter(file);
  const head = vrm.humanoid.getNormalizedBoneNode("head")!;
  const { fit } = measureStudioVrmHeadFit(vrm, head);
  expect(fit.backProfile).toBeDefined();
  const { center, radiusY, frontSign } = fit;
  const hair = hairCombinationPlan(HAIR_COMBINATIONS.find(item => item.id === "wave")!).preview;
  const parts = buildAvatarForgeHairParts(hair, expandAvatarForgeHairPartsForRender);
  const locks = fitAvatarForgeHairParts(parts, fit);
  const previous = fitAvatarForgeHairParts(parts, { ...fit, chestSupport: undefined, earClearance: undefined });
  const front = locks.filter(({ part }) => part.role === "side" && part.position[2] > 0);
  // 원래 옷 밖에 있는 시온과 두 캐릭터의 뿌리·뒷머리는 보정으로 움직이지 않는다.
  locks.forEach((lock, i) => {
    if (!lock.spine) return;
    const unchanged = (p: THREE.Vector3) => {
      if (file === "Sendagaya_Shibu.vrm") return true;
      const drop = (center[1] - p.y) / radiusY;
      if (lock.part.id.startsWith("side-layer-")) return drop < -0.1 || drop > 0.7;
      return !front.includes(lock) || drop < 0.9;
    };
    expect(lock.spine.points.filter(unchanged)).toEqual(previous[i].spine!.points.filter(unchanged));
  });

  const surface = bodySurface(vrm, head);
  checkEars(fit, surface, locks);
  const hairGeometry = mergeStudioVrmAuthoredHairGeometry(front)!;
  const position = hairGeometry.getAttribute("position");
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, 0, -frontSign));
  let samples = 0;
  let clearance = Infinity;
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) > center[1] - 0.8 * radiusY) continue;
    ray.origin.set(position.getX(i), position.getY(i), center[2] + 0.4 * frontSign);
    const hit = surface.raycastFirst(ray, THREE.DoubleSide, 0, 0.4);
    if (!hit) continue;
    samples++;
    clearance = Math.min(clearance, (position.getZ(i) - hit.point.z) * frontSign);
  }
  expect(samples).toBeGreaterThan(800);
  expect(clearance).toBeGreaterThan(0);
  expect(clearance).toBeLessThan(0.005);
  hairGeometry.dispose();
  surface.geometry.dispose();
  VRMUtils.deepDispose(vrm.scene);
});

it.each([
  ["rofan-empress", 0.32], ["rofan-duke", 0.5], ["chibi-mascot", 0.55],
] as const)("%s의 어깨·등판을 따라 긴 모발이 옷 안으로 들어가거나 뜨지 않는다", async (id, maxGap) => {
  const vrm = await loadCharacter("toonstudio-hero-v1/" + id + ".vrm");
  const head = vrm.humanoid.getNormalizedBoneNode("head")!;
  const { fit } = measureStudioVrmHeadFit(vrm, head);
  const { center, radiusY, radiusZ, frontSign } = fit;
  const surface = bodySurface(vrm, head);
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, 0, frontSign));
  const n = new THREE.Vector3();
  for (const cut of ["wave", "pony", "wolf"]) {
    const hair = hairCombinationPlan(HAIR_COMBINATIONS.find(item => item.id === cut)!).preview;
    const parts = buildAvatarForgeHairParts(hair, expandAvatarForgeHairPartsForRender);
    const geometry = mergeStudioVrmAuthoredHairGeometry(fitAvatarForgeHairParts(parts, fit))!;
    const p = geometry.getAttribute("position"), normal = geometry.getAttribute("normal");
    const before = p.clone();
    clearStudioVrmHairCollar(geometry, fit);
    const gaps: number[] = [];
    let error = 0;
    for (let i = 0; i < p.count; i++) {
      if (before.getY(i) >= center[1] || (before.getZ(i) - center[2]) * frontSign >= 0) {
        error = Math.max(error, Math.abs(p.getZ(i) - before.getZ(i)));
      }
      if (p.getY(i) > center[1] - 0.93 * radiusY || (center[2] - p.getZ(i)) * frontSign <= 0.025 * radiusZ) continue;
      error = Math.max(error, Math.abs(n.fromBufferAttribute(normal, i).length() - 1));
      ray.origin.set(p.getX(i), p.getY(i), center[2] - 0.8 * frontSign);
      const hit = surface.raycastFirst(ray, THREE.DoubleSide, 0, 0.8);
      if (hit) gaps.push((hit.point.z - p.getZ(i)) * frontSign / radiusZ);
    }
    expect(error, cut).toBeLessThan(1e-5);
    expect(gaps.length, cut).toBeGreaterThan(500);
    gaps.sort((a, b) => a - b);
    expect(gaps[0], cut).toBeGreaterThan(0);
    expect(gaps[Math.floor(gaps.length / 2)], cut).toBeLessThan(maxGap);
    // 정점 사이의 삼각형이 좁은 옷깃 모서리를 뚫는지도 확인한다.
    const strands = new MeshBVH(geometry, { indirect: true });
    expect(strands.bvhcast(surface, new THREE.Matrix4(), {
      intersectsTriangles: (a, b) => a.intersectsTriangle(b),
    }), cut).toBe(false);
    geometry.dispose();
  }
  surface.geometry.dispose();
  VRMUtils.deepDispose(vrm.scene);
});

it("등판에 닿지 않는 짧은 머리에는 긴 머리의 어깨 곡선을 적용하지 않는다", async () => {
  const vrm = await loadCharacter("toonstudio-hero-v1/rofan-empress.vrm");
  const head = vrm.humanoid.getNormalizedBoneNode("head")!;
  const { fit } = measureStudioVrmHeadFit(vrm, head);
  expect(fit.backProfile).toBeDefined();
  for (const cut of ["bob", "crop", "bun"]) {
    const hair = hairCombinationPlan(HAIR_COMBINATIONS.find(item => item.id === cut)!).preview;
    const parts = buildAvatarForgeHairParts(hair, expandAvatarForgeHairPartsForRender);
    const geometry = mergeStudioVrmAuthoredHairGeometry(fitAvatarForgeHairParts(parts, fit))!;
    const expected = geometry.clone();
    clearStudioVrmHairCollar(expected, { ...fit, backProfile: undefined });
    clearStudioVrmHairCollar(geometry, fit);
    for (const key of ["position", "normal"]) {
      const baseline = expected.getAttribute(key).array;
      expect(geometry.getAttribute(key).array.every((v, i) => v === baseline[i]), cut).toBe(true);
    }
    expected.dispose();
    geometry.dispose();
  }
  VRMUtils.deepDispose(vrm.scene);
});

it.each([
  ["toonstudio-hero-v1/action-hunter.vrm", ["wave", "wolf"]],
  ["AliciaSolid.vrm", ["wave"]],
  ["Vivi.vrm", ["wave"]],
  ["sample.vrm", ["pony", "wolf"]],
  ["Sendagaya_Shibu.vrm", ["wolf"]],
] as const)("%s에서 턱 아래 잔가닥과 안으로 감기는 옆머리가 옷깃·앞판과 교차하지 않는다", async (file, cuts) => {
  const vrm = await loadCharacter(file);
  const head = vrm.humanoid.getNormalizedBoneNode("head")!;
  const { fit } = measureStudioVrmHeadFit(vrm, head);
  const surface = bodySurface(vrm, head);
  const line = new THREE.Line3();
  const belowChin = fit.center[1] - 0.93 * fit.radiusY;
  for (const cut of cuts) {
    const hair = hairCombinationPlan(HAIR_COMBINATIONS.find(item => item.id === cut)!).preview;
    const parts = buildAvatarForgeHairParts(hair, expandAvatarForgeHairPartsForRender);
    const front = fitAvatarForgeHairParts(parts, fit).filter(({ part }) => part.role === "side" && part.position[2] > 0);
    const strands = new MeshBVH(mergeStudioVrmAuthoredHairGeometry(front)!);
    expect(strands.bvhcast(surface, new THREE.Matrix4(), {
      intersectsTriangles: (a, b) => a.intersectsTriangle(b, line, true) && Math.min(line.start.y, line.end.y) < belowChin,
    }), cut).toBe(false);
    strands.geometry.dispose();
  }
  surface.geometry.dispose();
  VRMUtils.deepDispose(vrm.scene);
});

it.each(["sample.vrm", "Sendagaya_Shibu.vrm"])("%s에서 올림머리가 귀와 눈매, 옷깃을 파고들지 않는다", async file => {
  const vrm = await loadCharacter(file);
  const head = vrm.humanoid.getNormalizedBoneNode("head")!;
  const { fit } = measureStudioVrmHeadFit(vrm, head);
  const { center, radiusX, radiusY, radiusZ, frontSign } = fit;
  const surface = bodySurface(vrm, head);
  const preset = HAIR_COMBINATIONS.find(item => item.id === "bun");
  if (!preset) throw new Error("올림머리 누락");
  const parts = buildAvatarForgeHairParts(hairCombinationPlan(preset).preview, expandAvatarForgeHairPartsForRender);
  const geometry = mergeStudioVrmAuthoredHairGeometry(fitAvatarForgeHairParts(parts, fit));
  if (!geometry) throw new Error("머리 형상 누락");
  clearStudioVrmHairCollar(geometry, fit);
  const hair = new MeshBVH(geometry);
  const line = new THREE.Line3();
  const exposed = (p: THREE.Vector3) => {
    const x = Math.abs(p.x - center[0]) / radiusX;
    const drop = (center[1] - p.y) / radiusY;
    const depth = (p.z - center[2]) * frontSign / radiusZ;
    return drop > 0.91 || (drop > 0.05 && (x > 0.82 && Math.abs(depth) < 0.4 || x < 0.62 && depth > 0.48));
  };
  expect(hair.bvhcast(surface, new THREE.Matrix4(), {
    intersectsTriangles: (a, b) => a.intersectsTriangle(b, line, true) && (exposed(line.start) || exposed(line.end)),
  })).toBe(false);
  geometry.dispose();
  surface.geometry.dispose();
  VRMUtils.deepDispose(vrm.scene);
});
