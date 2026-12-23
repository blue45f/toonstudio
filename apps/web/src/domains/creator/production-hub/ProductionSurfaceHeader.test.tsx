// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ProductionSurfaceHeader } from "./ProductionSurfaceHeader";

afterEach(cleanup);

describe("제작 표면 헤더", () => {
  it("눈에 보이는 이름은 머리의 화면 고르기가 맡고, 여기서는 화면 읽기용 제목만 준다", () => {
    render(<ProductionSurfaceHeader surface="episodes" />);
    const heading = screen.getByRole("heading", { level: 2, name: "회차" });
    expect(heading.getAttribute("data-production-surface-header")).toBe("episodes");
    expect(heading.classList.contains("sr-only")).toBe(true);
  });

  it("표지 그림이나 설명 띠를 겹쳐 그리지 않는다", () => {
    const { container } = render(<ProductionSurfaceHeader surface="overview" />);
    expect(container.querySelectorAll("img, p, a, button")).toHaveLength(0);
  });
});
