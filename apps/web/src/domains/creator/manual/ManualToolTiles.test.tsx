// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { MANUAL_TOOLS } from "./manual-tools";
import { ManualToolTiles } from "./ManualToolTiles";

describe("ManualToolTiles", () => {
  it("도구마다 장면 타일이 하나씩 있고, 누르면 그 자리에서 쓰는 법 한 줄이 열리고 다시 누르면 닫힌다", () => {
    const { container } = render(<MemoryRouter><ManualToolTiles /></MemoryRouter>);
    expect(container.querySelectorAll(".picture-tile")).toHaveLength(MANUAL_TOOLS.length);
    expect(new Set(MANUAL_TOOLS.map((tool) => tool.scene)).size).toBe(MANUAL_TOOLS.length);
    const fill = screen.getByRole("button", { name: "채우기" });
    fireEvent.click(fill);
    expect(fill.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector("figcaption")?.textContent).toContain("닫힌 칸을 눌러 채워요");
    fireEvent.click(fill);
    expect(container.querySelector("figcaption")).toBeNull();
  });
});
