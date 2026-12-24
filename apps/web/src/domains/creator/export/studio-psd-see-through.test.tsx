/** 반투명한 요소를 PSD로 옮겨 레이어를 합치면 화면과 같은 색이 되는지, 캔버스가 실제로 그린 픽셀로 본다. */
import { initializeCanvas, readPsd } from "ag-psd";
import { Util } from "konva/lib/Util";
import { Image as KImage } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { StudioDrawNode } from "../brush/StudioDrawNode";
import { StudioFocusLinesNode } from "../StudioKonvaPrimitiveNodes";
import { StudioKonvaTextNode } from "../StudioKonvaTextNodes";
import { StudioKonvaBubbleNode } from "../workspace/StudioKonvaBubbleNode";
import { exportPagePsd, type PsdExportEl } from "./studio-psd-export";

import type { DrawEl, El } from "../studio-element-model";
import type { ReactElement } from "react";

// ag-psd도 Konva가 Node에서 쓰는 캔버스를 쓴다.
initializeCanvas((width, height) => Object.assign(Util.createCanvasElement(), { width, height }));

const SIZE = 200;
type Kind<T extends El["type"]> = Extract<El, { type: T }>;
const still = {
  draggable: false, innerRef: vi.fn(), onSelect: vi.fn(), onEdit: vi.fn(), onPatch: vi.fn(), onChange: vi.fn(), onCommitTransform: vi.fn(),
  dragBoundFunc: (position: { x: number; y: number }) => position, onInteractionBegin: () => true, onInteractionEnd: vi.fn(),
};
const shadow = { shadowColor: "#102040", shadowBlur: 4, shadowOffsetX: 12, shadowOffsetY: 8, shadowOpacity: 0.7 };

const photo = Object.assign(Util.createCanvasElement(), { width: 8, height: 8 });
photo.getContext("2d")!.fillStyle = "#c04020";
photo.getContext("2d")!.fillRect(0, 0, 8, 8);
/** 캔버스가 그림에 거는 속성 그대로. */
const picture = (look: object): readonly [El, ReactElement] => {
  const el = { id: "seen", type: "image", src: "asset:photo", x: 40, y: 50, width: 90, height: 60, rotation: 0, opacity: 0.5, ...look };
  const { type: _type, src: _src, id, ...attrs } = el;
  return [el as El, <KImage key={id} studioElementId={id} image={photo} {...attrs} />];
};
const bubble = (look: object): readonly [El, ReactElement] => {
  const el = { id: "seen", type: "bubble", variant: "speech", text: "어디야?", x: 40, y: 50, width: 100, height: 60, fill: "#90a0d0", textFill: "#111111", stroke: "#a04020", strokeWidth: 4, rotation: 0, opacity: 0.5, ...look } as Kind<"bubble">;
  return [el, <StudioKonvaBubbleNode key="seen" {...still} el={el} theme="classic" selected={false} exporting effectiveScale={1} />];
};
const text = (look: object): readonly [El, ReactElement] => {
  const el = { id: "seen", type: "text", text: "MW", x: 20, y: 50, width: 170, fontSize: 80, fill: "#c02020", rotation: 0, opacity: 0.5, ...look } as Kind<"text">;
  return [el, <StudioKonvaTextNode key="seen" {...still} el={el} />];
};
const stroke = (look: object): readonly [El, ReactElement] => {
  const el = { id: "seen", type: "draw", kind: "line", mode: "pen", points: [40, 60, 150, 140], stroke: "#2040c0", strokeWidth: 16, opacity: 0.5, ...look } as DrawEl;
  return [el, <StudioDrawNode key="seen" el={el} />];
};
const focus = (look: object): readonly [El, ReactElement] => {
  const el = { id: "seen", type: "focusLines", x: 30, y: 30, width: 140, height: 140, lineCount: 12, innerRadius: 20, outerRadius: 60, noise: 0, stroke: "#111111", strokeWidth: 8, rotation: 0, opacity: 0.5, ...look } as Kind<"focusLines">;
  return [el, <StudioFocusLinesNode key="seen" {...still} el={el} />];
};

const MARKS: Readonly<Record<string, readonly [El, ReactElement]>> = {
  "그림": picture({}),
  "그림자가 있는 그림": picture(shadow),
  "말풍선": bubble({}),
  "그림자가 있고 돌린 말풍선": bubble({ ...shadow, rotation: 160, x: 160, y: 140 }),
  "글자": text({}),
  "테두리가 있는 글자": text({ stroke: "#2040c0", strokeWidth: 8 }),
  "그림자와 테두리가 있는 글자": text({ ...shadow, stroke: "#2040c0", strokeWidth: 8 }),
  "배경 상자가 있는 글자": text({ textBackgroundEnabled: true, textBackgroundColor: "#f0e040", textBackgroundAlpha: 1 }),
  "획": stroke({}),
  "집중선": focus({}),
  "상자 밖으로 뻗은 집중선": focus({ x: 65, y: 65, width: 70, height: 70, outerRadius: 90, rotation: 30 }),
};

