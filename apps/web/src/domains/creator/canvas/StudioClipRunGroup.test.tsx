import { Group, Rect, Shape } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { StudioClipRunGroup } from "./StudioClipRunGroup";

import type { StudioClipRun } from "../layer/studio-clip-runs";
import type { DrawEl, El, ImageEl } from "../studio-element-model";

type Rgb = readonly [number, number, number];
interface Layer { readonly color: Rgb; readonly alpha: number; readonly mode?: string }

const PAGE: Rgb = [210, 180, 90];
const css = ([red, green, blue]: Rgb) => `rgb(${red},${green},${blue})`;

/** W3C 합성 명세의 채널별 식. `backdrop`과 `source`는 0~1이다. */
const BLEND: Readonly<Record<string, (backdrop: number, source: number) => number>> = {
  "source-over": (_backdrop, source) => source,
  multiply: (backdrop, source) => backdrop * source,
  screen: (backdrop, source) => backdrop + source - backdrop * source,
  overlay: (backdrop, source) => (backdrop <= 0.5 ? 2 * backdrop * source : 1 - 2 * (1 - backdrop) * (1 - source)),
  "color-dodge": (backdrop, source) => (backdrop === 0 ? 0 : source >= 1 ? 1 : Math.min(1, backdrop / (1 - source))),
  difference: (backdrop, source) => Math.abs(backdrop - source),
};

/** 불투명한 바탕에 한 장을 섞는다. `lighter`는 색을 그대로 더한다. */
const mix = (backdrop: Rgb, { color, alpha, mode = "source-over" }: Layer): Rgb =>
  backdrop.map((value, channel) => {
    const [below, above] = [value / 255, (color[channel] ?? 0) / 255];
    const mixed = mode === "lighter" ? Math.min(1, below + alpha * above) : below + alpha * ((BLEND[mode] ?? BLEND["source-over"]!)(below, above) - below);
    return mixed * 255;
  }) as unknown as Rgb;

/** 클립 스튜디오의 묶음: 기준의 색 위에서 섞고, 기준의 투명도와 합성 모드로 바탕에 얹는다. */
const expected = (base: Layer, clipped: readonly Layer[]): Rgb => mix(PAGE, { ...base, color: clipped.reduce<Rgb>(mix, base.color) });

const image = (id: string, { alpha, mode }: Layer, x: number): ImageEl =>
  ({ id, type: "image", src: "", x, y: 1, width: 5, height: 3, rotation: 0, opacity: alpha, ...(mode ? { blendMode: mode } : {}) }) as ImageEl;
const runOf = (base: El, ...clipped: readonly El[]): StudioClipRun => ({
  kind: "clip-run", id: "run",
  base: { kind: "content", id: base.id, element: base, index: 0 },
  clipped: clipped.map((element, index) => ({ kind: "content" as const, id: element.id, element, index: index + 1 })),
});

/** 기준은 x 2~7, 클리핑된 요소는 x 4~9에 놓는다. */
function drawRun(base: Layer, clipped: readonly Layer[]) {
  const pixels = createStudioKonvaPixels(12, 6);
  const show = (layers: readonly Layer[]) => {
    const colors = new Map([base, ...layers].map(({ color }, index) => [index === 0 ? "base" : `clip-${index}`, css(color)]));
    pixels.render(
      <>
        <Rect width={12} height={6} fill={css(PAGE)} />
        <StudioClipRunGroup
          run={runOf(image("base", base, 2), ...layers.map((layer, index) => image(`clip-${index + 1}`, layer, 4)))}
          composite={base.mode ?? "source-over"}
          renderElement={(element, _index, composite) => {
            const { x, y, width, height, opacity, blendMode } = element as ImageEl;
            return <Rect key={element.id} id={element.id} {...{ x, y, width, height, opacity }} fill={colors.get(element.id)}
              globalCompositeOperation={(composite ?? blendMode ?? "source-over") as GlobalCompositeOperation} />;
          }}
        />
      </>,
    );
  };
  show(clipped);
  return { pixels, show };
}

const near = (actual: readonly number[], wanted: Rgb) => {
  wanted.forEach((value, channel) => { expect(Math.abs((actual[channel] ?? 0) - value), `${actual.join(",")} ≠ ${wanted.map(Math.round).join(",")}`).toBeLessThanOrEqual(2); });
  expect(actual[3]).toBe(255);
};

const RED: Rgb = [230, 40, 20];
const BLUE: Rgb = [30, 90, 240];
const GRAY: Rgb = [150, 140, 130];

