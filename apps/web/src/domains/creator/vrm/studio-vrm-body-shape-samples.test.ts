import { readFileSync } from "node:fs";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Mesh, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import {
  resolveBodyMatrixTo21Sliders,
  toStudioVrmProportions,
} from "../character-platform/sculpt-workspace/studio-webtoon-21-body-and-3part-hair";

import {
  STUDIO_VRM_BODY_SHAPE_GAINS,
  STUDIO_VRM_BODY_SHAPE_KEYS,
  type StudioVrmBodyShape,
} from "./studio-vrm-body-shape-core";
import { createStudioVrmBodyShapeRuntime } from "./studio-vrm-body-shape-runtime";
import { NEUTRAL_STUDIO_VRM_PROPORTIONS } from "./studio-vrm-proportion-core";
import { createStudioVrmProportionRigRuntime } from "./studio-vrm-proportion-rig-runtime";
import {
  createStudioVrmProportionVrmAdapter,
  measureStudioVrmProportionHeadLength,
} from "./studio-vrm-proportion-vrm-adapter";

(globalThis as unknown as { self: typeof globalThis }).self = globalThis;

/** 앱 로더(studio-vrm-asset-runtime)처럼 스켈레톤을 합치고 VRM 0.x 는 장면에서 돌려 세운다. */
async function loadSample(file: string): Promise<VRM> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(Uint8Array.from(readFileSync(`apps/web/public/vrm/${file}`)).buffer, "");
  VRMUtils.combineSkeletons(gltf.scene);
  const vrm = gltf.userData.vrm as VRM;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  vrm.scene.updateMatrixWorld(true);
  return vrm;
}

function skinnedMeshes(vrm: VRM): SkinnedMesh[] {
  const meshes: SkinnedMesh[] = [];
  vrm.scene.traverse((object) => {
    if ((object as SkinnedMesh).isSkinnedMesh) meshes.push(object as SkinnedMesh);
  });
  return meshes;
}

/** 장면(월드) 좌표의 현재 정점. 둘 다 rest 자세에서 읽는다. */
function worldPositions(vrm: VRM, meshes: readonly SkinnedMesh[]): Vector3[][] {
  vrm.scene.updateMatrixWorld(true);
  return meshes.map((mesh) => {
    mesh.skeleton.update();
    return Array.from({ length: mesh.geometry.getAttribute("position").count }, (_unused, index) =>
      mesh.getVertexPosition(index, new Vector3()).applyMatrix4(mesh.matrixWorld));
  });
}

function displacements(before: Vector3[][], after: Vector3[][]): Vector3[] {
  return before.flatMap((points, mesh) => points.map((point, index) => after[mesh]![index]!.clone().sub(point)));
}

function expectConsistentMorphLists(meshes: readonly SkinnedMesh[]) {
  for (const mesh of meshes) {
    const lists = Object.values(mesh.geometry.morphAttributes);
    const count = mesh.geometry.morphAttributes.position?.length ?? 0;
    expect(lists.every((list) => list.length === count), `${mesh.name}: 모프 속성 목록 길이가 다르다`).toBe(true);
    expect((mesh.morphTargetInfluences?.length ?? 0) >= count, `${mesh.name}: 영향도가 모자라다`).toBe(true);
  }
}