/** 흰 종이 위에 놓인 색. */
const onPaper = (data: Uint8ClampedArray, at: number, opacity = 1): number[] =>
  [0, 1, 2].map((channel) => { const alpha = (data[at + 3]! / 255) * opacity; return data[at + channel]! * alpha + 255 * (1 - alpha); });

const AROUND = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [dx, dy] as const));
const gap = (one: readonly number[], other: readonly number[]) => Math.max(...one.map((value, channel) => Math.abs(value - other[channel]!)));

/** 돌린 요소의 레이어는 정수 자리에 놓이므로 가장자리가 반 픽셀까지 어긋난다. 둘레와 색이 이어지는 자리만 견준다. */
async function compare([el, node]: readonly [El, ReactElement]) {
  const pixels = createStudioKonvaPixels(SIZE, SIZE);
  pixels.render(node);
  const screen = () => { pixels.layer.draw(); return pixels.layer.getNativeCanvasElement().getContext("2d")!.getImageData(0, 0, SIZE, SIZE).data; };
  const before = screen(), shown = (x: number, y: number) => onPaper(before, (y * SIZE + x) * 4);
  const { blob } = await exportPagePsd(pixels.stage as never, [el as unknown as PsdExportEl], SIZE, SIZE, 1, { includeBackground: false });
  const { left = 0, top = 0, imageData, opacity = 1 } = readPsd(await blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true }).children![0]!;
  const { width, height, data } = imageData!;
  const saved = (x: number, y: number) =>
    (x < left || x >= left + width || y < top || y >= top + height ? [255, 255, 255] : onPaper(data as Uint8ClampedArray, ((y - top) * width + x - left) * 4, opacity));
  let painted = 0;
  const apart: string[] = [];
  for (let y = 1; y < SIZE - 1; y += 1) for (let x = 1; x < SIZE - 1; x += 1) {
    const color = shown(x, y);
    if (AROUND.some(([dx, dy]) => gap(shown(x + dx, y + dy), color) > 12)) continue;
    if (gap(color, [255, 255, 255]) > 4) painted += 1;
    if (gap(color, saved(x, y)) > 8) apart.push(`(${x}, ${y}) 화면 ${color.map(Math.round).join()} · PSD ${saved(x, y).map(Math.round).join()}`);
  }
  return { painted, apart, opacity, unchanged: Buffer.from(before).equals(Buffer.from(screen())) };
}

/** 그림자는 요소를 돌려도 원고의 같은 쪽에 진다. */
const cast = { shadowColor: "#102040", shadowBlur: 2, shadowOffsetX: 18, shadowOffsetY: 14, shadowOpacity: 1, opacity: 1 };
const TURNED: Readonly<Record<string, readonly [El, ReactElement]>> = {
  "거꾸로 돌린 그림": picture({ ...cast, x: 150, y: 120, rotation: 180 }),
  "옆으로 돌린 그림": picture({ ...cast, x: 130, y: 50, rotation: 90 }),
  "거꾸로 돌린 글자": text({ ...cast, x: 185, y: 130, rotation: 180 }),
  "거꾸로 돌린 색을 나눈 글자": text({ ...cast, x: 185, y: 130, rotation: 180, rangeFormats: [{ start: 0, end: 1, textColor: "#2040c0" }] }),
};

describe("그림자가 있는 돌린 요소의 PSD 레이어", () => {
  it.each(Object.entries(TURNED))("%s: 그림자가 잘리지 않는다", async (_name, mark) => {
    const { painted, apart } = await compare(mark);
    expect(painted).toBeGreaterThan(1_000);
    expect(apart).toEqual([]);
  });
});

describe("반투명한 요소의 PSD 레이어", () => {
  it.each(Object.entries(MARKS))("%s: 합치면 화면과 같은 색이다", async (_name, mark) => {
    const { painted, apart, unchanged } = await compare(mark);
    expect(painted).toBeGreaterThan(300);
    expect(apart).toEqual([]);
    // 내보낸 뒤에도 화면은 그대로다.
    expect(unchanged).toBe(true);
  });

  it("한 번에 옅어지는 것은 PSD에서도 레이어의 불투명도로 고칠 수 있다", async () => {
    for (const name of ["그림", "말풍선", "그림자가 있고 돌린 말풍선", "글자", "집중선", "상자 밖으로 뻗은 집중선"]) expect((await compare(MARKS[name]!)).opacity, name).toBeCloseTo(0.5, 2);
  });
});
