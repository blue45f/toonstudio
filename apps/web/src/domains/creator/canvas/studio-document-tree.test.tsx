import { Group, Rect, Shape } from "react-konva/lib/ReactKonvaCore";
import { describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels, type StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";
import { buildStudioLiveAdjustmentRenderTree, createStudioLiveAdjustment, studioElementComposite } from "../live/live-adjustment";
import { renderStudioDocumentTree } from "./studio-document-tree";

import type { LayerGroup } from "../layer/layers";
import type { DrawEl, El, ImageEl } from "../studio-element-model";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";
import type { ReactElement, ReactNode } from "react";

// 조정 레이어는 쓸 때 불러온다. 시험에서는 불러오기를 기다리지 않도록 바로 그린다.
vi.mock("./StudioAdjustmentElLazyBoundary", async () => ({
  StudioAdjustmentElLazyBoundary: (await import("./StudioAdjustmentElGroup")).StudioAdjustmentElGroup,
}));

type Rgb = readonly [red: number, green: number, blue: number];
interface Layer { readonly color: Rgb; readonly alpha: number; readonly mode?: string }

const [WIDTH, HEIGHT] = [24, 6];
const PAGE: Rgb = [210, 180, 90];
const RED: Rgb = [230, 40, 20];
const BLUE: Rgb = [30, 90, 240];
const GRAY: Rgb = [150, 140, 130];
const WHITE: Rgb = [255, 255, 255];
const CLEAR: Layer = { color: [0, 0, 0], alpha: 0 };
const css = ([red, green, blue]: Rgb) => `rgb(${red},${green},${blue})`;

/** W3C 합성 명세와, 캔버스에 없는 모드의 채널별 식. `backdrop`과 `source`는 0~1이다. */
const BLEND: Readonly<Record<string, (backdrop: number, source: number) => number>> = {
  "source-over": (_backdrop, source) => source,
  multiply: (backdrop, source) => backdrop * source,
  screen: (backdrop, source) => backdrop + source - backdrop * source,
  overlay: (backdrop, source) => (backdrop <= 0.5 ? 2 * backdrop * source : 1 - 2 * (1 - backdrop) * (1 - source)),
  "color-dodge": (backdrop, source) => (backdrop === 0 ? 0 : source >= 1 ? 1 : Math.min(1, backdrop / (1 - source))),
  difference: (backdrop, source) => Math.abs(backdrop - source),
  "linear-dodge": (backdrop, source) => Math.min(1, backdrop + source),
  "linear-burn": (backdrop, source) => Math.max(0, backdrop + source - 1),
  subtract: (backdrop, source) => Math.max(0, backdrop - source),
};
const channels = (value: (channel: number) => number): Rgb => [value(0), value(1), value(2)];

/** 바탕 한 장에 그림 한 장을 섞는다. 바탕이 투명한 만큼은 섞이지 않은 색이 그대로 놓인다. `lighter`는 색을 그대로 더한다. */
function mix(below: Layer, { color, alpha, mode = "source-over" }: Layer): Layer {
  const covered = mode === "lighter" ? Math.min(1, alpha + below.alpha) : alpha + below.alpha * (1 - alpha);
  if (covered === 0) return CLEAR;
  const blend = BLEND[mode] ?? BLEND["source-over"]!;
  return {
    alpha: covered,
    color: channels((channel) => {
      const [backdrop, source] = [(below.color[channel] ?? 0) / 255, (color[channel] ?? 0) / 255];
      if (mode === "lighter") return Math.min(1, (backdrop * below.alpha + source * alpha) / covered) * 255;
      const laid = alpha * (1 - below.alpha) * source + alpha * below.alpha * blend(backdrop, source) + (1 - alpha) * below.alpha * backdrop;
      return (laid / covered) * 255;
    }),
  };
}
const stack = (...layers: readonly Layer[]): Layer => layers.reduce(mix, CLEAR);
/** 클리핑된 것은 기준의 색만 바꾼다. 기준이 반투명해도 불투명한 색 위에서 섞는다. */
const clipOnto = (base: Layer, ...clipped: readonly Layer[]): Layer => ({ ...base, color: stack({ ...base, alpha: 1, mode: "source-over" }, ...clipped).color });
const onPage = (...layers: readonly Layer[]): Rgb => stack({ color: PAGE, alpha: 1 }, ...layers).color;

/** 요소의 색. 문서 모델에는 없는 시험의 것이라 이름으로 찾는다. */
const colors = new Map<string, Rgb>();
const image = (id: string, { color, alpha, mode }: Layer, x: number, width: number, extra: Partial<ImageEl> = {}): ImageEl => {
  colors.set(id, color);
  return { id, type: "image", src: "", x, y: 1, width, height: 3, rotation: 0, opacity: alpha, ...(mode ? { blendMode: mode } : {}), ...extra } as ImageEl;
};
const clippedImage = (id: string, layer: Layer, x: number, width: number, extra: Partial<ImageEl> = {}) => image(id, layer, x, width, { clipBelow: true, ...extra });
/** 기준에 클리핑한 지우개 획. 왼쪽 끝부터 `right`까지 지운다. 지우개는 묶음에 들지 못하므로 그 위에서 묶음이 끊긴다. */
const erasing = (right: number): El =>
  ({ id: "eraser", type: "draw", kind: "freehand", mode: "eraser", points: [0, 2, right, 2], strokeWidth: 4, x: 0, y: 1, width: right, height: 3, clipBelow: true }) as unknown as El;
const sheet = (id: string, ...compositePath: readonly StudioCompositeFolder[]): LayerGroup => ({ id, name: id, compositePath });

const renderRect = (element: El, _index: number, { compositeOverride }: { readonly compositeOverride?: string | undefined }): ReactNode => {
  const { id, x, y, width, height, opacity } = element as ImageEl;
  return <Rect key={id} id={id} studioElementId={id} {...{ x, y, width, height, opacity }} fill={css(colors.get(id) ?? [0, 0, 0])}
    globalCompositeOperation={(compositeOverride ?? studioElementComposite(element)) as GlobalCompositeOperation} />;
};

type Host = Parameters<typeof renderStudioDocumentTree>[1];
/** 종이 위에 페이지를 그린다. `show`로 다시 그리면 같은 무대에서 바뀐다. */
function drawPage(elements: readonly El[], groups: readonly LayerGroup[] = [], host: Partial<Host> = {}, size: readonly [number, number] = [WIDTH, HEIGHT]) {
  const pixels = createStudioKonvaPixels(...size);
  const show = (shown: readonly El[], shownGroups: readonly LayerGroup[] = groups) => pixels.render(
    <>
      <Rect width={size[0]} height={size[1]} fill={css(PAGE)} />
      {renderStudioDocumentTree(buildStudioLiveAdjustmentRenderTree(shown, (element) => element.hidden !== true, { groups: shownGroups }), {
        renderElement: renderRect, isDrawn: () => true, underlay: null, pointsDraft: null, contextRevision: "", pixelRatio: 1,
        page: { width: size[0], height: size[1] }, ...host,
      })}
    </>,
  );
  show(elements);
  return { ...pixels, show };
}

const near = (actual: StudioPixel, wanted: Rgb, tolerance = 2) => {
  wanted.forEach((value, channel) => {
    expect(Math.abs((actual[channel] ?? 0) - value), `${actual.join(",")} ≠ ${wanted.map(Math.round).join(",")}`).toBeLessThanOrEqual(tolerance);
  });
  expect(actual[3]).toBe(255);
};

describe("클리핑 묶음", () => {
  it.each([
    { name: "일반 하나", clipped: [{ color: BLUE, alpha: 1 }] },
    { name: "반투명한 일반 둘", clipped: [{ color: BLUE, alpha: 0.6 }, { color: GRAY, alpha: 0.5 }] },
    { name: "곱하기", clipped: [{ color: GRAY, alpha: 0.8, mode: "multiply" }] },
    { name: "일반 위에 스크린", clipped: [{ color: BLUE, alpha: 0.5 }, { color: GRAY, alpha: 0.7, mode: "screen" }] },
    { name: "오버레이 위에 일반", clipped: [{ color: BLUE, alpha: 1, mode: "overlay" }, { color: GRAY, alpha: 0.3 }] },
    { name: "컬러 닷지", clipped: [{ color: GRAY, alpha: 0.4, mode: "color-dodge" }] },
    { name: "차이", clipped: [{ color: BLUE, alpha: 0.9, mode: "difference" }] },
    { name: "더하기", clipped: [{ color: GRAY, alpha: 0.5, mode: "lighter" }] },
    { name: "선형 번 위에 일반", clipped: [{ color: GRAY, alpha: 0.7, mode: "linear-burn" }, { color: BLUE, alpha: 0.4 }] },
    { name: "일반 위에 빼기", clipped: [{ color: BLUE, alpha: 0.6 }, { color: GRAY, alpha: 0.8, mode: "subtract" }] },
  ])("$name 묶음은 기준의 색만 바꾸고 기준의 투명도와 합성 모드로 얹힌다", ({ clipped }) => {
    for (const base of [{ color: RED, alpha: 1 }, { color: RED, alpha: 0.5 }, { color: RED, alpha: 0.2 }, { color: RED, alpha: 0.7, mode: "multiply" }, { color: RED, alpha: 0.7, mode: "subtract" }]) {
      const page = drawPage([image("base", base, 2, 5), ...clipped.map((layer, index) => clippedImage(`clip-${index}`, layer, 4, 5))]);
      near(page.pixel(5, 2), onPage(clipOnto(base, ...clipped)));
      near(page.pixel(3, 2), onPage(base));
      // 클리핑된 요소가 기준 밖으로 나간 자리에는 아무것도 남지 않는다.
      near(page.pixel(8, 2), PAGE);
      near(page.exportedPixel(5, 2, 2), onPage(clipOnto(base, ...clipped)));
      near(page.exportedPixel(8, 2, 2), PAGE);
    }
  });

  it("클리핑된 요소의 합성 모드를 바꿔도 그 요소를 새로 만들지 않는다", () => {
    const base: Layer = { color: RED, alpha: 0.5 };
    const page = drawPage([image("base", base, 2, 5), clippedImage("clip", { color: GRAY, alpha: 1 }, 4, 5)]);
    const before = page.layer.findOne("#clip");
    const multiplied: Layer = { color: GRAY, alpha: 1, mode: "multiply" };
    page.show([image("base", base, 2, 5), clippedImage("clip", multiplied, 4, 5)]);
    expect(before).toBeDefined();
    expect(page.layer.findOne("#clip")).toBe(before);
    near(page.pixel(5, 2), onPage(clipOnto(base, multiplied)));
  });

  it("지우개가 끼어 묶음에 들지 못한 요소는 기준의 모양으로 잘라 따로 얹는다", () => {
    const [base, late]: readonly Layer[] = [{ color: RED, alpha: 1 }, { color: GRAY, alpha: 1, mode: "multiply" }];
    const page = drawPage([image("base", base!, 2, 5), erasing(3), clippedImage("late", late!, 4, 5)]);
    near(page.pixel(5, 2), onPage(base!, late!));
    near(page.pixel(8, 2), PAGE);

    // 잘라 둔 그림은 기준이 달라지면 다시 만든다.
    page.show([image("base", base!, 2, 8), erasing(3), clippedImage("late", late!, 4, 5)]);
    near(page.pixel(8, 2), onPage(base!, late!));
    // 클리핑한 지우개는 기준 안에서만 지운다.
    expect(page.pixel(2, 2)[3]).toBe(0);
    near(page.pixel(1, 2), PAGE);
  });
});

describe("끊긴 묶음에서 남은 것", () => {
  const [base, first, second]: readonly Layer[] = [{ color: RED, alpha: 1 }, { color: BLUE, alpha: 0.6 }, { color: GRAY, alpha: 0.5 }];
  const elements = [image("base", base!, 2, 5), erasing(3), clippedImage("first", first!, 4, 5), clippedImage("second", second!, 5, 5)];

  it("불투명한 기준에서 기존의 개별 마스크 합성 결과를 지킨다", () => {
    const copies = vi.fn();
    const page = drawPage(elements, [], {
      renderElement: (element, index, options) => { if (options.asMask) copies(element.id); return renderRect(element, index, options); },
    });
    near(page.pixel(4, 2), onPage(base!, first!));
    near(page.pixel(5, 2), onPage(base!, first!, second!));
    near(page.pixel(8, 2), PAGE);
    near(page.exportedPixel(5, 2, 2), onPage(base!, first!, second!));
    // 지우개와 남은 두 요소를 각각 기준의 모양으로 자른다. 모양은 같으므로 사본 셋 대신 하나를 함께 쓴다.
    expect(copies.mock.calls).toEqual([["base"]]);
  });

  it("같은 기준으로 자르는 것끼리만 사본을 함께 쓴다", () => {
    const copiesOf = (shown: readonly El[], groups: readonly LayerGroup[] = []) => {
      const copies = vi.fn();
      drawPage(shown, groups, {
        renderElement: (element, index, options) => { if (options.asMask) copies(element.id); return renderRect(element, index, options); },
      });
      return copies.mock.calls.flat();
    };
    const [bottom, cut, one, two] = elements;
    // 기준이 다르면 저마다의 사본이다.
    expect(copiesOf([bottom!, cut!, one!, two!, image("other", base!, 9, 5), { ...erasing(3), id: "cut" } as El, clippedImage("third", first!, 9, 5)])).toEqual(["base", "other"]);
    // 바탕과 직접 섞는 그룹에 담는 것은 다른 장에 그리므로 자기 사본으로 자른다. 그 앞뒤의 것은 그대로 함께 쓴다.
    expect(copiesOf([bottom!, cut!, one!, clippedImage("burn", { ...second!, mode: "linear-burn" }, 5, 5), two!])).toEqual(["base", "base"]);
    // 폴더 안에서도 같다.
    expect(copiesOf(elements.map((element) => ({ ...element, groupId: "sheet" }) as El), [sheet("sheet", { id: "sheet" })])).toEqual(["base"]);
  });

  it("둘째가 생기거나 사라져도 하나 남은 첫째를 새로 만들지 않는다", () => {
    // 보정에서 끊겨 남은 것이 하나뿐이다. 새로 만들면 큰 그림은 다시 풀 때까지 깜빡인다.
    const tone = { id: "tone", type: "adjustment", adjustment: "invert", parameters: {}, clipToBelow: true } as unknown as El;
    const alone = [image("base", base!, 2, 5), tone, clippedImage("first", first!, 4, 5)];
    const page = drawPage(alone);
    const before = page.layer.findOne("#first");
    expect(before).toBeDefined();
    page.show([...alone, clippedImage("second", second!, 5, 5)]);
    expect(page.layer.findOne("#first")).toBe(before);
    page.show(alone);
    expect(page.layer.findOne("#first")).toBe(before);
  });

  it("함께 자르는 것 사이에 끼거나 뒤에 놓인 것도 제 차례에 그린다", () => {
    const shown = [...elements.slice(0, 3), clippedImage("burn", { ...second!, mode: "linear-burn" }, 5, 5), elements[3]!, image("other", { color: WHITE, alpha: 1 }, 9, 5)];
    const page = drawPage(shown, [], {
      renderElement: (element, index, options) => renderRect(options.asMask ? { ...element, id: `${element.id} 사본` } as El : element, index, options),
    });
    // 사본은 처음 자를 것의 앞에 하나, 바탕과 직접 섞는 것에 하나 있다.
    expect(page.layer.find("Rect").map((node) => node.id()).filter(Boolean)).toEqual(["base", "base 사본", "eraser", "first", "base 사본", "burn", "second", "other"]);
    near(page.pixel(10, 2), WHITE);
  });

  it("남은 것이 늘거나 앞의 지우개를 되돌려도 나머지를 새로 만들지 않는다", () => {
    const [bottom, cut, one, two] = elements;
    const again = { ...erasing(3), id: "again" } as El;
    const page = drawPage([bottom!, cut!, one!, again, two!]);
    const before = page.layer.findOne("#second");
    expect(before).toBeDefined();
    page.show([bottom!, cut!, one!, again, two!, clippedImage("third", first!, 6, 5)]);
    expect(page.layer.findOne("#second")).toBe(before);
    page.show([bottom!, one!, again, two!, clippedImage("third", first!, 6, 5)]);
    expect(page.layer.findOne("#second")).toBe(before);
    near(page.pixel(5, 2), onPage(base!, first!, second!));
    near(page.pixel(6, 2), onPage(base!, first!, second!, first!));
  });

  it("끌어서 옮기는 동안에도 기준이 있는 자리의 모양으로 자른다", () => {
    const burnt: Layer = { ...second!, mode: "linear-burn" };
    const [below, eraser, one, two] = elements;
    // 바탕과 직접 섞는 것은 자기 사본으로 자른다. 사본끼리 따라가면, 늦게 끼운 것 뒤에 놓인 것이 한 번 그릴 만큼 늦게 온다.
    const page = drawPage([below!, eraser!, one!, clippedImage("burn", burnt, 5, 5), two!]);
    page.show([below!, eraser!, clippedImage("late", burnt, 6, 5), one!, clippedImage("burn", burnt, 5, 5), two!]);
    const drag = (by: number, ...ids: readonly string[]) => { for (const id of ids) page.layer.findOne(`#${id}`)!.move({ x: by, y: 0 }); };
    drag(-2, "first");
    near(page.pixel(3, 2), onPage(base!, first!));
    drag(2, "first");
    // 기준과 함께 끌면 잘린 그림도 온전히 따라온다. 사본이 제자리에 남으면 옛 자리의 모양으로 잘려 사라진다.
    drag(10, "base", "late", "first", "burn", "second");
    near(page.pixel(13, 2), onPage(base!));
    near(page.pixel(14, 2), onPage(base!, first!));
    near(page.pixel(15, 2), onPage(base!, first!, burnt, second!));
    near(page.pixel(16, 2), onPage(base!, burnt, first!, burnt, second!));
    near(page.pixel(18, 2), PAGE);
    // 끌기를 그만두면 사본도 돌아온다.
    drag(-10, "base", "late", "first", "burn", "second");
    near(page.pixel(5, 2), onPage(base!, first!, burnt, second!));
    near(page.pixel(15, 2), PAGE);
  });

  it.each([
    { alpha: 0.8, legacy: [134, 129, 144] },
    { alpha: 0.5, legacy: [137, 120, 138] },
    { alpha: 0.2, legacy: [172, 140, 113] },
  ] as const)("반투명 기준(alpha=$alpha)에서 기존 화면·출력 픽셀을 유지한다", ({ alpha, legacy }) => {
    const page = drawPage([image("base", { color: RED, alpha }, 2, 5), erasing(3),
      clippedImage("under", { color: BLUE, alpha: 1 }, 4, 5),
      clippedImage("top", { color: GRAY, alpha: 1 }, 4, 5)]);
    // 47c4ad27의 실제 Konva 렌더러에서 측정한 화면/2배 출력 RGBA. 새 마스크의 개별 합성을 보존한다.
    near(page.pixel(5, 2), legacy);
    near(page.exportedPixel(5, 2, 2), legacy);
    near(page.pixel(8, 2), PAGE);
  });

  it("반투명 기준에서 곱하기 다음의 일반 레이어도 기존 합성을 유지한다", () => {
    const page = drawPage([image("base", { color: RED, alpha: 0.5 }, 2, 5), erasing(3),
      clippedImage("shade", { color: GRAY, alpha: 0.6, mode: "multiply" }, 4, 5),
      clippedImage("under", { color: BLUE, alpha: 1 }, 4, 5),
      clippedImage("top", { color: WHITE, alpha: 0.7 }, 4, 5)]);
    near(page.pixel(5, 2), [162, 150, 183]);
    near(page.exportedPixel(5, 2, 2), [162, 150, 183]);
    near(page.pixel(8, 2), PAGE);
  });

  it("남은 폴더에서 지우는 획도 그 폴더의 그림만 지운다", () => {
    const groups = [sheet("line", { id: "scope", clipBelow: true })];
    const draft = <Rect x={5} y={1} width={1} height={3} fill="#000" globalCompositeOperation="destination-out" />;
    const page = drawPage([image("base", base!, 2, 5), erasing(3), clippedImage("first", { ...first!, alpha: 1 }, 4, 5), image("ink", { ...second!, alpha: 1 }, 4, 5, { groupId: "line" })], groups,
      { eraseDraft: { node: draft, folderId: "scope" } });
    near(page.pixel(5, 2), BLUE);
    near(page.pixel(6, 2), GRAY);
  });
});

describe("합성 폴더", () => {
  const inSheet = { groupId: "내용" };

  it("내용끼리 먼저 섞은 한 장을 폴더의 합성 모드와 불투명도로 얹는다", () => {
    const [lower, upper]: readonly Layer[] = [{ color: RED, alpha: 0.8 }, { color: GRAY, alpha: 0.6, mode: "multiply" }];
    for (const folder of [{ id: "sheet" }, { id: "sheet", opacity: 0.4 }, { id: "sheet", blendMode: "multiply" }, { id: "sheet", blendMode: "screen", opacity: 0.7 }]) {
      const page = drawPage([image("lower", lower!, 2, 5, inSheet), image("upper", upper!, 4, 5, inSheet)], [sheet("내용", folder)]);
      const laid = (content: Layer): Rgb => onPage({ ...content, alpha: content.alpha * (folder.opacity ?? 1), ...(folder.blendMode ? { mode: folder.blendMode } : {}) });
      near(page.pixel(3, 2), laid(stack(lower!)));
      near(page.pixel(5, 2), laid(stack(lower!, upper!)));
      // 아래에 내용이 없으면 곱할 바탕이 없어 제 색 그대로다. 종이와는 섞이지 않는다.
      near(page.pixel(8, 2), laid({ ...upper!, mode: "source-over" }));
      near(page.pixel(10, 2), PAGE);
      near(page.exportedPixel(5, 2, 2), laid(stack(lower!, upper!)));
    }
  });

  it("그룹에 폴더를 적지 않으면 요소를 하나씩 종이에 얹는다", () => {
    const [lower, upper]: readonly Layer[] = [{ color: RED, alpha: 0.8 }, { color: GRAY, alpha: 0.6, mode: "multiply" }];
    const page = drawPage([image("lower", lower!, 2, 5, inSheet), image("upper", upper!, 4, 5, inSheet)], [{ id: "내용", name: "내용" }]);
    near(page.pixel(5, 2), onPage(lower!, upper!));
    near(page.pixel(8, 2), onPage(upper!));
  });

  it("폴더를 기준으로 클리핑한 흰빛은 폴더의 색을 먼저 바꾸고, 그 한 장에 폴더의 곱하기가 걸린다", () => {
    const [lower, upper, flash]: readonly Layer[] = [{ color: GRAY, alpha: 1 }, { color: BLUE, alpha: 0.5, mode: "multiply" }, { color: WHITE, alpha: 0.9 }];
    const elements = [image("lower", lower!, 2, 8, inSheet), image("upper", upper!, 5, 5, inSheet), clippedImage("flash", flash!, 7, 7)];
    const page = drawPage(elements, [sheet("내용", { id: "sheet", blendMode: "multiply", opacity: 0.8 })]);
    const laid = (content: Layer, ...clipped: readonly Layer[]) => onPage({ ...clipOnto(content, ...clipped), alpha: content.alpha * 0.8, mode: "multiply" });
    near(page.pixel(3, 2), laid(lower!));
    near(page.pixel(6, 2), laid(stack(lower!, upper!)));
    near(page.pixel(8, 2), laid(stack(lower!, upper!), flash!));
    near(page.pixel(12, 2), PAGE);
    // 흰빛을 따로 곱했다면 종이보다 밝아질 수 없어, 섬광이 아무 일도 하지 않는다.
    expect(page.pixel(8, 2)[2]).toBeGreaterThan(page.pixel(6, 2)[2] + 5);
  });

  it("클리핑된 폴더는 합친 한 장이 기준의 색을 바꾼다", () => {
    const [base, lower, upper]: readonly Layer[] = [{ color: RED, alpha: 0.6 }, { color: BLUE, alpha: 0.7 }, { color: GRAY, alpha: 0.5, mode: "screen" }];
    const groups = [sheet("내용", { id: "sheet", clipBelow: true, blendMode: "multiply", opacity: 0.9 })];
    const page = drawPage([image("base", base!, 2, 6), image("lower", lower!, 4, 8, inSheet), image("upper", upper!, 4, 8, inSheet)], groups);
    const content = stack(lower!, upper!);
    near(page.pixel(3, 2), onPage(base!));
    near(page.pixel(6, 2), onPage(clipOnto(base!, { ...content, alpha: content.alpha * 0.9, mode: "multiply" })), 3);
    near(page.pixel(10, 2), PAGE);
  });

  it("겹친 폴더는 안쪽부터 합친다", () => {
    const [paint, shade, light]: readonly Layer[] = [{ color: RED, alpha: 1 }, { color: GRAY, alpha: 1 }, { color: BLUE, alpha: 0.5 }];
    const outer = { id: "outer", blendMode: "multiply", opacity: 0.5 };
    const groups = [sheet("바깥", outer), sheet("안쪽", outer, { id: "inner", blendMode: "screen", opacity: 0.6 })];
    const elements = [image("paint", paint!, 2, 8, { groupId: "바깥" }), image("shade", shade!, 4, 8, { groupId: "안쪽" }), image("light", light!, 4, 8, { groupId: "안쪽" })];
    const page = drawPage(elements, groups);
    const inner: Layer = { ...stack(shade!, light!), alpha: 0.6, mode: "screen" };
    near(page.pixel(3, 2), onPage({ ...paint!, alpha: 0.5, mode: "multiply" }));
    near(page.pixel(6, 2), onPage({ ...stack(paint!, inner), alpha: 0.5, mode: "multiply" }));
    near(page.pixel(11, 2), onPage({ ...stack({ ...inner, mode: "source-over" }), alpha: 0.6 * 0.5, mode: "multiply" }));
  });

  it("폴더의 설정을 바꾸면 요소를 새로 만들지 않고 다시 얹는다", () => {
    const paint: Layer = { color: RED, alpha: 1 };
    const elements = [image("paint", paint, 2, 5, inSheet)];
    const page = drawPage(elements, [sheet("내용", { id: "sheet" })]);
    const before = page.layer.findOne("#paint");
    page.show(elements, [sheet("내용", { id: "sheet", opacity: 0.3, blendMode: "multiply" })]);
    expect(before).toBeDefined();
    expect(page.layer.findOne("#paint")).toBe(before);
    near(page.pixel(3, 2), onPage({ ...paint, alpha: 0.3, mode: "multiply" }));
  });

  it("레이어를 하나씩 떼어 내보낼 때 폴더의 불투명도가 요소에 섞이지 않는다", () => {
    const page = drawPage([image("paint", { color: RED, alpha: 1 }, 2, 5, inSheet)], [sheet("내용", { id: "sheet", opacity: 0.3 })]);
    const [, , , alpha] = page.layer.findOne("#paint")?.toCanvas().getContext("2d")?.getImageData(2, 1, 1, 1).data ?? [];
    expect(alpha).toBe(255);
  });

  it("묶음에 들지 못한 것은 폴더를 합친 한 장의 모양으로 자른다", () => {
    const [lower, upper, late]: readonly Layer[] = [{ color: RED, alpha: 1 }, { color: BLUE, alpha: 1 }, { color: GRAY, alpha: 1, mode: "multiply" }];
    const elements = [image("lower", lower!, 2, 4, inSheet), image("upper", upper!, 5, 4, inSheet), erasing(3), clippedImage("late", late!, 3, 10)];
    const page = drawPage(elements, [sheet("내용", { id: "sheet", blendMode: "multiply" })]);
    const base = (layer: Layer): Layer => ({ ...layer, mode: "multiply" });
    near(page.pixel(4, 2), onPage(base(lower!), late!));
    near(page.pixel(7, 2), onPage(base(upper!), late!));
    near(page.pixel(11, 2), PAGE);

    // 폴더의 내용이 달라지면 자르는 모양도 달라진다.
    page.show([elements[0]!, image("upper", upper!, 8, 4, inSheet), ...elements.slice(2)]);
    near(page.pixel(11, 2), onPage(base(upper!), late!));
  });

  it("다른 요소에 잘리는 폴더가 묶음에 들지 못하면 폴더를 통째로 자른다", () => {
    const [base, lower, upper]: readonly Layer[] = [{ color: RED, alpha: 1 }, { color: BLUE, alpha: 1 }, { color: GRAY, alpha: 0.5, mode: "screen" }];
    const groups = [sheet("내용", { id: "sheet", clipBelow: true, blendMode: "multiply" })];
    const page = drawPage([image("base", base!, 2, 5), erasing(3), image("lower", lower!, 4, 6, inSheet), image("upper", upper!, 4, 6, inSheet)], groups);
    near(page.pixel(5, 2), onPage(base!, { ...stack(lower!, upper!), mode: "multiply" }));
    near(page.pixel(8, 2), PAGE);
  });
});

describe("지우는 중인 획", () => {
  const color = image("color", { color: BLUE, alpha: 1 }, 2, 10);
  const line = (id: string, extra: Partial<ImageEl> = {}) => image(id, { color: RED, alpha: 1 }, 2, 10, { groupId: "line", ...extra });
  const node = <Rect id="draft" x={6} y={1} width={3} height={3} fill="#000" globalCompositeOperation="destination-out" />;
  const layer = sheet("line", { id: "scope" });

  it("폴더 안에 놓여 그 레이어의 그림만 지우고, 아래 레이어는 그대로 보인다", () => {
    const page = drawPage([color, line("ink")], [layer], { eraseDraft: { node, folderId: "scope" } });
    near(page.pixel(7, 2), BLUE);
    near(page.pixel(3, 2), RED);
  });

  it("폴더를 정하지 않으면 맨 위에 놓여 아래 그림까지 지운다", () => {
    const page = drawPage([color, line("ink")], [layer], { eraseDraft: { node, folderId: undefined } });
    expect(page.pixel(7, 2)[3]).toBe(0);
    near(page.pixel(3, 2), RED);
  });

  it("그림이 없는 레이어를 지우는 동안에는 아무것도 지워 보이지 않는다", () => {
    const page = drawPage([color], [layer], { eraseDraft: { node, folderId: "scope" } });
    near(page.pixel(7, 2), BLUE);
  });

  it("겹친 폴더 가운데 가장 안쪽을 가리키면 그 안의 것만 지운다", () => {
    const nested = [sheet("color", { id: "outer" }), sheet("line", { id: "outer" }, { id: "scope" })];
    const page = drawPage([{ ...color, groupId: "color" }, line("ink")], nested, { eraseDraft: { node, folderId: "scope" } });
    near(page.pixel(7, 2), BLUE);
  });

  it("같은 폴더가 여러 토막이면, 획을 확정했을 때처럼 맨 위 토막에 놓인다", () => {
    const page = drawPage([line("under"), color, line("over")], [layer], { eraseDraft: { node, folderId: "scope" } });
    near(page.pixel(7, 2), BLUE);
    near(page.pixel(3, 2), RED);
  });

  it("아래에 클리핑한 폴더도 그 폴더의 그림만 지운다", () => {
    const page = drawPage([color, line("shade")], [sheet("line", { id: "scope", clipBelow: true })], { eraseDraft: { node, folderId: "scope" } });
    near(page.pixel(7, 2), BLUE);
    near(page.pixel(3, 2), RED);
  });

  it("클리핑의 기준인 폴더를 지우면 그 위에 클리핑한 것도 함께 가려진다", () => {
    const page = drawPage([color, line("base"), clippedImage("shade", { color: GRAY, alpha: 1 }, 2, 10)], [layer], { eraseDraft: { node, folderId: "scope" } });
    near(page.pixel(7, 2), BLUE);
    near(page.pixel(3, 2), GRAY);
  });

  it("묶음에 들지 못해 따로 잘리는 폴더도 그 폴더의 그림만 지운다", () => {
    const clipped = sheet("line", { id: "scope", clipBelow: true });
    const page = drawPage([color, erasing(1), line("ink")], [clipped], { eraseDraft: { node, folderId: "scope" } });
    near(page.pixel(7, 2), BLUE);
    near(page.pixel(3, 2), RED);
  });

  it("보정이 걸려 그려 둔 그림을 다시 쓰는 폴더에는 넣지 않는다. 넣으면 확정할 때까지 보이지 않는다", () => {
    const tone = { id: "tone", type: "adjustment", adjustment: "invert", parameters: {}, clipToBelow: true } as unknown as El;
    const page = drawPage([color, line("ink"), tone], [layer], { eraseDraft: { node, folderId: "scope" } });
    expect(page.pixel(7, 2)[3]).toBe(0);
  });
});

describe("캔버스에 없는 합성 모드", () => {
  const inSheet = { groupId: "내용" };
  const [below, burn]: readonly Layer[] = [{ color: GRAY, alpha: 0.6 }, { color: RED, alpha: 0.7, mode: "linear-burn" }];

  it("요소는 바탕에 그린 것과 섞이고, 바탕이 빈 곳에서는 제 색 그대로다", () => {
    const page = drawPage([image("below", below!, 1, 10), image("burn", burn!, 5, 12)]);
    near(page.pixel(3, 2), onPage(below!));
    near(page.pixel(8, 2), onPage(below!, burn!));
    // 시험의 종이는 같은 장에 있어 종이와도 섞인다.
    near(page.pixel(14, 2), onPage(burn!));
    near(page.pixel(19, 2), PAGE);
    near(page.exportedPixel(8, 2, 2), onPage(below!, burn!));
  });

  it("직접 섞는 요소는 모드를 떼고 그리게 한다. 캔버스는 모르는 모드를 무시하므로 요소에 넘길 까닭이 없다", () => {
    const calls: (readonly [string, string | undefined])[] = [];
    drawPage([image("below", { ...below!, mode: "multiply" }, 1, 10), image("burn", burn!, 5, 12)], [], {
      renderElement: (element, index, options) => {
        calls.push([element.id, options.compositeOverride]);
        return renderRect(element, index, options);
      },
    });
    expect(calls).toEqual([["below", undefined], ["burn", "source-over"]]);
  });

  it("모드를 바꾸면 다시 섞는다", () => {
    const page = drawPage([image("below", below!, 1, 10), image("burn", burn!, 5, 12)]);
    for (const mode of ["linear-dodge", "multiply", "subtract", "source-over"]) {
      page.show([image("below", below!, 1, 10), image("burn", { ...burn!, mode }, 5, 12)]);
      near(page.pixel(8, 2), onPage(below!, { ...burn!, mode }));
    }
  });

  it("합성 폴더는 합친 한 장을 섞고, 폴더 안의 요소는 폴더 안의 것과만 섞인다", () => {
    const [paint, light]: readonly Layer[] = [{ color: BLUE, alpha: 0.8 }, { color: GRAY, alpha: 0.5, mode: "linear-dodge" }];
    const elements = [image("below", below!, 1, 20), image("paint", paint!, 3, 8, inSheet), image("light", light!, 6, 10, inSheet)];
    const page = drawPage(elements, [sheet("내용", { id: "sheet", blendMode: "linear-burn", opacity: 0.7 })]);
    const laid = (content: Layer) => onPage(below!, { ...content, alpha: content.alpha * 0.7, mode: "linear-burn" });
    near(page.pixel(2, 2), onPage(below!));
    near(page.pixel(4, 2), laid(paint!));
    near(page.pixel(8, 2), laid(stack(paint!, light!)), 3);
    near(page.pixel(13, 2), laid({ ...light!, mode: "source-over" }));
  });

  it("묶음에 들지 못해 따로 자르는 것도 섞는다", () => {
    const base: Layer = { color: RED, alpha: 1 };
    const page = drawPage([image("base", base, 2, 6), erasing(3), clippedImage("late", { color: GRAY, alpha: 0.8, mode: "subtract" }, 4, 9)]);
    near(page.pixel(6, 2), onPage(base, { color: GRAY, alpha: 0.8, mode: "subtract" }));
    near(page.pixel(10, 2), PAGE);
  });

  it("보정을 클리핑한 요소는 보정한 뒤에 섞는다", () => {
    const tone = { id: "tone", type: "adjustment", adjustment: "invert", parameters: {}, clipToBelow: true } as unknown as El;
    const page = drawPage([image("below", below!, 1, 20), image("burn", burn!, 4, 6), tone]);
    near(page.pixel(2, 2), onPage(below!));
    near(page.pixel(6, 2), onPage(below!, { ...burn!, color: channels((channel) => 255 - burn!.color[channel]!) }));
  });

  it("자르는 모양으로 쓰는 사본은 섞지 않는다", () => {
    const [burning, late]: readonly Layer[] = [{ color: RED, alpha: 0.7, mode: "linear-burn" }, { color: BLUE, alpha: 1 }];
    const page = drawPage([image("burning", burning!, 2, 6), erasing(3), clippedImage("late", late!, 4, 9)]);
    // 사본까지 바탕과 섞었다면 자르는 모양에 바탕의 색이 남는다.
    near(page.pixel(6, 2), onPage(burning!, { ...late!, alpha: 0.7 }));
    near(page.pixel(10, 2), PAGE);
  });
});

describe("다른 캔버스가 그리는 요소", () => {
  it("이 레이어에는 그리지 않지만, 잘릴 요소의 기준으로는 쓴다", () => {
    const [base, late]: readonly Layer[] = [{ color: RED, alpha: 1 }, { color: GRAY, alpha: 1 }];
    const page = drawPage([image("base", base!, 2, 5), clippedImage("late", late!, 4, 5)], [], { isDrawn: ({ id }) => id !== "base" });
    near(page.pixel(3, 2), PAGE);
    near(page.pixel(5, 2), onPage(late!));
    near(page.pixel(8, 2), PAGE);
  });
});

describe("자르는 모양으로 쓰는 사본", () => {
  it("사본만 고르거나 끌 수 없게 그리고, 원래 자리의 요소는 그대로 둔다", () => {
    const layer: Layer = { color: RED, alpha: 1 };
    const inSheet = { groupId: "내용" };
    const copiesOf = (elements: readonly El[], groups: readonly LayerGroup[] = []) => {
      const calls: string[] = [];
      drawPage(elements, groups, {
        renderElement: (element, index, options) => {
          calls.push(`${element.id}${options.asMask ? " 사본" : ""}`);
          return renderRect(element, index, options);
        },
      });
      return calls;
    };
    // 한 장으로 합치는 묶음에는 사본이 없다.
    expect(copiesOf([image("base", layer, 2, 5), clippedImage("light", layer, 4, 5)])).toEqual(["base", "light"]);
    expect(copiesOf([image("base", layer, 2, 5), erasing(3), clippedImage("late", layer, 4, 5)])).toEqual(["base", "base 사본", "eraser", "late"]);
    expect(copiesOf([image("lower", layer, 2, 4, inSheet), image("upper", layer, 5, 4, inSheet), erasing(3)], [sheet("내용", { id: "sheet" })]))
      .toEqual(["lower", "upper", "lower 사본", "upper 사본", "eraser"]);
  });

  it("보정한 그림의 사본도 고를 수 없고, 이름이 원래 것과 겹치지 않는다", () => {
    const live = { ...createStudioLiveAdjustment("tone", WIDTH, HEIGHT), id: "tone" };
    const layer: Layer = { color: RED, alpha: 1 };
    const tree = renderStudioDocumentTree(
      buildStudioLiveAdjustmentRenderTree([image("base", layer, 2, 5), live, clippedImage("shade", layer, 4, 5)], () => true),
      {
        renderElement: renderRect, isDrawn: () => true, underlay: null, pointsDraft: null, contextRevision: "", pixelRatio: 1,
        page: { width: WIDTH, height: HEIGHT },
      },
    );
    const [own, clipped] = tree.map((node) => (node as ReactElement<{ asMask?: boolean; instanceId?: string; shape?: ReactNode }>).props);
    const copy = clipped?.shape as ReactElement<{ asMask?: boolean; instanceId?: string }>;
    expect(own).toMatchObject({ asMask: false });
    expect(own).not.toHaveProperty("instanceId");
    expect(copy.props).toMatchObject({ asMask: true, instanceId: "tone:clip-shape:0:clip-mask:tone" });
  });
});

describe("합성 폴더와 보정", () => {
  const invert = (id: string, extra: Partial<Extract<El, { type: "adjustment" }>> = {}): El =>
    ({ id, type: "adjustment", adjustment: "invert", parameters: {}, clipToBelow: false, ...extra }) as unknown as El;
  const inverted = ({ color, ...rest }: Layer): Layer => ({ ...rest, color: channels((channel) => 255 - (color[channel] ?? 0)) });
  const inSheet = { groupId: "내용" };

  it("요소에 클리핑한 보정은 기준을 빈 장에 그려 보정하고, 완성한 한 장을 기준의 합성 모드로 얹는다", () => {
    const [below, base]: readonly Layer[] = [{ color: GRAY, alpha: 1 }, { color: RED, alpha: 0.6, mode: "multiply" }];
    const page = drawPage([image("below", below!, 1, 20), image("base", base!, 3, 6), invert("tone", { clipToBelow: true })]);
    near(page.pixel(2, 2), onPage(below!));
    near(page.pixel(5, 2), onPage(below!, inverted(base!)));
  });

  it("지우개 획에 클리핑한 보정은 지운 자리를 되살리지 않는다", () => {
    const base: Layer = { color: RED, alpha: 1 };
    const page = drawPage([image("base", base, 2, 9), { ...erasing(6), clipBelow: false }, invert("tone", { clipToBelow: true })]);
    expect(page.pixel(4, 2)[3]).toBe(0);
    near(page.pixel(8, 2), onPage(base));
  });

  it("보정이 거느린 클리핑 묶음도 한 장으로 합친 뒤에 보정한다", () => {
    const [below, base, shade]: readonly Layer[] = [{ color: GRAY, alpha: 1 }, { color: RED, alpha: 0.5, mode: "multiply" }, { color: BLUE, alpha: 0.8 }];
    const elements = [image("below", below!, 1, 20), image("base", base!, 3, 6), clippedImage("shade", shade!, 5, 9), invert("tone")];
    const page = drawPage(elements);
    near(page.pixel(4, 2), onPage(inverted(stack(below!, base!))));
    near(page.pixel(7, 2), onPage(inverted(stack(below!, clipOnto(base!, shade!)))));
    near(page.pixel(12, 2), onPage(inverted(below!)));
  });

  it("보정 위에 클리핑한 것은 보정한 그림의 모양으로 자른다", () => {
    const [base, shade]: readonly Layer[] = [{ color: RED, alpha: 1 }, { color: GRAY, alpha: 1, mode: "multiply" }];
    const page = drawPage([image("base", base!, 3, 6), invert("tone"), clippedImage("shade", shade!, 5, 9)]);
    near(page.pixel(4, 2), onPage(inverted(base!)));
    near(page.pixel(7, 2), onPage(inverted(base!), shade!));
    near(page.pixel(12, 2), PAGE);
  });

  it("폴더 안의 보정은 폴더에서 자기 아래에 놓인 것에만 걸린다", () => {
    const [below, paint, over]: readonly Layer[] = [{ color: GRAY, alpha: 1 }, { color: RED, alpha: 1 }, { color: BLUE, alpha: 1 }];
    const elements = [image("below", below!, 1, 20), image("paint", paint!, 3, 10, inSheet), invert("tone", inSheet), image("over", over!, 10, 6, inSheet)];
    const page = drawPage(elements, [sheet("내용", { id: "sheet", opacity: 0.5 })]);
    near(page.pixel(2, 2), onPage(below!));
    near(page.pixel(5, 2), onPage(below!, { ...inverted(paint!), alpha: 0.5 }));
    near(page.pixel(12, 2), onPage(below!, { ...over!, alpha: 0.5 }));
  });

  it("폴더 밖의 보정은 폴더를 합친 한 장까지 바꾼다", () => {
    const [below, lower, upper]: readonly Layer[] = [{ color: GRAY, alpha: 1 }, { color: RED, alpha: 1 }, { color: BLUE, alpha: 0.5, mode: "multiply" }];
    const elements = [image("below", below!, 1, 20), image("lower", lower!, 3, 10, inSheet), image("upper", upper!, 6, 10, inSheet), invert("tone")];
    const page = drawPage(elements, [sheet("내용", { id: "sheet", blendMode: "multiply", opacity: 0.6 })]);
    const laid = (content: Layer): Layer => inverted(stack(below!, { ...content, alpha: content.alpha * 0.6, mode: "multiply" }));
    near(page.pixel(2, 2), onPage(inverted(below!)));
    near(page.pixel(4, 2), onPage(laid(lower!)));
    near(page.pixel(8, 2), onPage(laid(stack(lower!, upper!))));
    near(page.exportedPixel(8, 2, 2), onPage(laid(stack(lower!, upper!))));
  });

  it("폴더에 클리핑한 보정은 폴더 한 장만 바꾸고, 폴더의 합성 모드는 보정한 한 장에 건다", () => {
    const [below, lower, upper]: readonly Layer[] = [{ color: GRAY, alpha: 1 }, { color: RED, alpha: 1 }, { color: BLUE, alpha: 0.5, mode: "multiply" }];
    const elements = [image("below", below!, 1, 20), image("lower", lower!, 3, 10, inSheet), image("upper", upper!, 6, 6, inSheet), invert("tone", { clipToBelow: true })];
    const page = drawPage(elements, [sheet("내용", { id: "sheet", blendMode: "multiply" })]);
    near(page.pixel(2, 2), onPage(below!));
    near(page.pixel(4, 2), onPage(below!, { ...inverted(lower!), mode: "multiply" }));
    near(page.pixel(8, 2), onPage(below!, { ...inverted(stack(lower!, upper!)), mode: "multiply" }));
  });
});

describe("크기를 모르는 획", () => {
  const SIZE = [600, 20] as const;
  const draw = (id: string, points: number[], extra: Partial<DrawEl> = {}): DrawEl =>
    ({ id, type: "draw", kind: "freehand", points, stroke: "#000", strokeWidth: 2, opacity: 1, ...extra }) as unknown as DrawEl;
  const drafted = new Map<string, number[]>();
  /** 실제 붓처럼 캔버스에 직접 칠하는 획. 점마다 2픽셀 네모를 찍는다. */
  const renderStroke = (element: El, _index: number, { compositeOverride }: { readonly compositeOverride?: string | undefined }): ReactNode => {
    const points = drafted.get(element.id) ?? (element as DrawEl).points;
    return (
      <Group key={element.id} studioElementId={element.id} name={element.id}>
        <Shape globalCompositeOperation={(compositeOverride ?? "source-over") as GlobalCompositeOperation} sceneFunc={(context) => {
          context.setAttr("fillStyle", css(element.id === "base" ? RED : BLUE));
          for (let i = 0; i < points.length; i += 2) context.fillRect(points[i]! - 1, points[i + 1]! - 1, 2, 2);
        }} />
      </Group>
    );
  };
  const drawStrokes = (elements: readonly El[], groups: readonly LayerGroup[] = [], draft: readonly [string, number[]] | null = null) => {
    drafted.clear();
    if (draft) drafted.set(...draft);
    return drawPage(elements, groups, { renderElement: renderStroke, pointsDraft: draft && { elId: draft[0], points: draft[1] } }, SIZE);
  };
  const AT_LEFT = [draw("base", [10, 10]), draw("clip", [10, 10], { clipBelow: true })];

  it("묶음은 획이 칠한 자리를 모두 담는다", () => {
    expect(drawStrokes(AT_LEFT).pixel(10, 10)).toEqual([...BLUE, 255]);
  });

  it("화면을 키우고 옮겨도 획이 칠한 자리를 모두 담는다", () => {
    const page = drawStrokes([draw("base", [10, 10]), draw("clip", [300, 10], { groupId: "내용" })], [sheet("내용", { id: "sheet", opacity: 0.5 })]);
    page.layer.setAttrs({ x: -300, scaleX: 1.5, scaleY: 1.5 });
    near(page.pixel(150, 15), onPage({ color: BLUE, alpha: 0.5 }));
    // 잘라 두는 그림의 장은 화면이 아니라 그 그림을 품은 그룹에서 잰다.
    page.show([draw("base", [300, 10]), draw("eraser", [10, 10], { mode: "eraser", clipBelow: true }), draw("late", [300, 10], { clipBelow: true })], []);
    expect(page.pixel(150, 15)).toEqual([...BLUE, 255]);
  });

  it("끄는 동안 칠할 자리가 획을 따라간다", () => {
    const page = drawStrokes(AT_LEFT);
    page.pixel(10, 10);
    for (const name of ["base", "clip"]) page.layer.findOne(`.${name}`)?.position({ x: 500, y: 0 });
    expect(page.pixel(510, 10)).toEqual([...BLUE, 255]);
    expect(page.pixel(10, 10)).toEqual([...PAGE, 255]);
  });

  it("점을 고치는 동안에는 고치는 점까지 담는다", () => {
    // 기준은 왼쪽에 있던 점을 오른쪽 끝으로 끄는 중이다. 클리핑된 획은 왼쪽에 남아 가려진다.
    const page = drawStrokes(AT_LEFT, [], ["base", [550, 10]]);
    expect(page.pixel(550, 10)).toEqual([...RED, 255]);
    expect(page.pixel(10, 10)).toEqual([...PAGE, 255]);
  });

  it("캔버스에 없는 합성 모드로 얹는 획도 칠한 자리를 모두 담는다", () => {
    const page = drawStrokes([draw("base", [300, 10]), draw("clip", [10, 10, 300, 10], { blendMode: "linear-dodge" })]);
    near(page.pixel(300, 10), onPage({ color: RED, alpha: 1 }, { color: BLUE, alpha: 1, mode: "linear-dodge" }));
    near(page.pixel(10, 10), onPage({ color: BLUE, alpha: 1, mode: "linear-dodge" }));
    near(page.pixel(100, 10), PAGE);
  });

  it("합성 폴더도 획이 칠한 자리와 고치는 점까지 담는다", () => {
    const groups = [sheet("내용", { id: "sheet", opacity: 0.5 })];
    const strokes = [draw("base", [10, 10], { groupId: "내용" }), draw("clip", [300, 10], { groupId: "내용" })];
    const page = drawStrokes(strokes, groups);
    near(page.pixel(10, 10), onPage({ color: RED, alpha: 0.5 }));
    near(page.pixel(300, 10), onPage({ color: BLUE, alpha: 0.5 }));
    near(drawStrokes(strokes, groups, ["clip", [560, 10]]).pixel(560, 10), onPage({ color: BLUE, alpha: 0.5 }));
  });
});

describe("ordinary imported image erase-mode presentation fence", () => {
  const eraseLike = { color: BLUE, alpha: 1, mode: "destination-out" };
  const base = { color: RED, alpha: 1 };
  const ref = { kind: "bg3d-sixpass-bundle" as const, bundleId: "bundle", renderRevisionId: "revision", manifestHash: `sha256:${"a".repeat(64)}` as const, role: "tone" as const, elementId: "native" };
  const native = { bg3dLtBundleReference: ref, bg3dLtBundleId: ref.bundleId, bg3dLtRole: ref.role, bg3dLtRenderMode: "separated" as const, groupId: "native-group" };
  const lower = image("lower", base, 1, 7);
  it("renders ordinary and forged-marker images normally without modifying imported metadata", () => {
    const raw = image("ordinary", eraseLike, 3, 2);
    const forged = image("native", eraseLike, 3, 2, { ...native, src: "data:image/png;base64,AA==" });
    const wrongId = image("other", eraseLike, 3, 2, { ...native, src: `bg3d-lt-artifact://sha256/${"b".repeat(64)}` });
    const wrongMainLine = image("native", eraseLike, 3, 2, { ...native, bg3dLtRole: "main-line", bg3dLtBundleReference: { ...ref, role: "main-line" }, src: `bg3d-lt-artifact://sha256/${"b".repeat(64)}` });
    for (const top of [raw, forged, wrongId, wrongMainLine]) {
      const page = drawPage([lower, top]);
      near(page.pixel(4, 2), BLUE);
      near(page.exportedPixel(4, 2, 2), BLUE);
      near(page.pixel(2, 2), RED);
      expect(top.blendMode).toBe("destination-out");
    }
  });
  it("preserves canonical six-pass image compositing and genuine eraser and completed clip-run sheets", () => {
    const linked = image("native", eraseLike, 3, 2, { ...native, src: `bg3d-lt-artifact://sha256/${"b".repeat(64)}` });
    const mainLine = image("native", eraseLike, 3, 2, { ...native, bg3dLtRole: "main-line", bg3dLtBundleReference: { ...ref, role: "main-line" }, src: `studio-opfs-cas:sha256:${"b".repeat(64)}` });
    for (const top of [linked, mainLine]) {
      const linkedPage = drawPage([lower, top], [{ id: "native-group", name: "linked" }]);
      expect(linkedPage.pixel(4, 2)[3]).toBe(0);
      expect(linkedPage.exportedPixel(4, 2, 2)[3]).toBe(0);
      near(linkedPage.pixel(2, 2), RED);
    }
    const realErase = drawPage([lower, { ...erasing(4), clipBelow: false }]);
    expect(realErase.pixel(2, 2)[3]).toBe(0);
    near(realErase.pixel(6, 2), RED);
    const sheetPage = drawPage([lower, image("sheet", eraseLike, 3, 2), clippedImage("clip", { color: GRAY, alpha: 1 }, 3, 2)]);
    expect(sheetPage.pixel(4, 2)[3]).toBe(0);
    near(sheetPage.pixel(2, 2), RED);
    const folderPage = drawPage([lower, image("folder-image", { color: BLUE, alpha: 1 }, 3, 2, { groupId: "folder" })], [sheet("folder", { id: "folder", blendMode: "destination-out" })]);
    expect(folderPage.pixel(4, 2)[3]).toBe(0);
    near(folderPage.pixel(2, 2), RED);
  });
});
