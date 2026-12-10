import { BoxGeometry, BufferAttribute, BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import { collectStudioBg3dMinimapSnapshot, moveStudioBg3dCameraOnMinimap, pointStudioBg3dCameraOnMinimap, turnStudioBg3dCameraOnMinimap, resolveStudioBg3dMinimapFrame } from "./studio-bg3d-minimap-geometry";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";

describe("실제 보이는 월드 경계 미니맵", () => {
  it("조상 숨김·실제 helper registry를 제외하고 업로드된 가짜 metadata는 경계를 숨기지 못한다", () => {
    const root = new Group(), geometry = new BoxGeometry(2, 4, 6), material = new MeshBasicMaterial();
    const visible = new Mesh(geometry, material); visible.position.set(5, 2, -3); visible.userData.studioBg3dCaptureExcluded = true;
    const hidden = new Group(); hidden.visible = false; hidden.add(new Mesh(geometry, material));
    const helper = new Mesh(geometry, material); registerStudioBg3dCaptureExcludedObject(helper); root.add(visible, hidden, helper);
    const map = collectStudioBg3dMinimapSnapshot(root);
    expect(map.footprints).toHaveLength(1); expect(map.footprints[0]?.min).toEqual([4, 0, -6]); expect(map.footprints[0]?.max).toEqual([6, 4, 0]);
    expect(hidden.visible).toBe(false); expect(helper.visible).toBe(true); geometry.dispose(); material.dispose();
  });

  it("인스턴스별 부모 변환과 갱신된 geometry buffer를 반영한다", () => {
    const root = new Group(); root.position.set(4, 0, 8); root.scale.set(2, 1, 3);
    const geometry = new BufferGeometry(); const position = new BufferAttribute(new Float32Array([-1, -2, -1, 1, 2, 1]), 3); geometry.setAttribute("position", position);
    const material = new MeshBasicMaterial(), mesh = new InstancedMesh(geometry, material, 2);
    mesh.setMatrixAt(0, new Matrix4().makeTranslation(1, 0, 0)); mesh.setMatrixAt(1, new Matrix4().makeTranslation(-2, 0, 0)); root.add(mesh);
    const map = collectStudioBg3dMinimapSnapshot(root);
    expect(map.footprints.map(item => item.min[0])).toEqual([4, -2]);
    expect(map.footprints[0]?.max).toEqual([8, 2, 11]);
    position.setXYZ(1, 2, 3, 1); position.needsUpdate = true;
    expect(collectStudioBg3dMinimapSnapshot(root).footprints[0]?.max).toEqual([10, 3, 11]); geometry.dispose(); material.dispose();
  });

  it("미니맵 이동은 높이·방향·평행 렌즈를 유지하고 안전 범위 밖 이동을 거부한다", () => {
    const view = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, projection: "orthographic" as const, orthographicHeight: 8, zoom: 2, lensShift: [0.1, -0.2] as const };
    const moved = moveStudioBg3dCameraOnMinimap(view, 30, -25);
    if (!moved) throw new Error("지도 이동 실패");
    expect(moved?.position).toEqual([30, view.position[1], -25]); expect(moved?.target[1]).toBe(view.target[1]);
    expect(moved?.position.map((value, i) => value - moved.target[i])).toEqual(view.position.map((value, i) => value - view.target[i]));
    expect(moved?.lensShift).toEqual(view.lensShift); expect(moved?.orthographicHeight).toBe(8); expect(moved?.zoom).toBe(2);
    expect(moveStudioBg3dCameraOnMinimap(view, Infinity, 0)).toBeNull(); expect(moveStudioBg3dCameraOnMinimap(view, 20_000, 0)).toBeNull();
    expect(resolveStudioBg3dMinimapFrame(null, view).span).toBeGreaterThanOrEqual(9.6);
  });

  it("인스턴스 예산을 넘어도 명시적으로 표시 개수를 제한한다", () => {
    const geometry = new BoxGeometry(), material = new MeshBasicMaterial(), mesh = new InstancedMesh(geometry, material, 513);
    const map = collectStudioBg3dMinimapSnapshot(mesh); expect(map.footprints).toHaveLength(512); expect(map.truncated).toBe(true);
    geometry.dispose(); material.dispose();
  });

  it("드래그는 클릭 위치·기울기·초점 거리를 유지하며 시선 방위각만 바꾼다", () => {
    const view = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, position: [4, 6, 8] as const, target: [4, 2, -2] as const, lensShift: [0.1, -0.2] as const };
    const aimed = pointStudioBg3dCameraOnMinimap(view, 14, 8);
    expect(aimed?.position).toEqual(view.position); expect(aimed?.target).toEqual([14, 2, 8]); expect(aimed?.lensShift).toEqual(view.lensShift);
    turnStudioBg3dCameraOnMinimap(view, Math.PI / 2)?.target.forEach((value, index) => expect(value).toBeCloseTo([14, 2, 8][index], 12));
    expect(pointStudioBg3dCameraOnMinimap(view, 4, 8)).toBeNull(); expect(pointStudioBg3dCameraOnMinimap(view, Infinity, 0)).toBeNull();
    expect(turnStudioBg3dCameraOnMinimap(view, NaN)).toBeNull();
    const vertical = { ...view, target: [4, 2, 8] as const };
    expect(turnStudioBg3dCameraOnMinimap(vertical, Math.PI)?.target).toEqual(vertical.target);
  });
});
