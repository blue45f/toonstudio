import { Group, Image, Rect } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { studioLayerMaskElementId } from "../layer/studio-layer-mask-element";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { studioLiveTransformPreviewEligible } from "../studio-live-transform-preview-konva";
import { ClipMaskGroup } from "./ClipMaskGroup";

import type { StudioNodeLike } from "../canvas/studio-stage-handle-types";

const SIZE = 40;
const PAPER = [255, 255, 255, 255];
const paper = <Rect width={SIZE} height={SIZE} fill="#fff" />;
/** 마스크는 (2, 2)부터 6×6, 자를 그림은 (4, 0)부터 10×10이다. 겹치는 곳은 (4, 2)부터 4×6이다. */
const mask = <Rect id="mask" x={2} y={2} width={6} height={6} fill="#000" />;
const content = <Rect id="content" x={4} y={0} width={10} height={10} fill="#808080" />;

describe("ClipMaskGroup", () => {
  it("내용을 마스크의 모양으로 자르고, 자른 한 장을 합성 모드로 한 번 얹는다", () => {
    const pixels = createStudioKonvaPixels(SIZE, SIZE);
    pixels.render(<>{paper}<Rect width={SIZE} height={SIZE} fill="#808080" /><ClipMaskGroup mask={mask} composite="multiply">{content}</ClipMaskGroup></>);
    expect([[3, 4], [4, 4], [7, 7], [8, 4], [5, 1]].map(([x = 0, y = 0]) => pixels.pixel(x, y)[0])).toEqual([128, 64, 64, 128, 128]);
  });

  it("여러 번 겹쳐 그리거나 컷에 잘린 내용도 마스크를 남기지 않는다", () => {
    const pixels = createStudioKonvaPixels(SIZE, SIZE);
    const stamps = [4, 5, 6].map((x) => <Rect key={x} x={x} y={2} width={1} height={6} fill="#808080" />);
    pixels.render(<>{paper}<ClipMaskGroup mask={mask}><Group clipX={5} clipY={0} clipWidth={4} clipHeight={10}>{stamps}</Group></ClipMaskGroup></>);
    // 마스크는 2부터 7까지, 자국은 4·5·6, 컷은 5부터다.
    expect([3, 4, 5, 6, 7].map((x) => pixels.pixel(x, 4)[0])).toEqual([255, 255, 128, 128, 255]);
  });

  it("확대하거나 크게 내보내도 그 해상도로 자른다", () => {
    const pixels = createStudioKonvaPixels(SIZE, SIZE);
    pixels.render(<>{paper}<ClipMaskGroup mask={mask}>{content}</ClipMaskGroup></>);
    expect([[15, 5], [16, 5], [31, 5], [32, 5]].map(([x = 0, y = 0]) => pixels.exportedPixel(x / 4, y, 4)[0])).toEqual([255, 128, 128, 255]);
    pixels.stage.scale({ x: 4, y: 4 });
    expect([[15, 20], [16, 20], [31, 20], [32, 20]].map(([x = 0, y = 0]) => pixels.pixel(x, y)[0])).toEqual([255, 128, 128, 255]);
  });

  it("마스크의 그림이 늦게 도착해도 다음 그리기에 자른다", () => {
    const pixels = createStudioKonvaPixels(SIZE, SIZE);
    const late = studioKonvaRuntime.Util.createCanvasElement();
    [late.width, late.height] = [6, 6];
    pixels.render(<>{paper}<ClipMaskGroup mask={<Image image={late} x={2} y={2} width={6} height={6} />}>{content}</ClipMaskGroup></>);
    expect(pixels.pixel(5, 4)).toEqual(PAPER);
    late.getContext("2d")?.fillRect(0, 0, 6, 6);
    expect(pixels.pixel(5, 4)[0]).toBe(128);
  });

  it("요소를 손으로 옮기는 동안 그 요소의 마스크도 함께 옮긴다", () => {
    const pixels = createStudioKonvaPixels(SIZE, SIZE);
    const [own, other] = ["own", "other"].map((id) => (
      <ClipMaskGroup key={id} layerMaskOwnerId={id}
        mask={<Rect studioElementId={studioLayerMaskElementId(id)} x={2} y={2} width={6} height={6} fill="#000" />}>
        <Rect studioElementId={id} x={2} y={2} width={10} height={10} fill="#808080" />
      </ClipMaskGroup>
    ));
    pixels.render(<>{paper}{own}</>);
    expect([pixels.pixel(4, 4)[0], pixels.pixel(24, 4)[0]]).toEqual([128, 255]);
    const node = pixels.layer.findOne((found: StudioNodeLike) => found.getAttr("studioElementId") === "own")!;
    node.setAttrs({ x: 22, scaleX: 2 });
    // 마스크가 제자리에 남았다면 옮긴 그림은 보이지 않는다.
    expect([4, 24, 33, 34].map((x) => pixels.pixel(x, 4)[0])).toEqual([255, 128, 128, 255]);

    pixels.render(<>{paper}{other}</>);
    expect(pixels.pixel(4, 4)[0]).toBe(128);
    expect(pixels.pixel(24, 4)).toEqual(PAPER);
  });

  it("다른 묶음이 사라져도 남은 묶음의 마스크는 계속 따라간다. 마스크가 없으면 그대로 둔다", () => {
    const pixels = createStudioKonvaPixels(SIZE, SIZE);
    const group = (id: string, y: number, hasMask = true) => (
      <ClipMaskGroup key={id} layerMaskOwnerId={id}
        mask={hasMask ? <Rect studioElementId={studioLayerMaskElementId(id)} x={2} y={y} width={6} height={6} fill="#000" /> : null}>
        <Rect studioElementId={id} x={2} y={y} width={10} height={6} fill="#808080" />
      </ClipMaskGroup>
    );
    pixels.render(<>{paper}{group("위", 2)}{group("아래", 12)}{group("빈", 22, false)}</>);
    expect([4, 14, 24].map((y) => pixels.pixel(4, y)[0])).toEqual([128, 128, 255]);
    pixels.render(<>{paper}{group("아래", 12)}</>);
    pixels.layer.findOne((found: StudioNodeLike) => found.getAttr("studioElementId") === "아래")!.setAttrs({ x: 22 });
    expect([4, 24].map((x) => pixels.pixel(x, 14)[0])).toEqual([255, 128]);
    pixels.render(paper);
    expect(pixels.layer.eventListeners.beforeDraw ?? []).toEqual([]);
  });

  it("이 안의 획은 변형하는 중에 미리 보이지 않고 놓을 때 확정한다", () => {
    const pixels = createStudioKonvaPixels(SIZE, SIZE);
    pixels.render(<><Rect id="alone" width={4} height={4} /><ClipMaskGroup mask={mask}>{content}</ClipMaskGroup></>);
    const isEligible = (id: string) => studioLiveTransformPreviewEligible(pixels.layer.findOne(`#${id}`) as unknown as StudioNodeLike);
    expect([isEligible("alone"), isEligible("mask"), isEligible("content")]).toEqual([true, false, false]);
  });
});
