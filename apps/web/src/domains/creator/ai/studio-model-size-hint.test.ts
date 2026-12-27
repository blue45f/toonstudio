import { openAsBlob } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createStudioBg3dMeshoptCompressedTriangleGlbFixture } from "../bg3d/studio-bg3d-meshopt.test-fixture";
import { STAGE_BUNDLE_DIMENSIONS } from "../bg3d/studio-stage-bundle-metrics";
import { readStudioModelSizeHint } from "./studio-model-size-hint";

const position = { type: "VEC3", count: 3, componentType: 5126, min: [0, 0, 0], max: [1, 2, 3] };
const triangle = { attributes: { POSITION: 0 } };
const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 2, -1, 1];

function model(overrides: Record<string, unknown> = {}) {
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: "2.0" }, accessors: [position], meshes: [{ primitives: [triangle] }],
    nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }], ...overrides,
  }));
  const padded = new Uint8Array(Math.ceil(json.length / 4) * 4).fill(32);
  padded.set(json);
  const header = new Uint32Array([0x46546c67, 2, 20 + padded.length, padded.length, 0x4e4f534a]);
  return new File([header, padded], "model.glb");
}

describe("개인 GLB의 장면 크기 추정", () => {
  it("압축된 메시의 본문은 읽지 않고 헤더와 JSON만 확인한다", async () => {
    const bytes = Uint8Array.from(createStudioBg3dMeshoptCompressedTriangleGlbFixture());
    const file = new File([bytes], "triangle.glb");
    const slice = vi.spyOn(file, "slice");
    const whole = vi.spyOn(file, "arrayBuffer");
    expect(await readStudioModelSizeHint(file)).toEqual({ widthMeters: 1, heightMeters: 1, depthMeters: 0 });
    expect(slice.mock.calls).toEqual([[0, 20], [20, 20 + new DataView(bytes.buffer).getUint32(12, true)]]);
    expect(whole).not.toHaveBeenCalled();
  });

  it("실제 옥탑방 GLB의 정규화 좌표와 노드 배율을 복원하면 실측 치수와 일치한다", async () => {
    const path = resolve(import.meta.dirname, "../../../../public/models/tripo3d-mcp/tripo_quad_seoul_rooftop_oktap.glb");
    const file = new File([await openAsBlob(path)], "rooftop.glb");
    const [width, height, depth] = STAGE_BUNDLE_DIMENSIONS["tripo-stage-seoul-rooftop-oktap"];
    const hint = await readStudioModelSizeHint(file);
    expect(hint?.widthMeters).toBeCloseTo(width, 5);
    expect(hint?.heightMeters).toBeCloseTo(height, 5);
    expect(hint?.depthMeters).toBeCloseTo(depth, 5);
  });

  it("활성 장면의 상위 배율과 하위 회전·이동을 합쳐 같은 메시의 여러 배치를 측정한다", async () => {
    const file = model({
      scene: 1, scenes: [{ nodes: [3] }, { nodes: [0] }],
      nodes: [
        { children: [1, 2], translation: [100, 5, 0], scale: [-2, 3, 1] },
        { mesh: 0, rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2] },
        { mesh: 0, matrix },
        { mesh: 0, translation: [1000, 0, 0] },
      ],
    });
    const hint = await readStudioModelSizeHint(file);
    expect(hint?.widthMeters).toBeCloseTo(10);
    expect(hint?.heightMeters).toBeCloseTo(12);
    expect(hint?.depthMeters).toBeCloseTo(4);
  });

  it("부호 있는 정규화 정수의 최솟값을 -1로 제한한다", async () => {
    const file = model({
      extensionsRequired: ["KHR_mesh_quantization"],
      accessors: [{ ...position, componentType: 5120, normalized: true, min: [-128, -127, 0], max: [127, 127, 127] }],
    });
    expect(await readStudioModelSizeHint(file)).toEqual({ widthMeters: 2, heightMeters: 2, depthMeters: 1 });
  });

  it.each([
    { nodes: [{ mesh: 0, matrix, scale: [1, 1, 1] }] },
    { nodes: [{ mesh: 0, matrix: [1, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }] },
    { nodes: [{ mesh: 0, rotation: [0, 0, 0, 0] }] },
    { nodes: [{ mesh: 0, skin: 0 }] },
    { animations: [{ channels: [{}] }] },
    { extensionsRequired: ["KHR_draco_mesh_compression"] },
    { nodes: [{ mesh: 0, extensions: { EXT_mesh_gpu_instancing: {} } }] },
    { nodes: [{ mesh: 0, children: [0] }] },
    { nodes: [{ mesh: 0, children: [1, 1] }, { mesh: 0 }] },
    { nodes: [{ mesh: 0, children: [99] }] },
    { meshes: [{ primitives: [triangle, { ...triangle, targets: [{ POSITION: 0 }] }] }] },
    { accessors: [{ ...position, min: [2, 1, 3] }] },
    { accessors: [{ ...position, max: undefined }] },
    { accessors: [{ ...position, max: [1, 0, 1] }] },
    { accessors: [{ ...position, componentType: 5121, normalized: true, max: [256, 1, 2] }] },
    { images: [{ uri: "external.png" }] },
    { buffers: [{ uri: "external.bin" }] },
  ])("경계가 불확실하거나 손상되면 모델 전체의 치수 제안을 생략한다 (#%#)", async overrides => {
    expect(await readStudioModelSizeHint(model(overrides))).toBeUndefined();
  });

  it("노드 수와 깊이, 메시 반복 횟수를 제한한다", async () => {
    const deep = Array.from({ length: 65 }, (_, index) => index === 64 ? { mesh: 0 } : { children: [index + 1] });
    expect(await readStudioModelSizeHint(model({ nodes: deep }))).toBeUndefined();
    expect(await readStudioModelSizeHint(model({ nodes: Array(1025).fill({ mesh: 0 }) }))).toBeUndefined();
    const repeated = model({
      scenes: [{ nodes: [0, 1] }], nodes: [{ mesh: 0 }, { mesh: 0 }],
      meshes: [{ primitives: Array(513).fill(triangle) }],
    });
    expect(await readStudioModelSizeHint(repeated)).toBeUndefined();
  });

  it("JSON이 4 MiB를 넘거나 잘린 파일은 추가로 읽지 않는다", async () => {
    const length = 4 * 1024 * 1024 + 4;
    for (const size of [length, 4]) {
      const header = new Uint32Array([0x46546c67, 2, 20 + size, size === length ? size : 8, 0x4e4f534a]);
      const file = new File([header, new Uint8Array(size)], "model.glb");
      const slice = vi.spyOn(file, "slice");
      expect(await readStudioModelSizeHint(file)).toBeUndefined();
      expect(slice.mock.calls).toEqual([[0, 20]]);
    }
  });
});
