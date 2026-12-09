import { Matrix4, Mesh, SkinnedMesh, Vector3, type Group, type Object3D } from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createHumanoidFbxFixture, HUMANOID_FIXTURE_JOINTS } from "../../../../../../e2e/helpers/studio-imported-humanoid-fixtures";
import { removeStudioBg3dFbxRuntimeTransformMetadata } from "./studio-bg3d-fbx-runtime-metadata";
import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES, type StudioBg3dGlbValidationBudget } from "./studio-bg3d-glb-validation";
import { StudioBg3dModelImportError } from "./studio-bg3d-model-import-shared";
import { assertStudioBg3dPreExportBudgets } from "./studio-bg3d-pre-export-budget";

const roots: Group[] = [];
const profiles = [DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES.mobile, DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES.desktop];

afterEach(() => {
  for (const root of roots.splice(0)) root.traverse(node => {
    if (node instanceof Mesh) {
      node.geometry.dispose();
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) material.dispose();
    }
    if (node instanceof SkinnedMesh) node.skeleton.dispose();
  });
});

function parsedFixture(): Group {
  const bytes = createHumanoidFbxFixture(), buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  const root = new FBXLoader().parse(buffer, "");
  roots.push(root);
  updateSkin(root);
  return root;
}

function updateSkin(root: Object3D): void {
  root.updateMatrixWorld(true);
  root.traverse(node => { if (node instanceof SkinnedMesh) node.skeleton.update(); });
}

function skinMesh(root: Object3D): SkinnedMesh {
  const meshes: SkinnedMesh[] = [];
  root.traverse(node => { if (node instanceof SkinnedMesh) meshes.push(node); });
  expect(meshes).toHaveLength(1);
  const mesh = meshes[0];
  if (!mesh) throw new Error("실제 스킨 fixture가 없습니다.");
  return mesh;
}

function transformFacts(node: Object3D) {
  return { id: node.uuid, parent: node.parent?.uuid ?? null, position: node.position.toArray(),
    quaternion: node.quaternion.toArray(), scale: node.scale.toArray(), matrix: node.matrix.toArray(),
    world: node.matrixWorld.toArray(), visible: node.visible };
}

function geometryFacts(mesh: Mesh) {
  return { id: mesh.uuid, geometry: mesh.geometry.uuid,
    attributes: Object.keys(mesh.geometry.attributes).sort().map(name => {
      const attribute = mesh.geometry.getAttribute(name);
      return { name, itemSize: attribute.itemSize, normalized: attribute.normalized,
        values: Array.from({ length: attribute.count }, (_, vertex) =>
          Array.from({ length: attribute.itemSize }, (_, component) => attribute.getComponent(vertex, component))) };
    }),
    index: mesh.geometry.index ? Array.from(mesh.geometry.index.array) : null };
}

function skeletonFacts(mesh: SkinnedMesh) {
  const matrices = mesh.skeleton.boneMatrices;
  if (!matrices) throw new Error("실제 스킨의 뼈 행렬이 아직 준비되지 않았습니다.");
  return { id: mesh.uuid, bones: mesh.skeleton.bones.map(bone => bone.uuid),
    inverses: mesh.skeleton.boneInverses.map(matrix => matrix.toArray()), matrices: Array.from(matrices),
    bind: mesh.bindMatrix.toArray(), inverseBind: mesh.bindMatrixInverse.toArray(), bindMode: mesh.bindMode };
}

function modelFacts(root: Object3D) {
  const transforms: ReturnType<typeof transformFacts>[] = [], geometries: ReturnType<typeof geometryFacts>[] = [];
  const skeletons: ReturnType<typeof skeletonFacts>[] = [];
  root.traverse(node => {
    transforms.push(transformFacts(node));
    if (node instanceof Mesh) geometries.push(geometryFacts(node));
    if (node instanceof SkinnedMesh) skeletons.push(skeletonFacts(node));
  });
  return { transforms, geometries, skeletons };
}

function actualSkinMotion(root: Object3D, mesh: SkinnedMesh) {
  const arm = mesh.skeleton.bones.find(bone => bone.name === "leftUpperArm");
  if (!arm) throw new Error("실제 팔 관절이 없습니다.");
  const positions = mesh.geometry.getAttribute("position");
  const sample = () => Array.from({ length: positions.count }, (_, index) =>
    mesh.applyBoneTransform(index, new Vector3().fromBufferAttribute(positions, index)).applyMatrix4(mesh.matrixWorld));
  const rest = sample(), rotation = arm.quaternion.clone();
  try {
    arm.rotation.z += 0.6;
    updateSkin(root);
    const posed = sample();
    let displacement = 0;
    for (const [index, point] of rest.entries()) {
      const moved = posed[index];
      if (!moved) throw new Error("실제 스킨 정점이 없어졌습니다.");
      displacement = Math.max(displacement, point.distanceTo(moved));
    }
    expect(displacement).toBeGreaterThan(0.1);
    return { rest: rest.map(point => point.toArray()), posed: posed.map(point => point.toArray()), displacement };
  } finally {
    arm.quaternion.copy(rotation);
    updateSkin(root);
  }
}

function budgetFailure(root: Group, budget: StudioBg3dGlbValidationBudget): StudioBg3dModelImportError {
  try {
    assertStudioBg3dPreExportBudgets({ root, animations: root.animations }, undefined, budget);
  } catch (cause) {
    expect(cause).toBeInstanceOf(StudioBg3dModelImportError);
    if (!(cause instanceof StudioBg3dModelImportError)) throw cause;
    return cause;
  }
  throw new Error("잘못된 metadata가 정본 예산 검사를 통과했습니다.");
}

