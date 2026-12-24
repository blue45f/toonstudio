import { SceneCanvas } from "konva/lib/Canvas";
import { Group, Image, Rect, Shape } from "react-konva/lib/ReactKonvaCore";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { studioLiveTransformPreviewHasUnmovedDuplicate } from "../studio-live-transform-preview-konva";
import { ClipMaskGroup } from "../workspace/ClipMaskGroup";
import { StudioClipShapeGroup } from "./StudioClipShapeGroup";

import type { StudioNodeLike, StudioStageLike } from "./studio-stage-handle-types";
import type Konva from "konva";
import type { ReactNode } from "react";

const [WIDTH, HEIGHT] = [80, 60];
const paper = <Rect width={WIDTH} height={HEIGHT} fill="#f4efe6" />;

/** 가운데가 진하고 가장자리로 갈수록 옅어지는 원. */
function softDisc(size: number, color: string): HTMLCanvasElement {
  const canvas = studioKonvaRuntime.Util.createCanvasElement();
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d")!;
  const fade = context.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  fade.addColorStop(0, color);
  fade.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = fade;
  context.fillRect(0, 0, size, size);
  return canvas;
}

type Cut = readonly { readonly id: string; readonly composite?: GlobalCompositeOperation; readonly node: ReactNode }[];
/** 자를 것들을 모양 하나를 함께 써서 자른다. */
const together = (shape: ReactNode, cut: Cut) => (
  <StudioClipShapeGroup shape={shape}>
    {(mask) => cut.map(({ id, composite, node }) => <ClipMaskGroup key={id} mask={mask} {...(composite ? { composite } : {})}>{node}</ClipMaskGroup>)}
  </StudioClipShapeGroup>
);
/** 저마다 사본을 두고 자른다. */
const oneByOne = (shape: ReactNode, cut: Cut) =>
  cut.map(({ id, composite, node }) => <ClipMaskGroup key={id} mask={shape} {...(composite ? { composite } : {})}>{node}</ClipMaskGroup>);
const pixelsOf = (canvas: HTMLCanvasElement) => canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;

afterEach(() => { vi.restoreAllMocks(); });

