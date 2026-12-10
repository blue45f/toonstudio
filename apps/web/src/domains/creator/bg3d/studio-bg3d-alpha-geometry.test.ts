import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { beginStudioMToonGeometryScope } from "../mesh-materials/studio-mtoon-geometry-scope";
import { createStudioBg3dAlphaGeometryMaterial, studioBg3dGeometryAlphaCutoff } from "./studio-bg3d-alpha-geometry";
import { createStudioBg3dAlphaNodeGeometryMaterial } from "./studio-bg3d-alpha-node-geometry";

describe("투명 표면의 첫 가시 기하 패스", () => {
  it("표시용 BLEND 재질을 바꾸지 않고 map·alphaMap·opacity·cutoff·면·clip을 복제한다", () => {
    const map = new THREE.Texture(), alphaMap = new THREE.Texture();
    const source = new THREE.MeshStandardMaterial({ map, alphaMap, opacity: 0.5, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    source.clippingPlanes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 2)];
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), source), pass = createStudioBg3dAlphaGeometryMaterial(mesh, source, "depth");
    if (!(pass instanceof THREE.MeshDepthMaterial)) throw new Error("깊이 패스 없음");
    expect(pass).toMatchObject({ map, alphaMap, opacity: 0.5, alphaTest: 1 / 255, side: THREE.DoubleSide, depthWrite: true, transparent: false, blending: THREE.NoBlending });
    expect(pass.clippingPlanes).toEqual(source.clippingPlanes); expect(pass.clippingPlanes?.[0]).not.toBe(source.clippingPlanes[0]);
    const disposed = vi.spyOn(map, "dispose"); pass.dispose(); expect(disposed).not.toHaveBeenCalled();
    expect(source).toMatchObject({ opacity: 0.5, alphaTest: 0, transparent: true, depthWrite: false });
    source.dispose(); map.dispose(); alphaMap.dispose(); mesh.geometry.dispose();
  });
  it("OPAQUE 이미지 alpha는 무시하고 MASK cutoff와 wireframe·변위는 원본 기하 규칙으로 유지한다", () => {
    const map = new THREE.Texture(), source = new THREE.MeshStandardMaterial({ map, opacity: 0.5, wireframe: true, displacementMap: map, displacementScale: 2, displacementBias: -0.2 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), source);
    expect(studioBg3dGeometryAlphaCutoff(source)).toBe(0);
    const opaque = createStudioBg3dAlphaGeometryMaterial(mesh, source, "depth");
    expect(opaque).toMatchObject({ map: null, opacity: 1, alphaTest: 0, wireframe: true, displacementMap: map, displacementScale: 2, displacementBias: -0.2 });
    opaque?.dispose(); source.alphaTest = 0.5;
    const masked = createStudioBg3dAlphaGeometryMaterial(mesh, source, "normal");
    expect(masked).toMatchObject({ map, opacity: 0.5, alphaTest: 0.5, normalMap: null });
    masked?.dispose(); source.dispose(); map.dispose(); mesh.geometry.dispose();
  });
  it("장면 제출 직후 원본 재질을 복원하고 GPU 정리 시점에 임시 pass만 한 번 해제한다", () => {
    const scene = new THREE.Scene(), source = new THREE.MeshBasicMaterial({ transparent: true }), fallback = new THREE.MeshDepthMaterial();
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), source); scene.add(mesh);
    const scope = beginStudioMToonGeometryScope({ scene, backend: "webgl", fallbackMaterial: fallback,
      createBodyPass: () => { throw new Error("이 fixture는 표준 재질만 사용"); },
      createCoveragePass: (object, material) => createStudioBg3dAlphaGeometryMaterial(object, material, "depth") });
    const disposed = vi.fn<() => void>();
    scope.submit(() => { expect(mesh.material).toBeInstanceOf(THREE.MeshDepthMaterial); mesh.material.addEventListener("dispose", disposed); });
    expect(mesh.material).toBe(source); expect(scene.overrideMaterial).toBeNull(); expect(disposed).not.toHaveBeenCalled();
    scope.dispose(); scope.dispose(); expect(disposed).toHaveBeenCalledOnce();
    source.dispose(); fallback.dispose(); mesh.geometry.dispose();
  });
  it("WebGPU는 같은 coverage 입력과 RGBA depth 출력을 쓰고 정확한 cutoff 경계 픽셀도 남긴다", () => {
    const map = new THREE.Texture(), source = new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), source), pass = createStudioBg3dAlphaNodeGeometryMaterial(mesh, source);
    if (!pass) throw new Error("WebGPU 패스 없음");
    expect(pass).toMatchObject({ map, side: THREE.DoubleSide, depthWrite: true, transparent: false });
    expect(pass.alphaTest).toBeLessThan(0.5); expect(pass.alphaTest).toBeCloseTo(0.5, 6);
    expect(Reflect.get(pass, "outputNode")).toBeTruthy();
    pass.dispose(); source.dispose(); map.dispose(); mesh.geometry.dispose();
  });
  it("사용자 셰이더를 표준 재질로 가장하지 않고 불안정한 alphaHash도 거부한다", () => {
    const source = new THREE.MeshStandardMaterial(), mesh = new THREE.Mesh(new THREE.PlaneGeometry(), source);
    source.onBeforeCompile = () => undefined;
    expect(createStudioBg3dAlphaGeometryMaterial(mesh, source, "depth")).toBeNull();
    source.onBeforeCompile = THREE.Material.prototype.onBeforeCompile; source.alphaHash = true;
    expect(() => createStudioBg3dAlphaGeometryMaterial(mesh, source, "depth")).toThrow(/투명도/);
    source.dispose(); mesh.geometry.dispose();
  });
});
