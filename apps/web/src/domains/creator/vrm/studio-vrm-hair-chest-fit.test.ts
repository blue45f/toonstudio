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
    if (!(node instanceof THREE.SkinnedMesh) || !/^(Body|Face)/.test(node.name)) return;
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
