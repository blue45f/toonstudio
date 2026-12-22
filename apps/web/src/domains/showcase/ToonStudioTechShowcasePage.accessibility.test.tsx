// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ToonStudioTechShowcasePage } from "./ToonStudioTechShowcasePage";
import { useI18n } from "@/shared/lib/i18n";

const TAB_IDS = ["presentation", "architecture", "remotion", "ai-skills", "chrome-apis", "llm-mcp-api", "papers-rd"] as const;
function LocationProbe() {
  const location = useLocation();
  return <output data-testid="tech-test-url">{location.pathname}{location.search}</output>;
}
function renderShowcase() {
  return render(<MemoryRouter initialEntries={["/tech"]}><ToonStudioTechShowcasePage /><LocationProbe /></MemoryRouter>);
}
function tab(id: typeof TAB_IDS[number]) { return screen.getByTestId(`tech-tab-${id}`); }
function assertPanelRelations(selected: typeof TAB_IDS[number]) {
  for (const id of TAB_IDS) {
    const button = tab(id);
    const controls = button.getAttribute("aria-controls");
    expect(controls).toBe(`tech-panel-${id}`);
    const panel = document.getElementById(controls ?? "");
    expect(panel).not.toBeNull();
    expect(document.querySelectorAll(`[id="${controls}"]`)).toHaveLength(1);
    expect(panel?.getAttribute("role")).toBe("tabpanel");
    expect(panel?.getAttribute("aria-labelledby")).toBe(button.id);
    expect(panel?.hidden).toBe(id !== selected);
    expect(button.getAttribute("aria-selected")).toBe(String(id === selected));
    expect(button.tabIndex).toBe(id === selected ? 0 : -1);
  }
  expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
}

beforeEach(() => useI18n.getState().setLang("ko"));
afterEach(() => { cleanup(); useI18n.getState().setLang("ko"); });

describe("기술 쇼케이스 탭과 펼침 접근성", () => {
  it("미방문·방문 패널 모두 유효한 탭 참조를 유지하고 한 패널만 노출한다", () => {
    renderShowcase();
    assertPanelRelations("architecture");
    for (const id of TAB_IDS) {
      fireEvent.click(tab(id));
      assertPanelRelations(id);
    }
  });

  it("방향키·Home·End가 하나의 탭 정지점과 URL을 함께 옮긴다", () => {
    renderShowcase();
    fireEvent.click(screen.getByTestId("tech-topic-picker"));
    tab("architecture").focus();
    fireEvent.keyDown(tab("architecture"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(tab("remotion"));
    assertPanelRelations("remotion");
    expect(screen.getByTestId("tech-test-url").textContent).toBe("/tech?tab=remotion");
    fireEvent.keyDown(tab("remotion"), { key: "End" });
    expect(document.activeElement).toBe(tab("papers-rd"));
    fireEvent.keyDown(tab("papers-rd"), { key: "Home" });
    expect(document.activeElement).toBe(tab("presentation"));
    fireEvent.keyDown(tab("presentation"), { key: "ArrowLeft" });
    expect(document.activeElement).toBe(tab("papers-rd"));
    fireEvent.keyDown(tab("papers-rd"), { key: "ArrowRight" });
    expect(document.activeElement).toBe(tab("presentation"));
    assertPanelRelations("presentation");
    fireEvent.keyDown(tab("presentation"), { key: "ArrowRight", ctrlKey: true });
    assertPanelRelations("presentation");
  });

  it("발표·검색 상태를 탭 전환 후 보존하며 숨은 발표는 방향키를 받지 않는다", () => {
    renderShowcase();
    fireEvent.click(tab("presentation"));
    fireEvent.click(screen.getByTestId("tech-deck-next"));
    const counter = screen.getByTestId("tech-deck-counter");
    const input = screen.getByTestId("tech-glossary-search");
    fireEvent.change(input, { target: { value: "WebGPU" } });
    expect(counter.textContent).toBe("02 / 18");
    fireEvent.click(tab("architecture"));
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(counter.textContent).toBe("02 / 18");
    fireEvent.keyDown(tab("architecture"), { key: "ArrowLeft" });
    expect(screen.getByTestId("tech-deck-counter")).toBe(counter);
    expect(screen.getByTestId("tech-glossary-search")).toBe(input);
    expect(input.getAttribute("value")).toBe("WebGPU");
    expect(counter.textContent).toBe("02 / 18");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(counter.textContent).toBe("03 / 18");
  });

  it("구현 모듈 위치는 44px 최소 조작 영역을 두고 펼침 상태를 보존한다", () => {
    renderShowcase();
    const summaries = screen.getAllByText("구현 모듈 위치", { selector: "summary" });
    expect(summaries).toHaveLength(8);
    for (const summary of summaries) {
      expect(summary.className).toContain("min-h-11");
      expect(summary.className).toContain("focus-visible:outline");
    }
    const summary = summaries[0];
    if (!summary) throw new Error("구현 모듈 펼침이 없습니다.");
    fireEvent.click(summary);
    expect(summary.closest("details")?.open).toBe(true);
    fireEvent.click(tab("remotion"));
    fireEvent.click(tab("architecture"));
    expect(summary.closest("details")?.open).toBe(true);
    fireEvent.click(summary);
    expect(summary.closest("details")?.open).toBe(false);
  });

  it("히어로 엠블럼·실시간 API 원형 게이지·4계층 인터랙티브 도식·스펙트럼 바를 노출한다", () => {
    renderShowcase();
    const deck = screen.getByTestId("tech-hero-visual-deck");
    expect(deck.querySelector('img[src="/assets/studio/vibrant-sprites/emblem-tech-lab.webp"]')).toBeTruthy();
    expect(screen.getByTestId("tech-hero-readiness-gauge").querySelector("svg")).toBeTruthy();
    const badge = screen.getByTestId("tech-hero-readiness-badge");
    expect(badge.className).toContain("whitespace-nowrap");
    expect(deck.firstElementChild?.className).toContain("flex-col");
    expect(deck.firstElementChild?.className).toContain("sm:flex-row");

    const diagram = screen.getByTestId("tech-layer-architecture-diagram");
    expect(diagram.querySelector("svg")).toBeTruthy();
    fireEvent.click(screen.getByTestId("tech-layer-step-l3"));
    expect(screen.getByTestId("tech-layer-step-l3").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("tech-layer-flow-detail").textContent).toContain("L3");

    fireEvent.click(tab("chrome-apis"));
    expect(screen.getByTestId("tech-chrome-api-spectrum-bar")).toBeTruthy();
  });

  it("주제 줄은 접혀 있다가 단추로 펼치고, 고르면 접히며 초점이 단추로 돌아온다", () => {
    renderShowcase();
    const picker = screen.getByRole("button", { name: /^주제 고르기, 지금 아키텍처 지도 \d+\/\d+$/u });
    expect(screen.queryByRole("tablist")).toBeNull();
    fireEvent.click(picker);
    fireEvent.click(within(screen.getByRole("tablist")).getByRole("tab", { name: "Remotion 파이프라인" }));
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(document.activeElement).toBe(picker);
    assertPanelRelations("remotion");
  });
});
