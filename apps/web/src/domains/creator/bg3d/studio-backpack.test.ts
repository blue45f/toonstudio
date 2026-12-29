import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRMUtils } from "@pixiv/three-vrm";
import { Box3, Mesh, MeshBasicMaterial, Raycaster, Vector3, type Object3D } from "three";
import { afterAll, describe, expect, it, vi } from "vitest";

import { createStudioVrmBackpackStraps } from "../vrm/studio-vrm-backpack-straps";
import { loadBundledCharacter } from "../vrm/studio-vrm-bundled-character.test-fixture";
import { measureVrmPropRigMetrics, resolvePropAttachment } from "../vrm/studio-vrm-prop-rig";
import { createPropInstance, propDefById } from "../vrm/studio-vrm-props";
import { buildStudioVrmSkinnedGarment, disposeStudioVrmSkinnedGarment } from "../vrm/studio-vrm-skinned-garment";
import { createStudioVrmSmartPropPose } from "../vrm/studio-vrm-smart-prop-pose";
import { buildGarmentParts } from "../vrm/studio-vrm-wardrobe";
import { measureStudioVrmWardrobeMetrics } from "../vrm/StudioVrmWardrobePropsProjection";
import { createStudioBg3dGltfLoader } from "./studio-bg3d-gltf-loader";
import { prepareCatalogPropSurface } from "./studio-catalog-prop-loader";
import { STUDIO_BACKPACK } from "./studio-catalog-prop-surface";

const { assetUrl, sha256, byteLength } = STUDIO_BACKPACK;
const bytes = readFileSync(join(import.meta.dirname, "../../../../public", assetUrl));
const digest = () => createHash("sha256").update(bytes).digest("hex");
const verifiedSha256 = "sha256:" + digest();

async function parse(options: Parameters<typeof createStudioBg3dGltfLoader>[0]) {
  const loader = await createStudioBg3dGltfLoader(options);
  return (await loader.parseAsync(Uint8Array.from(bytes).buffer, "")).scene;
}

function part(root: Object3D, name: string) {
  const node = root.getObjectByName("Backpack_" + name);
  if (!(node instanceof Mesh)) throw new Error("백팩 부품 누락 " + name);
  return node;
}

function depths(mesh: Mesh, x: number, y: number) {
  const ray = new Raycaster(new Vector3(x / 1000, y / 1000, -1), new Vector3(0, 0, 1));
  return ray.intersectObject(mesh, false).map(hit => hit.point.z * 1000);
}

afterAll(() => { vi.unstubAllGlobals(); });

