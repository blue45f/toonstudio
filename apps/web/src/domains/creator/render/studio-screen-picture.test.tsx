import { Group, Image, Rect } from "react-konva/lib/ReactKonvaCore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels, type StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";
import { studioKonvaRuntime } from "./studio-konva-runtime";
import { prepareStudioRasterCapture } from "./studio-raster-presentation-cache";
import { createStudioScreenPicture, studioImageNodeProps, type StudioScreenPicture } from "./studio-screen-picture";

import type { ReactNode } from "react";

// 원본은 빨강, 바탕은 파랑, 자세한 그림은 초록이고 모두 반투명하다. 어떤 화소가 두 번 칠해지거나 빠지면 색이 달라진다.
const ORIGINAL: StudioPixel = [255, 0, 0, 128];
const BASE: StudioPixel = [0, 0, 255, 128];
const DETAIL: StudioPixel = [0, 255, 0, 128];

const WIDTH = 60;
const HEIGHT = 40;
/** 원본은 놓인 크기(60×40)의 100배다. */
const [NATURAL_WIDTH, NATURAL_HEIGHT] = [6000, 4000];

const picture = ([red, green, blue]: StudioPixel, width: number, height: number) => {
  const canvas = studioKonvaRuntime.Util.createCanvasElement();
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext("2d")!;
  context.fillStyle = `rgba(${red},${green},${blue},0.5)`;
  context.fillRect(0, 0, width, height);
  return Object.assign(canvas, { close: () => undefined });
};
const original = picture(ORIGINAL, 600, 400) as unknown as HTMLImageElement;

function pngUrl(width: number, height: number): string {
  const number = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
  const bytes = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...number(width), ...number(height)];
  return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
}

/** 자세한 그림으로 푼 곳(원본 화소). */
const details: number[][] = [];
/** 바탕의 크기. */
const bases: number[][] = [];
const stops: (() => void)[] = [];
const turns = async () => { for (let turn = 0; turn < 12; turn += 1) await Promise.resolve(); };

function start(src = pngUrl(NATURAL_WIDTH, NATURAL_HEIGHT)): StudioScreenPicture {
  const made = createStudioScreenPicture(src);
  if (made === null) throw new Error("맡을 수 없는 그림");
  made.place(WIDTH, HEIGHT);
  stops.push(made.subscribe(() => undefined));
  return made;
}

/** 원본이 한도를 넘도록 보이지 않는 그림을 하나 더 맡긴다. */
const crowd = () => { start(pngUrl(5000, 4000)); };

const node = ({ draw }: StudioScreenPicture, props: object = {}): ReactNode => (
  <Image image={original} {...studioImageNodeProps({ image: original, draw })} x={0} y={0} width={WIDTH} height={HEIGHT} {...props} />
);

/** 놓인 자리의 모든 화소에서 본 색의 가짓수. */
function colorsIn(pixels: ReturnType<typeof createStudioKonvaPixels>, width = WIDTH, height = HEIGHT): Set<string> {
  pixels.layer.draw();
  const { data } = pixels.layer.getNativeCanvasElement().getContext("2d")!.getImageData(0, 0, width, height);
  const colors = new Set<string>();
  for (let at = 0; at < data.length; at += 4) colors.add([data[at], data[at + 1], data[at + 2], data[at + 3]].join());
  return colors;
}
/** 무대를 `scale`배로 키우고 (x, y)만큼 옮긴 다음, 화면이 멎어 자세한 그림이 생길 때까지 기다린다. */
async function zoom(pixels: ReturnType<typeof createStudioKonvaPixels>, scale: number, x = 0, y = 0) {
  pixels.stage.scale({ x: scale, y: scale });
  pixels.stage.position({ x, y });
  pixels.layer.draw();
  vi.advanceTimersByTime(150);
  await turns();
}

