import { BufferGeometry, MeshBasicMaterial, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioMannequinRestPose, normalizeStudioMannequinPose } from "../studio-mannequin-poses";
import { resolveStudioMannequinPickedJoint, type StudioMannequinFigureMaterials } from "../studio-mannequin-scene-figure";
import { createStudioMannequinImportedSceneFigure } from "./studio-mannequin-imported-figure";
import { admitStudioMannequinImportedRig } from "./studio-mannequin-imported-rig-map";
import { importedRigControlFixture, importedRigSkinFixture, importedRigSkinVertex } from "./studio-mannequin-imported-rig-test-fixture";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });
function fixture(shoulders = true) {
  const skin = importedRigSkinFixture({ rest: "t", axes: true, shoulders }), canonical = importedRigControlFixture();
  const material = new MeshBasicMaterial(), geometry = new BufferGeometry();
  const materials: StudioMannequinFigureMaterials = {
    palette: () => { throw new Error("Imported material must be preserved"); },
    selected: material, handle: material, handleGeometry: geometry, outline: material, outlineVisible: () => false,
  };
  let disposed = false;
  const disposeAsset = vi.fn(() => { if (!disposed) { disposed = true; skin.dispose(); } });
  cleanups.push(() => { if (!disposed) skin.dispose(); material.dispose(); geometry.dispose(); });
  return { skin, canonical, materials, disposeAsset };
}

