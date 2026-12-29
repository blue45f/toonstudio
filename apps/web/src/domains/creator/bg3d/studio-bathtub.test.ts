import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Box3, BufferGeometry, Mesh, MeshStandardMaterial, type Object3D, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES, validateStudioBg3dGlb } from "./studio-bg3d-glb-validation";
import { createStudioBg3dGltfLoader } from "./studio-bg3d-gltf-loader";
import { collectStudioBg3dMaterialSlots } from "./studio-bg3d-material-slots";
import { prepareCatalogPropSurface } from "./studio-catalog-prop-loader";
import { STUDIO_BATHTUB } from "./studio-catalog-prop-surface";
import { findStageCatalogProp } from "./studio-stage-prop-search";

const { assetUrl, sha256, byteLength } = STUDIO_BATHTUB;
const bytes = new Uint8Array(readFileSync(join(import.meta.dirname, "../../../../public", assetUrl)));
const digest = (input: Uint8Array) => createHash("sha256").update(input).digest("hex");
const bounds = (node: Object3D) => new Box3().setFromObject(node, true);

async function parse(options: Parameters<typeof createStudioBg3dGltfLoader>[0], input: Uint8Array = bytes) {
  const loader = await createStudioBg3dGltfLoader(options);
  return (await loader.parseAsync(Uint8Array.from(input).buffer, "")).scene;
}

function part(root: Object3D, name: string): Mesh<BufferGeometry, MeshStandardMaterial> {
  const mesh = root.getObjectByName("Bathtub_" + name);
  if (!(mesh instanceof Mesh) || !(mesh.geometry instanceof BufferGeometry) || !(mesh.material instanceof MeshStandardMaterial)) {
    throw new Error(name);
  }
  return mesh;
}

function elevations(object: Object3D, x: number, z: number) {
  const ray = new Raycaster(new Vector3(x, -0.1, z), new Vector3(0, 1, 0));
  const hits = ray.intersectObject(object).map(hit => hit.point.y);
  expect(hits.length).toBeGreaterThan(0);
  return { bottom: Math.min(...hits), top: Math.max(...hits) };
}

function checkSupports(root: Object3D) {
  const shell = part(root, "Shell"), base = part(root, "FaucetBase"), spout = part(root, "FaucetSpout");
  const floor = bounds(root).min.y;
  for (const side of [-1, 1]) {
    const foot = part(root, side === 1 ? "Foot_03" : "Foot_-03");
    for (const z of [-0.08, 0.08]) {
      expect(elevations(foot, side * 0.247, z).bottom).toBeCloseTo(floor, 6);
      const x = side * 0.205;
      const bowl = elevations(shell, x, z), seat = elevations(foot, x, z);
      expect(seat.top).toBeGreaterThan(bowl.bottom);
      expect(seat.top).toBeLessThan(bowl.top);
    }
  }
  // 두 손잡이와 수전의 밑판은 도기 위에 닿고, 굽은 관의 시작은 받침 안에 들어간다.
  for (const z of [-0.063, 0, 0.063]) {
    const x = z ? 0.355 : 0.374;
    const rim = elevations(shell, x, z), mount = elevations(base, x, z);
    expect(mount.bottom).toBeLessThan(rim.top);
    expect(mount.bottom).toBeGreaterThan(rim.bottom);
    expect(mount.top).toBeGreaterThan(rim.top);
  }
  const pipe = elevations(spout, 0.374, 0);
  expect(pipe.bottom).toBeLessThan(elevations(base, 0.374, 0).top);
  expect(pipe.bottom).toBeGreaterThan(bounds(shell).max.y);
  expect(elevations(spout, 0.218, 0).bottom).toBeGreaterThan(bounds(shell).max.y);
  expect(elevations(part(root, "WaterSurface"), 0.218, 0).top).toBeCloseTo(0.365, 6);
}

function checkWater(root: Object3D) {
  const shell = part(root, "Shell"), water = part(root, "WaterSurface");
  const points = water.geometry.getAttribute("position");
  expect(points.count).toBeGreaterThan(16);
  expect(water.material.transparent).toBe(true);
  expect(bounds(shell).max.y - bounds(water).max.y).toBeCloseTo(0.047, 5);
  // 중심에서 테두리를 향해 쏴 실제 내벽과 외벽 사이에 물 끝이 숨는지 검사한다.
  const point = (i: number) => new Vector3().fromBufferAttribute(points, i).applyMatrix4(water.matrixWorld);
  for (let i = 1; i < points.count; i++) {
    const next = point(i + 1 === points.count ? 1 : i + 1);
    for (const vertex of [point(i), point(i).lerp(next, 0.5)]) {
      expect(vertex.y).toBeCloseTo(0.365, 6);
      const radius = Math.hypot(vertex.x, vertex.z);
      const ray = new Raycaster(new Vector3(0, 0.365, 0), new Vector3(vertex.x, 0, vertex.z).normalize());
      const hits = ray.intersectObject(shell).map(hit => hit.distance);
      expect(Math.min(...hits)).toBeLessThan(radius);
      expect(Math.max(...hits)).toBeGreaterThan(radius);
    }
  }
}

