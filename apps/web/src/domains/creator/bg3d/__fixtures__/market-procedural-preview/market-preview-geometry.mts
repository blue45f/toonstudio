import assert from "node:assert/strict";

import { Euler, Matrix4, PerspectiveCamera, Quaternion, Vector3 } from "three";

import { makeGeometry } from "../../../studio-background-3d-primitives";
import {
  resolveStudioBg3dCameraNearClip, resolveStudioBg3dCameraUpVector,
} from "../../studio-bg3d-camera-orientation";
import { getStudioBg3dProceduralStarterAsset } from "../../studio-bg3d-procedural-starter-pack";
import { prepareStudioMarketplaceProceduralScene } from "../../studio-marketplace-procedural-scene";

import type { CreatorMarketplaceProceduralRecipe } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";

export const WIDTH = 640;
export const HEIGHT = 480;
export const SCALE = 3;
export const W = WIDTH * SCALE, H = HEIGHT * SCALE;
const LIGHT = new Vector3(-0.42, 0.84, 0.56).normalize();
const STOPS = 8;
type Triangle = { a: Vector3; b: Vector3; c: Vector3; node: number; shade: number };

function tinted(hex: string, shade: number) {
  assert.match(hex, /^#[a-f0-9]{6}$/iu);
  const factor = 0.70 + 0.38 * shade / (STOPS - 1);
  const channel = (at: number) => Math.min(255, Math.round(Number.parseInt(hex.slice(at, at + 2), 16) * factor));
  return "#" + [channel(1), channel(3), channel(5)].map(x => x.toString(16).padStart(2, "0")).join("");
}

/** Project the same normalized scene & exact mesh positions as the Studio camera contract. */
export function project(recipe: CreatorMarketplaceProceduralRecipe) {
  for (const placement of recipe.placements) {
    const source = getStudioBg3dProceduralStarterAsset(placement.assetId);
    assert.ok(source && source.provenance.origin === "original-procedural");
    assert.equal(source.provenance.license.spdx, "CC0-1.0");
    assert.equal(source.provenance.author, "ToonStudio");
    assert.equal(source.provenance.externalFiles, false);
    assert.equal(source.provenance.externalTextures, false);
  }
  const scene = prepareStudioMarketplaceProceduralScene(recipe.recipeId, { isCurrent: () => true });
  assert.equal(scene.camera.projection, "perspective");
  assert.equal(scene.attachments.length, 0);
  const camera = new PerspectiveCamera(scene.camera.fovDegrees, W / H,
    resolveStudioBg3dCameraNearClip(scene.camera.nearClip), 100_000);
  camera.position.set(...scene.camera.position);
  camera.up.set(...resolveStudioBg3dCameraUpVector(scene.camera));
  camera.lookAt(new Vector3(...scene.camera.target));
  camera.zoom = scene.camera.zoom ?? 1;
  camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  const triangles: Triangle[] = [], projected: Vector3[] = [];
  const colors: string[] = [""];
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [nodeIndex, node] of scene.nodes.entries()) {
    assert.ok(node.kind === "primitive" && node.visible);
    for (let i = 0; i < STOPS; i++) colors.push(tinted(node.color, i));
    const shape = makeGeometry(node.primitiveKind);
    try {
      const position = shape.getAttribute("position");
      const model = new Matrix4().compose(new Vector3(...node.transform.position),
        new Quaternion().setFromEuler(new Euler(...node.transform.rotation, "XYZ")), new Vector3(...node.transform.scale));
      const world = Array.from({ length: position.count }, (_, i) =>
        new Vector3().fromBufferAttribute(position, i).applyMatrix4(model));
      const points = world.map(v => {
        const p = v.clone().project(camera);
        assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1);
        p.x = (1 + p.x) * W / 2; p.y = (1 - p.y) * H / 2;
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x);
        y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
        projected.push(p);
        return p;
      });
      const count = shape.index?.count ?? position.count;
      assert.equal(count % 3, 0);
      for (let i = 0; i < count; i += 3) {
        const ia = shape.index?.getX(i) ?? i;
        const ib = shape.index?.getX(i + 1) ?? i + 1;
        const ic = shape.index?.getX(i + 2) ?? i + 2;
        const a = world[ia]!, b = world[ib]!, c = world[ic]!;
        const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        const diffuse = Math.max(0, (normal.dot(LIGHT) + 0.13) / 1.13);
        triangles.push({ a: points[ia]!, b: points[ib]!, c: points[ic]!, node: nodeIndex,
          shade: 1 + nodeIndex * STOPS + Math.round(diffuse * (STOPS - 1)) });
      }
    } finally { shape.dispose(); }
  }
  assert.ok(projected.length > 0 && x1 > x0 && y1 > y0);
  // Uniform screen-space trim only. Preserve full mesh, camera, aspect and vertical orientation.
  const scale = 0.885 * Math.min(W / (x1 - x0), H / (y1 - y0));
  for (const p of projected) {
    p.x = W / 2 + (p.x - (x0 + x1) / 2) * scale;
    p.y = H / 2 + (p.y - (y0 + y1) / 2) * scale;
    assert.ok(p.x >= W * 0.055 && p.x <= W * 0.945 && p.y >= H * 0.055 && p.y <= H * 0.945);
  }
  return { triangles, colors, camera: { ...scene.camera, position: camera.position.toArray() }, vertices: projected.length,
    trim: { scale, x0, x1, y0, y1 }, nodes: scene.nodes.length };
}

/** Perspective NDC z is affine in screen coordinates. No per-object or mean-depth sorting. */
export function rasterize(triangles: Triangle[]) {
  const z = new Float64Array(W * H).fill(Infinity), labels = new Uint16Array(W * H);
  let overlappingSamples = 0;
  for (const { a, b, c, shade } of triangles) {
    const det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
    if (Math.abs(det) < 1e-9) continue;
    const x0 = Math.floor(Math.min(a.x, b.x, c.x)), x1 = Math.ceil(Math.max(a.x, b.x, c.x));
    const y0 = Math.floor(Math.min(a.y, b.y, c.y)), y1 = Math.ceil(Math.max(a.y, b.y, c.y));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const dx = x + 0.5 - a.x, dy = y + 0.5 - a.y;
      const u = (dx * (c.y - a.y) - dy * (c.x - a.x)) / det;
      const v = (dy * (b.x - a.x) - dx * (b.y - a.y)) / det;
      if (u < -1e-10 || v < -1e-10 || u + v > 1.0000000001) continue;
      const depth = a.z + u * (b.z - a.z) + v * (c.z - a.z);
      const index = y * W + x;
      if (labels[index]) overlappingSamples++;
      const delta = depth - z[index]!;
      if (delta < -1e-12 || (Math.abs(delta) <= 1e-12 && shade < labels[index]!)) {
        labels[index] = shade; z[index] = depth;
      }
    }
  }
  const nodes = new Set<number>();
  let covered = 0;
  for (const label of labels) if (label) { covered++; nodes.add(Math.floor((label - 1) / STOPS)); }
  assert.ok(overlappingSamples > 0 && covered > W * H * 0.025);
  return { labels, overlappingSamples, covered, visibleNodes: nodes.size };
}
