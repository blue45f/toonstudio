/**
 * 가져온 Photoshop 브러시가 파일에 적힌 제어대로 그려지는지, 가져오기부터 펜을 대는 순간과 떼고 난 뒤의 자국까지 지나며 확인한다.
 * 각도는 화면 기준이고 시계 방향이 양수다. Photoshop 패널의 각도는 반대로 시계 반대 방향이 양수다.
 */
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import savedBrush from "../__fixtures__/studio-abr-saved-brush.json";
import { studioAbrBytes, type AbrBytesBrush } from "../__fixtures__/studio-abr-bytes.test-support";
import { studioCommittedMarks, studioStraightPoints } from "../__fixtures__/studio-catalog-stroke.test-support";
import { convertStudioAbrDocument, parseStudioAbrBuffer } from "../studio-abr-import";
import { createBrush, normalizeStoredBrush } from "./studio-brush-library";
import { sqlRecordToStudioBrush, studioBrushToSqlRecord } from "./studio-brush-library-sqlite-repository";
import { planStudioDrawPointerStart } from "./studio-draw-pointer-start-plan";

import type { StudioBrushSnapshot } from "./studio-brush-library";
import type { Brush, BrushDynamics, BrushShape, SampleInfo } from "ag-psd";

type ShapeDynamics = NonNullable<Brush["shapeDynamics"]>;

const control = (kind: BrushDynamics["control"], jitter = 0, minimum = 0): BrushDynamics => ({ control: kind, steps: 25, jitter, minimum });
const off = control("off");
const common = { size: 40, angle: 0, roundness: 1, spacingOn: true, spacing: 0.25, flipX: false, flipY: false };
/** 납작한 타원 촉. 긴 쪽이 가로라 돌아간 각도가 그대로 보인다. */
const flatTip = (extra: Partial<typeof common> = {}): BrushShape => ({ type: "computed", ...common, roundness: 0.3, hardness: 1, ...extra });
const shapeDynamics = (extra: Partial<ShapeDynamics>): ShapeDynamics => ({
  sizeDynamics: off, minimumDiameter: 0, tiltScale: 2, angleDynamics: off, roundnessDynamics: off, minimumRoundness: 0.25,
  flipX: false, flipY: false, brushProjection: false, ...extra,
});
const brush = (shape: BrushShape, dynamics: Partial<ShapeDynamics> = {}, extra: Partial<Brush> = {}): Brush => ({
  name: "가져온 붓", shape, shapeDynamics: shapeDynamics(dynamics), spacing: 1, noise: false, wetEdges: false, useBrushSize: true, ...extra,
});
/** 옵션 막대의 불투명도와 유량(0~100). 파일에 적힌 단위 그대로다. */
const toolOptions = (extra: Partial<NonNullable<Brush["toolOptions"]>>): NonNullable<Brush["toolOptions"]> => ({
  type: "brush", brushPreset: true, flow: 100, smooth: 0, mode: "normal", opacity: 100, smoothing: false, smoothingValue: 0, smoothingRadiusMode: false,
  smoothingCatchup: false, smoothingCatchupAtEnd: false, smoothingZoomCompensation: false, pressureSmoothing: false, usePressureOverridesSize: false,
  usePressureOverridesOpacity: false, useLegacy: false, ...extra,
});
const imported = (source: Brush, samples: SampleInfo[] = []) => convertStudioAbrDocument({ brushes: [source], samples, patterns: [] }).brushes[0]!;

interface Stroke {
  readonly points?: readonly number[];
  readonly samples?: SampleInfo[];
  /** 마우스는 기울기, 회전, 휠을 모른다. */
  readonly pointerType?: "pen" | "mouse";
  readonly pressure?: number;
  /** 점마다 다른 필압. 획의 처음에서 끝까지 고르게 바뀐다. */
  readonly pressureRange?: readonly [first: number, last: number];
  readonly wheel?: number;
  readonly tilt?: readonly [x: number, y: number];
  readonly twist?: number;
  /** 작가가 편집기에서 정한 최소 굵기. */
  readonly pressureMinSize?: number;
}

/** 가져온 브러시로 그은 획이 문서에 남기는 자국. */
const marksOf = (source: Brush, stroke: Stroke = {}) => strokeMarks(imported(source, stroke.samples).snapshot, stroke);

function strokeMarks(
  { brushId, brushDynamics, brushOpacity, strokeWidth }: StudioBrushSnapshot,
  { points = studioStraightPoints(60, 200, 300), pointerType = "pen", pressure = 0.8, pressureRange, wheel = 0, tilt = [0, 0], twist = 0, pressureMinSize = 0 }: Stroke,
) {
  // 편집기는 펜을 대는 순간 브러시 설정을 획에 베껴 적고, 최소 굵기를 이때 정한다.
  const { element } = planStudioDrawPointerStart({
    id: "imported", position: { x: points[0]!, y: points[1]! }, pointer: { pointerType, pressure, tiltX: tilt[0], tiltY: tilt[1], twist, timeStamp: 0 },
    drawMode: "pen", drawShape: "line", shapeFill: false, color: "#22334a", strokeWidth, brushOpacity, brush: brushId, brushDynamics, pressureMinSize,
    stabilizer: 0, stabilizerMode: "adaptive", velocitySensitivity: 0.65, pressureCurve: 1, positionScale: 1,
    brushTip: { tiltEnabled: true, angleDeg: 0, roundness: 1 }, symmetry: { type: "none", centerX: 0, centerY: 0, radialCount: 4 },
  });
  const count = points.length / 2, channel = (value: number) => new Array<number>(count).fill(value);
  const [first, last] = pressureRange ?? [pressure, pressure];
  return studioCommittedMarks({
    ...element, points: [...points],
    pressures: Array.from({ length: count }, (_, index) => first + (last - first) * index / (count - 1)), tangentialPressures: channel(wheel), speeds: channel(0), tiltXs: channel(tilt[0]), tiltYs: channel(tilt[1]), twists: channel(twist),
  });
}

/** `degrees` 쪽으로 곧게 그은 점들. 0은 오른쪽, 90은 아래다. */
function heading(degrees: number, length = 300): number[] {
  const radians = degrees * Math.PI / 180;
  return Array.from({ length: length / 10 + 1 }, (_, index) => [400 + Math.cos(radians) * index * 10, 400 + Math.sin(radians) * index * 10]).flat();
}

const signed = (degrees: number) => ((degrees + 180) % 360 + 360) % 360 - 180;
/** 자국이 `expected`도에서 벗어난 만큼(도). */
const offBy = (marks: ReturnType<typeof marksOf>, expected: number) => marks.map(({ angleRadians }) => signed(angleRadians * 180 / Math.PI - expected));
const farthest = (values: readonly number[]) => Math.max(...values.map(Math.abs));
/** 모든 값이 `expected`다. */
const expectAll = (values: readonly number[], expected: number) => {
  expect(values.length).toBeGreaterThan(10);
  expect(farthest(values.map((value) => value - expected)), `${expected}이어야 하는데 ${values.slice(0, 5).join(", ")}`).toBeLessThan(1e-6);
};