describe("실내 욕조", () => {
  it.each(["mobile", "desktop"] as const)("%s 검증 원본의 크기와 편집 경로를 지키며 받침·수전·수면을 연결한다", async profile => {
    expect(bytes.length).toBe(byteLength);
    expect(digest(bytes)).toBe(sha256);
    expect(findStageCatalogProp("original-3d-bathtub")).toMatchObject(STUDIO_BATHTUB);
    const admission = await validateStudioBg3dGlb(bytes, {
      profile, declared: { byteSize: byteLength, sha256 },
      cumulative: { usedBytes: 0, maximumBytes: 64 * 1024 * 1024 },
      budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
      digest: async input => digest(input),
    });
    if (!admission.ok) throw new Error(admission.code);
    expect(admission.metrics).toMatchObject({ nodes: 6, meshes: 6, materials: 3, triangles: 10488 });
    const materialBackend = profile === "mobile" ? "webgl" : "webgpu";
    const original = await parse({ materialBackend }, admission.verifiedBytes);
    const root = await parse({ materialBackend, verifiedSha256: admission.verifiedSha256 }, admission.verifiedBytes);
    const box = bounds(root), before = bounds(original);
    expect(box.min.distanceTo(before.min)).toBeLessThan(0.00001);
    expect(box.max.distanceTo(before.max)).toBeLessThan(0.00001);
    expect(box.getSize(new Vector3()).y).toBeCloseTo(0.63046, 5);
    const slots = (node: Object3D) => collectStudioBg3dMaterialSlots(node)
      .map(({ surfaceId, materialKey, meshLabel, label }) => [surfaceId, materialKey, meshLabel, label]);
    expect(slots(root)).toEqual(slots(original));
    expect(part(root, "Shell").geometry.attributes.uv.array).toEqual(part(original, "Shell").geometry.attributes.uv.array);
    const triangles = collectStudioBg3dMaterialSlots(root).reduce((total, { mesh }) => total + (mesh.geometry.index?.count ?? 0) / 3, 0);
    expect(triangles).toBeLessThan(admission.metrics.triangles / 3);
    expect(elevations(part(original, "Shell"), 0.3, 0).bottom - bounds(part(original, "Foot_03")).max.y).toBeGreaterThan(0.05);
    checkSupports(root);
    checkWater(root);
    expect(digest(admission.verifiedBytes)).toBe(sha256);
  });

  it("동명 업로드·다른 해시·이동한 부품·사용자가 칠한 재질을 보존하고 공식 미리보기는 한 번만 조립한다", async () => {
    const root = await parse({ catalogAssetUrl: "https://example.invalid" + assetUrl });
    const shell = part(root, "Shell"), water = part(root, "WaterSurface");
    const original = water.geometry.index, verifiedSha256 = "sha256:" + sha256;
    expect(original?.count).toBe(36);
    await prepareCatalogPropSurface(root, { catalogAssetUrl: assetUrl, verifiedSha256: "sha256:" + "f".repeat(64) });
    expect(water.geometry.index).toBe(original);
    const saved = water.position.clone();
    water.position.x = 1;
    await prepareCatalogPropSurface(root, { verifiedSha256 });
    expect(water.geometry.index).toBe(original);
    water.position.copy(saved);
    const color = water.material.color.clone();
    water.material.color.setHex(0xff5533);
    await prepareCatalogPropSurface(root, { verifiedSha256 });
    expect(water.material.color.getHex()).toBe(0xff5533);
    expect(water.geometry.index).toBe(original);
    expect(bounds(shell).max.y).toBeCloseTo(0.532394, 5);
    water.material.color.copy(color);
    await prepareCatalogPropSurface(root, { catalogAssetUrl: assetUrl });
    const once = water.geometry.index;
    expect(once).not.toBe(original);
    await prepareCatalogPropSurface(root, { verifiedSha256 });
    expect(water.geometry.index).toBe(once);
    checkSupports(root);
    checkWater(root);
  });
});
