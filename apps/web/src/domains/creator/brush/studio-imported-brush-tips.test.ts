import { describe, expect, it } from "vitest";

import { studioAbrBytes } from "../__fixtures__/studio-abr-bytes.test-support";
import { grayPng, studioBrushsetBytes } from "../__fixtures__/studio-brushset-bytes.test-support";
import { studioCommittedMarks, studioStraightPoints } from "../__fixtures__/studio-catalog-stroke.test-support";
import { studioDottedTip } from "../__fixtures__/studio-imported-tip.test-support";
import { convertStudioAbrDocument, parseStudioAbrBuffer } from "../studio-abr-import";
import { importStudioCspToolBytes, importStudioProcreateBrushsetBytes, studioBrushPackImportNotes } from "./studio-brush-pack-import";
import { studioBrushSnapshotFromProgram } from "./studio-brush-pack-snapshot-lower";
import { captureStudioDrawPointerPressureContract } from "./studio-draw-pointer-pressure-contract";
import { buildAuthoredSutFixture, readAuthoredSutWithNodeSqlite } from "../../../../../../tests/corpus/formats/illustration-sut-fixtures";

import type { StudioBrushSnapshot } from "./studio-brush-library";
import type { BrushProgramIR } from "@toonstudio/studio-project-model";
import type { Brush, BrushShape, SampleInfo } from "ag-psd";

const off = { control: "off", steps: 0, jitter: 0, minimum: 0 } as const;
const common = { size: 100, angle: 0, roundness: 1, spacingOn: true, spacing: 0.25, flipX: false, flipY: false };
const round = (hardness: number): BrushShape => ({ type: "computed", ...common, hardness });
const sampled = (id: string): BrushShape => ({ type: "sampled", ...common, name: id, sampledData: id });
const brush = (shape: BrushShape, extra: Partial<Brush> = {}): Brush => ({ name: "가져온 붓", shape, spacing: 0.25, noise: false, wetEdges: false, useBrushSize: true, ...extra });
const paired = (first: BrushShape, second: BrushShape): Brush => brush(first, {
  dualBrush: { flip: false, shape: second, blendMode: "multiply", useScatter: false, spacing: 0.2, count: 1, bothAxes: false, countDynamics: off, scatterDynamics: off },
});
const sample = (id: string, size: number): SampleInfo => ({ id, bounds: { x: 0, y: 0, w: size, h: size }, alpha: studioDottedTip(size) });
const snapshotOf = (source: Brush, samples: SampleInfo[] = []) => convertStudioAbrDocument({ brushes: [source], samples, patterns: [] }).brushes[0]!.snapshot;

function marksOf({ brushId, brushDynamics, strokeWidth }: StudioBrushSnapshot, points = studioStraightPoints(60, 60, 300)) {
  const channel = (value: number) => new Array<number>(points.length / 2).fill(value);
  return studioCommittedMarks({
    id: "imported", type: "draw", kind: "freehand", mode: "pen", points, stroke: "#22334a", strokeWidth, opacity: 1, brush: brushId,
    sampleSpacing: 1, paintModel: "bounded-flow-v2", brushDynamics: brushDynamics!,
    pressures: channel(0.8), tangentialPressures: channel(0), speeds: channel(0), tiltXs: channel(0), tiltYs: channel(0), twists: channel(0),
  });
}

/** 자국마다 돌아간 각도(도)를 겹치지 않게 모은다. */
const turnsOf = (snapshot: StudioBrushSnapshot, points?: number[]) => [...new Set(marksOf(snapshot, points).map(({ angleRadians }) => Math.round(angleRadians * 180 / Math.PI)))];
/** 아래로 곧게 그은 점들. */
const downward = studioStraightPoints(60, 60, 300).map((_, index) => (index % 2 ? 60 + (index - 1) * 4 : 200));

