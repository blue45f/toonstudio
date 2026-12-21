import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { BufferAttribute, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, SkinnedMesh, Texture, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";
import { prepareStudioVrmExpressionContours } from "./studio-vrm-expression-contours";
import { prepareStudioVrmFringe } from "./studio-vrm-fringe-contact";
import { applyVrmSpringBonePhysics, DEFAULT_VRM_PHYSICS, settleVrmPhysics } from "./studio-vrm-physics";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";

beforeEach(() => { vi.stubGlobal("self", globalThis); });
afterEach(() => { vi.unstubAllGlobals(); });

const bundledUrl = "/vrm/toonstudio-hero-v1/romance-male.vrm";
const data = Uint8Array.from(readFileSync(join(process.cwd(), "apps/web/public", bundledUrl)));
const contentHash = "sha256:" + createHash("sha256").update(data).digest("hex");

function load(loader: GLTFLoader) {
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  return loader.parseAsync(data.buffer, "");
}

function part(scene: Object3D, name: string) {
  const mesh = scene.getObjectByName(name);
  if (!(mesh instanceof SkinnedMesh)) throw new Error(name + " 메시가 필요합니다.");
  return mesh;
}

function positions(mesh: SkinnedMesh) {
  const position = mesh.geometry.attributes.position;
  if (!(position instanceof BufferAttribute)) throw new Error("원본 위치 버퍼가 필요합니다.");
  return position;
}

// 머리 안에서 여섯 앞머리 다발 쪽으로 광선을 보내 피부와 가닥 사이 거리를 구한다.
function gaps(head: SkinnedMesh, position: BufferAttribute, begin = 748, end = 1229, step = 5) {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const surface = new Mesh(head.geometry, material);
  if (head.morphTargetInfluences) surface.morphTargetInfluences = head.morphTargetInfluences;
  const point = new Vector3();
  const ray = new Raycaster(new Vector3(0, 1.69, -0.008));
  const values: number[] = [];
  try {
    for (let i = begin; i < end; i += step) {
      point.fromBufferAttribute(position, i).sub(ray.ray.origin);
      ray.ray.direction.copy(point).normalize();
      const hit = ray.intersectObject(surface, false).at(-1);
      if (!hit) throw new Error(i + "번 정점 아래 피부를 찾지 못했습니다.");
      values.push(point.length() - hit.distance);
    }
  } finally {
    material.dispose();
  }
  values.sort((a, b) => a - b);
  return { min: values[0], median: values[Math.floor(values.length / 2)], max: Math.max(...values) };
}

function facing(position: BufferAttribute, index: BufferAttribute, i: number) {
  const a = new Vector3().fromBufferAttribute(position, index.getX(i));
  const b = new Vector3().fromBufferAttribute(position, index.getX(i + 1));
  const c = new Vector3().fromBufferAttribute(position, index.getX(i + 2));
  return b.sub(a).cross(c.sub(a));
}

it("도윤의 앞머리를 양쪽 이마에 맞추고 면 방향과 펜선 기준점을 유지한다", async () => {
  const { scene } = await load(new GLTFLoader().register(parser => new VRMLoaderPlugin(parser)));
  try {
    VRMUtils.combineSkeletons(scene);
    const hair = part(scene, "TS_HeroHair_romance-male");
    const head = part(scene, "TS_Head");
    const original = positions(hair);
    const before = gaps(head, original);
    const { index, attributes: { normal, skinWeight, skinIndex, uv } } = hair.geometry;
    if (!index) throw new Error("원본 삼각형이 필요합니다.");
    const originalWeights = skinWeight.array.slice();
    prepareStudioVrmPortraitSurface(scene, { bundledUrl });
    const adjusted = positions(hair);
    const after = gaps(head, adjusted);
    expect(before.max).toBeGreaterThan(0.05);
    expect(after.median).toBeLessThan(before.median * 0.4);
    expect(after.max).toBeLessThan(0.024);
    expect(after.min).toBeGreaterThan(0.003);
    let flipped = 0;
    for (let i = 0; i < index.count; i += 3) {
      const face = facing(original, index, i);
      if (face.lengthSq() > 1e-18 && face.dot(facing(adjusted, index, i)) <= 0) flipped++;
    }
    expect(flipped).toBe(0);
    expect(hair.geometry.index).toBe(index);
    for (const [key, attribute] of Object.entries({ normal, skinIndex, uv })) {
      expect(hair.geometry.attributes[key]).toBe(attribute);
    }
    const fitted = hair.geometry.attributes.skinWeight;
    expect(fitted).not.toBe(skinWeight);
    expect(skinWeight.array).toEqual(originalWeights);
    let changed = 0;
    let error = 0;
    for (let i = 0; i < fitted.count; i++) {
      if (fitted.getX(i) !== skinWeight.getX(i) || fitted.getY(i) !== skinWeight.getY(i)) {
        expect(skinWeight.getY(i)).toBeGreaterThan(0);
        changed++;
      }
      error = Math.max(error, Math.abs(fitted.getX(i) + fitted.getY(i) - 1), Math.abs(fitted.getZ(i)), Math.abs(fitted.getW(i)));
    }
    expect(changed).toBe(200);
    expect(error).toBeLessThan(1e-6);
    const rows = studioVrmAuthoringPositionRows(hair.geometry);
    if (!rows?.length) throw new Error("원본 위치가 필요합니다.");
    const restored = adjusted.clone();
    for (let i = 0; i < rows.length; i += 4) restored.setXYZ(rows[i], rows[i + 1], rows[i + 2], rows[i + 3]);
    expect(restored.array).toEqual(original.array);
    prepareStudioVrmPortraitSurface(scene, { bundledUrl });
    expect(positions(hair)).toBe(adjusted);
    expect(hair.geometry.attributes.skinWeight).toBe(fitted);
  } finally {
    VRMUtils.deepDispose(scene);
  }
});

it("업로드 경로·변형된 두상·공유 형상을 제외하고 검증한 일반 장면에만 반영한다", async () => {
  const { scene } = await load(new GLTFLoader());
  try {
    const hair = part(scene, "TS_HeroHair_romance-male");
    const original = positions(hair);
    const head = positions(part(scene, "TS_Head"));
    const x = head.getX(0);
    prepareStudioVrmFringe(scene, { bundledUrl: "/uploads/romance-male.vrm" });
    prepareStudioVrmFringe(scene, { contentHash: "sha256:" + "0".repeat(64) });
    head.setX(0, x + 0.001);
    prepareStudioVrmFringe(scene, { contentHash });
    expect(positions(hair)).toBe(original);
    head.setX(0, x);
    const { skinWeight } = hair.geometry.attributes;
    const w = skinWeight.getX(839);
    skinWeight.setX(839, 0.5);
    prepareStudioVrmFringe(scene, { contentHash });
    expect(positions(hair)).toBe(original);
    expect(hair.geometry.attributes.skinWeight).toBe(skinWeight);
    skinWeight.setX(839, w);
    const sibling = new Mesh(hair.geometry, hair.material);
    scene.add(sibling);
    prepareStudioVrmFringe(scene, { contentHash });
    expect(positions(hair)).toBe(original);
    scene.remove(sibling);
    prepareStudioVrmPortraitSurface(scene, { contentHash });
    expect(positions(hair)).not.toBe(original);
  } finally {
    VRMUtils.deepDispose(scene);
  }
});

it("기본 중력과 역풍에서 정착한 도윤의 앞머리가 움직이면서도 눈썹과 이마를 뚫지 않는다", async () => {
  const gltf = await load(new GLTFLoader().register(parser => new VRMLoaderPlugin(parser)));
  const vrm = gltf.userData.vrm as VRM;
  const { scene } = vrm;
  try {
    VRMUtils.combineSkeletons(scene);
    prepareStudioVrmPortraitSurface(scene, { bundledUrl });
    const hair = part(scene, "TS_HeroHair_romance-male");
    const head = part(scene, "TS_Head");
    prepareStudioVrmExpressionContours(vrm);
    const brow = part(scene, "TS_Brow_L");
    const arch = positions(brow);
    const upperBrow = Math.max(...Array.from({ length: arch.count }, (_, i) => arch.getY(i)));
    const rest = positions(hair);
    const settled = rest.clone();
    const point = new Vector3();
    const original = new Vector3();
    for (const physics of [DEFAULT_VRM_PHYSICS, {
      ...DEFAULT_VRM_PHYSICS, windStrength: 2, windDirectionDeg: -90, stiffnessScale: 0,
    }]) {
      applyVrmSpringBonePhysics(vrm, physics);
      settleVrmPhysics(vrm);
      vrm.update(0);
      scene.updateMatrixWorld(true);
      let motion = 0;
      let lowest = Infinity;
      for (let i = 748; i < 1229; i++) {
        hair.getVertexPosition(i, point);
        settled.setXYZ(i, point.x, point.y, point.z);
        motion = Math.max(motion, point.distanceTo(original.fromBufferAttribute(rest, i)));
        lowest = Math.min(lowest, point.y);
      }
      expect(motion).toBeGreaterThan(0.0001);
      expect(motion).toBeLessThan(0.008);
      expect(lowest - upperBrow).toBeGreaterThan(0.002);
      expect(gaps(head, settled).min).toBeGreaterThan(0.001);
    }

    // 가장 앞쪽 머리끝과 눈썹이 모두 올라오는 표정. 정면에서 겹쳐 보여도 이마를 뚫어서는 안 된다.
    applyVrmSpringBonePhysics(vrm, {
      ...DEFAULT_VRM_PHYSICS, windStrength: 2, windDirectionDeg: -90, stiffnessScale: 0, gravityScale: 0,
    });
    vrm.expressionManager?.setValue("teary", 1);
    expect(vrm.expressionManager?.getValue("teary")).toBe(1);
    settleVrmPhysics(vrm);
    vrm.update(0);
    scene.updateMatrixWorld(true);
    for (let i = 835; i < 847; i++) {
      hair.getVertexPosition(i, point);
      settled.setXYZ(i, point.x, point.y, point.z);
    }
    expect(gaps(head, settled, 835, 847, 1).min).toBeGreaterThan(0);
  } finally {
    VRMUtils.deepDispose(scene);
  }
});
