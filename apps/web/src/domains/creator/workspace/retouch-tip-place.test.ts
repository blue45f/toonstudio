import { afterEach, describe, expect, it } from "vitest";

import { convertStudioAbrDocument } from "../studio-abr-import";
import { planStudioDynamicBrushRender } from "../studio-dynamic-brush-render-plan";
import { flipNormalizedPoint } from "../studio-magic-wand";
import { canvasPointToNormalized } from "../studio-selection-tools";
import { normalizeStudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import { resolveStudioBrushGrainTileTexels } from "../brush/studio-brush-grain-tile";
import { deferStudioBrushGrainTileAlphaMap } from "../brush/studio-brush-grain-tile-composition";
import { DEFAULT_STUDIO_BRUSH_SNAPSHOT, type StudioBrushSnapshot } from "../brush/studio-brush-library";
import { materializeStudioBrushCatalogSelection } from "../brush/studio-brush-selection";
import { studioBrushCatalogSelectionSnapshot } from "../brush/studio-brush-selection-snapshot";
import {
  acquireStudioPaperGranulationTile, resetStudioDocumentPaperSurface, resolveStudioPaperContactToothAlphaMultiplierAt,
  setStudioDocumentPaperSurface,
} from "../brush/studio-paper-granulation-runtime";
import { STUDIO_PAPER_SUBSTRATE_MODEL_CONTACT_TOOTH_V3 } from "../brush/studio-paper-substrate-model";
import { createRetouchDabPath } from "./retouch-dab-path";
import { isRetouchTip, openRetouchTip, RETOUCH_TIP_SIDE as SIDE, type RetouchTip } from "./retouch-tip";
import { retouchTipOfBrush } from "./retouch-tip-brush";
import { placeRetouchTip, wearsTexturePicture, type RetouchPicturePlace } from "./retouch-tip-place";

import type { StudioBrushDynamicsSettings } from "../brush/studio-brush-dynamics";
import type { StudioBrushTipAlphaMap } from "../brush/studio-brush-tip-stamp";
import type { Brush, PatternInfo } from "ag-psd";

/** 브러시 목록에서 하나를 골랐을 때 편집기가 손에 쥐는 브러시(`useBrushSymmetrySlice`). */
async function picked(id: string): Promise<StudioBrushSnapshot> {
  const selection = await materializeStudioBrushCatalogSelection(id);
  if (!selection) throw new Error(`고를 수 없는 브러시: ${id}`);
  const { runtimeBrushId: brushId, defaultWidth: strokeWidth, defaultOpacity: brushOpacity } = selection;
  const applied = { brushId, strokeWidth, brushOpacity, color: "#16100c" };
  return studioBrushCatalogSelectionSnapshot(DEFAULT_STUDIO_BRUSH_SNAPSHOT, selection, applied);
}

/** 브러시 편집기에서 질감을 고른 브러시. */
function textured(brush: StudioBrushSnapshot, grain: StudioBrushDynamicsSettings["grain"]): StudioBrushSnapshot {
  return { ...brush, brushDynamics: normalizeStudioBrushDynamicsSettings({ ...brush.brushDynamics, grain }) };
}

function placed(brush: StudioBrushSnapshot, picture: RetouchPicturePlace, naturalWidth: number, naturalHeight: number): RetouchTip {
  const shape = retouchTipOfBrush(brush);
  if (!shape) throw new Error(`붓끝을 만들지 못했다: ${brush.brushId}`);
  return placeRetouchTip(shape, brush, picture, naturalWidth, naturalHeight);
}

type Place = Required<RetouchPicturePlace>;

/** 문서의 (x, y)가 그림의 어느 픽셀 자리인지. 편집기가 획의 점을 옮기는 두 함수를 그대로 쓴다. */
function inPicture(place: Place, naturalWidth: number, naturalHeight: number, x: number, y: number) {
  const { x: across, y: down } = flipNormalizedPoint(canvasPointToNormalized(x, y, place), place.flipped, place.flippedY);
  return { x: across * naturalWidth, y: down * naturalHeight };
}

/** 문서의 한 점이 가운데가 되게 놓은 그림. */
function centred(middle: { readonly x: number; readonly y: number }, width: number, height: number, turn: Partial<Place> = {}): Place {
  const { rotation = 0, flipped = false, flippedY = false } = turn;
  const cosine = Math.cos((rotation * Math.PI) / 180), sine = Math.sin((rotation * Math.PI) / 180);
  const x = middle.x - (cosine * width - sine * height) / 2, y = middle.y - (sine * width + cosine * height) / 2;
  return { x, y, width, height, rotation, flipped, flippedY };
}

describe("돌아가거나 뒤집힌 그림에서 보이는 붓끝", () => {
  const PAGE = { width: 150, height: 130 }, MIDDLE = { x: 75, y: 65 };
  /** 문서 1px 에 드는 그림의 픽셀 수(가로세로). 촘촘해야 비스듬히 돌아간 그림과도 견줄 수 있다. */
  const FINE = 3;
  /** 도장 일곱 개가 쌓이는 굽은 획과, 톡 찍은 획. */
  const STROKE = [{ x: 57.2, y: 52.6 }, { x: 68.4, y: 54.1 }, { x: 78.7, y: 60.3 }, { x: 83.1, y: 71.4 }], TAP = [{ x: 75.3, y: 64.8 }];

  /** 직각으로 돌아가도 문서를 꼭 덮는 그림. */
  function covering(turn: Partial<Place>): Place {
    const onItsSide = (turn.rotation ?? 0) % 180 !== 0;
    return centred(MIDDLE, onItsSide ? PAGE.height : PAGE.width, onItsSide ? PAGE.width : PAGE.height, turn);
  }

  /** 그림에 획을 긋고, 문서의 픽셀마다 남은 진하기를 읽는다. */
  function onPage(brush: StudioBrushSnapshot, place: Place, points: readonly { readonly x: number; readonly y: number }[]): Float64Array {
    const width = Math.round(place.width * FINE), height = Math.round(place.height * FINE), radius = 14 * FINE, gap = radius * 0.35;
    const sums = new Float64Array(width * height), page = new Float64Array(PAGE.width * PAGE.height);
    const path = createRetouchDabPath(gap, 1_000);
    // 픽셀의 가운데는 0.5 에 있다.
    path.extend(points.map(({ x, y }) => inPicture(place, width, height, x, y)).map(({ x, y }) => ({ x: x - 0.5, y: y - 0.5 })));
    path.end();
    const tip = openRetouchTip(placed(brush, place, width, height), path.dabs, { radius, gap, width, height });
    for (let index = tip.start(true)!; index < path.dabs.length; index += 1) {
      const { minX, minY, maxX, maxY, weights } = tip.lay(index);
      let at = 0;
      for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1, at += 1) sums[y * width + x]! += weights[at]!;
    }
    for (let at = 0; at < page.length * FINE * FINE; at += 1) {
      const column = at % (PAGE.width * FINE), row = Math.floor(at / (PAGE.width * FINE));
      const { x, y } = inPicture(place, width, height, (column + 0.5) / FINE, (row + 0.5) / FINE);
      const own = x >= 0 && y >= 0 && x < width && y < height ? sums[Math.floor(y) * width + Math.floor(x)]! : 0;
      page[Math.floor(row / FINE) * PAGE.width + Math.floor(column / FINE)]! += own / FINE ** 2;
    }
    return page;
  }

  /** 두 그림의 가장 큰 차이와, 남은 진하기에 견준 차이의 합. */
  function apart(one: Float64Array, other: Float64Array) {
    let worst = 0, total = 0, ink = 0;
    one.forEach((value, at) => {
      const difference = Math.abs(value - other[at]!);
      worst = Math.max(worst, difference);
      total += difference;
      ink += value;
    });
    return { worst, share: total / ink };
  }

  const brushes: readonly [string, () => Promise<StudioBrushSnapshot>][] = [
    ["획을 따르며 종이를 타는 갈퀴", () => picked("dry-rake")],
    ["돌지 않고 종이를 타는 분필", () => picked("chalk")],
    ["비스듬히 고정된 캘리그래피 펜", () => picked("calligraphy")],
    ["질감 그림이 있는 납작한 붓", async () => textured(await picked("web-grid-ink"), {
      amount: 0.9, scale: 5, contrast: 0.4, space: "canvas-fixed", tile: { kind: "builtin", id: "pattern:canvas-weave" },
    })],
  ];

  describe.each(brushes)("%s", (_name, brushOf) => {
    it.each<[string, Partial<Place>]>([
      ["좌우로 뒤집은", { flipped: true }], ["위아래로 뒤집은", { flippedY: true }], ["두 번 뒤집은", { flipped: true, flippedY: true }],
      ["90도 돌린", { rotation: 90 }], ["180도 돌린", { rotation: 180 }], ["90도 돌리고 뒤집은", { rotation: 90, flipped: true }],
      ["270도 돌리고 위아래로 뒤집은", { rotation: 270, flippedY: true }],
    ])("%s 그림에도 바로 놓인 그림과 똑같이 남는다", async (_turn, turn) => {
      const brush = await brushOf(), upright = onPage(brush, centred(MIDDLE, PAGE.width, PAGE.height), STROKE);
      const { worst, share } = apart(upright, onPage(brush, covering(turn), STROKE));
      expect(Math.max(...upright)).toBeGreaterThan(1.5);
      expect(worst).toBeLessThan(0.1);
      expect(share).toBeLessThan(0.01);
    });

    it.each<[string, Partial<Place>]>([["33도 돌린", { rotation: 33 }], ["33도 돌리고 뒤집은", { rotation: 33, flipped: true }]])(
      "%s 그림에도 같은 모양이 남는다",
      async (_turn, turn) => {
        const brush = await brushOf(), upright = onPage(brush, centred(MIDDLE, PAGE.width, PAGE.height), STROKE);
        // 픽셀이 비스듬히 엇갈려 가장자리만 조금 다르다. 붓끝을 돌려 두지 않으면 캘리그래피 펜은 절반이 어긋난다.
        expect(apart(upright, onPage(brush, centred(MIDDLE, 210, 190, turn), STROKE)).share).toBeLessThan(0.03);
      },
    );
  });

  it.each(["calligraphy", "dry-rake"])("톡 찍은 자국도 바로 놓인 그림에서와 같은 쪽을 본다: %s", async (id) => {
    const brush = await picked(id), upright = onPage(brush, centred(MIDDLE, PAGE.width, PAGE.height), TAP);
    for (const turn of [
      { rotation: 90 }, { rotation: 180 }, { rotation: 270 }, { flipped: true }, { flippedY: true }, { flipped: true, flippedY: true },
      { rotation: 90, flipped: true }, { rotation: 270, flippedY: true },
    ]) {
      expect(apart(upright, onPage(brush, covering(turn), TAP)).share).toBeLessThan(0.02);
    }
  });
});

