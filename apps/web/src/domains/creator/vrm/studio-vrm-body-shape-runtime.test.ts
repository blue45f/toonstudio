import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { StudioHumanoidBoneName } from "../studio-humanoid-bones";

import { STUDIO_VRM_BODY_SHAPE_GAINS, studioVrmBodyShapeMorphName } from "./studio-vrm-body-shape-core";
import { createStudioVrmBodyShapeRuntime } from "./studio-vrm-body-shape-runtime";
import { STUDIO_VRM_REFERENCE_BONE_SNAPSHOT } from "./studio-vrm-proportion-core";

const THIGH = studioVrmBodyShapeMorphName("thighThickness");
const CALF = studioVrmBodyShapeMorphName("calfThickness");

/**
 * 기준 골격(사람형 본 전부)에 왼쪽 허벅지 둘레 고리 하나를 스킨한 메시. 표정처럼 이미 영향도가 걸린 상대 모프
 * 타깃(법선 모프 없음)을 하나 갖고 있다.
 */
function createFixture(options: { readonly rootRotationY?: number; readonly customPart?: boolean } = {}) {
  const root = new THREE.Group();
  root.rotation.y = options.rootRotationY ?? 0;
  const bones = new Map<StudioHumanoidBoneName, THREE.Bone>();
  for (const rest of STUDIO_VRM_REFERENCE_BONE_SNAPSHOT.bones) {
    const bone = new THREE.Bone();
    bone.name = rest.name;
    bone.position.fromArray(rest.restOffset);
    bones.set(rest.name, bone);
  }
  for (const rest of STUDIO_VRM_REFERENCE_BONE_SNAPSHOT.bones) {
    (rest.parent ? bones.get(rest.parent)! : root).add(bones.get(rest.name)!);
  }
  root.updateMatrixWorld(true);
  const skeletonBones = [...bones.values()];
  const thigh = skeletonBones.indexOf(bones.get("leftUpperLeg")!);
  const calf = skeletonBones.indexOf(bones.get("leftLowerLeg")!);
  // 메시는 모델 루트 바로 아래라 정점은 루트 로컬(= 회전 전 rest)로 저작한다.
  const hip = root.worldToLocal(bones.get("leftUpperLeg")!.getWorldPosition(new THREE.Vector3()));

  const positions: number[] = [];
  const normals: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const blink: number[] = [];
  for (const [drop, bone] of [[0.15, thigh], [0.3, thigh], [0.6, calf]] as const) {
    for (let step = 0; step < 8; step += 1) {
      const angle = (step / 8) * Math.PI * 2;
      positions.push(hip.x + 0.07 * Math.cos(angle), hip.y - drop, hip.z + 0.07 * Math.sin(angle));
      normals.push(Math.cos(angle), 0, Math.sin(angle));
      skinIndex.push(bone, 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
      blink.push(0, 0.01, 0);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeight, 4));
  const blinkTarget = new THREE.Float32BufferAttribute(blink, 3);
  blinkTarget.name = "blink";
  geometry.morphAttributes.position = [blinkTarget];
  geometry.morphTargetsRelative = true;
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.morphTargetInfluences = [0.5];
  mesh.morphTargetDictionary = { blink: 0 };
  if (options.customPart) mesh.userData.toonSpectrumAvatarForge = true;
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(skeletonBones));
  const lookup = (name: StudioHumanoidBoneName) => bones.get(name) ?? null;
  const read = (target = mesh) => {
    target.skeleton.update();
    return Array.from({ length: geometry.getAttribute("position").count }, (_unused, index) =>
      target.getVertexPosition(index, new THREE.Vector3()));
  };
  return { bones, geometry, hip, lookup, mesh, read, root };
}

/** 허벅지 축(고관절 → 무릎)에서 잰 반지름. */
function thighRadius(point: THREE.Vector3, fixture: ReturnType<typeof createFixture>) {
  const knee = fixture.bones.get("leftLowerLeg")!.getWorldPosition(new THREE.Vector3());
  const axis = knee.clone().sub(fixture.hip).normalize();
  const offset = point.clone().sub(fixture.hip);
  return offset.sub(axis.multiplyScalar(offset.dot(axis))).length();
}