describe("StudioClipShapeGroup", () => {
  it("저마다 사본을 두고 자른 것과 화소까지 같다", () => {
    const [disc, glow] = [softDisc(40, "rgba(210,40,60,0.9)"), softDisc(24, "rgba(40,90,220,1)")];
    const shapes: readonly ReactNode[] = [
      <Image key="그림" image={disc} x={14.3} y={9.6} width={44} height={38} opacity={0.7} />,
      // 폴더처럼 안에서 먼저 합친 한 장도 모양이 된다.
      <Group key="폴더" isolated>
        <Rect x={16.5} y={12.25} width={30} height={26} rotation={9} fill="#c33" opacity={0.6} />
        <Image image={disc} x={30} y={18} width={30} height={30} globalCompositeOperation="multiply" />
      </Group>,
    ];
    const cut: Cut = [
      { id: "네모", node: <Rect x={10.4} y={20.7} width={22} height={14} fill="#38c" opacity={0.8} /> },
      { id: "곱하기", composite: "multiply", node: <Image image={glow} x={26.2} y={8.1} width={24} height={24} /> },
      { id: "지우개", composite: "destination-out", node: <Rect x={34} y={24} width={9} height={30} rotation={-12} fill="#000" /> },
      { id: "밖", node: <Rect x={66} y={50} width={9} height={6} fill="#0a0" /> },
    ];
    for (const shape of shapes) {
      const [mine, theirs] = [together, oneByOne].map((clip) => {
        const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
        pixels.render(<>{paper}<Group opacity={0.9}>{shape}{clip(shape, cut)}</Group></>);
        const shots = [1, 2].map((pixelRatio) => pixelsOf(pixels.stage.toCanvas({ pixelRatio })));
        for (const view of [{}, { x: 3.7, y: 2.2, scaleX: 0.83, scaleY: 0.83 }, { x: WIDTH - 4.4, scaleX: -0.9, scaleY: 0.9 }]) {
          pixels.stage.setAttrs(view);
          pixels.layer.draw();
          shots.push(pixelsOf(pixels.layer.getNativeCanvasElement()));
        }
        return shots;
      });
      expect(mine).toEqual(theirs);
    }
  });

  it("화면을 그릴 때마다 모양은 한 번만 그리고, 페이지에는 남기지 않는다", () => {
    const drawShape = vi.fn();
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    const shape = <Shape width={30} height={30} fill="#000" sceneFunc={(context, node) => { drawShape(); context.fillStyle = "#000"; context.fillRect(0, 0, node.width(), node.height()); }} />;
    const cut: Cut = ["가", "나", "다"].map((id, index) => ({ id, node: <Rect x={index * 12} y={4} width={8} height={8} fill="#808080" /> }));
    pixels.render(<>{paper}{together(shape, cut)}</>);
    drawShape.mockClear();
    expect([[4, 6], [16, 6], [28, 6], [31, 6], [10, 6], [20, 20]].map(([x = 0, y = 0]) => { drawShape.mockClear(); return [pixels.pixel(x, y)[0], drawShape.mock.calls.length]; }))
      .toEqual([[128, 1], [128, 1], [128, 1], [244, 1], [244, 1], [244, 1]]);
    drawShape.mockClear();
    expect(pixels.exportedPixel(16, 6, 3)[0]).toBe(128);
    expect(drawShape).toHaveBeenCalledOnce();
  });

  it("모양의 그림이 늦게 도착하거나 움직여도 다음 그리기에 따라간다", () => {
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    const late = studioKonvaRuntime.Util.createCanvasElement();
    late.width = late.height = 10;
    const cut: Cut = ["가", "나"].map((id, index) => ({ id, node: <Rect x={0} y={index * 20} width={60} height={20} fill="#808080" /> }));
    const page = (x: number) => <>{paper}{together(<Image image={late} x={x} y={5} width={10} height={30} />, cut)}</>;
    pixels.render(page(4));
    expect(pixels.pixel(8, 10)[0]).toBe(244);
    late.getContext("2d")!.fillRect(0, 0, 10, 10);
    expect([pixels.pixel(8, 10)[0], pixels.pixel(8, 30)[0]]).toEqual([128, 128]);
    pixels.render(page(40));
    expect([pixels.pixel(8, 10)[0], pixels.pixel(44, 10)[0], pixels.pixel(44, 30)[0]]).toEqual([244, 128, 128]);
  });

  it("자를 것 하나만 떼어 그려도 같은 모양으로 자르고, 조상의 불투명도를 사본에 걸지 않는다", () => {
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    const cut: Cut = ["가", "나"].map((id) => ({ id, node: <Rect id={id} x={0} y={0} width={40} height={20} fill="#808080" /> }));
    pixels.render(<Group opacity={0.5}>{together(<Rect x={10} y={5} width={12} height={10} fill="#000" />, cut)}</Group>);
    pixels.layer.draw();
    const only = pixels.layer.findOne("#나")!.getParent()!.getParent()!.toCanvas({ x: 0, y: 0, width: 40, height: 20 });
    const alpha = (x: number, y: number) => only.getContext("2d")!.getImageData(x, y, 1, 1).data[3];
    // 불투명도 0.5는 떼어 낸 한 장에만 걸린다. 사본에도 걸렸다면 64다.
    expect([alpha(8, 8), alpha(12, 8), alpha(21, 14), alpha(23, 8)]).toEqual([0, 128, 128, 0]);
  });

  it("일부만 그리다 만 뒤에 다른 배율로 하나를 그려도 지난 그림을 쓰지 않는다. 사라질 때는 그 장도 비운다", () => {
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    const cut: Cut = ["가", "나"].map((id) => ({ id, node: <Rect id={id} x={0} y={0} width={40} height={20} fill="#808080" /> }));
    pixels.render(together(<Rect x={10} y={5} width={12} height={10} fill="#000" />, cut));
    // 문지르는 동안의 화면은 레이어의 노드를 몇 개씩 나눠 그린다.
    const lent = vi.spyOn(SceneCanvas.prototype, "_prepareIsolationCanvas");
    const plane = new SceneCanvas({ width: WIDTH, height: HEIGHT, pixelRatio: 1 });
    for (const node of pixels.layer.children.slice(0, 2)) node.drawScene(plane);
    const sheet = lent.mock.results[0]?.value as SceneCanvas;
    expect(sheet.width).toBeGreaterThan(0);
    const only = pixels.layer.findOne("#나")!.getParent()!.getParent()!.toCanvas({ x: 0, y: 0, width: 40, height: 20, pixelRatio: 2 });
    const alpha = (x: number, y: number) => only.getContext("2d")!.getImageData(x, y, 1, 1).data[3];
    expect([alpha(19, 16), alpha(21, 16), alpha(42, 28), alpha(45, 16)]).toEqual([0, 255, 255, 0]);
    pixels.render(null);
    expect(sheet.width).toBe(0);
  });

  it("보정처럼 품은 것보다 넓게 그리는 모양도 잘리지 않는다", () => {
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    const spread = (node: Konva.Group | null) => {
      node?.cache({ x: 0, y: 0, width: 40, height: 40 });
      node?.filters([({ data }) => { data.fill(255); }]);
    };
    const cut: Cut = ["가", "나"].map((id, index) => ({ id, node: <Rect x={index * 20} y={20} width={60} height={10} fill="#808080" /> }));
    pixels.render(<>{paper}{together(<Group ref={spread}><Rect x={4} y={4} width={6} height={6} fill="#000" /></Group>, cut)}</>);
    expect([30, 38, 42].map((x) => pixels.pixel(x, 25)[0])).toEqual([128, 128, 244]);
  });

  it("사본에 든 획은 변형하는 중에 미리 보이지 않고 놓을 때 확정한다", () => {
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    const cut: Cut = ["가", "나"].map((id) => ({ id, node: <Rect width={8} height={8} /> }));
    pixels.render(<><Rect studioElementId="기준" width={9} height={9} />{together(<Rect studioElementId="기준" width={9} height={9} />, cut)}</>);
    const [own] = pixels.layer.find((node: StudioNodeLike) => node.getAttr("studioElementId") === "기준") as unknown as StudioNodeLike[];
    expect(studioLiveTransformPreviewHasUnmovedDuplicate(pixels.stage as unknown as StudioStageLike, "기준", own!)).toBe(true);
  });

  it("다 자르면 모양을 그린 장을 비운다", () => {
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    const cut: Cut = ["가", "나"].map((id, index) => ({ id, node: <Rect x={index * 9} y={4} width={8} height={8} fill="#808080" /> }));
    pixels.render(<>{paper}{together(<Rect width={70} height={50} fill="#000" />, cut)}</>);
    const lent = vi.spyOn(SceneCanvas.prototype, "_prepareIsolationCanvas");
    for (const draw of [() => pixels.layer.draw(), () => pixels.stage.toCanvas({ pixelRatio: 4 })]) {
      lent.mockClear();
      draw();
      const [shape] = lent.mock.results.map(({ value }) => value as SceneCanvas);
      expect(lent.mock.calls[0]?.[0]).toMatchObject({ width: 70, height: 50 });
      expect([shape?.width, shape?.height]).toEqual([0, 0]);
    }
  });

  it("자를 것은 모양의 크기가 아니라 제 크기만 한 장에서 자른다", () => {
    const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
    const cut: Cut = ["가", "나"].map((id, index) => ({ id, node: <Rect x={index * 9} y={4} width={8} height={8} fill="#808080" /> }));
    pixels.render(<>{paper}{together(<Rect width={70} height={50} fill="#000" />, cut)}</>);
    const lent = vi.spyOn(SceneCanvas.prototype, "_prepareIsolationCanvas");
    pixels.layer.draw();
    const [, ...others] = lent.mock.results.map(({ value }) => value as SceneCanvas);
    // 자를 것마다 바깥 장과 내용의 장을 하나씩 빌린다. 큰 장이 끼면 자를 때마다 그 장을 통째로 옮긴다.
    expect(others.map(({ width }) => width > 0 && width < 20)).toEqual([true, true, true, true]);
  });
});
