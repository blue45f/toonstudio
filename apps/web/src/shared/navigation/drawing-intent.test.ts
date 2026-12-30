import { describe, expect, it } from "vitest";

import { drawingPanelHref, matchDrawingPanel, paletteDrawingIntent, readDrawingIntent, readDrawingPanel } from "./drawing-intent";

describe("검색에서 선택한 도구로 캔버스 열기", () => {
  it.each([
    ["tool-pen", "pen", "draw"],
    ["tool-eraser", "eraser", "draw"],
    ["tool-fill", "fill", "draw"],
    ["tool-eyedropper", "eyedropper", "draw"],
    ["tool-select", "select", "select"],
    ["tool-lasso", "lasso", "select"],
    ["tool-marquee", "rect", "select"],
    ["tool-marquee-circle", "circle", "select"],
    ["tool-hand", "hand", "select"],
    ["tool-zoom", "zoom", "draw"],
    ["tool-vector-eraser", "vector-eraser", "draw"],
    ["tool-quick-menu", "quick-access", "draw"],
    ["tool-layers", "layers", "draw"],
    ["tool-work-panel", "properties", "draw"],
    ["tool-text", "bubble", "draw"],
  ])("%s 도구와 기본 모드가 함께 전달된다", (id, expected, start) => {
    const intent = paletteDrawingIntent(id);
    expect(intent).toBe(expected);
    if (!intent) throw new Error(id);
    const url = new URL(drawingPanelHref(intent), "https://example.test");
    expect(url.pathname).toBe("/studio/canvas");
    expect(url.searchParams.get("startTool")).toBe(start);
    expect(readDrawingIntent(url.searchParams)).toBe(expected);
    expect(readDrawingPanel(url.searchParams)).toBe(expected === "bubble" ? expected : null);
  });

  it.each(["toString", "__proto__", "tool-delete", "file.export", "tool-pen "])(
    "%s 명령은 도구로 넘기지 않는다", id => expect(paletteDrawingIntent(id)).toBeNull(),
  );
});

describe("원고의 삽입 도구 검색", () => {
  it.each([
    ["말풍선 넣고 싶어", "bubble"], ["ㅁ ㅍ ㅅ", "bubble"], ["말풍선을 그려 주세요!", "bubble"],
    ["말풍선 추가해 줘", "bubble"], ["Add a speech bubble", "bubble"],
    ["컷 나누는 법", "cut"], ["컷을 나눠 줘", "cut"], ["컷 분할", "cut"], ["Split panels", "cut"],
  ])("‘%s’에서 도구와 실행 주소를 함께 찾는다", (text, expected) => {
    const panel = matchDrawingPanel(text);
    expect(panel).toBe(expected);
    if (panel === null) throw new Error("도구 누락");
    const target = new URL(drawingPanelHref(panel), "https://example.test");
    expect(target.pathname).toBe("/studio/canvas");
    expect(target.searchParams.get("startTool")).toBe("draw");
    expect(readDrawingPanel(target.searchParams)).toBe(expected);
  });

  it.each(["", "컷", "말풍선 지우기", "말풍선 소재", "레이어 나누기", "말풍선 복사", "ㄱ", "preview panels"])(
    "‘%s’에는 삽입 도구를 제안하지 않는다", text => expect(matchDrawingPanel(text)).toBeNull(),
  );

  it.each(["", "openTool=", "openTool=cut&openTool=cut", "openTool=bubble&openTool=cut",
    "openTool=export", "openTool=Cut", "openTool=cut%20", "startTool=bubble", "openTool=delete"])(
    "모르는 도구나 중복 요청은 무시한다 · %s", search => {
      expect(readDrawingPanel(new URLSearchParams(search))).toBeNull();
      expect(readDrawingIntent(new URLSearchParams(search))).toBeNull();
    },
  );
});
