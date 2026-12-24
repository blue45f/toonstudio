// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildTextPathData,
  normalizeTextPath,
  textPathAdvanceWidth,
  textPathLength,
} from "./lettering/studio-text-path";
import { BUBBLE_TEXT_MEASURER } from "./lettering/studio-bubble-text-runtime";
import { StudioTextShapeFlowSelect } from "./lettering/StudioTextShapeFlowSelect";
import { textWithShapeFlow } from "./lettering/studio-text-shape-flow";
import {
  StudioKonvaStickerNode,
  StudioKonvaTextNode,
} from "./StudioKonvaTextNodes";

import type { El } from "./studio-element-model";

const konvaCapture = vi.hoisted(() => ({
  groups: [] as Record<string, unknown>[],
  rects: [] as Record<string, unknown>[],
  textPaths: [] as Record<string, unknown>[],
  texts: [] as Record<string, unknown>[],
}));

vi.mock("react-konva/lib/ReactKonvaCore", async () => {
  const { forwardRef } = await import("react");
  const primitive = (target: Record<string, unknown>[]) => {
    const Component = forwardRef<unknown, Record<string, unknown>>((props, ref) => {
      target.push({ ...props, ref });
      return null;
    });
    return Component;
  };
  const container = (target: Record<string, unknown>[]) => {
    const Component = forwardRef<unknown, Record<string, unknown>>(({ children, ...props }, ref) => {
      target.push({ ...props, ref });
      return children as never;
    });
    return Component;
  };
  return {
    Group: container(konvaCapture.groups),
    Rect: primitive(konvaCapture.rects),
    Text: primitive(konvaCapture.texts),
    TextPath: primitive(konvaCapture.textPaths),
  };
});

type TextElement = Extract<El, { type: "text" }>;
type StickerElement = Extract<El, { type: "sticker" }>;

function textElement(overrides: Partial<TextElement> = {}): TextElement {
  return {
    fill: "#111111",
    fontSize: 32,
    id: "text-1",
    rotation: 0,
    text: "대사",
    type: "text",
    width: 220,
    x: 10,
    y: 20,
    ...overrides,
  };
}

function stickerElement(overrides: Partial<StickerElement> = {}): StickerElement {
  return {
    fontSize: 48,
    id: "sticker-1",
    rotation: 5,
    text: "✨",
    type: "sticker",
    x: 30,
    y: 40,
    ...overrides,
  };
}

const TEXT_FONT = "Pretendard, sans-serif";
/** 시험을 돌리는 기기의 글꼴로 잰 폭. 화면도 같은 자로 잰다. */
const drawnWidth = (text: string, fontSize: number) => BUBBLE_TEXT_MEASURER.measureWidth(text, fontSize, TEXT_FONT, "bold");

function commonProps(overrides: Record<string, unknown> = {}) {
  return {
    dragBoundFunc: vi.fn((pos: { x: number; y: number }) => pos),
    draggable: true,
    innerRef: vi.fn(),
    onCommitTransform: vi.fn(),
    onEdit: vi.fn(),
    onInteractionBegin: vi.fn(() => true),
    onInteractionEnd: vi.fn(),
    onPatch: vi.fn(),
    onSelect: vi.fn(),
    ...overrides,
  };
}

function latest<T>(values: readonly T[], label: string): T {
  const value = values.at(-1);
  if (!value) throw new Error(`Missing captured ${label}`);
  return value;
}

