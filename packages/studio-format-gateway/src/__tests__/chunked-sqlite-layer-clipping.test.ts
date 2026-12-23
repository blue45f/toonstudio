import { describe, expect, it } from "vitest";

import { FIXTURE_ROOT_ID, type FixtureLayer, type FixtureSqlValue } from "../../../../tests/corpus/formats/chunked-sqlite-document-fixtures";
import { importSpec, layerNamed, rasterLayer } from "../../../../tests/corpus/formats/chunked-sqlite-document-test-kit";
import { timelineDocument, type TimelineRun } from "../../../../tests/corpus/formats/chunked-sqlite-motion-fixtures";

import type { ClipDocumentImportResult } from "../chunked-sqlite-document";

/** `Layer`에 없는 열을 만들고 레이어마다 값을 넣는다. */
const layerCells =
  (cells: Readonly<Record<number, Readonly<Record<string, FixtureSqlValue>>>>) =>
  (run: TimelineRun): void => {
    const columns = new Set(Object.values(cells).flatMap((values) => Object.keys(values)));
    for (const name of columns) run(`ALTER TABLE Layer ADD COLUMN ${name}`);
    for (const [id, values] of Object.entries(cells)) for (const [name, value] of Object.entries(values)) run(`UPDATE Layer SET ${name} = ? WHERE MainId = ?`, value, Number(id));
  };

const raster = (id: number, name: string, extra: Partial<FixtureLayer> = {}): FixtureLayer => rasterLayer(id, name, 2, 2, extra);
const clipped = (id: number, name: string, extra: Partial<FixtureLayer> = {}): FixtureLayer => raster(id, name, { clip: 1, ...extra });
/** 레이어 이름 → 그것을 자르는 기준의 이름. */
const bases = (result: ClipDocumentImportResult): Record<string, string | null> =>
  Object.fromEntries(result.layers.filter((layer) => layer.clipToBelow).map((layer) => [layer.name, layer.clipBase === null ? null : result.layers[layer.clipBase]!.name]));
const drawn = (result: ClipDocumentImportResult): string[] => result.layers.filter((layer) => layer.effectiveVisible).map((layer) => layer.name);

/** 아래에서 위로 바닥, 기준, 위 1, 위 2인 문서. `base`로 기준 레이어를 바꾼다. */
const stack = (base: Partial<FixtureLayer> = {}, cells: Readonly<Record<string, FixtureSqlValue>> = {}): Promise<ClipDocumentImportResult> =>
  importSpec({
    layers: [{ id: FIXTURE_ROOT_ID, children: [2, 3, 4, 5] }, raster(2, "바닥"), raster(3, "기준", base), clipped(4, "위 1"), clipped(5, "위 2")],
    afterBuild: layerCells({ 3: cells }),
  });

const UNCLIPPED = { "위 1": null, "위 2": null };

describe("클리핑 기준", () => {
  it("이어진 클리핑 레이어는 모두 같은 폴더에서 처음 만나는, 클리핑이 꺼진 레이어를 쓴다", async () => {
    const result = await stack();
    expect(bases(result)).toEqual({ "위 1": "기준", "위 2": "기준" });
    expect(layerNamed(result, "기준")).toMatchObject({ clipToBelow: false, clipBase: null });
  });

  it("문서의 맨 아래 레이어도 기준이 된다", async () => {
    const result = await importSpec({ layers: [{ id: FIXTURE_ROOT_ID, children: [2, 3] }, raster(2, "바닥"), clipped(3, "위")] });
    expect(bases(result)).toEqual({ 위: "바닥" });
  });

  it("맨 아래의 클리핑 레이어는 기준이 없고, 폴더 밖의 레이어를 기준으로 삼지 않는다", async () => {
    const result = await importSpec({
      layers: [
        { id: FIXTURE_ROOT_ID, children: [2, 3, 4] },
        raster(2, "밖"),
        { id: 3, name: "폴더", folder: true, children: [5, 6, 7] },
        clipped(4, "폴더 위"),
        clipped(5, "맨 아래"),
        raster(6, "안쪽 기준"),
        clipped(7, "안쪽 위"),
      ],
    });
    expect(bases(result)).toEqual({ "맨 아래": null, "안쪽 위": "안쪽 기준", "폴더 위": "폴더" });
  });

  it("기준이 되지 못하는 레이어를 만나면 더 내려가지 않는다", async () => {
    for (const extra of [{ layerType: 4098, raster: undefined }, { folder: true, composite: 30, raster: undefined }]) expect(bases(await stack(extra))).toEqual(UNCLIPPED);
    const marks: readonly (readonly [string, FixtureSqlValue])[] = [["AudioLayer", 1], ["SelectAreaLayerInfo", 0], ["VoiceSpeakParam", Uint8Array.of(0)], ["OutputAttribute", 1], ["OutputAttribute", 3], ["DraftLayer", 1]];
    for (const [column, value] of marks) expect(bases(await stack({}, { [column]: value }))).toEqual(UNCLIPPED);
    // 폴더, 채움, 값이 0인 열은 기준이 된다.
    const kept = { "위 1": "기준", "위 2": "기준" };
    expect(bases(await stack({ folder: true, raster: undefined }))).toEqual(kept);
    expect(bases(await stack({}, { OutputAttribute: 0, DraftLayer: 1, AudioLayer: null }))).toEqual(kept);
  });

  it("애니메이션 셀과 출력 속성이 보통이 아닌 레이어는 클리핑이 켜져 있어도 기준이 없다", async () => {
    const layers = [
      { id: FIXTURE_ROOT_ID, children: [2, 3, 6] },
      raster(2, "바닥"),
      { id: 3, name: "셀 폴더", folder: true, children: [4, 5] },
      raster(4, "셀 1"),
      clipped(5, "셀 2"),
      clipped(6, "밑그림"),
    ];
    const read = (cells: Parameters<typeof layerCells>[0]): Promise<ClipDocumentImportResult> => importSpec({ layers, afterBuild: layerCells(cells) });
    expect(bases(await read({}))).toEqual({ "셀 2": "셀 1", 밑그림: "셀 폴더" });
    const result = await read({ 3: { AnimationFolder: 1 }, 6: { OutputAttribute: 1 } });
    expect(bases(result)).toEqual({ "셀 2": null, 밑그림: null });
    expect(result.layers.map((layer) => [layer.name, layer.outputAttribute])).toContainEqual(["밑그림", 1]);
  });
});