describe.each([
  ["sample.vrm", "VRM 1.0 · rest 회전"],
  ["AliciaSolid.vrm", "VRM 0.x · rotateVRM0"],
])("body shape on %s (%s)", (file) => {
  it("pushes the chest toward the face and the hips away from it, thickens the thigh and restores the base", async () => {
    const vrm = await loadSample(file);
    const meshes = skinnedMeshes(vrm);
    const baseArrays = meshes.map((mesh) => Float32Array.from(mesh.geometry.getAttribute("position").array));
    const expressionMesh = meshes.find((mesh) => (mesh.morphTargetInfluences?.length ?? 0) > 0);
    if (expressionMesh) expressionMesh.morphTargetInfluences![0] = 0.3;
    const morphed = () => meshes.map((mesh) => Array.from({ length: mesh.geometry.getAttribute("position").count }, (_unused, index) => {
      const point = new Vector3();
      Mesh.prototype.getVertexAttribute.call(mesh, "position", index, point);
      return point.toArray();
    }));
    const morphedBase = morphed();
    const base = worldPositions(vrm, meshes);
    // 리그 수명주기는 모델 루트 TRS 를 비웠다가 저작 자세 재적용에서 되돌린다(앱은 rotateVRM0 의 반 바퀴도 되돌린다).
    const authoredRoot = vrm.scene.quaternion.clone();
    const reapplyAuthoredPose = () => {
      vrm.scene.quaternion.copy(authoredRoot);
      vrm.scene.updateMatrixWorld(true);
      return true;
    };
    const created = createStudioVrmProportionRigRuntime(
      createStudioVrmProportionVrmAdapter({ vrm, getCurrentModelGeneration: () => 1, reapplyAuthoredPose }),
      { headLength: measureStudioVrmProportionHeadLength(vrm)?.value ?? 0.2 },
    );
    if (!created.ok) throw new Error(created.message);
    const apply = (bodyShape: StudioVrmBodyShape | undefined) => {
      const result = created.runtime.apply({ ...NEUTRAL_STUDIO_VRM_PROPORTIONS, ...(bodyShape ? { bodyShape } : {}) });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.stages).toContain("apply-body-shape");
      return displacements(base, worldPositions(vrm, meshes));
    };

    // 두 모델 모두 장면에서 +Z 를 본다(VRM 0.x 는 rotateVRM0 뒤). 둘레는 바인드 공간에서 정한 앞쪽을 따른다.
    const chest = apply({ chestDepth: 1 });
    expect(Math.min(...chest.map((delta) => delta.z))).toBeGreaterThan(-1e-6);
    expect(chest.filter((delta) => delta.z > 0.005).length).toBeGreaterThan(50);
    // 앞쪽은 골반→목 선에 수직이라, 그 선이 기운 만큼만 세로 성분이 섞인다.
    const forwardMost = Math.max(...chest.map((delta) => delta.z));
    expect(Math.max(...chest.map((delta) => Math.abs(delta.y)))).toBeLessThan(0.2 * forwardMost);

    const hips = apply({ hipDepth: 1 });
    expect(Math.max(...hips.map((delta) => delta.z))).toBeLessThan(1e-6);
    expect(hips.filter((delta) => delta.z < -0.005).length).toBeGreaterThan(50);

    const thigh = apply({ thighThickness: 1 });
    // 정점마다 가까운 쪽 허벅지 축(고관절 → 무릎)에서 반지름을 잰다.
    const axes = (["left", "right"] as const).map((side) => {
      const hip = vrm.humanoid.getRawBoneNode(`${side}UpperLeg`)!.getWorldPosition(new Vector3());
      const knee = vrm.humanoid.getRawBoneNode(`${side}LowerLeg`)!.getWorldPosition(new Vector3());
      return { hip, axis: knee.clone().sub(hip).normalize(), length: knee.distanceTo(hip) };
    });
    const radial = (point: Vector3, frame: (typeof axes)[number]) => {
      const offset = point.clone().sub(frame.hip);
      const along = offset.dot(frame.axis);
      return { along, radius: offset.sub(frame.axis.clone().multiplyScalar(along)).length() };
    };
    const ratios: number[] = [];
    base.flat().forEach((point, index) => {
      const frame = axes.reduce((best, candidate) => (radial(point, candidate).radius < radial(point, best).radius ? candidate : best));
      const { along, radius } = radial(point, frame);
      if (along < 0.25 * frame.length || along > 0.75 * frame.length || radius < 0.03 || radius > 0.12) return;
      ratios.push(radial(point.clone().add(thigh[index]!), frame).radius / radius);
    });
    expect(ratios.length).toBeGreaterThan(20);
    const mean = ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length;
    expect(mean).toBeGreaterThan(1.15);
    expect(mean).toBeLessThan(1 + STUDIO_VRM_BODY_SHAPE_GAINS.thighThickness + 0.01);

    // 어깨 기울기는 어깨 윗면만 내린다. sample.vrm 의 위팔 대리 본(`J_Aim_L_Shoulder`, 어깨 아래에서 팔꿈치를 겨냥하는
    // aim 제약 본)을 어깨로 읽으면 위팔이 5cm 끌려 내려갔다.
    const slope = apply({ shoulderSlope: 1 });
    const arm = vrm.humanoid.getRawBoneNode("leftUpperArm")!.getWorldPosition(new Vector3());
    const elbow = vrm.humanoid.getRawBoneNode("leftLowerArm")!.getWorldPosition(new Vector3());
    let armDrop = 0;
    let topDrop = 0;
    base.flat().forEach((point, index) => {
      const dy = slope[index]!.y;
      if (point.x > arm.x + 0.4 * (elbow.x - arm.x) && point.x < elbow.x && Math.abs(point.y - arm.y) < 0.08) armDrop = Math.min(armDrop, dy);
      if (point.x > 0.45 * arm.x && point.x < 0.95 * arm.x && point.y > arm.y && point.y < arm.y + 0.1) topDrop = Math.min(topDrop, dy);
    });
    expect(armDrop).toBeGreaterThan(-0.003);
    expect(topDrop).toBeLessThan(-0.004);

    expect(created.runtime.apply({ ...NEUTRAL_STUDIO_VRM_PROPORTIONS, bodyShape: { neckThickness: 1, shoulderSlope: 1, waistHeight: 1, upperArmThickness: 1 } }).ok).toBe(true);
    expectConsistentMorphLists(meshes);

    const neutral = apply(undefined);
    // 모프를 거친(스키닝 전) 정점은 비트 단위로 원본이다. 스키닝 결과의 1e-8 급 차이는 rest 회전이 있는 리그에서
    // 수명주기가 raw 회전을 다시 계산할 때의 반올림이다(둘레가 없어도 같다).
    expect(Math.max(...neutral.map((delta) => delta.length()))).toBeLessThan(1e-6);
    // 값으로 같다. 모프가 생긴 메시는 three.js 가 0 합을 더해 `-0` 이 `0` 으로 읽힐 뿐이다(JSON 은 둘을 같게 적는다).
    expect(JSON.stringify(morphed())).toBe(JSON.stringify(morphedBase));
    meshes.forEach((mesh, index) => {
      expect(Array.from(mesh.geometry.getAttribute("position").array), `${mesh.name}: 원본 위치 버퍼가 바뀌었다`)
        .toEqual(Array.from(baseArrays[index]!));
    });
    if (expressionMesh) expect(expressionMesh.morphTargetInfluences![0]).toBe(0.3);
  }, 120_000);
});

