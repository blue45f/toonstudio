// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PlazaPersonGlyph } from "./PlazaPersonGlyph";

afterEach(cleanup);

function glyph(ui: React.ReactElement) {
  const { container } = render(ui);
  const root = container.firstElementChild as HTMLElement;
  return {
    root,
    outer: root.querySelector("[data-plaza-glyph-ring='outer']"),
    inner: root.querySelector("[data-plaza-glyph-ring='inner']"),
    marker: root.querySelector("[data-plaza-glyph-marker='now']"),
  };
}

describe("PlazaPersonGlyph — 상태는 표지 유무로 가른다", () => {
  it("지금 가능 = 실선 고리 + 사각 표지", () => {
    const g = glyph(<PlazaPersonGlyph roleCode="001.003" availability="now" />);
    expect(g.marker).not.toBeNull();
    expect(g.inner).toBeNull();
    expect(g.outer?.getAttribute("stroke-dasharray")).toBeNull();
    expect(g.outer?.getAttribute("stroke-width")).toBe("1.5");
    expect(g.root.getAttribute("aria-hidden")).toBe("true");
  });

  it("일정 맞춰 = 실선 고리, 표지 없음", () => {
    const g = glyph(<PlazaPersonGlyph roleCode="001.003" availability="with-notice" />);
    expect(g.marker).toBeNull();
    expect(g.inner).toBeNull();
  });

  it("마감 중 = 이중 고리(같은 굵기)", () => {
    const g = glyph(<PlazaPersonGlyph roleCode="001.003" availability="on-deadline" />);
    expect(g.inner).not.toBeNull();
    expect(g.inner?.getAttribute("stroke-width")).toBe(g.outer?.getAttribute("stroke-width"));
    expect(g.marker).toBeNull();
  });

  it("10–30분 전 소식 = 끊긴 고리 + 흐림", () => {
    const g = glyph(<PlazaPersonGlyph roleCode="001.003" availability="now" freshness="recent" />);
    expect(g.outer?.getAttribute("stroke-dasharray")).toBeTruthy();
    expect(g.root.style.opacity).toBe("0.7");
    expect(g.root.dataset.freshness).toBe("recent");
  });

  it("예시 = 점선 고리, 나 = 채운 원(고리 없음)", () => {
    expect(glyph(<PlazaPersonGlyph roleCode="001.003" availability="now" kind="example" />).outer?.getAttribute("stroke-dasharray")).toBe("4 3");
    const me = glyph(<PlazaPersonGlyph roleCode={null} availability={null} kind="me" />);
    expect(me.outer).toBeNull();
    expect(me.root.dataset.plazaGlyph).toBe("me");
  });

  it("크기를 따른다", () => {
    const g = glyph(<PlazaPersonGlyph roleCode="001.008" availability="now" size={28} />);
    expect(g.root.style.width).toBe("28px");
  });
});
