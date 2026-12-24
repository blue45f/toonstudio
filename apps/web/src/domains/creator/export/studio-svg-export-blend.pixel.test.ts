/** 합성 모드를 쓴 페이지의 SVG가 화면과 같은 색인지 화소로 견준다. 화면의 종이는 따로 놓인 캔버스라 원고의 합성 모드가 닿지 않는다. */
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

import Konva from "konva/napi-backend";
import { beforeAll, describe, expect, it } from "vitest";

import { exportPageToSvg, type SvgExportEl, type SvgExportPageInput } from "./studio-svg-export";
import { CSS_BLEND_MODES } from "./studio-svg-export-elements";

const WIDTH = 24, HEIGHT = 12;
let resvgModule: typeof import("@resvg/resvg-wasm");

beforeAll(async () => {
  resvgModule = await import("@resvg/resvg-wasm");
  await resvgModule.initWasm(await readFile(createRequire(import.meta.url).resolve("@resvg/resvg-wasm/index_bg.wasm")));
});

type Pixels = Uint8ClampedArray;
type Paint = CanvasRenderingContext2D;

function sheet(): Paint {
  const canvas = Konva.Util.createCanvasElement();
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  return canvas.getContext("2d")!;
}
const read = (paint: Paint): Pixels => paint.getImageData(0, 0, WIDTH, HEIGHT).data;
function lay(onto: Paint, source: Paint | string, mode: GlobalCompositeOperation = "source-over", opacity = 1): void {
  onto.globalCompositeOperation = mode;
  onto.globalAlpha = opacity;
  if (typeof source === "string") {
    onto.fillStyle = source;
    onto.fillRect(0, 0, WIDTH, HEIGHT);
  } else onto.drawImage(source.canvas, 0, 0);
}

/** 화소마다 색이 다른 그림. 늘 같은 그림이 나온다. */
function picture(seed: number, alphaAt: (x: number, random: () => number) => number): Paint {
  let state = seed;
  const random = () => (state = (state * 48_271) % 2_147_483_647) % 256;
  const paint = sheet();
  const image = paint.createImageData(WIDTH, HEIGHT);
  for (let index = 0; index < WIDTH * HEIGHT; index += 1) image.data.set([random(), random(), random(), alphaAt(index % WIDTH, random)], index * 4);
  paint.putImageData(image, 0, 0);
  return paint;
}
/** 왼쪽은 불투명한 칠, 가운데는 반투명한 칠, 오른쪽은 맨 종이다. */
const UNDER = picture(11, (x, random) => (x < 8 ? 255 : x < 16 ? 40 + (random() >> 1) : 0));
const OVER = picture(23, (x, random) => (x % 2 ? 255 : random()));

interface Mark { readonly picture: Paint; readonly blendMode?: string; readonly groupId?: string }
const element = ({ picture: paint, blendMode, groupId }: Mark, index: number): SvgExportEl => ({
  id: `m${index}`, type: "image", src: paint.canvas.toDataURL("image/png"), x: 0, y: 0, width: WIDTH, height: HEIGHT, rotation: 0, blendMode, groupId,
});
/** 네 줄(`y - 2`부터)을 지우는 획. */
const eraser = (y: number, opacity = 1): SvgExportEl =>
  ({ id: `e${y}`, type: "draw", kind: "freehand", mode: "eraser", points: [-9, y, WIDTH + 9, y], stroke: "#000000", strokeWidth: 4, opacity });

type Paper = Pick<SvgExportPageInput, "bg" | "bgGrad">;
const PAPERS: readonly (readonly [string, Paper])[] = [["흰 종이", { bg: "#ffffff" }], ["크림색 종이", { bg: "#f2e6c8" }], ["그라데이션 종이", { bgGrad: ["#ffffff", "#4060c0"] }]];
function paperOf({ bg = "#ffffff", bgGrad }: Paper): Paint {
  const paint = sheet();
  lay(paint, bg);
  if (!bgGrad) return paint;
  const gradient = paint.createLinearGradient(0, 0, 0, HEIGHT);
  bgGrad.forEach((color, index) => gradient.addColorStop(index, color));
  paint.fillStyle = gradient;
  paint.fillRect(0, 0, WIDTH, HEIGHT);
  return paint;
}

/** 화면의 원고 장. 반전은 원고 밑에 비치는 `paper`까지 뒤집고, 종이가 비치지 않는 장 안이면 빈 곳을 검은색으로 본다. */
function flip(doc: Paint, shape: Paint, paper: Paint | null): void {
  const seen = sheet();
  lay(seen, paper ?? "#000000");
  lay(seen, doc);
  lay(seen, "#ffffff", "difference");
  const flipped = sheet();
  lay(flipped, shape);
  lay(flipped, seen, "source-in");
  lay(doc, flipped);
}
function onScreen(paper: Paper, draw: (doc: Paint, paper: Paint) => void): Pixels {
  const doc = sheet(), page = paperOf(paper);
  draw(doc, page);
  lay(page, doc);
  return read(page);
}

function exported(input: Omit<SvgExportPageInput, "width" | "height">): Pixels {
  const renderer = new resvgModule.Resvg(exportPageToSvg({ width: WIDTH, height: HEIGHT, ...input }).svg, { font: { loadSystemFonts: false } });
  const rendered = renderer.render();
  try {
    return new Uint8ClampedArray(rendered.pixels);
  } finally {
    rendered.free();
    renderer.free();
  }
}
/** `fromX`열부터 가장 크게 다른 채널의 차이. */
const gap = (actual: Pixels, wanted: Pixels, fromX = 0) =>
  wanted.reduce((largest, value, index) => ((index >> 2) % WIDTH < fromX ? largest : Math.max(largest, Math.abs(value - actual[index]!))), 0);
