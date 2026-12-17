// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ProductionQualityGapsPanel } from "./ProductionQualityGapsPanel";

afterEach(cleanup);

describe("ProductionQualityGapsPanel", () => {
  it("품질 도구 열네 개와 베타 시범 서비스 안내를 보여 준다", () => {
    render(<ProductionQualityGapsPanel />);

    expect(screen.getByRole("heading", { name: "제작 품질 도구" })).toBeTruthy();
    expect(screen.getByText(/베타 시범 서비스/)).toBeTruthy();
    expect(
      screen.getAllByRole("button").filter((button) => button.hasAttribute("aria-expanded")),
    ).toHaveLength(14);
    expect(screen.getByRole("heading", { name: "댓글 트리아지" })).toBeTruthy();
    expect(screen.getByRole("switch", { name: /소프트 락/ })).toBeTruthy();
  });

  it("도구를 누르면 설명이 펼쳐진다", () => {
    render(<ProductionQualityGapsPanel />);

    fireEvent.click(screen.getByRole("button", { name: /댓글 심각도와 트리아지/ }));

    expect(screen.getByText(/자기 검증을 막아요/)).toBeTruthy();
  });
});
