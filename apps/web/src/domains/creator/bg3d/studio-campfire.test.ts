import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Box3, DataTexture, Mesh, MeshStandardMaterial, Vector3, type Object3D } from "three";
import { describe, expect, it } from "vitest";

import { createStudioBg3dGltfLoader } from "./studio-bg3d-gltf-loader";
import { prepareCatalogPropSurface } from "./studio-catalog-prop-loader";
import { STUDIO_CAMPFIRE } from "./studio-catalog-prop-surface";
import { combineStageDisplaySurfaces } from "./studio-stage-display-surfaces";
import { findStageCatalogProp } from "./studio-stage-prop-search";

const { assetUrl, sha256, byteLength } = STUDIO_CAMPFIRE;
const bytes = readFileSync(join(import.meta.dirname, "../../../../public", assetUrl));
const digest = () => createHash("sha256").update(bytes).digest("hex");
const verifiedSha256 = "sha256:" + digest();

async function parse(options: Parameters<typeof createStudioBg3dGltfLoader>[0]) {
  const loader = await createStudioBg3dGltfLoader(options);
  return (await loader.parseAsync(Uint8Array.from(bytes).buffer, "")).scene;
}

function part(root: Object3D, name: string) {
  const mesh = root.getObjectByName("Campfire_" + name);
  if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) throw new Error(name);
  return mesh;
}

const bounds = (node: Object3D) => new Box3().setFromObject(node, true);

describe("야영 모닥불", () => {
  it.each(["webgl", "webgpu"] as const)("%s에서 원본 치수와 부품 경로를 지키고 장작과 돌을 바닥에 붙인다", async materialBackend => {
    expect(bytes.length).toBe(byteLength);
    expect(digest()).toBe(sha256);
    expect(findStageCatalogProp("original-3d-campfire")).toMatchObject(STUDIO_CAMPFIRE);
    const original = await parse({ materialBackend });
    const root = await parse({ materialBackend, verifiedSha256 });
    expect(root.children.map(child => child.name)).toEqual(original.children.map(child => child.name));
    const box = bounds(root), before = bounds(original);
    expect(box.min.distanceTo(before.min)).toBeLessThan(0.00001);
    expect(box.max.distanceTo(before.max)).toBeLessThan(0.00001);
    const wood = part(root, "Log_0").material.map;
    expect(wood).toBeInstanceOf(DataTexture);
    const logs = Array.from({ length: 5 }, (_, i) => {
      const log = part(root, "Log_" + i);
      expect(log.material.map).toBe(wood);
      return bounds(log);
    });
    for (const log of logs.slice(0, 3)) {
      expect(log.min.y).toBeCloseTo(box.min.y, 6);
      for (const top of logs.slice(3)) {
        expect(top.min.y).toBeCloseTo(log.max.y, 6);
        expect(top.min.x).toBeGreaterThan(log.min.x);
        expect(top.max.x).toBeLessThan(log.max.x);
        expect(top.min.z).toBeLessThan(log.min.z);
        expect(top.max.z).toBeGreaterThan(log.max.z);
      }
    }
    for (let i = 0; i < 8; i++) {
      const stone = bounds(part(root, "Stone_" + i));
      expect(stone.min.y).toBeCloseTo(box.min.y, 6);
      expect(logs.some(log => log.intersectsBox(stone))).toBe(false);
    }
    const core = part(root, "FlameInner"), outer = part(root, "FlameOuter");
    expect(core.material.emissiveIntensity).toBeLessThan(2);
    expect(core.material.emissiveIntensity).toBeGreaterThan(outer.material.emissiveIntensity);
    expect(outer.material.emissive.g).toBeLessThan(core.material.emissive.g);
    expect(bounds(outer).max.y).toBeCloseTo(box.max.y, 6);
    expect(bounds(outer).min.y).toBeLessThan(logs[1].max.y);
    // 네 방향 모두에서 노란 속불의 일부가 주황색 겉불보다 바깥에 드러난다.
    for (const axis of ["x", "z"] as const) {
      const center = new Vector3();
      root.getWorldPosition(center);
      const points = core.geometry.getAttribute("position");
      for (const sign of [-1, 1]) {
        const visible = new Vector3();
        const hasEdge = Array.from({ length: points.count }, (_, i) => {
          visible.fromBufferAttribute(points, i).applyMatrix4(core.matrixWorld).sub(center);
          return visible.y > 0.14 && visible.y < 0.21 && visible[axis] * sign > 0.14;
        });
        expect(hasEdge).toContain(true);
      }
    }
    const surfaces = root.children.filter((child): child is Mesh => child instanceof Mesh);
    expect(surfaces).toHaveLength(15);
    const batch = combineStageDisplaySurfaces(surfaces);
    try {
      expect(batch.combined.size).toBe(2);
      expect(batch.originals.size).toBe(15);
      const faces = Array.from(batch.combined.keys()).reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? 0) / 3, 0);
      expect(faces).toBeGreaterThan(1_000);
      expect(faces).toBeLessThan(2_500);
    } finally {
      batch.dispose();
    }
    expect(digest()).toBe(sha256);
  });

  it("동명 업로드·잘못된 검증값·부품 누락은 보존하고 승인 경로의 보정은 한 번만 한다", async () => {
    const root = await parse({ materialBackend: "webgl", catalogAssetUrl: "https://example.invalid" + assetUrl });
    const flame = part(root, "FlameOuter");
    const index = flame.geometry.index;
    const log = part(root, "Log_4");
    expect(log.material.map).toBeNull();
    await prepareCatalogPropSurface(root, { catalogAssetUrl: assetUrl, verifiedSha256: "sha256:" + "f".repeat(64) });
    expect(flame.geometry.index).toBe(index);
    log.name = "CustomLog";
    await prepareCatalogPropSurface(root, { verifiedSha256 });
    expect(flame.geometry.index).toBe(index);
    expect(log.material.map).toBeNull();
    log.name = "Campfire_Log_4";
    await prepareCatalogPropSurface(root, { catalogAssetUrl: assetUrl });
    const once = flame.geometry.index, map = log.material.map;
    expect(once).not.toBe(index);
    expect(map).toBeInstanceOf(DataTexture);
    await prepareCatalogPropSurface(root, { verifiedSha256 });
    expect(flame.geometry.index).toBe(once);
    expect(log.material.map).toBe(map);
  });
});