const NATURAL = { width: 400, height: 300 };
const PLACES: readonly [string, Place][] = [
  ["문서의 왼쪽 위에 놓인", { x: 0, y: 0, width: 400, height: 300, rotation: 0, flipped: false, flippedY: false }],
  ["옮겨서 뒤집은", { x: 37.5, y: -12.25, width: 400, height: 300, rotation: 0, flipped: true, flippedY: false }],
  ["절반으로 줄여 33도 돌린", { x: 210, y: 20, width: 200, height: 150, rotation: 33, flipped: false, flippedY: false }],
  ["두 배로 키워 200도 돌리고 두 번 뒤집은", { x: 905, y: 706, width: 800, height: 600, rotation: 200, flipped: true, flippedY: true }],
  ["가로로만 늘린", { x: -3, y: 8, width: 700, height: 300, rotation: 0, flipped: false, flippedY: true }],
];

/** 그림의 픽셀마다 결이 남기는 몫. 빈틈없는 붓끝으로 한 번 찍어 읽는다. */
function sharesOf(tip: RetouchTip): (column: number, row: number) => number {
  const { width, height } = NATURAL, radius = 280, middle = { x: width / 2, y: height / 2, size: 1, strength: 1 };
  const solid: RetouchTip = { ...tip, cells: new Uint8Array(SIDE * SIDE).fill(255), follows: false, rest: 0, angle: 0, wander: 0 };
  const { minX, minY, maxX, weights } = openRetouchTip(solid, [middle], { radius, gap: 98, width, height }).lay(0);
  return (column, row) => weights[(row - minY) * (maxX - minX + 1) + column - minX]!;
}

