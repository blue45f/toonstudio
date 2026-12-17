// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AccessibilityPage } from "./AccessibilityPage";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(cleanup);

describe("accessibility page", () => {
  it("offers a local-only display preview and transparent support boundaries", () => {
    render(<MemoryRouter><AccessibilityPage /></MemoryRouter>);
    // 제목은 장면 머리 하나가 맡는다(10자 이하 한 줄).
    const title = screen.getByRole("heading", { level: 1 });
    expect(title.textContent).toBe("접근성");
    expect(title.closest("header")?.className).toContain("scene-head");
    expect(screen.getByRole("heading", { name: /직접 써보기|Try it/u })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /현재 알려진 지원 범위|Known support boundaries/u })).toBeTruthy();
    expect(screen.getByRole("link", { name: /문제 제보|Report/u }).getAttribute("href"))
      .toBe("/feedback?type=bug&tag=accessibility");
  });

  it("links to the learning guide for accessible webtoon-making", () => {
    render(<MemoryRouter><AccessibilityPage /></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole("button", { name: /더보기|More/u }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /접근성 있는 웹툰 만들기|Making webtoons accessible/u }).getAttribute("href"))
      .toBe("/learn/accessibility");
  });

  it("changes only the preview, supports 200% text scaling, exposes role=switch semantics, and can reset every preference", () => {
    render(<MemoryRouter><AccessibilityPage /></MemoryRouter>);
    const slider = screen.getByRole("slider");
    const contrast = screen.getByRole("switch", { name: /강한 대비|Stronger contrast/u });
    const motion = screen.getByRole("switch", { name: /모션 감소|Reduce motion/u });
    const preview = document.querySelector<HTMLElement>("[data-accessibility-preview]");
    expect(slider.getAttribute("max")).toBe("200");
    expect(preview?.style.fontSize).toBe("100%");
    fireEvent.change(slider, { target: { value: "200" } });
    fireEvent.click(contrast);
    fireEvent.click(motion);
    expect(preview?.style.fontSize).toBe("200%");
    expect(contrast.getAttribute("aria-checked")).toBe("true");
    expect(motion.getAttribute("aria-checked")).toBe("true");
    expect(preview?.hasAttribute("data-strong-contrast")).toBe(true);
    expect(preview?.hasAttribute("data-reduced-motion")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /체험 초기화|Reset preview/u }));
    expect(preview?.style.fontSize).toBe("100%");
    expect(contrast.getAttribute("aria-checked")).toBe("false");
    expect(motion.getAttribute("aria-checked")).toBe("false");
  });
});