/** 반투명한 색을 겹칠 때 resvg와 캔버스의 반올림이 벌어지는 만큼. */
const ROUNDING = 4;
/** resvg가 캔버스와 다른 식으로 섞는 모드라 맨 종이 위만 견준다. Chromium에서는 어디서나 화면과 같다. */
const MIXED_DIFFERENTLY = new Set(["hue", "saturation", "color", "luminosity"]);

const folder = (extra: object) => [{ id: "g", name: "폴더", compositePath: [{ id: "f", ...extra }] }];

describe.each(PAPERS)("SVG의 합성 모드: %s", (_name, paper) => {
  it.each([...CSS_BLEND_MODES])("%s: 칠한 곳, 반투명한 곳, 맨 종이 위가 모두 화면과 같다", (mode) => {
    const wanted = onScreen(paper, (doc) => {
      lay(doc, UNDER);
      lay(doc, OVER, mode as GlobalCompositeOperation);
    });
    const marks: Mark[] = [{ picture: UNDER }, { picture: OVER, blendMode: mode }];
    const inFolder = marks.map(({ picture: paint, blendMode }) => ({ picture: paint, groupId: blendMode && "g" }));
    for (const drawn of [
      exported({ ...paper, elements: marks.map(element) }),
      exported({ ...paper, elements: inFolder.map(element), groups: folder({ blendMode: mode }) }),
    ]) {
      expect(gap(drawn, wanted, MIXED_DIFFERENTLY.has(mode) ? 16 : 0)).toBeLessThanOrEqual(ROUNDING);
    }
  });

  it("비슷한 모드로 바꿔 옮긴 것도 맨 종이 위에서는 제 색이다", () => {
    const wanted = onScreen(paper, (doc) => lay(doc, OVER));
    for (const mode of ["linear-burn", "vivid-light", "hard-mix", "lighter-color", "subtract"]) {
      expect(gap(exported({ ...paper, elements: [element({ picture: OVER, blendMode: mode }, 0)] }), wanted), mode).toBeLessThanOrEqual(ROUNDING);
    }
  });

  it("지우개로 지운 뒤에 얹어도 지운 자리의 종이와 섞이지 않는다", () => {
    const wanted = onScreen(paper, (doc) => {
      lay(doc, UNDER);
      doc.clearRect(0, 4, WIDTH, 4);
      lay(doc, OVER, "screen");
    });
    const elements = [element({ picture: UNDER }, 0), eraser(6), element({ picture: OVER, blendMode: "screen" }, 1)];
    expect(gap(exported({ ...paper, elements }), wanted)).toBeLessThanOrEqual(ROUNDING);
  });

  it("반전은 종이까지 보이는 색을 뒤집고, 두 번 겹치면 돌아온다", () => {
    const wanted = onScreen(paper, (doc, page) => {
      lay(doc, UNDER);
      lay(doc, OVER, "screen");
      flip(doc, OVER, page);
    });
    const marks: Mark[] = [{ picture: UNDER }, { picture: OVER, blendMode: "screen" }, { picture: OVER, blendMode: "invert" }];
    expect(gap(exported({ ...paper, elements: marks.map(element) }), wanted)).toBeLessThanOrEqual(ROUNDING);

    const solid = picture(5, () => 255);
    const twice: Mark[] = [{ picture: UNDER }, { picture: solid, blendMode: "invert" }, { picture: solid, blendMode: "invert" }];
    expect(gap(exported({ ...paper, elements: twice.map(element) }), onScreen(paper, (doc) => lay(doc, UNDER)))).toBeLessThanOrEqual(ROUNDING);
  });

  it("합성 폴더에 건 반전은 폴더의 모양으로 뒤집고, 폴더 안의 반전은 맨 자리를 흰색으로 칠한다", () => {
    const flipped = onScreen(paper, (doc, page) => {
      lay(doc, UNDER);
      const half = sheet();
      lay(half, OVER, "source-over", 0.5);
      flip(doc, half, page);
    });
    const inFolder = [element({ picture: UNDER }, 0), element({ picture: OVER, groupId: "g" }, 1)];
    expect(gap(exported({ ...paper, elements: inFolder, groups: folder({ blendMode: "invert", opacity: 0.5 }) }), flipped)).toBeLessThanOrEqual(ROUNDING);

    const inside = onScreen(paper, (doc) => {
      lay(doc, UNDER);
      flip(doc, OVER, null);
    });
    const marks: Mark[] = [{ picture: UNDER, groupId: "g" }, { picture: OVER, blendMode: "invert", groupId: "g" }];
    expect(gap(exported({ ...paper, elements: marks.map(element), groups: folder({}) }), inside)).toBeLessThanOrEqual(ROUNDING);
  });

  it("반전한 뒤에 지우면 진하게 지우든 반만 지우든 종이가 드러난다", () => {
    const wanted = onScreen(paper, (doc, page) => {
      lay(doc, UNDER);
      flip(doc, OVER, page);
      const erase = (y: number, opacity: number) => {
        doc.globalCompositeOperation = "destination-out";
        doc.globalAlpha = opacity;
        doc.fillRect(0, y - 2, WIDTH, 4);
      };
      erase(3, 1);
      erase(8, 0.5);
      const half = sheet();
      lay(half, OVER, "source-over", 0.5);
      lay(doc, half);
    });
    const marks = [element({ picture: UNDER }, 0), element({ picture: OVER, blendMode: "invert" }, 1), eraser(3), eraser(8, 0.5)];
    expect(gap(exported({ ...paper, elements: [...marks, { ...element({ picture: OVER }, 2), opacity: 0.5 }] }), wanted)).toBeLessThanOrEqual(ROUNDING);
  });
});