describe("가져온 Photoshop 브러시의 각도", () => {
  it.each([0, 45, 90, 135, 180, 225, 270, 315])("획 방향 제어는 촉을 획과 똑같이 돌린다(%d도로 긋기)", (degrees) => {
    const marks = marksOf(brush(flatTip(), { angleDynamics: control("direction") }), { points: heading(degrees) });
    expect(marks.length).toBeGreaterThan(20);
    expect(farthest(offBy(marks, degrees))).toBeLessThan(1e-6);
  });

  it("각도 흔들림은 제어와 따로 더해지고, 퍼센트는 360도에 대한 것이다", () => {
    for (const [kind, expected] of [["direction", 90], ["off", 0]] as const) {
      const turns = offBy(marksOf(brush(flatTip(), { angleDynamics: control(kind, 0.1) }), { points: heading(90, 3_000) }), expected);
      expect(turns.length).toBeGreaterThan(200);
      expect(farthest(turns)).toBeLessThanOrEqual(36);
      expect([Math.min(...turns) < -30, Math.max(...turns) > 30]).toEqual([true, true]);
    }
  });

  it("흔들림 50%부터는 어느 쪽으로든 돈다", () => {
    for (const jitter of [0.5, 1]) {
      const turns = offBy(marksOf(brush(flatTip(), { angleDynamics: control("off", jitter) }), { points: heading(0, 6_000) }), 0);
      const quarters = [-135, -45, 45, 135].map((middle) => turns.filter((turn) => Math.abs(turn - middle) <= 45).length / turns.length);
      expect(Math.min(...quarters)).toBeGreaterThan(0.18);
      expect(imported(brush(flatTip(), { angleDynamics: control("off", jitter) })).snapshot.brushDynamics.angle.jitter).toEqual({ mode: "add", amount: 180 });
    }
  });

  it("패널의 양수 각도는 시계 반대 방향이다", () => {
    expect(farthest(offBy(marksOf(brush(flatTip({ angle: 30 }))), -30))).toBeLessThan(1e-6);
    // 바로 선 그림을 −90도로 눕혀 두면 오른쪽으로 그을 때 앞을 본다.
    const forward = brush(flatTip({ angle: -90 }), { angleDynamics: control("direction") });
    for (const degrees of [0, 90, 180, 270]) expect(farthest(offBy(marksOf(forward, { points: heading(degrees) }), 90 + degrees))).toBeLessThan(1e-6);
    expect(imported(brush(flatTip({ angle: 30 }))).snapshot).toMatchObject({ tipAngle: -30, brushDynamics: { angle: { base: -30 } } });
  });

  it("필압 제어는 세게 누를수록 시계 반대 방향으로, 끝까지 누르면 한 바퀴를 돈다", () => {
    const source = brush(flatTip({ angle: 90 }), { angleDynamics: control("pen pressure") });
    for (const pressure of [0, 0.25, 0.5, 0.75, 1]) expect(farthest(offBy(marksOf(source, { pressure }), -90 - 360 * pressure))).toBeLessThan(1e-6);
  });

  it("펜 기울기 제어는 눕힌 정도가 아니라 눕힌 방향을 따르고, 기울기를 모르는 장치에서는 돌지 않는다", () => {
    const source = brush(flatTip(), { angleDynamics: control("pen tilt") });
    for (const [tilt, expected] of [[[40, 0], 0], [[20, 0], 0], [[0, 30], 90], [[-30, 0], 180], [[0, -30], 270], [[0, 0], 0]] as const) {
      expect(farthest(offBy(marksOf(source, { tilt }), expected))).toBeLessThan(1e-6);
    }
  });

  it("펜 회전 제어는 펜을 돌린 만큼 돈다", () => {
    const source = brush(flatTip(), { angleDynamics: control("rotation") });
    for (const twist of [0, 45, 180, 300]) expect(farthest(offBy(marksOf(source, { twist }), twist))).toBeLessThan(1e-6);
  });

  it("휠 제어는 끝에서 끝까지 한 바퀴를 훑고, 휠이 없는 펜에서는 돌지 않는다", () => {
    const source = brush(flatTip(), { angleDynamics: control("stylus wheel") });
    for (const [wheel, expected] of [[0, 0], [-1, 180], [-0.5, 90], [0.5, -90], [1, -180]] as const) {
      expect(farthest(offBy(marksOf(source, { wheel }), expected))).toBeLessThan(1e-6);
    }
  });

  it("처음 방향과 처음 회전은 지금 값을 따라가게 바꾸고, 바꿨다고 알린다", () => {
    const corner = [...heading(0), ...heading(90).map((value, index) => (index % 2 ? value : value + 300))];
    const first = brush(flatTip(), { angleDynamics: control("initial direction") });
    const turns = marksOf(first, { points: corner });
    expect(farthest(offBy(turns.slice(0, 5), 0))).toBeLessThan(1e-6);
    expect(farthest(offBy(turns.slice(-5), 90))).toBeLessThan(1e-6);
    expect(imported(first).approximatedFeatures).toEqual(["initialDirection"]);
    const rotation = brush(flatTip(), { angleDynamics: control("initial rotation") });
    expect(farthest(offBy(marksOf(rotation, { twist: 70 }), 70))).toBeLessThan(1e-6);
    expect(imported(rotation).approximatedFeatures).toEqual(["initialRotation"]);
    for (const kind of ["off", "direction", "pen pressure", "pen tilt", "stylus wheel", "rotation"] as const) {
      expect(imported(brush(flatTip(), { angleDynamics: control(kind, 0.2) })).approximatedFeatures).toEqual([]);
    }
  });

});