/** 고르게 흩은 픽셀과 그 가운데가 놓인 문서의 자리. */
function samples(place: Place): readonly { readonly column: number; readonly row: number; readonly x: number; readonly y: number }[] {
  const { rotation, width, height, flipped, flippedY } = place;
  const cosine = Math.cos((rotation * Math.PI) / 180), sine = Math.sin((rotation * Math.PI) / 180);
  return Array.from({ length: 1_500 }, (_, index) => {
    const column = 20 + (index * 97) % 360, row = 20 + (index * 61) % 260;
    const across = ((column + 0.5) / NATURAL.width) * width, down = ((row + 0.5) / NATURAL.height) * height;
    const shownX = flipped ? width - across : across, shownY = flippedY ? height - down : down;
    const x = place.x + shownX * cosine - shownY * sine, y = place.y + shownX * sine + shownY * cosine;
    // 편집기도 문서의 이 자리를 같은 픽셀로 옮긴다.
    const back = inPicture(place, NATURAL.width, NATURAL.height, x, y);
    if (Math.hypot(back.x - column - 0.5, back.y - row - 0.5) > 1e-6) throw new Error("시험의 자리 셈이 편집기와 다르다");
    return { column, row, x, y };
  });
}

/** 그 자리들에서 결의 몫이 그리기 엔진과 얼마나 다른지. */
function differenceFrom(tip: RetouchTip, place: Place, engine: (x: number, y: number) => number) {
  const share = sharesOf(tip);
  let worst = 0, total = 0, least = 1, most = 0;
  const places = samples(place);
  for (const { column, row, x, y } of places) {
    const wanted = engine(x, y), difference = Math.abs(share(column, row) - wanted);
    worst = Math.max(worst, difference);
    total += difference;
    least = Math.min(least, wanted);
    most = Math.max(most, wanted);
  }
  return { worst, mean: total / places.length, spread: most - least };
}

