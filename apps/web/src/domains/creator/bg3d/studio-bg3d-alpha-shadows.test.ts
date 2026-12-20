import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { installStudioBg3dAlphaShadows, isStudioBg3dAlphaShadowOwner } from "./studio-bg3d-alpha-shadows";
import { assertStudioBg3dThreeSixPassScene } from "./studio-bg3d-three-six-pass-capture";

function submitShadow(mesh: THREE.Mesh, target: THREE.Material, group: unknown, renderer?: { isWebGPURenderer: boolean }): void {
  const camera = new THREE.PerspectiveCamera();
  // GPU는 실행하지 않는다. 선언의 Group 대신 실제 Three가 전달하는 기하 그룹·null 경계를 호출한다.
  Reflect.apply(mesh.onBeforeShadow, mesh, [renderer, mesh, camera, camera, mesh.geometry, target, group]);
}

describe("투명 표면의 그림자 자원 소유권", () => {
  it("표시 재질은 유지하며 표준 투명 슬롯에만 전용 그림자 pass를 설치하고 정확히 한 번 정리한다", () => {
    const scene = new THREE.Scene(), map = new THREE.Texture(), material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, map, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), material); scene.add(mesh);
    const previous = mesh.onBeforeShadow, disposeSource = vi.spyOn(material, "dispose"), release = installStudioBg3dAlphaShadows(scene);
    const depth = mesh.customDepthMaterial, distance = mesh.customDistanceMaterial;
    if (!depth || !distance) throw new Error("투명 그림자 패스 없음");
    const depthDispose = vi.spyOn(depth, "dispose"), distanceDispose = vi.spyOn(distance, "dispose");
    expect(isStudioBg3dAlphaShadowOwner(mesh)).toBe(true); expect(() => assertStudioBg3dThreeSixPassScene(scene)).not.toThrow();
    expect(mesh.material).toBe(material); expect(material).toMatchObject({ transparent: true, alphaTest: 0, depthWrite: false });
    release(); release(); expect(depthDispose).toHaveBeenCalledOnce(); expect(distanceDispose).toHaveBeenCalledOnce();
    expect(disposeSource).not.toHaveBeenCalled(); expect(mesh.onBeforeShadow).toBe(previous); expect(mesh.customDepthMaterial).toBeUndefined();
    material.dispose(); map.dispose(); mesh.geometry.dispose();
  });
  it("단일 재질은 기하 그룹 유무와 관계없이 같은 알파·불투명도를 사용한다", () => {
    const material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), material), release = installStudioBg3dAlphaShadows(mesh);
    const depth = mesh.customDepthMaterial, distance = mesh.customDistanceMaterial;
    if (!depth || !distance) throw new Error("투명 그림자 패스 없음");
    try {
      for (const target of [depth, distance]) for (const group of [null, undefined, {}, { materialIndex: -1 }]) {
        submitShadow(mesh, target, group);
        expect(target.alphaTest).toBe(1 / 255); expect(target.opacity).toBe(0.4);
      }
      expect(material.alphaTest).toBe(0); expect(material.opacity).toBe(0.4);
    } finally { release(); material.dispose(); mesh.geometry.dispose(); }
  });
  it("배열 재질은 실제 geometry.groups가 지정한 표면의 알파만 사용하며 텍스처를 바꾸지 않는다", () => {
    const opaqueMap = new THREE.Texture(), blendMap = new THREE.Texture();
    const opaque = new THREE.MeshBasicMaterial({ map: opaqueMap, opacity: 0.8 });
    const blend = new THREE.MeshBasicMaterial({ map: blendMap, transparent: true, opacity: 0.4, alphaTest: 0.2 });
    const geometry = new THREE.PlaneGeometry(); geometry.clearGroups(); geometry.addGroup(0, 3, 0); geometry.addGroup(3, 3, 1);
    const mesh = new THREE.Mesh(geometry, [opaque, blend]), release = installStudioBg3dAlphaShadows(mesh);
    const depth = mesh.customDepthMaterial, distance = mesh.customDistanceMaterial;
    if (!(depth instanceof THREE.MeshDepthMaterial) || !(distance instanceof THREE.MeshDistanceMaterial)) throw new Error("투명 그림자 패스 없음");
    try {
      for (const target of [depth, distance]) for (const entry of [
        { group: geometry.groups[0], source: opaque, cutoff: 0, opacity: 1 },
        { group: geometry.groups[1], source: blend, cutoff: 0.2, opacity: 0.4 },
      ]) {
        if (!entry.group) throw new Error("실제 기하 재질 그룹 없음");
        // WebGLShadowMap이 먼저 해당 표면의 map을 그림자 pass에 연결한다.
        target.map = entry.source.map; submitShadow(mesh, target, entry.group);
        expect(target.map).toBe(entry.source.map); expect(target.alphaTest).toBe(entry.cutoff); expect(target.opacity).toBe(entry.opacity);
      }
      expect(mesh.material).toEqual([opaque, blend]); expect(opaque.opacity).toBe(0.8); expect(blend.alphaTest).toBe(0.2);
    } finally { release(); opaque.dispose(); blend.dispose(); opaqueMap.dispose(); blendMap.dispose(); geometry.dispose(); }
  });
  it("잘못된 배열 그룹을 0번 표면으로 대체하지 않고 이전 그림자 알파·텍스처를 보존한다", () => {
    const map = new THREE.Texture(), material = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, map });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), [material]), release = installStudioBg3dAlphaShadows(mesh);
    const depth = mesh.customDepthMaterial;
    if (!(depth instanceof THREE.MeshDepthMaterial)) throw new Error("투명 그림자 패스 없음");
    try {
      depth.map = map; depth.alphaTest = 0.3; depth.opacity = 0.6;
      for (const group of [null, undefined, {}, new THREE.Group(), { materialIndex: "0" }, { materialIndex: -1 },
        { materialIndex: 0.5 }, { materialIndex: NaN }, { materialIndex: Infinity }, { materialIndex: 1 }]) {
        expect(() => submitShadow(mesh, depth, group)).toThrow(/재질 그룹 인덱스/u);
        expect(depth.map).toBe(map); expect(depth.alphaTest).toBe(0.3); expect(depth.opacity).toBe(0.6);
      }
      expect(isStudioBg3dAlphaShadowOwner(mesh)).toBe(true); expect(material.alphaTest).toBe(0); expect(material.opacity).toBe(0.4);
    } finally { release(); material.dispose(); map.dispose(); mesh.geometry.dispose(); }
  });
  it("WebGPU가 조명마다 공유하는 그림자 재질은 건드리지 않고 WebGL의 전용 그림자는 따로 지킨다", () => {
    const surface = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, alphaTest: 0.2 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), surface);
    const previous = vi.fn();
    mesh.onBeforeShadow = previous;
    const shared = Object.assign(new THREE.Material(), { isNodeMaterial: true, isShadowPassMaterial: true });
    const dispose = vi.spyOn(shared, "dispose");
    const external = new THREE.MeshDepthMaterial();
    const renderer = { isWebGPURenderer: true };
    const release = installStudioBg3dAlphaShadows(mesh);
    try {
      submitShadow(mesh, shared, null, renderer);
      expect(previous).toHaveBeenCalledTimes(1);
      expect(shared.alphaTest).toBe(0);
      expect(shared.opacity).toBe(1);
      expect(isStudioBg3dAlphaShadowOwner(mesh)).toBe(true);
      expect(() => submitShadow(mesh, shared, null)).toThrow(/소유권/u);
      expect(() => submitShadow(mesh, external, null, renderer)).toThrow(/소유권/u);
      const depth = mesh.customDepthMaterial!;
      submitShadow(mesh, depth, null);
      expect(depth.alphaTest).toBe(surface.alphaTest);
      expect(depth.opacity).toBe(surface.opacity);
      mesh.customDepthMaterial = external;
      expect(() => submitShadow(mesh, shared, null, renderer)).toThrow(/소유권/u);
      release();
      expect(mesh.customDepthMaterial).toBe(external);
      expect(mesh.onBeforeShadow).toBe(previous);
      expect(dispose).not.toHaveBeenCalled();
    } finally {
      release();
      shared.dispose(); external.dispose(); surface.dispose(); mesh.geometry.dispose();
    }
  });
  it("사용자 그림자 재질을 덮지 않으며 뒤 슬롯 준비 실패 시 앞서 설치한 것까지 원복한다", () => {
    const root = new THREE.Group(), first = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ transparent: true }));
    const second = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ transparent: true }));
    const external = new THREE.MeshDepthMaterial(); second.customDepthMaterial = external; root.add(first, second);
    expect(() => installStudioBg3dAlphaShadows(root)).toThrow(/사용자 정의/);
    expect(first.customDepthMaterial).toBeUndefined(); expect(isStudioBg3dAlphaShadowOwner(first)).toBe(false); expect(second.customDepthMaterial).toBe(external);
    for (const mesh of [first, second]) { mesh.material.dispose(); mesh.geometry.dispose(); } external.dispose();
  });
});