describe("body shape on Avatar_Orion.vrm (body mesh with 16 normal-carrying morphs)", () => {
  it("appends after the existing targets with normals and keeps the lists consistent", async () => {
    const vrm = await loadSample("Avatar_Orion.vrm");
    const meshes = skinnedMeshes(vrm);
    const body = meshes.find((mesh) => (mesh.geometry.morphAttributes.normal?.length ?? 0) > 0)!;
    const existing = body.geometry.morphAttributes.position!.length;
    const dictionary = { ...body.morphTargetDictionary };
    const runtime = createStudioVrmBodyShapeRuntime(vrm.scene, (name) => vrm.humanoid.getRawBoneNode(name));
    expect(runtime.meshCount).toBeGreaterThan(0);
    expect(runtime.apply({ chestWidth: 1, thighThickness: -1 })).toBe(true);
    expect(body.geometry.morphAttributes.position!.length).toBe(existing + 2);
    expect(body.geometry.morphAttributes.normal!.length).toBe(existing + 2);
    expect(body.morphTargetDictionary).toMatchObject(dictionary);
    expectConsistentMorphLists(meshes);
  }, 120_000);
});

/** 앱 경로(체형 리그 런타임 + VRM 어댑터)로 둘레를 적용하고 rest 자세의 장면 좌표 변위를 돌려준다. */
async function createSampleRig(file: string) {
  const vrm = await loadSample(file);
  const meshes = skinnedMeshes(vrm);
  const base = worldPositions(vrm, meshes);
  const authoredRoot = vrm.scene.quaternion.clone();
  const created = createStudioVrmProportionRigRuntime(
    createStudioVrmProportionVrmAdapter({
      vrm,
      getCurrentModelGeneration: () => 1,
      reapplyAuthoredPose: () => {
        vrm.scene.quaternion.copy(authoredRoot);
        vrm.scene.updateMatrixWorld(true);
        return true;
      },
    }),
    { headLength: measureStudioVrmProportionHeadLength(vrm)?.value ?? 0.2 },
  );
  if (!created.ok) throw new Error(created.message);
  return (bodyShape: StudioVrmBodyShape | undefined) => {
    const result = created.runtime.apply({ ...NEUTRAL_STUDIO_VRM_PROPORTIONS, ...(bodyShape ? { bodyShape } : {}) });
    expect(result.ok).toBe(true);
    return Math.max(...displacements(base, worldPositions(vrm, meshes)).map((delta) => delta.length()));
  };
}

