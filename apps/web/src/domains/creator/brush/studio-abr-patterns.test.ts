import { describe, expect, it, vi } from "vitest";

import { readStudioAbr } from "./studio-abr-patterns";
import { studioBrushGrainTextureView } from "./studio-brush-grain-texture-edit";
import { resolveStudioBrushGrainTileTexels } from "./studio-brush-grain-tile";
import {
  studioAbrBytes,
  type AbrBytesBrush,
  type AbrBytesPattern,
} from "../__fixtures__/studio-abr-bytes.test-support";
import { STUDIO_CRDT_METADATA_MAX_BYTES } from "../live/studio-crdt-document-constants";
import { parseStudioAbrBuffer } from "../studio-abr-import";

const tip = { id: "tip", width: 8, height: 8, alpha: new Uint8Array(64).fill(255) };

/** 왼쪽 위에서 오른쪽 아래로 밝아지는 48×32 무늬. 가로세로나 줄 차례가 바뀌면 달라진다. */
const paper: AbrBytesPattern = {
  id: "Paper-A", width: 48, height: 32,
  gray: Uint8Array.from({ length: 48 * 32 }, (_, index) => 40 + (index % 48) * 2 + Math.floor(index / 48) * 3),
};

async function importBrushes(brushes: readonly AbrBytesBrush[], patterns: readonly AbrBytesPattern[]) {
  const result = await parseStudioAbrBuffer(studioAbrBytes({ samples: [tip], brushes, patterns }).buffer.slice(0) as ArrayBuffer);
  return result.brushes.map(({ snapshot, approximatedFeatures }) => ({ grain: snapshot.brushDynamics.grain, snapshot, approximatedFeatures }));
}

const brush = (texture: NonNullable<AbrBytesBrush["texture"]>): AbrBytesBrush => ({ name: `질감 ${texture.patternId}`, sampleId: "tip", texture });

function patternVmal(bytes: Uint8Array, index = 0): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let record = String.fromCharCode(...bytes).indexOf("8BIMpatt") + 12;
  for (let preceding = 0; preceding < index; preceding += 1) record += 4 + Math.ceil(view.getUint32(record) / 4) * 4;
  const name = record + 4 + 12;
  const id = name + 4 + view.getUint32(name) * 2;
  return id + 1 + view.getUint8(id);
}

const emptyAbr = () => ({ brushes: [], patterns: [], samples: [] });

function emptyPatternRecords(count: number): Uint8Array {
  const bytes = new Uint8Array(4 + 12 + count * 4);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 6); view.setUint16(2, 2);
  bytes.set(new TextEncoder().encode("8BIMpatt"), 4);
  view.setUint32(12, count * 4);
  return bytes;
}

