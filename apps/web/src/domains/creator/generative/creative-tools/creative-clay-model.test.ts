import { Box3, Mesh, MeshStandardMaterial, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { CLAY_LIMITS, checkClayFileSize, loadClayGroup, releaseClayGeometry } from "./creative-clay-model";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ translateBilingualPair: (_: string, ko: string) => ko }));

/** 2×1 직각 삼각형과 16비트 인덱스를 포함한 최소 GLB. */
function triangle(overrides: Record<string, unknown> = {}, last = 2) {
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: "2.0" },
    buffers: [{ byteLength: 42 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }, { buffer: 0, byteOffset: 36, byteLength: 6 }],
    accessors: [{ type: "VEC3", componentType: 5126, count: 3, bufferView: 0 },
      { type: "SCALAR", componentType: 5123, count: 3, bufferView: 1 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    nodes: [{ mesh: 0 }], scene: 0, scenes: [{ nodes: [0] }], ...overrides,
  }));
  const padded = Math.ceil(json.length / 4) * 4;
  const bytes = new Uint8Array(28 + padded + 44);
  const view = new DataView(bytes.buffer);
  [0x46546c67, 2, bytes.length, padded, 0x4e4f534a].forEach((value, i) => view.setUint32(i * 4, value, true));
  bytes.fill(32, 20, 20 + padded);
  bytes.set(json, 20);
  view.setUint32(20 + padded, 44, true);
  view.setUint32(24 + padded, 0x004e4942, true);
  [0, 0, 0, 2, 0, 0, 0, 1, 0].forEach((value, i) => view.setFloat32(28 + padded + i * 4, value, true));
  [0, 1, last].forEach((value, i) => view.setUint16(64 + padded + i * 2, value, true));
  return bytes;
}

describe("정적 GLB 클레이 변환", () => {
  it("부모 변환과 메시 재사용을 보존해 중심을 맞추고 법선과 인덱스를 준비한다", () => {
    const material = new MeshStandardMaterial();
    const bytes = triangle({ nodes: [
      { children: [1, 2], translation: [3, -2, 0], scale: [2, 1, 1] },
      { mesh: 0 }, { mesh: 0, translation: [4, 0, 0] },
    ] });
    const snapshot = bytes.slice();
    const model = loadClayGroup(bytes, material);
    expect(model.children).toHaveLength(2);
    const bounds = new Box3().setFromObject(model);
    expect(bounds.getCenter(new Vector3()).length()).toBeLessThan(1e-6);
    const size = bounds.getSize(new Vector3());
    expect(size.x / size.y).toBeCloseTo(12);
    expect(size.length()).toBeCloseTo(2);
    const part = model.children[0];
    if (!(part instanceof Mesh)) throw new Error("클레이 메시가 없어요.");
    expect(part.material).toBe(material);
    expect(part.geometry.getAttribute("normal").getZ(0)).toBeCloseTo(1);
    expect(part.geometry.index?.count).toBe(3);
    const released = vi.fn();
    part.geometry.addEventListener("dispose", released);
    releaseClayGeometry(model);
    expect(released).toHaveBeenCalledOnce();
    expect(model.children).toHaveLength(0);
    expect(bytes).toEqual(snapshot);
    material.dispose();
  });

  it("원본과 중첩된 확장 속성의 외부 리소스를 해독하거나 가져오지 않는다", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    try {
      const material = new MeshStandardMaterial();
      for (const extra of [
        { images: [{ uri: "https://example.invalid/texture.png" }] },
        { extensions: { custom: { uri: "data:image/svg+xml;base64,AAAA" } } },
        { buffers: [{ uri: "https://example.invalid/model.bin", byteLength: 42 }] },
      ]) expect(() => loadClayGroup(triangle(extra), material)).toThrow();
      expect(fetch).not.toHaveBeenCalled();
      material.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("순환·다중 부모·범위 밖 인덱스·비유한 정점과 스킨을 거절한다", () => {
    const material = new MeshStandardMaterial();
    const damaged = triangle();
    new DataView(damaged.buffer).setFloat32(damaged.length - 44, NaN, true);
    for (const file of [
      triangle({ nodes: [{ children: [0], mesh: 0 }] }),
      triangle({ nodes: [{ children: [1, 1] }, { mesh: 0 }] }),
      triangle({}, 3), damaged,
      triangle({ nodes: [{ mesh: 0, skin: 0 }] }),
      triangle({ meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 1 }] }] }),
      triangle({ nodes: [{ mesh: 0, scale: [1, 0, 1] }] }),
    ]) expect(() => loadClayGroup(file, material)).toThrow();
    material.dispose();
  });

  it("읽기 전 파일 크기와 반복 배치의 누적 그리기 상한을 검사한다", () => {
    expect(() => checkClayFileSize(CLAY_LIMITS.bytes)).not.toThrow();
    expect(() => checkClayFileSize(CLAY_LIMITS.bytes + 1)).toThrow();
    const nodes = Array.from({ length: CLAY_LIMITS.draws + 1 }, () => ({ mesh: 0 }));
    const material = new MeshStandardMaterial();
    expect(() => loadClayGroup(triangle({ nodes, scenes: [{ nodes: nodes.map((_, i) => i) }] }), material)).toThrow(/삼각형/u);
    material.dispose();
  });
});
