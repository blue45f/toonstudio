// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  bubblePathData,
  bubblePathDataMulti,
  burstStarPathData,
  doubleBubblePathData,
  heartBubblePathData,
  normalizeExtraTails,
  scaredBubblePathData,
  thoughtBubbleBodyPath,
  type BubbleTailSpec,
} from "../lettering/studio-bubble-path";
import {
  bubbleHorizontalPadding,
  bubbleTextBoxHeight,
  bubbleVerticalPadding,
} from "../lettering/studio-bubble-text-fit";
import { BUBBLE_TEXT_MEASURER } from "../lettering/studio-bubble-text-runtime";
import { StudioKonvaBubbleNode } from "./StudioKonvaBubbleNode";

import type { El } from "../studio-element-model";
import type { ReactNode } from "react";

const konvaCapture = vi.hoisted(() => ({
  circles: [] as Record<string, unknown>[],
  ellipses: [] as Record<string, unknown>[],
  groups: [] as Record<string, unknown>[],
  lines: [] as Record<string, unknown>[],
  order: [] as string[],
  paths: [] as Record<string, unknown>[],
  rects: [] as Record<string, unknown>[],
  texts: [] as Record<string, unknown>[],
}));

vi.mock("react-konva/lib/ReactKonvaCore", async () => {
  const { Fragment, createElement, forwardRef } = await import("react");
  const Group = forwardRef<unknown, Record<string, unknown> & { children?: ReactNode }>((props, ref) => {
    konvaCapture.groups.push({ ...props, ref });
    konvaCapture.order.push("Group");
    return createElement(Fragment, null, props.children as ReactNode);
  });
  const primitive = (
    name: "Circle" | "Ellipse" | "Line" | "Path" | "Rect" | "Text",
    target: Record<string, unknown>[],
  ) => {
    const Component = forwardRef<unknown, Record<string, unknown>>((props, ref) => {
      target.push({ ...props, ref });
      konvaCapture.order.push(name);
      return null;
    });
    Component.displayName = `TestKonva${name}`;
    return Component;
  };

  Group.displayName = "TestKonvaGroup";
  return {
    Circle: primitive("Circle", konvaCapture.circles),
    Ellipse: primitive("Ellipse", konvaCapture.ellipses),
    Group,
    Line: primitive("Line", konvaCapture.lines),
    Path: primitive("Path", konvaCapture.paths),
    Rect: primitive("Rect", konvaCapture.rects),
    Text: primitive("Text", konvaCapture.texts),
  };
});

type BubbleElement = Extract<El, { type: "bubble" }>;

function bubbleElement(overrides: Partial<BubbleElement> = {}): BubbleElement {
  return {
    fill: "#ffffff",
    height: 100,
    id: "bubble-1",
    rotation: 0,
    text: "안녕하세요",
    textFill: "#111111",
    type: "bubble",
    variant: "speech",
    width: 200,
    x: 10,
    y: 20,
    ...overrides,
  };
}

function commonProps(overrides: Record<string, unknown> = {}) {
  return {
    dragBoundFunc: vi.fn((pos: { x: number; y: number }) => pos),
    draggable: true,
    effectiveScale: 1,
    exporting: false,
    innerRef: vi.fn(),
    onChange: vi.fn(),
    onEdit: vi.fn(),
    onSelect: vi.fn(),
    selected: false,
    theme: "classic" as const,
    ...overrides,
  };
}

function latest<T>(values: readonly T[], label: string): T {
  const value = values.at(-1);
  if (!value) throw new Error(`Missing captured ${label}`);
  return value;
}

function classicTail(overrides: Partial<BubbleTailSpec> = {}): BubbleTailSpec {
  return {
    base: 28.8,
    bend: 0,
    direction: "bottom",
    length: 30,
    ratio: 0.35,
    side: "center",
    ...overrides,
  };
}

