import { createStudioBg3dSkpGeometryCleanup } from "./studio-bg3d-skp-geometry-cleanup";
import { describe, expect, it } from "vitest";

import { StudioBg3dSkpParseError } from "./studio-bg3d-skp-contract";
import {
  removeStudioBg3dSkpDuplicateTriangles,
  STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT,
} from "./studio-bg3d-skp-duplicate-triangles";
import type { StudioBg3dSkpPrimitive } from "./studio-bg3d-skp-mesh-merge";

function triangles(copies = 2): StudioBg3dSkpPrimitive {
  const positions = new Float32Array(9 * copies), normals = new Float32Array(9 * copies);
  const uvs = new Float32Array(6 * copies), indices = new Uint32Array(3 * copies);
  for (let i = 0; i < copies; i += 1) {
    positions.set([0, 0, 0, 1, 0, 0, 0, 1, 0], i * 9);
    normals.set([0, 0, 1, 0, 0, 1, 0, 0, 1], i * 9);
    uvs.set([0, 0, 1, 0, 0, 1], i * 6);
    indices.set([i * 3, i * 3 + 1, i * 3 + 2], i * 3);
  }
  return { positions, normals, uvs, indices, materialIndex: 2, geomName: "간판", skpTag: "외벽" };
}

describe("SKP 불투명 프리미티브의 중복 삼각형 정리", () => {
  it("정점 번호와 순환 시작점이 달라도 첫 면을 남기고 뒷면과 입력 순서·속성을 보존한다", () => {
    const input = Object.freeze({ ...triangles(3),
      indices: new Uint32Array([1, 2, 0, 4, 3, 5, 3, 4, 5, 8, 6, 7, 0, 1, 2]) });
    const before = structuredClone(input);
    const result = removeStudioBg3dSkpDuplicateTriangles(input);
    expect(result.removedTriangles).toBe(3);
    expect(result.skipped).toBe(false);
    expect(result.primitive).toEqual({ ...input, indices: new Uint32Array([1, 2, 0, 4, 3, 5]) });
    expect(result.primitive.indices.buffer.byteLength).toBe(6 * Uint32Array.BYTES_PER_ELEMENT);
    expect(result.primitive.positions).toBe(input.positions);
    expect(result.primitive.normals).toBe(input.normals);
    expect(result.primitive.uvs).toBe(input.uvs);
    expect(input).toEqual(before);
    expect(removeStudioBg3dSkpDuplicateTriangles(result.primitive).primitive).toBe(result.primitive);
  });

  it("공유 버퍼에서 위치 배열의 시작점과 길이를 지키고 부호 있는 0도 같은 좌표로 본다", () => {
    const input = triangles();
    const buffer = new Float32Array(input.positions.length + 8).fill(99);
    buffer.set(input.positions, 5);
    const positions = buffer.subarray(5, 5 + input.positions.length);
    positions[9] = -0;
    const result = removeStudioBg3dSkpDuplicateTriangles({ ...input, positions });
    expect(result.primitive.indices).toEqual(new Uint32Array([0, 1, 2]));
    expect(result.primitive.positions).toBe(positions);
    expect(positions[9]).toBe(-0);
  });

  it.each(["positions", "normals", "uvs"] as const)("두 번째 면의 %s 한 성분만 달라도 보존한다", (key) => {
    const input = triangles();
    input[key][input[key].length / 2] = 1e-10;
    const result = removeStudioBg3dSkpDuplicateTriangles(input);
    expect(result).toEqual({ primitive: input, removedTriangles: 0, skipped: false });
    expect(result.primitive).toBe(input);
  });

  it("동일 위치에 UV가 다른 면이 먼저 있어도 충돌 목록에서 정확히 일치한 면만 제거한다", () => {
    const input = triangles(3);
    input.uvs[6] = 0.125;
    const result = removeStudioBg3dSkpDuplicateTriangles(input);
    expect(result.primitive.indices).toEqual(new Uint32Array([0, 1, 2, 3, 4, 5]));
    expect(result.removedTriangles).toBe(1);
  });

  it("반대 방향·부분 겹침과 퇴화 삼각형은 보존한다", () => {
    const input = { ...triangles(4), indices: new Uint32Array([
      0, 1, 2, 3, 5, 4, 6, 7, 8, 9, 10, 11, 10, 11, 9, 0, 0, 1, 0, 0, 1,
    ]) };
    input.positions[18] = 0.25;
    input.positions.set([0, 0, 0, 1, 0, 0, 2, 0, 0], 27);
    expect(removeStudioBg3dSkpDuplicateTriangles(input).primitive).toBe(input);
  });

  it("다른 프리미티브나 태그·재질의 면은 같은 정점 배열을 공유해도 서로 영향을 주지 않는다", () => {
    const shared = triangles(1);
    for (const input of [shared, { ...shared, skpTag: "창문" }, { ...shared, materialIndex: 4 }]) {
      expect(removeStudioBg3dSkpDuplicateTriangles(input).primitive).toBe(input);
    }
  });

  it("손상된 정점 참조와 속성 배열 길이는 정리 전에 거절한다", () => {
    const input = triangles();
    expect(() => removeStudioBg3dSkpDuplicateTriangles({ ...input, uvs: input.uvs.subarray(2) }))
      .toThrow(StudioBg3dSkpParseError);
    input.indices[5] = 6;
    expect(() => removeStudioBg3dSkpDuplicateTriangles(input)).toThrow(StudioBg3dSkpParseError);
  });

  it("유한하지 않은 속성은 중복으로 판정하지 않는다", () => {
    const input = triangles();
    input.uvs[0] = input.uvs[6] = Number.POSITIVE_INFINITY;
    expect(removeStudioBg3dSkpDuplicateTriangles(input).primitive).toBe(input);
  });

  it("삼각형 예산 경계까지 검사하고 초과하면 입력을 그대로 돌려준다", () => {
    const indices = new Uint32Array((STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT + 1) * 3);
    for (let i = 0; i < indices.length; i += 1) indices[i] = i % 3;
    const input = { ...triangles(1), indices };
    const atLimit = removeStudioBg3dSkpDuplicateTriangles({ ...input, indices: indices.subarray(0, -3) });
    expect(atLimit.removedTriangles).toBe(STUDIO_BG3D_SKP_DUPLICATE_TRIANGLE_LIMIT - 1);
    expect(atLimit.primitive.indices).toEqual(new Uint32Array([0, 1, 2]));
    const overLimit = removeStudioBg3dSkpDuplicateTriangles(input);
    expect(overLimit.skipped).toBe(true);
    expect(overLimit.primitive).toBe(input);
    expect(overLimit.removedTriangles).toBe(0);
  });

  it("충돌 후보가 너무 많으면 앞에서 발견한 중복도 적용하지 않는다", () => {
    const input = triangles(40);
    for (let i = 2; i < 40; i += 1) input.uvs[6 * i] = i;
    const result = removeStudioBg3dSkpDuplicateTriangles(input);
    expect(result.skipped).toBe(true);
    const cleanup = createStudioBg3dSkpGeometryCleanup(
      [null, null, { pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1] } }], input.indices.length,
    );
    expect(cleanup.clean(input, {})).toBe(input);
    expect(cleanup.skipped).toBe(true);
    expect(cleanup.removed).toBe(0);
    expect(result.primitive).toBe(input);
    expect(result.removedTriangles).toBe(0);
  });
});