describe("가져온 Photoshop 브러시의 촉", () => {
  it("경도 100% 둥근 붓은 원 여러 개로 쪼개지지 않고 도장마다 꽉 찬 원 하나다", () => {
    const marks = marksOf(snapshotOf(brush(round(1))));
    expect(marks.length).toBeLessThan(20);
    expect(marks.every((mark) => mark.radiusX === 50 && !mark.texture && !mark.falloff)).toBe(true);
  });

  it.each([0, 0.5, 0.94])("경도 %d 둥근 붓은 도장마다 그 경도의 둥근 그림 한 장이다", (hardness) => {
    const marks = marksOf(snapshotOf(brush(round(hardness))));
    expect(marks.length).toBeLessThan(20);
    for (const mark of marks) {
      const { size, alphas } = mark.texture!.alphaMap, at = (distance: number) => alphas[size / 2 * size + Math.floor((distance + 1) / 2 * size)]!;
      expect([at(hardness * 0.9) > 0.97, at((1 + hardness) / 2) > 0.3, at(0.995) < 0.05]).toEqual([true, true, true]);
    }
  });

  it("파일의 바이트에서 읽은 둥근 붓도 경도를 지킨다", async () => {
    const bytes = studioAbrBytes({ samples: [{ id: "unused", width: 40, height: 40, alpha: studioDottedTip(40) }], brushes: [{ name: "중간", hardness: 30 }] });
    const { brushes } = await parseStudioAbrBuffer(bytes.slice().buffer);
    expect(brushes[0]!.snapshot.brushDynamics!.tip).toMatchObject({ edge: "hard-center", softness: expect.closeTo(0.7, 6) });
  });

  it("둥근 붓의 획은 저장할 때 촉 그림을 들고 다니지 않는다", () => {
    expect(JSON.stringify(snapshotOf(brush(round(0.5))).brushDynamics).length).toBeLessThan(1_200);
  });

  it("큰 촉은 256칸까지 살린다", () => {
    const [mark] = marksOf(snapshotOf(brush(sampled("dots")), [sample("dots", 512)]));
    expect(mark!.texture!.alphaMap.size).toBe(256);
  });

  it("촉이 두 개면 둘째 촉의 그림도 남는다", () => {
    for (const size of [64, 512]) {
      const { tip, dualBrush } = snapshotOf(paired(sampled("first"), sampled("second")), [sample("first", size), sample("second", size)]).brushDynamics!;
      expect([tip.alphaPicture?.size, dualBrush?.tip.alphaPicture?.size]).toEqual([Math.min(256, size), Math.min(256, size)]);
    }
  });

  it.each([["둥근 붓", round(1)], ["작은 촉", sampled("small")]] as const)("%s에 큰 둘째 촉을 겹쳐도 둘째 촉의 칸 수로 그린다", (_name, first) => {
    const marks = marksOf(snapshotOf(paired(first, sampled("dots")), [sample("small", 40), sample("dots", 512)]));
    expect(marks.length).toBeLessThan(20);
    expect(marks.every((mark) => mark.texture?.alphaMap.size === 256)).toBe(true);
  });
});

