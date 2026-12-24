/** 섞을 획이 어느 도구에서도, 내보낸 그림에서도 보이는지 본다. */
import { Group, Rect, Shape } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { StudioDrawElementNode } from "../brush/StudioDrawElementNode";
import { prepareStudioRasterCapture } from "../render/studio-raster-presentation-cache";
import { BlendIsolationGroup } from "./BlendIsolationGroup";

import type { DrawEl } from "../studio-element-model";
import type { ReactNode } from "react";

const [WIDTH, HEIGHT] = [40, 16];
/** 펜으로 그은 획. 붓은 캔버스에 직접 그려 제 크기를 알리지 않는다. */
const STROKE: DrawEl = {
  id: "stroke", type: "draw", kind: "freehand", mode: "pen", brush: "pen", points: [6, 8, 20, 8, 34, 8], pressures: [0.5, 0.5, 0.5],
  pressureModel: "linear-residual-path-v3", sampleSpacing: 0, stroke: "#c8783c", strokeWidth: 8, opacity: 1,
};
/** 선택 도구에서 획에 붙는, 클릭만 받고 아무것도 그리지 않는 모양. */
const CLICK_TARGET = <Shape sceneFunc={() => undefined} hitFunc={() => undefined} stroke="#000" strokeWidth={16} listening />;

/** 왼쪽 절반은 밑그림, 오른쪽 절반은 빈 페이지인 레이어에 `children`을 곱하기로 얹는다. */
function multiplied(children: ReactNode) {
  const pixels = createStudioKonvaPixels(WIDTH, HEIGHT);
  pixels.render(<><Rect width={WIDTH / 2} height={HEIGHT} fill="#5a8cc8" /><BlendIsolationGroup cacheKey="stroke" composite="multiply">{children}</BlendIsolationGroup></>);
  return pixels;
}
const drawn = <StudioDrawElementNode el={STROKE} />;

describe("한 장으로 모아 섞는 묶음", () => {
  it("선택 도구에서 클릭을 받을 모양이 붙어도 획이 사라지지 않는다", () => {
    const [withPen, withSelect] = [multiplied(drawn), multiplied(<Group>{drawn}{CLICK_TARGET}</Group>)];
    for (const x of [10, 30]) expect(withSelect.pixel(x, 8), `${x}`).toEqual(withPen.pixel(x, 8));
    expect(withSelect.pixel(30, 8)[3]).toBe(255);
  });

  it("그대로 내보낸 그림에도 획이 있다", () => {
    const [withPen, withSelect] = [multiplied(drawn), multiplied(<Group>{drawn}{CLICK_TARGET}</Group>)];
    const restore = prepareStudioRasterCapture(withSelect.stage, 2);
    for (const x of [10, 30]) expect(withSelect.exportedPixel(x, 8, 2), `${x}`).toEqual(withPen.exportedPixel(x, 8, 2));
    expect(withSelect.exportedPixel(30, 8, 2)[3]).toBe(255);
    restore();
  });

  it("크기를 아는 것은 클릭을 받을 모양이 붙어도 한 장으로 모아 한 번만 섞는다", () => {
    const sheet = <><Rect x={4} width={32} height={HEIGHT} fill="#c8783c" /><Rect x={4} width={32} height={HEIGHT} fill="#c8783c" />{CLICK_TARGET}</>;
    const pixels = multiplied(sheet);
    expect(pixels.pixel(30, 8)).toEqual([200, 120, 60, 255]);
    const [red, green, blue] = pixels.pixel(10, 8);
    [[red, 90 * 200], [green, 140 * 120], [blue, 200 * 60]].forEach(([value = 0, product = 0]) => expect(Math.abs(value - product / 255)).toBeLessThan(2));
  });
});
