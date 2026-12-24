// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { styledBubblePolygonPathData } from "../lettering/studio-bubble-outline-style";
import { bubblePathDataMulti, burstStarPathData, thoughtTailDots } from "../lettering/studio-bubble-path";
import { BUBBLE_TEXT_MEASURER } from "../lettering/studio-bubble-text-runtime";
import { layoutStudioBubbleWords, resolveStudioBubbleWords } from "../lettering/studio-bubble-words";
import { studioTextLines } from "../lettering/studio-element-lines";
import { buildThumbNodes, type ThumbElement, type ThumbNode } from "../studio-page-thumbs";

import type { StudioLineLayout } from "../lettering/studio-line-layout";
import type { BubbleEl, TextEl } from "../studio-element-model";

const nodesOf = (element: Partial<ThumbElement> & Record<string, unknown>) =>
  buildThumbNodes({ id: "p", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: [element as unknown as ThumbElement] }, { minStroke: 1 }).nodes;
type Of<Kind extends ThumbNode["kind"]> = Extract<ThumbNode, { kind: Kind }>;
const only = <Kind extends ThumbNode["kind"]>(nodes: readonly ThumbNode[], kind: Kind) => nodes.filter((node): node is Of<Kind> => node.kind === kind);
const written = ({ lines }: StudioLineLayout) => lines.map(({ pieces }) => pieces.map(({ text }) => text).join("").trimEnd());

const LONG = "오늘은 정말 긴 하루였어. 그래도 네가 있어서 다행이야!";
const text = (extra: Partial<TextEl> = {}) => ({ id: "t", type: "text", text: LONG, x: 100, y: 200, width: 260, fontSize: 32, lineHeight: 1.4, fill: "#111111", rotation: 0, font: "Pretendard", ...extra });
const bubble = (extra: Partial<BubbleEl> = {}) => ({
  id: "b", type: "bubble", variant: "speech", text: LONG, x: 40, y: 60, width: 300, height: 200, fill: "#ffffff", textFill: "#222222", rotation: 0, fontSize: 28, font: "Pretendard", ...extra,
});