describe("가져온 Photoshop 브러시의 포즈", () => {
  type Pose = NonNullable<Brush["brushPose"]>;
  /** 적은 값만 고정하는 포즈. 기울기는 −100~100이다. */
  const posed = (dynamics: Partial<ShapeDynamics>, held: Partial<Pick<Pose, "pressure" | "tiltX" | "tiltY" | "angle">>, extra: Partial<Brush> = {}): Brush => brush(flatTip({ angle: 45 }), dynamics, {
    ...extra,
    brushPose: {
      overridePressure: held.pressure !== undefined, overrideTiltX: held.tiltX !== undefined, overrideTiltY: held.tiltY !== undefined, overrideAngle: held.angle !== undefined,
      pressure: 1, tiltX: 0, tiltY: 0, angle: 0, ...held,
    },
  });
  const everything = { pressure: 0.09, tiltX: -50, tiltY: 20, angle: 90 };

  it("포즈가 고정한 값을 읽는 제어가 없으면 촉은 제 각도 그대로다", () => {
    for (const degrees of [0, 90]) {
      const points = heading(degrees);
      expect(farthest(offBy(marksOf(posed({}, everything), { points }), -45))).toBeLessThan(1e-6);
      expect(farthest(offBy(marksOf(posed({ angleDynamics: control("direction") }, everything), { points }), degrees - 45))).toBeLessThan(1e-6);
    }
    const { snapshot, approximatedFeatures } = imported(posed({}, everything));
    expect(snapshot).toEqual(imported(brush(flatTip({ angle: 45 }))).snapshot);
    expect(approximatedFeatures).toEqual([]);
  });

  it.each(["rotation", "initial rotation"] as const)("%s 제어는 펜 대신 포즈의 회전을 촉의 각도에 더한다", (kind) => {
    for (const [angle, expected] of [[90, 45], [270, 225], [-30, -75]] as const) {
      const source = posed({ angleDynamics: control(kind) }, { angle });
      for (const twist of [0, 30]) expect(farthest(offBy(marksOf(source, { twist }), expected))).toBeLessThan(1e-6);
      expect(imported(source).approximatedFeatures).toEqual([]);
    }
  });

  it("펜 기울기 제어는 포즈가 기운 방향을 촉의 각도에 더한다", () => {
    for (const [tiltX, tiltY, expected] of [[-50, 0, 135], [0, 50, 45], [30, -30, -90], [0, 0, -45]] as const) {
      const source = posed({ angleDynamics: control("pen tilt") }, { tiltX, tiltY });
      for (const tilt of [[0, 0], [0, 40]] as const) expect(farthest(offBy(marksOf(source, { tilt }), expected))).toBeLessThan(1e-6);
    }
  });

  it("기울기를 한 축만 고정한 포즈는 고정한 쪽으로 기울고, 0으로 고정했으면 펜을 따른다", () => {
    const leaning = posed({ angleDynamics: control("pen tilt") }, { tiltX: -50 }), upright = posed({ angleDynamics: control("pen tilt") }, { tiltX: 0 });
    for (const tilt of [[0, 0], [0, 20]] as const) expect(farthest(offBy(marksOf(leaning, { tilt }), 135))).toBeLessThan(1e-6);
    expect(farthest(offBy(marksOf(upright, { tilt: [0, 20] }), 45))).toBeLessThan(1e-6);
  });

  it("고정을 끈 칸에 남은 값은 쓰지 않는다", () => {
    const brushPose = { overridePressure: false, overrideTiltX: false, overrideTiltY: false, overrideAngle: false, pressure: 0.2, tiltX: 40, tiltY: 60, angle: 90 };
    for (const kind of ["pen pressure", "pen tilt", "rotation"] as const) {
      const dynamics = { sizeDynamics: control(kind), angleDynamics: control(kind) };
      expect(imported(brush(flatTip(), dynamics, { brushPose })).snapshot).toEqual(imported(brush(flatTip(), dynamics)).snapshot);
    }
    const right = brush(flatTip(), { angleDynamics: control("pen tilt") }, { brushPose: { ...brushPose, overrideTiltX: true } });
    expect(farthest(offBy(marksOf(right, { tilt: [0, 40] }), 0))).toBeLessThan(1e-6);
  });

  it("필압 제어는 펜을 어떻게 누르든 포즈의 필압으로 정해진다", () => {
    const flow: Partial<Brush> = { transfer: { flowDynamics: control("pen pressure"), opacityDynamics: off, wetnessDynamics: off, mixDynamics: off } };
    for (const pressure of [0.1, 0.5, 1]) {
      expectAll(marksOf(posed({}, { pressure: 0.09 }, flow), { pressure }).map(({ alpha }) => alpha), 0.09);
      expectAll(marksOf(posed({ sizeDynamics: control("pen pressure"), minimumDiameter: 0.2 }, { pressure: 0.25 }), { pressure }).map(({ radiusX }) => radiusX), 8);
      expect(farthest(offBy(marksOf(posed({ angleDynamics: control("pen pressure") }, { pressure: 0.25 }), { pressure }), -135))).toBeLessThan(1e-6);
    }
  });

  it("기울기와 회전으로 바뀌는 굵기도 포즈가 고정하면 마우스에서 제 굵기이고, 안내에 적지 않는다", () => {
    for (const [kind, held, radius] of [["pen tilt", { tiltX: 0, tiltY: -30 }, 6], ["pen tilt", { tiltX: 0, tiltY: 0 }, 0.25], ["rotation", { angle: 90 }, 5], ["rotation", { angle: -90 }, 15]] as const) {
      const source = posed({ sizeDynamics: control(kind) }, held);
      expectAll(marksOf(source, { pointerType: "mouse" }).map(({ radiusX }) => radiusX), radius);
      expect(imported(source).approximatedFeatures).toEqual([]);
    }
  });

  it("도장마다 입히는 질감의 깊이도 포즈의 필압으로 정해지고, 최소 깊이는 지킨다", () => {
    const grainOf = (pressure: number, textureEachTip = true) => imported(posed({}, { pressure }, {
      texture: { id: "paper", name: "종이", invert: false, scale: 1, brightness: 0, contrast: 0, blendMode: "multiply", depth: 0.8, depthMinimum: 0.2, depthDynamics: control("pen pressure"), textureEachTip },
    })).snapshot.brushDynamics.grain;
    for (const [pressure, depth, minimumDepth] of [[0.5, 0.4, 0.4], [0.1, 0.16, 1]] as const) {
      expect(grainOf(pressure)).toMatchObject({ amount: expect.closeTo(depth, 6), texture: { depth: expect.closeTo(depth, 6), minimumDepth: expect.closeTo(minimumDepth, 6), depthControl: null } });
    }
    // 획에 한 번 입히는 질감은 필압을 읽지 않는다.
    expect(grainOf(0.5, false).texture).toMatchObject({ depth: 0.8, minimumDepth: 0.2 });
  });
});

describe("가져온 Photoshop 브러시의 뒤집기", () => {
  /** 왼쪽 위에만 칠한 촉. 뒤집히면 그대로 드러난다. */
  const corner: SampleInfo = { id: "corner", bounds: { x: 0, y: 0, w: 64, h: 64 }, alpha: Uint8Array.from({ length: 64 * 64 }, (_, index) => (index % 64 < 28 && index < 64 * 40 ? 255 : 0)) };
  const full: SampleInfo = { id: "full", bounds: { x: 0, y: 0, w: 64, h: 64 }, alpha: new Uint8Array(64 * 64).fill(255) };
  const samples = [corner, full];
  const picture = (id: string, extra: Partial<typeof common> = {}): BrushShape => ({ type: "sampled", ...common, name: id, sampledData: id, ...extra });
  const paired = (first: BrushShape, second: BrushShape): Brush => brush(first, {}, {
    dualBrush: { flip: false, shape: second, blendMode: "multiply", useScatter: false, spacing: 1, count: 1, bothAxes: false, countDynamics: off, scatterDynamics: off },
  });
  const mapsOf = (source: Brush, points?: readonly number[]) => marksOf(source, { samples, ...(points ? { points } : {}) }).map(({ texture }) => texture!.alphaMap);
  type Picture = ReturnType<typeof mapsOf>[number];
  const mirrored = ({ size, alphas }: Picture, flipX: boolean, flipY: boolean) =>
    alphas.map((_, index) => alphas[(flipY ? size - 1 - Math.floor(index / size) : Math.floor(index / size)) * size + (flipX ? size - 1 - index % size : index % size)]!);

  it.each([[true, false], [false, true], [true, true]])("늘 뒤집어 쓰는 촉은 뒤집힌 그림으로 찍힌다(가로 %s, 세로 %s)", (flipX, flipY) => {
    const [plain] = mapsOf(brush(picture("corner"))), maps = mapsOf(brush(picture("corner", { flipX, flipY })));
    expect(plain!.alphas).not.toEqual(mirrored(plain!, flipX, flipY));
    expect(new Set(maps).size).toBe(1);
    expect(maps[0]!.alphas).toEqual(mirrored(plain!, flipX, flipY));
  });

  it("촉이 두 개면 저마다 자기 몫만 뒤집힌다", () => {
    const [plain] = mapsOf(paired(picture("full"), picture("corner")));
    expect(mapsOf(paired(picture("full"), picture("corner", { flipX: true })))[0]!.alphas).toEqual(mirrored(plain!, true, false));
    expect(mapsOf(paired(picture("full", { flipX: true }), picture("corner")))[0]!.alphas).toEqual(plain!.alphas);
  });

  it.each(["flipX", "flipY"] as const)("%s 흔들림은 도장의 절반쯤만 뒤집는다", (axis) => {
    const [plain] = mapsOf(brush(picture("corner")));
    for (const shape of [picture("corner"), picture("corner", { [axis]: true })]) {
      const maps = mapsOf(brush(shape, { [axis]: true }), heading(0, 4_000));
      const turned = maps.filter(({ alphas }) => alphas[0] !== plain!.alphas[0]);
      expect(maps.length).toBeGreaterThan(300);
      expect(turned.length / maps.length).toBeGreaterThan(0.4);
      expect(turned.length / maps.length).toBeLessThan(0.6);
      expect(turned[0]!.alphas).toEqual(mirrored(plain!, axis === "flipX", axis === "flipY"));
    }
  });

  it.each(["flipX", "flipY"] as const)("촉이 두 개면 첫 촉의 %s 흔들림은 둘째 촉까지 뒤집지 않도록 빼고, 알린다", (axis) => {
    for (const [first, features] of [[picture("full"), ["dualTipFlip"]], [flatTip(), []]] as const) {
      const source = { ...paired(first, picture("corner")), shapeDynamics: shapeDynamics({ [axis]: true }) };
      expect(new Set(mapsOf(source, heading(0, 2_000))).size).toBe(1);
      // 둥근 촉은 뒤집어도 같으므로 빠진 것이 없다.
      expect(imported(source, samples).approximatedFeatures).toEqual(features);
    }
  });
});