function runtimeSlot(root: Group) {
  const node = root.getObjectByName("leftUpperArm");
  if (!node) throw new Error("fixture의 팔 관절이 없습니다.");
  const descriptor = Object.getOwnPropertyDescriptor(node.userData, "transformData");
  const transform: unknown = descriptor && "value" in descriptor ? descriptor.value : undefined;
  if (typeof transform !== "object" || transform === null) throw new Error("실제 FBX 변환 metadata가 없습니다.");
  return { node, transform };
}

describe("실제 FBX 로더의 임시 변환 metadata 정리", () => {
  it("변환·형상·19개 뼈의 실제 스킨 운동을 보존하고 두 장치의 정본 예산 검사를 통과시킨다", () => {
    const root = parsedFixture(), mesh = skinMesh(root);
    expect(mesh.skeleton.bones.map(bone => bone.name).sort()).toEqual(HUMANOID_FIXTURE_JOINTS.map(joint => joint.name).sort());
    const indices = mesh.geometry.getAttribute("skinIndex"), weights = mesh.geometry.getAttribute("skinWeight");
    const influenced = new Set<number>();
    for (let vertex = 0; vertex < indices.count; vertex += 1) {
      for (let component = 0; component < 4; component += 1) {
        if (weights.getComponent(vertex, component) > 0) influenced.add(indices.getComponent(vertex, component));
      }
    }
    expect(influenced.size).toBe(19);
    root.userData.fixtureNote = { author: "ToonStudio", externalAssets: false };
    const motion = actualSkinMotion(root, mesh), before = modelFacts(root);
    for (const budget of profiles) expect(budgetFailure(root, budget).code).toBe("parse-failed");

    expect(removeStudioBg3dFbxRuntimeTransformMetadata(root)).toBe(HUMANOID_FIXTURE_JOINTS.length + 1);

    expect(root.userData.fixtureNote).toEqual({ author: "ToonStudio", externalAssets: false });
    expect(modelFacts(root)).toEqual(before);
    expect(actualSkinMotion(root, mesh)).toEqual(motion);
    for (const budget of profiles) expect(() =>
      assertStudioBg3dPreExportBudgets({ root, animations: root.animations }, undefined, budget)).not.toThrow();
    expect(removeStudioBg3dFbxRuntimeTransformMetadata(root)).toBe(0);
  });

  it("알 수 없는 필드·가짜 부모 행렬·접근자가 붙은 transformData는 지우지 않는다", () => {
    for (const variant of ["unknown", "forged-parent", "accessor"]) {
      const root = parsedFixture(), { node, transform } = runtimeSlot(root), getter = vi.fn(() => "XYZ");
      if (variant === "unknown") Object.defineProperty(transform, "customField", { value: 1, enumerable: true });
      if (variant === "forged-parent") Object.defineProperty(transform, "parentMatrix", { value: new Matrix4(), enumerable: true });
      if (variant === "accessor") Object.defineProperty(transform, "eulerOrder", { get: getter, enumerable: true });

      expect(removeStudioBg3dFbxRuntimeTransformMetadata(root)).toBe(HUMANOID_FIXTURE_JOINTS.length);

      expect(Object.getOwnPropertyDescriptor(node.userData, "transformData")?.value).toBe(transform);
      for (const budget of profiles) expect(budgetFailure(root, budget).code).toBe("parse-failed");
      expect(getter).not.toHaveBeenCalled();
    }
  });

  it("다른 userData의 비 JSON 객체와 접근자는 그대로 거절하며 getter를 호출하지 않는다", () => {
    for (const accessor of [false, true]) {
      const root = parsedFixture(), getter = vi.fn(() => "untrusted");
      removeStudioBg3dFbxRuntimeTransformMetadata(root);
      if (accessor) Object.defineProperty(root.userData, "externalMetadata", { get: getter, enumerable: true });
      else root.userData.externalMetadata = new Matrix4();
      const descriptor = Object.getOwnPropertyDescriptor(root.userData, "externalMetadata");

      expect(removeStudioBg3dFbxRuntimeTransformMetadata(root)).toBe(0);

      expect(Object.getOwnPropertyDescriptor(root.userData, "externalMetadata")).toEqual(descriptor);
      for (const budget of profiles) expect(budgetFailure(root, budget).code).toBe("parse-failed");
      expect(getter).not.toHaveBeenCalled();
    }
  });

  it("다른 일반 metadata가 바이트 예산을 넘으면 정리 후에도 거절한다", () => {
    const root = parsedFixture(), maxModelBytes = 1024 * 1024;
    const budget: StudioBg3dGlbValidationBudget = { ...DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES.mobile,
      complexity: { ...DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES.mobile.complexity, maxModelBytes } };
    removeStudioBg3dFbxRuntimeTransformMetadata(root);
    expect(() => assertStudioBg3dPreExportBudgets({ root, animations: root.animations }, undefined, budget)).not.toThrow();
    const caption = "x".repeat(maxModelBytes + 1);
    root.userData.caption = caption;

    expect(removeStudioBg3dFbxRuntimeTransformMetadata(root)).toBe(0);

    expect(root.userData.caption).toBe(caption);
    expect(budgetFailure(root, budget).code).toBe("model-byte-budget-exceeded");
  });
});
