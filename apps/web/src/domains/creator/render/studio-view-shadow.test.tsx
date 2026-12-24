import { Group, Rect } from "react-konva/lib/ReactKonvaCore";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { StudioKonvaImageNode } from "../StudioKonvaImageNode";
import { StudioFramePanel } from "../StudioKonvaPrimitiveNodes";
import { StudioKonvaTextNode } from "../StudioKonvaTextNodes";
import { StudioKonvaBubbleNode } from "../workspace/StudioKonvaBubbleNode";
import { textWithShapeFlow } from "../lettering/studio-text-shape-flow";
import { studioKonvaRuntime } from "./studio-konva-runtime";
import { turnStudioShadowWithView } from "./studio-view-shadow";

import type { El, ImageEl } from "../studio-element-model";
import type Konva from "konva";
import type { ReactNode } from "react";

const SIZE = 60;
/** (20, 20)부터 10×10인 빨간 네모. 파란 그림자가 오른쪽으로 14, 아래로 6 떨어진 곳에 진다. */
const box = (extra: Partial<Konva.RectConfig> = {}) => (
  <Rect ref={turnStudioShadowWithView} x={20} y={20} width={10} height={10} fill="#f00"
    shadowColor="#00f" shadowOffsetX={14} shadowOffsetY={6} {...extra} />
);
const VIEWS = {
  "그대로": {},
  "좌우로 뒤집기": { scaleX: -1, x: SIZE },
  "위아래로 뒤집기": { scaleY: -1, y: SIZE },
  "90도 돌리기": { rotation: 90, x: SIZE },
  "180도 돌리기": { rotation: 180, x: SIZE, y: SIZE },
  "뒤집고 돌리며 줄이기": { rotation: 270, scaleX: -0.8, scaleY: 0.8 },
} as const;
type View = keyof typeof VIEWS;

function page(node: ReactNode, view: View = "그대로") {
  const pixels = createStudioKonvaPixels(SIZE, SIZE);
  pixels.render(<><Rect width={SIZE} height={SIZE} fill="#fff" />{node}</>);
  pixels.stage.setAttrs(VIEWS[view]);
  /** 문서의 (x, y)가 화면에서 보이는 자리의 색. */
  const seen = (x: number, y: number) => {
    const place = pixels.stage.getAbsoluteTransform().point({ x: x + 0.5, y: y + 0.5 });
    const [red, , blue] = pixels.pixel(Math.floor(place.x), Math.floor(place.y));
    return red > 200 && blue > 200 ? "종이" : red > 200 ? "그림" : "그림자";
  };
  /** 그림, 그림자의 두 귀퉁이, 그림자가 잘못 뒤집히면 질 세 곳. */
  const spots = () => ([[24, 24], [35, 28], [42, 34], [8, 28], [36, 16], [8, 16]] as const).map(([x, y]) => seen(x, y)).join(" ");
  return { ...pixels, seen, spots };
}
const RIGHT = "그림 그림자 그림자 종이 종이 종이";
const views = Object.keys(VIEWS) as View[];
/** 문서의 구석구석이 화면에서 어떻게 보이는지. */
const spread = ({ seen }: ReturnType<typeof page>) => Array.from({ length: 225 }, (_, i) => seen(2 + 4 * (i % 15), 2 + 4 * Math.floor(i / 15)));
const nothing = () => undefined;

afterEach(() => { vi.unstubAllGlobals(); });

