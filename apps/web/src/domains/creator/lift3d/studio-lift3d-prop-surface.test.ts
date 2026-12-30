import { describe, expect, it } from "vitest";

import { readStudioVrmExportGlb } from "../vrm/studio-vrm-export-glb-container";
import type { StudioLift3dSourceImage } from "./studio-lift3d-contract";
import { buildStudioLift3dGeometry } from "./studio-lift3d-mesh";
import { liftStudioImageTo3d, liftStudioImageTo3dGlb, STUDIO_LIFT3D_PRESETS } from "./studio-lift3d-pipeline";
import { buildStudioLift3dRenderBuffers } from "./studio-lift3d-render-buffers";
import { discImage, encodeTestPng, flatImage, opaqueSquareImage, verticalGradientImage } from "./studio-lift3d.test-fixture";

function prop(source: StudioLift3dSourceImage, resolution = 48) {
  const result = liftStudioImageTo3d(source, { subject: "prop", resolution });
  if (!result.ok) throw new Error(result.detail);
  return result.value;
}

function frame(thickness: number) {
  const image = flatImage(32, { r: 32, g: 41, b: 56, a: 0 });
  for (let y = 4; y <= 27; y += 1) {
    for (let x = 4; x <= 27; x += 1) {
      if (Math.min(x - 4, 27 - x, y - 4, 27 - y) < thickness) image.pixels[(y * 32 + x) * 4 + 3] = 255;
    }
  }
  return image;
}