describe("포토샵 브러시 파일의 무늬", () => {
  it.each<[string, Partial<AbrBytesPattern>]>([
    ["비압축 회색조", {}],
    ["줄 압축 회색조", { runLength: true }],
    ["인덱스 색", { colorMode: 2 }],
  ])("%s 무늬를 그대로 질감으로 쓴다", async (_name, form) => {
    const [imported] = await importBrushes([brush({ patternId: "Paper-A", scale: 100, depth: 80 })], [{ ...paper, ...form }]);
    const { grain, approximatedFeatures } = imported!;
    expect(grain.tile).toMatchObject({ kind: "picture", width: 48, height: 32 });
    const { texels } = resolveStudioBrushGrainTileTexels(grain.tile!);
    expect(Math.max(...texels.map((value, index) => Math.abs(value - paper.gray[index]!)))).toBeLessThan(8);
    expect(grain.amount).toBe(0.8);
    expect(approximatedFeatures).toEqual([]);
  });

  it.each([[100, 48], [50, 24], [300, 144]])("크기 %i%%는 무늬 1px이 문서 1px의 그 비율이라, 폭 48px 무늬가 %ipx가 된다", async (scale, width) => {
    const [imported] = await importBrushes([brush({ patternId: "Paper-A", scale })], [paper]);
    // 타일 한 장의 폭은 `scale`의 32배다.
    expect(imported!.grain.scale * 32).toBeCloseTo(width, 9);
  });

  it("무늬의 밝기와 대비를 파일에 적힌 만큼만 바꾼다", async () => {
    const [plain, adjusted] = await importBrushes([
      brush({ patternId: "Paper-A" }), brush({ patternId: "Paper-A", brightness: -30, contrast: 1 }),
    ], [paper]);
    // 대비를 따로 키우지 않아야 «대비 0»인 브러시가 무늬를 원래 밝기로 만난다.
    expect(plain!.grain).toMatchObject({ contrast: 0, texture: { brightness: 0, contrast: 0 } });
    // 밝기의 범위는 -150~150이고 대비의 범위는 -50~100이다.
    expect(adjusted!.grain.texture).toMatchObject({ brightness: -0.2, contrast: 0.01 });
  });

  it("같은 무늬를 쓰는 브러시들은 타일도 같다", async () => {
    const [first, second] = await importBrushes([brush({ patternId: "Paper-A" }), brush({ patternId: "Paper-A", depth: 40 })], [paper]);
    expect(second!.grain.tile).toEqual(first!.grain.tile);
    expect(second!.grain.amount).toBe(0.4);
  });

  it.each<[string, Partial<AbrBytesPattern>]>([
    ["CMYK", { colorMode: 4 }],
    ["16비트", { depth: 16 }],
    ["줄 압축한 인덱스 색", { colorMode: 2, runLength: true }],
  ])("%s 무늬는 읽지 못해도 브러시와 나머지 무늬를 가져온다", async (_name, form) => {
    const [missing, good] = await importBrushes(
      [brush({ patternId: "Broken" }), brush({ patternId: "Paper-A" })],
      [{ ...paper, id: "Broken", ...form }, paper],
    );
    expect(good!.grain.tile).toMatchObject({ width: 48, height: 32 });
    expect(good!.approximatedFeatures).toEqual([]);
    // 무늬가 없으면 전처럼 절차적 노이즈로 그리고, 바꿔 그렸다고 알린다.
    expect(missing!.grain).not.toHaveProperty("tile");
    expect(missing!.grain.amount).toBe(1);
    expect(missing!.approximatedFeatures).toEqual(["texturePattern"]);
  });

  it("무늬의 길이가 구획보다 길게 적혀 있어도 구획 안에서 읽는다", async () => {
    const bytes = studioAbrBytes({ samples: [tip], brushes: [brush({ patternId: "Paper-A" })], patterns: [paper] });
    const record = String.fromCharCode(...bytes).indexOf("8BIMpatt") + 12;
    new DataView(bytes.buffer).setUint32(record, 0x00ff_ffff);
    const result = await parseStudioAbrBuffer(bytes.buffer.slice(0) as ArrayBuffer);
    expect(result.brushes.map(({ snapshot }) => snapshot.brushDynamics.grain.tile?.kind)).toEqual(["picture"]);
  });

  it("빈 무늬 레코드를 많이 적어도 무늬별 파서를 호출하지 않는다", () => {
    const read = vi.fn(emptyAbr);
    expect(readStudioAbr(emptyPatternRecords(2_048), read)).toEqual(emptyAbr());
    expect(read).toHaveBeenCalledTimes(1); // 무늬 대신 나머지 구획만 읽는다.
  });

  it("과도한 빈 구획은 검증되지 않은 원본 파서로 넘기지 않는다", () => {
    const bytes = new Uint8Array(4 + 4_097 * 12);
    const section = new TextEncoder().encode("8BIMdesc");
    for (let offset = 4; offset < bytes.length; offset += 12) bytes.set(section, offset);
    const read = vi.fn(emptyAbr);
    expect(() => readStudioAbr(bytes, read)).toThrow(/구획/u);
    expect(read).not.toHaveBeenCalled();
  });

  it.each(["VMAL", "채널"])("%s에 거대한 크기를 적은 작은 무늬는 디코더에 넘기지 않는다", (kind) => {
    const bytes = studioAbrBytes({ samples: [tip], brushes: [brush({ patternId: "Paper-A" })], patterns: [paper] });
    const vmal = patternVmal(bytes), view = new DataView(bytes.buffer);
    const bottom = kind === "VMAL" ? vmal + 16 : vmal + 28 + 20;
    view.setUint32(bottom, 65_536); view.setUint32(bottom + 4, 65_536);
    const read = vi.fn(emptyAbr);
    expect(readStudioAbr(bytes, read)).toEqual(emptyAbr());
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("너무 큰 무늬를 거절해도 나머지 정상 무늬는 그대로 가져온다", async () => {
    const bytes = studioAbrBytes({ samples: [tip], brushes: [brush({ patternId: "Broken" }), brush({ patternId: "Paper-A" })], patterns: [{ ...paper, id: "Broken" }, paper] });
    const view = new DataView(bytes.buffer), vmal = patternVmal(bytes);
    view.setUint32(vmal + 16, 65_536); view.setUint32(vmal + 20, 65_536);
    const result = await parseStudioAbrBuffer(bytes.buffer.slice(0) as ArrayBuffer);
    expect(result.brushes[0]!.snapshot.brushDynamics.grain.tile).toBeUndefined();
    expect(result.brushes[0]!.approximatedFeatures).toContain("texturePattern");
    expect(result.brushes[1]!.snapshot.brushDynamics.grain.tile).toMatchObject({ width: 48, height: 32 });
  });

  it("디코더가 실패해도 이미 시도한 무늬 크기는 전체 예산에서 차감한다", () => {
    const input = { ...paper, width: 100, height: 100, gray: new Uint8Array(100 * 100) };
    const bytes = studioAbrBytes({ samples: [tip], brushes: [brush({ patternId: "Paper-A" })], patterns: [input, input, input] });
    const view = new DataView(bytes.buffer);
    for (let index = 0; index < 3; index += 1) {
      const vmal = patternVmal(bytes, index), channel = vmal + 28;
      view.setUint32(vmal + 16, 4_096); view.setUint32(vmal + 20, 4_096);
      view.setUint32(channel + 20, 4_096); view.setUint32(channel + 24, 4_096);
      view.setUint8(channel + 30, 1); // RLE 줄 길이 영역은 있지만 실제 압축 데이터는 깨진 무늬.
    }
    const read = vi.fn((file: Uint8Array) => {
      if (String.fromCharCode(...file.subarray(4, 12)) === "8BIMpatt") throw new Error("깨진 무늬");
      return emptyAbr();
    });
    expect(readStudioAbr(bytes, read)).toEqual(emptyAbr());
    expect(read).toHaveBeenCalledTimes(3); // 16MP 두 장의 시도와 나머지 구획만 읽음.
  });

  it("촉 그림 둘과 무늬를 함께 쓰는 브러시도 획의 저장 한도를 넘지 않는다", async () => {
    const noise = (width: number, height: number) => Uint8Array.from({ length: width * height }, (_, index) => Math.imul(index + 1, 2_654_435_761) >>> 24);
    const result = await parseStudioAbrBuffer(studioAbrBytes({
      samples: [{ id: "tip", width: 64, height: 64, alpha: noise(64, 64) }, { id: "second", width: 44, height: 44, alpha: noise(44, 44) }],
      brushes: [{ ...brush({ patternId: "Paper-A" }), dual: { sampleId: "second", size: 12 } }],
      patterns: [{ id: "Paper-A", width: 256, height: 256, gray: noise(256, 256) }],
    }).buffer.slice(0) as ArrayBuffer);
    const dynamics = result.brushes[0]!.snapshot.brushDynamics;
    expect(dynamics.dualBrush?.tip.alphaMapBase64).toBeTruthy();
    expect(dynamics.grain.tile?.kind).toBe("picture");
    expect(new TextEncoder().encode(JSON.stringify(dynamics)).byteLength).toBeLessThanOrEqual(STUDIO_CRDT_METADATA_MAX_BYTES - 2_048);
  });

  it("편집기는 가져온 무늬를 그림 질감으로 보인다", async () => {
    const [imported] = await importBrushes([brush({ patternId: "Paper-A", depth: 60 })], [paper]);
    expect(studioBrushGrainTextureView(imported!.grain)).toMatchObject({ mode: "multiply", invert: false });
  });
});
