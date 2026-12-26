import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  createStudioHybridDccGeometryResource,
  tryUpdateStudioHybridDccGeometryInPlace,
} from "./studio-hybrid-dcc-geometry-resource";

const positions = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
const indices = Uint32Array.from([0, 1, 2, 0, 3, 1]);
const cornerUvs = Float32Array.from([0, 0, 1, 0, 0, 1, 3, 2, 3, 3, 2, 2]);

describe("UV 코너 경계의 실제 Three.js geometry", () => {
  it("smooth 법선은 UV seam 전의 이웃 면으로 계산하고 UV만 삼각형별로 분리한다", () => {
    const beforePositions = positions.slice();
    const beforeIndices = indices.slice();
    const base = createStudioHybridDccGeometryResource({ positions, indices, normalMode: "smooth" });
    const split = createStudioHybridDccGeometryResource({ positions, indices, normalMode: "smooth", cornerUvs });
    try {
      expect(base.geometry.index?.count).toBe(6);
      expect(split.geometry.index).toBeNull();
      expect(split.geometry.getAttribute("position").count).toBe(6);
      expect(Array.from(split.geometry.getAttribute("uv").array)).toEqual(Array.from(cornerUvs));
      const originalNormals = base.geometry.getAttribute("normal");
      const splitNormals = split.geometry.getAttribute("normal");
      indices.forEach((sourceVertexId, corner) => {
        expect([splitNormals.getX(corner), splitNormals.getY(corner), splitNormals.getZ(corner)])
          .toEqual([originalNormals.getX(sourceVertexId), originalNormals.getY(sourceVertexId), originalNormals.getZ(sourceVertexId)]);
      });
      expect(positions).toEqual(beforePositions);
      expect(indices).toEqual(beforeIndices);
    } finally { base.dispose(); split.dispose(); }
  });

  it("flat 면의 UV seam을 만들 때에도 원래의 삼각형 법선과 면 선택 순서를 보존한다", () => {
    const base = createStudioHybridDccGeometryResource({ positions, indices, normalMode: "flat" });
    const split = createStudioHybridDccGeometryResource({ positions, indices, normalMode: "flat", cornerUvs });
    try {
      expect(split.geometry.getAttribute("position").array).toEqual(base.geometry.getAttribute("position").array);
      expect(split.geometry.getAttribute("normal").array).toEqual(base.geometry.getAttribute("normal").array);
      expect(split.geometry.boundingBox).toEqual(base.geometry.boundingBox);
      const disposeGeometry = vi.spyOn(split.geometry, "dispose");
      const disposeEdges = vi.spyOn(split.edges, "dispose");
      split.dispose();
      expect(disposeGeometry).toHaveBeenCalledOnce();
      expect(disposeEdges).toHaveBeenCalledOnce();
    } finally { base.dispose(); }
  });

  it("잘못된 UV 개수와 유한하지 않은 코너는 GPU 자원을 만들기 전에 거부한다", () => {
    expect(() => createStudioHybridDccGeometryResource({ positions, indices, normalMode: "flat", cornerUvs: new Float32Array(2) })).toThrow(/UV/u);
    expect(() => createStudioHybridDccGeometryResource({ positions, indices, normalMode: "flat", cornerUvs: Float32Array.from([...cornerUvs.slice(0, 11), Infinity]) })).toThrow(/UV/u);
  });

  it("제자리 갱신은 동일 indices·유효 정점 범위만 허용하고 불일치/OOB 시 버퍼를 오염시키지 않는다", () => {
    const cornerNormals = Float32Array.from([
      0, 0, 1, 0, 0, 1, 0, 0, 1,
      0, 1, 0, 0, 1, 0, 0, 1, 0,
    ]);
    const res = createStudioHybridDccGeometryResource({ positions, indices, normalMode: "split", cornerNormals });
    try {
      const moved = positions.slice();
      moved[0] = 0.5;
      expect(tryUpdateStudioHybridDccGeometryInPlace(res, moved, indices.slice(), cornerNormals)).toBe(true);
      expect(res.geometry.getAttribute("position").getX(0)).toBe(0.5);

      const before = Float32Array.from(res.geometry.getAttribute("position").array as Float32Array);
      const changedTopology = Uint32Array.from([0, 2, 1, 0, 3, 1]);
      expect(tryUpdateStudioHybridDccGeometryInPlace(res, positions, changedTopology, cornerNormals)).toBe(false);
      expect(Array.from(res.geometry.getAttribute("position").array as Float32Array)).toEqual(Array.from(before));

      // positions 길이가 줄어 index 3이 OOB가 된 경우에도 기존 버퍼를 건드리지 않고 false를 반환한다.
      const shorter = Float32Array.from([9, 9, 9, 8, 8, 8, 7, 7, 7]);
      expect(tryUpdateStudioHybridDccGeometryInPlace(res, shorter, indices, cornerNormals)).toBe(false);
      expect(Array.from(res.geometry.getAttribute("position").array as Float32Array)).toEqual(Array.from(before));

      const viewportCore = readFileSync(resolve(import.meta.dirname, "./StudioHybridDccViewportCore.tsx"), "utf8");
      expect(viewportCore).toContain('selected && asset.renderSource !== "sculpt-preview"');
    } finally {
      res.dispose();
    }
  });
});
