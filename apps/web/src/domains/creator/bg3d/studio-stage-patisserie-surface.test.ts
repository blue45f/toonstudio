import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { Box3, BufferAttribute, Mesh, Triangle, Vector3 } from "three";
import { expect, it } from "vitest";

import { applyStudioBg3dRuntimeAssetQuality } from "./studio-bg3d-runtime-asset-quality";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { repairStagePatisserieSurface } from "./studio-stage-patisserie-surface";

async function sample(profile: "desktop" | "mobile") {
  const asset = "/assets/3d/webtoon-scenes/patisserie-" + profile + ".glb";
  const bytes = readFileSync(new URL("../../../../public" + asset, import.meta.url));
  const hash = "sha256:" + createHash("sha256").update(bytes).digest("hex");
  const { root } = await loadStageMesh(asset);
  const [mesh] = root.children;
  if (!(mesh instanceof Mesh)) throw new Error("제과점 메시 누락");
  const { attributes, index } = mesh.geometry;
  const { position } = attributes;
  if (!(position instanceof BufferAttribute) || !(index instanceof BufferAttribute)) throw new Error("정점 정보 누락");
  return { root, hash, position, index, attributes };
}

function sameValues(actual: ArrayLike<number>, expected: ArrayLike<number>) {
  if (actual.length !== expected.length) return false;
  for (let i = 0; i < expected.length; i++) if (actual[i] !== expected[i]) return false;
  return true;
}

const faces = [21469, 21470, 21950, 20202, 21863, 21864];

it.each(["desktop", "mobile"] as const)("%s 제과점의 사선 두 줄만 닫고 원래 크기와 면 수를 보존한다", async profile => {
  const { root, hash, position, index, attributes } = await sample(profile);
  const points = position.array.slice();
  const indices = index.array.slice(), normals = attributes.normal.array.slice(), uvs = attributes.uv.array.slice();
  const bounds = new Box3().setFromObject(root, true);
  const version = position.version;
  const triangle = (i: number) => {
    const read = (at: number) => new Vector3().fromBufferAttribute(position, index.getX(i * 3 + at));
    return new Triangle(read(0), read(1), read(2));
  };
  const span = ({ a, b, c }: Triangle) => Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
  for (const face of faces) expect(span(triangle(face))).toBeGreaterThan(1.7);

  applyStudioBg3dRuntimeAssetQuality(root, {
    verifiedModel: { id: "webtoon-patisserie", contentHash: hash },
    castShadow: true, receiveShadow: true, qualityBudget: 1,
  });
  for (const face of faces) {
    expect(span(triangle(face))).toBeLessThan(0.09);
    expect(triangle(face).getArea()).toBeGreaterThan(1e-5);
  }
  const changed: number[] = [];
  for (let i = 0; i < position.count; i++) {
    if ([0, 1, 2].some(axis => position.array[3 * i + axis] !== points[3 * i + axis])) changed.push(i);
  }
  expect(changed).toEqual([15569, 16786, 17263, 17423]);
  expect(new Box3().setFromObject(root, true).equals(bounds)).toBe(true);
  expect(sameValues(index.array, indices)).toBe(true);
  expect(sameValues(attributes.normal.array, normals)).toBe(true);
  expect(sameValues(attributes.uv.array, uvs)).toBe(true);
  expect(repairStagePatisserieSurface(root, hash)).toBe(false);
  expect(position.version).toBe(version + 1);
});

it("미확인 파일, 두 번째 면의 변경, 다른 면의 끝점 공유 중 하나라도 있으면 어느 쪽도 보정하지 않는다", async () => {
  const { root, hash, position, index } = await sample("desktop");
  const before = position.array.slice();
  expect(repairStagePatisserieSurface(root, undefined)).toBe(false);
  expect(repairStagePatisserieSurface(root, hash.toUpperCase())).toBe(false);
  const x = position.getX(17263);
  position.setX(17263, x + 0.001);
  expect(repairStagePatisserieSurface(root, hash)).toBe(false);
  expect(position.getX(17263)).toBeCloseTo(x + 0.001, 6);
  position.setX(17263, x);
  index.setX(0, 16786);
  expect(repairStagePatisserieSurface(root, hash)).toBe(false);
  expect(sameValues(position.array, before)).toBe(true);
});
