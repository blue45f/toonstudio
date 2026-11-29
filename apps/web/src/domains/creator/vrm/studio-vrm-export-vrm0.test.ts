import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Matrix3, Vector3, type Mesh, type SkinnedMesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import { withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import { StudioVrmExportError } from "./studio-vrm-export-error";
import { readStudioVrmExportGlb, writeStudioVrmExportGlb } from "./studio-vrm-export-glb-container";
import { convertStudioVrmToVrm0, studioVrm0FileName, studioVrm0SpheresForCollider } from "./studio-vrm-export-vrm0";
import { rotateStudioVrmGlbToVrm0Space, studioVrm0RestWorldMatrices } from "./studio-vrm-export-vrm0-geometry";
import { studioVrm0ShadingFromVrm1 } from "./studio-vrm-export-vrm0-materials";
import { addStudioVrmCustomExpression, renameStudioVrmCustomExpression } from "./studio-vrm-generate-expressions";
import {
  createStudioVrmGenerateExportMetaDraft,
  validateStudioVrmGenerateExportMeta,
} from "./studio-vrm-generate-export-meta";
import { createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe } from "./studio-vrm-generate-recipe";

type Json = Record<string, any>;

async function loadVrm(bytes: Uint8Array): Promise<{ vrm: VRM; json: Json }> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(bytes.slice().buffer as ArrayBuffer, "");
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error("expected a VRM");
  return { vrm, json: (gltf.parser as unknown as { json: Json }).json };
}

/** 앱(`loadStudioVrmAsset` → `settleVrmPhysics`)처럼 VRM 0.0 은 돌린 뒤 스프링을 지금 장면 기준으로 다시 잡는다. */
async function loadPair(presetId: string | undefined, input: Parameters<typeof createStudioVrmGenerateRecipe>[0] = {}) {
  const vrm1 = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId, ...input }));
  const vrm0 = convertStudioVrmToVrm0(vrm1);
  const a = await loadVrm(vrm1);
  const b = await loadVrm(vrm0);
  VRMUtils.rotateVRM0(b.vrm);
  for (const { vrm } of [a, b]) {
    vrm.scene.updateMatrixWorld(true);
    vrm.springBoneManager?.reset();
  }
  return { vrm1, vrm0, a, b };
}

function skinnedMeshes(vrm: VRM): SkinnedMesh[] {
  const meshes: SkinnedMesh[] = [];
  vrm.scene.traverse((object) => {
    if ((object as SkinnedMesh).isSkinnedMesh) meshes.push(object as SkinnedMesh);
  });
  return meshes;
}

function widestVertexGap(a: VRM, b: VRM, filter: (mesh: Mesh) => boolean = () => true): number {
  const left = skinnedMeshes(a);
  const right = skinnedMeshes(b);
  expect(right.map((mesh) => mesh.name)).toEqual(left.map((mesh) => mesh.name));
  let widest = 0;
  left.forEach((mesh, index) => {
    if (!filter(mesh)) return;
    const other = right[index]!;
    const count = mesh.geometry.getAttribute("position").count;
    for (let vertex = 0; vertex < count; vertex += 1) {
      const p = mesh.getVertexPosition(vertex, new Vector3()).applyMatrix4(mesh.matrixWorld);
      const q = other.getVertexPosition(vertex, new Vector3()).applyMatrix4(other.matrixWorld);
      widest = Math.max(widest, p.distanceTo(q));
    }
  });
  return widest;
}

const TINY_PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="),
  (character) => character.charCodeAt(0),
);