describe("목록 썸네일의 글", () => {
  it("상자 폭에서 저절로 접힌 줄을 캔버스와 같은 곳에서 나눈다", () => {
    const [node] = only(nodesOf(text()), "text");
    const layout = studioTextLines(text() as unknown as TextEl, "Pretendard", BUBBLE_TEXT_MEASURER);
    expect(written(layout).length).toBeGreaterThan(1);
    expect(node!.lines).toEqual(written(layout));
    expect(node!.lineStep).toBeCloseTo(32 * 1.4, 1);
    expect(node!.y).toBeCloseTo(200 + layout.lines[0]!.pieces[0]!.baseline, 1);
  });

  it("말풍선 대사를 말풍선 안에서 접고, 줄여 넣은 글자 크기와 정렬까지 캔버스를 따른다", () => {
    for (const extra of [{}, { align: "left" as const }, { autoShrinkText: true, height: 90 }, { dynamicText: true }]) {
      const el = bubble(extra) as unknown as BubbleEl;
      const words = resolveStudioBubbleWords(el, "soft", BUBBLE_TEXT_MEASURER);
      const { layout, lift } = layoutStudioBubbleWords(el.text, words, BUBBLE_TEXT_MEASURER);
      const [node] = only(nodesOf(bubble(extra)), "text");
      expect(node!.lines).toEqual(written(layout));
      expect(node!.fontSize).toBe(words.fontSize);
      expect(node!.anchor).toBe(extra.align === "left" ? "start" : "middle");
      expect(node!.x).toBeCloseTo(extra.align === "left" ? words.left : words.left + words.textWidth / 2, 1);
      expect(node!.y).toBeCloseTo(words.top + lift + layout.lines[0]!.pieces[0]!.baseline, 1);
    }
  });

  it("세로쓰기는 열로 세워 쓰고 오른쪽 열부터 놓는다", () => {
    const columns = only(nodesOf(text({ text: "세로로 쓴 긴 글", vertical: true, width: 130, lineHeight: undefined })), "text");
    expect(columns.length).toBeGreaterThan(1);
    expect(columns[0]!.lines.slice(0, 3)).toEqual(["세", "로", "로"]);
    const left = (node: Of<"text">) => Number([...(node.transform ?? "").matchAll(/translate\(([\d.]+)/gu)].at(-1)?.[1]);
    expect(left(columns[0]!)).toBeGreaterThan(left(columns.at(-1)!));
    const spoken = only(nodesOf(bubble({ text: "세로 대사", vertical: true })), "text");
    expect(spoken[0]!.lines[0]).toBe("세");
  });

  it("글자의 배경 상자와 스티키 노트의 카드를 깔고, 장평을 준 글자는 그만큼 좁힌다", () => {
    const boxed = nodesOf(text({ textBackgroundEnabled: true, textBackgroundColor: "#ffe4ef", textBackgroundPaddingPx: 10, textHorizontalRatio: 80 }));
    const [box] = only(boxed, "rect");
    expect(boxed[0]).toBe(box);
    expect(box).toMatchObject({ fill: "#ffe4ef", x: 90, y: 190, w: 260 * 0.8 + 20 });
    expect(only(boxed, "text")[0]!.transform).toContain("scale(0.8 1)");
    const upright = nodesOf(text({ text: "세로로 쓴 긴 글", vertical: true, width: 130, lineHeight: 1.5, textBackgroundEnabled: true, textBackgroundPaddingPx: 6 }));
    // 캔버스의 상자는 글자 칸에 맞는다. 첫 열과 끝 열의 바깥 여백은 들어가지 않는다.
    const columns = only(upright, "text").length;
    expect(only(upright, "rect")[0]).toMatchObject({ x: 100 + (48 - 32) / 2 - 6, w: 48 * (columns - 1) + 32 + 12 });
    const [card] = only(nodesOf(text({ stickyNoteFill: "#fff59d" })), "rect");
    expect(card).toMatchObject({ fill: "#fff59d", rx: 4 });
  });

  it("그라데이션 글자는 정한 색 가운데 첫 색으로 쓴다", () => {
    const stops = [{ offset: 0, color: "#7b1fa2" }, { offset: 1, color: "#ffd54f" }];
    const fillOf = (extra: Record<string, unknown>) => only(nodesOf({ ...text(), fillType: "gradient", ...extra }), "text")[0]!.fill;
    expect(fillOf({ gradientColorStart: "#ff3b30", gradient: { type: "linear", angle: 90, stops } })).toBe("#7b1fa2");
    expect(fillOf({ gradientColorStart: "#00897b" })).toBe("#00897b");
  });

  it("긴 글은 열두 줄까지만 쓰고 이어진다고 표시한다", () => {
    const [node] = only(nodesOf(text({ text: Array.from({ length: 30 }, (_, index) => `${index + 1}줄`).join("\n") })), "text");
    expect(node!.lines).toHaveLength(12);
    expect(node!.lines.at(-1)).toBe("12줄…");
  });
});

describe("목록 썸네일의 말풍선 윤곽", () => {
  const OUTLINE = [10, 60, 60, 10, 150, 26, 250, 6, 272, 80, 236, 150, 170, 140, 150, 200, 120, 144, 40, 156];

  it("직접 만든 윤곽(다듬은 모양, 곡선·꺾임·번개 꼬리)을 그대로 그린다", () => {
    const [body] = only(nodesOf(bubble({ variant: "shout", customShapePoints: OUTLINE })), "path");
    expect(body!.d).toBe("M 10 60 L 60 10 L 150 26 L 250 6 L 272 80 L 236 150 L 170 140 L 150 200 L 120 144 L 40 156 Z");
    const [rough] = only(nodesOf(bubble({ customShapePoints: OUTLINE, outlineStyle: "rough", strokeWidth: 3 })), "path");
    expect(rough!.d).toBe(styledBubblePolygonPathData(OUTLINE, "rough", "b", 3));
  });

  it("망가진 윤곽은 캔버스처럼 기본 모양으로 돌아간다", () => {
    const plain = only(nodesOf(bubble()), "path")[0]!.d;
    expect(only(nodesOf(bubble({ customShapePoints: [1, 2, 3] })), "path")[0]!.d).toBe(plain);
  });

  it("덧붙인 꼬리, 생각 방울, 가시 수와 깊이, 상자형을 캔버스와 같게 그린다", () => {
    const tail = { direction: "top" as const, ratio: 0.7, length: 40, base: 20, side: "center" as const, bend: 0 };
    const [two] = only(nodesOf(bubble({ tail: "none", extraTails: [tail] })), "path");
    expect(two!.d).toBe(bubblePathDataMulti(300, 200, 24, [tail]));
    const thought = nodesOf(bubble({ variant: "thought", tail: "right", tailDirection: "bottom" }));
    const dots = thoughtTailDots({ width: 300, height: 200, direction: "bottom", mirror: "right", ratio: undefined, length: undefined });
    expect(only(thought, "ellipse").map(({ cx, cy }) => [cx, cy])).toEqual(dots.map(({ x, y }) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]));
    const [star] = only(nodesOf(bubble({ variant: "shout", starPoints: 12, starAmplitude: 0.8 })), "path");
    expect(star!.d).toBe(burstStarPathData(300, 200, 12, 68 * 0.8, 68));
    const box = nodesOf(bubble({ variant: "box" }));
    expect(only(box, "rect")[0]).toMatchObject({ w: 300, h: 200, rx: 6 });
    expect(only(box, "path")).toHaveLength(0);
  });

  it("겁먹은 말풍선의 테두리와 바탕은 캔버스와 같은 색이다", () => {
    expect(only(nodesOf(bubble({ variant: "scared" })), "path")[0]).toMatchObject({ stroke: "#2563eb", fill: "#f5f3ff" });
  });
});