describe("소품의 실루엣과 뒷면", () => {
  it("대각선 계단만 움직이고 사각형 수, 접지 높이와 부피 범위를 지킨다", () => {
    const { mask, depth, geometry, metrics } = prop(discImage(48));
    const preset = STUDIO_LIFT3D_PRESETS.prop;
    const raw = buildStudioLift3dGeometry(mask, depth, {
      mode: "inflate", targetHeight: preset.targetHeight, depthScale: preset.depthScale,
    });
    if (!raw.ok) throw new Error(raw.detail);
    expect(geometry.quadCount).toBe(raw.value.quadCount);
    expect(geometry.mesh.vertices.length).toBe(raw.value.mesh.vertices.length);
    expect(geometry.bounds).toEqual(raw.value.bounds);
    expect(geometry.bounds.min.y).toBeCloseTo(0);
    expect(geometry.bounds.max.y).toBeCloseTo(preset.targetHeight);
    const moved = geometry.mesh.vertices.filter(({ position }, index) => {
      const before = raw.value.mesh.vertices[index]?.position;
      return before?.x !== position.x || before?.y !== position.y;
    });
    expect(moved.length).toBeGreaterThan(20);
    expect(moved.length).toBeLessThan(geometry.mesh.vertices.length / 2);
    expect(metrics.closed).toBe(true);
    expect(metrics.triangleCount).toBe(geometry.quadCount * 2);
  });

  it("직선과 직각은 고정하고 두 칸 너비의 테두리와 그 안의 구멍을 모두 남긴다", () => {
    const { geometry, mask, metrics } = prop(frame(2));
    expect(metrics).toMatchObject({ boundaryEdgeCount: 0, topologyErrorCount: 0, closed: true });
    expect(mask.cells[16 * 32 + 16]).toBe(0);
    expect(mask.cells[4 * 32 + 16]).toBe(1);
    const front = geometry.uvs.filter((_, i) => i % 2 === 0);
    expect(front.every(({ u, v }) => Number.isInteger(u * 32 - 0.5) && Number.isInteger(v * 32 - 0.5))).toBe(true);
    // 사각형 한 줄의 고리로 앞뒤 88면씩, 바깥벽 92면과 안쪽 벽 84면만 필요하다.
    expect(geometry.quadCount).toBe(88 * 2 + 92 + 84);
  });

  it("정면의 진한 글씨가 뒷면에 비치지 않고 뒤판 전체가 실제 바탕색을 쓴다", () => {
    const image = discImage(48);
    for (let y = 16; y < 32; y += 1) {
      for (let x = 21; x < 27; x += 1) image.pixels.set([9, 12, 15, 255], (y * 48 + x) * 4);
    }
    const { geometry } = prop(image);
    const uv = geometry.uvs[1];
    if (!uv) throw new Error("뒷면 정점 누락");
    const pixel = (Math.floor(uv.v * 48) * 48 + Math.floor(uv.u * 48)) * 4;
    expect(Array.from(image.pixels.slice(pixel, pixel + 4))).toEqual([220, 90, 60, 255]);
    expect(geometry.uvs.every((p, i) => i % 2 === 0 || (p.u === uv.u && p.v === uv.v))).toBe(true);
    expect(geometry.uvs[0]).not.toEqual(geometry.uvs[2]);
  });

  it("축소 격자의 중앙이 투명해도 원본의 불투명 픽셀에서 뒤판 색을 가져온다", () => {
    const image = discImage(96);
    for (let y = 2; y < 96; y += 4) {
      for (let x = 2; x < 96; x += 4) image.pixels[(y * 96 + x) * 4 + 3] = 0;
    }
    const uv = prop(image, 24).geometry.uvs[1];
    if (!uv) throw new Error("뒷면 정점 누락");
    expect(image.pixels[(Math.floor(uv.v * 96) * 96 + Math.floor(uv.u * 96)) * 4 + 3]).toBe(255);
  });

  it("투명도가 없는 원화는 배경과 같은 내부 색을 구멍으로 오인하지 않는다", () => {
    const { geometry, mask, metrics } = prop(opaqueSquareImage(48));
    expect(mask.mode).toBe("key");
    expect(mask.cells[24 * 48 + 24]).toBe(1);
    expect(geometry.propRim?.length).toBeGreaterThan(0);
    expect(metrics.closed).toBe(true);
  });

  it("옆벽의 UV만 분리하고 법선과 위치는 봉합선의 원래 값과 일치한다", () => {
    const { geometry, metrics } = prop(discImage(40));
    const buffers = buildStudioLift3dRenderBuffers(geometry);
    const vertices = geometry.mesh.vertices.length;
    const rim = geometry.propRim ?? [];
    expect(rim.length).toBeGreaterThan(0);
    expect(buffers.vertexCount).toBe(metrics.vertexCount);
    expect(buffers.vertexCount).toBe(vertices + rim.length);
    const used = new Set(buffers.indices);
    for (const [i, rear] of rim.entries()) {
      const target = vertices + i;
      expect(used.has(target)).toBe(true);
      expect(used.has(rear)).toBe(true);
      for (const values of [buffers.normals, buffers.positions]) {
        expect(values.slice(target * 3, target * 3 + 3)).toEqual(values.slice(rear * 3, rear * 3 + 3));
      }
      expect(buffers.uvs.slice(target * 2, target * 2 + 2)).toEqual(buffers.uvs.slice((rear - 1) * 2, rear * 2));
    }
    expect(buffers.normals.every(Number.isFinite)).toBe(true);
  });

  it.each([discImage(48), frame(2), frame(5)])("면이 뒤집히거나 내부에 벽이 생기지 않는다", source => {
    const { geometry, metrics } = prop(source);
    const { positions, indices, triangleCount } = buildStudioLift3dRenderBuffers(geometry);
    const count = geometry.mesh.vertices.length;
    let front = 0;
    let rear = 0;
    let sides = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] ?? -1;
      const b = indices[i + 1] ?? -1;
      const c = indices[i + 2] ?? -1;
      const diff = (j: number, axis: number) => (positions[j * 3 + axis] ?? NaN) - (positions[a * 3 + axis] ?? NaN);
      const z = diff(b, 0) * diff(c, 1) - diff(b, 1) * diff(c, 0);
      if (Math.max(a, b, c) >= count) {
        if (z !== 0) throw new Error("옆면 투영 불일치");
        sides++;
      } else if (a % 2 === 0 && z > 0) front++;
      else if (a % 2 === 1 && z < 0) rear++;
      else throw new Error("삼각형 방향이 뒤집히거나 면적이 사라졌습니다");
    }
    expect(front).toBeGreaterThan(0);
    expect(rear).toBe(front);
    expect(sides).toBe((geometry.propRim?.length ?? 0) * 2);
    expect(triangleCount).toBe(metrics.triangleCount);
    expect(metrics.closed).toBe(true);
  });

  it("비대칭 손잡이와 원화는 함께 반전하고 법선과 앞면을 장면 조명에 맞게 유지한다", () => {
    const image = frame(4);
    for (let y = 6; y < 11; y++) for (let x = 4; x < 9; x++) image.pixels[(y * 32 + x) * 4 + 3] = 0;
    function build(mirrorX: boolean) {
      const result = liftStudioImageTo3dGlb(image, { subject: "prop", resolution: 32 }, {
        name: "손잡이", unlit: false, mirrorX, texture: { mimeType: "image/png", bytes: encodeTestPng(image) },
      });
      if (!result.ok) throw new Error(result.detail);
      return result.value;
    }
    const { buffers: a } = build(false);
    const reflected = build(true);
    const b = reflected.buffers;
    const { min, max } = reflected.lift.geometry.bounds;
    expect(a.uvs).toEqual(b.uvs);
    expect(a.vertexCount).toBe(b.vertexCount);
    expect(a.triangleCount).toBe(b.triangleCount);
    const flip = (index: number) => index % 3 === 0 ? index : index % 3 === 1 ? index + 1 : index - 1;
    expect(b.indices.every((x, i) => x === a.indices[flip(i)])).toBe(true);
    expect(b.positions.every((x, i) => i % 3 !== 0
      ? x === a.positions[i] : Math.abs(x + a.positions[i] - min.x - max.x) < 1e-6)).toBe(true);
    expect(b.normals.every((x, i) => x === (i % 3 === 0 ? -a.normals[i] : a.normals[i]))).toBe(true);
    const { binary, json } = readStudioVrmExportGlb(reflected.glb.bytes);
    expect(Array.from(new Float32Array(binary.buffer, binary.byteOffset, b.positions.length))).toEqual(Array.from(b.positions));
    expect(json.materials).toEqual([expect.not.objectContaining({ extensions: expect.anything() })]);
    expect(build(false).buffers.positions).toEqual(a.positions);
  });

  it("반투명 선을 자르는 기준과 정점 수를 GLB에도 반영하고 출력이 반복 가능하다", () => {
    const image = discImage(32, 0.4, { r: 12, g: 20, b: 40, a: 100 });
    const build = () => liftStudioImageTo3dGlb(image, { subject: "prop" }, {
      name: "반투명", texture: { mimeType: "image/png", bytes: encodeTestPng(image) },
    });
    const a = build();
    const b = build();
    if (!a.ok || !b.ok) throw new Error("소품 출력 실패");
    expect(a.value.glb.bytes).toEqual(b.value.glb.bytes);
    expect(a.value.glb.metrics.vertexCount).toBe(a.value.lift.metrics.vertexCount);
    expect(readStudioVrmExportGlb(a.value.glb.bytes).json.materials).toEqual([
      expect.objectContaining({ alphaMode: "MASK", alphaCutoff: 0.34 }),
    ]);
  });

  it("캐릭터와 배경, 시차 카드에는 소품 전용 후면 처리를 적용하지 않는다", () => {
    const source = verticalGradientImage(32);
    for (const subject of ["character", "background", "prop"] as const) {
      const built = liftStudioImageTo3d(source, {
        subject, maskMode: "full", depthProfile: "relief", layerBands: subject === "prop" ? 3 : 1,
      });
      if (!built.ok) throw new Error(built.detail);
      const { geometry, metrics } = built.value;
      expect(geometry.propRim).toBeUndefined();
      expect(buildStudioLift3dRenderBuffers(geometry).vertexCount).toBe(metrics.vertexCount);
      expect(geometry.uvs[0]).toEqual(geometry.uvs[1]);
    }
  });
});
