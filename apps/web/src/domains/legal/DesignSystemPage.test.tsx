// @vitest-environment jsdom

import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DesignSystemPage } from "./DesignSystemPage";

afterEach(() => {
  cleanup();
});

describe("DesignSystemPage accessibility (GAP-R6-05)", () => {
  it("라이브 브리딩 배지에 motion-reduce:animate-none을 부여하고 44px(min-h-11) 컨트롤 높이를 보장한다", () => {
    const { container } = render(<DesignSystemPage />);

    const breatheDot = container.querySelector(".animate-breathe-soft");
    expect(breatheDot).toBeTruthy();
    expect(breatheDot?.className).toContain("motion-reduce:animate-none");
    expect(container.textContent).toContain("breathe-soft · 라이브");

    const selectTrigger = screen.getByRole("combobox", { name: "플랫폼" });
    expect(selectTrigger.className).toContain("min-h-11");

    const componentsSection = container.querySelector("#components");
    expect(componentsSection?.hasAttribute("data-own-control-size")).toBe(true);
    expect(componentsSection?.className).toContain("[&_button]:min-h-11");

    // 다섯 묶음은 개수 그대로 접힌 채 놓이고, 주소의 #이름으로 곧장 펼쳐진다.
    const folds = Array.from(container.querySelectorAll<HTMLDetailsElement>("section > details.legal-clause"));
    expect(folds.map((fold) => fold.parentElement?.id)).toEqual(["foundations", "typography", "spacing", "motion", "components"]);
    expect(folds.every((fold) => !fold.open && fold.querySelector("summary h2"))).toBe(true);
    window.location.hash = "#motion";
    fireEvent(window, new HashChangeEvent("hashchange"));
    expect(folds.map((fold) => fold.open)).toEqual([false, false, false, true, false]);
    window.location.hash = "";
  });
});
