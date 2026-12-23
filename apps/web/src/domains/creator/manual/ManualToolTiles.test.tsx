// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { MANUAL_TOOLS } from "./manual-tools";
import { ManualToolTiles } from "./ManualToolTiles";

afterEach(cleanup);

describe("ManualToolTiles", () => {
  it("도구마다 장면 타일이 하나씩 있고, 누르면 그 자리에서 쓰는 법 한 줄이 열리고 다시 누르면 닫힌다", () => {
    const { container } = render(<MemoryRouter><ManualToolTiles group="main" /></MemoryRouter>);
    // 자주 하는 일 열두 가지는 저마다 다른 정물 그림이다.
    const arts = [...container.querySelectorAll(".picture-tile img")].map((image) => image.getAttribute("src"));
    expect(arts).toHaveLength(12);
    expect(new Set(arts).size).toBe(12);
    expect(arts.every((src) => src?.startsWith("/brand/ink-tide/tools/"))).toBe(true);
    expect(new Set(MANUAL_TOOLS.map((tool) => tool.scene)).size).toBe(MANUAL_TOOLS.length);
    const fill = screen.getByRole("button", { name: "채우기" });
    fireEvent.click(fill);
    expect(fill.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("figcaption")?.textContent).toContain("닫힌 칸을 눌러 채워요");
    fireEvent.click(fill);
    expect(container.querySelector("figcaption")).toBeNull();
  });

  it("두 묶음을 합치면 도구가 하나도 빠지지 않는다", () => {
    const { container } = render(<MemoryRouter><ManualToolTiles group="main" /><ManualToolTiles group="more" /></MemoryRouter>);
    expect(container.querySelectorAll(".picture-tile")).toHaveLength(MANUAL_TOOLS.length);
  });
});