describe("turnStudioShadowWithView", () => {
  it.each(views)("%s: 그림자가 문서에서 정한 쪽에 진다", (view) => {
    expect(page(box(), view).spots()).toBe(RIGHT);
    // 마스크로 자르는 그림은 따로 둔 장에 그린다. 그 장은 품은 것의 네모만큼만 크다.
    expect(page(<Group isolated>{box()}</Group>, view).spots()).toBe(RIGHT);
  });

  it.each(views)("%s: 뒤집어 놓은 그림의 그림자도 보기를 돌리기 전과 같은 자리에 진다", (view) => {
    const flipped = box({ x: 30, scaleX: -1 });
    const [upright, turned] = [page(flipped), page(flipped, view)];
    const spotsOf = ({ seen }: typeof upright) => Array.from({ length: 36 }, (_, i) => seen(3 + 10 * (i % 6), 3 + 10 * Math.floor(i / 6)));
    expect(spotsOf(turned)).toEqual(spotsOf(upright));
    expect(spotsOf(upright)).toContain("그림자");
  });

  it("보기를 돌리지 않았으면 그림자의 자리는 그대로다", () => {
    const [plain, turned] = [{}, { ref: turnStudioShadowWithView }].map((extra) => {
      const pixels = createStudioKonvaPixels(SIZE, SIZE);
      pixels.render(<Rect {...extra} x={24} y={12} width={12} height={8} rotation={35} scaleX={1.3} fill="#f00"
        shadowColor="#00f" shadowBlur={3} shadowOffsetX={9} shadowOffsetY={-4} />);
      pixels.stage.setAttrs({ scaleX: 1.3, scaleY: 0.9 });
      return pixels.stage.toCanvas({ pixelRatio: 2 }).getContext("2d")!.getImageData(0, 0, SIZE * 2, SIZE * 2).data;
    });
    expect(turned).toEqual(plain);
  });

  it("그림자까지 담는 네모도 그림자가 진 쪽으로 넓어진다", () => {
    const node = page(box(), "좌우로 뒤집기").layer.find("Rect")[1] as Konva.Rect;
    // 뒤집은 화면에서 그림은 30부터 40까지이고, 그림자는 거기서 왼쪽으로 14 떨어진다.
    for (const config of [{}, { _forDrawing: true }]) {
      expect(node.getClientRect(config)).toMatchObject({ x: 16, y: 20, width: 24, height: 16 });
    }
    // 재고 난 뒤에 물으면 문서에서 정한 값이다.
    expect([node.shadowOffsetX(), node.shadowOffsetY()]).toEqual([14, 6]);
  });

  it("비트맵으로 떠 둔 그림이나 그룹 안에서는 돌리지 않는다. 떠 둔 그림이 보기를 따라 돈다", () => {
    const { layer, spots } = page(<Group>{box()}</Group>, "좌우로 뒤집기");
    layer.findOne("Group")!.cache({ x: 0, y: 0, width: SIZE, height: SIZE });
    expect(spots()).toBe(RIGHT);
    layer.findOne("Group")!.clearCache();
    layer.find("Rect")[1]!.cache({ x: 0, y: 0, width: 40, height: 30 });
    expect(spots()).toBe(RIGHT);
  });

  it("그림 요소의 그림자도 보기를 따라 돈다", async () => {
    vi.stubGlobal("Image", function Image() { return studioKonvaRuntime.Util.createImageElement(); });
    const picture = studioKonvaRuntime.Util.createCanvasElement() as HTMLCanvasElement & { toBuffer: (type: string) => Buffer };
    [picture.width, picture.height] = [10, 10];
    const paint = picture.getContext("2d")!;
    paint.fillStyle = "#f00";
    paint.fillRect(0, 0, 10, 10);
    const el: ImageEl = {
      id: "그림", type: "image", src: `data:image/png;base64,${picture.toBuffer("image/png").toString("base64")}`, x: 20, y: 20, width: 10, height: 10, rotation: 0,
      shadowColor: "#0000ff", shadowOffsetX: 14, shadowOffsetY: 6,
    };
    const { spots } = page(
      <StudioKonvaImageNode el={el} draggable={false} autoFitFrames={null} innerRef={nothing} onSelect={nothing} onChange={nothing} />, "좌우로 뒤집기",
    );
    await vi.waitFor(() => { expect(spots()).toBe(RIGHT); });
  });

  type TextEl = Extract<El, { type: "text" }>;
  const text: TextEl = {
    id: "글", type: "text", text: "■■", x: 8, y: 8, width: 40, fontSize: 16, fill: "#ff0000", rotation: 0,
    shadowColor: "#0000ff", shadowOffsetX: 4, shadowOffsetY: 20, shadowOpacity: 1, shadowBlur: 0,
  };
  const shape: El = { id: "상자", type: "draw", kind: "rect", points: [4, 4, 44, 28], stroke: "#000000", strokeWidth: 1 };
  it.each<[string, Partial<TextEl>]>([
    ["한 줄", {}],
    ["색을 나눈 글자", { rangeFormats: [{ start: 0, end: 1, textColor: "#ff2000" }] }],
    ["세로쓰기", { vertical: true, text: "■" }],
    ["도형 안에 흘린 글", { flowShapeId: shape.id }],
    ["길을 따라가는 글자", { textPath: { shape: "arcUp", curve: 20 } }],
  ])("글자의 그림자도 보기를 따라 돈다: %s", (_, extra) => {
    const node = (
      <StudioKonvaTextNode el={textWithShapeFlow({ ...text, ...extra }, [shape])} draggable={false} innerRef={nothing} onSelect={nothing} onEdit={nothing} onPatch={nothing}
        dragBoundFunc={(place) => place} onInteractionBegin={() => true} onInteractionEnd={nothing} onCommitTransform={nothing} />
    );
    const upright = spread(page(node));
    expect(upright).toContain("그림자");
    expect(spread(page(node, "좌우로 뒤집기"))).toEqual(upright);
  });

  it.each<[string, Partial<TextEl>]>([
    ["한 줄", {}],
    ["색을 나눈 글자", { rangeFormats: [{ start: 0, end: 1, textColor: "#ff2000" }] }],
    ["세로쓰기", { vertical: true, text: "■" }],
    ["배경 상자", { textBackgroundEnabled: true, textBackgroundColor: "#ff0000", textBackgroundAlpha: 1 }],
  ])("글을 거꾸로 돌려도 그림자는 문서의 아래에 진다: %s", (_, extra) => {
    const { seen } = page(
      <StudioKonvaTextNode el={{ ...text, x: 50, y: 40, rotation: 180, ...extra }} draggable={false} innerRef={nothing} onSelect={nothing} onEdit={nothing} onPatch={nothing}
        dragBoundFunc={(place) => place} onInteractionBegin={() => true} onInteractionEnd={nothing} onCommitTransform={nothing} />,
    );
    const shaded = Array.from({ length: SIZE * SIZE }, (_, i) => [i % SIZE, Math.floor(i / SIZE)] as const).filter(([x, y]) => seen(x, y) === "그림자").map(([, y]) => y);
    // 글은 24부터 40까지이고, 그림자는 거기서 20만큼 아래에 진다.
    expect(shaded.length).toBeGreaterThan(20);
    expect(Math.min(...shaded)).toBeGreaterThanOrEqual(40);
  });

  type BubbleEl = Extract<El, { type: "bubble" }>;
  /** 줄여 봐도 가장자리가 읽는 점에 걸리지 않게, 테두리와 그림자의 끝을 점과 점 사이에 둔다. */
  const balloon = (extra: Partial<BubbleEl>) => (
    <StudioKonvaBubbleNode
      el={{ id: "말", type: "bubble", variant: "box", text: "", x: 13, y: 13, width: 19, height: 15, fill: "#ff0000", textFill: "#ff0000", stroke: "#ff0000", strokeWidth: 1, tail: "none", rotation: 0,
        shadowColor: "#0000ff", shadowOffsetX: 8, shadowOffsetY: 12, shadowOpacity: 1, shadowBlur: 0, ...extra } as BubbleEl}
      theme="classic" selected={false} exporting={false} effectiveScale={1} draggable={false} innerRef={nothing} dragBoundFunc={(place) => place}
      onSelect={nothing} onEdit={nothing} onChange={nothing} />
  );
  it.each(views)("%s: 말풍선의 그림자도 문서에서 정한 쪽에 진다", (view) => {
    for (const extra of [{}, { x: 36, rotation: 90 }, { opacity: 0.95 }]) {
      const upright = spread(page(balloon(extra)));
      expect(upright.filter((color) => color === "그림자").length).toBeGreaterThan(5);
      expect(spread(page(balloon(extra), view))).toEqual(upright);
    }
  });

  it.each([{}, { points: [0, 0, 30, 0, 30, 30, 0, 30] }])("컷 테두리의 그림자도 보기를 따라 돈다 %#", (extra) => {
    const { layer } = page(
      <StudioFramePanel el={{ id: "컷", type: "frame", x: 10, y: 10, width: 30, height: 30, ...extra }} theme="vivid" draggable={false}
        innerRef={nothing} onSelect={nothing} onChange={nothing} />, "좌우로 뒤집기",
    );
    const border = layer.find((node: Konva.Node) => node.attrs.shadowColor !== undefined)[0] as Konva.Shape;
    // Konva는 이 자리에 노드의 배율을 곱해 그린다.
    const [offset, scale] = [border.shadowOffset(), border.getAbsoluteScale()];
    expect([offset.x * scale.x, offset.y * scale.y]).toEqual([-1, 2]);
  });

  it("노드를 다시 받아도 한 번만 바꾼다", () => {
    const { layer, spots } = page(box(), "좌우로 뒤집기");
    const node = layer.find("Rect")[1] as Konva.Rect;
    const measure = node.getClientRect;
    turnStudioShadowWithView(node);
    turnStudioShadowWithView(null);
    expect(node.getClientRect).toBe(measure);
    expect(spots()).toBe(RIGHT);
  });
});
