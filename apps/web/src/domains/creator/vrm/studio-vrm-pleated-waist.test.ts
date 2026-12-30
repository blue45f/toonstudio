import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { VRMUtils } from "@pixiv/three-vrm";
import { SkinnedMesh, Texture, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";

import { characterSurfaceTopologyRevision } from "../character-platform/surface-ink/character-surface-ink-three-mesh";
import { createStudioVrmBodyShapeRuntime } from "./studio-vrm-body-shape-runtime";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { prepareStudioVrmPleatedWaist } from "./studio-vrm-pleated-waist";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";

const models = ["romance-female.vrm", "academy-female-blazer.vrm"];
const directory = "toonstudio-hero-v1/";
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function skirt(root: Object3D) {
  const main = root.getObjectByName("TS_HeroGar_pleated-skirt_main");
  const trim = root.getObjectByName("TS_HeroGar_pleated-skirt_trim");
  if (!(main instanceof SkinnedMesh) || !(trim instanceof SkinnedMesh)) throw new Error("주름치마와 허리띠가 필요합니다.");
  root.updateMatrixWorld(true);
  return { main, trim };
}

async function loadScene(file: string) {
  vi.stubGlobal("self", globalThis);
  const bytes = readFileSync("apps/web/public/vrm/" + directory + file);
  const contentHash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  const loader = new GLTFLoader().register(() => ({ name: "no-textures", loadTexture: async () => new Texture() }));
  const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  return { scene, contentHash, ...skirt(scene) };
}

function points(mesh: SkinnedMesh, count = mesh.geometry.attributes.position.count) {
  return Array.from({ length: count }, (_, i) => mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld));
}

function motion(after: Vector3[], before: Vector3[]) {
  return Math.max(...after.map((p, i) => p.distanceTo(before[i])));
}

const top = (cloth: Vector3[]) => Math.max(...cloth.map(p => p.y));
function width(cloth: Vector3[]) {
  const y = top(cloth);
  return Math.max(...cloth.filter(p => p.y > y - 0.01).map(p => Math.abs(p.x)));
}

// 기준 자세의 봉제선을 정해 두고, 변형 후에도 같은 정점끼리 비교한다. 가까운 점을 다시 찾으면 미끄러짐이 숨는다.
function seam(cloth: Vector3[], belt: Vector3[]) {
  const y = top(cloth);
  const pairs = cloth.flatMap((p, i) => {
    if (p.y < y - 0.01) return [];
    const j = belt.reduce((near, q, k) => p.distanceToSquared(q) < p.distanceToSquared(belt[near]) ? k : near, 0);
    return [{ i, j, offset: p.clone().sub(belt[j]) }];
  });
  expect(pairs).toHaveLength(384);
  return (fabric: Vector3[], band: Vector3[]) =>
    Math.max(...pairs.map(({ i, j, offset }) => fabric[i].clone().sub(band[j]).distanceTo(offset)));
}

it.each(models)("%s 작업실에서 허리 높이·폭 양 끝을 오가도 윗단이 붙고 초기화하면 원단과 장식이 복구된다", async file => {
  const vrm = await loadBundledCharacter(directory + file);
  try {
    const root = vrm.scene;
    VRMUtils.combineSkeletons(root);
    const { main, trim } = skirt(root);
    const original = main.clone();
    const rest = points(main), decoration = points(trim);
    const slip = seam(rest, decoration.slice(0, 72));
    prepareStudioVrmPortraitSurface(root, { bundledUrl: "/vrm/" + directory + file });
    expect(main.geometry).not.toBe(original.geometry);
    // 보정 전 원단도 같은 뼈대에 남겨 실제 슬라이더에 함께 반응시킨다.
    main.parent?.add(original);
    const runtime = createStudioVrmBodyShapeRuntime(root, name => vrm.humanoid.getRawBoneNode(name));
    const neutral = points(main);
    expect(motion(neutral, rest)).toBeLessThan(1e-6);
    for (const waistHeight of [1, -1]) {
      for (const waistWidth of [-1, 1]) {
        expect(runtime.apply({ waistHeight, waistWidth })).toBe(true);
        const cloth = points(main), band = points(trim, 576);
        const bottom = Math.min(...band.map(p => p.y));
        if (waistHeight === 1) expect(bottom - top(points(original))).toBeGreaterThan(0.02);
        expect(top(cloth) - bottom).toBeGreaterThan(0.005);
        expect((top(cloth) - top(rest)) * waistHeight).toBeGreaterThan(0.027);
        expect((width(cloth) - width(rest)) * waistWidth).toBeGreaterThan(0.014);
        expect(slip(cloth, band)).toBeLessThan(0.002);
      }
    }
    // 반복 중 정점 가중치를 다시 읽거나 모프 버퍼를 새로 만들지 않는다.
    const targets = [...(main.geometry.morphAttributes.position ?? [])];
    expect(targets).toHaveLength(2);
    const reads = vi.spyOn(main.geometry.attributes.skinWeight, "getComponent");
    for (let i = -10; i <= 10; i++) {
      expect(runtime.apply({ waistHeight: i / 10, waistWidth: -i / 10 })).toBe(true);
    }
    expect(runtime.apply(undefined)).toBe(true);
    expect(reads).not.toHaveBeenCalled();
    expect(main.geometry.morphAttributes.position).toHaveLength(2);
    targets.forEach((target, i) => expect(main.geometry.morphAttributes.position?.[i]).toBe(target));
    expect(motion(points(main), neutral)).toBe(0);
    expect(motion(points(trim), decoration)).toBe(0);
  } finally {
    VRMUtils.deepDispose(vrm.scene);
  }
});