// 몸이 아닌 부속(꼬리 · 날개 · 등에 멘 로봇 팔 · 망토)이 몸 본에 묶인 표본. 둘레 장이 몸 근처로 묶이지 않으면
// 지렛대 길이만큼 늘어난다(꼬리 24 cm, 로봇 팔 22 cm, 날개 12 cm, 망토 10 cm). 몸 자체는 1~4 cm 움직인다. 힙 볼륨은
// 고관절 반폭 기준 뒤쪽 깊이로도 줄어 엉덩이 가까이에서 뻗은 큰 꼬리(CuteSaurus 7.4 cm)도 묶인다.
describe.each([
  ["MeganTheFox.vrm", "꼬리 본 → hips"],
  ["MegaAngel.vrm", "날개 본 → chest · upperChest"],
  ["Seed_san.vrm", "회전 제약 로봇 팔 → chest"],
  ["GoodKnight.vrm", "허벅지에 100% 묶인 망토"],
  ["CuteSaurus.vrm", "엉덩이 가까이에서 뻗은 큰 꼬리"],
  ["YetiDude.vrm", "엉덩이 가까이에서 뻗은 꼬리 · 큰 몸"],
])("body shape stays on the body of %s (%s)", (file) => {
  it("moves no vertex more than 6 cm for any single slider or 2D-pad corner", async () => {
    const worst = await createSampleRig(file);
    // 장은 슬라이더 값에 선형이라 +1 의 최대 이동이 −1 과 같다.
    for (const key of STUDIO_VRM_BODY_SHAPE_KEYS) expect(worst({ [key]: 1 }), key).toBeLessThan(0.06);
    for (const [muscularityX, fullnessY] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const pad = toStudioVrmProportions(resolveBodyMatrixTo21Sliders({ muscularityX, fullnessY })).bodyShape;
      expect(pad).toBeDefined();
      expect(worst(pad), `pad(${muscularityX}, ${fullnessY})`).toBeLessThan(0.06);
    }
    // 중립 복원(스키닝 결과의 반올림 수준; 모프 비트 동일성은 위 표본 시험이 본다).
    expect(worst(undefined)).toBeLessThan(1e-5);
  }, 240_000);
});
