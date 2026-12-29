import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Box3, DataTexture, Mesh, MeshStandardMaterial, Raycaster, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { disposeStudioBg3dThreeResources, measureStudioBg3dThreeMetrics } from "../workspace/background-3d-model";
import { createStudioBg3dGltfLoader } from "./studio-bg3d-gltf-loader";
import { collectStudioBg3dMaterialSlots, stampStudioBg3dMaterialSources } from "./studio-bg3d-material-slots";
import { prepareCatalogPropSurface } from "./studio-catalog-prop-loader";
import { STUDIO_FIREPLACE } from "./studio-catalog-prop-surface";
import { combineStageDisplaySurfaces } from "./studio-stage-display-surfaces";
import { findStageCatalogProp } from "./studio-stage-prop-search";

const { assetUrl, byteLength, sha256 } = STUDIO_FIREPLACE;
const bytes = readFileSync(join(import.meta.dirname, "../../../../public", assetUrl));
const digest = () => createHash("sha256").update(bytes).digest("hex");
const verifiedSha256 = "sha256:" + digest();
const roots: Object3D[] = [];
afterEach(() => { disposeStudioBg3dThreeResources(roots.splice(0)); });

async function parse(options: Parameters<typeof createStudioBg3dGltfLoader>[0]) {
  const loader = await createStudioBg3dGltfLoader(options);
  const result = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  roots.push(result.scene);
  return result;
}

function part(root: Object3D, name: string) {
  const mesh = root.getObjectByName("Fireplace_" + name);
  if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) throw new Error(name);
  return mesh;
}

const bounds = (mesh: Object3D) => new Box3().setFromObject(mesh, true);
const front = (root: Object3D, x: number, y: number) =>
  new Raycaster(new Vector3(x, y, 1), new Vector3(0, 0, -1)).intersectObject(root)[0];