describe("일상 학생 백팩", () => {
  it.each(["webgl", "webgpu"] as const)("%s에서 양쪽 패드가 한 가닥으로 조절구를 통과하고 가방 위아래에 연결된다", async materialBackend => {
    expect(bytes.byteLength).toBe(byteLength);
    expect(digest()).toBe(sha256);
    const original = await parse({ materialBackend });
    const root = await parse({ materialBackend, verifiedSha256 });
    const strap = part(root, "LeftShoulderStrap"), shell = part(root, "MainShell"), metal = part(root, "MainZipper");
    const before = new Box3().setFromObject(original, true), after = new Box3().setFromObject(root, true);
    expect(after.min.distanceTo(before.min)).toBeLessThan(0.00001);
    expect(after.max.distanceTo(before.max)).toBeLessThan(0.00001);
    expect(strap.geometry.index?.count).toBe(part(original, "LeftShoulderStrap").geometry.index?.count);
    expect(new Box3().setFromObject(strap, true).max.y).toBeCloseTo(0.1509, 5);
    for (const side of [-1, 1]) {
      // 원본은 패드와 끈 윗부분이 123mm 떨어져 같은 광선이 두 조각을 지난다.
      for (const y of [95, 25]) {
        const pad = depths(strap, side * 92, y);
        expect(pad).toHaveLength(2);
        expect(pad[1] - pad[0]).toBeGreaterThan(12);
        expect(pad[1] - pad[0]).toBeLessThan(24);
      }
      const buckle = depths(metal, side * 92, -90), belt = depths(strap, side * 92, -90);
      expect(buckle).toHaveLength(2);
      expect(belt).toHaveLength(2);
      expect(buckle[0]).toBeLessThan(belt[0]);
      expect(buckle[1]).toBeGreaterThan(belt[1]);
      // 어깨 봉제선과 옆주머니 안쪽에서 띠가 몸체 표면을 가로지른다.
      for (const [x, y] of [[68, 142], [128, -110]]) {
        const [outside, inside] = depths(strap, side * x, y);
        const [back] = depths(shell, side * x, y);
        expect(outside).toBeLessThan(back);
        expect(inside).toBeGreaterThan(back);
      }
    }
    // 정면에서 양쪽 끈 모서리가 몸체 윤곽 밖으로 튀어나오지 않는다.
    const positions = strap.geometry.attributes.position;
    const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1));
    let exposed = 0;
    for (let i = 0; i < positions.count; i++) {
      ray.ray.origin.fromBufferAttribute(positions, i).setZ(1);
      if (!ray.intersectObject(shell, false).some(hit => hit.point.z > positions.getZ(i))) exposed++;
    }
    expect(exposed).toBe(0);
  });

  it("공식 미리보기에서 한 번만 보정하며 동명 업로드, 다른 해시, 부품이 바뀐 가방과 공유 원본을 보존한다", async () => {
    const original = await parse({ catalogAssetUrl: "https://example.invalid" + assetUrl });
    const root = original.clone(true);
    const strap = part(root, "LeftShoulderStrap"), metal = part(root, "MainZipper");
    const geometry = strap.geometry, material = strap.material, zipper = metal.geometry;
    const marker = root.getObjectByName("Backpack_RightAdjuster");
    if (!marker) throw new Error("오른쪽 조절구 누락");
    const anchor = marker.position.clone();
    expect(depths(strap, 92, 95)).toHaveLength(4);
    await prepareCatalogPropSurface(root, { catalogAssetUrl: assetUrl, verifiedSha256: "sha256:" + "0".repeat(64) });
    expect(strap.geometry).toBe(geometry);
    marker.position.x += 0.02;
    await prepareCatalogPropSurface(root, { verifiedSha256 });
    expect(strap.geometry).toBe(geometry);
    marker.position.copy(anchor);
    await prepareCatalogPropSurface(root, { catalogAssetUrl: assetUrl });
    const joined = strap.geometry;
    expect(joined).not.toBe(geometry);
    expect(depths(strap, 92, 95)).toHaveLength(2);
    await prepareCatalogPropSurface(root, { verifiedSha256 });
    expect(part(root, "LeftShoulderStrap")).toBe(strap);
    expect(strap.geometry).toBe(joined);
    expect(strap.material).toBe(material);
    expect(metal.geometry).toBe(zipper);
    expect(marker.position).toEqual(anchor);
    expect(part(original, "LeftShoulderStrap").geometry).toBe(geometry);
    expect(depths(part(original, "LeftShoulderStrap"), 92, 95)).toHaveLength(4);
    expect(digest()).toBe(sha256);
  });

  it("후드집업 착용 중에만 캐릭터에 맞춘 끈과 조절구로 바꾸고 벗으면 연결된 끈을 복원한다", async () => {
    const def = propDefById("backpack"), item = createPropInstance("backpack", "schoolbag");
    if (def?.geometrySource.kind !== "gltf" || !item?.rig) throw new Error("백팩 자동 맞춤 미지원");
    expect(def.geometrySource.url).toBe(assetUrl);
    const root = await parse({ catalogAssetUrl: def.geometrySource.url });
    const bag = root.clone(true);
    const strap = part(bag, "LeftShoulderStrap"), metal = part(bag, "MainZipper");
    const joined = strap.geometry, zipper = metal.geometry;
    expect(depths(strap, 92, 95)).toHaveLength(2);
    const vrm = await loadBundledCharacter("sample.vrm");
    vrm.update(0);
    vrm.scene.updateMatrixWorld(true);
    const bone = vrm.humanoid.getNormalizedBoneNode("chest");
    if (!bone) throw new Error("가슴 본 누락");
    const metrics = measureVrmPropRigMetrics(vrm), fit = resolvePropAttachment(def, item, metrics);
    createStudioVrmSmartPropPose(vrm.scene, bone, bag, def, item, metrics)(bag, fit);
    bag.updateMatrixWorld(true);
    const parts = buildGarmentParts("hoodie", measureStudioVrmWardrobeMetrics(vrm), 1.4);
    const materials = parts.map(() => new MeshBasicMaterial());
    const { surface } = buildStudioVrmSkinnedGarment({
      name: "wardrobe:outer:hoodie", root: vrm.scene, parts, materials,
      resolveBone: name => vrm.humanoid.getRawBoneNode(name),
    });
    const straps = createStudioVrmBackpackStraps(vrm, bag, item, fit.socketSource);
    try {
      if (!surface || !straps) throw new Error("후드집업 백팩 준비 실패");
      vrm.scene.add(surface.mesh);
      expect(straps.update()).toBe(true);
      expect(strap.geometry).not.toBe(joined);
      expect(metal.geometry).not.toBe(zipper);
      expect(part(root, "LeftShoulderStrap").geometry).toBe(joined);
      surface.mesh.removeFromParent();
      expect(straps.update()).toBe(false);
      expect(strap.geometry).toBe(joined);
      expect(metal.geometry).toBe(zipper);
    } finally {
      straps?.dispose();
      if (surface) {
        surface.mesh.removeFromParent();
        disposeStudioVrmSkinnedGarment(surface);
      }
      materials.forEach(material => material.dispose());
      VRMUtils.deepDispose(root);
      VRMUtils.deepDispose(vrm.scene);
    }
  });
});
