import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Box3, DataTexture, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Raycaster, Vector3, type Object3D } from "three";
import { describe, expect, it } from "vitest";

import { createStudioBg3dGltfLoader } from "./studio-bg3d-gltf-loader";
import { prepareCatalogPropSurface } from "./studio-catalog-prop-loader";
import { STUDIO_VENDING_MACHINE } from "./studio-catalog-prop-surface";

const { assetUrl, byteLength, sha256 } = STUDIO_VENDING_MACHINE;
const bytes = readFileSync(join(import.meta.dirname, "../../../../public", assetUrl));
const digest = () => createHash("sha256").update(bytes).digest("hex");
const verifiedSha256 = "sha256:" + digest();

function part(root: Object3D, name: string) {
  const node = root.getObjectByName(name);
  if (!(node instanceof Mesh) || !(node.material instanceof MeshStandardMaterial)) throw new Error(name);
  return node;
}

async function parse(options: Parameters<typeof createStudioBg3dGltfLoader>[0]) {
  const loader = await createStudioBg3dGltfLoader(options);
  return (await loader.parseAsync(Uint8Array.from(bytes).buffer, "")).scene;
}

describe("편의점 자판기 진열창", () => {
  it.each(["webgl", "webgpu"] as const)("%s에서 조명판과 외함 앞에 16개 캔이 모두 보이고 선반에 닿는다", async materialBackend => {
    expect(bytes.byteLength).toBe(byteLength);
    expect(digest()).toBe(sha256);
    const root = await parse({ materialBackend, verifiedSha256 });
    const original = await parse({ materialBackend });
    expect(new Box3().setFromObject(root, true)).toEqual(new Box3().setFromObject(original, true));
    const glass = part(root, "ProductBay_Glass");
    expect(glass.material).toBeInstanceOf(MeshPhysicalMaterial);
    expect(glass.material).toMatchObject({ transmission: 0, transparent: true, depthWrite: false });
    const maps = new Set<DataTexture>();
    for (let row = 1; row <= 4; row++) {
      const shelf = new Box3().setFromObject(part(root, "ProductShelf_" + row), true);
      for (let col = 1; col <= 4; col++) {
        const id = "R" + row + "_C" + col;
        const can = part(root, "Product_" + id);
        const bounds = new Box3().setFromObject(can, true);
        const center = bounds.getCenter(new Vector3());
        expect(bounds.min.y).toBeCloseTo(shelf.max.y, 5);
        expect(bounds.min.z).toBeGreaterThan(shelf.min.z);
        expect(bounds.max.z).toBeLessThan(shelf.max.z);
        const hits = new Raycaster(center.clone().setZ(2), new Vector3(0, 0, -1)).intersectObject(root);
        expect(hits[0]?.object.name, id).toBe(glass.name);
        expect(hits.find(hit => hit.object !== glass)?.object.name, id).toBe(can.name);
        const { map } = can.material;
        if (!(map instanceof DataTexture)) throw new Error(id);
        maps.add(map);
      }
    }
    expect(maps.size).toBe(3);
    expect(digest()).toBe(sha256);
  });

  it("허용한 카드 URL만 보정하고 중복 호출, 동명 파일, 검증값이 다른 요청은 그대로 둔다", async () => {
    const root = await parse({ materialBackend: "webgl", catalogAssetUrl: "https://example.invalid" + assetUrl });
    const can = part(root, "Product_R1_C1");
    const index = () => part(root, "Cabinet_Main").geometry.getIndex();
    const before = index();
    expect(can.material.map).toBeNull();
    await prepareCatalogPropSurface(root, { catalogAssetUrl: assetUrl, verifiedSha256: "sha256:" + "0".repeat(64) });
    expect(index()).toBe(before);
    expect(can.material.map).toBeNull();
    await prepareCatalogPropSurface(root, { catalogAssetUrl: assetUrl });
    const once = index(), map = can.material.map;
    expect(once).not.toBe(before);
    expect(map).toBeInstanceOf(DataTexture);
    await prepareCatalogPropSurface(root, { verifiedSha256 });
    expect(index()).toBe(once);
    expect(can.material.map).toBe(map);
  });
});