describe("실제 모델을 소유하며 기존 SceneFigure와 연결하는 포저 adapter", () => {
  it("실제 skinned mesh·제어 관절·IK 핸들을 반환하고 pose와 인물 배치가 모두 실제 skin에 반영된다", () => {
    const f = fixture();
    const figure = createStudioMannequinImportedSceneFigure({ id: "lead", rig: admitStudioMannequinImportedRig(f.skin.root, f.skin.mapping),
      spec: f.canonical.spec, pose: createStudioMannequinRestPose(), materials: f.materials, disposeAsset: f.disposeAsset });
    cleanups.push(figure.dispose);
    expect(figure.bodyMeshes()).toContain(f.skin.mesh);
    expect(figure.effectorHandles()).toHaveLength(4);
    expect(figure.spec().primitives).toEqual([]);
    const controlHand = figure.joints().get("leftHand"); if (!controlHand) throw new Error("Missing hand controller");
    expect(importedRigSkinVertex(f.skin.mesh).distanceTo(controlHand.getWorldPosition(new Vector3()))).toBeLessThan(1e-5);
    const originalMaterial = f.skin.mesh.material, before = importedRigSkinVertex(f.skin.mesh, 1);
    const pose = normalizeStudioMannequinPose({ joints: { leftUpperArm: [0, 0, 0.7], leftLowerArm: [-0.4, 0, 0], leftHand: [0.2, 0.2, -0.1] }, pelvisOffset: [0.1, 0, 0] });
    figure.applyPose(pose); figure.refreshMaterials(); figure.refreshOutlines();
    expect(figure.readPose()).toEqual(pose);
    expect(importedRigSkinVertex(f.skin.mesh).distanceTo(controlHand.getWorldPosition(new Vector3()))).toBeLessThan(1e-5);
    expect(importedRigSkinVertex(f.skin.mesh, 1).distanceTo(before)).toBeGreaterThan(0.05);
    expect(f.skin.mesh.material).toBe(originalMaterial);
    const localBefore = importedRigSkinVertex(f.skin.mesh, 1);
    figure.setPlacement([1, 0.25, -2], 0.4); figure.root.updateMatrixWorld(true);
    const expected = localBefore.applyMatrix4(figure.root.matrixWorld);
    expect(importedRigSkinVertex(f.skin.mesh, 1).distanceTo(expected)).toBeLessThan(1e-6);
  });

  it("등록한 실제 skin의 body picking이 파일 userData보다 우선한다", () => {
    const f = fixture();
    const figure = createStudioMannequinImportedSceneFigure({ id: "partner", rig: admitStudioMannequinImportedRig(f.skin.root, f.skin.mapping),
      spec: f.canonical.spec, pose: createStudioMannequinRestPose(), materials: f.materials, disposeAsset: f.disposeAsset });
    cleanups.push(figure.dispose);
    expect(f.skin.mesh.userData.studioMannequinFigureId).toBe("partner");
    expect(resolveStudioMannequinPickedJoint({ distance: 1, point: new Vector3(), object: f.skin.mesh,
      face: { a: 0, b: 1, c: 2, normal: new Vector3(0, 0, 1), materialIndex: 0 }, barycoord: new Vector3(0.2, 0.3, 0.5) })).toBe("leftHand");
  });

  it("파일의 비영점 루트 변환을 중복 적용하지 않고 실제 skin과 제어 관절을 같은 좌표에 둔다", () => {
    const f = fixture(); f.skin.root.position.set(2, 0.5, -1); f.skin.root.rotation.y = 0.65; f.skin.root.scale.setScalar(1.4);
    const figure = createStudioMannequinImportedSceneFigure({ id: "lead", rig: admitStudioMannequinImportedRig(f.skin.root, f.skin.mapping),
      spec: f.canonical.spec, pose: createStudioMannequinRestPose(), materials: f.materials, disposeAsset: f.disposeAsset });
    cleanups.push(figure.dispose);
    const control = figure.joints().get("leftHand"); if (!control) throw new Error("Missing control hand");
    expect(importedRigSkinVertex(f.skin.mesh).distanceTo(control.getWorldPosition(new Vector3()))).toBeLessThan(1e-5);
    figure.applyPose(normalizeStudioMannequinPose({ joints: { leftUpperArm: [0, 0, 0.8], leftLowerArm: [-0.4, 0, 0] } }));
    expect(importedRigSkinVertex(f.skin.mesh).distanceTo(control.getWorldPosition(new Vector3()))).toBeLessThan(1e-5);
  });

  it("지원하지 않는 관절·체형 변경이 현재 skin이나 기존 pose를 바꾸지 않는다", () => {
    const f = fixture(false), initial = createStudioMannequinRestPose();
    const figure = createStudioMannequinImportedSceneFigure({ id: "lead", rig: admitStudioMannequinImportedRig(f.skin.root, f.skin.mapping),
      spec: f.canonical.spec, pose: initial, materials: f.materials, disposeAsset: f.disposeAsset });
    cleanups.push(figure.dispose);
    const before = importedRigSkinVertex(f.skin.mesh, 1);
    expect(() => figure.applyPose(normalizeStudioMannequinPose({ joints: { leftShoulder: [0, 0, 0.3] } })))
      .toThrowError(/unsupported-joint/u);
    expect(figure.readPose()).toEqual(initial);
    expect(importedRigSkinVertex(f.skin.mesh, 1).distanceTo(before)).toBeLessThan(1e-7);
    expect(() => figure.setPlacement([NaN, 0, 0], 0)).toThrowError(/unsupported-transform/u);
    expect(figure.root.position.toArray()).toEqual([0, 0, 0]);
    expect(() => figure.applyPose(initial)).not.toThrow();
    expect(() => figure.rebuild({ ...f.canonical.spec, params: { ...f.canonical.spec.params, armLength: f.canonical.spec.params.armLength + 0.1 } }, initial))
      .toThrowError(/body proportions/u);
    expect(importedRigSkinVertex(f.skin.mesh, 1).distanceTo(before)).toBeLessThan(1e-7);
  });

  it("소유한 모델은 한 번만 해제하며 공유 핸들 자원은 해제하지 않는다", () => {
    const f = fixture(), geometryDispose = vi.spyOn(f.materials.handleGeometry, "dispose"), materialDispose = vi.spyOn(f.materials.handle, "dispose");
    const figure = createStudioMannequinImportedSceneFigure({ id: "lead", rig: admitStudioMannequinImportedRig(f.skin.root, f.skin.mapping),
      spec: f.canonical.spec, pose: createStudioMannequinRestPose(), materials: f.materials, disposeAsset: f.disposeAsset });
    figure.dispose(); figure.dispose();
    expect(f.disposeAsset).toHaveBeenCalledTimes(1);
    expect(geometryDispose).not.toHaveBeenCalled(); expect(materialDispose).not.toHaveBeenCalled();
  });

  it("후보 보정 실패는 호출자의 소유권을 넘겨받지 않고 원래 bind pose를 복원한다", () => {
    const f = fixture(false), before = importedRigSkinVertex(f.skin.mesh, 1);
    f.skin.mesh.userData.studioMannequinFigureId = "foreign"; f.skin.mesh.userData.studioMannequinJointId = "untrusted";
    const metadata = { ...f.skin.mesh.userData };
    expect(() => createStudioMannequinImportedSceneFigure({ id: "lead", rig: admitStudioMannequinImportedRig(f.skin.root, f.skin.mapping),
      spec: f.canonical.spec, pose: normalizeStudioMannequinPose({ joints: { leftShoulder: [0, 0, 0.3] } }),
      materials: f.materials, disposeAsset: f.disposeAsset })).toThrowError(/unsupported-joint/u);
    expect(f.disposeAsset).not.toHaveBeenCalled(); expect(f.skin.root.parent).toBeNull();
    expect(importedRigSkinVertex(f.skin.mesh, 1).distanceTo(before)).toBeLessThan(1e-6);
    expect(f.skin.mesh.userData).toEqual(metadata);
  });
});
