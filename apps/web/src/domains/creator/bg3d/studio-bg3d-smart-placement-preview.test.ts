import { BoxGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Texture, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { registerStudioBg3dBillboard, updateStudioBg3dBillboard } from "./studio-bg3d-billboard";
import { registerStudioBg3dCaptureExcludedObject, isStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { applyStudioBg3dSmartPlacementPreview, createStudioBg3dSmartPlacementPreview } from "./studio-bg3d-smart-placement-preview";

describe("정본과 분리된 실제 지오메트리 배치 미리보기", () => {
  it("원본의 월드 계층과 텍스처는 빌려 쓰고 임시 재질만 정확히 한 번 폐기한다", () => {
    const geometry = new BoxGeometry(), texture = new Texture(), material = new MeshBasicMaterial({ map: texture }), source = new Group(), parent = new Group();
    source.add(new Mesh(geometry, material)); source.position.set(1, 2, 3); parent.position.set(10, 0, 0); parent.add(source); parent.updateWorldMatrix(true, true);
    const helper = new Mesh(geometry, material); registerStudioBg3dCaptureExcludedObject(helper); source.add(helper);
    const disposeGeometry = vi.spyOn(geometry, "dispose"), disposeTexture = vi.spyOn(texture, "dispose"), disposeMaterial = vi.spyOn(material, "dispose");
    const preview = createStudioBg3dSmartPlacementPreview([source], { maxNodes: 10, maxMaterials: 2 });
    const cloned = preview.root.children[0], mesh = cloned?.children[0], clonedHelper = cloned?.children[1];
    if (!cloned || !(mesh instanceof Mesh) || !(mesh.material instanceof MeshBasicMaterial)) throw new Error("실제 메시 preview 누락");
    expect(cloned.matrix).toEqual(source.matrixWorld); expect(mesh.geometry).toBe(geometry); expect(mesh.material.map).toBe(texture);
    expect(mesh.material).not.toBe(material); expect(mesh.material.opacity).toBeCloseTo(0.55); expect(material.opacity).toBe(1);
    expect(clonedHelper?.visible).toBe(false); expect(isStudioBg3dCaptureExcludedObject(preview.root)).toBe(true);
    const disposeGhost = vi.spyOn(mesh.material, "dispose"); preview.dispose(); preview.dispose();
    expect(disposeGhost).toHaveBeenCalledOnce(); expect(disposeGeometry).not.toHaveBeenCalled(); expect(disposeTexture).not.toHaveBeenCalled(); expect(disposeMaterial).not.toHaveBeenCalled();
    expect(source.children).toHaveLength(2); geometry.dispose(); texture.dispose(); material.dispose();
  });

  it("카메라 방향 child 등록만 복제하고 원본 canonical transform과 현재 표시를 건드리지 않는다", () => {
    const source = new Group(), facing = new Group(), geometry = new BoxGeometry(), material = new MeshBasicMaterial();
    facing.add(new Mesh(geometry, material)); source.add(facing); source.position.set(2, 0, 1); source.updateWorldMatrix(true, true);
    const release = registerStudioBg3dBillboard(facing, "upright", new Vector3(0, -0.5, 0));
    const camera = new PerspectiveCamera(); camera.position.set(5, 4, 8); camera.lookAt(0, 0, 0); camera.updateMatrixWorld(true); updateStudioBg3dBillboard(facing, camera);
    const canonical = source.matrix.clone(), displayed = facing.matrix.clone();
    const preview = createStudioBg3dSmartPlacementPreview([source], { maxNodes: 10, maxMaterials: 2 });
    expect(preview.facing).toHaveLength(1);
    camera.position.set(-8, 4, 2); camera.updateMatrixWorld(true); applyStudioBg3dSmartPlacementPreview(preview, new Matrix4().makeTranslation(4, 0, 2), camera);
    expect(preview.facing[0]?.matrix.equals(displayed)).toBe(false); expect(source.matrix).toEqual(canonical); expect(facing.matrix).toEqual(displayed);
    preview.dispose(); expect(facing.matrix).toEqual(displayed); release(); geometry.dispose(); material.dispose();
  });
});
