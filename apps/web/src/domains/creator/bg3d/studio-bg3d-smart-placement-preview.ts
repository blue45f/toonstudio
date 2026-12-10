import { Group, InstancedMesh, Line, Material, Mesh, Object3D, Points, Skeleton, SkinnedMesh, type Camera, type Matrix4 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { copyStudioBg3dBillboardRegistration, updateStudioBg3dBillboard } from "./studio-bg3d-billboard";
import { isStudioBg3dCaptureExcludedObject, registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";

export interface StudioBg3dSmartPlacementPreview {
  readonly root: Group;
  readonly facing: readonly Object3D[];
  dispose(): void;
}

/** React 정본 props와 별도로 소유하는 Three 표시 객체만 갱신한다. */
export function applyStudioBg3dSmartPlacementPreview(source: StudioBg3dSmartPlacementPreview, delta: Matrix4, camera: Camera): void {
  source.root.matrix.copy(delta); source.root.matrixAutoUpdate = false; source.root.updateWorldMatrix(true, true);
  for (const object of source.facing) updateStudioBg3dBillboard(object, camera);
}

/** 원본 메시·텍스처는 빌려 쓰고 임시 반투명 재질과 skeleton만 소유한다. */
export function createStudioBg3dSmartPlacementPreview(sources: readonly Object3D[], budget: { readonly maxNodes: number; readonly maxMaterials: number }): StudioBg3dSmartPlacementPreview {
  let nodeCount = 0;
  const sourceMaterials = new Set<Material>();
  for (const source of sources) source.traverse(node => {
    nodeCount += 1;
    if (node instanceof Mesh || node instanceof Line || node instanceof Points) for (const material of Array.isArray(node.material) ? node.material : [node.material]) sourceMaterials.add(material);
  });
  if (nodeCount > budget.maxNodes || sourceMaterials.size > budget.maxMaterials) throw new Error("선택한 객체의 미리보기 예산을 넘었어요. 선택 범위를 나누어 배치해 주세요.");
  const root = new Group(), materials = new Map<Material, Material>(), skeletons = new Set<Skeleton>(), instances = new Set<InstancedMesh>();
  const facing: Object3D[] = [], releases: (() => void)[] = [];
  registerStudioBg3dCaptureExcludedObject(root);
  const dispose = () => {
    for (const release of releases.splice(0).reverse()) release();
    for (const material of materials.values()) material.dispose(); materials.clear();
    for (const skeleton of skeletons) skeleton.dispose(); skeletons.clear();
    for (const instance of instances) instance.dispose(); instances.clear(); root.clear();
  };
  const ghostMaterial = (source: Material): Material => {
    const existing = materials.get(source); if (existing) return existing;
    const material = source.clone(); material.transparent = true; material.opacity *= 0.55; material.depthWrite = false;
    materials.set(source, material); return material;
  };
  const prepare = (source: Object3D, target: Object3D): void => {
    if (isStudioBg3dCaptureExcludedObject(source)) target.visible = false;
    const release = copyStudioBg3dBillboardRegistration(source, target); if (release) { releases.push(release); facing.push(target); }
    if (target instanceof Mesh || target instanceof Line || target instanceof Points) target.material = Array.isArray(target.material) ? target.material.map(ghostMaterial) : ghostMaterial(target.material);
    if (target instanceof SkinnedMesh) skeletons.add(target.skeleton);
    if (target instanceof InstancedMesh) instances.add(target);
    target.raycast = () => undefined;
    for (let i = 0; i < source.children.length; i++) {
      const child = target.children[i]; if (!child) throw new Error("미리보기 계층을 원본과 일치시키지 못했어요.");
      prepare(source.children[i], child);
    }
  };
  try {
    for (const source of sources) {
      source.updateWorldMatrix(true, true); const target = clone(source); prepare(source, target);
      target.matrix.copy(source.matrixWorld); target.matrixAutoUpdate = false; root.add(target);
    }
    return { root, facing, dispose };
  } catch (error) { dispose(); throw error; }
}
