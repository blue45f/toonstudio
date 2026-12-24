import { describe, expect, it } from "vitest";

import {
  applyDialogueFormatPatch,
  convertTextElementsToBubbles,
  countConvertibleTextElements,
} from "./studio-dialogue-format";

import { studioElementToCrdtSceneElement } from "../live/studio-crdt-page-bridge";
import { captureLayerComp } from "../layer/studio-layer-comps";
import { createEmptyAnimationTimelineDoc } from "../timeline/anim-tracks";

import type { DialogueElementLike, DialoguePageLike } from "./studio-dialogue-batch";
import type { PageState } from "../project/page-state";
import type { BubbleEl, El, ImageEl, TextEl } from "../studio-element-model";

type RichDialogueElement = DialogueElementLike & Record<string, unknown>;

function fixture(): DialoguePageLike[] {
  const elementsP1: RichDialogueElement[] = [
    { id: "frame", type: "frame", x: 0, y: 0, width: 700, height: 800 },
    {
      id: "t1",
      type: "text",
      text: "첫 대사",
      x: 40,
      y: 40,
      width: 200,
      fontSize: 22,
      fill: "#111111",
    },
    {
      id: "t2",
      type: "text",
      text: "둘째",
      x: 50,
      y: 200,
      width: 180,
      fontSize: 18,
      fill: "#222222",
      locked: true,
    },
    {
      id: "b1",
      type: "bubble",
      variant: "speech",
      text: "말풍선",
      x: 80,
      y: 320,
      width: 160,
      height: 90,
      fill: "#ffffff",
      textFill: "#000000",
      fontSize: 20,
    },
  ];
  const elementsP2: RichDialogueElement[] = [
    {
      id: "t3",
      type: "text",
      text: "다른 페이지",
      x: 20,
      y: 30,
      width: 220,
      fontSize: 16,
      fill: "#333333",
    },
  ];
  return [
    { id: "p1", elements: elementsP1 },
    { id: "p2", elements: elementsP2 },
  ];
}

describe("applyDialogueFormatPatch", () => {
  it("formats multi-selected text and bubbles in one document pass", () => {
    const source = fixture();
    const next = applyDialogueFormatPatch(source, {
      elementIds: ["t1", "b1", "t3", "missing"],
      patch: {
        fontSize: 28,
        fontStyle: "bold",
        textColor: "#aa0000",
        align: "center",
        vertical: true,
      },
    });

    expect(next).not.toBe(source);
    expect(next[0].elements.find((el) => el.id === "t1")).toMatchObject({
      fontSize: 28,
      fontStyle: "bold",
      fill: "#aa0000",
      align: "center",
      vertical: true,
    });
    expect(next[0].elements.find((el) => el.id === "b1")).toMatchObject({
      fontSize: 28,
      fontStyle: "bold",
      textFill: "#aa0000",
      align: "center",
      vertical: true,
    });
    expect(next[1].elements.find((el) => el.id === "t3")).toMatchObject({
      fontSize: 28,
      fill: "#aa0000",
    });
    // Unselected / non-dialogue keep identity
    expect(next[0].elements.find((el) => el.id === "frame")).toBe(
      source[0].elements.find((el) => el.id === "frame")
    );
  });

  it("skips locked dialogue and returns the same reference when nothing changes", () => {
    const source = fixture();
    const lockedOnly = applyDialogueFormatPatch(source, {
      elementIds: ["t2"],
      patch: { fontSize: 40 },
    });
    expect(lockedOnly).toBe(source);

    const empty = applyDialogueFormatPatch(source, {
      elementIds: [],
      patch: { fontSize: 40 },
    });
    expect(empty).toBe(source);

    const invalid = applyDialogueFormatPatch(source, {
      elementIds: ["t1"],
      patch: { fontSize: Number.NaN },
    });
    expect(invalid).toBe(source);
  });

  it("can include locked elements when requested", () => {
    const source = fixture();
    const next = applyDialogueFormatPatch(source, {
      elementIds: ["t2"],
      patch: { fontSize: 36 },
      includeLocked: true,
    });
    expect(next[0].elements.find((el) => el.id === "t2")).toMatchObject({ fontSize: 36 });
  });
});

