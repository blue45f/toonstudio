import { describe, expect, it } from "vitest";

import { canColorStudioLayer, colorStudioLayerRows, getStudioColoredLayers, isStudioLayerColored, openStudioColoredPage, registerStudioLayerColorPainter, showStudioLayersInOwnColor, withStudioLayerColor } from "./studio-layer-view-color";

import type { El } from "../studio-element-model";

const LAYERS = [{ id: "a", groupId: "sketch" }, { id: "b", groupId: "sketch" }, { id: "ink", groupId: "line" }, { id: "ink-2", groupId: "line" }, { id: "loose" }];
const none: ReadonlySet<string> = new Set();
const seen = (colored: ReadonlySet<string>, extra: readonly { id: string; groupId?: string }[] = []) =>
  [...LAYERS, ...extra].filter((layer) => isStudioLayerColored(colored, layer)).map(({ id }) => id);

describe("화면에서만 파랗게 볼 레이어", () => {
  it("고른 것만 파랗게 보고, 다시 고르면 원래 색으로 돌아온다", () => {
    const on = withStudioLayerColor(none, ["ink", "loose"], true, LAYERS);
    expect(seen(on)).toEqual(["ink", "loose"]);
    expect(seen(withStudioLayerColor(on, ["ink"], false, LAYERS))).toEqual(["loose"]);
    expect(seen(none)).toEqual([]);
  });

  it("폴더에 든 것을 모두 고르면 그 폴더에 이어 그은 획도 파랗게 보인다. 일부만 고르면 고른 것만이다", () => {
    const stroke = { id: "c", groupId: "sketch" };
    expect(seen(withStudioLayerColor(none, ["a", "b"], true, LAYERS), [stroke])).toEqual(["a", "b", "c"]);
    expect(seen(withStudioLayerColor(none, ["a"], true, LAYERS), [stroke])).toEqual(["a"]);
  });

  it("폴더째 파랗게 보던 것 가운데 하나를 끄면 나머지는 파란 채로 남는다", () => {
    const folder = withStudioLayerColor(none, ["a", "b"], true, LAYERS);
    const one = withStudioLayerColor(folder, ["a"], false, LAYERS);
    expect(seen(one)).toEqual(["b"]);
    expect(seen(withStudioLayerColor(one, ["b"], false, LAYERS))).toEqual([]);
  });

  it("페이지마다 따로 기억한다. 다른 페이지에 같은 ID의 폴더가 있어도 파랗게 보이지 않는다", () => {
    openStudioColoredPage("first");
    colorStudioLayerRows(["a", "b"], true, LAYERS);
    openStudioColoredPage("second");
    expect(seen(getStudioColoredLayers())).toEqual([]);
    colorStudioLayerRows(["ink"], true, LAYERS);
    openStudioColoredPage("first");
    expect(seen(getStudioColoredLayers())).toEqual(["a", "b"]);
    openStudioColoredPage("second");
    expect(seen(getStudioColoredLayers())).toEqual(["ink"]);
  });

  it("다른 원고의 같은 페이지/레이어 ID에는 보기 색을 이어 주지 않는다", () => {
    openStudioColoredPage("same-page", "first-work");
    colorStudioLayerRows(["a", "b"], true, LAYERS);
    openStudioColoredPage("same-page", "second-work");
    expect(seen(getStudioColoredLayers())).toEqual([]);
  });

  it("색 뽑기 준비가 실패해도 다른 페인터와 중첩 횟수를 원래대로 복구한다", () => {
    let color = false;
    const remove = registerStudioLayerColorPainter((own) => { color = own; });
    const removeFail = registerStudioLayerColorPainter((own) => { if (own) throw new Error("cache error"); });
    try {
      expect(showStudioLayersInOwnColor).toThrow("cache error");
      expect(color).toBe(false);
      removeFail();
      const restore = showStudioLayersInOwnColor();
      expect(color).toBe(true);
      restore();
      restore();
      expect(color).toBe(false);
    } finally { remove(); removeFail(); }
  });

  it("보정, 지우개 획, 컷에는 색을 입혀 볼 그림이 없다", () => {
    const can = (element: object) => canColorStudioLayer({ id: "x", ...element } as El);
    expect([can({ type: "draw", mode: "pen" }), can({ type: "image" }), can({ type: "text" }), can({ type: "bubble" }), can({ type: "speedLines" })]).toEqual([true, true, true, true, true]);
    expect([can({ type: "draw", mode: "eraser" }), can({ type: "image", adjustmentLayer: {} }), can({ type: "adjustment" }), can({ type: "frame" })]).toEqual([false, false, false, false]);
  });
});