describe("가져온 Photoshop 브러시의 굵기, 원형도, 농도", () => {
  const round = flatTip({ roundness: 1 });
  const transfer = (flow: BrushDynamics, opacity: BrushDynamics, rest = off): Partial<Brush> => ({ transfer: { flowDynamics: flow, opacityDynamics: opacity, wetnessDynamics: rest, mixDynamics: rest } });
  const long = heading(0, 6_000);
  const range = (values: readonly number[]) => [Math.min(...values), Math.max(...values)] as const;
  /** 값이 [low, high]를 벗어나지 않으면서 양 끝 가까이까지 퍼진다. */
  function expectSpread(values: readonly number[], low: number, high: number): void {
    const [least, most] = range(values), slack = (high - low) * 0.05;
    expect(values.length).toBeGreaterThan(300);
    expect([least >= low - 1e-6, least <= low + slack, most >= high - slack, most <= high + 1e-6], `${low}~${high}, 실제 ${least}~${most}`).toEqual([true, true, true, true]);
  }

  it("펜 입력으로 줄어드는 굵기와 원형도는 패널의 최솟값에서 멈춘다", () => {
    const thin = brush(round, { sizeDynamics: control("pen pressure"), minimumDiameter: 0.25 });
    const flat = brush(round, { roundnessDynamics: control("pen pressure"), minimumRoundness: 0.4 });
    for (const [pressure, radius, ratio] of [[0, 5, 0.4], [0.5, 12.5, 0.7], [1, 20, 1]] as const) {
      expect(marksOf(thin, { pressure })[3]!.radiusX).toBeCloseTo(radius, 6);
      const [mark] = marksOf(flat, { pressure });
      expect(mark!.radiusY / mark!.radiusX).toBeCloseTo(ratio, 6);
    }
  });

  it("붓 계열의 최소 굵기 대신 파일의 최소 지름까지 가늘어지고, 작가가 올린 최소 굵기는 지킨다", () => {
    const thin = brush(round, { sizeDynamics: control("pen pressure"), minimumDiameter: 0 });
    for (const [pressure, pressureMinSize, radius] of [[0.1, 0, 2], [0.25, 0, 5], [0.1, 0.3, 6], [0.5, 0.3, 10]] as const) {
      expect(marksOf(thin, { pressure, pressureMinSize })[3]!.radiusX).toBeCloseTo(radius, 6);
    }
  });

  it("기울기, 회전, 휠로 굵기를 바꾸는 브러시는 그 입력을 모르는 마우스에서도 붓 계열의 최소 굵기로 남고, 이름을 알린다", () => {
    for (const [kind, radius, features] of [
      ["off", 20, []], ["pen pressure", 14, []], ["pen tilt", 8, ["penTilt"]], ["rotation", 8, ["penRotation"]], ["initial rotation", 8, ["penRotation"]], ["stylus wheel", 10, ["penWheel"]],
    ] as const) {
      const source = brush(round, { sizeDynamics: control(kind) });
      expectAll(marksOf(source, { pointerType: "mouse", pressure: 0.7 }).map(({ radiusX }) => radiusX), radius);
      expect(imported(source).approximatedFeatures).toEqual(features);
    }
  });

  it("그런 입력을 아는 펜에서는 기울이고 돌린 만큼 굵어진다", () => {
    for (const [kind, stroke, radius] of [["pen tilt", { tilt: [45, 0] }, 10], ["pen tilt", { tilt: [0, -90] }, 20], ["rotation", { twist: 270 }, 15], ["stylus wheel", { wheel: 1 }, 20], ["stylus wheel", { wheel: -1 }, 8]] as const) {
      expectAll(marksOf(brush(round, { sizeDynamics: control(kind) }), stroke).map(({ radiusX }) => radiusX), radius);
    }
  });

  it("최솟값을 적지 않던 옛 파일의 기울기, 회전, 휠 제어는 마우스에서 획을 지우지 않는다", () => {
    const unwritten = control("off", 0, 1);
    for (const [kind, feature] of [["pen tilt", "penTilt"], ["rotation", "penRotation"], ["stylus wheel", "penWheel"]] as const) {
      const [still, shaken] = [0, 0.5].map((jitter) => brush(round, {}, transfer(unwritten, control(kind, jitter, 1), unwritten)));
      expectAll(marksOf(still!, { pointerType: "mouse" }).map(({ alpha }) => alpha), 1);
      expectSpread(marksOf(shaken!, { pointerType: "mouse", points: long }).map(({ alpha }) => alpha), 0.5, 1);
      expect(imported(still!).approximatedFeatures).toEqual([feature]);
      expect(marksOf(brush(round, {}, { scatter: { bothAxes: true, count: 1, scatterDynamics: control(kind, 1, 1), countDynamics: off } }), { pointerType: "mouse", points: long })
        .some(({ y }) => Math.abs(y - 400) > 16)).toBe(true);
    }
    // 포즈가 펜을 똑바로 세워 두어도 마찬가지다.
    const upright = { overridePressure: false, overrideTiltX: true, overrideTiltY: true, overrideAngle: false, pressure: 1, tiltX: 0, tiltY: 0, angle: 0 };
    expectAll(marksOf(brush(round, {}, { ...transfer(unwritten, control("pen tilt", 0, 1), unwritten), brushPose: upright })).map(({ alpha }) => alpha), 1);
  });

  it("최소 지름이 없는 옛 파일에서도 필압이 굵기를 바꾸고, 적힌 100%는 지킨다", () => {
    const old = control("off", 0, 1), unwritten = { sizeDynamics: control("pen pressure", 0, 1), angleDynamics: old, roundnessDynamics: old, minimumDiameter: 1 };
    for (const [pressure, radius] of [[0, 0.25], [1, 20]] as const) expectAll(marksOf(brush(round, unwritten), { pressure }).map(({ radiusX }) => radiusX), radius);
    for (const name of ["sizeDynamics", "angleDynamics", "roundnessDynamics"] as const) {
      expectAll(marksOf(brush(round, { ...unwritten, [name]: { ...unwritten[name], minimum: 0 } }), { pressure: 0 }).map(({ radiusX }) => radiusX), 20);
    }
    const flat = brush(round, { roundnessDynamics: control("pen pressure", 0, 1), sizeDynamics: old, angleDynamics: old, minimumRoundness: 1 });
    expectAll(marksOf(flat, { pressure: 0.5 }).map(({ radiusX, radiusY }) => radiusY / radiusX), 0.5);
  });

  it("최솟값을 적지 않던 옛 파일에서도 필압이 농도를 바꾼다", () => {
    // ag-psd 31은 파일에 없는 최솟값을 1로 돌려준다. 옛 파일은 네 제어 모두 적지 않았다.
    const unwritten = control("off", 0, 1), pressed = control("pen pressure", 0, 1);
    for (const dynamics of [transfer(unwritten, pressed, unwritten), transfer(pressed, unwritten, unwritten)]) {
      for (const pressure of [0.25, 1]) expect(marksOf(brush(round, {}, dynamics), { pressure })[0]!.alpha).toBeCloseTo(pressure, 6);
    }
  });

  it("적힌 최솟값은 100%까지 그대로 지킨다", () => {
    for (const [minimum, alpha] of [[0.4, 0.7], [1, 1]] as const) {
      expect(marksOf(brush(round, {}, transfer(off, control("pen pressure", 0, minimum))), { pressure: 0.5 })[0]!.alpha).toBeCloseTo(alpha, 6);
    }
    // 하나라도 100%보다 작으면 파일이 최솟값을 적은 것이다.
    for (const [flow, opacity, rest, alpha] of [[control("pen pressure", 0, 1), 0.3, 1, 0.37], [control("pen pressure", 0, 1), 0.6, 1, 0.64], [control("off", 0, 0.8), 0.6, 0.7, 0.64]] as const) {
      const source = brush(round, {}, transfer(flow, control("pen pressure", 0, opacity), control("off", 0, rest)));
      expectAll(marksOf(source, { pressure: 0.1 }).map((mark) => mark.alpha), alpha);
    }
  });

  it("흔들림은 파일에 적힌 값에서 줄이기만 하고, 최솟값 아래로는 내리지 않는다", () => {
    const radii = (dynamics: Partial<ShapeDynamics>, pressure = 1) => marksOf(brush(round, dynamics), { points: long, pressure }).map(({ radiusX }) => radiusX);
    expectSpread(radii({ sizeDynamics: control("off", 0.4) }), 12, 20);
    expectSpread(radii({ sizeDynamics: control("off", 1), minimumDiameter: 0.5 }), 10, 20);
    expectSpread(radii({ sizeDynamics: control("pen pressure", 0.5) }, 0.5), 5, 10);
    expectSpread(radii({ sizeDynamics: control("pen pressure", 1), minimumDiameter: 0.5 }), 10, 20);
    const ratios = marksOf(brush(flatTip({ roundness: 0.8 }), { roundnessDynamics: control("off", 1), minimumRoundness: 0.25 }), { points: long }).map(({ radiusX, radiusY }) => radiusY / radiusX);
    expectSpread(ratios, 0.25, 0.8);
  });

  it.each([[1, 0.25], [0.8, 0.25], [0.5, 0.25], [0.3, 0.25], [0.2, 0.2]])("최소 원형도는 촉의 원형도에 대한 몫이 아니라 짧은 축과 긴 축의 비다(원형도 %d인 촉은 %d까지)", (roundness, flattest) => {
    const pressed = brush(flatTip({ roundness }), { roundnessDynamics: control("pen pressure"), minimumRoundness: 0.25 });
    expectAll(marksOf(pressed, { pressure: 0 }).map(({ radiusX, radiusY }) => radiusY / radiusX), flattest);
    expectAll(marksOf(pressed, { pressure: 1 }).map(({ radiusX, radiusY }) => radiusY / radiusX), roundness);
  });

  /** 도장 하나가 캔버스에 남기는 진하기. 획의 불투명도는 자국을 모두 모은 다음 한 번 곱한다. */
  const densities = (tool: Partial<NonNullable<Brush["toolOptions"]>>, dynamics: Partial<Brush> = {}) => {
    const source = brush(round, {}, { ...dynamics, toolOptions: toolOptions(tool) });
    return marksOf(source, { points: long }).map(({ alpha }) => alpha * imported(source).snapshot.brushOpacity);
  };

  it("옵션 막대의 불투명도와 유량은 한 번씩만 곱한다", () => {
    for (const [opacity, flow, density] of [[60, 100, 0.6], [100, 30, 0.3], [60, 80, 0.48]] as const) {
      expect(farthest(densities({ opacity, flow }).map((value) => value - density))).toBeLessThan(1e-6);
    }
  });

  it("농도와 유량의 흔들림도 옵션 막대의 값을 넘지 않는다", () => {
    const tool = { opacity: 60, flow: 80 };
    expectSpread(densities(tool, transfer(off, control("off", 0.5))), 0.24, 0.48);
    expectSpread(densities(tool, transfer(control("off", 0.5, 0.75), off)), 0.36, 0.48);
  });

  it("옵션 막대의 1%는 1%이고, 옵션 막대를 적지 않은 파일은 100%다", () => {
    expect(marksOf(brush(round, {}, { toolOptions: toolOptions({ flow: 1 }) }))[0]!.alpha).toBeCloseTo(0.01, 6);
    expect(imported(brush(round)).snapshot.brushOpacity).toBe(1);
    expect(marksOf(brush(round))[0]!.alpha).toBe(1);
  });

  it("함께 돌려주는 브러시 기록도 최솟값과 각도 흔들림을 같은 뜻으로 적는다", () => {
    const { program } = imported(brush(round, { sizeDynamics: control("pen pressure"), minimumDiameter: 0.25, angleDynamics: control("off", 0.1) }, transfer(off, control("pen pressure", 0, 0.4))));
    expect(program?.tip.angleJitterDeg).toBeCloseTo(36, 6);
    expect(program?.sizeDynamics).toContainEqual({ input: "pressure", curve: [0.25, 1], min: 0, max: 1 });
    expect(program?.flowDynamics).toContainEqual({ input: "pressure", curve: [0.4, 1], min: 0, max: 1 });
    const partial = imported(brush(round, { sizeDynamics: control("pen tilt"), minimumDiameter: 0.2 }, transfer(control("off", 0, 0.5), control("pen pressure", 0, 1)))).program;
    expect(partial?.sizeDynamics).toContainEqual({ input: "tiltAltitude", curve: [0.2, 1], min: 0, max: 1 });
    expect(partial?.flowDynamics).toContainEqual({ input: "pressure", curve: [1, 1], min: 0, max: 1 });
  });
});