it.each([...models, "academy-female.vrm"])("%s 원고에서 허리를 굽혀도 원본·장식·바인드·펜선은 그대로 둔다", async file => {
  const { scene, contentHash, main, trim } = await loadScene(file);
  const spine = scene.getObjectByName("mixamorigSpine");
  if (!spine) throw new Error("허리 본이 필요합니다.");
  const original = main.clone(), cloth = main.geometry, trimGeometry = trim.geometry;
  const rest = points(main), belt = points(trim, 72);
  const slip = seam(rest, belt);
  const bind = main.bindMatrix.clone(), inverse = main.bindMatrixInverse.clone();
  const topology = characterSurfaceTopologyRevision("skirt", main);
  const weights = cloth.attributes.skinWeight.array.slice(), joints = cloth.attributes.skinIndex.array.slice();
  const bandWeights = trimGeometry.attributes.skinWeight.array.slice(), bandJoints = trimGeometry.attributes.skinIndex.array.slice();
  prepareStudioVrmPortraitSurface(scene, { contentHash });
  const fixed = main.geometry;
  expect(fixed).not.toBe(cloth);
  prepareStudioVrmPleatedWaist(scene, { bundledUrl: "/vrm/" + directory + file });
  expect(main.geometry).toBe(fixed);
  expect(original.geometry).toBe(cloth);
  expect(cloth.attributes.skinWeight.array).toEqual(weights);
  expect(cloth.attributes.skinIndex.array).toEqual(joints);
  expect(trim.geometry).toBe(trimGeometry);
  expect(trim.geometry.attributes.skinWeight.array).toEqual(bandWeights);
  expect(trim.geometry.attributes.skinIndex.array).toEqual(bandJoints);
  expect(main.bindMatrix.equals(bind) && main.bindMatrixInverse.equals(inverse)).toBe(true);
  expect(main.skeleton).toBe(original.skeleton);
  expect(characterSurfaceTopologyRevision("skirt", main)).toBe(topology);
  expect(fixed.index?.array).toEqual(cloth.index?.array);
  for (const name of ["position", "normal", "uv"]) expect(fixed.attributes[name].array).toEqual(cloth.attributes[name].array);
  const y = top(rest);
  let changed = 0, error = 0;
  for (let i = 0; i < rest.length; i++) {
    let sum = 0, same = true;
    for (let k = 0; k < 4; k++) {
      const slot = 4 * i + k;
      const weight = fixed.attributes.skinWeight.array[slot];
      sum += weight;
      if (weight !== weights[slot] || fixed.attributes.skinIndex.array[slot] !== joints[slot]) same = false;
    }
    if (!same) {
      expect(y - rest[i].y).toBeLessThan(0.05);
      changed++;
    }
    error = Math.max(error, Math.abs(sum - 1));
  }
  expect(changed).toBe(512);
  expect(error).toBeLessThan(1e-6);
  main.parent?.add(original);
  spine.rotateX(Math.PI / 6);
  scene.updateMatrixWorld(true);
  const band = points(trim, 72);
  expect(slip(points(original), band)).toBeGreaterThan(0.03);
  expect(slip(points(main), band)).toBeLessThan(0.008);
});

it("외부 파일·틀린 지문·바뀐 원단과 장식·다른 본과 바인드는 원래 상태로 남긴다", async () => {
  const { scene, contentHash, main, trim } = await loadScene(models[0]);
  const cloth = main.geometry, belt = trim.geometry;
  const unchanged = () => {
    expect(main.geometry).toBe(cloth);
    expect(trim.geometry).toBe(belt);
  };
  prepareStudioVrmPleatedWaist(scene, { bundledUrl: "https://example.org/vrm/" + directory + models[0] });
  prepareStudioVrmPleatedWaist(scene, { bundledUrl: "/vrm/" + directory + models[1] });
  prepareStudioVrmPleatedWaist(scene, { contentHash: "sha256:" + "0".repeat(64) });
  unchanged();
  for (const mesh of [main, trim]) {
    for (const name of ["position", "skinIndex", "skinWeight"]) {
      const a = mesh.geometry.getAttribute(name);
      const original = a.getX(0);
      a.setX(0, original + 1);
      prepareStudioVrmPleatedWaist(scene, { contentHash });
      unchanged();
      a.setX(0, original);
    }
  }
  const bind = trim.bindMatrix.clone();
  trim.bindMatrix.makeTranslation(0, 0.01, 0);
  prepareStudioVrmPleatedWaist(scene, { contentHash });
  unchanged();
  trim.bindMatrix.copy(bind);
  const spine = scene.getObjectByName("mixamorigSpine");
  if (!spine) throw new Error("허리 본이 필요합니다.");
  spine.name = "other";
  prepareStudioVrmPleatedWaist(scene, { contentHash });
  unchanged();
});