describe("문서에 깔린 종이", () => {
  afterEach(resetStudioDocumentPaperSurface);

  /** 이 브러시로 문서에 획을 그을 때 끝까지 누른 붓이 (x, y)에 남기는 몫. 그리기 엔진이 세운 계획과 함수를 쓴다. */
  function paperUnder({ brushId, brushDynamics, strokeWidth }: StudioBrushSnapshot): (x: number, y: number) => number {
    const stroke = planStudioDynamicBrushRender({
      id: "tap", type: "draw", kind: "freehand", mode: "pen", points: [40, 40], pressures: [1], stroke: "#16100c", strokeWidth, opacity: 1,
      brush: brushId, brushDynamics, paintModel: "bounded-flow-v2", paperModel: STUDIO_PAPER_SUBSTRATE_MODEL_CONTACT_TOOTH_V3,
    }, brushId, false);
    if (stroke.status !== "ready" || !stroke.plan.paper) throw new Error(`종이를 타지 않는 브러시: ${brushId}`);
    const { surface, response, model, medium } = stroke.plan.paper, tile = acquireStudioPaperGranulationTile(surface, response, model);
    return (x, y) => resolveStudioPaperContactToothAlphaMultiplierAt(tile, x, y, response.scale, medium ?? null, 1);
  }

  it.each(PLACES)("%s 그림에서도 그리기 엔진과 같은 자리의 종이를 탄다", async (_name, place) => {
    for (const id of ["chalk", "round-sketch", "pastel"]) {
      const brush = await picked(id), { layers } = placed(brush, place, NATURAL.width, NATURAL.height);
      expect(layers).toHaveLength(1);
      const { worst, mean, spread } = differenceFrom(placed(brush, place, NATURAL.width, NATURAL.height), place, paperUnder(brush));
      expect(spread).toBeGreaterThan(0.5);
      expect(worst).toBeLessThan(0.06);
      expect(mean).toBeLessThan(0.005);
    }
  });

  it("문서의 종이를 바꾸면 바뀐 종이를 탄다", async () => {
    const chalk = await picked("chalk"), [, place] = PLACES[1]!, before = paperUnder(chalk);
    setStudioDocumentPaperSurface({ kind: "rough", seed: 7 });
    const tip = placed(chalk, place, NATURAL.width, NATURAL.height);
    expect(differenceFrom(tip, place, paperUnder(chalk)).worst).toBeLessThan(0.06);
    expect(differenceFrom(tip, place, before).mean).toBeGreaterThan(0.1);
  });

  it.each(["airbrush", "pen", "pencil-grain", "watercolor", "ink-brush", "v6:eroding-charcoal", "paint-roller"])(
    "그릴 때 종이를 타지 않는 브러시(%s)는 여기서도 타지 않는다",
    async (id) => {
      expect(placed(await picked(id), { width: 100, height: 80 }, 200, 160).layers).toEqual([]);
    },
  );
});