describe("VRM 1.0 → VRM 0.0 compatibility export", () => {
  it("writes a VRM 0.0 file with only the VRM extension, which three-vrm reads as version 0", async () => {
    const { vrm0, b } = await loadPair("pop-twin");
    const json = readStudioVrmExportGlb(vrm0).json as Json;
    expect(json.extensionsUsed).toContain("VRM");
    expect(JSON.stringify(json)).not.toMatch(/VRMC_/u);
    expect(json.extensions.VRM.specVersion).toBe("0.0");
    expect(b.vrm.meta.metaVersion).toBe("0");
    const bones = (json.extensions.VRM.humanoid.humanBones as Json[]).map((bone) => bone.bone);
    // VRM 0.0 엄지는 Proximal·Intermediate·Distal — 1.0 의 Metacarpal 이 0.0 의 Proximal 이다.
    expect(bones).toEqual(expect.arrayContaining(["leftThumbProximal", "leftThumbIntermediate", "leftThumbDistal"]));
    expect(bones.some((name) => /Metacarpal/u.test(name))).toBe(false);
    expect(Object.keys(b.vrm.humanoid.humanBones)).toHaveLength(bones.length);
  }, 60_000);

  it.each(["pop-twin", "hime-noble"])(
    "puts every bone and skinned vertex of %s back where VRM 1.0 has them once rotateVRM0 turns it around",
    async (presetId) => {
      const { a, b } = await loadPair(presetId);
      for (const name of Object.keys(a.vrm.humanoid.humanBones)) {
        const left = a.vrm.humanoid.getRawBoneNode(name as never)!.getWorldPosition(new Vector3());
        const right = b.vrm.humanoid.getRawBoneNode(name as never)!.getWorldPosition(new Vector3());
        expect(left.distanceTo(right), name).toBeLessThan(1e-6);
      }
      expect(widestVertexGap(a.vrm, b.vrm)).toBeLessThan(1e-5);
    },
    60_000,
  );

  it("keeps every expression, custom ones included, and moves the face the same way", async () => {
    // 1.0 은 커스텀 이름이 1.0 프리셋 키와만 겹치지 않게 막으므로 "Joy" 는 쓸 수 있다. 0.0 에서는 joy 프리셋 묶음의
    // 표시 이름과 같아진다 — 다른 앱이 찾는 키인 커스텀 이름은 그대로 두고 프리셋 쪽 표시 이름만 바꾼다.
    let expressions = addStudioVrmCustomExpression(undefined, "shock").authoring;
    expressions = addStudioVrmCustomExpression(expressions, "pout").authoring;
    const renamed = renameStudioVrmCustomExpression(expressions, "pout", "Joy");
    if (!renamed.ok) throw new Error("expected the rename to succeed");
    const state = withAvatarForgeVrmAuthoring(createAvatarForgeState("hime-noble"), { expressions: renamed.authoring });
    const { vrm0, a, b } = await loadPair(undefined, { state });
    const groups = (readStudioVrmExportGlb(vrm0).json as Json).extensions.VRM.blendShapeMaster.blendShapeGroups as Json[];
    const labels = groups.map((group) => String(group.name).toLowerCase());
    expect(new Set(labels).size, "VRM 0.0 표정 이름이 겹친다").toBe(labels.length);
    expect(groups.find((group) => group.presetName === "joy")?.name).toBe("Joy (preset)");
    expect(groups.find((group) => group.name === "Joy")?.presetName).toBe("unknown");
    // 커스텀 표정의 바인드는 한 틱 뒤에 붙는다(three-vrm 이 기다리지 않는 비동기 콜백으로 붙인다).
    await new Promise((resolve) => setTimeout(resolve, 0));
    const names = a.vrm.expressionManager!.expressions.map((expression) => expression.expressionName);
    expect(names).toEqual(expect.arrayContaining(["shock", "Joy", "happy"]));
    // VRM 0.0 에는 surprised 프리셋이 없어, VRoid 처럼 같은 이름의 사용자 표정으로 남긴다.
    const mapped = (name: string) => (name === "surprised" ? "Surprised" : name);
    expect(b.vrm.expressionManager!.expressions.map((expression) => expression.expressionName).sort())
      .toEqual(names.map(mapped).sort());
    for (const name of names) {
      a.vrm.expressionManager!.resetValues();
      b.vrm.expressionManager!.resetValues();
      a.vrm.expressionManager!.setValue(name, 1);
      b.vrm.expressionManager!.setValue(mapped(name), 1);
      a.vrm.expressionManager!.update();
      b.vrm.expressionManager!.update();
      expect(widestVertexGap(a.vrm, b.vrm, (mesh) => /Face/u.test(mesh.name)), name).toBeLessThan(1e-5);
    }
  }, 60_000);

  it("adds the chest and neck VRM 0.x requires between the spine and the head, without moving anything", async () => {
    const { vrm1, vrm0, a, b } = await loadPair("pop-twin");
    const bones0 = ((readStudioVrmExportGlb(vrm0).json as Json).extensions.VRM.humanoid.humanBones as Json[]).map((bone) => bone.bone);
    // VRM 0.x 필수 본(1.0 의 15개 + chest·neck).
    for (const name of ["hips", "spine", "chest", "neck", "head", "leftUpperArm", "leftLowerArm", "leftHand", "rightUpperArm",
      "rightLowerArm", "rightHand", "leftUpperLeg", "leftLowerLeg", "leftFoot", "rightUpperLeg", "rightLowerLeg", "rightFoot"]) {
      expect(bones0, name).toContain(name);
    }
    const humanBones1 = (readStudioVrmExportGlb(vrm1).json as Json).extensions.VRMC_vrm.humanoid.humanBones;
    expect(humanBones1.chest).toBeUndefined();
    const raw = (name: string) => b.vrm.humanoid.getRawBoneNode(name as never)!;
    expect(raw("chest").parent).toBe(raw("spine"));
    expect(raw("neck").parent).toBe(raw("chest"));
    expect(raw("head").parent).toBe(raw("neck"));
    expect(raw("leftUpperArm").parent).toBe(raw("chest"));
    const y = (name: string) => raw(name).getWorldPosition(new Vector3()).y;
    expect(y("chest")).toBeGreaterThan(y("spine"));
    expect(y("chest")).toBeLessThan(y("leftUpperArm"));
    expect(y("neck")).toBeCloseTo(y("leftUpperArm"), 9);
    expect(y("head")).toBeGreaterThan(y("neck"));
    // 끼운 노드는 스킨 가중치가 없어 정지 정점이 1.0 과 같다(본·정점 비교 테스트와 같은 기준).
    expect(widestVertexGap(a.vrm, b.vrm)).toBeLessThan(1e-5);
  }, 60_000);

  it("keeps the eye point the look-at turns around", async () => {
    const { a, b } = await loadPair("pop-twin");
    const left = a.vrm.lookAt!.getLookAtWorldPosition(new Vector3());
    const right = b.vrm.lookAt!.getLookAtWorldPosition(new Vector3());
    expect(left.distanceTo(right)).toBeLessThan(1e-6);
  }, 60_000);

  it("moves a strand tip's skin weight onto its parent so the extra VRM 0.0 tip joint shows nothing", async () => {
    // VRM 0.0 은 체인 끝 노드도 7cm 가상 꼬리를 단 조인트로 돌린다. 콜라이더가 없으면 두 파일의 헤어는
    // 끝까지 같아야 한다 — 끝 노드에 가중치가 남아 있으면 그 조인트가 돈 만큼 끝 정점이 어긋난다.
    for (const presetId of ["hime-noble", "pop-twin"]) {
      const { a, b } = await loadPair(presetId);
      expect(b.vrm.springBoneManager!.joints.size).toBe(
        a.vrm.springBoneManager!.joints.size + (readStudioVrmExportGlb(convertStudioVrmToVrm0(
          exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId })),
        )).json as Json).extensions.VRM.secondaryAnimation.boneGroups.length,
      );
      for (const { vrm } of [a, b]) for (const joint of vrm.springBoneManager!.joints) joint.colliderGroups = [];
      for (let step = 0; step < 120; step += 1) {
        a.vrm.update(1 / 60);
        b.vrm.update(1 / 60);
      }
      a.vrm.scene.updateMatrixWorld(true);
      b.vrm.scene.updateMatrixWorld(true);
      expect(widestVertexGap(a.vrm, b.vrm, (mesh) => mesh.name === "Hair"), presetId).toBeLessThan(1e-5);
    }
  }, 60_000);

  it("turns each capsule into spheres inside it and keeps resting hair within a few millimetres of VRM 1.0", async () => {
    const capsule = { capsule: { offset: [0, -0.13, 0], tail: [0, 0.23, 0], radius: 0.06 } };
    const spheres = studioVrm0SpheresForCollider(capsule);
    expect(spheres[0]!.offset).toEqual([0, -0.13, 0]);
    expect(spheres.at(-1)!.offset[1]).toBeCloseTo(0.23, 12);
    for (let k = 1; k < spheres.length; k += 1) {
      // 반경 1/4 간격이라 이웃 구 사이 골이 반경의 1% 아래다.
      expect(spheres[k]!.offset[1] - spheres[k - 1]!.offset[1]).toBeLessThanOrEqual(0.06 / 4 + 1e-12);
      expect(spheres[k]!.radius).toBe(0.06);
    }
    for (const presetId of ["pop-twin", "wave-diva", "halfup-idol"]) {
      const { a, b } = await loadPair(presetId);
      for (let step = 0; step < 200; step += 1) {
        a.vrm.update(1 / 60);
        b.vrm.update(1 / 60);
      }
      a.vrm.scene.updateMatrixWorld(true);
      b.vrm.scene.updateMatrixWorld(true);
      // 남는 차이는 VRM 0.0 이 가닥마다 반경 하나만 쓰기 때문이다(마디별로 가늘어지는 반경을 못 담는다).
      expect(widestVertexGap(a.vrm, b.vrm, (mesh) => mesh.name === "Hair"), presetId).toBeLessThan(0.008);
    }
  }, 120_000);

  it("never pushes a resting strand harder than VRM 1.0 does", async () => {
    const vrm1 = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId: "wave-diva" }));
    const json1 = readStudioVrmExportGlb(vrm1).json as Json;
    const json0 = readStudioVrmExportGlb(convertStudioVrmToVrm0(vrm1)).json as Json;
    const springs = json1.extensions.VRMC_springBone.springs as Json[];
    const groups = json0.extensions.VRM.secondaryAnimation.boneGroups as Json[];
    expect(groups.map((group) => group.comment)).toEqual(springs.map((spring) => spring.name));
    groups.forEach((group, index) => {
      // VRM 0.0 은 가닥마다 반경 하나다. 그 가닥이 VRM 1.0 에서 쓰던 마디 반경 범위 안에서 고른다.
      const radii = (springs[index]!.joints as Json[]).slice(0, -1).map((joint) => joint.hitRadius as number);
      expect(group.hitRadius).toBeGreaterThanOrEqual(Math.min(...radii) - 1e-12);
      expect(group.hitRadius).toBeLessThanOrEqual(Math.max(...radii) + 1e-12);
      expect(group.bones).toEqual([springs[index]!.joints[0].node]);
    });
    const { a, b } = await loadPair("wave-diva");
    /** 정지 꼬리가 콜라이더에 파묻힌 깊이(음수일수록 첫 프레임에 더 세게 밀린다). */
    const restDepth = (vrm: VRM): Map<string, number> => {
      const depth = new Map<string, number>();
      for (const joint of vrm.springBoneManager!.joints) {
        // 가상 꼬리(끝 노드의 7cm)는 가중치 없는 끝 노드만 돌리므로 보지 않는다.
        if (!joint.child) continue;
        const tail = joint.bone.localToWorld(joint.initialLocalChildPosition.clone());
        let deepest = Number.POSITIVE_INFINITY;
        for (const group of joint.colliderGroups) {
          for (const collider of group.colliders) {
            collider.updateWorldMatrix(true, false);
            deepest = Math.min(deepest, collider.shape.calculateCollision(collider.colliderMatrix, tail, joint.settings.hitRadius, new Vector3()));
          }
        }
        depth.set(joint.bone.name, deepest);
      }
      return depth;
    };
    const before = restDepth(a.vrm);
    const after = restDepth(b.vrm);
    expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
    for (const [name, depth] of after) {
      // 1.0 이 이미 닿아 있던 꼬리(몸통 반경 하한 때문)는 그만큼까지만, 비켜 가던 꼬리는 계속 비켜 가야 한다.
      expect(depth, name).toBeGreaterThanOrEqual(Math.min(0, before.get(name)!) - 1e-6);
    }
  }, 60_000);

  it("places every VRM 0.0 sphere on the axis of the VRM 1.0 capsule it replaces", async () => {
    const { a, b } = await loadPair("wave-diva");
    const groupsA = a.vrm.springBoneManager!.colliderGroups;
    const groupsB = b.vrm.springBoneManager!.colliderGroups;
    // 생성 VRM 은 그룹마다 노드가 하나라 0.0 그룹이 1.0 그룹과 같은 순서로 하나씩 대응한다.
    expect(groupsB).toHaveLength(groupsA.length);
    groupsB.forEach((group, index) => {
      const segments = groupsA[index]!.colliders.map((collider) => {
        collider.updateWorldMatrix(true, false);
        const shape = collider.shape as unknown as { offset: Vector3; tail?: Vector3; radius: number };
        // three-vrm 캡슐: 시작 = collider 행렬 위치, 축 = 노드 행렬 선형부 × (tail − offset) (REA-VRM-08).
        const start = new Vector3().setFromMatrixPosition(collider.colliderMatrix);
        const axis = shape.tail
          ? shape.tail.clone().sub(shape.offset).applyMatrix3(new Matrix3().setFromMatrix4(collider.matrixWorld))
          : new Vector3();
        return { start, end: start.clone().add(axis), radius: shape.radius };
      });
      for (const sphere of group.colliders) {
        sphere.updateWorldMatrix(true, false);
        const center = new Vector3().setFromMatrixPosition(sphere.colliderMatrix);
        const radius = (sphere.shape as unknown as { radius: number }).radius;
        const nearest = Math.min(...segments.map((segment) => {
          const axis = segment.end.clone().sub(segment.start);
          const t = axis.lengthSq() > 0 ? Math.min(1, Math.max(0, center.clone().sub(segment.start).dot(axis) / axis.lengthSq())) : 0;
          return segment.start.clone().addScaledVector(axis, t).distanceTo(center) + Math.abs(segment.radius - radius);
        }));
        expect(nearest, `group ${index}`).toBeLessThan(1e-6);
      }
    });
  }, 60_000);

  it("turns rotated and matrix nodes around Y exactly (R·M·R)", () => {
    const s = Math.SQRT1_2;
    const json: Json = {
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [
        { children: [1], translation: [0.1, 1, 0.2], rotation: [0, s, 0, s] },
        { children: [2], translation: [0.3, -0.2, 0.05], rotation: [0.2, 0.1, -0.3, Math.sqrt(1 - 0.14)], scale: [1, 1.2, 0.9] },
        { matrix: [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0.4, 0.5, -0.6, 1] },
      ],
    };
    const before = studioVrm0RestWorldMatrices(json);
    rotateStudioVrmGlbToVrm0Space(json, new Uint8Array(0));
    const after = studioVrm0RestWorldMatrices(json);
    const sign = [-1, 1, -1, 1];
    before.forEach((matrix, node) => {
      for (let k = 0; k < 16; k += 1) {
        expect(after[node]![k], `node ${node} [${k}]`).toBeCloseTo(sign[k % 4]! * sign[Math.floor(k / 4)]! * matrix![k]!, 12);
      }
    });
  });

  it("gives each strand its mean joint radius, so a big-headed twin tail rests where VRM 1.0 puts it", async () => {
    const vrm1 = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId: "pop-twin" }));
    const json1 = readStudioVrmExportGlb(vrm1).json as Json;
    const json0 = readStudioVrmExportGlb(convertStudioVrmToVrm0(vrm1)).json as Json;
    const springs = json1.extensions.VRMC_springBone.springs as Json[];
    (json0.extensions.VRM.secondaryAnimation.boneGroups as Json[]).forEach((group, index) => {
      const radii = (springs[index]!.joints as Json[]).slice(0, -1).map((joint) => joint.hitRadius as number);
      const mean = radii.reduce((sum, radius) => sum + radius, 0) / radii.length;
      // 정지 꼬리가 닿지 않는 한 평균이고, 닿는다면 그보다 작다(가닥의 가장 가는 마디 아래로는 가지 않는다).
      expect(group.hitRadius).toBeLessThanOrEqual(mean + 1e-12);
      expect(group.hitRadius).toBeGreaterThanOrEqual(Math.min(...radii) - 1e-12);
    });
    // 가장 굵은 마디 반경을 쓰던 때는 두신비 1.6 의 트윈테일 끝이 21.9mm 떨어졌다.
    const base = createAvatarForgeState("pop-twin");
    const state: AvatarForgeState = sanitizeAvatarForgeState({
      ...base,
      presetId: undefined,
      bodyPresetId: undefined,
      proportions: { ...base.proportions, presetId: undefined, headBodyRatio: 1.6 },
    });
    const { a, b } = await loadPair(undefined, { state, allowDefaultPreset: true });
    for (let step = 0; step < 200; step += 1) {
      a.vrm.update(1 / 60);
      b.vrm.update(1 / 60);
    }
    a.vrm.scene.updateMatrixWorld(true);
    b.vrm.scene.updateMatrixWorld(true);
    expect(widestVertexGap(a.vrm, b.vrm, (mesh) => mesh.name === "Hair")).toBeLessThan(0.005);
  }, 60_000);

  it("converts MToon so three-vrm's VRM 0.0 reader hands back the same shading", async () => {
    const { vrm1, a, b } = await loadPair("pop-twin");
    const source = (readStudioVrmExportGlb(vrm1).json as Json).materials as Json[];
    const back = b.json.materials as Json[];
    expect(back).toHaveLength(source.length);
    source.forEach((material, index) => {
      const own = material.extensions.VRMC_materials_mtoon;
      const read = back[index]!.extensions.VRMC_materials_mtoon;
      for (const key of ["shadingToonyFactor", "outlineWidthFactor"]) expect(read[key], `${material.name} ${key}`).toBeCloseTo(own[key], 9);
      expect(read.shadingShiftFactor).toBeCloseTo(own.shadingShiftFactor ?? 0, 9);
      expect(read.giEqualizationFactor).toBeCloseTo(own.giEqualizationFactor ?? 0.9, 9);
      expect(read.outlineLightingMixFactor).toBeCloseTo(own.outlineLightingMixFactor ?? 1, 9);
      expect(read.outlineWidthMode).toBe(own.outlineWidthMode);
      own.shadeColorFactor.forEach((value: number, c: number) => expect(read.shadeColorFactor[c]).toBeCloseTo(value, 9));
      material.pbrMetallicRoughness.baseColorFactor.forEach((value: number, c: number) =>
        expect(back[index]!.pbrMetallicRoughness.baseColorFactor[c]).toBeCloseTo(value, 9));
      expect(back[index]!.doubleSided === true).toBe(material.doubleSided === true);
    });
    expect(a.json.materials).toHaveLength(source.length);
  }, 60_000);

  it("solves three-vrm's VRM 0.0 shading formula backwards", () => {
    for (const toony1 of [0, 0.3, 0.85, 0.94, 1]) {
      for (const shift1 of [-0.5, -0.1, 0, 0.1]) {
        const { shift, toony } = studioVrm0ShadingFromVrm1(shift1, toony1);
        expect(shift).toBeGreaterThanOrEqual(-1);
        expect(shift).toBeLessThanOrEqual(1);
        expect(toony).toBeGreaterThanOrEqual(0);
        expect(toony).toBeLessThanOrEqual(1);
        // VRM 0.0 은 toony₁ ≥ 0.5 + 0.5·shift₀ 인 조합만 나타낼 수 있다. 그 밖은 가장 가까운 값으로 자른다.
        const exact = -shift1 - (1 - toony1);
        const representable = Math.abs(exact) <= 1 && toony1 >= 0.5 + 0.5 * exact;
        const a = 0.5 + 0.5 * shift;
        const readToony = toony + (1 - toony) * a;
        const readShift = -shift - (1 - readToony);
        if (representable) {
          expect(readToony, `${shift1}, ${toony1}`).toBeCloseTo(toony1, 9);
          expect(readShift, `${shift1}, ${toony1}`).toBeCloseTo(shift1, 9);
        }
      }
    }
  });

  it("maps the avatar's usage conditions and thumbnail onto VRM 0.0 meta", async () => {
    const validation = validateStudioVrmGenerateExportMeta({
      ...createStudioVrmGenerateExportMetaDraft({ avatarName: "하늘" }),
      authors: "하늘 작가",
    });
    if (!validation.ok) throw new Error("expected valid avatar info");
    const exportMeta = {
      ...validation.meta,
      authors: ["하늘 작가", "보조"],
      references: ["https://example.com/a"],
      contactInformation: "sky@example.com",
      avatarPermission: "everyone" as const,
      commercialUsage: "corporation" as const,
      allowExcessivelyViolentUsage: true,
      allowExcessivelySexualUsage: false,
      allowRedistribution: true,
      otherLicenseUrl: "https://example.com/terms",
    };
    const vrm1 = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({
      presetId: "pop-twin",
      exportMeta,
      thumbnail: { mimeType: "image/png", bytes: TINY_PNG },
    }));
    const json1 = readStudioVrmExportGlb(vrm1).json as Json;
    const json0 = readStudioVrmExportGlb(convertStudioVrmToVrm0(vrm1)).json as Json;
    const meta = json0.extensions.VRM.meta;
    expect(meta).toMatchObject({
      title: "하늘",
      author: "하늘 작가, 보조",
      contactInformation: "sky@example.com",
      reference: "https://example.com/a",
      allowedUserName: "Everyone",
      violentUssageName: "Allow",
      sexualUssageName: "Disallow",
      commercialUssageName: "Allow",
      licenseName: "Other",
      otherLicenseUrl: json1.extensions.VRMC_vrm.meta.licenseUrl,
      otherPermissionUrl: "https://example.com/terms",
    });
    expect(json0.textures[meta.texture].source).toBe(json1.extensions.VRMC_vrm.meta.thumbnailImage);
    const { vrm } = await loadVrm(convertStudioVrmToVrm0(vrm1));
    expect(vrm.meta).toMatchObject({ metaVersion: "0", title: "하늘", allowedUserName: "Everyone" });
  }, 60_000);

  it("writes 'no redistribution' when the avatar does not allow redistribution", () => {
    const json0 = readStudioVrmExportGlb(convertStudioVrmToVrm0(
      exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId: "pop-twin" })),
    )).json as Json;
    expect(json0.extensions.VRM.meta).toMatchObject({
      allowedUserName: "OnlyAuthor",
      commercialUssageName: "Disallow",
      licenseName: "Redistribution_Prohibited",
      otherLicenseUrl: "",
      texture: -1,
    });
  });

  it("refuses a file that is not VRM 1.0", () => {
    const glb = writeStudioVrmExportGlb({ json: { asset: { version: "2.0" } } });
    expect(() => convertStudioVrmToVrm0(glb)).toThrow(StudioVrmExportError);
  });

  it("names the download after the VRM 1.0 file", () => {
    expect(studioVrm0FileName("하늘.vrm")).toBe("하늘-vrm0.vrm");
    expect(studioVrm0FileName("avatar")).toBe("avatar-vrm0.vrm");
  });
});
