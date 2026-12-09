import { describe, expect, it } from "vitest";

import { createStudioDepthNormalRaster } from "./studio-depth-normal-map";
import { refineStudioDepthNormalField, type StudioDepthNormalRefinementField } from "./studio-depth-normal-refinement";

const signal = () => new AbortController().signal;
function plane(width: number, height: number, x = 0, y = 0): StudioDepthNormalRefinementField {
  const normals = new Float32Array(width * height * 3);
  for (let offset = 0; offset < normals.length; offset += 3) normals.set([x, y, Math.sqrt(1 - x * x - y * y)], offset);
  return { width, height, normals };
}
function vector(field: StudioDepthNormalRefinementField, index: number) {
  return Array.from(field.normals.slice(index * 3, index * 3 + 3));
}
function dot(a: number[], b: number[]) {
  return (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0);
}
function expectUnit(field: StudioDepthNormalRefinementField) {
  for (let index = 0; index < field.width * field.height; index += 1) {
    const v = vector(field, index);
    expect(v.every(Number.isFinite)).toBe(true);
    expect(Math.hypot(...v)).toBeCloseTo(1, 6);
  }
}

describe("깊이 노멀의 명시적 정면 보정·디테일", () => {
  it("두 옵션을 끄면 원본 필드와 기존 RGB 바이트를 유지한다", async () => {
    const field = plane(3, 2, 0.6);
    const before = field.normals.slice();
    expect(await refineStudioDepthNormalField(field, { calibration: false, detail: false }, signal())).toBe(field);
    const original = await createStudioDepthNormalRaster(field, 5, 4, signal());
    const disabled = await createStudioDepthNormalRaster(field, 5, 4, signal(), { calibration: false, detail: false });
    expect(disabled.data).toEqual(original.data);
    expect(field.normals).toEqual(before);
  });

  it("마스크 안 평균 기울기를 정면으로 맞추면서 법선 사이 각도와 원본을 보존한다", async () => {
    const field: StudioDepthNormalRefinementField = {
      width: 4, height: 1, mask: new Uint8Array([0, 1, 1, 1]),
      normals: new Float32Array([0, 0, 1, 0.4, 0, Math.sqrt(0.84), 0.6, 0, 0.8, 0.8, 0, 0.6]),
    };
    const before = field.normals.slice();
    const result = await refineStudioDepthNormalField(field, { calibration: true, detail: false }, signal());
    expect(vector(result, 0)).toEqual(vector(field, 0));
    expect((result.normals[3] ?? 0) + (result.normals[6] ?? 0) + (result.normals[9] ?? 0)).toBeCloseTo(0, 6);
    expect(dot(vector(result, 1), vector(result, 3))).toBeCloseTo(dot(vector(field, 1), vector(field, 3)), 6);
    expect(result.mask).toBe(field.mask);
    expect(field.normals).toEqual(before);
    expectUnit(result);
  });

  it("정확히 뒤를 향하는 평균 방향도 NaN 없이 정면으로 보정한다", async () => {
    const field = { width: 1, height: 1, normals: new Float32Array([0, 0, -1]) };
    const result = await refineStudioDepthNormalField(field, { calibration: true, detail: false }, signal());
    expect(vector(result, 0)).toEqual([0, 0, 1]);
    expectUnit(result);
  });

  it("디테일은 균일한 기울기를 유지하고 작은 국소 굴곡을 더 뚜렷하게 한다", async () => {
    const uniform = plane(3, 3, 0.4);
    const unchanged = await refineStudioDepthNormalField(uniform, { calibration: false, detail: true }, signal());
    for (let i = 0; i < uniform.normals.length; i += 1) expect(unchanged.normals[i]).toBeCloseTo(uniform.normals[i] ?? 0, 6);
    const bump = plane(3, 3);
    bump.normals.set([0.25, 0, Math.sqrt(1 - 0.25 ** 2)], 4 * 3);
    const result = await refineStudioDepthNormalField(bump, { calibration: false, detail: true }, signal());
    expect(result.normals[4 * 3]).toBeGreaterThan(bump.normals[4 * 3] ?? 0);
    expectUnit(result);
  });

  it("큰 방향 경계와 마스크 밖의 평면을 섞어 새 굴곡을 만들지 않는다", async () => {
    const edge = { width: 2, height: 1, normals: new Float32Array([0, 0, 1, 1, 0, 0]) };
    const edged = await refineStudioDepthNormalField(edge, { calibration: false, detail: true }, signal());
    expect(edged.normals).toEqual(edge.normals);
    const masked = { ...plane(3, 3), mask: new Uint8Array(9) };
    masked.mask[4] = 1;
    masked.normals.set([0.25, 0, Math.sqrt(1 - 0.25 ** 2)], 4 * 3);
    const result = await refineStudioDepthNormalField(masked, { calibration: false, detail: true }, signal());
    for (let i = 0; i < masked.normals.length; i += 1) expect(result.normals[i]).toBeCloseTo(masked.normals[i] ?? 0, 6);
    expectUnit(result);
  });

  it("보정된 법선이 실제 원본 크기 RGB 래스터에 반영된다", async () => {
    const field = plane(2, 1, 0.6);
    const original = await createStudioDepthNormalRaster(field, 7, 3, signal());
    const calibrated = await createStudioDepthNormalRaster(field, 7, 3, signal(), { calibration: true, detail: false });
    expect([calibrated.width, calibrated.height]).toEqual([7, 3]);
    expect(calibrated.data).not.toEqual(original.data);
    for (let offset = 0; offset < calibrated.data.length; offset += 4) {
      expect(Math.abs((calibrated.data[offset] ?? 0) - 128)).toBeLessThanOrEqual(1);
      expect(Math.abs((calibrated.data[offset + 1] ?? 0) - 128)).toBeLessThanOrEqual(1);
      expect(calibrated.data[offset + 2]).toBe(255);
      expect(calibrated.data[offset + 3]).toBe(255);
    }
  });

  it("두 옵션을 함께 적용해도 입력을 수정하지 않고 유효한 단위 법선을 만든다", async () => {
    const field = plane(5, 3, 0.3, 0.2);
    field.normals.set([0.5, 0.2, Math.sqrt(0.71)], 7 * 3);
    const before = field.normals.slice();
    const result = await refineStudioDepthNormalField(field, { calibration: true, detail: true }, signal());
    expectUnit(result);
    expect(result.normals).not.toEqual(before);
    expect(field.normals).toEqual(before);
  });

  it("손상된 법선·마스크·상한 초과 입력을 평면으로 대체하지 않는다", async () => {
    const invalid = [
      { width: 1, height: 1, normals: new Float32Array([0, 0, 0]) },
      { width: 1, height: 1, normals: new Float32Array([0, Number.NaN, 1]) },
      { width: 1, height: 1, normals: new Float32Array([0, 0, 1]), mask: new Uint8Array(2) },
      { width: 2_049, height: 2_048, normals: new Float32Array(3) },
    ];
    for (const field of invalid) {
      await expect(refineStudioDepthNormalField(field, { calibration: true, detail: true }, signal())).rejects.toThrow("normal-vector");
    }
  });

  it("변환 중 취소하면 입력을 보존하고 늦은 보정 결과를 반환하지 않는다", async () => {
    const field = plane(64, 64, 0.2);
    const before = field.normals.slice();
    const controller = new AbortController();
    const pending = refineStudioDepthNormalField(field, { calibration: true, detail: true }, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(field.normals).toEqual(before);
  });
});