/** 어디서나 꽉 찬 촉. 그리기 엔진이 질감만 남긴 값을 읽는다. */
const SOLID: StudioBrushTipAlphaMap = {
  size: 16, alphas: new Float32Array(16 * 16).fill(1), shape: "hard", softness: 0, custom: true, revision: "solid",
};

/** 그리기 엔진이 문서의 (x, y)에 질감을 입혀 남기는 몫. 도장의 첫 칸이 그 자리에 오게 찍는다. */
function textureUnder({ brushDynamics: { grain } }: StudioBrushSnapshot): (x: number, y: number) => number {
  const tile = resolveStudioBrushGrainTileTexels(grain.tile!), radius = 4, cell = (2 * radius) / 16;
  return (x, y) => deferStudioBrushGrainTileAlphaMap({
    tip: SOLID, tile, grain, centerX: x + radius - cell / 2, centerY: y + radius - cell / 2, radiusX: radius, radiusY: radius,
    angleRadians: 0, strokeOriginX: 0, strokeOriginY: 0, strokeSeed: 0, erasing: false,
  }).alphas[0]!;
}

describe("브러시가 들고 있는 질감 그림", () => {
  /** 무늬가 든 포토샵 브러시. 파일을 읽는 코드가 무늬 그림까지 옮긴다. */
  function imported(): StudioBrushSnapshot {
    const side = 48, stripe = (pixel: number) => ((pixel % side + Math.floor(pixel / side)) % 12 < 6 ? 230 : 40);
    const pattern: PatternInfo = {
      name: "빗금", id: "stripes", x: 0, y: 0, bounds: { x: 0, y: 0, w: side, h: side },
      data: Uint8Array.from({ length: side * side * 4 }, (_, at) => (at % 4 === 3 ? 255 : stripe(at >> 2))),
    };
    const brush: Brush = {
      name: "빗금 붓", spacing: 0.25, noise: false, wetEdges: false, useBrushSize: true,
      shape: {
        type: "computed", size: 40, angle: 0, roundness: 1, hardness: 1, spacingOn: true, spacing: 0.25, flipX: false, flipY: false,
      },
      texture: {
        id: "stripes", name: "빗금", scale: 1, depth: 0.8, brightness: 0, contrast: 0, invert: false, blendMode: "multiply",
        textureEachTip: false, depthMinimum: 0, depthDynamics: { control: "off", steps: 0, jitter: 0, minimum: 0 },
      },
    };
    return convertStudioAbrDocument({ brushes: [brush], samples: [], patterns: [pattern] }).brushes[0]!.snapshot;
  }

  const weave = {
    amount: 0.85, scale: 6, contrast: 0.3, space: "canvas-fixed", tile: { kind: "builtin", id: "pattern:canvas-weave" },
  } as const;
  const brushes: readonly [string, () => Promise<StudioBrushSnapshot>][] = [
    ["그대로 곱하는 직물 무늬", async () => textured(await picked("opaque-gouache"), weave)],
    ["높이로 눌러 찍는 종이 무늬", async () => textured(await picked("opaque-gouache"), {
      ...weave, scale: 9, tile: { kind: "builtin", id: "paper:printmaking" },
      texture: { mode: "height", depth: 0.14, brightness: 0.1, contrast: 0.2, invert: true },
    })],
    ["가져온 포토샵 브러시의 무늬", async () => imported()],
  ];

  it.each(brushes)("%s는 문서의 같은 자리에서 그리기 엔진과 같은 만큼 남는다", async (_name, brushOf) => {
    const brush = await brushOf(), engine = textureUnder(brush);
    for (const [, place] of PLACES) {
      const tip = placed(brush, place, NATURAL.width, NATURAL.height);
      expect(tip.layers).toHaveLength(1);
      const { worst, mean, spread } = differenceFrom(tip, place, engine);
      expect(spread).toBeGreaterThan(0.3);
      expect(worst).toBeLessThan(0.03);
      expect(mean).toBeLessThan(0.004);
    }
  });

  it("마른 브러시에 질감을 고르면 그릴 때처럼 질감만 입고 종이는 타지 않는다", async () => {
    const clothed = textured(await picked("chalk"), weave), [, place] = PLACES[2]!, tip = placed(clothed, place, NATURAL.width, NATURAL.height);
    expect(tip.layers).toHaveLength(1);
    expect(isRetouchTip(structuredClone(tip))).toBe(true);
    expect(differenceFrom(tip, place, textureUnder(clothed)).worst).toBeLessThan(0.03);
  });

  it.each(["v6:texture-halftone-tone", "v6:texture-rough-charcoal", "v6:texture-chalk", "v6:texture-fibre-pencil", "v6:texture-canvas-oil"])(
    "적혀 있어도 그릴 때 쓰지 않는 질감 그림(%s)은 여기서도 입지 않는다",
    async (id) => {
      const brush = await picked(id);
      expect(brush.brushDynamics.grain.tile).toBeDefined();
      expect(wearsTexturePicture(brush)).toBe(false);
      expect(placed(brush, { width: 90, height: 60 }, 90, 60).layers).toEqual([]);
    },
  );

  it("질감의 세기가 0이거나 무늬를 셈으로 만드는 브러시는 겹을 더하지 않는다", async () => {
    const rough = await picked("web-rough-ink");
    expect(rough.brushDynamics.grain.amount).toBeGreaterThan(0);
    for (const brush of [rough, textured(rough, { ...weave, amount: 0 })]) {
      expect(placed(brush, { width: 90, height: 60 }, 90, 60).layers).toEqual([]);
    }
  });
});

