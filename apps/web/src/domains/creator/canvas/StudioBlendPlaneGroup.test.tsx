import { Rect, Shape } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it } from "vitest";

import { createStudioKonvaPixels, type StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";
import { EXTENDED_BLEND_MODES, blendExtended, blendExtendedRgb, isStudioExtendedLayerBlendModeId, type StudioExtendedLayerBlendModeId } from "../studio-extended-blend";
import { isStudioBlendPlaneMode } from "./studio-blend-planes";
import { StudioBlendPlaneGroup } from "./StudioBlendPlaneGroup";

const MODES = EXTENDED_BLEND_MODES.map(({ id }) => id).filter(isStudioExtendedLayerBlendModeId);

/** `size`×`size` 화소의 색. */
type Picture = readonly StudioPixel[];
const picture = (size: number, color: (x: number, y: number) => StudioPixel): Picture =>
  Array.from({ length: size * size }, (_, index) => color(index % size, Math.floor(index / size)));

/** 그림을 (x, y)부터 한 화소씩 칠한다. */
function Cells({ size, colors, x = 0, y = 0 }: { readonly size: number; readonly colors: Picture; readonly x?: number; readonly y?: number }) {
  return (
    <Shape x={x} y={y} width={size} height={size} sceneFunc={({ _context: paint }) => colors.forEach(([red, green, blue, alpha], index) => {
      paint.fillStyle = `rgba(${red},${green},${blue},${alpha / 255})`;
      paint.fillRect(index % size, Math.floor(index / size), 1, 1);
    })} />
  );
}

/** 화면에 그린 색과 병합 엔진(`blendExtended`)이 섞은 색의 화소별 차이. 색은 알파를 곱해 견주고, 가장 크게 다른 채널을 적는다. */
function differences(size: number, mode: StudioExtendedLayerBlendModeId, under: Picture, over: Picture): readonly number[] {
  const pixels = createStudioKonvaPixels(size, size);
  pixels.render(<><Cells size={size} colors={under} /><StudioBlendPlaneGroup mode={mode}><Cells size={size} colors={over} /></StudioBlendPlaneGroup></>);
  pixels.layer.draw();
  const drawn = pixels.layer.getNativeCanvasElement().getContext("2d")?.getImageData(0, 0, size, size).data ?? [];
  const image = (colors: Picture) => ({ width: size, height: size, data: Uint8ClampedArray.from(colors.flat()) });
  const merged = blendExtended(image(under), image(over), mode, 1).data;
  const value = (data: ArrayLike<number>, index: number, channel: number) => ((data[index * 4 + channel] ?? 0) * (channel < 3 ? (data[index * 4 + 3] ?? 0) / 255 : 1));
  return under.map((_, index) => Math.max(...[0, 1, 2, 3].map((channel) => Math.abs(value(drawn, index, channel) - value(merged, index, channel)))));
}

/** 언제 돌려도 같은 0~255의 난수. */
function randomBytes(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return (state >> 15) & 255;
  };
}

