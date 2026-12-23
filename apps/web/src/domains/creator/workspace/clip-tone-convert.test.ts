/** `.clip` 레이어 효과 '톤'을 걸 레이어를 고르고, 톤을 걸 그림을 원본 해상도로 칠하는 규칙. */
import { describe, expect, it } from "vitest";
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipFillPainter } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-gradient-paint";
import { clipLayer, clipToneEffects } from "./clip-convert-test-kit";
import { clipShownArea, clipToneNotes, createClipTones, paintClipArt, paintClipFill, type ClipPaintedLayer } from "./clip-tone-convert";
import type { ClipArtPiece } from "./clip-vector-convert";

const pace = async (): Promise<void> => {};
const CANVAS = { width: 40, height: 20 };
const STILL = { center: { x: 0, y: 0 }, position: { x: 0, y: 0 }, scaleX: 1, scaleY: 1, rotationDegrees: 0 };

describe("createClipTones", () => {
  const isToned = (layers: readonly ClipLayer[], canvas = CANVAS): readonly boolean[] => {
    const { toneOf } = createClipTones(layers, canvas);
    return layers.map((layer) => toneOf(layer) !== null);
  };

  it("그림으로 옮기는 레이어와 채움과 벡터에 걸고, 글자와 폴더에는 걸지 않는다", () => {
    const kinds = ["raster", "keyframe", "model3d", "image-material", "other", "fill", "vector", "text", "folder", "frame-folder", "paper", "adjustment"] as const;
    expect(isToned(kinds.map((kind, index) => clipLayer({ index, kind, ...clipToneEffects() })))).toEqual([true, true, true, true, true, true, true, false, false, false, false, false]);
    expect(isToned([clipLayer({ index: 0, kind: "raster" }), clipLayer({ index: 1, kind: "raster", ...clipToneEffects({ enabled: false }) })])).toEqual([false, false]);
  });

  it("새로 칠하는 레이어는 키프레임으로 옮긴 것이거나 캔버스가 너무 크면 걸지 않는다", () => {
    const moved = { transform: STILL };
    expect(isToned([
      clipLayer({ index: 0, kind: "folder", ...moved }),
      clipLayer({ index: 1, kind: "fill", parentIndex: 0, ...clipToneEffects() }),
      clipLayer({ index: 2, kind: "vector", ...clipToneEffects(), ...moved }),
      clipLayer({ index: 3, kind: "raster", parentIndex: 0, ...clipToneEffects(), ...moved }),
    ])).toEqual([false, false, false, true]);
    const layers = [clipLayer({ index: 0, kind: "fill", ...clipToneEffects() }), clipLayer({ index: 1, kind: "raster", ...clipToneEffects() })];
    expect(isToned(layers, { width: 8192, height: 8192 })).toEqual([true, true]);
    expect(isToned(layers, { width: 8192, height: 8193 })).toEqual([false, true]);
  });

  it("불투명도를 톤에 넣는 레이어는 불투명하게 바꾸고, 나머지는 그대로 둔다", () => {
    const faded = clipLayer({ index: 0, kind: "raster", opacity: 0.4, ...clipToneEffects({ reflectLayerOpacity: true }) });
    const plain = clipLayer({ index: 1, kind: "raster", opacity: 0.4, ...clipToneEffects({ reflectLayerOpacity: false }) });
    const text = clipLayer({ index: 2, kind: "text", opacity: 0.4, ...clipToneEffects({ reflectLayerOpacity: true }) });
    const { layers, toneOf } = createClipTones([faded, plain, text], CANVAS);
    expect(layers.map(({ opacity }) => opacity)).toEqual([1, 0.4, 0.4]);
    expect([layers[1], layers[2]]).toEqual([plain, text]);
    expect([toneOf(layers[0]!)?.opacity, toneOf(layers[1]!)?.opacity]).toEqual([0.4, 1]);
  });
});

describe("clipToneNotes", () => {
  it("망점을 이미지로 찍었다고 알리고, 모양을 바꿨으면 그것도 알린다", () => {
    const notesOf = (dotShape: number) => {
      const layer = clipLayer({ index: 0, kind: "raster", ...clipToneEffects({ dotShape }) });
      return clipToneNotes(createClipTones([layer], CANVAS).toneOf(layer)!);
    };
    const painted = "톤 효과는 망점을 찍은 이미지로 가져왔어요. Studio에서는 농도나 선 수, 각도를 바꿀 수 없어요.";
    expect(notesOf(2)).toEqual([painted]);
    expect(notesOf(22)).toEqual([painted, "꽃이나 하트처럼 그림으로 된 망점은 옮기지 못해 둥근 점으로 찍었어요."]);
  });
});