describe("가져온 Photoshop 브러시의 흩어짐과 간격", () => {
  const round = flatTip({ roundness: 1 });
  const scatter = (amount: BrushDynamics, bothAxes: boolean): Partial<Brush> => ({ scatter: { bothAxes, count: 1, scatterDynamics: amount, countDynamics: off } });
  /** 오른쪽으로 그은 획에서 도장이 획의 옆과 진행 방향으로 벗어난 가장 먼 거리(px). 간격이 10px이라 제자리는 10의 배수다. */
  function spreadOf(extra: Partial<Brush>, pressure = 1): { readonly across: number; readonly along: number } {
    const marks = marksOf(brush(round, {}, extra), { points: heading(0, 6_000), pressure });
    expect(marks.length).toBeGreaterThan(300);
    return { across: farthest(marks.map(({ y }) => y - 400)), along: farthest(marks.map(({ x }) => x - Math.round(x / 10) * 10)) };
  }

  it("100%면 지름의 절반까지 흩어지고, 퍼센트에 비례해 1000%까지 늘어난다", () => {
    for (const [amount, reach] of [[0.5, 10], [1, 20], [3.68, 73.6], [10, 200]] as const) {
      const { across } = spreadOf(scatter(control("off", amount), true));
      expect(across).toBeLessThanOrEqual(reach);
      expect(across).toBeGreaterThan(reach * 0.9);
    }
  });

  it("양축을 끄면 획의 옆으로만, 켜면 진행 방향으로도 흩어진다", () => {
    expect(spreadOf(scatter(control("off", 1), false)).along).toBeLessThan(1e-6);
    expect(spreadOf(scatter(control("off", 1), false)).across).toBeGreaterThan(16);
    expect(spreadOf(scatter(control("off", 1), true)).along).toBeGreaterThan(4);
    const down = marksOf(brush(round, {}, scatter(control("off", 1), false)), { points: heading(90, 6_000) });
    expect(farthest(down.map(({ x }) => x - 400))).toBeGreaterThan(16);
    expect(farthest(down.map(({ y }) => y - Math.round(y / 10) * 10))).toBeLessThan(1e-6);
  });

  it("필압으로 흩뜨리는 브러시는 옛 파일에서도 약하게 누르면 모인다", () => {
    for (const minimum of [0, 1]) {
      const amount = control("pen pressure", 1, minimum);
      expect(spreadOf(scatter(amount, true), 0).across).toBeLessThan(1e-6);
      expect(spreadOf(scatter(amount, true), 0.5).across).toBeLessThanOrEqual(10);
    }
  });

  it("간격을 끈 브러시는 촉에 적힌 간격을 쓰고, 바꿨다고 알린다", () => {
    const unspaced = imported(brush(flatTip({ spacingOn: false, spacing: 0.04 })));
    expect(unspaced.snapshot.brushDynamics.spacingRatio).toBe(0.04);
    expect(unspaced.approximatedFeatures).toEqual(["cursorSpacing"]);
  });
});