describe("studio-vrm-body-shape-runtime", () => {
  it("appends targets at the end and keeps the existing targets, influences and dictionary", () => {
    const fixture = createFixture();
    const runtime = createStudioVrmBodyShapeRuntime(fixture.root, fixture.lookup);
    expect(runtime.meshCount).toBe(1);
    const blinkTarget = fixture.geometry.morphAttributes.position![0];

    expect(runtime.apply({ thighThickness: 1 })).toBe(true);
    const targets = fixture.geometry.morphAttributes.position!;
    expect(targets).toHaveLength(2);
    expect(targets[0]).toBe(blinkTarget);
    expect(targets[1]!.name).toBe(THIGH);
    expect(fixture.mesh.morphTargetDictionary).toEqual({ blink: 0, [THIGH]: 1 });
    expect(fixture.mesh.morphTargetInfluences).toEqual([0.5, STUDIO_VRM_BODY_SHAPE_GAINS.thighThickness]);
    // 법선 모프가 없던 지오메트리: 기존 타깃 몫을 0 으로 채워 목록 길이를 맞춘다(three.js 는 같다고 가정한다).
    const normals = fixture.geometry.morphAttributes.normal!;
    expect(normals).toHaveLength(2);
    expect(Array.from(normals[0]!.array).every((value) => value === 0)).toBe(true);
    expect(fixture.geometry.morphTargetsRelative).toBe(true);
  });

  it("shows the shape through getVertexPosition and restores the exact base at neutral", () => {
    const fixture = createFixture();
    const basePositions = Float32Array.from(fixture.geometry.getAttribute("position").array);
    const positionAttribute = fixture.geometry.getAttribute("position") as THREE.BufferAttribute;
    const baseVersion = positionAttribute.version;
    const before = fixture.read();
    const runtime = createStudioVrmBodyShapeRuntime(fixture.root, fixture.lookup);

    expect(runtime.apply({ thighThickness: 1, calfThickness: -0.5 })).toBe(true);
    const shaped = fixture.read();
    for (let index = 0; index < 16; index += 1) {
      expect(thighRadius(shaped[index]!, fixture) / thighRadius(before[index]!, fixture)).toBeCloseTo(1.22, 5);
    }
    // 종아리 고리는 종아리 축 둘레로 줄어든다(반지름 0.07 → 0.07 · (1 − 0.11)).
    for (let index = 16; index < 24; index += 1) {
      const moved = shaped[index]!.clone().sub(before[index]!);
      expect(moved.length()).toBeCloseTo(0.07 * 0.5 * STUDIO_VRM_BODY_SHAPE_GAINS.calfThickness, 6);
    }
    expect(fixture.mesh.morphTargetDictionary).toMatchObject({ [THIGH]: 1, [CALF]: 2 });

    expect(runtime.apply(undefined)).toBe(true);
    expect(fixture.mesh.morphTargetInfluences).toEqual([0.5, 0, 0]);
    const restored = fixture.read();
    restored.forEach((point, index) => expect(point.toArray()).toEqual(before[index]!.toArray()));
    expect(Array.from(fixture.geometry.getAttribute("position").array)).toEqual(Array.from(basePositions));
    expect(positionAttribute.version).toBe(baseVersion);
  });

  it("is idempotent for the same values and builds each target only once", () => {
    const fixture = createFixture();
    const runtime = createStudioVrmBodyShapeRuntime(fixture.root, fixture.lookup);
    expect(runtime.apply({ thighThickness: 0.4 })).toBe(true);
    const first = fixture.read().map((point) => point.toArray());
    const target = fixture.geometry.morphAttributes.position![1];
    expect(runtime.apply({ thighThickness: 0.4 })).toBe(true);
    expect(fixture.geometry.morphAttributes.position).toHaveLength(2);
    expect(fixture.geometry.morphAttributes.position![1]).toBe(target);
    expect(fixture.read().map((point) => point.toArray())).toEqual(first);
    // 0 으로 갔다가 다시 와도 새로 만들지 않고 영향도만 바꾼다.
    expect(runtime.apply({})).toBe(true);
    expect(runtime.apply({ thighThickness: -1 })).toBe(true);
    expect(fixture.geometry.morphAttributes.position).toHaveLength(2);
    expect(fixture.mesh.morphTargetInfluences?.[1]).toBeCloseTo(-STUDIO_VRM_BODY_SHAPE_GAINS.thighThickness, 12);
  });

  it("does not build a target for a slider that cannot reach the mesh", () => {
    const fixture = createFixture();
    const runtime = createStudioVrmBodyShapeRuntime(fixture.root, fixture.lookup);
    expect(runtime.apply({ neckThickness: 1, forearmThickness: -1, chestWidth: 1 })).toBe(true);
    expect(fixture.geometry.morphAttributes.position).toHaveLength(1);
    expect(fixture.mesh.morphTargetInfluences).toEqual([0.5]);
  });

  it("works in bind space under a rotated model root", () => {
    // VRM 0.x 는 장면에서 뒤로 돌려 세운다(rotateVRM0). 둘레는 바인드 공간에서 계산하므로 결과가 같아야 한다.
    const plain = createFixture();
    const turned = createFixture({ rootRotationY: Math.PI });
    for (const fixture of [plain, turned]) {
      createStudioVrmBodyShapeRuntime(fixture.root, fixture.lookup).apply({ thighThickness: 1, hipDepth: 1 });
    }
    const plainTargets = plain.geometry.morphAttributes.position!;
    const turnedTargets = turned.geometry.morphAttributes.position!;
    // 한 번에 여러 개를 만들면 둘레 키 순서(STUDIO_VRM_BODY_SHAPE_KEYS)대로 붙는다.
    expect(turnedTargets.map((target) => target.name)).toEqual(["blink", studioVrmBodyShapeMorphName("hipDepth"), THIGH]);
    expect(turnedTargets.map((target) => target.name)).toEqual(plainTargets.map((target) => target.name));
    turnedTargets.forEach((target, index) => {
      Array.from(target.array).forEach((value, at) => expect(value).toBeCloseTo(plainTargets[index]!.array[at]!, 7));
    });
    // 힙 볼륨은 정면(+Z, 회전 전 rest) 반대쪽 고리 정점만 민다.
    const hip = Array.from(plainTargets[1]!.array);
    expect(hip.filter((_value, at) => at % 3 === 2).some((value) => value < 0)).toBe(true);
    expect(hip.filter((_value, at) => at % 3 === 2).every((value) => value <= 0)).toBe(true);
  });

  it("leaves shaper-authored parts alone", () => {
    const fixture = createFixture({ customPart: true });
    const runtime = createStudioVrmBodyShapeRuntime(fixture.root, fixture.lookup);
    expect(runtime.meshCount).toBe(0);
    expect(runtime.apply({ thighThickness: 1 })).toBe(true);
    expect(fixture.geometry.morphAttributes.position).toHaveLength(1);
  });

  it("follows a geometry clone swapped in by the face deformer, before or after the targets exist", () => {
    const after = createFixture();
    const runtimeAfter = createStudioVrmBodyShapeRuntime(after.root, after.lookup);
    runtimeAfter.apply({ thighThickness: 1 });
    const original = after.mesh.geometry;
    after.mesh.geometry = original.clone();
    expect(runtimeAfter.apply({ thighThickness: 0.5 })).toBe(true);
    expect(after.mesh.morphTargetInfluences?.[1]).toBeCloseTo(0.5 * STUDIO_VRM_BODY_SHAPE_GAINS.thighThickness, 12);
    expect(after.mesh.geometry.morphAttributes.position?.map((target) => target.name)).toEqual(["blink", THIGH]);

    const before = createFixture();
    const runtimeBefore = createStudioVrmBodyShapeRuntime(before.root, before.lookup);
    const base = before.read();
    const originalBefore = before.mesh.geometry;
    const clone = originalBefore.clone();
    before.mesh.geometry = clone;
    expect(runtimeBefore.apply({ thighThickness: 1 })).toBe(true);
    // 타깃은 원본에 만들고, 지금 끼워진 복제본에도 같은 속성을 붙인다.
    expect(originalBefore.morphAttributes.position?.map((target) => target.name)).toEqual(["blink", THIGH]);
    expect(clone.morphAttributes.position?.[1]).toBe(originalBefore.morphAttributes.position?.[1]);
    expect(clone.morphAttributes.normal).toHaveLength(2);
    const shaped = before.read();
    expect(thighRadius(shaped[0]!, before) / thighRadius(base[0]!, before)).toBeCloseTo(1.22, 5);
    // 보정기가 원본을 돌려놓아도 둘레가 그대로다.
    before.mesh.geometry = originalBefore;
    expect(before.read()[0]!.distanceTo(shaped[0]!)).toBeLessThan(1e-7);
  });

  it("re-prepares every material that draws a geometry whose target count changed, and only then", () => {
    const fixture = createFixture();
    // 같은 지오메트리를 함께 그리는 두 번째 메시(PBR 재질). 영향도도 같이 받아야 한다.
    const sharer = new THREE.SkinnedMesh(fixture.geometry, [new THREE.MeshStandardMaterial(), new THREE.MeshBasicMaterial()]);
    fixture.root.add(sharer);
    sharer.bind(fixture.mesh.skeleton, fixture.mesh.bindMatrix);
    const materials = [fixture.mesh.material as THREE.Material, ...(sharer.material as THREE.Material[])];
    const versions = () => materials.map((material) => material.version);
    const runtime = createStudioVrmBodyShapeRuntime(fixture.root, fixture.lookup);
    const start = versions();

    expect(runtime.apply({ thighThickness: 1 })).toBe(true);
    const afterThigh = versions();
    afterThigh.forEach((version, index) => expect(version).toBeGreaterThan(start[index]!));
    expect(sharer.morphTargetInfluences?.[1]).toBeCloseTo(STUDIO_VRM_BODY_SHAPE_GAINS.thighThickness, 12);

    // 이미 있는 타깃의 영향도만 바뀌면 다시 준비할 것이 없다.
    expect(runtime.apply({ thighThickness: 0.3 })).toBe(true);
    expect(runtime.apply(undefined)).toBe(true);
    expect(versions()).toEqual(afterThigh);

    // 처음 0 이 아니게 된 슬라이더가 타깃을 늘리면 다시 표시한다.
    expect(runtime.apply({ calfThickness: 1 })).toBe(true);
    versions().forEach((version, index) => expect(version).toBeGreaterThan(afterThigh[index]!));

    // 얼굴 보정기 복제본에 타깃을 덧붙일 때도 그 메시 재질을 다시 표시한다.
    const clone = fixture.geometry.clone();
    clone.morphAttributes.position = clone.morphAttributes.position!.slice(0, 1);
    delete clone.morphAttributes.normal;
    fixture.mesh.geometry = clone;
    const beforeAdopt = (fixture.mesh.material as THREE.Material).version;
    expect(runtime.apply({ calfThickness: 1 })).toBe(true);
    expect(clone.morphAttributes.position?.map((target) => target.name)).toEqual(["blink", THIGH, CALF]);
    expect((fixture.mesh.material as THREE.Material).version).toBeGreaterThan(beforeAdopt);
  });

  it("makes a WebGPU render object built before the new target rebuild with it", async () => {
    // three 의 실제 RenderObjects 캐시를 비활성 백엔드 조각으로 돌린다. 재질 버전이 그대로면 모프 수를 굳힌 렌더
    // 객체를 계속 쓰므로, 타깃을 덧붙인 런타임이 재질을 다시 표시해야 새 타깃이 그려진다.
    // @ts-expect-error three 의 WebGPU 내부 모듈은 타입 선언이 없다.
    const { default: RenderObjects } = await import("three/src/renderers/common/RenderObjects.js");
    type RenderObjectLike = { readonly initialCacheKey: string; getCacheKey(): string };
    const objects = new RenderObjects(
      { _currentSourceMaterial: null, contextNode: { id: 1, version: 0 } },
      { getCustomProgramCacheKey: () => "", getCacheKey: () => 0, delete() {} },
      { deleteVertexState() {}, deleteNodeAttributes() {} },
      { delete() {} },
      { deleteForRender() {} },
      {},
    ) as { get(...args: unknown[]): RenderObjectLike };
    const fixture = createFixture();
    const material = new THREE.MeshStandardMaterial();
    (fixture.mesh as THREE.SkinnedMesh).material = material;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const lights = new THREE.EventDispatcher();
    const context = {};
    const draw = () => objects.get(fixture.mesh, material, scene, camera, lights, context, null, undefined);

    const first = draw();
    expect(draw()).toBe(first);
    const runtime = createStudioVrmBodyShapeRuntime(fixture.root, fixture.lookup);
    expect(runtime.apply({ thighThickness: 1 })).toBe(true);
    const next = draw();
    expect(next).not.toBe(first);
    expect(next.getCacheKey()).toBe(next.initialCacheKey);
    // 영향도만 바뀌면 같은 렌더 객체를 계속 쓴다(유니폼만 갱신).
    expect(runtime.apply({ thighThickness: 0.4 })).toBe(true);
    expect(draw()).toBe(next);
  });
});