describe("clipShownArea", () => {
  /** 캔버스 4px마다 한 칸이고, 페이지는 캔버스의 절반 크기다. */
  const grid = { step: 4, width: 10, height: 5, density: 0.5 };
  const planeOf = (...cells: readonly (readonly [column: number, row: number])[]): Uint8Array => {
    const plane = new Uint8Array(50);
    for (const [column, row] of cells) plane[row * 10 + column] = 1;
    return plane;
  };

  it("가리는 것이 없으면 캔버스 전체이고, 있으면 보이는 칸들을 감싼 곳이다", () => {
    expect(clipShownArea(null, CANVAS, 0.5)).toEqual({ x: 0, y: 0, width: 40, height: 20 });
    expect(clipShownArea({ grid, plane: planeOf([2, 1], [4, 3]) }, CANVAS, 0.5)).toEqual({ x: 8, y: 4, width: 12, height: 12 });
    expect(clipShownArea({ grid, plane: planeOf() }, CANVAS, 0.5)).toBeNull();
  });

  it("페이지 배율이 딱 떨어지지 않아도 칸의 경계는 캔버스의 화소에 맞는다", () => {
    for (const scale of [0.7, 0.3, 720 / 6071]) {
      const areas = [0, 1, 2, 3, 4].map((row) => clipShownArea({ grid: { ...grid, density: 1 / (scale * grid.step) }, plane: planeOf([row * 2, row]) }, CANVAS, scale));
      expect({ scale, areas }).toEqual({ scale, areas: [0, 1, 2, 3, 4].map((row) => ({ x: row * 8, y: row * 4, width: 4, height: 4 })) });
    }
  });

  it("마지막 칸이 캔버스 밖까지 걸치면 캔버스에서 자른다", () => {
    expect(clipShownArea({ grid, plane: planeOf([9, 4]) }, { width: 38, height: 17 }, 0.5)).toEqual({ x: 36, y: 16, width: 2, height: 1 });
  });
});

/** 화소마다의 색과 알파. */
const pixelsOf = ({ data }: ClipPaintedLayer): readonly (readonly number[])[] => Array.from({ length: data.length / 4 }, (_value, at) => [...data.subarray(at * 4, at * 4 + 4)]);

describe("paintClipFill", () => {
  it("한 색이면 자리를 보지 않고, 그라데이션이면 화소의 왼쪽 위 자리의 색을 칠한다", async () => {
    const solid: ClipFillPainter = { colors: Uint8Array.of(1, 2, 3, 4), indexAt: () => { throw new Error("묻지 않는다"); }, detail: Infinity, line: null };
    expect(await paintClipFill(solid, { x: 5, y: 6, width: 2, height: 1 }, pace)).toEqual({ extent: { x: 5, y: 6, width: 2, height: 1 }, data: Uint8Array.of(1, 2, 3, 4, 1, 2, 3, 4) });
    const asked: string[] = [];
    const steps: ClipFillPainter = { colors: Uint8Array.of(10, 0, 0, 255, 20, 1, 2, 128), indexAt: (x, y) => { asked.push(`${x},${y}`); return x === 7 ? -1 : x - 5; }, detail: Infinity, line: null };
    expect(pixelsOf(await paintClipFill(steps, { x: 5, y: 6, width: 3, height: 1 }, pace))).toEqual([[10, 0, 0, 255], [20, 1, 2, 128], [0, 0, 0, 0]]);
    expect(asked).toEqual(["5,6", "6,6", "7,6"]);
  });

  it("긴 그림에서는 쉬어 가며 칠한다", async () => {
    let rests = 0;
    const solid: ClipFillPainter = { colors: Uint8Array.of(0, 0, 0, 255), indexAt: () => 0, detail: Infinity, line: null };
    await paintClipFill(solid, { x: 0, y: 0, width: 1, height: 129 }, async () => { rests += 1; });
    expect(rests).toBe(3);
  });
});