describe("벽돌 벽난로", () => {
  it.each(["webgl", "webgpu"] as const)("%s의 공식 장면과 미리보기에서 화구를 열고 장작을 받침에 쌓는다", async materialBackend => {
    expect(bytes.length).toBe(byteLength);
    expect(digest()).toBe(sha256);
    expect(findStageCatalogProp("original-3d-fireplace")).toMatchObject(STUDIO_FIREPLACE);
    const original = await parse({ materialBackend });
    const before = bounds(original.scene);
    expect(bounds(part(original.scene, "Log_0")).min.z).toBeLessThan(bounds(part(original.scene, "BackWall")).min.z);
    const keys = ({ scene, parser }: typeof original) => {
      stampStudioBg3dMaterialSources(scene, parser.associations);
      return collectStudioBg3dMaterialSlots(scene).map(slot => [slot.meshLabel, slot.surfaceId, slot.materialKey]);
    };
    const slots = keys(original);
    expect(slots).toHaveLength(12);
    for (const source of [{ verifiedSha256 }, { catalogAssetUrl: assetUrl }]) {
      const result = await parse({ materialBackend, ...source });
      const root = result.scene, box = bounds(root);
      expect(keys(result)).toEqual(slots);
      expect(box.min.distanceTo(before.min)).toBeLessThan(1e-6);
      expect(box.max.distanceTo(before.max)).toBeLessThan(1e-6);
      const base = bounds(part(root, "HearthBase")), wall = part(root, "BackWall");
      const left = part(root, "LeftColumn"), right = part(root, "RightColumn");
      expect(left.material).toBe(wall.material);
      expect(right.material).toBe(wall.material);
      expect(front(root, 0, 0.85).object).toBe(wall);
      expect(front(root, 0, 0.85).point.z).toBeCloseTo(-0.12, 5);
      expect(front(root, 0.4, 0.85).object).toBe(part(root, "FireboxTop"));
      expect(front(root, 0, 0.4).object).toBe(part(root, "Flame_2"));
      const logs = ["Log_0", "Log_1", "Log_2"].map(name => bounds(part(root, name)));
      for (const log of logs) {
        expect(log.min.z).toBeGreaterThan(-0.12);
        expect(log.max.z).toBeLessThan(base.max.z);
        expect(log.min.x).toBeGreaterThan(bounds(left).max.x);
        expect(log.max.x).toBeLessThan(bounds(right).min.x);
      }
      for (const bottom of logs.slice(0, 2)) {
        expect(bottom.min.y).toBeCloseTo(base.max.y, 6);
        expect(bottom.max.y).toBeCloseTo(logs[2].min.y, 6);
        expect(logs[2].min.x).toBeLessThan(bottom.min.x);
        expect(logs[2].max.x).toBeGreaterThan(bottom.max.x);
        expect(logs[2].min.z).toBeGreaterThan(bottom.min.z);
        expect(logs[2].max.z).toBeLessThan(bottom.max.z);
      }
      for (let i = 0; i < 3; i++) {
        const flame = part(root, "Flame_" + i);
        expect(flame.material.emissiveIntensity).toBeGreaterThan(0);
        expect(flame.material.emissiveIntensity).toBeLessThan(1);
        expect(bounds(flame).intersectsBox(logs[2])).toBe(true);
        expect(bounds(flame).max.y).toBeLessThan(0.9);
      }
    }
    expect(digest()).toBe(sha256);
  });

  it("동명 업로드·해시 불일치·이미 바뀐 부품과 재질에는 보정을 적용하지 않는다", async () => {
    const { scene } = await parse({ catalogAssetUrl: "https://example.invalid" + assetUrl });
    const wall = part(scene, "BackWall"), log = part(scene, "Log_2"), flame = part(scene, "Flame_1");
    const index = flame.geometry.index;
    await prepareCatalogPropSurface(scene, { catalogAssetUrl: assetUrl, verifiedSha256: "sha256:" + "0".repeat(64) });
    expect(wall.material.map).toBeNull();
    const position = log.position.clone();
    log.position.x += 0.08;
    await prepareCatalogPropSurface(scene, { verifiedSha256 });
    expect(log.position.x).toBeCloseTo(position.x + 0.08);
    expect(flame.geometry.index).toBe(index);
    log.position.copy(position);
    log.material.color.setHex(0x7788ee);
    await prepareCatalogPropSurface(scene, { verifiedSha256 });
    expect(log.material.color.getHex()).toBe(0x7788ee);
    expect(wall.material.map).toBeNull();
    expect(flame.geometry.index).toBe(index);
  });

  it("보정과 표시용 병합을 반복해도 공유 자원은 모델 반환 시 한 번만 정리한다", async () => {
    const { scene } = await parse({ verifiedSha256 });
    const meshes = scene.children.filter((node): node is Mesh => node instanceof Mesh);
    const maps = ["BackWall", "Log_0", "Flame_0"].map(name => {
      const map = part(scene, name).material.map;
      if (!(map instanceof DataTexture)) throw new Error(name);
      return { name, map, dispose: vi.spyOn(map, "dispose") };
    });
    const index = part(scene, "Flame_0").geometry.index;
    await prepareCatalogPropSurface(scene, { catalogAssetUrl: assetUrl });
    expect(part(scene, "Flame_0").geometry.index).toBe(index);
    const measured = measureStudioBg3dThreeMetrics(scene);
    if (!measured.ok) throw new Error("벽난로의 자원 예산을 확인할 수 없어요.");
    expect(measured.metrics).toMatchObject({ materials: 5, drawCalls: 12, textures: 3 });
    expect(measured.metrics.triangles).toBeLessThan(1200);
    expect(measured.metrics.textureBytes + measured.metrics.estimatedDecodedGeometryBytes).toBeLessThan(byteLength);
    const batch = combineStageDisplaySurfaces(meshes);
    try {
      expect(batch.originals.size).toBe(12);
      expect(batch.combined.size).toBe(4);
    } finally { batch.dispose(); }
    for (const { name, map, dispose } of maps) {
      expect(part(scene, name).material.map).toBe(map);
      expect(dispose).not.toHaveBeenCalled();
    }
    expect(disposeStudioBg3dThreeResources(roots.splice(0))).toMatchObject({ materials: 5, geometries: 12, textures: 3 });
    for (const { dispose } of maps) expect(dispose).toHaveBeenCalledOnce();
  });
});
