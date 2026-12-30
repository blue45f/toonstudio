import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { STUDIO_STAGE_TRIPO_SET_EXTRAS } from "./studio-stage-mcp-tripo-set-catalog-extra";
import { applyStudioBg3dRuntimeAssetQuality, applyStudioRuntimeTextureSampling } from "./studio-bg3d-runtime-asset-quality";

function texture(width = 8, height = 8): THREE.Texture {
  const result = new THREE.Texture();
  result.image = { width, height };
  return result;
}

function mesh(material: THREE.Material | THREE.Material[]): THREE.Mesh {
  return new THREE.Mesh(new THREE.BufferGeometry(), material);
}

function applyQuality(root: THREE.Object3D, qualityBudget = 1, maxAnisotropy = 8): void {
  applyStudioBg3dRuntimeAssetQuality(root, {
    castShadow: true,
    receiveShadow: true,
    qualityBudget,
    renderer: { getMaxAnisotropy: () => maxAnisotropy },
  });
}

describe("imported asset runtime quality", () => {
  it("늦게 붙은 표면과 전체 모델을 같은 한도로 처리하고 재업로드하지 않는다", () => {
    const map = texture();
    const model = mesh(new THREE.MeshBasicMaterial({ map }));
    const renderer = { getMaxAnisotropy: () => 32 };
    applyStudioRuntimeTextureSampling([map], renderer);
    expect(map.anisotropy).toBe(16);
    const version = map.version;
    applyStudioBg3dRuntimeAssetQuality(model, { renderer, castShadow: true, receiveShadow: true });
    expect(map.version).toBe(version);
    applyStudioRuntimeTextureSampling([map, map], renderer, 0.5);
    expect(map.anisotropy).toBe(8);
    expect(map.version).toBe(version + 1);
  });
  it("취조실의 지나치게 반짝이는 한 장의 재질만 고치고 원본 지도와 편집값은 유지한다", () => {
    const room = STUDIO_STAGE_TRIPO_SET_EXTRAS.find(item => item.id === "tripo-stage-police-interrogation");
    if (!room) throw new Error("취조실 검증 자료를 찾지 못했어요.");
    const map = texture(), normalMap = texture(), orm = texture();
    const original = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap: orm, metalnessMap: orm, metalness: 1 });
    const edited = original.clone();
    edited.metalness = 0.24;
    const other = original.clone();
    other.roughnessMap = texture();
    const group = mesh([original, edited, other]);
    const apply = (contentHash: string) => applyStudioBg3dRuntimeAssetQuality(group, {
      castShadow: true, receiveShadow: true, verifiedModel: { id: room.id, contentHash },
    });
    apply("sha256:" + "0".repeat(64));
    expect(original.metalness).toBe(1);
    expect(original.roughnessMap).toBe(orm);
    apply("sha256:" + room.sha256);
    expect(original.metalness).toBe(0.16);
    expect(original.roughness).toBe(0.72);
    expect(original.roughnessMap).toBeNull();
    expect(original.metalnessMap).toBe(orm);
    expect(original.map).toBe(map);
    expect(original.normalMap).toBe(normalMap);
    expect(edited.metalness).toBe(0.24);
    expect(edited.roughnessMap).toBe(orm);
    expect(other.metalness).toBe(1);
    original.roughness = 0.45;
    apply("sha256:" + room.sha256);
    expect(original.roughness).toBe(0.45);
  });

  it("배포 ID와 SHA가 모두 일치하는 세 모델의 손상된 normal/ORM만 복구한다", () => {
    const id = "ts-bg3d-hero-v2-kr_modern_office_suite-desktop";
    const contentHash = "sha256:93a8f17c88d3a8f16b2356a30f4f402de115f7bd811e61ef63f3e82f40439203";
    const source = texture();
    const surface = (name: string) => {
      const material = new THREE.MeshStandardMaterial({ map: source, normalMap: source, aoMap: source, roughnessMap: source, metalnessMap: source, metalness: 1, vertexColors: true });
      material.name = name;
      return material;
    };
    const run = (modelId: string, hash: string) => {
      const materials = ["01_Arch_Trim_Atlas", "02_Wood_Fabric_Atlas", "04_Glass_Emissive"].map(surface);
      applyStudioBg3dRuntimeAssetQuality(mesh(materials), { verifiedModel: { id: modelId, contentHash: hash }, castShadow: true, receiveShadow: true });
      return materials;
    };
    for (const [modelId, hash] of [
      [id, contentHash],
      ["ts-bg3d-hero-v2-kr_hospital_ward_corridor-desktop", "sha256:f8f93f67e62b52d89af2623fe884e736a2b1fd42fda845be2322a545864aab6b"],
      ["ts-bg3d-hero-v2-kr_seoul_subway_train_platform-desktop", "sha256:528fa4fe3b59dbb4614d2495696d7cf7bc0438b02c33b88c3784ac1c826a1f88"],
    ] as const) {
      const [architecture, furniture, glass] = run(modelId, hash);
      for (const fixed of [architecture, furniture]) {
        expect(fixed).toMatchObject({ map: source, vertexColors: true, normalMap: null, aoMap: null, metalnessMap: null, roughnessMap: null, metalness: 0, roughness: 1 });
      }
      expect(glass.normalMap).toBe(source);
    }
    for (const m of [...run("사용자-오피스", contentHash), ...run(id, "다른 파일")]) expect(m.normalMap).toBe(source);
  });

  it("preserves imported base, data, extension, HDR, and shader texture color spaces", () => {
    const baseColor = texture();
    baseColor.colorSpace = THREE.SRGBColorSpace;
    const normal = texture();
    normal.colorSpace = THREE.NoColorSpace;
    const specularColor = texture();
    specularColor.colorSpace = THREE.SRGBColorSpace;
    const environment = new THREE.DataTexture(
      new Float32Array(4 * 4 * 4), 4, 4, THREE.RGBAFormat, THREE.FloatType,
    );
    environment.colorSpace = THREE.LinearSRGBColorSpace;
    const shaderColor = texture();
    shaderColor.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshPhysicalMaterial({
      map: baseColor,
      normalMap: normal,
      specularColorMap: specularColor,
      envMap: environment,
    });
    const shader = new THREE.ShaderMaterial({ uniforms: { colorMap: { value: shaderColor } } });

    applyQuality(mesh([material, shader]));

    expect(baseColor.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(normal.colorSpace).toBe(THREE.NoColorSpace);
    expect(specularColor.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(environment.colorSpace).toBe(THREE.LinearSRGBColorSpace);
    expect(shaderColor.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(material.map).toBe(baseColor);
    expect(material.version).toBe(0);
    expect(shader.version).toBe(0);
  });

  it("keeps NPOT mipmaps and the authored sampler when the device quality budget is lower", () => {
    const map = texture(300, 150);
    map.generateMipmaps = true;
    map.minFilter = THREE.NearestMipmapLinearFilter;
    map.magFilter = THREE.NearestFilter;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.MirroredRepeatWrapping;
    const source = map.source;

    applyQuality(mesh(new THREE.MeshStandardMaterial({ map })), 0.5);

    expect(map.generateMipmaps).toBe(true);
    expect(map.minFilter).toBe(THREE.NearestMipmapLinearFilter);
    expect(map.magFilter).toBe(THREE.NearestFilter);
    expect(map.wrapS).toBe(THREE.RepeatWrapping);
    expect(map.wrapT).toBe(THREE.MirroredRepeatWrapping);
    expect(map.source).toBe(source);
    expect(map.anisotropy).toBe(4);
  });

  it("preserves authored compressed mip levels without requesting automatic mip generation", () => {
    const mipmaps = [
      { data: new Uint8Array(32), width: 8, height: 4 },
      { data: new Uint8Array(16), width: 4, height: 2 },
      { data: new Uint8Array(16), width: 2, height: 1 },
      { data: new Uint8Array(16), width: 1, height: 1 },
    ];
    const map = new THREE.CompressedTexture(mipmaps, 8, 4, THREE.RGBA_S3TC_DXT5_Format);
    map.colorSpace = THREE.SRGBColorSpace;
    map.generateMipmaps = false;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    const root = mesh(new THREE.MeshStandardMaterial({ map }));

    applyQuality(root);
    applyQuality(root, 0.5);

    expect(map.mipmaps).toBe(mipmaps);
    expect(map.generateMipmaps).toBe(false);
    expect(map.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(map.colorSpace).toBe(THREE.SRGBColorSpace);
  });

  it("preserves a deliberately unfiltered texture with no mipmaps", () => {
    const map = texture();
    map.generateMipmaps = false;
    map.minFilter = THREE.NearestFilter;
    map.magFilter = THREE.NearestFilter;

    applyQuality(mesh(new THREE.MeshBasicMaterial({ map })));

    expect(map.generateMipmaps).toBe(false);
    expect(map.minFilter).toBe(THREE.NearestFilter);
    expect(map.magFilter).toBe(THREE.NearestFilter);
  });

  it("caps anisotropy to the renderer and updates shared textures only once", () => {
    const map = texture();
    const material = new THREE.MeshStandardMaterial({ map, emissiveMap: map });
    const root = new THREE.Group();
    root.add(mesh(material), mesh(material));
    const initialVersion = map.version;

    applyQuality(root, 0.75, 4);

    expect(map.anisotropy).toBe(3);
    expect(map.version).toBe(initialVersion + 1);
    applyQuality(root, 0.75, 4);
    expect(map.version).toBe(initialVersion + 1);
    applyQuality(root, 1, 32);
    expect(map.anisotropy).toBe(16);
  });

  it.each([undefined, Number.NaN, Number.POSITIVE_INFINITY, 0])(
    "uses a conservative anisotropy limit for an unavailable device cap (%s)",
    (maximum) => {
      const map = texture();
      applyStudioBg3dRuntimeAssetQuality(mesh(new THREE.MeshStandardMaterial({ map })), {
        castShadow: false,
        receiveShadow: false,
        ...(maximum === undefined ? {} : { renderer: { getMaxAnisotropy: () => maximum } }),
      });

      expect(map.anisotropy).toBe(1);
    },
  );

  it.each([
    [true, false],
    [false, true],
    [true, true],
    [false, false],
  ])("applies shadow casting %s and receiving %s independently", (castShadow, receiveShadow) => {
    const root = mesh(new THREE.MeshStandardMaterial());

    applyStudioBg3dRuntimeAssetQuality(root, { castShadow, receiveShadow });

    expect(root.castShadow).toBe(castShadow);
    expect(root.receiveShadow).toBe(receiveShadow);
  });
});