describe("다른 앱에서 가져온 브러시의 촉", () => {
  const program = (hardness: number): BrushProgramIR => ({
    id: "program", name: "둥근 펜", stabilizer: { kind: "ema", strength: 0, predictionMs: 0 },
    sizeDynamics: [{ input: "constant", curve: [0.1, 0.1], min: 0, max: 1 }], flowDynamics: [{ input: "constant", curve: [1, 1], min: 0, max: 1 }],
    geometry: { kind: "perfect-freehand", thinning: 0, smoothing: 0, streamline: 0, capStart: true, capEnd: true },
    tip: { kind: "round", hardness, spacingPct: 20, angleJitterDeg: 0 }, mixing: { kind: "none", strength: 0 },
    output: { target: "raster-tiles", bake: "flatten" }, providerPreference: [],
  });

  it("촉 그림이 없는 둥근 붓도 경도대로 매끈하게 그린다", () => {
    for (const hardness of [1, 0.9, 0.6, 0.1]) {
      const marks = marksOf(studioBrushSnapshotFromProgram(program(hardness)).snapshot);
      expect(new Set(marks.map((mark) => mark.radiusX)).size).toBe(1);
      expect(marks.every((mark) => Boolean(mark.texture) === hardness < 1)).toBe(true);
    }
  });

  it.each(["둥근 붓", "에어브러시", "수채 붓"])("펜을 댈 때 붓 계열의 최소 굵기 대신 파일에 적힌 최소 굵기를 획에 적는다(%s)", (name) => {
    const source = program(1);
    for (const low of [0, 0.1, 0.7]) {
      const sizeDynamics: BrushProgramIR["sizeDynamics"] = [...source.sizeDynamics, { input: "pressure", curve: [low, 1], min: 0, max: 1 }];
      const { brushId, brushDynamics, pressureMinSize, strokeWidth } = studioBrushSnapshotFromProgram({ ...source, name, sizeDynamics }).snapshot;
      const started = captureStudioDrawPointerPressureContract({ drawMode: "pen", brush: brushId, brushDynamics, pressureMinSize, strokeWidth }, true);
      expect(started.brushDynamics?.minimumDiameterRatio).toBe(low);
    }
  });

  it("브러시에 적힌 최소 굵기는 계열의 기본값을 대신하고, 작가의 최소 굵기는 언제나 지킨다", () => {
    const floorOf = (minimumDiameterRatio: number | undefined, pressureMinSize: number) =>
      captureStudioDrawPointerPressureContract({ drawMode: "pen", brush: "ink-particle", brushDynamics: { minimumDiameterRatio }, pressureMinSize, strokeWidth: 8 }, true).brushDynamics?.minimumDiameterRatio;
    expect([floorOf(undefined, 0), floorOf(0, 0), floorOf(0.1, 0), floorOf(0.1, 0.3), floorOf(0.72, 0.3)]).toEqual([0.4, 0, 0.1, 0.3, 0.72]);
  });

  it("펜의 기울기로 굵기를 바꾸는 브러시는 기울기를 모르는 장치에서도 붓 계열의 최소 굵기로 남고, 그 사실을 알린다", async () => {
    const dot = grayPng(64, 64, (x, y) => (Math.hypot(x - 31.5, y - 31.5) < 30 ? 255 : 0)), plain = { maxSize: 0.2, plotSpacing: 0.2, dynamicsPressureSize: 0 };
    const result = await importStudioProcreateBrushsetBytes(studioBrushsetBytes([
      { folder: "기울기", settings: { ...plain, dynamicsTiltSize: 1 }, shape: dot }, { folder: "속도", settings: { ...plain, dynamicsSpeedSize: 1 }, shape: dot },
      { folder: "농도", settings: { ...plain, dynamicsTiltOpacity: 1 }, shape: dot },
    ]), "기울기.brushset");
    const floors = result.brushes.map(({ snapshot: { brushId, brushDynamics, pressureMinSize, strokeWidth } }) =>
      captureStudioDrawPointerPressureContract({ drawMode: "pen", brush: brushId, brushDynamics, pressureMinSize, strokeWidth }, true).brushDynamics?.minimumDiameterRatio);
    // 속도는 어느 장치에서나 알 수 있으므로 파일의 최소 굵기를 그대로 쓴다.
    expect(floors).toEqual([0.4, 0, 0]);
    const notes = studioBrushPackImportNotes(result);
    for (const name of ["기울기", "농도"]) expect(notes).toContain(`${name}: 펜의 기울기나 회전으로 바뀌는 굵기와 농도는 그것을 아는 펜에서만 바뀌어요.`);
    expect(notes.filter((note) => note.startsWith("속도:"))).toEqual([]);
  });

  it("Clip Studio 브러시는 획을 따라 획과 똑같이 돈다", async () => {
    const { brushes } = await importStudioCspToolBytes(buildAuthoredSutFixture({ group: true }), "묶음.sutg", "sutg", readAuthoredSutWithNodeSqlite);
    expect([turnsOf(brushes[0]!.snapshot), turnsOf(brushes[0]!.snapshot, downward)]).toEqual([[0], [90]]);
  });

  it("Procreate 묶음의 큰 촉은 256칸까지 살리고, 촉이 두 개여도 둘 다 남는다", async () => {
    const dots = studioDottedTip(300), shape = grayPng(300, 300, (x, y) => dots[y * 300 + x]!), settings = { maxSize: 0.3, plotSpacing: 0.1, maxOpacity: 1 };
    const { brushes } = await importStudioProcreateBrushsetBytes(studioBrushsetBytes([
      { folder: "촉 하나", settings, shape },
      { folder: "촉 둘", settings: { ...settings, bundledBrush: { name: "둘째", maxSize: 0.15 } }, shape, secondShape: shape },
    ]), "시험.brushset");
    expect(brushes.map(({ snapshot: { brushDynamics } }) => [brushDynamics!.tip.alphaPicture?.size, brushDynamics!.dualBrush?.tip.alphaPicture?.size]))
      .toEqual([[256, undefined], [256, 256]]);
  });

  it("Procreate 묶음의 회전 슬라이더는 0%면 촉을 세워 두고, 100%면 획을 따라, −100%면 획과 반대로 돌린다", async () => {
    const bar = grayPng(64, 64, (_x, y) => (y >= 26 && y < 38 ? 255 : 0));
    const { brushes, unmapped } = await importStudioProcreateBrushsetBytes(studioBrushsetBytes(
      [undefined, 0, 1, -1, 0.3, 0.7, -0.7].map((shapeRotation, index) => ({
        folder: `회전 ${index}`, settings: { maxSize: 0.2, plotSpacing: 0.2, ...(shapeRotation === undefined ? {} : { shapeRotation }) }, shape: bar,
      })),
    ), "회전.brushset");
    expect(brushes.map(({ snapshot }) => turnsOf(snapshot, downward))).toEqual([[0], [0], [90], [-90], [0], [90], [-90]]);
    // 사이 값은 가까운 쪽으로 두고 알린다.
    expect(unmapped).toEqual(["회전 4:shape.rotation(30%)", "회전 5:shape.rotation(70%)", "회전 6:shape.rotation(-70%)"]);
  });

  it("Procreate 묶음의 방위 추종은 회전 슬라이더와 상관없이 펜이 기운 쪽만 따르고, 편집기에는 0도로 보인다", async () => {
    const bar = grayPng(64, 64, (_x, y) => (y >= 26 && y < 38 ? 255 : 0)), plain = { maxSize: 0.2, plotSpacing: 0.2 };
    const { brushes, unmapped } = await importStudioProcreateBrushsetBytes(studioBrushsetBytes([
      ...[0, 0.4, 1].map((shapeRotation) => ({ folder: `방위 ${shapeRotation}`, settings: { ...plain, shapeRotation, shapeAzimuth: true }, shape: bar })),
      { folder: "두 이름", settings: { ...plain, shapeRotation: 1, rotation: -1 }, shape: bar },
    ]), "방위.brushset");
    for (const { snapshot } of brushes.slice(0, 3)) {
      expect(snapshot.brushDynamics.angle.mappings).toEqual([expect.objectContaining({ source: "tilt-azimuth", from: 0, to: 360 })]);
      expect(turnsOf(snapshot, downward)).toEqual([0]);
    }
    expect(unmapped).toEqual([]);
    expect(brushes.map(({ snapshot }) => snapshot.tipAngle)).toEqual([0, 0, 0, 0]);
    // 회전을 두 이름으로 적은 파일은 shapeRotation을 따른다.
    expect(turnsOf(brushes[3]!.snapshot, downward)).toEqual([90]);
  });
});