describe("convertTextElementsToBubbles", () => {
  it("converts free text to bubbles, preserves content, and leaves bubbles alone", () => {
    const source = fixture();
    const next = convertTextElementsToBubbles(source, {
      elementIds: ["t1", "b1", "t3"],
      variant: "thought",
    });

    expect(next).not.toBe(source);
    const converted = next[0].elements.find((el) => el.id === "t1");
    expect(converted).toMatchObject({
      type: "bubble",
      variant: "thought",
      text: "첫 대사",
      x: 40,
      y: 40,
      fontSize: 22,
      textFill: "#111111",
      fill: "#ffffff",
    });
    expect(typeof converted?.height).toBe("number");
    expect((converted?.height as number) >= 64).toBe(true);
    // Existing bubble untouched by identity
    expect(next[0].elements.find((el) => el.id === "b1")).toBe(
      source[0].elements.find((el) => el.id === "b1")
    );
    expect(next[1].elements.find((el) => el.id === "t3")).toMatchObject({
      type: "bubble",
      variant: "thought",
      text: "다른 페이지",
    });
  });

  it("skips locked text and fails closed on duplicate replacement ids", () => {
    const source = fixture();
    expect(
      convertTextElementsToBubbles(source, { elementIds: ["t2"], variant: "speech" })
    ).toBe(source);

    const collision = convertTextElementsToBubbles(source, {
      elementIds: ["t1"],
      idMap: { t1: "b1" },
    });
    expect(collision).toBe(source);
  });

  it("countConvertibleTextElements reports only unlocked free text", () => {
    const source = fixture();
    expect(countConvertibleTextElements(source, ["t1", "t2", "b1", "t3"])).toBe(2);
    expect(countConvertibleTextElements(source, ["t1", "t2"], true)).toBe(2);
  });

  it("round-trips through JSON like a project save/reload without silent loss", () => {
    const source = fixture();
    const next = convertTextElementsToBubbles(source, {
      elementIds: ["t1"],
      variant: "speech",
    });
    const reloaded = JSON.parse(JSON.stringify(next)) as DialoguePageLike[];
    const bubble = reloaded[0].elements.find((el) => el.id === "t1");
    expect(bubble).toMatchObject({
      type: "bubble",
      variant: "speech",
      text: "첫 대사",
      textFill: "#111111",
    });
    expect(reloaded[0].elements.some((el) => el.id === "t1" && el.type === "text")).toBe(false);
  });
});

/** 글자가 가질 수 있는 속성을 모두 적은 글자. 요소 모델에 속성이 늘면 형식 검사가 여기에도 적으라고 한다. */
const FULL_TEXT: Required<TextEl> = {
  id: "line", type: "text", text: "첫 대사", x: 40, y: 50, width: 200, fontSize: 22, fill: "#123456", rotation: 5, font: "Pretendard", stroke: "#ffffff", strokeWidth: 3,
  paintOrder: "fill", letterSpacing: 2, lineHeight: 1.4, vertical: false, align: "left", fontStyle: "bold", shadowColor: "#000000", shadowBlur: 4, shadowOffsetX: 1, shadowOffsetY: 2,
  shadowOpacity: 0.5, fillType: "gradient", gradientColorStart: "#ff0000", gradientColorEnd: "#0000ff", gradientDirection: "vertical",
  gradient: { type: "linear", angleDeg: 90, stops: [{ offset: 0, color: "#ff0000" }, { offset: 1, color: "#0000ff" }] }, textPath: { shape: "arcUp", curve: 40 },
  wrapInBox: true, flowInsideCircle: true, flowEllipseHeight: 90, flowInsideTriangle: true, flowShapeId: "shape", flowShiftX: 3, flowShiftY: 4, baselineShift: 2,
  dominantBaseline: "central", alignmentBaseline: "hanging", glyphOffsets: [{ dx: 1, dy: 2 }], dynamicText: true, rubySpans: [{ start: 0, end: 1, ruby: "첫" }],
  rangeFormats: [{ start: 2, end: 4, fontSize: 30 }], stickyNotePresetId: "mint", stickyNoteFill: "#bbf7d0", sfxPresetId: "sfx-kwang", skewX: 6, skewY: 7,
  textBackgroundEnabled: true, textBackgroundColor: "#fff3c4", textBackgroundAlpha: 0.6, textBackgroundPaddingPx: 10, textHorizontalRatio: 120, textVerticalRatio: 90,
};