describe("StudioBlendPlaneGroup", () => {
  it("캔버스에 없는 합성 모드를 모두 그린다. 마커는 병합할 때만 쓴다", () => {
    expect(MODES).toEqual(["linear-dodge", "linear-burn", "vivid-light", "linear-light", "pin-light", "hard-mix", "darker-color", "lighter-color", "subtract", "divide"]);
    expect(MODES.filter(isStudioBlendPlaneMode)).toEqual(MODES);
    expect(["marker", "source-over", "multiply", "lighter", "toString"].filter(isStudioBlendPlaneMode)).toEqual([]);
  });

  it.each(MODES)("%s: 불투명한 두 색은 밝기의 모든 쌍에서 병합한 색과 같다", (mode) => {
    const found = differences(256, mode, picture(256, (x) => [x, x, x, 255]), picture(256, (_x, y) => [y, y, y, 255]));
    expect(Math.max(...found)).toBeLessThanOrEqual(1);
  });

  it.each(MODES)("%s: 채널이 저마다 다른 색도 병합한 색과 같다", (mode) => {
    const byte = randomBytes(7);
    const color = (): StudioPixel => [byte(), byte(), byte(), 255];
    const found = differences(64, mode, picture(64, color), picture(64, color));
    // 어두운·밝은 색상은 밝기가 딱 절반에 걸린 화소에서 반올림이 갈릴 수 있다.
    expect(found.filter((difference) => difference > 1).length).toBeLessThanOrEqual(mode.endsWith("-color") ? 2 : 0);
  });

  it.each(MODES)("%s: 바탕과 레이어가 반투명하거나 비어 있어도 병합한 색과 같다", (mode) => {
    const byte = randomBytes(11);
    // 넷에 하나는 불투명하고, 넷에 하나는 비어 있다.
    const alpha = () => [255, 0, byte(), byte()][byte() & 3] ?? 0;
    const color = (): StudioPixel => [byte(), byte(), byte(), alpha()];
    const found = differences(64, mode, picture(64, color), picture(64, color));
    // 캔버스는 색에 알파를 곱해 8비트로 쥔다. 옅은 색일수록 원래 색이 어긋나고, 식의 문턱에 걸리면 결과가 뒤집힌다.
    expect(found.reduce((sum, difference) => sum + difference, 0) / found.length).toBeLessThan(1);
    expect(found.filter((difference) => difference > 4).length / found.length).toBeLessThan(0.015);
  });

  it("바탕이 바뀌면 다시 섞고, 크게 내보내거나 옮겨 그려도 같은 색이다", () => {
    const pixels = createStudioKonvaPixels(40, 10);
    const show = (backdrop: string) => pixels.render(
      <>
        <Rect x={4} y={2} width={20} height={6} fill={backdrop} />
        <StudioBlendPlaneGroup mode="linear-burn"><Rect x={12} y={0} width={20} height={6} fill="rgb(200,150,100)" /></StudioBlendPlaneGroup>
      </>,
    );
    show("rgb(180,180,180)");
    expect(pixels.pixel(16, 4)).toEqual([125, 75, 25, 255]);
    expect(pixels.pixel(6, 4)).toEqual([180, 180, 180, 255]);
    // 바탕이 없는 곳에서는 레이어의 색 그대로다.
    expect(pixels.pixel(16, 1)).toEqual([200, 150, 100, 255]);
    expect(pixels.pixel(28, 4)).toEqual([200, 150, 100, 255]);
    expect(pixels.pixel(16, 9)).toEqual([0, 0, 0, 0]);
    expect(pixels.exportedPixel(16, 4, 3)).toEqual([125, 75, 25, 255]);

    show("rgb(255,100,220)");
    expect(pixels.pixel(16, 4)).toEqual([200, 0, 65, 255]);

    pixels.layer.setAttrs({ x: -10, scaleX: 1.5, scaleY: 1.5 });
    expect(pixels.pixel(14, 6)).toEqual([200, 0, 65, 255]);
    expect(pixels.pixel(32, 6)).toEqual([200, 150, 100, 255]);
  });

  it("레이어가 어디에 놓여 있든 바탕의 같은 자리와 섞는다", () => {
    const byte = randomBytes(3);
    const color = (): StudioPixel => [byte(), byte(), byte(), 255];
    const [under, over] = [picture(16, color), picture(6, color)];
    const pixels = createStudioKonvaPixels(16, 16);
    pixels.render(<><Cells size={16} colors={under} /><StudioBlendPlaneGroup mode="linear-burn"><Cells size={6} colors={over} x={7} y={4} /></StudioBlendPlaneGroup></>);
    const wanted = under.map(([red, green, blue], index) => {
      const [column, row] = [(index % 16) - 7, Math.floor(index / 16) - 4];
      const top = column >= 0 && column < 6 && row >= 0 && row < 6 ? over[row * 6 + column] : undefined;
      return top === undefined ? [red, green, blue, 255] : [...blendExtendedRgb("linear-burn", [red, green, blue], [top[0], top[1], top[2]]).map(Math.round), 255];
    });
    expect(under.map((_, index) => pixels.pixel(index % 16, Math.floor(index / 16)))).toEqual(wanted);
  });

  it("그룹만 떼어 그리면 바탕이 없으므로 섞지 않은 레이어의 그림이다", () => {
    const pixels = createStudioKonvaPixels(8, 8);
    pixels.render(
      <>
        <Rect width={8} height={8} fill="rgb(180,180,180)" />
        <StudioBlendPlaneGroup mode="linear-burn"><Rect id="paint" width={8} height={8} fill="rgb(200,150,100)" /></StudioBlendPlaneGroup>
      </>,
    );
    expect(pixels.pixel(4, 4)).toEqual([125, 75, 25, 255]);
    const alone = pixels.layer.findOne("#paint")?.getParent()?.toCanvas({ width: 8, height: 8 }).getContext("2d")?.getImageData(4, 4, 1, 1).data;
    expect([...(alone ?? [])]).toEqual([200, 150, 100, 255]);
  });

  it("레이어의 불투명도와 모양 안에서만 섞는다", () => {
    const pixels = createStudioKonvaPixels(20, 10);
    pixels.render(
      <>
        <Rect width={20} height={10} fill="rgb(100,100,100)" />
        <StudioBlendPlaneGroup mode="linear-dodge"><Rect x={2} y={2} width={6} height={6} fill="rgb(200,80,0)" opacity={0.5} /></StudioBlendPlaneGroup>
      </>,
    );
    const [red, green, blue, alpha] = pixels.pixel(5, 5);
    // 더한 색(255, 180, 100)과 바탕(100)을 반씩 섞는다. 색에 알파를 먼저 곱하는 `lighter`라면 붉은색이 200이다.
    expect(Math.abs(red - 177.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(green - 140)).toBeLessThanOrEqual(1);
    expect([blue, alpha]).toEqual([100, 255]);
    expect(pixels.pixel(10, 5)).toEqual([100, 100, 100, 255]);
  });
});