beforeEach(() => {
  for (const value of Object.values(konvaCapture)) {
    if (Array.isArray(value)) value.length = 0;
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const variantCases: Array<{
  variant: BubbleElement["variant"];
  expectedData?: () => string;
  ellipseCount?: number;
  pathCount?: number;
  rectCount?: number;
  expectedDash?: number[];
}> = [
  {
    variant: "speech",
    expectedData: () => bubblePathData(200, 100, 18, classicTail()),
    pathCount: 1,
  },
  {
    variant: "double",
    expectedData: () => doubleBubblePathData(200, 100, classicTail()),
    pathCount: 1,
  },
  {
    variant: "shout",
    expectedData: () => burstStarPathData(200, 100, 20, 36, 68),
    pathCount: 1,
  },
  {
    variant: "thought",
    ellipseCount: 3,
    expectedData: () => thoughtBubbleBodyPath(200, 100),
    pathCount: 1,
  },
  {
    variant: "whisper",
    expectedDash: [8, 5],
    expectedData: () => bubblePathData(200, 100, 18, classicTail()),
    pathCount: 1,
  },
  {
    variant: "scared",
    expectedData: () => scaredBubblePathData(200, 100, classicTail()),
    pathCount: 1,
  },
  { variant: "system", rectCount: 2 },
  {
    variant: "angry",
    expectedData: () => burstStarPathData(200, 100, 22, 28, 64),
    pathCount: 1,
  },
  {
    variant: "phone",
    expectedData: () => bubblePathData(200, 100, 8, classicTail({ base: 12, length: 10 })),
    pathCount: 1,
  },
  {
    variant: "heart",
    expectedData: () => heartBubblePathData(200, 100),
    pathCount: 1,
  },
  { variant: "box", rectCount: 1 },
];

describe("StudioKonvaBubbleNode variants", () => {
  it.each(variantCases)("renders $variant with its existing primitive/path contract", (testCase) => {
    render(
      <StudioKonvaBubbleNode
        {...commonProps()}
        el={bubbleElement({ variant: testCase.variant })}
      />,
    );

    expect(konvaCapture.groups).toHaveLength(1);
    expect(konvaCapture.paths).toHaveLength(testCase.pathCount ?? 0);
    expect(konvaCapture.rects).toHaveLength(testCase.rectCount ?? 0);
    expect(konvaCapture.ellipses).toHaveLength(testCase.ellipseCount ?? 0);
    expect(konvaCapture.texts).toHaveLength(1);
    if (testCase.expectedData) {
      expect(latest(konvaCapture.paths, `${testCase.variant} path`).data).toBe(testCase.expectedData());
    }
    if (testCase.expectedDash) {
      expect(latest(konvaCapture.paths, `${testCase.variant} path`).dash).toEqual(testCase.expectedDash);
    }
  });

  it("소심한 말풍선과 시스템 창은 테두리에서 번지는 빛을 그린다", () => {
    render(<StudioKonvaBubbleNode {...commonProps()} el={bubbleElement({ variant: "scared" })} />);
    expect(latest(konvaCapture.paths, "scared path")).toMatchObject({ stroke: "#2563eb", shadowColor: "#2563eb", shadowBlur: 6, shadowOpacity: 0.16 });
    render(<StudioKonvaBubbleNode {...commonProps()} el={bubbleElement({ variant: "system" })} />);
    expect(konvaCapture.rects.map(({ shadowColor }) => shadowColor)).toEqual(["#0ea5e9", undefined]);
  });

  it("고른 그림자를 그림자를 그릴 수 있는 도형에 준다", () => {
    const shadow = { shadowColor: "#223344", shadowBlur: 8, shadowOffsetX: -4, shadowOffsetY: 5, shadowOpacity: 0.4 };
    render(<StudioKonvaBubbleNode {...commonProps()} el={bubbleElement(shadow)} />);
    expect(latest(konvaCapture.paths, "shadowed path")).toMatchObject(shadow);
    // 묶음은 그림자를 그리지 못한다. 묶음에만 주던 때는 고른 그림자가 어디에도 나오지 않았다.
    expect(Object.keys(konvaCapture.groups[0]!).filter((key) => key.startsWith("shadow"))).toEqual([]);
    expect(Object.keys(latest(konvaCapture.texts, "text")).filter((key) => key.startsWith("shadow"))).toEqual([]);
    render(<StudioKonvaBubbleNode {...commonProps()} el={bubbleElement()} />);
    expect(Object.keys(latest(konvaCapture.paths, "plain path")).filter((key) => key.startsWith("shadow"))).toEqual([]);
  });

  it("keeps extra tails in the multi-tail path and preserves gradient fill attrs", () => {
    const extraTails: BubbleTailSpec[] = [
      { base: 20, bend: 0.4, direction: "top", length: 18, ratio: 0.7, side: "center" },
    ];
    render(
      <StudioKonvaBubbleNode
        {...commonProps()}
        el={bubbleElement({
          extraTails,
          gradient: {
            angleDeg: 90,
            stops: [
              { color: "#ffffff", offset: 0 },
              { color: "#ffcc00", offset: 1 },
            ],
            type: "linear",
          },
        })}
      />,
    );

    expect(latest(konvaCapture.paths, "multi-tail path")).toMatchObject({
      data: bubblePathDataMulti(200, 100, 18, [classicTail(), ...normalizeExtraTails(extraTails)]),
      fillLinearGradientColorStops: [0, "#ffffff", 1, "#ffcc00"],
      fillPriority: "linear-gradient",
    });
  });

  it("gives live custom-shape draft points precedence over the stored variant and tail handle", () => {
    const draft = [0, 0, 200, 0, 180, 100, 0, 100];
    render(
      <StudioKonvaBubbleNode
        {...commonProps({ selected: true })}
        customShapeDraftPoints={draft}
        el={bubbleElement({
          customShapePoints: [0, 0, 100, 0, 100, 50, 0, 50],
          variant: "heart",
        })}
      />,
    );

    expect(konvaCapture.lines).toHaveLength(1);
    expect(konvaCapture.lines[0]).toMatchObject({ closed: true, points: draft });
    expect(konvaCapture.paths).toHaveLength(0);
    expect(konvaCapture.rects).toHaveLength(0);
    expect(konvaCapture.circles).toHaveLength(0);
  });
});

describe("StudioKonvaBubbleNode text and interaction", () => {
  it("stacks horizontal ruby overlays above base dialogue without changing padding geometry", () => {
    render(
      <StudioKonvaBubbleNode
        {...commonProps()}
        el={bubbleElement({
          align: "left",
          fontSize: 20,
          text: "AB漢字",
          // Duck-typed dialogue annotation — not on BubbleEl, present at runtime.
          ...({
            rubySpans: [{ start: 2, end: 4, ruby: "かんじ" }],
          } as Partial<BubbleElement>),
        })}
      />,
    );

    // 글자를 담은 묶음이 안쪽 여백만큼 들어가고, 줄은 상자의 세로 가운데에 놓인다.
    const words = konvaCapture.groups.at(-1);
    const textHeight = bubbleTextBoxHeight(bubbleElement({}).height, 20);
    expect(words).toMatchObject({ x: bubbleHorizontalPadding(20) });
    expect(words!.y).toBeCloseTo(bubbleVerticalPadding(20).top + (textHeight - 20 * 1.25) / 2);
    const texts = konvaCapture.texts;
    expect(texts).toHaveLength(2);
    expect(texts[0]).toMatchObject({ text: "AB漢字", fontSize: 20, x: 0 });
    expect(texts[0]!.y).toBeCloseTo(2.5);
    expect(texts[1]).toMatchObject({
      text: "かんじ",
      fontSize: 9,
      listening: false,
      wrap: "none",
    });
    // 폭을 주면 아래 글자보다 긴 루비가 잘린다. 가운데 자리를 셈해서 놓는다.
    expect(texts[1]!.width).toBeUndefined();
    // classic 테마의 자간은 0.3px이고, «漢字»의 폭에는 두 글자 사이의 자간만 든다.
    const wide = (text: string, px: number) => BUBBLE_TEXT_MEASURER.measureWidth(text, px, "Pretendard, sans-serif", "bold");
    expect(texts[1]!.x).toBeCloseTo(wide("AB", 20) + 0.6 + (wide("漢字", 20) + 0.3 - wide("かんじ", 9)) / 2);
    expect(texts[1]!.y).toBeCloseTo(2.5 - 9 * 0.9);
  });

  it("둘째 줄 낱말의 루비와 구간 서식을 그 낱말에 그린다", () => {
    render(
      <StudioKonvaBubbleNode
        {...commonProps()}
        el={bubbleElement({
          align: "left", fontSize: 20, width: 90, text: "가나다 라마바",
          rubySpans: [{ start: 4, end: 7, ruby: "루비" }], rangeFormats: [{ start: 4, end: 5, textColor: "#e11d48" }],
        })}
      />,
    );
    const [first, tinted, rest, ruby] = konvaCapture.texts;
    expect([first, tinted, rest, ruby].map((node) => node?.text)).toEqual(["가나다", "라", "마바", "루비"]);
    expect(tinted).toMatchObject({ x: 0, fill: "#e11d48" });
    // 둘째 줄 맨 앞 낱말의 가운데에 놓인다. 낱말의 폭은 마지막 글자 뒤의 자간(0.3px)을 뺀다.
    const wide = (text: string, px: number) => BUBBLE_TEXT_MEASURER.measureWidth(text, px, "Pretendard, sans-serif", "bold");
    expect(Number(ruby!.x) + wide("루비", 9) / 2).toBeCloseTo((Number(rest!.x) + wide("마바", 20) + 0.3) / 2);
    expect(Number(ruby!.y)).toBeGreaterThan(Number(first!.y) + 10);
  });

  it("크기 고정 말풍선이 글자를 줄이면 구간의 크기도 함께 줄인다", () => {
    render(
      <StudioKonvaBubbleNode
        {...commonProps()}
        el={bubbleElement({
          fontSize: 40, width: 120, height: 70, text: "가나다라마바사", autoShrinkText: true, autoShrinkMinFontSize: 8,
          rangeFormats: [{ start: 0, end: 1, fontSize: 60 }],
        })}
      />,
    );
    const [big, rest] = konvaCapture.texts;
    expect(Number(rest!.fontSize)).toBeLessThan(40);
    expect(Number(big!.fontSize) / Number(rest!.fontSize)).toBeCloseTo(1.5);
  });

  it("mounts upright ruby overlays beside vertical bubble columns", () => {
    const source = "漢字";
    render(
      <StudioKonvaBubbleNode
        {...commonProps()}
        el={bubbleElement({
          fontSize: 24,
          text: source,
          vertical: true,
          ...({
            rubySpans: [{ start: 0, end: 2, ruby: "かんじ" }],
          } as Partial<BubbleElement>),
        })}
      />,
    );

    expect(konvaCapture.texts).toHaveLength(2);
    expect(konvaCapture.texts[0]).toMatchObject({ text: "漢\n字", fontSize: 24 });
    expect(konvaCapture.texts[1]).toMatchObject({
      name: "studio-vertical-ruby",
      text: "か\nん\nじ",
      listening: false,
      rotation: 0,
      wrap: "none",
    });
    expect(Number(konvaCapture.texts[1]!.x)).toBeGreaterThan(
      Number(konvaCapture.texts[0]!.x) + 24,
    );
    // The overlay remains inside the same nested vertical group as the base text.
    expect(konvaCapture.groups).toHaveLength(2);
  });

  it("preserves tate-chu-yoko horizontal scaling in vertical bubbles", () => {
    render(
      <StudioKonvaBubbleNode
        {...commonProps()}
        el={bubbleElement({ fontSize: 24, text: "第12話", vertical: true })}
      />,
    );
    const digits = konvaCapture.texts.find((node) => node.text === "12");
    expect(digits).toBeDefined();
    expect(digits).toMatchObject({ rotation: 0, lineHeight: 1, letterSpacing: 0 });
    expect(Number(digits!.scaleX)).toBeGreaterThan(0);
    expect(Number(digits!.scaleX)).toBeLessThanOrEqual(1);
  });

  // D4 회귀 계약(2026-08 브라우저 감사): 레거시 formatVerticalText 전치 근사는 열 길이를 상자
  // 높이로 끊지 못해, Konva.Text 의 무음 절단에 그대로 걸렸다("안녕하세요" 5자 중 3자만 렌더).
  // 지금은 studio-vertical-text 코어가 열을 끊으므로 상자가 좁아도 한 글자도 잃지 않는다.
  it("renders every vertical glyph even when the box is far too short (no silent truncation)", () => {
    const source = "안녕하세요";
    render(
      <StudioKonvaBubbleNode
        {...commonProps()}
        el={bubbleElement({ fontSize: 24, height: 100, text: source, vertical: true, width: 200 })}
      />,
    );

    const painted = konvaCapture.texts
      .map((text) => String(text.text ?? "").split("\n").join(""))
      .join("");
    expect([...painted].sort().join("")).toBe([...source].sort().join(""));
    expect(painted).toHaveLength(source.length);
  });

  it("preserves auto-shrink and the shared padding geometry for vertical bubbles", () => {
    const context = {
      font: "",
      measureText: (value: string) => ({ width: value.length * 40 }),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((
      ((contextId: string) => contextId === "2d" ? context : null) as
        typeof HTMLCanvasElement.prototype.getContext
    ));
    const source = "가나다라마바사아자차카타파하";
    render(
      <StudioKonvaBubbleNode
        {...commonProps()}
        el={bubbleElement({
          autoShrinkMinFontSize: 10,
          autoShrinkText: true,
          fontSize: 30,
          height: 60,
          text: source,
          vertical: true,
          width: 100,
        })}
      />,
    );

    const columnGroup = latest(konvaCapture.groups, "vertical column group");
    const text = latest(konvaCapture.texts, "auto-shrunk text");
    const fontSize = text.fontSize as number;
    expect(fontSize).toBeLessThan(30);
    // 열 블록은 공유 패딩 안쪽에 놓인다(좌우/상하 모두 패딩 이상).
    expect(columnGroup.x as number).toBeGreaterThanOrEqual(bubbleHorizontalPadding(fontSize));
    expect(columnGroup.y as number).toBeGreaterThanOrEqual(bubbleVerticalPadding(fontSize).top);
    // 자동 축소를 했어도 대사는 한 글자도 사라지지 않는다.
    const painted = konvaCapture.texts
      .map((node) => String(node.text ?? "").split("\n").join(""))
      .join("");
    expect(painted).toHaveLength(source.length);
  });

  // D1/D2 회귀 계약: 기본(크기 고정 아님) 모드에서 Konva.Text 는 고정 height 를 넘는 줄을
  // 경고 없이 버린다. 렌더가 실제 블록 높이만큼 페인트 상자를 넓혀 그 절단을 원천 차단한다.
  it("widens the horizontal paint box past the bubble so overflowing dialogue is never dropped", () => {
    const context = {
      font: "",
      measureText: (value: string) => ({ width: value.length * 24 }),
    } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((
      ((contextId: string) => contextId === "2d" ? context : null) as
        typeof HTMLCanvasElement.prototype.getContext
    ));
    const long = "가".repeat(103);
    render(
      <StudioKonvaBubbleNode
        {...commonProps()}
        el={bubbleElement({ fontSize: 24, height: 100, text: long, width: 300 })}
      />,
    );

    const text = latest(konvaCapture.texts, "bubble text");
    const boxHeight = Math.max(8, 100 - bubbleVerticalPadding(24).top - bubbleVerticalPadding(24).bottom);
    const paintHeight = text.height as number;
    expect(text.text).toBe(long);
    expect(paintHeight).toBeGreaterThan(boxHeight);
    // 페인트 상자를 넓힌 만큼 y 를 위로 되돌려 시각 중심은 그대로 유지한다.
    expect(text.y as number).toBeCloseTo(bubbleVerticalPadding(24).top - (paintHeight - boxHeight) / 2);
    // Konva 가 버리지 않을 만큼 충분한 높이여야 한다(줄 수 × fontSize × lineHeight 이상).
    const lines = Math.ceil(paintHeight / (24 * 1.25));
    expect(lines * 24 * 1.25).toBeLessThanOrEqual(paintHeight + 0.001);
  });

  it("keeps the paint box identical to the text box when dialogue fits", () => {
    render(
      <StudioKonvaBubbleNode
        {...commonProps()}
        el={bubbleElement({ fontSize: 24, height: 200, text: "짧은 대사", width: 300 })}
      />,
    );

    const text = latest(konvaCapture.texts, "bubble text");
    const padding = bubbleVerticalPadding(24);
    expect(text).toMatchObject({
      height: Math.max(8, 200 - padding.top - padding.bottom),
      y: padding.top,
      x: bubbleHorizontalPadding(24),
    });
  });

  it("대사의 가로 비율을 줄이면 좁아진 글자로 말풍선 안을 채운다", () => {
    const plain = bubbleElement({ width: 200, height: 100, fontSize: 20, text: "안녕하세요" });
    const view = render(<StudioKonvaBubbleNode {...commonProps()} el={plain} />);
    const before = konvaCapture.texts.at(-1)!;
    const inset = bubbleHorizontalPadding(20);
    expect(before.width).toBe(200 - inset * 2);
    konvaCapture.groups.length = 0;
    view.rerender(<StudioKonvaBubbleNode {...commonProps()} el={{ ...plain, textHorizontalRatio: 80, textVerticalRatio: 125 }} />);
    const after = konvaCapture.texts.at(-1)!;
    const words = konvaCapture.groups.at(-1)!;
    expect(words).toMatchObject({ scaleX: 0.8, scaleY: 1.25 });
    // 줄은 더 넓은 상자에서 나누지만, 비율을 곱하면 안쪽 여백에 꼭 맞는다.
    expect(after.width).toBeCloseTo((200 - inset * 2) / 0.8);
    const left = (words.x as number) + (after.x as number) * 0.8;
    expect(left).toBeCloseTo(inset);
    expect(left + (after.width as number) * 0.8).toBeCloseTo(200 - inset);
    const top = (words.y as number) + (after.y as number) * 1.25;
    expect(top).toBeCloseTo(bubbleVerticalPadding(20).top);
  });

  it("shows the selected tail handle and preserves clamping, mirroring, and drag reset", () => {
    const onInteractionBegin = vi.fn(() => true);
    const onInteractionEnd = vi.fn();
    const props = commonProps({
      effectiveScale: 2,
      onInteractionBegin,
      onInteractionEnd,
      selected: true,
    });
    render(
      <StudioKonvaBubbleNode
        {...props}
        el={bubbleElement({ tail: "right", tailXRatio: 0.2 })}
      />,
    );

    const circle = latest(konvaCapture.circles, "tail handle") as {
      onDragStart: (event: Record<string, unknown>) => void;
      onDragEnd: (event: Record<string, unknown>) => void;
      onDragMove: (event: Record<string, unknown>) => void;
    } & Record<string, unknown>;
    expect(circle).toMatchObject({
      draggable: true,
      radius: 3,
      strokeWidth: 0.75,
      x: 160,
      y: 130,
    });

    let x = 190;
    let y = 105;
    const batchDraw = vi.fn();
    const xAccessor = vi.fn((next?: number) => {
      if (next !== undefined) x = next;
      return x;
    });
    const yAccessor = vi.fn((next?: number) => {
      if (next !== undefined) y = next;
      return y;
    });
    const target = {
      getLayer: () => ({ batchDraw }),
      stopDrag: vi.fn(),
      x: xAccessor,
      y: yAccessor,
    };
    const startEvent = { cancelBubble: false, target };
    circle.onDragStart(startEvent);
    expect(startEvent.cancelBubble).toBe(true);
    expect(onInteractionBegin).toHaveBeenCalledTimes(1);
    expect(target.stopDrag).not.toHaveBeenCalled();

    const moveEvent = { cancelBubble: false, target };
    circle.onDragMove(moveEvent);
    expect(moveEvent.cancelBubble).toBe(true);
    expect(props.onChange).toHaveBeenCalledWith({
      tailDirection: "bottom",
      tailHeight: 8,
      tailXRatio: 0.15,
    });

    const endEvent = { cancelBubble: false, target };
    circle.onDragEnd(endEvent);
    expect(endEvent.cancelBubble).toBe(true);
    expect(xAccessor).toHaveBeenCalledWith(160);
    expect(yAccessor).toHaveBeenCalledWith(130);
    expect(batchDraw).toHaveBeenCalledTimes(1);
    expect(onInteractionEnd).toHaveBeenCalledTimes(1);
  });

  it("detaches stale tailAnchorId and tailAnchorPoint when manually dragging the yellow tail handle", () => {
    const props = commonProps({ selected: true });
    render(
      <StudioKonvaBubbleNode
        {...props}
        el={bubbleElement({
          tail: "left",
          tailAnchorId: "char-1",
          tailAnchorPoint: { x: 180, y: 260 },
        })}
      />,
    );

    const circle = latest(konvaCapture.circles, "anchored tail handle") as {
      onDragMove: (event: Record<string, unknown>) => void;
    };
    circle.onDragMove({
      cancelBubble: false,
      target: {
        x: () => 120,
        y: () => 140,
      },
    });

    expect(props.onChange).toHaveBeenCalledWith({
      tailAnchorId: undefined,
      tailAnchorPoint: undefined,
      tailDirection: "bottom",
      tailHeight: 40,
      tailXRatio: 0.6,
    });
  });

  it("preserves Group behavior while claiming and releasing the collaboration soft lock", () => {
    const onInteractionBegin = vi.fn(() => true);
    const onInteractionEnd = vi.fn();
    const props = commonProps({ onInteractionBegin, onInteractionEnd });
    render(<StudioKonvaBubbleNode {...props} el={bubbleElement()} />);

    const group = latest(konvaCapture.groups, "bubble group") as {
      dragBoundFunc: unknown;
      onDblClick: () => void;
      onDblTap: () => void;
      onDragStart: (event: Record<string, unknown>) => void;
      onDragEnd: (event: Record<string, unknown>) => void;
      onMouseDown: () => void;
      onTap: () => void;
      onTransformStart: (event: Record<string, unknown>) => void;
      onTransformEnd: (event: Record<string, unknown>) => void;
      ref: unknown;
    } & Record<string, unknown>;
    expect(group.ref).toBe(props.innerRef);
    expect(group.dragBoundFunc).toBe(props.dragBoundFunc);

    group.onMouseDown();
    group.onTap();
    group.onDblClick();
    group.onDblTap();
    expect(props.onSelect).toHaveBeenCalledTimes(2);
    expect(props.onEdit).toHaveBeenCalledTimes(2);

    const dragTarget = { stopDrag: vi.fn(), x: () => 7, y: () => 8 };
    group.onDragStart({ target: dragTarget });
    expect(onInteractionBegin).toHaveBeenCalledTimes(1);
    expect(dragTarget.stopDrag).not.toHaveBeenCalled();
    group.onDragEnd({ target: dragTarget });
    expect(props.onChange).toHaveBeenLastCalledWith({ x: 7, y: 8 });
    expect(onInteractionEnd).toHaveBeenCalledTimes(1);

    const scaleX = vi.fn((value?: number) => value === undefined ? 2 : undefined);
    const scaleY = vi.fn((value?: number) => value === undefined ? 0.25 : undefined);
    const transformTarget = {
      rotation: () => 15,
      scaleX,
      scaleY,
      stopDrag: vi.fn(),
      x: () => 9,
      y: () => 10,
    };
    group.onTransformStart({ target: transformTarget });
    expect(onInteractionBegin).toHaveBeenCalledTimes(2);
    group.onTransformEnd({ target: transformTarget });
    expect(scaleX).toHaveBeenCalledWith(1);
    expect(scaleY).toHaveBeenCalledWith(1);
    expect(props.onChange).toHaveBeenLastCalledWith({
      height: 50,
      rotation: 15,
      width: 400,
      x: 9,
      y: 10,
    });
    expect(onInteractionEnd).toHaveBeenCalledTimes(2);
  });

  it("stops a denied bubble gesture and always releases after a failing commit", () => {
    const onInteractionBegin = vi.fn(() => false);
    const onInteractionEnd = vi.fn();
    const onChange = vi.fn(() => {
      throw new Error("commit failed");
    });
    render(
      <StudioKonvaBubbleNode
        {...commonProps({ onChange, onInteractionBegin, onInteractionEnd })}
        el={bubbleElement()}
      />,
    );

    const group = latest(konvaCapture.groups, "guarded bubble group") as {
      onDragStart: (event: Record<string, unknown>) => void;
      onDragEnd: (event: Record<string, unknown>) => void;
    };
    const target = { stopDrag: vi.fn(), x: () => 7, y: () => 8 };
    group.onDragStart({ target });
    expect(target.stopDrag).toHaveBeenCalledTimes(1);
    expect(() => group.onDragEnd({ target })).toThrow("commit failed");
    expect(onInteractionEnd).toHaveBeenCalledTimes(1);
  });
});