describe("그림의 자리", () => {
  it("자리와 높이를 적지 않은 그림은 문서의 왼쪽 위에 제 비율로 놓인 것으로 친다", async () => {
    const chalk = await picked("chalk");
    expect(placed(chalk, { width: 200 }, 400, 300)).toEqual(
      placed(chalk, { x: 0, y: 0, width: 200, height: 150, rotation: 0, flipped: false, flippedY: false }, 400, 300),
    );
  });

  it("도장마다 도는 폭과 획을 따르는지는 브러시 그대로다", async () => {
    for (const id of ["spray", "dry-rake", "calligraphy"]) {
      const brush = await picked(id), { follows, wander } = retouchTipOfBrush(brush)!;
      expect(placed(brush, { width: 90, height: 60, rotation: 40, flipped: true }, 90, 60)).toMatchObject({ follows, wander });
    }
  });

  it("브러시에 기억해 둔 붓끝은 그림에 놓아도 바뀌지 않는다", async () => {
    const chalk = await picked("chalk"), shape = retouchTipOfBrush(chalk)!, before = structuredClone(shape);
    placeRetouchTip(shape, chalk, { width: 90, height: 60, rotation: 40, flipped: true }, 90, 60);
    expect(shape).toEqual(before);
  });

  it("어떻게 놓인 그림에서든 Worker 로 보낼 수 있다", async () => {
    for (const id of ["chalk", "spray", "calligraphy"]) for (const [, place] of PLACES) {
      const tip = placed(await picked(id), place, NATURAL.width, NATURAL.height);
      expect(isRetouchTip(structuredClone(tip))).toBe(true);
    }
  });
});