describe("가져온 Photoshop 브러시의 색", () => {
  const colour = (perTip: boolean, foregroundBackground = off): Partial<Brush> => ({
    colorDynamics: { foregroundBackground, hue: 0.5, saturation: 0.2, brightness: 0.2, purity: 0, perTip },
  });
  const coloursOf = (extra: Partial<Brush>, name = "가져온 붓") => new Set(marksOf({ ...brush(flatTip(), {}, extra), name }).map(({ color }) => color));

  it("도장마다 바꾸기를 끄면 한 획은 한 색이고, 켜면 도장마다 다르다", () => {
    expect(coloursOf(colour(true)).size).toBeGreaterThan(20);
    expect(coloursOf(colour(false)).size).toBe(1);
    // 시드가 다른 획은 다른 색이다.
    expect(new Set(["가", "나", "다", "라"].flatMap((name) => [...coloursOf(colour(false), name)])).size).toBeGreaterThan(2);
    expect(coloursOf(colour(false, control("off", 1))).size).toBe(1);
  });

  it("도장마다 바꾸기를 끈 브러시는 색에 어떤 제어를 걸어도 한 획이 한 색이고, 뺀 제어를 알린다", () => {
    for (const kind of ["pen pressure", "pen tilt", "stylus wheel", "rotation", "fade"] as const) for (const [jitter, minimum] of [[0.5, 0], [0, 0.5]] as const) {
      const source = brush(flatTip(), {}, colour(false, control(kind, jitter, minimum)));
      expect(new Set(marksOf(source, { pressureRange: [0, 1], tilt: [50, 0] }).map(({ color }) => color)).size).toBe(1);
      expect(imported(source).approximatedFeatures).toEqual(["strokeColorControl"]);
    }
    expect(imported(brush(flatTip(), {}, colour(false, control("off", 0.5)))).approximatedFeatures).toEqual([]);
  });

  it("최솟값을 적지 않던 옛 파일도 배경색으로 칠하지 않는다", () => {
    expect(imported(brush(flatTip(), {}, colour(true, control("off", 0, 1)))).snapshot.brushDynamics.colorDynamics.foregroundBackgroundMix).toBe(0);
    for (const minimum of [0.2, 0.6]) expect(imported(brush(flatTip(), {}, colour(true, control("off", 0, minimum)))).snapshot.brushDynamics.colorDynamics.foregroundBackgroundMix).toBe(minimum);
    // 획마다 바꾸는 브러시도 고른 색 그대로 칠한다.
    const plain = { hue: 0, saturation: 0, brightness: 0, purity: 0, perTip: false };
    for (const kind of ["off", "pen pressure"] as const) expect(coloursOf({ colorDynamics: { ...plain, foregroundBackground: control(kind, 0, 1) } })).toEqual(new Set(["#22334a"]));
  });
});

describe("가져온 Photoshop 브러시의 페이드", () => {
  it("각도는 적힌 각도로 두고, 줄어드는 속성은 획의 끝에서 줄이며, 바꿨다고 알린다", () => {
    const fading: readonly (readonly [Partial<ShapeDynamics>, Partial<Brush>])[] = [
      [{ angleDynamics: control("fade") }, {}],
      [{ sizeDynamics: control("fade"), minimumDiameter: 0.3 }, {}],
      [{ roundnessDynamics: control("fade") }, {}],
      [{}, { transfer: { flowDynamics: control("fade", 0, 0.4), opacityDynamics: off, wetnessDynamics: off, mixDynamics: off } }],
      [{}, { transfer: { flowDynamics: off, opacityDynamics: control("fade", 0, 0.2), wetnessDynamics: off, mixDynamics: off } }],
      [{}, { scatter: { bothAxes: true, count: 1, scatterDynamics: control("fade", 0.5), countDynamics: off } }],
      [{}, { scatter: { bothAxes: true, count: 3, scatterDynamics: off, countDynamics: control("fade") } }],
      [{}, { colorDynamics: { foregroundBackground: control("fade"), hue: 0, saturation: 0, brightness: 0, purity: 0, perTip: true } }],
    ];
    for (const [dynamics, extra] of fading) expect(imported(brush(flatTip({ angle: 20 }), dynamics, extra)).approximatedFeatures).toEqual(["fade"]);
    expect(farthest(offBy(marksOf(brush(flatTip({ angle: 20 }), { angleDynamics: control("fade") })), -20))).toBeLessThan(1e-6);
    const [size, flow, opacity] = [fading[1]!, fading[3]!, fading[4]!].map(([dynamics, extra]) => imported(brush(flatTip(), dynamics, extra)).snapshot.brushDynamics.taper);
    expect(size).toMatchObject({ enabled: true, minSizeRatio: 0.3, minOpacityRatio: 1 });
    expect(flow).toMatchObject({ enabled: true, minSizeRatio: 1, minOpacityRatio: 0.4 });
    expect(opacity).toMatchObject({ enabled: true, minSizeRatio: 1, minOpacityRatio: 0.2 });
  });

  it("최솟값을 적지 않던 옛 파일의 페이드는 끝까지 줄어든다", () => {
    const old = control("off", 0, 1), fade = control("fade", 0, 1), taperOf = (dynamics: Partial<ShapeDynamics>, extra: Partial<Brush> = {}) => imported(brush(flatTip(), dynamics, extra)).snapshot.brushDynamics.taper;
    expect(taperOf({ sizeDynamics: fade, angleDynamics: old, roundnessDynamics: old, minimumDiameter: 1 })).toMatchObject({ minSizeRatio: 0, minOpacityRatio: 1 });
    for (const [flowDynamics, opacityDynamics] of [[fade, old], [old, fade]] as const) {
      expect(taperOf({}, { transfer: { flowDynamics, opacityDynamics, wetnessDynamics: old, mixDynamics: old } })).toMatchObject({ minSizeRatio: 1, minOpacityRatio: 0 });
    }
  });

  it("굵기의 페이드는 획의 뒤쪽 45%에서만 최솟값까지 줄인다", () => {
    const marks = marksOf(brush(flatTip(), { sizeDynamics: control("fade"), minimumDiameter: 0.3 }), { points: heading(0, 1_000) });
    const at = (progress: number) => marks.reduce((near, mark) => (Math.abs(mark.x - 400 - progress * 1_000) < Math.abs(near.x - 400 - progress * 1_000) ? mark : near)).radiusX;
    expect([at(0), at(0.3), at(0.54), at(1)]).toEqual([20, 20, 20, 6].map((radius) => expect.closeTo(radius, 6)));
    expect(at(0.775)).toBeCloseTo(13, 0);
  });
});

