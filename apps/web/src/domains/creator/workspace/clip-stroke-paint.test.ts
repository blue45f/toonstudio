import { describe, expect, it, vi } from "vitest";
import type { ClipBrushPictures } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-tips";
import type { ClipBrushStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-types";
import { createClipStrokeSheet } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-stroke-sheet";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import { manual } from "../../../../../../tests/corpus/formats/chunked-sqlite-brush-fixtures";
import { strokeOf, strokeStyle } from "../../../../../../tests/corpus/formats/chunked-sqlite-stroke-fixtures";
import { CLIP_PLAIN_PAINT, clipBox, clipFill, clipFillStyle, clipRibbonStyle, clipStroke, clipTipImage, clipTipPictures } from "./clip-convert-test-kit";
import type { ClipPagePicture } from "./clip-page-picture";
import { createClipVectorBudget } from "./clip-stroke-convert";
import { CLIP_STROKE_NOTE, clipStrokeNotes, hasClipBrushTexture, paintClipStrokes, splitClipStrokes, type ClipPaintedStrokes, type ClipStrokePaintContext } from "./clip-stroke-paint";

const ERASER = 27;
/** 켜져 있고 필압을 쓰는 효과. */
const BY_PRESSURE = manual({ flags: 0x11 });

/** 길쭉한 끝 모양 1번, 속이 찬 끝 모양 2번, 종이 질감 7번이 있는 그림들. */
const PICTURES: ClipBrushPictures = {
  tips: new Map([[1, { id: 1, order: 0, flips: 0, images: [clipTipImage(4, 10)] }], [2, { id: 2, order: 0, flips: 0, images: [clipTipImage(4, 5)] }]]),
  textures: new Map([[7, { id: 7, width: 1, height: 1, alpha: Uint8Array.of(51) }]]),
};

describe("선으로 나타낼 수 없는 브러시", () => {
  type StyleArgs = Parameters<typeof strokeStyle>;
  const partsWith = (style: ClipBrushStyle, brushPictures: ClipBrushPictures | null = PICTURES): boolean =>
    splitClipStrokes([strokeOf([{ x: 0, y: 0 }])], false, { brushStyles: new Map([[1, style]]), brushPictures })[0]!.isPainted;

  const both = (style: ClipBrushStyle, brushPictures: ClipBrushPictures | null = PICTURES): readonly [boolean, boolean] => [hasClipBrushTexture(style, brushPictures), partsWith(style, brushPictures)];

  it("굳은 펜은 선으로 남긴다", () => {
    expect(both(strokeStyle())).toEqual([false, false]);
    // 켜기만 하고 입력을 쓰지 않는 효과와, 꺼진 효과는 획을 따라 달라지지 않는다.
    expect(both(strokeStyle({}, { Hardness: 0.99, FlowBase: 0.3 }, { FlowEffector: manual({ flags: 1 }), OpacityEffector: manual({ flags: 0x10 }), SizeEffector: BY_PRESSURE }))).toEqual([false, false]);
  });

  it("속이 찬 끝 모양 그림도 선으로 남긴다", () => {
    expect(both(strokeStyle({ StyleFlag: 0x10, PatternStyle: 2 }))).toEqual([false, false]);
    // 끝 모양 그림은 굳기를 쓰지 않는다.
    expect(both(strokeStyle({ StyleFlag: 0x10, PatternStyle: 2 }, { Hardness: 0.2 }))).toEqual([false, false]);
    expect(both(strokeStyle({ StyleFlag: 0x10, PatternStyle: 2, TextureFlag: 1, TexturePattern: 7 }))).toEqual([true, true]);
    expect(both(strokeStyle({ StyleFlag: 0x10, PatternStyle: 2, TextureFlag: 1, TexturePattern: 9 }))).toEqual([true, false]);
  });

  it("지름의 0.3배보다 넓게 띄운 고정 간격이면 칠한다", () => {
    const spaced = (IntervalBase: number, AutoIntervalType = 0) => both(strokeStyle({ AutoIntervalType }, { IntervalBase }));
    expect([spaced(0.3), spaced(0.31), spaced(1, 2)]).toEqual([[false, false], [true, true], [false, false]]);
  });

  it.each<{ name: string; args: StyleArgs }>([
    { name: "끝 모양 그림", args: [{ StyleFlag: 0x10, PatternStyle: 1 }] },
    { name: "종이 질감", args: [{ TextureFlag: 1, TexturePattern: 7 }] },
    { name: "부드러운 끝", args: [{}, { Hardness: 0.98 }] },
    { name: "필압으로 바뀌는 흐름", args: [{}, {}, { FlowEffector: BY_PRESSURE }] },
    { name: "필압으로 바뀌는 불투명도", args: [{}, {}, { OpacityEffector: BY_PRESSURE }] },
    { name: "기울기", args: [{}, {}, { FlowEffector: manual({ flags: 0x21 }) }] },
    { name: "속도", args: [{}, {}, { FlowEffector: manual({ flags: 0x41 }) }] },
    { name: "무작위", args: [{}, {}, { FlowEffector: manual({ flags: 0x81 }) }] },
  ])("$name: 칠한다", ({ args }) => {
    expect(both(strokeStyle(...args))).toEqual([true, true]);
  });

  it.each<{ name: string; style: ClipBrushStyle }>([
    { name: "찾지 못한 끝 모양", style: strokeStyle({ StyleFlag: 0x10, PatternStyle: 9 }, { Hardness: 0.5 }) },
    { name: "찾지 못한 종이 질감", style: strokeStyle({ TextureFlag: 1, TexturePattern: 9 }) },
    { name: "리본", style: strokeStyle({ StyleFlag: 0x30, PatternStyle: 1 }) },
    { name: "속이 찬 그림의 리본", style: strokeStyle({ StyleFlag: 0x30, PatternStyle: 2 }) },
    { name: "분사", style: strokeStyle({ SprayFlag: 1 }) },
    { name: "부드러운 분사", style: strokeStyle({ SprayFlag: 1 }, { Hardness: 0.5 }) },
    { name: "이중 브러시", style: { ...strokeStyle(), dualStyle: strokeStyle() } },
    { name: "부드러운 이중 브러시", style: { ...strokeStyle({}, { Hardness: 0.5 }), dualStyle: strokeStyle() } },
  ])("$name: 찍을 수 없어 선으로 남긴다", ({ style }) => {
    expect(both(style)).toEqual([true, false]);
  });

  it("그림이 모두 비었거나 읽지 않은 끝 모양은 칠하지 않는다", () => {
    const style = strokeStyle({ StyleFlag: 0x10, PatternStyle: 1 });
    expect([clipTipPictures(null), null, clipTipPictures(null, clipTipImage(4, 10)), clipTipPictures(null, clipTipImage(4, 5))].map((pictures) => both(style, pictures))).toEqual([[true, false], [true, false], [true, true], [false, false]]);
    // 질감 번호가 0이면 질감이 없다.
    expect(both(strokeStyle({ TextureFlag: 1, TexturePattern: 0 }))).toEqual([false, false]);
  });

  it("선으로 옮긴 획에서 달라진 것을 알린다", () => {
    const { texture, missingStyle, composite } = CLIP_STROKE_NOTE;
    const read = { brushStyles: new Map<number, ClipBrushStyle>(), brushPictures: PICTURES };
    const soft = strokeStyle({ CompositeMode: 2 }, { Hardness: 0.5 });
    expect([clipStrokeNotes(soft, read, true), clipStrokeNotes(soft, read, false)]).toEqual([[texture, composite], [composite]]);
    expect([0, ERASER, 31, 5].map((CompositeMode) => clipStrokeNotes(strokeStyle({ CompositeMode }), read, true))).toEqual([[], [], [composite], [composite]]);
    expect([1, 2].map((PatternStyle) => clipStrokeNotes(strokeStyle({ StyleFlag: 0x10, PatternStyle }), read, true))).toEqual([[texture], []]);
    expect([clipStrokeNotes(null, read, true), clipStrokeNotes(null, { ...read, brushStyles: null }, true), clipStrokeNotes(null, read, false)]).toEqual([[missingStyle], [texture], []]);
  });
});

describe("splitClipStrokes", () => {
  /** 획의 종류: p 굳은 펜, s 칠하는 펜, e 지우개, f 흐름이 약한 지우개, n 흐름을 쓰지 않는 지우개, o 불투명도가 약한 지우개, x 보이지 않는 지우개, t 칠하는 지우개, ? 설정이 없는 획. */
  const STYLES = new Map([
    [1, strokeStyle()],
    [2, strokeStyle({}, { Hardness: 0.5 })],
    [3, strokeStyle({ CompositeMode: ERASER })],
    [4, strokeStyle({ CompositeMode: ERASER }, { FlowBase: 0.98 }, { FlowEffector: manual({ flags: 1 }) })],
    [5, strokeStyle({ CompositeMode: ERASER }, { Hardness: 0.5 })],
    [6, strokeStyle({ CompositeMode: ERASER }, { FlowBase: 0.5 })],
  ]);
  const KINDS: Readonly<Record<string, readonly [number, number?]>> = { p: [1], s: [2], e: [3], f: [4], n: [6], o: [3, 0.98], x: [3, 0], t: [5], "?": [77] };
  /** 묶음마다 획의 종류를 적고, 칠하는 묶음은 대문자로 적는다. */
  const split = (kinds: string, { hasFill = false, needsPicture = false } = {}): string => {
    const objects = [...kinds].map((kind) => strokeOf([{ x: 0, y: 0 }], { brushStyleId: KINDS[kind]![0], opacity: KINDS[kind]![1] ?? 1 }));
    const parts = splitClipStrokes(objects, hasFill, { brushStyles: STYLES, brushPictures: null, needsPicture });
    expect(parts.flatMap((part) => part.objects)).toEqual(objects);
    return parts.map((part) => {
      const names = part.objects.map((object) => kinds[objects.indexOf(object)]).join("");
      return part.isPainted ? names.toUpperCase() : names;
    }).join(" ");
  };

  it.each([
    ["", ""],
    ["ppp", "ppp"],
    ["p?p", "p?p"],
    ["sss", "SSS"],
    ["ppsspp", "pp SS pp"],
    // 굳은 획을 지우는 굳은 지우개는 선을 자른다.
    ["pep", "pep"],
    ["pepss", "pep SS"],
    // 약한 지우개까지는 함께 칠한다.
    ["pfp", "PF p"],
    ["pop", "PO p"],
    // 흐름 효과를 끈 설정은 흐름을 쓰지 않는다.
    ["pnp", "pnp"],
    ["pepopp", "PEPO pp"],
    ["ptp", "PT p"],
    // 칠한 획을 지우는 지우개까지는 함께 칠한다.
    ["ppsep", "PPSE p"],
    ["psepsep", "PSEPSE p"],
    ["seps", "SEPS"],
    // 보이지 않는 지우개는 세지 않는다.
    ["psxp", "p S xp"],
    ["pxp", "pxp"],
    // 칠하는 획 사이에 낀 선이 더 적으면 함께 칠한다.
    ["pspssp", "p SPSS p"],
    ["spps", "S pp S"],
    ["sps", "SPS"],
    ["spsppps", "S p S ppp S"],
  ])("%s → %s", (kinds, expected) => {
    expect(split(kinds)).toBe(expected);
  });

  it("점마다 진하기 배율이 다른 획과, 배율이 낮은 지우개도 칠한다", () => {
    const FLOWING = new Map([[1, strokeStyle({}, {}, { FlowEffector: manual({ flags: 1 }) })], [2, strokeStyle({ CompositeMode: ERASER }, {}, { FlowEffector: manual({ flags: 1 }) })], [3, strokeStyle()]]);
    const isPainted = (brushStyleId: number, opacities: readonly number[], details = true): boolean => {
      const object = strokeOf(opacities.map((opacity, x) => ({ x, y: 0, opacity })), { brushStyleId });
      return splitClipStrokes([details ? object : { ...object, points: { ...object.points, details: null } }], false, { brushStyles: FLOWING, brushPictures: null })[0]!.isPainted;
    };
    expect([isPainted(1, [1, 0.98]), isPainted(1, [0.9, 1, 0.9]), isPainted(1, [0.5, 0.5]), isPainted(1, [1, 0.995])]).toEqual([true, true, false, false]);
    expect([isPainted(2, [0.98, 0.98]), isPainted(2, [1, 1])]).toEqual([true, false]);
    // 흐름 효과가 꺼져 있거나 점의 칸을 싣지 않은 획은 배율을 쓰지 않는다.
    expect([isPainted(3, [1, 0.5]), isPainted(1, [1, 0.5], false), isPainted(1, [])]).toEqual([false, false, false]);
  });

  it("채움이 있으면 지우개까지 함께 칠한다", () => {
    expect([split("pep", { hasFill: true }), split("ppp", { hasFill: true }), split("pxp", { hasFill: true })]).toEqual(["PE p", "ppp", "pxp"]);
  });

  it("레이어를 어차피 그림으로 옮기면 모두 칠한다", () => {
    expect(split("ppp", { needsPicture: true })).toBe("PPP");
    expect(splitClipStrokes([], true, { brushStyles: STYLES, brushPictures: null, needsPicture: true })).toEqual([]);
  });

  it("묶음이 열둘보다 많으면 처음 칠할 획부터 마지막 칠할 획까지를 함께 칠한다", () => {
    // 칠하는 획 여섯과 사이의 선 다섯: 묶음 열둘.
    expect(split(`${"pps".repeat(6)}`)).toBe(Array.from({ length: 6 }, () => "pp S").join(" "));
    expect(split(`${"pps".repeat(6)}pp`)).toBe(`pp ${`S${"PPS".repeat(5)}`} pp`);
  });

  it("브러시 설정을 읽지 않은 문서는 모두 선으로 남긴다", () => {
    const objects = [strokeOf([{ x: 0, y: 0 }], { opacity: 0.5 })];
    expect(splitClipStrokes(objects, true, { brushStyles: null, brushPictures: null })).toEqual([{ objects, isPainted: false }]);
  });
});

describe("paintClipStrokes", () => {
  const RED = { r: 200, g: 20, b: 10 };
  const GREEN = { r: 0, g: 255, b: 0 };
  const STYLES = new Map([
    [1, strokeStyle()],
    [2, strokeStyle({ AntiAlias: 1 }, { Hardness: 0.5 })],
    [3, strokeStyle({ CompositeMode: ERASER })],
    [4, clipRibbonStyle()],
    [5, clipRibbonStyle({ CompositeMode: ERASER })],
  ]);
  const contextWith = (more: Partial<ClipStrokePaintContext> = {}): ClipStrokePaintContext => ({
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    canvas: { width: 100, height: 80 },
    brushStyles: STYLES,
    fillStyles: new Map([[1, clipFillStyle()]]),
    ...CLIP_PLAIN_PAINT,
    brushPictures: clipTipPictures(clipTipImage(4, 10)),
    budget: createClipVectorBudget(),
    pace: async () => {},
    ...more,
  });
  const paint = async (objects: readonly ClipVectorObject[], more: Partial<ClipStrokePaintContext> = {}, fills: readonly ClipVectorObject[] = []): Promise<ClipPaintedStrokes> => {
    const painted = await paintClipStrokes(objects, fills, contextWith(more));
    if (painted === null) throw new Error("칠하지 못했다");
    return painted;
  };
  const stroke = (from: readonly [number, number], to: readonly [number, number], overrides: Partial<ClipVectorObject> = {}): ClipVectorObject =>
    strokeOf([{ x: from[0], y: from[1] }, { x: to[0], y: to[1] }], { brushSize: 4, mainColor: RED, ...overrides });
  /** 캔버스의 (x, y)에 있는 화소. 그림 밖이면 투명하다. */
  const at = (picture: ClipPagePicture | null, x: number, y: number): readonly number[] => {
    if (picture === null) throw new Error("그림이 없다");
    const [column, row] = [x - picture.x / picture.pixel, y - picture.y / picture.pixel];
    return column < 0 || row < 0 || column >= picture.width || row >= picture.height ? [0, 0, 0, 0] : [...picture.data.subarray((row * picture.width + column) * 4, (row * picture.width + column) * 4 + 4)];
  };

  it("획을 차례로 찍은 화소를 그대로 담고, 칠한 곳만 남긴다", async () => {
    const strokes = [stroke([20, 20], [60, 40], { brushStyleId: 2 }), stroke([30, 60], [70, 30], { brushStyleId: 2, opacity: 0.5, mainColor: GREEN })];
    const { picture, notes } = await paint(strokes);
    const whole = createClipStrokeSheet({ x: 0, y: 0, width: 100, height: 80 }, { brushPictures: null, offsetX: 0, offsetY: 0, isAliased: false, isCoverageOnly: false, budget: { stampedPixels: 1e9 }, pace: async () => {} });
    for (const object of strokes) await whole.stamp(object, STYLES.get(2)!);
    for (let y = 0; y < 80; y += 1) for (let x = 0; x < 100; x += 1) expect(at(picture, x, y)).toEqual([...whole.data.subarray((y * 100 + x) * 4, (y * 100 + x) * 4 + 4)].every((value) => value === 0) ? [0, 0, 0, 0] : [...whole.data.subarray((y * 100 + x) * 4, (y * 100 + x) * 4 + 4)]);
    // 네 변에 모두 칠한 화소가 있다.
    const { width, height, data } = picture!;
    expect(data).toHaveLength(width * height * 4);
    const shown = Array.from({ length: width * height }, (_value, index) => index).filter((index) => data[index * 4 + 3]! > 0);
    expect([Math.min(...shown.map((index) => index % width)), Math.max(...shown.map((index) => index % width)), Math.min(...shown), Math.max(...shown.map((index) => Math.floor(index / width)))].map((value, side) => (side === 2 ? Math.floor(value / width) : value))).toEqual([0, width - 1, 0, height - 1]);
    expect(notes).toEqual([CLIP_STROKE_NOTE.painted]);
  });

  it("레이어 오프셋과 페이지 배율을 따라 놓인다", async () => {
    const plain = (await paint([stroke([20, 20], [60, 20])])).picture!;
    const moved = (await paint([stroke([20, 20], [60, 20])], { scale: 0.5, offsetX: 7, offsetY: -5 })).picture!;
    expect([moved.x, moved.y, moved.pixel]).toEqual([(plain.x + 7) / 2, (plain.y - 5) / 2, 0.5]);
    expect([moved.width, moved.height, moved.data]).toEqual([plain.width, plain.height, plain.data]);
  });

  it("캔버스 밖은 잘라 내고, 남는 것이 없으면 그림이 없다", async () => {
    const { picture } = await paint([stroke([-30, 40], [20, 40])]);
    expect([picture!.x, picture!.x + picture!.width > 20, at(picture, 0, 40)[3]]).toEqual([0, true, 255]);
    const corner = (await paint([stroke([95, 76], [140, 100])])).picture!;
    expect([corner.x + corner.width, corner.y + corner.height]).toEqual([100, 80]);
    for (const [from, to] of [[[300, 40], [400, 40]], [[-90, 40], [-40, 40]], [[40, 200], [40, 300]], [[40, -90], [40, -40]]] as const) expect(await paint([stroke(from, to)])).toEqual({ picture: null, notes: [] });
    // 네모는 캔버스에 걸치지만 칠한 화소는 없다.
    expect((await paint([stroke([20, 20], [60, 20], { brushSize: 0 })])).picture).toBeNull();
    expect((await paint([])).picture).toBeNull();
  });

  it("점마다 배율이 큰 획도 잘리지 않는다", async () => {
    const wide = strokeOf([{ x: 40, y: 40, width: 3 }, { x: 60, y: 40, width: 3 }], { brushSize: 8, bounds: { left: 40, top: 40, right: 61, bottom: 41 } });
    const { picture } = await paint([wide]);
    expect([at(picture, 50, 18)[3], at(picture, 50, 62)[3], at(picture, 18, 40)[3], at(picture, 82, 40)[3]]).toEqual([255, 255, 255, 255]);
  });

  it("채움을 먼저 칠하고 그 위의 획과 지우개를 차례로 얹는다", async () => {
    const fills = [clipFill(clipBox(10, 10, 50, 50), { mainColor: GREEN, opacity: 0.5 }), clipFill(clipBox(60, 10, 90, 50), { mainColor: GREEN, opacity: 0 })];
    const { picture, notes } = await paint([stroke([20, 20], [40, 20]), stroke([30, 0], [30, 60], { brushStyleId: 3, brushSize: 3 })], {}, fills);
    expect([at(picture, 15, 40).slice(0, 3), at(picture, 22, 20), at(picture, 30, 20)[3], at(picture, 30, 45)[3], at(picture, 70, 30)[3]]).toEqual([[0, 255, 0], [200, 20, 10, 255], 0, 0, 0]);
    expect(Math.abs(at(picture, 15, 40)[3]! - 127.5)).toBeLessThanOrEqual(1);
    expect(notes).toEqual([CLIP_STROKE_NOTE.painted]);
  });

  it("화소에 걸친 채움은 걸친 만큼 옅게 칠하고, 1px 폭도 칠한다", async () => {
    const { picture } = await paint([], {}, [clipFill(clipBox(10.5, 10.5, 20.5, 20.5), { mainColor: GREEN }), clipFill(clipBox(40, 10, 41, 20), { mainColor: GREEN }), clipFill(clipBox(50, 30, 60, 31), { mainColor: GREEN })]);
    expect([at(picture, 15, 15)[3], at(picture, 40, 15)[3], at(picture, 41, 15)[3], at(picture, 55, 30)[3]]).toEqual([255, 255, 0, 255]);
    for (const [x, y] of [[10, 15], [20, 15], [15, 10], [15, 20]] as const) expect(Math.abs(at(picture, x, y)[3]! - 127.5)).toBeLessThan(8);
  });

  it("채움은 레이어 오프셋을 따라 옮기고 캔버스 밖을 잘라 낸다", async () => {
    const { picture } = await paint([], { offsetX: 60, offsetY: 40 }, [clipFill(clipBox(10, 10, 80, 80), { mainColor: GREEN })]);
    expect(picture).toMatchObject({ x: 70, y: 50, width: 30, height: 30 });
    expect(await paint([], {}, [clipFill(clipBox(200, 10, 280, 80))])).toEqual({ picture: null, notes: [] });
  });

  it("리본도 획의 차례에 얹고, 지우는 리본은 지운다", async () => {
    const ribbon = (x: number, brushStyleId: number, opacity = 1) => clipStroke([{ x, y: 5 }, { x, y: 45 }], 2, { brushStyleId, opacity, mainColor: RED });
    const { picture, notes } = await paint([ribbon(30, 4), ribbon(50, 4, 0.5), stroke([10, 60], [90, 60]), ribbon(30, 5), clipStroke([{ x: 70, y: 5 }], 2, { brushStyleId: 4 })]);
    expect([at(picture, 30, 20)[3], at(picture, 50, 20), at(picture, 50, 60)[3], at(picture, 70, 5)[3]]).toEqual([0, [200, 20, 10, 127], 255, 0]);
    expect(notes).toEqual([CLIP_STROKE_NOTE.painted]);
  });

  it("그려지는 것이 없는 리본은 조용히 뺀다", async () => {
    expect(await paint([clipStroke([{ x: 70, y: 5 }], 2, { brushStyleId: 4 })])).toEqual({ picture: null, notes: [] });
  });

  it("찍을 수 없는 획은 선으로 얹고 알린다", async () => {
    // 점의 칸을 싣지 않은 획은 찍을 자리를 모른다.
    const bare = (brushStyleId: number | null, overrides: Partial<ClipVectorObject> = {}): ClipVectorObject => {
      const object = clipStroke([{ x: 20, y: 40 }, { x: 60, y: 40 }], 4, { brushStyleId, mainColor: RED, ...overrides });
      return { ...object, points: { ...object.points, details: null } };
    };
    const soft = await paint([bare(2, { opacity: 0.5 })]);
    expect([soft.notes, at(soft.picture, 40, 40).slice(0, 3)]).toEqual([[CLIP_STROKE_NOTE.texture, CLIP_STROKE_NOTE.painted], [200, 20, 10]]);
    expect(Math.abs(at(soft.picture, 40, 40)[3]! - 127.5)).toBeLessThanOrEqual(1);
    const plain = await paint([bare(1), bare(3, { brushSize: 6 })]);
    expect([plain.notes, plain.picture]).toEqual([[], null]);
    // 선의 진하기에 획의 불투명도를 곱한다.
    const faint = await paint([bare(1, { opacity: 0.5 })], { brushStyles: new Map([[1, strokeStyle({}, { FlowBase: 0.05 }, { FlowEffector: manual({ flags: 1 }) })]]) });
    const density = (at((await paint([bare(1)], { brushStyles: new Map([[1, strokeStyle({}, { FlowBase: 0.05 }, { FlowEffector: manual({ flags: 1 }) })]]) })).picture, 40, 40)[3] ?? 0) / 255;
    expect(density).toBeLessThan(0.5);
    expect(Math.abs(at(faint.picture, 40, 40)[3]! - 255 * density * 0.5)).toBeLessThanOrEqual(2);
    expect((await paint([bare(77)])).notes).toEqual([CLIP_STROKE_NOTE.missingStyle, CLIP_STROKE_NOTE.painted]);
    expect((await paint([bare(1)], { brushStyles: null })).notes).toEqual([CLIP_STROKE_NOTE.texture, CLIP_STROKE_NOTE.painted]);
    expect((await paint([bare(1, { brushSize: 0 })])).notes).toEqual([]);
  });

  it("좌표가 잘못된 획은 빼고, 보이지 않는 획은 조용히 뺀다", async () => {
    const { picture, notes } = await paint([strokeOf([{ x: Number.NaN, y: 0 }, { x: 20, y: 20 }], { brushSize: 4 }), stroke([20, 20], [60, 20], { opacity: 0 }), stroke([20, 60], [60, 60])]);
    expect([at(picture, 40, 20)[3], at(picture, 40, 60)[3], notes]).toEqual([0, 255, [CLIP_STROKE_NOTE.broken, CLIP_STROKE_NOTE.painted]]);
  });

  it("잘못된 좌표만 있어도 가져오지 못한 원인을 알린다", async () => {
    const invalid = strokeOf([{ x: Number.NaN, y: Number.NaN }], { brushSize: 4 });
    expect(await paint([invalid])).toEqual({ picture: null, notes: [CLIP_STROKE_NOTE.broken] });
  });

  it("합성 모드를 알리고, 레이어를 어차피 그림으로 옮길 때는 칠했다고 알리지 않는다", async () => {
    const brushStyles = new Map([[1, strokeStyle({ CompositeMode: 2 })]]);
    expect((await paint([stroke([20, 20], [60, 20])], { brushStyles })).notes).toEqual([CLIP_STROKE_NOTE.painted, CLIP_STROKE_NOTE.composite]);
    expect((await paint([stroke([20, 20], [60, 20])], { brushStyles, needsPicture: true })).notes).toEqual([CLIP_STROKE_NOTE.composite]);
  });

  it("색은 다 칠한 그림에 한 번만 바꾼다", async () => {
    const recolor = vi.fn((pixels: Uint8Array) => void pixels.fill(9));
    const ribbon = clipStroke([{ x: 30, y: 5 }, { x: 30, y: 45 }], 2, { brushStyleId: 4 });
    const { picture } = await paint([stroke([20, 20], [60, 20]), ribbon], { recolor });
    expect(recolor.mock.calls.map(([pixels]) => pixels)).toEqual([picture!.data]);
    expect(at(picture, 30, 20)).toEqual([9, 9, 9, 9]);
  });

  it("칠할 화소나 찍을 화소가 모자라면 null이고, 칠한 만큼 뺀다", async () => {
    const object = stroke([20, 20], [60, 20]);
    const run = (sheet: { pixels: number; stampedPixels: number }): Promise<ClipPaintedStrokes | null> => paintClipStrokes([object], [], contextWith({ budget: { ...createClipVectorBudget(), sheet } }));
    const enough = { pixels: 100_000, stampedPixels: 1e9 };
    expect(await run(enough)).not.toBeNull();
    const used = 100_000 - enough.pixels;
    // 획의 네모에 끝이 닿는 6px과 여유 1px을 더한 칸이다.
    expect(used).toBe((60 - 20 + 2 * 6 + 2) * (2 * 6 + 2));
    expect(enough.stampedPixels).toBeLessThan(1e9);
    const failed = { pixels: used, stampedPixels: 10 };
    expect(await run(failed)).toBeNull();
    expect(failed.pixels).toBe(0);
    expect([await run({ pixels: used, stampedPixels: 1e9 }) === null, await run({ pixels: used - 1, stampedPixels: 1e9 }), await run({ pixels: used, stampedPixels: 10 })]).toEqual([false, null, null]);
    // 한 장의 한도(6700만 화소)를 넘는 캔버스는 칠하지 않는다.
    expect(await paintClipStrokes([stroke([0, 0], [9000, 9000])], [], contextWith({ canvas: { width: 9000, height: 9000 } }))).toBeNull();
  });

  it("획마다 쉬고, 쉬다가 던진 오류를 넘긴다", async () => {
    const pace = vi.fn(async () => {});
    await paint([stroke([20, 20], [60, 20]), stroke([20, 40], [60, 40])], { pace }, [clipFill(clipBox(0, 0, 9, 9))]);
    expect(pace).toHaveBeenCalledTimes(3);
    const stopped = new Error("취소");
    await expect(paint([stroke([20, 20], [60, 20])], { pace: () => Promise.reject(stopped) })).rejects.toBe(stopped);
  });
});