describe("글자를 말풍선으로 바꾼 결과", () => {
  const convert = <P extends DialoguePageLike>(pages: readonly P[], elementIds: readonly string[], idMap?: ReadonlyMap<string, string>) =>
    convertTextElementsToBubbles(pages, { elementIds, variant: "speech", idMap }) as readonly P[];
  const pageOf = (elements: El[], extra: Partial<PageState> = {}): PageState => ({ id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements, ...extra });

  it("글자 전용 속성을 남기지 않아 실시간 문서가 받고, 말풍선도 쓰는 서식은 그대로 옮긴다", () => {
    const [page] = convert([pageOf([{ ...FULL_TEXT, name: "대사", opacity: 0.8, frameClipId: "panel" }])], ["line"]);
    const bubble = page?.elements[0];
    expect(studioElementToCrdtSceneElement("page-1", bubble as El).payload).toMatchObject({ type: "bubble" });
    expect(bubble).toEqual({
      id: "line", type: "bubble", variant: "speech", text: "첫 대사", x: 40, y: 50, width: 200, height: expect.any(Number), fill: "#ffffff", textFill: "#123456", rotation: 5,
      font: "Pretendard", fontSize: 22, lineHeight: 1.4, vertical: false, align: "left", fontStyle: "bold", stroke: "#ffffff", strokeWidth: 3,
      shadowColor: "#000000", shadowBlur: 4, shadowOffsetX: 1, shadowOffsetY: 2, shadowOpacity: 0.5,
      rubySpans: FULL_TEXT.rubySpans, rangeFormats: FULL_TEXT.rangeFormats, dynamicText: true, textHorizontalRatio: 120, textVerticalRatio: 90, name: "대사", opacity: 0.8, frameClipId: "panel",
    });
  });

  it("새 ID를 주면 그 글자를 가리키던 꼬리·콤프·번역·검수·타임라인이 따라간다", () => {
    const line: El = { ...FULL_TEXT, name: "대사" }, other: TextEl = { id: "other", type: "text", text: "둘째", x: 0, y: 0, width: 80, fontSize: 20, fill: "#111111", rotation: 0 };
    const pointing: BubbleEl = { id: "pointing", type: "bubble", variant: "speech", text: "너!", x: 0, y: 0, width: 80, height: 60, fill: "#ffffff", textFill: "#111111", rotation: 0, tailAnchorId: "line", extraTailAnchorIds: ["other", "line"] };
    const art: ImageEl = { id: "art", type: "image", src: "data:image/png;base64,", x: 0, y: 0, width: 10, height: 10, rotation: 0 };
    const elements = [line, other, pointing, art];
    const keyframes = [{ frameIndex: 0, frame: { id: "frame", src: "", delayMs: 100 } }] as never;
    const page = pageOf(elements, {
      layerComps: [captureLayerComp("밤", elements.map(({ id }) => ({ id, visible: id !== "line", opacity: 1 })))],
      dialogueI18n: { line: { source: "첫 대사", en: "First line" }, other: { source: "둘째", en: "Second" } },
      dialogueReview: { line: { en: "approved" } },
      animTimeline: { ...createEmptyAnimationTimelineDoc(), tracks: { line: keyframes, art: keyframes } },
    });
    const untouched = { ...pageOf([{ ...other, id: "elsewhere" }]), id: "page-2" };
    const [next, second] = convert([page, untouched], ["line"], new Map([["line", "bubble"]]));

    expect(next?.elements.map(({ id, type }) => [id, type])).toEqual([["bubble", "bubble"], ["other", "text"], ["pointing", "bubble"], ["art", "image"]]);
    expect(next?.elements[2]).toMatchObject({ tailAnchorId: "bubble", extraTailAnchorIds: ["other", "bubble"] });
    expect(Object.keys(next?.layerComps?.[0]?.layerStates ?? {}).toSorted()).toEqual(["art", "bubble", "other", "pointing"]);
    expect(next?.layerComps?.[0]?.layerStates.bubble).toEqual({ ...page.layerComps?.[0]?.layerStates.line, layerId: "bubble" });
    expect(next?.dialogueI18n).toEqual({ bubble: { source: "첫 대사", en: "First line" }, other: { source: "둘째", en: "Second" } });
    expect(next?.dialogueReview).toEqual({ bubble: { en: "approved" } });
    expect(next?.animTimeline).toEqual({ ...page.animTimeline, tracks: { bubble: keyframes, art: keyframes } });
    // 상관없는 요소와 쪽은 같은 객체로 남아 다시 그리거나 보내지 않는다.
    expect([next?.elements[1], next?.elements[3], second]).toEqual([other, art, untouched]);
    expect(next?.elements[1]).toBe(other); expect(next?.elements[3]).toBe(art); expect(second).toBe(untouched);
    expect(page.elements[0]).toBe(line); expect(page.dialogueI18n).toHaveProperty("line");
  });

  it("ID를 유지하면 페이지의 기록은 건드리지 않고, 페이지에 없던 기록을 만들지 않는다", () => {
    const page = pageOf([FULL_TEXT], { dialogueI18n: { line: { source: "첫 대사" } } });
    const [same] = convert([page], ["line"]);
    expect(same?.dialogueI18n).toBe(page.dialogueI18n);
    const [bare] = convert([pageOf([FULL_TEXT])], ["line"], new Map([["line", "bubble"]]));
    expect(Object.keys(bare ?? {}).toSorted()).toEqual(Object.keys(pageOf([])).toSorted());
  });

  it("읽을 수 없는 레이어 콤프는 지우지 않고 그대로 둔다", () => {
    const broken = [{ id: "comp" }] as never;
    const [next] = convert([pageOf([FULL_TEXT], { layerComps: broken })], ["line"], new Map([["line", "bubble"]]));
    expect(next?.layerComps).toBe(broken);
  });
});