describe("가져온 Photoshop 브러시의 안내", () => {
  type Texture = NonNullable<Brush["texture"]>;
  const unknown = { ...off, control: undefined } as unknown as BrushDynamics;
  const scatter = (amount: BrushDynamics, count: number, countDynamics = off): Partial<Brush> => ({ scatter: { bothAxes: true, count, scatterDynamics: amount, countDynamics } });
  const texture = (extra: Partial<Texture>): Partial<Brush> => ({
    texture: { id: "paper", name: "종이", invert: false, scale: 1, brightness: 0, contrast: 0, blendMode: "multiply", depth: 0.5, depthMinimum: 0, depthDynamics: off, textureEachTip: true, ...extra },
  });
  const transfer = (opacityDynamics: BrushDynamics, flowDynamics = off): Partial<Brush> => ({ transfer: { flowDynamics, opacityDynamics, wetnessDynamics: off, mixDynamics: off } });
  const color = (foregroundBackground: BrushDynamics, perTip: boolean): Partial<Brush> => ({ colorDynamics: { foregroundBackground, hue: 0, saturation: 0, brightness: 0, purity: 0, perTip } });
  /** 무늬 그림은 어느 시험에도 넣지 않았으므로 질감이 보이면 그 이름이 함께 나온다. */
  const featuresOf = (dynamics: Partial<ShapeDynamics>, extra: Partial<Brush> = {}, shape = flatTip()) => imported(brush(shape, dynamics, extra)).approximatedFeatures;
  const circle = flatTip({ roundness: 1 });

  it("도장을 바꿀 여지가 없는 설정은 옮기지 못해도 적지 않는다", () => {
    for (const kind of ["fade", "pen tilt", "stylus wheel", "rotation", undefined] as const) {
      const unused = { ...off, control: kind } as BrushDynamics;
      expect(featuresOf({ sizeDynamics: unused, minimumDiameter: 1 })).toEqual([]);
      expect(featuresOf({ roundnessDynamics: unused, minimumRoundness: 0.3 })).toEqual([]);
      for (const [opacity, flow] of [[{ ...unused, minimum: 1 }, off], [off, { ...unused, minimum: 1 }]] as const) expect(featuresOf({}, transfer(opacity, flow))).toEqual([]);
      expect(featuresOf({}, scatter(unused, 1, unused))).toEqual([]);
      expect(featuresOf({}, texture({ textureEachTip: false, depthDynamics: unused }))).toEqual(["texturePattern"]);
      expect(featuresOf({}, texture({ depth: 0, depthDynamics: unused }))).toEqual([]);
      expect(featuresOf({}, texture({ depthMinimum: 1, depthDynamics: unused }))).toEqual(["texturePattern"]);
    }
    // 둥근 촉은 돌려도 같다.
    for (const kind of ["fade", "initial direction", "initial rotation", undefined] as const) {
      const turning = { angleDynamics: { ...off, control: kind } as BrushDynamics };
      expect(featuresOf(turning, {}, circle)).toEqual([]);
      expect(featuresOf({ ...turning, roundnessDynamics: control("pen pressure"), minimumRoundness: 1 }, {}, circle)).toEqual([]);
    }
  });

  it("둥근 촉도 납작해질 수 있거나 둘째 촉이 있으면 각도의 제어를 적는다", () => {
    const turning = { angleDynamics: control("initial direction") };
    expect(featuresOf({ ...turning, roundnessDynamics: control("off", 0.5) }, {}, circle)).toEqual(["initialDirection"]);
    expect(featuresOf({ ...turning, roundnessDynamics: control("pen pressure") }, {}, circle)).toEqual(["initialDirection"]);
    const second = { flip: false, shape: flatTip(), blendMode: "multiply" as const, useScatter: false, spacing: 1, count: 1, bothAxes: false, countDynamics: off, scatterDynamics: off };
    expect(featuresOf(turning, { dualBrush: second }, circle)).toEqual(["initialDirection"]);
  });

  it("모르는 번호의 제어는 어디에 걸려 있든 적는다", () => {
    const cases: readonly (readonly [Partial<ShapeDynamics>, Partial<Brush>])[] = [
      [{ sizeDynamics: unknown }, {}], [{ angleDynamics: unknown }, {}], [{ roundnessDynamics: unknown }, {}], [{}, transfer(unknown)], [{}, scatter({ ...unknown, jitter: 0.5 }, 1)],
      [{}, scatter(off, 5, unknown)], [{}, color(unknown, true)], [{}, color(unknown, false)],
    ];
    for (const [dynamics, extra] of cases) expect(featuresOf(dynamics, extra)).toEqual(["unknownControl"]);
    expect(featuresOf({}, texture({ depthDynamics: unknown }))).toEqual(["unknownControl", "texturePattern"]);
  });

  it("없는 장치가 많은 펜 입력은 굵기 말고 다른 것을 바꿔도 적고, 각도는 Photoshop도 돌리지 않으므로 적지 않는다", () => {
    for (const [kind, feature] of [["pen tilt", "penTilt"], ["rotation", "penRotation"], ["stylus wheel", "penWheel"]] as const) {
      for (const [dynamics, extra] of [
        [{ roundnessDynamics: control(kind) }, {}], [{}, transfer(control(kind))], [{}, transfer(off, control(kind))], [{}, scatter(control(kind, 1), 1)], [{ sizeDynamics: control(kind) }, transfer(control(kind), control(kind))],
      ] as const) expect(featuresOf(dynamics, extra)).toEqual([feature]);
      expect(featuresOf({}, texture({ depthDynamics: control(kind) }))).toEqual([feature, "texturePattern"]);
      expect(featuresOf({ angleDynamics: control(kind) })).toEqual([]);
    }
  });

  it("혼합 브러시와 문지르기 브러시는 제어마다 적지 않고 종류를 적는다", () => {
    const rich: Partial<Brush> = { ...scatter(control("fade", 1), 3), ...texture({}), ...color(control("pen pressure"), false) };
    const source = (type: "mixer brush" | "smudge brush", extra: Partial<Brush> = {}) => brush(flatTip({ spacingOn: false }), { angleDynamics: control("initial direction"), sizeDynamics: control("pen tilt") }, { ...extra, toolOptions: toolOptions({ type }) });
    expect(imported(source("mixer brush", rich)).approximatedFeatures).toEqual(["mixerBrush"]);
    expect(imported(source("mixer brush")).approximatedFeatures).toEqual(["mixerBrush"]);
    // 문지르기는 질감까지 쓰므로 무늬 그림이 없는 것도 적는다.
    expect(imported(source("smudge brush", rich)).approximatedFeatures).toEqual(["smudgeBrush", "texturePattern"]);
    expect(imported(source("smudge brush")).approximatedFeatures).toEqual(["smudgeBrush"]);
  });
});

describe("파일의 바이트에서 읽은 Photoshop 브러시", () => {
  /** 오른쪽 절반만 칠한 촉. */
  const half = Uint8Array.from({ length: 64 * 64 }, (_, index) => (index % 64 >= 32 ? 255 : 0));
  const read = async (source: Omit<AbrBytesBrush, "name">) => {
    const bytes = studioAbrBytes({ samples: [{ id: "half", width: 64, height: 64, alpha: half }], brushes: [{ name: "바이트", size: 40, ...source }] });
    return (await parseStudioAbrBuffer(bytes.slice().buffer)).brushes[0]!;
  };

  it("획 방향 제어, 각도, 흔들림, 뒤집기를 모두 읽는다", async () => {
    const { snapshot, approximatedFeatures } = await read({
      sampleId: "half", tip: { angle: -90, flipX: true }, shapeDynamics: { angleControl: 6, angleJitter: 10, flipY: true },
    });
    const marks = strokeMarks(snapshot, { points: heading(90, 6_000) }), turns = offBy(marks, 180);
    expect([farthest(turns) <= 36, farthest(turns) > 30]).toEqual([true, true]);
    // 가로로 뒤집은 그림은 왼쪽 절반이 칠해져 있다.
    expect([...marks[0]!.texture!.alphaMap.alphas.subarray(0, 64)]).toEqual([...new Array<number>(32).fill(1), ...new Array<number>(32).fill(0)]);
    expect(snapshot.brushDynamics.tipFlipX).toBeUndefined();
    expect(snapshot.brushDynamics.tipFlipY).toBe(0.5);
    expect(approximatedFeatures).toEqual([]);
  });

  it("처음 획 방향 제어는 다른 번호이고, 바꿨다고 알린다", async () => {
    const { snapshot, approximatedFeatures } = await read({ sampleId: "half", shapeDynamics: { angleControl: 5 } });
    expect(farthest(offBy(strokeMarks(snapshot, { points: heading(45) }), 45))).toBeLessThan(1e-6);
    expect(approximatedFeatures).toEqual(["initialDirection"]);
  });

  it.each(["sizeControl", "angleControl"])("모르는 번호의 제어는 끈 것처럼 두고, 알린다(%s)", async (name) => {
    const { snapshot, approximatedFeatures } = await read({ sampleId: "half", tip: { angle: 40 }, shapeDynamics: { [name]: 11 } });
    const marks = strokeMarks(snapshot, { points: heading(45), pressure: 0.2 });
    expect(farthest(offBy(marks, -40))).toBeLessThan(1e-6);
    expect(marks[0]!.radiusX).toBe(20);
    expect(approximatedFeatures).toEqual(["unknownControl"]);
  });

  it("질감의 빼기 모드는 곱하기가 아니라 빼기다", async () => {
    for (const [blendMode, mode] of [["Sbtr", "subtract"], ["Mltp", "multiply"]] as const) {
      const { snapshot } = await read({ sampleId: "half", texture: { patternId: "paper", blendMode } });
      expect(snapshot.brushDynamics.grain.texture?.mode).toBe(mode);
    }
  });

  it("흩어짐의 백분율과 양축을 읽는다", async () => {
    const along = await read({ sampleId: "half", scatter: { amount: 368, bothAxes: false } }), around = await read({ sampleId: "half", scatter: { amount: 100, bothAxes: true } });
    expect(along.snapshot.brushDynamics).toMatchObject({ scatterRatio: expect.closeTo(1.84, 6), scatterLinear: 0 });
    expect(around.snapshot.brushDynamics.scatterRatio).toBeCloseTo(0.5, 6);
    expect(around.snapshot.brushDynamics).not.toHaveProperty("scatterLinear");
  });

  it("제어마다 최솟값을 적지 않던 파일에서도 필압이 굵기를 패널의 최솟값까지 줄인다", async () => {
    const { snapshot } = await read({ shapeDynamics: { sizeControl: 2, minimumDiameter: 30, withoutMinimum: true } });
    for (const [pressure, radius] of [[0, 6], [0.5, 13], [1, 20]] as const) expect(strokeMarks(snapshot, { pressure })[3]!.radiusX).toBeCloseTo(radius, 6);
  });

  it("최소 지름까지 적지 않은 파일에서도 필압이 굵기를 바꾼다", async () => {
    const { snapshot } = await read({ shapeDynamics: { sizeControl: 2, minimumDiameter: null, withoutMinimum: true } });
    for (const [pressure, radius] of [[0, 0.25], [0.5, 10], [1, 20]] as const) expect(strokeMarks(snapshot, { pressure })[3]!.radiusX).toBeCloseTo(radius, 6);
  });

  it("포즈가 고정한 회전, 기울기, 필압을 읽는다", async () => {
    const turned = await read({ sampleId: "half", tip: { angle: 20 }, shapeDynamics: { angleControl: 8 }, pose: { rotation: -50 } });
    const tilted = await read({ sampleId: "half", tip: { angle: 20 }, shapeDynamics: { angleControl: 3, sizeControl: 3 }, pose: { tiltX: 0, tiltY: -60 } });
    const pressed = await read({ sampleId: "half", tip: { angle: 20 }, shapeDynamics: { sizeControl: 2 }, pose: { pressure: 30, rotation: 90 } });
    for (const [{ snapshot, approximatedFeatures }, angle, radius] of [[turned, -70, 20], [tilted, -110, 12], [pressed, -20, 6]] as const) {
      const marks = strokeMarks(snapshot, { pressure: 0.9, tilt: [40, 0], twist: 10 });
      expect(farthest(offBy(marks, angle))).toBeLessThan(1e-6);
      expectAll(marks.map(({ radiusX }) => radiusX), radius);
      expect(approximatedFeatures).toEqual([]);
    }
  });

  it("펜 기울기로 굵기를 바꾸는 브러시도 마우스에서 보인다", async () => {
    const { snapshot, approximatedFeatures } = await read({ shapeDynamics: { sizeControl: 3 } });
    expect(strokeMarks(snapshot, { pointerType: "mouse" })[3]!.radiusX).toBe(8);
    expect(approximatedFeatures).toEqual(["penTilt"]);
  });
});

