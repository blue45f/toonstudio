import * as THREE from "three";

import type { GarmentShape } from "./studio-vrm-wardrobe";

export type GarmentShell = Extract<GarmentShape, { kind: "lathe" }>;
type Point = readonly [number, number, number];

/** 동일한 높이와 각도라면 겉감과 여밈이 늘 같은 단면을 읽는다. 단면마다 폭·깊이·중심이 다르다. */
export function createGarmentPanelGrid({ profile, bodyTopY }: GarmentShell) {
  const bottom = profile[0]!.y;
  const height = (bodyTopY ?? profile[profile.length - 1]!.y) - bottom;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  function surface(t: number, angle: number, lift = 0): Point {
    const y = bottom + height * t;
    let index = 1;
    while (index < profile.length - 1 && profile[index]!.y < y) index++;
    const a = profile[index - 1]!;
    const b = profile[index]!;
    const w = THREE.MathUtils.clamp((y - a.y) / Math.max(1e-6, b.y - a.y), 0, 1);
    const radius = THREE.MathUtils.lerp(a.radius, b.radius, w);
    const depth = THREE.MathUtils.lerp(a.radius * (a.depth ?? 1), b.radius * (b.depth ?? 1), w);
    const x = THREE.MathUtils.lerp(a.centerX ?? 0, b.centerX ?? 0, w);
    const z = THREE.MathUtils.lerp(a.centerZ ?? 0, b.centerZ ?? 0, w);
    return [x + (radius + lift) * Math.sin(angle), y, z + (depth + lift) * Math.cos(angle)];
  }
  function grid(
    rows: number, columns: number, at: (row: number, u: number) => Point, reverse = false,
    coordinates?: (row: number, u: number) => readonly [number, number],
  ) {
    const base = positions.length / 3;
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= columns; col++) {
        positions.push(...at(row, col / columns));
        if (coordinates) uvs.push(...coordinates(row, col / columns));
        else uvs.push(col / columns, row / rows);
        if (row === rows || col === columns) continue;
        const a = base + row * (columns + 1) + col;
        const b = a + 1;
        const c = a + columns + 1;
        const d = c + 1;
        if (reverse) indices.push(a, c, b, b, c, d);
        else indices.push(a, b, c, b, d, c);
      }
    }
  }
  function finish() {
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.computeVertexNormals();
    return geometry;
  }
  return { bottom, height, surface, grid, finish };
}