beforeEach(() => {
  konvaCapture.groups.length = 0;
  konvaCapture.rects.length = 0;
  konvaCapture.textPaths.length = 0;
  konvaCapture.texts.length = 0;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("StudioKonvaTextNode", () => {
  it("routes a flat path to Text and a curved path to TextPath with the exact transform contracts", () => {
    const flatProps = commonProps();
    const view = render(
      <StudioKonvaTextNode
        {...flatProps}
        el={textElement({ textPath: { shape: "none", curve: 50 } })}
      />,
    );

    expect(konvaCapture.texts).toHaveLength(1);
    expect(konvaCapture.textPaths).toHaveLength(0);
    const flat = latest(konvaCapture.texts, "flat text") as {
      onTransformEnd: (event: unknown) => void;
    };
    const flatEvent = { target: "flat-node" };
    flat.onTransformEnd(flatEvent);
    expect(flatProps.onCommitTransform).toHaveBeenCalledWith(
      "text-1",
      32,
      flatEvent,
      { minFontSize: 10, patchWidth: true },
    );

    const curvedProps = commonProps();
    const curvedPath = { shape: "arcUp" as const, curve: 72 };
    view.rerender(
      <StudioKonvaTextNode
        {...curvedProps}
        el={textElement({ textPath: curvedPath })}
      />,
    );

    const curved = latest(konvaCapture.textPaths, "curved text") as {
      data: string;
      onTransformEnd: (event: unknown) => void;
    };
    expect(curved.data).toBe(buildTextPathData(normalizeTextPath(curvedPath), 220, 32));
    const curvedEvent = { target: "path-node" };
    curved.onTransformEnd(curvedEvent);
    expect(curvedProps.onCommitTransform).toHaveBeenCalledWith(
      "text-1",
      32,
      curvedEvent,
      { minFontSize: 10 },
    );
  });

  it("배경 상자나 비율이 있는 글자는 바깥 묶음 하나로 고르고 옮긴다", () => {
    const props = commonProps();
    render(
      <StudioKonvaTextNode
        {...props}
        el={textElement({
          rotation: 15, opacity: 0.5, textBackgroundEnabled: true, textBackgroundColor: "#fff4b8", textBackgroundAlpha: 0.85, textHorizontalRatio: 80,
        })}
      />,
    );
    const [outer, words] = konvaCapture.groups as [Record<string, unknown>, Record<string, unknown>];
    expect(outer).toMatchObject({ studioElementId: "text-1", x: 10, y: 20, width: 220, rotation: 15, opacity: 0.5, draggable: true });
    expect(words).toMatchObject({ scaleX: 0.8, scaleY: 1, listening: false });
    expect(latest(konvaCapture.rects, "box")).toMatchObject({ fill: "#fff4b8", opacity: 0.85, cornerRadius: 0 });
    // 안쪽 글자는 제자리에 똑바로 놓이고, 요소를 찾는 이름표를 달지 않는다.
    const text = latest(konvaCapture.texts, "words");
    expect(text).toMatchObject({ text: "대사", x: 0, y: 0, rotation: 0, opacity: 1, width: 220 });
    expect(text.studioElementId).toBeUndefined();
    const event = { target: "outer" };
    (outer as { onTransformEnd: (event: unknown) => void }).onTransformEnd(event);
    expect(props.onCommitTransform).toHaveBeenCalledWith("text-1", 32, event, { minFontSize: 10, patchWidth: true });
  });

  it("스티키 노트는 카드와 함께, 보통 글자는 예전 그대로 한 노드로 그린다", () => {
    const view = render(<StudioKonvaTextNode {...commonProps()} el={textElement({ stickyNoteFill: "#fef08a", stickyNotePresetId: "lemon" })} />);
    expect(latest(konvaCapture.rects, "card")).toMatchObject({ fill: "#fef08a", opacity: 1, cornerRadius: 4 });
    konvaCapture.groups.length = 0;
    konvaCapture.rects.length = 0;
    view.rerender(<StudioKonvaTextNode {...commonProps()} el={textElement({ textHorizontalRatio: 100 })} />);
    expect([konvaCapture.groups.length, konvaCapture.rects.length]).toEqual([0, 0]);
    expect(latest(konvaCapture.texts, "plain")).toMatchObject({ studioElementId: "text-1", x: 10, y: 20 });
  });

  it("sizes the curved path by the measured text, not by the element box (D6)", () => {
    // Konva TextPath는 경로 길이를 넘는 글자를 조용히 버린다 — 박스(220px)보다 긴 효과음
    // 레터링(한글 12자 @40px ≈ 415px)이면 경로가 그만큼 길어져야 한 글자도 잃지 않는다.
    const el = textElement({
      fontSize: 40,
      text: "가나다라마바사아자차카타",
      textPath: { shape: "arcUp", curve: 70 },
      width: 220,
    });
    render(<StudioKonvaTextNode {...commonProps()} el={el} />);

    const curved = latest(konvaCapture.textPaths, "long curved text") as { data: string };
    const advance = textPathAdvanceWidth({
      text: el.text,
      fontSize: el.fontSize,
      fontFamily: "Pretendard, sans-serif",
      fontStyle: "bold",
      letterSpacing: 0,
    });
    expect(advance).toBeGreaterThan(el.width);
    expect(curved.data).toBe(
      buildTextPathData(normalizeTextPath(el.textPath), el.width, el.fontSize, advance),
    );
    // 박스 폭만 쓰던 시절의 경로는 233.8px(12자 중 6자)였다.
    expect(textPathLength(normalizeTextPath(el.textPath), el.width, el.fontSize)).toBeLessThan(
      advance,
    );
    expect(
      textPathLength(normalizeTextPath(el.textPath), el.width, el.fontSize, advance),
    ).toBeGreaterThanOrEqual(advance);
  });

  it("typesets vertical text as right-to-left columns with rotated latin runs", () => {
    const props = commonProps();
    render(
      <StudioKonvaTextNode
        {...props}
        el={textElement({ align: "left", fontSize: 20, text: "가나ABC。\n다", vertical: true })}
      />,
    );

    const group = latest(konvaCapture.groups, "vertical group");
    expect(group).toMatchObject({ studioElementId: "text-1", width: 220, x: 10, y: 20 });
    expect(group.ref).toBe(props.innerRef);

    expect(
      konvaCapture.texts.map((text) => [text.text, text.rotation, text.x]),
    ).toEqual([
      // 1열(오른쪽, centerX=42): 직립 런 → 회전 런 → 우상단(+0.5em)으로 옮긴 마침표.
      ["가\n나", 0, 32],
      ["ABC", 90, 32],
      ["。", 0, 42],
      // 2열(왼쪽, centerX=14): 원문의 두 번째 줄.
      ["다", 0, 4],
    ]);
    // 회전 런은 앞선 직립 두 글자(20px×2) 다음에 시작하고, 마침표는 그 런의 폭만큼 더 내려간
    // 뒤 0.5em 위로 올라간다(가로쓰기 좌하단 → 세로쓰기 우상단). 폭은 설치된 글꼴에 따라 달라 같은 측정기로 구한다.
    const latinRun = BUBBLE_TEXT_MEASURER.measureWidth("ABC", 20, "Pretendard, sans-serif", "bold");
    expect(latinRun).toBeGreaterThan(20);
    expect(konvaCapture.texts.map((text) => text.y)).toEqual([0, 40, 40 + latinRun - 10, 0]);
  });

  it("commits vertical transforms through the same width-patching contract", () => {
    const props = commonProps();
    render(
      <StudioKonvaTextNode {...props} el={textElement({ text: "가나", vertical: true })} />,
    );

    const group = latest(konvaCapture.groups, "vertical group") as {
      onTransformEnd: (event: unknown) => void;
    };
    const event = { target: "vertical-node" };
    group.onTransformEnd(event);

    expect(props.onCommitTransform).toHaveBeenCalledWith("text-1", 32, event, {
      minFontSize: 10,
      patchWidth: true,
    });
  });

  it("preserves SFX lettering gradient, stroke, shadow, skew, and typography attributes", () => {
    render(
      <StudioKonvaTextNode
        {...commonProps()}
        el={textElement({
          fill: "#ffb24a",
          fillType: "gradient",
          font: "Black Han Sans",
          fontStyle: "bold italic",
          gradientColorEnd: "#ff8a2e",
          gradientColorStart: "#fff3c2",
          gradientDirection: "vertical",
          letterSpacing: 2,
          opacity: 0.8,
          rotation: -7,
          shadowBlur: 10,
          shadowColor: "#1a0a04",
          shadowOffsetX: 3,
          shadowOffsetY: 4,
          shadowOpacity: 0.4,
          skewX: 15,
          skewY: -10,
          stroke: "#33110a",
          strokeWidth: 8,
          text: "쾅!",
        })}
      />,
    );

    const sfx = latest(konvaCapture.texts, "SFX text");
    expect(sfx).toMatchObject({
      fill: undefined,
      fillAfterStrokeEnabled: true,
      fillLinearGradientColorStops: [0, "#fff3c2", 1, "#ff8a2e"],
      fillPriority: "linear-gradient",
      fontFamily: "Black Han Sans",
      fontStyle: "bold italic",
      letterSpacing: 2,
      lineJoin: "round",
      opacity: 0.8,
      rotation: -7,
      shadowBlur: 10,
      shadowColor: "#1a0a04",
      shadowEnabled: true,
      shadowOffsetX: 3,
      shadowOffsetY: 4,
      shadowOpacity: 0.4,
      stroke: "#33110a",
      strokeWidth: 8,
      text: "쾅!",
    });
    expect(sfx.skewX).toBeCloseTo(Math.tan((15 * Math.PI) / 180));
    expect(sfx.skewY).toBeCloseTo(Math.tan((-10 * Math.PI) / 180));
  });

  it("도형 안 두 줄에 같은 그라데이션 좌표와 그림자를 적용한다", () => {
    const body = textElement({
      text: "첫 줄\n둘째 줄",
      flowShapeId: "rect",
      fillType: "gradient",
      gradientColorStart: "#fff3c2",
      gradientColorEnd: "#ff8a2e",
      gradientDirection: "vertical",
      shadowColor: "#1a0a04",
      shadowOpacity: 0.4,
      shadowBlur: 10,
    });
    const painted = textWithShapeFlow(body, [{
      type: "draw", id: "rect", kind: "rect", points: [10, 20, 310, 220], stroke: "#000", strokeWidth: 2,
    }]);
    render(<StudioKonvaTextNode {...commonProps()} el={painted} />);

    expect(konvaCapture.texts.map((line) => line.text)).toEqual(["첫 줄", "둘째 줄"]);
    for (const line of konvaCapture.texts) {
      expect(line).toMatchObject({
        fillPriority: "linear-gradient",
        fillLinearGradientColorStops: [0, "#fff3c2", 1, "#ff8a2e"],
        shadowColor: "#1a0a04",
        shadowEnabled: true,
        shadowOpacity: 0.4,
        shadowBlur: 10,
      });
    }
    const absoluteEnds = konvaCapture.texts.map((line) => {
      const end = line.fillLinearGradientEndPoint as { x: number; y: number };
      return { x: end.x + Number(line.x), y: end.y + Number(line.y) };
    });
    expect(absoluteEnds[1]).toEqual(absoluteEnds[0]);
  });

  it.each<Partial<TextElement>>([
    { vertical: true },
    { textPath: { shape: "arcUp", curve: 70 } },
    { rubySpans: [{ start: 0, end: 1, ruby: "대" }] },
  ])("현재 조판과 충돌하면 도형 선택을 잠그고 기존 연결을 기억한다 (%j)", (overrides) => {
    const patchEl = vi.fn();
    const flowShapes = [{ id: "rect", kind: "rect", number: 1 }] as const;
    const body = textElement({ flowShapeId: "rect" });
    const view = render(<StudioTextShapeFlowSelect text={{ ...body, ...overrides }} flowShapes={flowShapes} patchEl={patchEl} />);
    const select = screen.getByTestId<HTMLSelectElement>("text-flow-in-shape");
    expect(select.disabled).toBe(true);
    expect(select.value).toBe("rect");
    expect(patchEl).not.toHaveBeenCalled();

    view.rerender(<StudioTextShapeFlowSelect text={body} flowShapes={flowShapes} patchEl={patchEl} />);
    expect(select.disabled).toBe(false);
    expect(select.value).toBe("rect");
    fireEvent.change(select, { target: { value: "" } });
    expect(patchEl).toHaveBeenCalledWith(body.id, { flowShapeId: undefined });
  });

  it("wires ref, selection, editing, snapping, drag patches, and soft-lock lifecycle", () => {
    const target = {
      stopDrag: vi.fn(),
      x: () => 71,
      y: () => 82,
    };
    const props = commonProps({ onInteractionBegin: vi.fn(() => false) });
    render(<StudioKonvaTextNode {...props} el={textElement()} />);

    const node = latest(konvaCapture.texts, "interactive text") as {
      dragBoundFunc: unknown;
      draggable: boolean;
      onDblClick: () => void;
      onDragEnd: (event: { target: typeof target }) => void;
      onDragStart: (event: { target: typeof target }) => void;
      onMouseDown: () => void;
      ref: unknown;
    };
    expect(node.ref).toBe(props.innerRef);
    expect(node.dragBoundFunc).toBe(props.dragBoundFunc);
    expect(node.draggable).toBe(true);

    node.onMouseDown();
    node.onDblClick();
    node.onDragStart({ target });
    node.onDragEnd({ target });

    expect(props.onSelect).toHaveBeenCalledTimes(1);
    expect(props.onEdit).toHaveBeenCalledWith("text-1");
    expect(props.onInteractionBegin).toHaveBeenCalledTimes(1);
    expect(target.stopDrag).toHaveBeenCalledTimes(1);
    expect(props.onPatch).toHaveBeenCalledWith("text-1", { x: 71, y: 82 });
    expect(props.onInteractionEnd).toHaveBeenCalledTimes(1);
  });

  it("stacks horizontal ruby overlays above base text without stealing the transform ref", () => {
    const props = commonProps();
    render(
      <StudioKonvaTextNode
        {...props}
        el={textElement({
          fontSize: 20,
          text: "AB漢字CD",
          // Duck-typed dialogue annotation — not on TextEl, present at runtime.
          ...({
            rubySpans: [{ start: 2, end: 4, ruby: "かんじ" }],
          } as Partial<TextElement>),
        })}
      />,
    );

    const group = latest(konvaCapture.groups, "ruby group");
    expect(group).toMatchObject({
      studioElementId: "text-1",
      width: 220,
      x: 10,
      y: 20,
    });
    expect(group.ref).toBe(props.innerRef);

    const texts = konvaCapture.texts;
    expect(texts).toHaveLength(2);
    expect(texts[0]).toMatchObject({ text: "AB漢字CD", fontSize: 20, x: 0, y: 0, wrap: "none" });
    // 루비는 글자 크기의 0.45배로 «漢字» 위에 놓인다.
    expect(texts[1]).toMatchObject({
      text: "かんじ",
      fontSize: 9,
      listening: false,
      wrap: "none",
    });
    // 폭을 주면 아래 글자보다 긴 루비가 잘린다. 가운데 자리를 셈해서 놓는다.
    expect(texts[1]!.width).toBeUndefined();
    expect(texts[1]!.x).toBeCloseTo(drawnWidth("AB", 20) + (drawnWidth("漢字", 20) - drawnWidth("かんじ", 9)) / 2);
    expect(texts[1]!.y).toBeCloseTo(-9 * 0.9);

    const transformEvent = { target: "ruby-group" };
    (group as { onTransformEnd: (event: unknown) => void }).onTransformEnd(transformEvent);
    expect(props.onCommitTransform).toHaveBeenCalledWith("text-1", 20, transformEvent, {
      minFontSize: 10,
      patchWidth: true,
    });
  });

  it("mounts upright ruby overlays beside vertical text without stealing interactions", () => {
    const props = commonProps();
    render(
      <StudioKonvaTextNode
        {...props}
        el={textElement({
          fontSize: 20,
          text: "漢字",
          vertical: true,
          ...({
            rubySpans: [{ start: 0, end: 2, ruby: "かんじ" }],
          } as Partial<TextElement>),
        })}
      />,
    );

    expect(konvaCapture.texts).toHaveLength(2);
    expect(konvaCapture.texts[0]).toMatchObject({ text: "漢\n字", fontSize: 20 });
    expect(konvaCapture.texts[1]).toMatchObject({
      name: "studio-vertical-ruby",
      text: "か\nん\nじ",
      fontSize: 9,
      listening: false,
      rotation: 0,
      wrap: "none",
    });
    expect(Number(konvaCapture.texts[1]!.x)).toBeGreaterThan(
      Number(konvaCapture.texts[0]!.x) + 20,
    );
    const group = latest(konvaCapture.groups, "vertical ruby group");
    expect(group.ref).toBe(props.innerRef);
    expect(group).toMatchObject({ studioElementId: "text-1", x: 10, y: 20 });
  });

  it("renders tate-chu-yoko with the core horizontal scale in the vertical mount", () => {
    render(
      <StudioKonvaTextNode
        {...commonProps()}
        el={textElement({ fontSize: 20, text: "第12話", vertical: true })}
      />,
    );
    const digits = konvaCapture.texts.find((node) => node.text === "12");
    expect(digits).toBeDefined();
    expect(digits).toMatchObject({ rotation: 0, lineHeight: 1, letterSpacing: 0 });
    expect(Number(digits!.scaleX)).toBeGreaterThan(0);
    expect(Number(digits!.scaleX)).toBeLessThanOrEqual(1);
  });
});

describe("StudioKonvaStickerNode", () => {
  it("preserves sticker attrs and commits transforms with the 16px floor", () => {
    const props = commonProps();
    render(
      <StudioKonvaStickerNode
        {...props}
        el={stickerElement({ opacity: 0.6, skewX: 30, skewY: -15 })}
      />,
    );

    const sticker = latest(konvaCapture.texts, "sticker") as {
      onTransformEnd: (event: unknown) => void;
      ref: unknown;
      skewX: number;
      skewY: number;
    };
    expect(sticker).toMatchObject({
      fontSize: 48,
      opacity: 0.6,
      rotation: 5,
      studioElementId: "sticker-1",
      text: "✨",
      x: 30,
      y: 40,
    });
    expect(sticker.ref).toBe(props.innerRef);
    expect(sticker.skewX).toBeCloseTo(Math.tan((30 * Math.PI) / 180));
    expect(sticker.skewY).toBeCloseTo(Math.tan((-15 * Math.PI) / 180));

    const event = { target: "sticker-node" };
    sticker.onTransformEnd(event);
    expect(props.onCommitTransform).toHaveBeenCalledWith(
      "sticker-1",
      48,
      event,
      { minFontSize: 16 },
    );
  });
});

describe("StudioKonvaTextNode range runs", () => {
  it("drops a smaller span onto the base alphabetic line", () => {
    render(
      <StudioKonvaTextNode
        {...commonProps()}
        el={textElement({
          text: "가나다",
          fontSize: 32,
          letterSpacing: 0,
          rangeFormats: [{ start: 1, end: 2, fontSize: 16 }],
        })}
      />,
    );
    const [first, small, last] = konvaCapture.texts;
    expect([first, small, last].map((node) => [node?.text, node?.fontSize])).toEqual([["가", 32], ["나", 16], ["다", 32]]);
    expect(first!.x).toBe(0);
    expect(small!.x).toBeCloseTo(drawnWidth("가", 32));
    expect(last!.x).toBeCloseTo(drawnWidth("가", 32) + drawnWidth("나", 16));
    // 작은 글자를 크기가 다른 만큼 내려 같은 기준선에 앉힌다.
    expect([first!.y, last!.y]).toEqual([0, 0]);
    expect(small!.y).toBeCloseTo(16 * (0.5 + (BUBBLE_TEXT_MEASURER.baselineEm?.(TEXT_FONT, "bold") ?? 0.36)));
  });

  it("저절로 접힌 글에서도 둘째 줄의 글자에 서식과 루비를 주고, 외곽선과 그림자를 지킨다", () => {
    render(
      <StudioKonvaTextNode
        {...commonProps()}
        el={textElement({
          text: "가나 다라", width: 40, fontSize: 20, lineHeight: 1.5, letterSpacing: 0, align: "left",
          stroke: "#ffffff", strokeWidth: 3, shadowColor: "#000000", shadowOpacity: 0.5,
          rangeFormats: [{ start: 3, end: 4, textColor: "#e11d48" }],
          rubySpans: [{ start: 3, end: 5, ruby: "루비" }],
        })}
      />,
    );
    const [first, tinted, rest, ruby] = konvaCapture.texts;
    expect([first, tinted, rest, ruby].map((node) => node?.text)).toEqual(["가나", "다", "라", "루비"]);
    expect(tinted).toMatchObject({ x: 0, fill: "#e11d48", stroke: "#ffffff", strokeWidth: 3, shadowEnabled: true });
    expect(tinted!.y).toBeCloseTo(Number(first!.y) + 30);
    expect(rest!.y).toBe(tinted!.y);
    expect(Number(ruby!.y)).toBeGreaterThan(Number(first!.y));
    expect(Number(ruby!.y)).toBeLessThan(Number(tinted!.y));
  });

  it("그라데이션 글에서 색을 따로 정한 글자만 그 색으로 그린다", () => {
    render(
      <StudioKonvaTextNode
        {...commonProps()}
        el={textElement({
          text: "가나", fillType: "gradient", gradientColorStart: "#ff0000", gradientColorEnd: "#0000ff",
          rangeFormats: [{ start: 0, end: 1, textColor: "#123456" }],
        })}
      />,
    );
    expect(konvaCapture.texts[0]).toMatchObject({ text: "가", fill: "#123456" });
    expect(konvaCapture.texts[0]).not.toHaveProperty("fillPriority");
    expect(konvaCapture.texts[1]).toMatchObject({ text: "나", fill: undefined, fillPriority: "linear-gradient" });
  });
});

describe("StudioKonvaTextNode paint order", () => {
  it("keeps the outline behind the letters unless the order is fill", () => {
    const view = render(
      <StudioKonvaTextNode
        {...commonProps()}
        el={textElement({ stroke: "#000000", strokeWidth: 4 })}
      />,
    );
    expect(konvaCapture.texts.at(-1)).toMatchObject({ fillAfterStrokeEnabled: true });
    view.rerender(
      <StudioKonvaTextNode
        {...commonProps()}
        el={textElement({ stroke: "#000000", strokeWidth: 4, paintOrder: "fill" })}
      />,
    );
    expect(konvaCapture.texts.at(-1)).toMatchObject({ fillAfterStrokeEnabled: false });
  });
});

describe("StudioKonvaTextNode glyph offsets", () => {
  it("draws each glyph on its own when one leaves its place", () => {
    render(
      <StudioKonvaTextNode
        {...commonProps()}
        el={textElement({
          text: "가나",
          fontSize: 20,
          letterSpacing: 0,
          glyphOffsets: [{ dx: 4, dy: 6 }, { dx: 0, dy: 0 }],
        })}
      />,
    );
    const [moved, still] = konvaCapture.texts;
    expect(moved).toMatchObject({ text: "가", x: 4, y: -6 });
    expect(still).toMatchObject({ text: "나", y: 0 });
    expect(still!.x).toBeCloseTo(drawnWidth("가", 20));
  });
});