describe("새로 가져온 브러시의 보관", () => {
  // 보관함은 읽을 때 값이 달라지는 브러시를 거절하고, 한 개만 거절돼도 그 쪽의 브러시를 모두 보여 주지 못한다.
  it("제어를 모두 켠 브러시도 적힌 그대로 읽는다", () => {
    const half: SampleInfo = { id: "half", bounds: { x: 0, y: 0, w: 64, h: 64 }, alpha: Uint8Array.from({ length: 64 * 64 }, (_, index) => (index % 64 < 32 ? 255 : 0)) };
    const pressed = control("pen pressure", 0.4, 0.2), settings: Partial<Brush> = {
      transfer: { flowDynamics: pressed, opacityDynamics: control("fade", 0.3, 0.1), wetnessDynamics: off, mixDynamics: off },
      scatter: { bothAxes: false, count: 3, scatterDynamics: control("pen tilt", 3.68), countDynamics: control("off", 0.5) },
      colorDynamics: { foregroundBackground: pressed, hue: 0.5, saturation: 0.2, brightness: 0.2, purity: 0, perTip: false },
      toolOptions: toolOptions({ opacity: 60, flow: 30 }),
    };
    for (const angle of ["direction", "initial direction", "pen pressure", "pen tilt", "stylus wheel", "rotation"] as const) {
      const source = brush({ type: "sampled", ...common, name: "half", sampledData: "half", angle: 200, flipX: true, spacingOn: false }, {
        sizeDynamics: pressed, minimumDiameter: 0.25, angleDynamics: control(angle, 0.1), roundnessDynamics: control("rotation", 0.7), flipX: true, flipY: true,
      }, settings);
      const { payload, ...record } = studioBrushToSqlRecord(createBrush("가져온 붓", imported(source, [half]).snapshot));
      expect(JSON.stringify(sqlRecordToStudioBrush({ ...record, payload }))).toBe(payload);
    }
  });
});

describe("이미 저장한 브러시와 그은 획", () => {
  // 각도 제어를 고치기 전(0150f7458)의 가져오기가 저장한 브러시와, 그 브러시로 아래 획을 그었을 때 남은 자국의 지문이다.
  const payload = JSON.stringify(savedBrush.brush);

  it("보관함에서 읽고 다시 적어도 한 글자도 바뀌지 않는다", () => {
    const record = studioBrushToSqlRecord(normalizeStoredBrush(JSON.parse(payload))!);
    expect(record.payload).toBe(payload);
    expect(JSON.stringify(sqlRecordToStudioBrush(record))).toBe(payload);
  });

  it("그은 획의 자국도 그대로다", () => {
    const { brushId, brushDynamics, brushOpacity, strokeWidth } = normalizeStoredBrush(JSON.parse(payload))!;
    const channel = (value: (index: number) => number) => Array.from({ length: 40 }, (_, index) => Math.round(value(index) * 1_000) / 1_000);
    const xs = channel((index) => 120 + Math.cos(index / 6) * 90), ys = channel((index) => 110 + Math.sin(index / 6) * 70);
    const marks = studioCommittedMarks({
      id: "saved-stroke", type: "draw", kind: "freehand", mode: "pen", points: xs.flatMap((x, index) => [x, ys[index]!]), stroke: "#22334a", strokeWidth,
      opacity: brushOpacity, brush: brushId, sampleSpacing: 1, paintModel: "bounded-flow-v2", brushDynamics,
      pressures: channel((index) => 0.5 + 0.4 * Math.sin(index / 5)), tangentialPressures: channel(() => 0), speeds: channel(() => 0.4),
      tiltXs: channel((index) => 20 + index % 7), tiltYs: channel((index) => 10 - index % 5), twists: channel((index) => index * 9),
    });
    // 삼각함수 등의 끝자리는 운영체제·CPU의 수학 라이브러리에 따라 다를 수 있다.
    // Darwin arm64는 메인 a373baf1과 이 변경 11704db5의 원본 JSON(35,129바이트)이
    // 완전히 같은 것을 따로 재현했다. 기존 환경의 고정 지문은 그대로 유지한다.
    const sha256 = process.platform === "darwin" && process.arch === "arm64"
      ? savedBrush.marks.darwinArm64Sha256 : savedBrush.marks.sha256;
    expect({ count: marks.length, sha256: createHash("sha256").update(JSON.stringify(marks)).digest("hex") }).toEqual({ count: savedBrush.marks.count, sha256 });
  });

  it("새로 긋는 획도 예전 그대로다", () => {
    const saved = normalizeStoredBrush(JSON.parse(payload))!;
    // 아래로 그으면 45도만 더 돌고, 아무리 살살 눌러도 굵기의 40%에서 멈춘다. 새로 가져온 브러시라면 90도이고, 20%까지 가늘어진다.
    expect(farthest(offBy(strokeMarks(saved, { points: heading(90), tilt: [45, 0] }), 30 + 45))).toBeLessThan(1e-6);
    expect(new Set(strokeMarks(saved, { pressure: 0, tilt: [45, 0] }).map(({ radiusX }) => radiusX))).toEqual(new Set([8]));
  });
});