describe("CSP가 그리는 레이어", () => {
  it("기준이 숨으면 클리핑된 레이어와 그 안의 레이어도 그리지 않는다", async () => {
    const result = await importSpec({
      layers: [
        { id: FIXTURE_ROOT_ID, children: [2, 3, 4, 6] },
        raster(2, "바닥"),
        raster(3, "기준", { visibility: 0 }),
        { id: 4, name: "잘린 폴더", folder: true, clip: 1, children: [5] },
        raster(5, "폴더 안"),
        raster(6, "그 위"),
      ],
    });
    expect(drawn(result)).toEqual(["그 위", "바닥"]);
    // 눈 표시는 저장된 그대로 싣는다.
    expect(layerNamed(result, "잘린 폴더")).toMatchObject({ visible: true, effectiveVisible: false, clipBase: 3 });
  });

  it("타임라인이 숨긴 기준도 같다", async () => {
    const layers = [{ id: FIXTURE_ROOT_ID, children: [2, 3, 4] }, raster(2, "바닥"), raster(3, "기준"), clipped(4, "위")];
    // 구간이 없는 레이어 항목은 늘 구간 밖이다.
    const read = (kind: number): Promise<ClipDocumentImportResult> => importSpec(timelineDocument(layers, { items: [{ layerId: 3, kind, double: [{ time: [60, 120] }] }] }));
    expect(drawn(await read(2001))).toEqual(["바닥"]);
  });

  it("기준이 없는 클리핑 레이어는 아래 레이어가 숨어도 그린다", async () => {
    expect(drawn(await stack({ layerType: 4098, raster: undefined, visibility: 0 }))).toEqual(["위 2", "위 1", "바닥"]);
  });
});

describe("통과 폴더와 오디오 레이어", () => {
  /** 테두리 효과만 켜거나 끈 효과 설정. */
  const edgeInfo = (on: number): Uint8Array => {
    const name = [..."EffectEdge"].flatMap((char) => [0, char.charCodeAt(0)]);
    const body = [0, 0, 0, 10, ...name, 0, 0, 0, on, ...new Array<number>(20).fill(0)];
    return Uint8Array.from([0, 0, 0, body.length + 8, 0, 0, 0, 2, ...body]);
  };

  it("합성 모드가 통과여도 레이어 효과가 켜진 폴더는 따로 합치므로 통과 폴더가 아니고 기준이 된다", async () => {
    const read = (on: number): Promise<ClipDocumentImportResult> =>
      stack({ folder: true, composite: 30, raster: undefined, overrides: { LayerEffectInfo: edgeInfo(on) } }, { LayerEffectAttached: 1 });
    const [off, on] = [await read(0), await read(1)];
    expect([layerNamed(off, "기준").passThrough, bases(off)]).toEqual([true, UNCLIPPED]);
    expect([layerNamed(on, "기준").passThrough, bases(on)]).toEqual([false, { "위 1": "기준", "위 2": "기준" }]);
    expect(layerNamed(on, "기준").compositeMode).toBe("pass-through");
  });

  it("AudioLayer가 있는 레이어는 3D 레이어가 아니라 오디오 레이어다", async () => {
    const result = await stack({ layerType: 8720, raster: undefined, overrides: { FirstLayerObject: 2 } }, { AudioLayer: 1 });
    expect(layerNamed(result, "기준").kind).toBe("audio");
    expect(result.unsupported.filter((issue) => issue.path?.includes("기준"))).toMatchObject([{ code: "clip-layer-kind-not-rendered" }]);
  });
});
