import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioBg3dEmissiveMaterials } from "./studio-bg3d-emissive-materials";
import { StudioBg3dRenderEffectsError } from "./studio-bg3d-render-effects-registry";

afterEach(() => vi.restoreAllMocks());

function shaderFor(material: THREE.Material, key: keyof typeof THREE.ShaderLib) {
  const shader = { ...THREE.ShaderLib[key], uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib[key].uniforms) };
  Reflect.apply(material.onBeforeCompile, material, [shader, undefined]);
  return shader;
}

describe("발광 전용 런타임 재질", () => {
  it("실제 발광·알파 텍스처와 UV, 투명 가림, 양면·단면 설정을 복사하고 공유 원본을 보존한다", () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const map = new THREE.DataTexture(new Uint8Array([32, 64, 128, 127]), 1, 1);
    const emissiveMap = new THREE.Texture(), alphaMap = new THREE.Texture();
    emissiveMap.channel = 1; emissiveMap.offset.set(.25, .5); emissiveMap.repeat.set(2, 3); emissiveMap.rotation = .4;
    emissiveMap.matrixAutoUpdate = false; emissiveMap.updateMatrix();
    const source = new THREE.MeshPhysicalMaterial({ map, emissiveMap, alphaMap, emissive: "#ff8040", emissiveIntensity: 3,
      transparent: true, opacity: .35, alphaTest: .2, side: THREE.DoubleSide, depthWrite: false, clearcoat: .7 });
    source.clippingPlanes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), -.2)]; source.clipIntersection = true;
    source.polygonOffset = true; source.polygonOffsetFactor = -1; source.polygonOffsetUnits = -2;
    const first = new THREE.Mesh(new THREE.PlaneGeometry(), source), second = new THREE.Mesh(first.geometry, source);
    scene.add(first, second);
    const before = source.toJSON(), uv = emissiveMap.matrix.clone(), scope = createStudioBg3dEmissiveMaterials();
    const sourceDispose = vi.spyOn(source, "dispose"), textureDispose = vi.spyOn(emissiveMap, "dispose");
    const restore = scope.begin(scene, camera), mask = first.material;
    try {
      expect(mask).not.toBe(source); expect(second.material).toBe(mask);
      expect(mask).toMatchObject({ map, emissiveMap, alphaMap, transparent: true, opacity: .35, alphaTest: .2,
        side: THREE.DoubleSide, depthWrite: false, blending: THREE.NormalBlending, clipIntersection: true,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
      expect(mask.clippingPlanes).toEqual(source.clippingPlanes);
      expect(mask.emissive).toEqual(source.emissive); expect(mask.emissiveIntensity).toBe(3);
      expect(emissiveMap.matrix).toEqual(uv);
      const shader = shaderFor(mask, "physical");
      expect(shader.fragmentShader).toContain("outgoingLight = totalEmissiveRadiance;");
      expect(shader.fragmentShader).toContain("outgoingLight *= 1.0 - material.clearcoat * Fcc;");
      expect(shader.fragmentShader).toContain("#include <emissivemap_fragment>");
      expect(shader.fragmentShader).toContain("#include <alphamap_fragment>");
      expect(shader.fragmentShader).toContain("#include <alphatest_fragment>");
      expect(shader.fragmentShader).toContain("#include <clipping_planes_fragment>");
    } finally { restore(); scope.dispose(); }
    expect(first.material).toBe(source); expect(second.material).toBe(source);
    expect(source.toJSON()).toEqual(before); expect(sourceDispose).not.toHaveBeenCalled(); expect(textureDispose).not.toHaveBeenCalled();
    source.dispose(); first.geometry.dispose(); map.dispose(); emissiveMap.dispose(); alphaMap.dispose();
  });

  it("비발광 앞면을 숨기지 않고 검정·원래 alpha/depth로 남겨 뒤의 발광을 가린다", () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), scope = createStudioBg3dEmissiveMaterials();
    const source = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .6, depthWrite: false });
    const front = new THREE.Mesh(new THREE.PlaneGeometry(), source); scene.add(front);
    const restore = scope.begin(scene, camera);
    expect(front.visible).toBe(true); expect(front.material).toMatchObject({ transparent: true, opacity: .6, depthWrite: false });
    expect(shaderFor(front.material, "basic").fragmentShader).toContain("outgoingLight = vec3(0.0);");
    restore(); scope.dispose(); expect(front.material).toBe(source); source.dispose(); front.geometry.dispose();
  });

  it("같은 런타임 재질의 발광값과 map 교체를 다음 프레임에 갱신한다", () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), scope = createStudioBg3dEmissiveMaterials();
    const source = new THREE.MeshStandardMaterial({ emissiveIntensity: .4 });
    const object = new THREE.Mesh(new THREE.PlaneGeometry(), source); scene.add(object);
    const restore = scope.begin(scene, camera), first = object.material;
    restore(); source.emissiveIntensity = 2; source.emissive.set("#ff8800"); source.emissiveMap = new THREE.Texture();
    const secondRestore = scope.begin(scene, camera);
    expect(object.material).toBe(first); expect(object.material.emissiveIntensity).toBe(2);
    expect(object.material.emissiveMap).toBe(source.emissiveMap); expect(object.material.emissive).toEqual(source.emissive);
    secondRestore(); scope.dispose(); source.emissiveMap.dispose(); source.dispose(); object.geometry.dispose();
  });

  it("coplanar 면의 material 정렬 순서를 지키고 오래된 재질이 다시 보일 때 캐시 순서를 갱신한다", () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), scope = createStudioBg3dEmissiveMaterials();
    const early = new THREE.MeshBasicMaterial({ depthWrite: false }), late = new THREE.MeshStandardMaterial();
    const first = new THREE.Mesh(new THREE.PlaneGeometry(), late), second = new THREE.Mesh(first.geometry, early);
    scene.add(first, second); second.visible = false;
    const restoreFirst = scope.begin(scene, camera), initial = first.material;
    restoreFirst(); const disposeInitial = vi.spyOn(initial, "dispose");
    second.visible = true;
    const restoreSecond = scope.begin(scene, camera);
    expect(second.material.id).toBeLessThan(first.material.id); expect(first.material).not.toBe(initial);
    expect(disposeInitial).toHaveBeenCalledOnce(); expect(second.material.depthWrite).toBe(false);
    const retired = second.material, retire = vi.spyOn(retired, "dispose");
    restoreSecond(); second.visible = false;
    const restoreThird = scope.begin(scene, camera); expect(retire).toHaveBeenCalledOnce();
    restoreThird(); scope.dispose(); expect(first.material).toBe(late); expect(second.material).toBe(early);
    first.geometry.dispose(); early.dispose(); late.dispose();
  });

  it.each([
    [new THREE.MeshLambertMaterial(), "lambert"], [new THREE.MeshPhongMaterial(), "phong"],
    [new THREE.MeshToonMaterial(), "toon"], [new THREE.MeshStandardMaterial(), "standard"],
  ] as const)("%s의 표준 발광 셰이더를 유지한다", (source, shaderKey) => {
    const scene = new THREE.Scene(), scope = createStudioBg3dEmissiveMaterials();
    const object = new THREE.Mesh(new THREE.BoxGeometry(), source); scene.add(object);
    const restore = scope.begin(scene, new THREE.PerspectiveCamera());
    expect(shaderFor(object.material, shaderKey).fragmentShader).toContain("outgoingLight = totalEmissiveRadiance;");
    restore(); scope.dispose(); source.dispose(); object.geometry.dispose();
  });

  it.each([
    ["shader", () => new THREE.ShaderMaterial()],
    ["전송", () => new THREE.MeshPhysicalMaterial({ transmission: .5 })],
    ["가산 혼합", () => new THREE.MeshStandardMaterial({ blending: THREE.AdditiveBlending })],
    ["stencil", () => new THREE.MeshStandardMaterial({ stencilWrite: true })],
    ["사용자 셰이더", () => Object.assign(new THREE.MeshStandardMaterial(), { onBeforeCompile: () => undefined })],
    ["사용자 draw", () => Object.assign(new THREE.MeshStandardMaterial(), { onBeforeRender: () => undefined })],
    ["MToon", () => Object.assign(new THREE.MeshStandardMaterial(), { isMToonMaterial: true })],
  ] as const)("%s를 단순 재질로 바꿔 성공 처리하지 않고 이미 교체한 재질도 복원한다", (_label, create) => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), scope = createStudioBg3dEmissiveMaterials();
    const source = new THREE.MeshStandardMaterial(), unsupported = create();
    const object = new THREE.Mesh(new THREE.BoxGeometry(), [source, unsupported]); scene.add(object);
    const original = object.material;
    expect(() => scope.begin(scene, camera)).toThrow(StudioBg3dRenderEffectsError);
    expect(object.material).toBe(original); expect(object.visible).toBe(true);
    scope.dispose(); source.dispose(); unsupported.dispose(); object.geometry.dispose();
  });

  it("보이지 않거나 카메라 layer에서 제외된 사용자 재질은 렌더하지 않는다", () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), scope = createStudioBg3dEmissiveMaterials();
    const source = new THREE.ShaderMaterial({ visible: false }), geometry = new THREE.BoxGeometry();
    const hidden = new THREE.Mesh(geometry, source), masked = new THREE.Mesh(geometry, new THREE.ShaderMaterial());
    masked.layers.set(2); scene.add(hidden, masked);
    const restore = scope.begin(scene, camera);
    expect(hidden.material).toBe(source); expect(masked.layers.mask).toBe(4);
    restore(); scope.dispose(); source.dispose(); masked.material.dispose(); geometry.dispose();
  });

  it("장면 override와 사용자 object render 훅은 임시 재질 교체를 되돌리고 거절한다", () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), scope = createStudioBg3dEmissiveMaterials();
    const source = new THREE.MeshStandardMaterial(), mesh = new THREE.Mesh(new THREE.BoxGeometry(), source); scene.add(mesh);
    scene.overrideMaterial = new THREE.MeshBasicMaterial();
    expect(() => scope.begin(scene, camera)).toThrow(/사용자 정의/u); expect(mesh.material).toBe(source);
    scene.overrideMaterial.dispose(); scene.overrideMaterial = null;
    mesh.onAfterRender = () => undefined;
    expect(() => scope.begin(scene, camera)).toThrow(/사용자 정의/u); expect(mesh.material).toBe(source);
    scope.dispose(); source.dispose(); mesh.geometry.dispose();
  });
});
