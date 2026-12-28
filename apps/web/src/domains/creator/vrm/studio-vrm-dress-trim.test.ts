import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { VRMUtils } from "@pixiv/three-vrm";
import { SkinnedMesh, Texture, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { afterEach, expect, it, vi } from "vitest";

import { characterSurfaceTopologyRevision } from "../character-platform/surface-ink/character-surface-ink-three-mesh";
import { restStudioVrmBodyOnFloor } from "./studio-vrm-body-on-floor";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { prepareStudioVrmDressTrim } from "./studio-vrm-dress-trim";
import { findPoseById } from "./studio-vrm-poser-helpers";
import { applyPoseToVrm } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";

const file = "toonstudio-hero-v1/rofan-empress.vrm";
const bundledUrl = "/vrm/" + file;
const bytes = readFileSync("apps/web/public" + bundledUrl);
const contentHash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
afterEach(() => { vi.unstubAllGlobals(); });

async function load() {
  vi.stubGlobal("self", globalThis);
  const loader = new GLTFLoader().register(() => ({ name: "no-textures", loadTexture: async () => new Texture() }));
  return (await loader.parseAsync(Uint8Array.from(bytes).buffer, "")).scene;
}

function skirt(root: Object3D) {
  const main = root.getObjectByName("TS_HeroGar_rofan-layered-skirt_main");
  const trim = root.getObjectByName("TS_HeroGar_rofan-layered-skirt_trim");
  if (!(main instanceof SkinnedMesh) || !(trim instanceof SkinnedMesh)) throw new Error("두 겹 치마가 필요합니다.");
  return { main, trim };
}

// 단면별 정점 개수나 이음매 위치를 모르는 상태에서 원래 가장 가까웠던 겉감을 찾는다.
function contacts(root: Object3D) {
  const { main, trim } = skirt(root);
  const outer = main.geometry.getAttribute("position");
  const p = new Vector3(), q = new Vector3();
  const measure = (mesh: SkinnedMesh, first: number, end: number, begin: number, limit: number, radius: number) => {
    const position = mesh.geometry.getAttribute("position");
    const anchors: number[] = [];
    for (let i = first; i < end; i++) {
      p.fromBufferAttribute(position, i);
      let nearest = -1, distance = Infinity;
      for (let k = begin; k < limit; k++) {
        const d = p.distanceToSquared(q.fromBufferAttribute(outer, k));
        if (d < distance) { distance = d; nearest = k; }
      }
      if (Math.sqrt(distance) > radius) throw new Error("치마 원본의 접점이 달라졌습니다.");
      anchors.push(nearest);
    }
    return () => {
      let gap = 0;
      anchors.forEach((anchor, i) => {
        main.getVertexPosition(anchor, p).applyMatrix4(main.matrixWorld);
        mesh.getVertexPosition(first + i, q).applyMatrix4(mesh.matrixWorld);
        gap = Math.max(gap, p.distanceTo(q));
      });
      return gap;
    };
  };
  const hem = measure(trim, 0, 768, 0, 96, 0.00651);
  const middle = measure(trim, 768, 1484, 1960, 2048, 0.00551);
  const lower = measure(main, 884, 1864, 0, 884, 0.00321);
  const upper = measure(main, 2490, 3108, 1960, 2490, 0.00321);
  return () => {
    root.updateMatrixWorld(true);
    return { hem: hem(), middle: middle(), lining: Math.max(lower(), upper()) };
  };
}

function expectContact(gaps: ReturnType<ReturnType<typeof contacts>>, id: string) {
  expect(gaps.hem, id).toBeLessThan(0.00651);
  expect(gaps.middle, id).toBeLessThan(0.00551);
  expect(gaps.lining, id).toBeLessThan(0.00321);
}

it("실제 원고 모델에서 오른쪽 허벅지를 90도 올려도 안감과 두 줄 레이스가 겉감에 붙는다", async () => {
  const root = await load();
  const measure = contacts(root);
  const thigh = root.getObjectByName("mixamorigRightUpLeg");
  if (!thigh) throw new Error("오른쪽 허벅지 뼈가 없습니다.");
  const neutral = thigh.quaternion.clone();
  const rest = measure();
  expect(rest.hem).toBeGreaterThan(0.008);
  expect(rest.lining).toBeGreaterThan(0.008);
  thigh.rotateX(-Math.PI / 2);
  const before = measure();
  expect(before.hem).toBeGreaterThan(0.35);
  expect(before.middle).toBeGreaterThan(0.1);
  expect(before.lining).toBeGreaterThan(0.5);
  prepareStudioVrmDressTrim(root, { contentHash });
  expectContact(measure(), "허벅지 굽힘");
  thigh.quaternion.copy(neutral);
  expectContact(measure(), "기본 자세");
});

it("작업실의 통합 뼈대에서 바닥 앉기·킥·한쪽 무릎 자세를 연달아 바꿔도 원단이 벌어지지 않는다", async () => {
  const vrm = await loadBundledCharacter(file);
  try {
    VRMUtils.combineSkeletons(vrm.scene);
    const measure = contacts(vrm.scene);
    const apply = (id: string) => {
      const preset = findPoseById(id);
      if (!preset) throw new Error("작업실 포즈가 없습니다.");
      const bones = retargetStudioVrmPresetPose(vrm, preset.bones);
      const pose = preset.bodyOnFloor ? restStudioVrmBodyOnFloor(vrm, { bones }, []) : bones;
      expect(applyPoseToVrm(vrm, pose, 0)).toBe(true);
    };
    apply("xp_kick");
    expect(measure().hem).toBeGreaterThan(0.05);
    prepareStudioVrmDressTrim(vrm.scene, { bundledUrl });
    for (const id of ["xp_sit_floor", "xp_kick", "xp_propose_kneel", "xp_kneel", "ni_calm_front"]) {
      apply(id);
      expectContact(measure(), id);
    }
  } finally {
    VRMUtils.deepDispose(vrm.scene);
  }
});

it("공유 지오메트리를 복제해 한 번만 보정하고 겉감·허리 장식·원고 펜선 좌표계를 유지한다", async () => {
  const root = await load();
  const sibling = clone(root);
  const { main, trim } = skirt(root);
  const originals = [main, trim].map(mesh => ({
    geometry: mesh.geometry, topology: characterSurfaceTopologyRevision("dress", mesh),
    indices: mesh.geometry.attributes.skinIndex.array.slice(), weights: mesh.geometry.attributes.skinWeight.array.slice(),
  }));
  prepareStudioVrmDressTrim(root, { contentHash });
  const fixed = [main.geometry, trim.geometry];
  prepareStudioVrmDressTrim(root, { bundledUrl });
  const other = skirt(sibling);
  [main, trim].forEach((mesh, k) => {
    const { geometry, topology, indices, weights } = originals[k];
    expect(mesh.geometry).not.toBe(geometry);
    expect(mesh.geometry).toBe(fixed[k]);
    expect([other.main, other.trim][k].geometry).toBe(geometry);
    expect(geometry.attributes.skinIndex.array).toEqual(indices);
    expect(geometry.attributes.skinWeight.array).toEqual(weights);
    expect(characterSurfaceTopologyRevision("dress", mesh)).toBe(topology);
    expect(mesh.geometry.index?.array).toEqual(geometry.index?.array);
    for (const name of ["position", "normal", "uv"]) {
      expect(mesh.geometry.attributes[name].array).toEqual(geometry.attributes[name].array);
    }
    const ranges = k === 0 ? [[0, 884], [1864, 2490], [3108, 3196]] : [[1484, 2348]];
    for (const [start, end] of ranges) {
      for (const name of ["skinIndex", "skinWeight"]) {
        const section = (array: ArrayLike<number>) => Array.from(array).slice(4 * start, 4 * end);
        expect(section(mesh.geometry.attributes[name].array)).toEqual(section(geometry.attributes[name].array));
      }
    }
  });
});

it("다른 모델·외부 주소·변형된 가중치와 원단·본을 만나면 두 메시 모두 그대로 둔다", async () => {
  const root = await load();
  const { main, trim } = skirt(root);
  const cloth = main.geometry, lace = trim.geometry;
  const unchanged = () => {
    expect(main.geometry).toBe(cloth);
    expect(trim.geometry).toBe(lace);
  };
  prepareStudioVrmDressTrim(root, { bundledUrl: "https://example.org" + bundledUrl });
  prepareStudioVrmDressTrim(root, { bundledUrl: "/vrm/toonstudio-hero-v1/rofan-duke.vrm" });
  prepareStudioVrmDressTrim(root, { contentHash: "sha256:" + "0".repeat(64) });
  unchanged();
  for (const mesh of [main, trim]) {
    for (const name of ["position", "skinIndex", "skinWeight"]) {
      const attribute = mesh.geometry.getAttribute(name);
      const value = attribute.getX(0);
      attribute.setX(0, value + 1);
      prepareStudioVrmDressTrim(root, { contentHash });
      unchanged();
      attribute.setX(0, value);
    }
  }
  const bone = main.skeleton.bones[0];
  if (!bone) throw new Error("골반 본이 없습니다.");
  bone.name = "other";
  prepareStudioVrmDressTrim(root, { bundledUrl });
  unchanged();
});