describe("StudioClipRunGroup", () => {
  it.each([
    { name: "일반 하나", clipped: [{ color: BLUE, alpha: 1 }] },
    { name: "반투명한 일반 둘", clipped: [{ color: BLUE, alpha: 0.6 }, { color: GRAY, alpha: 0.5 }] },
    { name: "곱하기", clipped: [{ color: GRAY, alpha: 0.8, mode: "multiply" }] },
    { name: "일반 위에 스크린", clipped: [{ color: BLUE, alpha: 0.5 }, { color: GRAY, alpha: 0.7, mode: "screen" }] },
    { name: "오버레이 위에 일반", clipped: [{ color: BLUE, alpha: 1, mode: "overlay" }, { color: GRAY, alpha: 0.3 }] },
    { name: "컬러 닷지", clipped: [{ color: GRAY, alpha: 0.4, mode: "color-dodge" }] },
    { name: "차이", clipped: [{ color: BLUE, alpha: 0.9, mode: "difference" }] },
    { name: "더하기", clipped: [{ color: GRAY, alpha: 0.5, mode: "lighter" }] },
  ])("$name 묶음은 기준의 색만 바꾸고 기준의 투명도와 합성 모드로 얹힌다", ({ clipped }) => {
    for (const base of [{ color: RED, alpha: 1 }, { color: RED, alpha: 0.5 }, { color: RED, alpha: 0.2 }, { color: RED, alpha: 0.7, mode: "multiply" }]) {
      const { pixels } = drawRun(base, clipped);
      near(pixels.pixel(5, 2), expected(base, clipped));
      near(pixels.pixel(3, 2), expected(base, []));
      // 클리핑된 요소가 기준 밖으로 나간 자리에는 아무것도 남지 않는다.
      near(pixels.pixel(8, 2), PAGE);
      near(pixels.exportedPixel(5, 2, 2), expected(base, clipped));
      near(pixels.exportedPixel(8, 2, 2), PAGE);
    }
  });

  it("클리핑된 요소의 합성 모드를 바꿔도 그 요소를 새로 만들지 않는다", () => {
    const base = { color: RED, alpha: 0.5 };
    const { pixels, show } = drawRun(base, [{ color: GRAY, alpha: 1 }]);
    const before = pixels.layer.findOne("#clip-1");
    show([{ color: GRAY, alpha: 1, mode: "multiply" }]);
    expect(before).toBeDefined();
    expect(pixels.layer.findOne("#clip-1")).toBe(before);
    near(pixels.pixel(5, 2), expected(base, [{ color: GRAY, alpha: 1, mode: "multiply" }]));
  });

  it("기준만 합성 모드를 떼고 그린다. 기준의 합성 모드는 완성한 한 장에 한 번 건다", () => {
    const asked: (readonly [string, string | undefined])[] = [];
    createStudioKonvaPixels(4, 4).render(
      <StudioClipRunGroup run={runOf(image("base", { color: RED, alpha: 1, mode: "multiply" }, 0), image("clip", { color: BLUE, alpha: 1, mode: "screen" }, 0))}
        composite="multiply" renderElement={({ id }, _index, composite) => { asked.push([id, composite]); return null; }} />,
    );
    expect(asked).toEqual([["base", "source-over"], ["clip", undefined]]);
  });
});

describe("크기를 모르는 획이 든 묶음", () => {
  const draw = (id: string, points: number[]): DrawEl =>
    ({ id, type: "draw", kind: "freehand", points, stroke: "#000", strokeWidth: 2, opacity: 1 }) as unknown as DrawEl;
  /** 실제 붓처럼 캔버스에 직접 칠하는 획. 점마다 2픽셀 네모를 찍는다. */
  const stroke = (element: DrawEl, color: Rgb) => (
    <Group key={element.id} studioElementId={element.id} name={element.id}>
      <Shape sceneFunc={(context) => {
        context.setAttr("fillStyle", css(color));
        for (let i = 0; i < element.points.length; i += 2) context.fillRect(element.points[i]! - 1, element.points[i + 1]! - 1, 2, 2);
      }} />
    </Group>
  );
  const drawStrokes = (strokes: readonly [base: DrawEl, clipped: DrawEl], drafted = new Map<string, number[]>()) => {
    const pixels = createStudioKonvaPixels(600, 20);
    const [pointsDraft = null] = [...drafted].map(([elId, points]) => ({ elId, points }));
    pixels.render(
      <StudioClipRunGroup run={runOf(...strokes)} composite="source-over" pointsDraft={pointsDraft}
        renderElement={(element) => stroke({ ...(element as DrawEl), points: drafted.get(element.id) ?? (element as DrawEl).points },
          element.id === "base" ? RED : BLUE)} />,
    );
    return pixels;
  };
  const AT_LEFT = [draw("base", [10, 10]), draw("clip", [10, 10])] as const;

  it("획이 칠한 자리를 모두 담는다", () => {
    expect(drawStrokes(AT_LEFT).pixel(10, 10)).toEqual([...BLUE, 255]);
  });

  it("끄는 동안 칠할 자리가 획을 따라간다", () => {
    const pixels = drawStrokes(AT_LEFT);
    pixels.pixel(10, 10);
    for (const name of ["base", "clip"]) pixels.layer.findOne(`.${name}`)?.position({ x: 500, y: 0 });
    expect(pixels.pixel(510, 10)).toEqual([...BLUE, 255]);
    expect(pixels.pixel(10, 10)).toEqual([0, 0, 0, 0]);
  });

  it("점을 고치는 동안에는 고치는 점까지 담는다", () => {
    // 기준은 왼쪽에 있던 점을 오른쪽 끝으로 끄는 중이다. 클리핑된 획은 왼쪽에 남아 가려진다.
    const pixels = drawStrokes(AT_LEFT, new Map([["base", [550, 10]]]));
    expect(pixels.pixel(550, 10)).toEqual([...RED, 255]);
    expect(pixels.pixel(10, 10)).toEqual([0, 0, 0, 0]);
  });
});
