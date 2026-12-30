import { createHash } from "node:crypto";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import { liftStudioImageTo3dGlb } from "../lift3d/studio-lift3d-pipeline";
import { discImage, encodeTestPng } from "../lift3d/studio-lift3d.test-fixture";
import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES, validateStudioBg3dGlb } from "./studio-bg3d-glb-validation";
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

  it.each([true, false])("원고 소품 GLB의 원화 모드만 노출 보정에서 제외한다 (unlit=%s)", async unlit => {
    const image = discImage(32);
    const result = liftStudioImageTo3dGlb(image, { subject: "prop", targetHeight: 0.37, resolution: 32 }, {
      name: "단추", unlit, texture: { mimeType: "image/png", bytes: encodeTestPng(image) },
    });
    if (!result.ok) throw new Error(result.detail);
    const { bytes } = result.value.glb;
    const verified = await validateStudioBg3dGlb(bytes, {
      declared: { byteSize: bytes.byteLength, mimeType: "model/gltf-binary", sha256: createHash("sha256").update(bytes).digest("hex") },
      cumulative: { usedBytes: 0, maximumBytes: 200 * 1024 * 1024 },
      profile: "desktop", budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
      digest: async input => createHash("sha256").update(input).digest("hex"),
    });
    if (!verified.ok) throw new Error(verified.code);
    // 브라우저의 PNG 디코딩만 대체한다. 재질, 텍스처 연결, 지오메트리는 실제 GLB에서 읽는다.
    const map = texture(32, 32);
    const loader = new GLTFLoader().register(() => ({ name: "ArtworkTexture", loadTexture: async () => map }));
    const { scene } = await loader.parseAsync(new Uint8Array(verified.verifiedBytes).buffer, "");
    const prop = scene.children[0];
    if (!(prop instanceof THREE.Mesh)) throw new Error("소품 메시가 없어요.");
    const material: unknown = prop.material;
    if (!(material instanceof THREE.MeshBasicMaterial || material instanceof THREE.MeshStandardMaterial)) {
      throw new Error("원화 또는 장면 조명 재질이 필요합니다.");
    }
    expect(material instanceof THREE.MeshBasicMaterial).toBe(unlit);
    const version = material.version;
    const verifiedModel = { id: "button", contentHash: verified.verifiedSha256, validatorMetrics: verified.metrics };
    for (const exposure of [0.5, 2]) {
      const renderer = { toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: exposure } as const;
      applyStudioBg3dRuntimeAssetQuality(scene, { verifiedModel, renderer, castShadow: true, receiveShadow: true });
      expect(renderer.toneMappingExposure).toBe(exposure);
      expect(material.toneMapped).toBe(!unlit);
      expect(material.version).toBe(version + Number(unlit));
      expect(material.map).toBe(map);
      expect(material.map?.colorSpace).toBe(THREE.SRGBColorSpace);
      expect(material.alphaTest).toBeGreaterThan(0);
      expect(scene.scale.toArray()).toEqual([1, 1, 1]);
    }
    prop.geometry.dispose();
    material.dispose();
    map.dispose();
  });

  it("외부 무조명 모델은 표식 누락·치수 불일치·애니메이션 어느 경우에도 건드리지 않는다", () => {
    const root = new THREE.Group();
    const map = texture();
    const material = new THREE.MeshBasicMaterial({ map, alphaTest: 0.34 });
    const geometry = new THREE.BoxGeometry(0.3, 0.4, 0.1).translate(0, 0.2, 0);
    root.add(new THREE.Mesh(geometry, material));
    const check = (animations: number) => {
      const version = material.version;
      applyStudioBg3dRuntimeAssetQuality(root, {
        castShadow: false, receiveShadow: false,
        verifiedModel: { id: "other", contentHash: "sha256:" + "0".repeat(64),
          validatorMetrics: { nodes: 1, meshes: 1, meshPrimitives: 1, materials: 1, animations, skins: 0 } },
      });
      expect(material.toneMapped).toBe(true);
      expect(material.version).toBe(version);
    };
    check(0);
    const marker = { version: 1, metricPolicy: "authored-metres", heightMetres: 0.5 };
    root.userData.toonstudioArtworkProp = marker;
    check(0);
    marker.heightMetres = 0.4;
    check(1);
    geometry.dispose();
    material.dispose();
    map.dispose();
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
