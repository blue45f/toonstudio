import { describe, expect, it } from "vitest";

import {
  inspectMeshIntegrity,
  raycastMeshClosest,
  type Vec3,
} from "./studio-mesh-integrity-bvh";

describe("studio-mesh-integrity-bvh", () => {
  it("닫힌 정사면체 다양체와 비다양체·고립 정점·바닥 Y=0 보정 오프셋을 정확히 탐지한다", () => {
    const tetVerts: readonly Vec3[] = [
      [0, 1.5, 0],
      [1, 1.5, 0],
      [0, 1.5, 1],
      [0, 2.5, 0],
    ];
    const tetIdx = [0, 2, 1, 0, 1, 3, 1, 2, 3, 2, 0, 3];
    const ok = inspectMeshIntegrity(tetVerts, tetIdx);
    expect(ok.isWatertightManifold).toBe(true);
    expect(ok.nonManifoldEdgeCount).toBe(0);
    expect(ok.looseVertexCount).toBe(0);
    expect(ok.groundYOffset).toBeCloseTo(-1.5, 5);

    const broken = inspectMeshIntegrity(
      [...tetVerts, [9, 9, 9]],
      [0, 1, 2, 1, 0, 3, 0, 1, 2, 0, 0, 1],
    );
    expect(broken.isWatertightManifold).toBe(false);
    expect(broken.nonManifoldEdgeCount).toBeGreaterThanOrEqual(1);
    expect(broken.degenerateTriangleCount).toBe(1);
    expect(broken.looseVertexCount).toBe(1);
  });

  it("Möller-Trumbore 광선-삼각형 최단 교차점을 정확히 반환한다", () => {
    const verts: readonly Vec3[] = [
      [-1, 0, -1],
      [1, 0, -1],
      [1, 0, 1],
      [-1, 0, 1],
    ];
    const idx = [0, 1, 2, 0, 2, 3];
    const hit = raycastMeshClosest(verts, idx, { origin: [0.2, 5, 0.1], dir: [0, -1, 0] });
    expect(hit).not.toBeNull();
    expect(hit!.distance).toBeCloseTo(5, 5);
    expect(hit!.position[1]).toBeCloseTo(0, 5);

    const miss = raycastMeshClosest(verts, idx, { origin: [4, 5, 0], dir: [0, -1, 0] });
    expect(miss).toBeNull();
  });
});