beforeEach(() => {
  vi.useFakeTimers();
  details.length = 0;
  bases.length = 0;
  vi.stubGlobal("createImageBitmap", vi.fn(async (_blob: Blob, x: number, y: number, width: number, height: number, options: ImageBitmapOptions) => {
    const isBase = width === NATURAL_WIDTH && height === NATURAL_HEIGHT && options.resizeWidth === WIDTH * 2 * Math.min(2, globalThis.devicePixelRatio || 1);
    if (isBase) bases.push([options.resizeWidth ?? 0, options.resizeHeight ?? 0]);
    else if (width !== 5000) details.push([x, y, width, height]);
    return picture(isBase ? BASE : DETAIL, options.resizeWidth ?? width, options.resizeHeight ?? height);
  }));
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  // 그리기를 기다리던 것을 끝내고, 잠시 더 쥐던 그림을 놓는다. 남겨 두면 다음 시험에서 그대로 쓴다.
  vi.advanceTimersByTime(25_000);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("화면용 그림 그리기", () => {
  it("화면에는 바탕을, 내보낼 때는 원본을 그린다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    expect(pixels.pixel(30, 20)).toEqual(BASE);
    expect(pixels.exportedPixel(30, 20, 1)).toEqual(ORIGINAL);
    expect(pixels.exportedPixel(30, 20, 2)).toEqual(ORIGINAL);
    const finish = prepareStudioRasterCapture(pixels.stage, 1);
    expect(pixels.pixel(30, 20)).toEqual(ORIGINAL);
    finish();
    finish();
    expect(pixels.pixel(30, 20)).toEqual(BASE);
  });

  it("화면에 놓을 그림을 뜰 때는 바탕이 넉넉하면 바탕을, 모자라면 원본을 그린다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    const at = (scale: number) => {
      pixels.stage.scale({ x: scale, y: scale });
      return pixels.pixel(30, 20);
    };
    const finish = prepareStudioRasterCapture(pixels.stage, 1, undefined, "preview");
    // 바탕은 화면의 화소마다 가로세로 두 화소를 둔다. 뜬 그림에 놓일 화소가 그 1.4배를 넘을 때만 원본을 푼다.
    expect([at(1), at(2.7), at(2.9)]).toEqual([BASE, BASE, ORIGINAL]);
    // 뜨고 나면 버릴 무대라 자세한 그림을 청하지 않는다.
    vi.advanceTimersByTime(1000);
    await turns();
    expect(details).toEqual([]);
    // 같은 때에 파일로 내보내면 원본이 먼저다.
    const finishOutput = prepareStudioRasterCapture(pixels.stage, 1);
    expect(at(1)).toEqual(ORIGINAL);
    finishOutput();
    expect(at(1)).toEqual(BASE);
    finish();
  });

  it("화면의 화소마다 가로세로 두 화소를 두고, 화소가 더 촘촘한 화면도 비율 2로 본다", async () => {
    crowd();
    start();
    await turns();
    expect(bases).toEqual([[WIDTH * 2, HEIGHT * 2]]);
  });

  it("화소 비율이 3인 화면에서도 바탕은 문서 1px에 네 화소까지만 만든다", async () => {
    vi.stubGlobal("devicePixelRatio", 3);
    crowd();
    start();
    await turns();
    expect(bases).toEqual([[WIDTH * 4, HEIGHT * 4]]);
  });

  it("그림이 준비되면 노드와 레이어에 알린다", async () => {
    crowd();
    const made = createStudioScreenPicture(pngUrl(NATURAL_WIDTH, NATURAL_HEIGHT))!;
    made.place(WIDTH, HEIGHT);
    const onChange = vi.fn();
    stops.push(made.subscribe(onChange));
    onChange.mockClear();
    await turns();
    // 앞서 준비된 그림으로 화면을 그리는 동안이면 그린 뒤에 알린다.
    vi.advanceTimersByTime(20);
    expect(onChange).toHaveBeenCalled();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(made));
    pixels.stage.scale({ x: 4, y: 4 });
    pixels.layer.draw();
    const batchDraw = vi.spyOn(pixels.layer, "batchDraw");
    vi.advanceTimersByTime(1000);
    await turns();
    expect(details).toHaveLength(1);
    expect(batchDraw).toHaveBeenCalled();
  });

  it("바탕이 없거나 그림이 적으면 원본을 그린다", async () => {
    const alone = createStudioKonvaPixels(WIDTH, HEIGHT);
    const small = start(pngUrl(600, 500));
    await turns();
    alone.render(node(small));
    expect(small.isReady()).toBe(true);
    expect(alone.pixel(30, 20)).toEqual(ORIGINAL);

    crowd();
    const waiting = start();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(waiting));
    expect(waiting.isReady()).toBe(false);
    expect(pixels.pixel(30, 20)).toEqual(ORIGINAL);
    await turns();
    expect(waiting.isReady()).toBe(true);
    expect(pixels.pixel(30, 20)).toEqual(BASE);
  });

  it("합치는 묶음 안에서도 화면과 내보내기를 가린다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(<Group isolated><Group isolated>{node(screen)}</Group></Group>);
    expect(pixels.pixel(30, 20)).toEqual(BASE);
    expect(pixels.exportedPixel(30, 20, 1)).toEqual(ORIGINAL);
  });

  it("캐시한 묶음에는 바탕으로 충분하면 바탕을, 조금이라도 모자라면 원본을 담는다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(<Group name="묶음"><Group isolated>{node(screen)}</Group></Group>);
    const group = pixels.layer.findOne(".묶음")!;
    for (const pixelRatio of [1, 2]) {
      group.clearCache();
      group.cache({ pixelRatio });
      expect(pixels.pixel(30, 20)).toEqual(BASE);
    }
    for (const [pixelRatio, width] of [[3, WIDTH], [2, WIDTH * 1.05]] as const) {
      group.clearCache();
      pixels.render(<Group name="묶음"><Group isolated>{node(screen, { width })}</Group></Group>);
      group.cache({ pixelRatio });
      expect(pixels.pixel(30, 20)).toEqual(ORIGINAL);
    }
    vi.advanceTimersByTime(1000);
    await turns();
    expect(details).toEqual([]);
  });

  it("캐시한 묶음에 들어간 노드는 확대해 만든 그림을 더 붙잡지 않는다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(<Group name="묶음">{node(screen)}</Group>);
    await zoom(pixels, 4, -60, -40);
    expect(colorsIn(pixels)).toEqual(new Set([DETAIL.join()]));
    const group = pixels.layer.findOne(".묶음")!;
    group.cache({ pixelRatio: 1 });
    vi.advanceTimersByTime(150);
    group.clearCache();
    expect(colorsIn(pixels)).toEqual(new Set([BASE.join()]));
  });

  it("확대하면 보이는 곳만 자세히 만들어 그리고, 되돌리면 바탕으로 돌아온다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    await zoom(pixels, 1.2);
    expect(details).toEqual([]);
    await zoom(pixels, 4, -60, -40);
    // 화면에는 원본의 (1500, 1000)부터 1500×1000이 보이고, 둘레까지 1.5배로 만든다.
    expect(details).toEqual([[1125, 750, 2250, 1500]]);
    expect(colorsIn(pixels)).toEqual(new Set([DETAIL.join()]));
    await zoom(pixels, 1);
    expect(colorsIn(pixels)).toEqual(new Set([BASE.join()]));
    expect(details).toHaveLength(1);
  });

  it("넉넉하던 화소가 모자라게 확대하면 멎은 뒤에 또렷하게 만든다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    await zoom(pixels, 1.3);
    expect(details).toHaveLength(1);
    expect(colorsIn(pixels)).toEqual(new Set([DETAIL.join()]));
  });

  it("원본의 화소를 다 보인 뒤에는 더 확대해도 다시 만들지 않는다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    // 원본은 놓인 크기의 100배다. 50배에서 화면 1px에 원본 두 화소가 들어간다.
    await zoom(pixels, 60, -WIDTH * 30, -HEIGHT * 30);
    expect(details).toHaveLength(1);
    await zoom(pixels, 100, -WIDTH * 50, -HEIGHT * 50);
    expect(details).toHaveLength(1);
    expect(colorsIn(pixels)).toEqual(new Set([DETAIL.join()]));
  });

  it("놓인 크기가 한참 커지면 바탕을 크게 다시 만든다", async () => {
    crowd();
    const screen = start();
    await turns();
    screen.place(WIDTH * 8, HEIGHT * 8);
    vi.advanceTimersByTime(150);
    await turns();
    expect(details).toEqual([[0, 0, NATURAL_WIDTH, NATURAL_HEIGHT]]);
  });

  it("그림 노드가 다른 그림을 보이면 그것을 그린다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    const edited = picture([255, 255, 0, 128], WIDTH, HEIGHT) as unknown as HTMLImageElement;
    pixels.render(node(screen));
    expect(pixels.pixel(30, 20)).toEqual(BASE);
    pixels.render(node(screen, { image: edited }));
    expect(pixels.pixel(30, 20)).toEqual([255, 255, 0, 128]);
    pixels.render(<Image image={original} {...studioImageNodeProps(undefined)} width={WIDTH} height={HEIGHT} />);
    expect(pixels.pixel(30, 20)).toEqual(ORIGINAL);
  });

  it("긋고 있는 획을 보이려고 갈아 끼운 그리기를, 그림이 바뀌어도 지우지 않는다", async () => {
    crowd();
    const [first, second] = [start(), start(pngUrl(NATURAL_WIDTH, NATURAL_HEIGHT + 1))];
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(first));
    const image = pixels.layer.findOne("Image")!;
    const live = vi.fn();
    image.attrs.sceneFunc = live;
    for (const next of [node(second), <Image image={original} {...studioImageNodeProps(undefined)} width={WIDTH} height={HEIGHT} />, node(first)]) {
      pixels.render(next);
      expect(pixels.layer.findOne("Image")).toBe(image);
      expect(image.attrs.sceneFunc).toBe(live);
    }
  });

  it.each([
    ["그대로", 4, 0.35], ["좌우를 뒤집어", -4, 0.6], ["소수 배율로", 3.37, 0.21],
  ])("%s 옮겨 일부만 덮이면 나눠 그리되 겹치거나 빈 화소가 없다", async (_name, scaleX, offset) => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    const flip = scaleX < 0 ? WIDTH * 3 : 0;
    pixels.stage.scale({ x: scaleX, y: Math.abs(scaleX) });
    pixels.stage.position({ x: -60 + flip, y: -40 });
    pixels.layer.draw();
    vi.advanceTimersByTime(150);
    await turns();
    expect(details).toHaveLength(1);
    expect(colorsIn(pixels)).toEqual(new Set([DETAIL.join()]));
    // 둘레보다 멀리 옮긴다. 새로 보이는 곳은 바탕으로 채운다.
    pixels.stage.position({ x: -60 + flip - 30 - offset, y: -40 - 25 - offset });
    expect(colorsIn(pixels)).toEqual(new Set([BASE.join(), DETAIL.join()]));
    vi.advanceTimersByTime(150);
    await turns();
    expect(details).toHaveLength(2);
    expect(colorsIn(pixels)).toEqual(new Set([DETAIL.join()]));
  });

  it("그림 바깥까지 지우는 합성 모드로도 나눠 그린다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    await zoom(pixels, 4, -60, -40);
    pixels.stage.position({ x: -100, y: -70 });
    // 화면에는 문서의 (25, 17.5)부터 보인다. 마스크가 화면의 (50, 30)까지 덮고, 자세한 그림은 (35, 20)까지 있다.
    pixels.render(<Group isolated><Rect width={37.5} height={25} fill="#fff" />{node(screen, { globalCompositeOperation: "source-in" })}</Group>);
    expect(colorsIn(pixels)).toEqual(new Set([DETAIL.join(), BASE.join(), "0,0,0,0"]));
    expect([[34, 19], [35, 19], [34, 20], [49, 29], [50, 29], [49, 30]].map(([x = 0, y = 0]) => pixels.pixel(x, y)))
      .toEqual([DETAIL, BASE, BASE, BASE, [0, 0, 0, 0], [0, 0, 0, 0]]);
  });

  it("바탕과 자세한 그림, 나눠 그린 조각이 모두 원본과 같은 자리에 놓인다", async () => {
    // 원본을 가로 여섯, 세로 네 칸으로 나눠 칸마다 다른 색을 칠한다. 칸 하나가 문서에서 10×10이다.
    const color = (column: number, row: number): StudioPixel => [column * 50, row * 80, 200, 255];
    const source = picture(ORIGINAL, 600, 400);
    const paint = source.getContext("2d")!;
    for (let cell = 0; cell < 24; cell += 1) {
      const [column, row] = [cell % 6, Math.floor(cell / 6)];
      const [red, green, blue] = color(column, row);
      paint.fillStyle = `rgb(${red},${green},${blue})`;
      paint.fillRect(column * 100, row * 100, 100, 100);
    }
    vi.stubGlobal("createImageBitmap", vi.fn(async (_blob: Blob, x: number, y: number, width: number, height: number, { resizeWidth = 0, resizeHeight = 0 }: ImageBitmapOptions) => {
      const sheet = picture(BASE, resizeWidth, resizeHeight);
      const context = sheet.getContext("2d")!;
      context.clearRect(0, 0, resizeWidth, resizeHeight);
      context.drawImage(source, x / 10, y / 10, width / 10, height / 10, 0, 0, resizeWidth, resizeHeight);
      if (width !== NATURAL_WIDTH && width !== 5000) details.push([x, y, width, height]);
      return sheet;
    }));
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    /** 문서의 자리에 보이는 색이 그 칸의 색인지. */
    const isInPlace = (places: readonly (readonly [x: number, y: number])[]) => {
      const { x: left, y: top } = pixels.stage.position();
      const scale = pixels.stage.scaleX();
      for (const [x, y] of places) expect(pixels.pixel(x * scale + left, y * scale + top), `${x}, ${y}`).toEqual(color(Math.floor(x / 10), Math.floor(y / 10)));
      // 빈 화소가 하나도 없다.
      expect([...colorsIn(pixels)].filter((shown) => !shown.endsWith(",255"))).toEqual([]);
    };
    isInPlace([[5, 5], [35, 15], [55, 35]]);
    await zoom(pixels, 4, -60, -40);
    expect(details).toEqual([[1125, 750, 2250, 1500]]);
    isInPlace([[17, 13], [27, 13], [28, 18]]);
    // 자세한 그림은 문서의 (11.25, 7.5)부터 (33.75, 22.5)까지다. 왼쪽 위로 옮기면 왼쪽과 위를, 오른쪽 아래로 옮기면 나머지를 바탕으로 채운다.
    pixels.stage.position({ x: -20, y: -10 });
    isInPlace([[7, 5], [17, 5], [7, 11], [17, 11]]);
    pixels.stage.position({ x: -100, y: -70 });
    isInPlace([[27, 18], [37, 18], [27, 25], [37, 25]]);
    expect(details).toHaveLength(1);
  });

  it("돌린 화면에서도 보이는 곳을 두르는 네모만 자세히 만든다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    // 90도로 돌리면 화면의 가로가 문서의 세로다. 문서의 (15, 10)부터 10×15가 보인다.
    pixels.stage.rotation(90);
    await zoom(pixels, 4, 100, -60);
    expect(details).toHaveLength(1);
    [1250, 625, 1500, 2250].forEach((wanted, index) => { expect(Math.abs((details[0]?.[index] ?? 0) - wanted)).toBeLessThanOrEqual(3); });
    expect(colorsIn(pixels)).toEqual(new Set([DETAIL.join()]));
  });

  it("기울여 돌려도 배율을 바르게 잰다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    pixels.stage.rotation(45);
    await zoom(pixels, 1.2, 30, -20);
    expect(details).toEqual([]);
    await zoom(pixels, 1.3, 30, -20);
    expect(details).toHaveLength(1);
  });

  it("기울인 그림은 나눠 그리지 않고 바탕을 통째로 그린다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen, { skewX: 0.2 }));
    await zoom(pixels, 4, -60, -40);
    expect(colorsIn(pixels)).toEqual(new Set([DETAIL.join()]));
    pixels.stage.position({ x: -110, y: -70 });
    expect(colorsIn(pixels)).toEqual(new Set([BASE.join()]));
  });

  it("돌린 화면에서는 바탕을 통째로 그린다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    await zoom(pixels, 4, -60, -40);
    pixels.stage.rotation(1);
    pixels.stage.position({ x: -100, y: -70 });
    expect([...colorsIn(pixels)]).toEqual([BASE.join()]);
  });

  it("화면 밖이면 자세한 그림을 만들지 않는다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    await zoom(pixels, 4, WIDTH + 1, 0);
    await zoom(pixels, 4, 0, -HEIGHT * 4);
    expect(details).toEqual([]);
  });

  it("그림자가 있으면 그림 전체를 자세히 만들어 통째로 그린다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen, { shadowColor: "#000", shadowOffsetX: 500, shadowOpacity: 1 }));
    expect(pixels.pixel(30, 20)).toEqual(BASE);
    await zoom(pixels, 4, -60, -40);
    expect(details).toEqual([[0, 0, NATURAL_WIDTH, NATURAL_HEIGHT]]);
    expect(colorsIn(pixels)).toEqual(new Set([DETAIL.join()]));
  });

  it("그림자가 있는 그림의 일부만 자세히 만들어 두었으면 바탕을 그린다", async () => {
    crowd();
    const screen = start();
    await turns();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    pixels.render(node(screen));
    await zoom(pixels, 4, -60, -40);
    pixels.render(node(screen, { shadowColor: "#000", shadowOffsetX: 500, shadowOpacity: 1 }));
    expect(colorsIn(pixels)).toEqual(new Set([BASE.join()]));
  });

  it("맡을 수 없는 그림은 만들지 않는다", () => {
    expect(createStudioScreenPicture("data:image/jpeg;base64,/9j/")).toBeNull();
    expect(createStudioScreenPicture(pngUrl(100, 100))).toBeNull();
  });
});
