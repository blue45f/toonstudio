import { Rect } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it } from "vitest";

import { createStudioKonvaPixels, type StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";
import { showStudioLayersInOwnColor } from "../layer/studio-layer-view-color";
import { readStudioStageInDocumentView } from "./studio-stage-document-view";
import { StudioLayerColorGroup } from "./StudioLayerColorGroup";

const BLUE = "#2563eb";
const [MAIN, WHITE] = [[37, 99, 235], [255, 255, 255]] as const;
const PAPER = "#d2b45a";
const near = (pixel: StudioPixel, expected: readonly number[]) => {
  expected.forEach((value, channel) => expect(Math.abs(pixel[channel]! - value), `${pixel} ≈ ${expected}`).toBeLessThanOrEqual(2));
};
/** 화면의 것과 같은 길로 원고를 그림으로 뜬 뒤 색을 읽는다. */
function captured(pixels: ReturnType<typeof createStudioKonvaPixels>, x: number, y: number): StudioPixel {
  const { stage } = pixels;
  const canvas = readStudioStageInDocumentView(
    stage, { documentWidth: stage.width(), documentHeight: stage.height(), effectiveScale: 1 }, () => stage.toCanvas({ pixelRatio: 1 }),
  );
  const [red = 0, green = 0, blue = 0, alpha = 0] = canvas.getContext("2d")!.getImageData(x, y, 1, 1).data;
  return [red, green, blue, alpha];
}

describe("레이어를 화면에서만 한 색으로 보이기", () => {
  it("검정은 정한 색, 흰색은 흰색, 사이는 밝기만큼 옅은 색이 되고 색이 있는 그림도 밝기로 본다", () => {
    const pixels = createStudioKonvaPixels(20, 4);
    pixels.render(
      <StudioLayerColorGroup color={BLUE} composite="source-over">
        <Rect x={0} width={4} height={4} fill="#000000" />
        <Rect x={4} width={4} height={4} fill="#ffffff" />
        <Rect x={8} width={4} height={4} fill="#808080" />
        <Rect x={12} width={4} height={4} fill="#ff0000" />
      </StudioLayerColorGroup>,
    );
    near(pixels.pixel(2, 2), [...MAIN, 255]);
    near(pixels.pixel(6, 2), [...WHITE, 255]);
    near(pixels.pixel(10, 2), [...MAIN.map((channel) => channel + (255 - channel) * (128 / 255)), 255]);
    // 빨강의 밝기는 0.3이다.
    near(pixels.pixel(14, 2), [...MAIN.map((channel) => channel + (255 - channel) * 0.3), 255]);
    near(pixels.pixel(18, 2), [0, 0, 0, 0]);
  });

  it("반투명한 선은 투명도를 지킨 채 색만 바뀌고, 곱하기 같은 합성 모드도 그대로 걸린다", () => {
    const pixels = createStudioKonvaPixels(12, 4);
    const over = (alpha: number) => MAIN.map((channel, index) => channel * alpha + [210, 180, 90][index]! * (1 - alpha));
    pixels.render(
      <>
        <Rect width={12} height={4} fill={PAPER} />
        <StudioLayerColorGroup color={BLUE} composite="source-over"><Rect x={0} width={4} height={4} fill="#000000" opacity={0.5} /></StudioLayerColorGroup>
        <StudioLayerColorGroup color={BLUE} composite="multiply"><Rect x={4} width={4} height={4} fill="#000000" /></StudioLayerColorGroup>
      </>,
    );
    near(pixels.pixel(2, 2), [...over(0.5), 255]);
    near(pixels.pixel(6, 2), [...MAIN.map((channel, index) => (channel * [210, 180, 90][index]!) / 255), 255]);
    near(pixels.pixel(10, 2), [210, 180, 90, 255]);
  });

  it("색을 뽑는 동안에는 화면에도 원래 색으로 보이고, 끝나면 화면의 색이 돌아온다", () => {
    const pixels = createStudioKonvaPixels(8, 4);
    const tinted = [...MAIN.map((channel) => channel + (255 - channel) * (17 / 255)), 255];
    pixels.render(<StudioLayerColorGroup color={BLUE} composite="source-over"><Rect width={4} height={4} fill="#111111" /></StudioLayerColorGroup>);
    const restore = showStudioLayersInOwnColor();
    near(pixels.pixel(2, 2), [17, 17, 17, 255]);
    restore();
    near(pixels.pixel(2, 2), tinted);
  });

  it("색 뽑기와 캡처가 겹치면 마지막 원래 색 보기가 끝나기 전에는 파란색을 돌리지 않는다", () => {
    const pixels = createStudioKonvaPixels(8, 4);
    const tinted = [...MAIN.map((channel) => channel + (255 - channel) * (17 / 255)), 255];
    pixels.render(<StudioLayerColorGroup color={BLUE} composite="source-over"><Rect width={4} height={4} fill="#111111" /></StudioLayerColorGroup>);
    const first = showStudioLayersInOwnColor();
    const second = showStudioLayersInOwnColor();
    first();
    near(pixels.pixel(2, 2), [17, 17, 17, 255]);
    near(captured(pixels, 2, 2), [17, 17, 17, 255]);
    near(pixels.pixel(2, 2), [17, 17, 17, 255]);
    second();
    near(pixels.pixel(2, 2), tinted);
  });

  it("원고를 그림으로 뜨는 동안에는 원래 색이 나가고, 끝나면 화면의 색이 돌아온다", () => {
    const pixels = createStudioKonvaPixels(8, 4);
    pixels.render(<StudioLayerColorGroup color={BLUE} composite="source-over"><Rect width={4} height={4} fill="#111111" /></StudioLayerColorGroup>);
    near(captured(pixels, 2, 2), [17, 17, 17, 255]);
    near(pixels.pixel(2, 2), [...MAIN.map((channel) => channel + (255 - channel) * (17 / 255)), 255]);
  });
});
