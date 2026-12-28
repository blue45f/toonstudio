import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRMUtils } from "@pixiv/three-vrm";
import { FileLoader, Mesh, SkinnedMesh, Texture, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createStudioBg3dThreePoseController } from "../bg3d/studio-background-3d-rig";
import { createStudioBg3dGltfLoader } from "../bg3d/studio-bg3d-gltf-loader";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "../bg3d/studio-stage-pose-presets";
import { characterSurfaceTopologyRevision } from "../character-platform/surface-ink/character-surface-ink-three-mesh";
import { disposeStudioVrmAsset, loadStudioVrmAsset } from "./studio-vrm-asset-runtime";
import { loadBundledCharacter } from "./studio-vrm-bundled-character.test-fixture";
import { prepareStudioVrmCoatHem } from "./studio-vrm-coat-hem";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";
import { mirrorStudioVrmPoseBones } from "./studio-vrm-pose-editing";
import { findPoseById } from "./studio-vrm-poser-helpers";
import { applyPoseToVrm } from "./studio-vrm-poser-utils";
import { fitStudioVrmPresetToBody, retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";

const bundledUrl = "/vrm/toonstudio-hero-v1/rofan-duke.vrm";
const bytes = readFileSync(join(process.cwd(), "apps/web/public", bundledUrl));
const contentHash = "sha256:" + createHash("sha256").update(bytes).digest("hex");

beforeEach(() => { vi.stubGlobal("self", globalThis); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function withTextures(loader: GLTFLoader) {
  return loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
}

function load(loader = new GLTFLoader()) {
  return withTextures(loader).parseAsync(Uint8Array.from(bytes).buffer, "");
}

function coat(root: Object3D, name = "imperial-uniform-coat") {
  const trim = root.getObjectByName("TS_HeroGar_" + name + "_trim");
  const main = root.getObjectByName("TS_HeroGar_" + name + "_main");
  if (!(trim instanceof SkinnedMesh) || !(main instanceof SkinnedMesh)) throw new Error("코트 몸판과 장식이 필요합니다.");
  return { trim, main };
}

function point(mesh: SkinnedMesh, index: number) {
  return mesh.getVertexPosition(index, new Vector3()).applyMatrix4(mesh.matrixWorld);
}

// 보정 함수의 단면 표와 별개로, 원래 위치에서 가장 가까운 겉감 정점을 찾는다.
// 뒤트임 사이에는 원단이 없어서 양 끝의 중점을 기준으로 따로 검사한다.
function anchors({ trim, main }: ReturnType<typeof coat>) {
  const a = trim.geometry.getAttribute("position"), b = main.geometry.getAttribute("position");
  const outer: number[] = [];
  for (const [start, end] of [[880, 1044], [1260, 1284], [1612, 1764]] as const) {
    for (let j = start; j < end; j++) outer.push(j);
  }
  const pairs: [number, number][] = [];
  const p = new Vector3(), q = new Vector3();
  for (let i = 0; i < 870; i++) {
    if (a.getY(i) > 1) continue;
    p.fromBufferAttribute(a, i);
    const nearest = outer.find(j => p.distanceToSquared(q.fromBufferAttribute(b, j)) < 0.003 ** 2);
    if (nearest !== undefined) pairs.push([i, nearest]);
  }
  expect(pairs).toHaveLength(628);
  return pairs;
}

function pose(root: Object3D, id: string) {
  const rig = createStudioBg3dThreePoseController(root);
  const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(p => p.id === id);
  if (id === "rest") rig.applyFromRestPose(undefined);
  else {
    if (!preset) throw new Error("실제 연기 포즈가 필요합니다.");
    const canonical = rig.joints.filter(j => j.key === j.canonicalKey);
    const joints = buildStagePoseJointOverrides(canonical, preset).map(({ jointKey, rotation }) =>
      ({ jointKey, rotationOffset: rotation }));
    rig.applyFromRestPose({ enabled: true, weight: 1, joints });
  }
  root.updateMatrixWorld(true);
}

it("원고 복제본에서 T 자세·서기·착석·보행·대화로 바꿔도 양쪽 앞섶과 밑단이 옷감을 따라간다", async () => {
  const { scene: raw } = await load();
  const before = coat(raw);
  const pairs = anchors(before);
  pose(raw, "chair-seated");
  expect(point(before.trim, 637).distanceTo(point(before.main, 1269))).toBeGreaterThan(0.55);

  const { scene } = await load(await createStudioBg3dGltfLoader({ verifiedSha256: contentHash }));
  for (const id of ["rest", ...STUDIO_STAGE_ACTING_POSE_PRESETS.map(p => p.id)]) {
    const instance = clone(scene);
    expect(coat(instance).trim.geometry).toBe(coat(scene).trim.geometry);
    expect(coat(instance).trim.skeleton.bones[0]).not.toBe(coat(scene).trim.skeleton.bones[0]);
    pose(instance, id);
    const { trim, main } = coat(instance);
    const gap = Math.max(...pairs.map(([i, j]) => point(trim, i).distanceTo(point(main, j))));
    expect(gap, id).toBeLessThan(0.00221);
    for (const [start, left, right] of [[574, 903, 1260], [718, 1281, 1612]] as const) {
      const center = point(main, left).lerp(point(main, right), 0.5);
      const distances = Array.from({ length: 12 }, (_, k) => point(trim, start + k).distanceTo(center));
      expect(Math.max(...distances), id).toBeLessThan(0.008);
    }
    const floor = Math.min(...Array.from({ length: 3258 }, (_, i) => point(main, i).y));
    const lowest = Math.min(...Array.from({ length: 870 }, (_, i) => point(trim, i).y));
    expect(lowest, id).toBeGreaterThan(floor - 0.003);
  }
});

it("작업실에서 직접 열거나 원고 첨부 파일로 다시 열어도 통합된 뼈대를 따라 앉는다", async () => {
  vi.stubGlobal("fetch", undefined);
  const parse = GLTFLoader.prototype.parseAsync;
  vi.spyOn(GLTFLoader.prototype, "parseAsync").mockImplementation(function (this: GLTFLoader, input, base) {
    return parse.call(withTextures(this), input, base);
  });
  vi.spyOn(GLTFLoader.prototype, "loadAsync").mockImplementation(function (this: GLTFLoader) {
    return this.parseAsync(Uint8Array.from(bytes).buffer, "");
  });
  vi.spyOn(FileLoader.prototype, "loadAsync").mockResolvedValue(Uint8Array.from(bytes).buffer);
  for (const url of [bundledUrl, "blob:coat"]) {
    const vrm = await loadStudioVrmAsset(url);
    try {
      const { main, trim } = coat(vrm.scene);
      const before = point(main, 1269);
      pose(vrm.scene, "chair-seated");
      expect(point(main, 1269).distanceTo(before)).toBeGreaterThan(0.5);
      expect(point(trim, 637).distanceTo(point(main, 1269))).toBeLessThan(0.00221);
    } finally { disposeStudioVrmAsset(vrm); }
  }
});

it("원래 형상·펜선과 공유 복제본을 두고, 제복 장식은 허리 아래 652개 정점만 한 번 다시 묶는다", async () => {
  const { scene } = await load();
  const { trim, main } = coat(scene);
  const original = trim.geometry;
  const other = new Mesh(original, trim.material);
  scene.add(other);
  const index = original.attributes.skinIndex.array.slice();
  const weight = original.attributes.skinWeight.array.slice();
  const shell = main.geometry.clone();
  const topology = characterSurfaceTopologyRevision("coat", trim);
  prepareStudioVrmCoatHem(scene, { contentHash });
  const fixed = trim.geometry;
  expect(fixed).not.toBe(original);
  expect(other.geometry).toBe(original);
  expect(original.attributes.skinIndex.array).toEqual(index);
  expect(original.attributes.skinWeight.array).toEqual(weight);
  expect(characterSurfaceTopologyRevision("coat", trim)).toBe(topology);
  expect(fixed.index?.array).toEqual(original.index?.array);
  for (const key of ["position", "normal", "uv", "skinIndex"]) {
    expect(main.geometry.attributes[key].array).toEqual(shell.attributes[key].array);
    if (!key.startsWith("skin")) expect(fixed.attributes[key].array).toEqual(original.attributes[key].array);
  }
  const changed: number[] = [];
  for (let i = 0; i < fixed.attributes.position.count; i++) {
    const offset = 4 * i;
    if ([0, 1, 2, 3].some(k => fixed.attributes.skinIndex.array[offset + k] !== index[offset + k]
      || fixed.attributes.skinWeight.array[offset + k] !== weight[offset + k])) changed.push(i);
  }
  expect(changed).toHaveLength(652);
  expect(changed.every(i => i < 870 && fixed.attributes.position.getY(i) < 1)).toBe(true);
  prepareStudioVrmCoatHem(scene, { bundledUrl });
  expect(trim.geometry).toBe(fixed);
});

// 양쪽 첫 단면의 겉감, 안감, 접힌 단. 네 번째는 옆으로 약 4cm 떨어진 다음 겉감 정점이다.
const coats = [
  { file: "rofan-duke.vrm", name: "imperial-uniform-coat", changed: 150, left: [880, 1044, 1208, 883], right: [1633, 1785, 1937, 1631] },
  { file: "romance-male.vrm", name: "trench-coat", changed: 154, left: [898, 1062, 1226, 901], right: [1651, 1803, 1955, 1649] },
] as const;

it.each(coats)("$file 앞섶의 다리 가중치만 재분배하고 원본과 보정 후 복제본을 구분한다", async ({ file, name, changed }) => {
  const path = "toonstudio-hero-v1/" + file;
  const { scene } = await loadBundledCharacter(path);
  try {
    const { main, trim } = coat(scene, name);
    const source = main.geometry;
    const shared = new Mesh(source, main.material);
    scene.add(shared);
    const topology = characterSurfaceTopologyRevision("coat", main);
    const { position, skinWeight, skinIndex } = source.attributes;
    const original = skinWeight.array.slice();
    const decoration = trim.geometry;
    const url = "/vrm/" + path;
    prepareStudioVrmCoatHem(scene, { bundledUrl: "/uploads/" + file });
    prepareStudioVrmCoatHem(scene, { bundledUrl: "/vrm/sample.vrm" });
    const x = skinWeight.getX(880);
    skinWeight.setX(880, x + 0.02);
    prepareStudioVrmCoatHem(scene, { bundledUrl: url });
    expect(main.geometry).toBe(source);
    expect(trim.geometry).toBe(decoration);
    skinWeight.setX(880, x);

    prepareStudioVrmCoatHem(scene, { bundledUrl: url });
    const fixed = main.geometry;
    expect(fixed).not.toBe(source);
    expect(shared.geometry).toBe(source);
    expect(source.attributes.skinWeight.array).toEqual(original);
    expect(characterSurfaceTopologyRevision("coat", main)).toBe(topology);
    expect(fixed.index?.array).toEqual(source.index?.array);
    for (const key of ["position", "normal", "uv", "skinIndex"]) {
      expect(fixed.attributes[key].array).toEqual(source.attributes[key].array);
    }
    if (file === "romance-male.vrm") expect(trim.geometry).toBe(decoration);
    const weights = fixed.attributes.skinWeight;
    let count = 0;
    for (let i = 0; i < position.count; i++) {
      if ([0, 1, 2, 3].every(k => weights.getComponent(i, k) === skinWeight.getComponent(i, k))) continue;
      count++;
      expect(Math.abs(position.getX(i))).toBeLessThan(0.11);
      expect(position.getY(i)).toBeLessThan(0.93);
      expect(position.getZ(i)).toBeGreaterThan(0.11);
      const own = position.getX(i) > 0 ? "Left" : "Right";
      let total = 0;
      for (let k = 0; k < 4; k++) {
        const bone = main.skeleton.bones[skinIndex.getComponent(i, k)]?.name;
        const before = skinWeight.getComponent(i, k), after = weights.getComponent(i, k);
        if (!bone?.endsWith("Leg")) expect(after).toBe(before);
        else if (bone.includes(own)) expect(after).toBeGreaterThanOrEqual(before);
        else expect(after).toBeLessThanOrEqual(before);
        expect(after).toBeGreaterThanOrEqual(0);
        total += after;
      }
      expect(total).toBeCloseTo(1, 6);
    }
    expect(count).toBe(changed);
    prepareStudioVrmCoatHem(scene, { bundledUrl: url });
    expect(main.geometry.attributes.skinWeight).toBe(weights);
    expect(coat(clone(scene), name).main.geometry).toBe(fixed);
  } finally { VRMUtils.deepDispose(scene); }
});

it.each(coats)("$file 킥과 바닥 앉기에서 들어 올린 다리만 따라가고 반대쪽 앞섶은 끌리지 않는다", async ({ file, name, left, right }) => {
  const path = "toonstudio-hero-v1/" + file;
  const vrm = await loadBundledCharacter(path);
  try {
    VRMUtils.combineSkeletons(vrm.scene);
    const { main, trim } = coat(vrm.scene, name);
    const shell = main.geometry;
    const pairs = file === "rofan-duke.vrm" ? anchors({ main, trim }) : [];
    const motions = ["xp_kick", "xp_sit_floor"].flatMap(id => {
      const preset = findPoseById(id);
      if (!preset) throw new Error("포즈 누락 " + id);
      return [false, true].map(mirrored => {
        const authored = mirrored ? mirrorStudioVrmPoseBones(preset.bones, "all") : preset.bones;
        const bones = fitStudioVrmPresetToBody(vrm, preset, { bones: retargetStudioVrmPresetPose(vrm, authored) }, { mirrored });
        // 골반과 나머지 자세는 고정한 채 한쪽 다리만 기준 자세에서 움직인다.
        const base = { ...bones };
        const side = mirrored ? "left" : "right";
        delete base[`${side}UpperLeg`];
        delete base[`${side}LowerLeg`];
        const moving = mirrored ? left : right, still = mirrored ? right : left;
        const measure = () => {
          applyPoseToVrm(vrm, base, 0);
          const start = still.map(i => point(main, i));
          const raised = point(main, moving[0]);
          applyPoseToVrm(vrm, bones, 0);
          const drag = Math.max(...still.map((i, k) => point(main, i).distanceTo(start[k])));
          const travel = point(main, moving[0]).distanceTo(raised);
          const width = (edge: typeof left | typeof right) => point(main, edge[0]).distanceTo(point(main, edge[3]));
          return { drag, travel, width: Math.max(width(left), width(right)) };
        };
        return { label: id + " " + side, measure, raw: measure() };
      });
    });

    prepareStudioVrmPortraitSurface(vrm.scene, { bundledUrl: "/vrm/" + path });
    expect(main.geometry).toBe(shell);
    for (const { label, measure, raw } of motions) {
      const fitted = measure();
      expect(raw.drag, label).toBeGreaterThan(0.04);
      expect(fitted.drag, label).toBeLessThan(0.001);
      expect(fitted.travel, label).toBeGreaterThan(0.2);
      expect(fitted.width, label).toBeLessThan(0.07);
      if (pairs.length) {
        const gap = Math.max(...pairs.map(([i, j]) => point(trim, i).distanceTo(point(main, j))));
        expect(gap, label).toBeLessThan(0.00221);
      }
    }
  } finally { VRMUtils.deepDispose(vrm.scene); }
});

it("외부 파일·다른 해시·변경된 위치나 가중치·다른 본 순서는 보정하지 않는다", async () => {
  const { scene } = await load();
  const { trim, main } = coat(scene);
  const original = trim.geometry;
  prepareStudioVrmCoatHem(scene, { bundledUrl: "https://example.org" + bundledUrl });
  prepareStudioVrmCoatHem(scene, { contentHash: "sha256:" + "0".repeat(64) });
  expect(trim.geometry).toBe(original);
  for (const mesh of [main, trim]) {
    for (const name of ["position", "skinIndex", "skinWeight"]) {
      const a = mesh.geometry.getAttribute(name);
      const x = a.getX(637);
      a.setX(637, x + 1);
      prepareStudioVrmCoatHem(scene, { contentHash });
      expect(trim.geometry).toBe(original);
      a.setX(637, x);
    }
  }
  const bone = trim.skeleton.bones[0];
  if (!bone) throw new Error("골반 본이 누락됐습니다.");
  bone.name = "other";
  prepareStudioVrmCoatHem(scene, { contentHash });
  expect(trim.geometry).toBe(original);
});