describe("paintClipArt", () => {
  const site = { scale: 0.5, canvas: CANVAS, pace };
  /** 페이지 좌표의 네모. */
  const box = (left: number, top: number, right: number, bottom: number, color: string, opacity = 1): ClipArtPiece => ({ kind: "shape", shape: { points: [left, top, right, top, right, bottom, left, bottom], color, opacity } });
  const at = ({ extent, data }: ClipPaintedLayer, x: number, y: number): readonly number[] => {
    const from = ((y - extent.y) * extent.width + x - extent.x) * 4;
    return [...data.subarray(from, from + 4)];
  };

  it("페이지 좌표의 도형을 캔버스의 화소로 칠한다. 칸은 도형보다 한 화소씩 넓다", async () => {
    const painted = (await paintClipArt([box(2, 3, 5, 4, "#0a141e")], site))!;
    expect(painted.extent).toEqual({ x: 3, y: 5, width: 8, height: 4 });
    expect(painted.data).toHaveLength(8 * 4 * 4);
    const filled = pixelsOf(painted).filter(([, , , alpha]) => alpha! > 0);
    expect([filled.length, new Set(filled.map(String))]).toEqual([12, new Set(["10,20,30,255"])]);
    expect([at(painted, 4, 6), at(painted, 9, 7), at(painted, 3, 6), at(painted, 10, 7), at(painted, 4, 8)].map(([, , , alpha]) => alpha)).toEqual([255, 255, 0, 0, 0]);
  });

  it("뒤에 놓이는 것부터 겹쳐 칠한다. 옅은 것은 아래의 색이 비친다", async () => {
    const painted = (await paintClipArt([box(0, 0, 4, 4, "#ff0000"), box(2, 0, 6, 4, "#0000ff", 0.5), box(5, 0, 8, 4, "#00ff00", 0.5)], site))!;
    expect(painted.extent).toEqual({ x: 0, y: 0, width: 17, height: 9 });
    expect([at(painted, 2, 2), at(painted, 5, 2), at(painted, 9, 2), at(painted, 14, 2)]).toEqual([[255, 0, 0, 255], [127, 0, 128, 255], [0, 0, 255, 128], [0, 255, 0, 128]]);
    // 두 옅은 색이 겹친 곳: 위의 것이 128, 아래의 것이 128 × 127 ÷ 255만큼이다.
    expect(at(painted, 11, 2)).toEqual([0, 170, 85, 192]);
    // 섞은 색은 반올림한다: (16 × 128 + 200 × 127) ÷ 255 = 107.6, 65.9, 49.0.
    const mixed = (await paintClipArt([box(0, 0, 2, 2, "#c86432"), box(0, 0, 2, 2, "#102030", 0.5)], site))!;
    expect(at(mixed, 1, 1)).toEqual([108, 66, 49, 255]);
  });

  it("조각마다 쉬어 간다", async () => {
    let rests = 0;
    await paintClipArt([box(0, 0, 1, 1, "#000000"), box(1, 1, 2, 2, "#000000"), box(50, 50, 60, 60, "#000000")], { ...site, pace: async () => { rests += 1; } });
    expect(rests).toBe(2);
  });

  it("폭 있는 선은 굵기만큼 칠하고, 그림은 화소마다 가장 가까운 색을 옮긴다", async () => {
    const ink: ClipArtPiece = { kind: "ink", ink: { x: [4, 10], y: [5, 5], radius: [1, 1] }, color: "#102030", opacity: 1 };
    const line = (await paintClipArt([ink], site))!;
    expect(line.extent).toEqual({ x: 5, y: 7, width: 18, height: 6 });
    expect([at(line, 12, 8), at(line, 12, 11), at(line, 12, 7)]).toEqual([[16, 32, 48, 255], [16, 32, 48, 255], [0, 0, 0, 0]]);

    // 페이지 1px이 그림의 화소 하나다. 캔버스에서는 두 화소씩 차지한다.
    const data = Uint8Array.of(200, 100, 50, 255, 9, 9, 9, 0, 1, 2, 3, 100, 10, 20, 30, 200);
    const picture: ClipArtPiece = { kind: "picture", opacity: 0.5, picture: { x: 3, y: 2, pixel: 1, width: 2, height: 2, data } };
    const placed = (await paintClipArt([picture], site))!;
    expect(placed.extent).toEqual({ x: 5, y: 3, width: 6, height: 6 });
    expect([at(placed, 6, 4), at(placed, 7, 5), at(placed, 6, 6), at(placed, 9, 7)]).toEqual([[200, 100, 50, 128], [200, 100, 50, 128], [1, 2, 3, 50], [10, 20, 30, 100]]);
    expect([at(placed, 8, 4), at(placed, 5, 4), at(placed, 6, 8), at(placed, 10, 7)]).toEqual(Array.from({ length: 4 }, () => [0, 0, 0, 0]));
  });

  it("앞서 칠한 자리의 값이 다음 조각에 남지 않는다", async () => {
    const painted = (await paintClipArt([box(0, 0, 3, 3, "#ff0000"), box(1, 1, 2, 2, "#00ff00"), box(6, 6, 7, 7, "#0000ff")], site))!;
    expect(at(painted, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(at(painted, 2, 2)).toEqual([0, 255, 0, 255]);
    expect(at(painted, 4, 4)).toEqual([255, 0, 0, 255]);
  });

  it("캔버스 밖은 잘라 내고, 안에 보이는 것이 없으면 null이다", async () => {
    const painted = (await paintClipArt([box(-5, -5, 2, 2, "#000000"), box(18, 8, 40, 40, "#000000")], site))!;
    expect(painted.extent).toEqual({ x: 0, y: 0, width: 40, height: 20 });
    expect([at(painted, 0, 0), at(painted, 39, 19)]).toEqual([[0, 0, 0, 255], [0, 0, 0, 255]]);
    expect(await paintClipArt([box(30, 30, 40, 40, "#000000")], site)).toBeNull();
    expect(await paintClipArt([], site)).toBeNull();
  });
});
