// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ComparePage } from "./ComparePage";

import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/components/compare-view", () => ({
  CompareView: ({ focusLens, focusCohort }: { focusLens?: string; focusCohort?: string }) => (
    <div data-testid="mock-compare-view" data-lens={focusLens} data-cohort={focusCohort} />
  ),
}));

function choose(menu: string, item: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: (spoken) => spoken.endsWith(menu) }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name: item }));
}
function picked(menu: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: (spoken) => spoken.endsWith(menu) }), { key: "Enter" });
  const names = screen.getAllByRole("menuitemcheckbox").filter((item) => item.getAttribute("aria-checked") === "true").map((item) => item.textContent);
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  return names;
}

describe("ComparePage multi-axis comparison & cohort focus wiring", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("wires comparison lenses and cohort windows into CompareView in ko and en", () => {
    render(
      <MemoryRouter initialEntries={["/compare"]}>
        <ComparePage />
      </MemoryRouter>,
    );

    const bar = screen.getByTestId("compare-rea-multi-axis-bar");
    expect(bar).toBeTruthy();

    const compareView = screen.getByTestId("mock-compare-view");
    expect(compareView.getAttribute("data-lens")).toBe("retention-completion");
    expect(compareView.getAttribute("data-cohort")).toBe("ep1-to-ep3");

    expect(picked("비교 관점")).toEqual(["완독률·잔존 구간"]);
    expect(picked("회차별 구간")).toEqual(["1~3화 첫인상 도입"]);

    const status = screen.getByTestId("compare-rea-multi-axis-status");
    expect(status.textContent).toContain("네이버 웹툰");
    expect(status.textContent).toContain("카카오페이지");
    expect(status.textContent).toContain("픽코마");
    expect(status.textContent).toContain("애니리스트");
    expect(status.textContent).toContain("망가업데이트");
    expect(status.textContent).toContain("타파스");

    choose("비교 관점", "글로벌 동시연재·DB 평점 편차");
    expect(picked("비교 관점")).toEqual(["글로벌 동시연재·DB 평점 편차"]);
    expect(compareView.getAttribute("data-lens")).toBe("global-simulrelease");
    expect(status.textContent).toContain("애니리스트·망가업데이트");

    choose("회차별 구간", "10화 유료 전환 구간");
    expect(picked("회차별 구간")).toEqual(["10화 유료 전환 구간"]);
    expect(compareView.getAttribute("data-cohort")).toBe("ep10-lock-in");
    expect(status.textContent).toContain("10화 유료 전환 구간");

    act(() => {
      useI18n.getState().setLang("en");
    });

    expect(status.textContent).toContain("Global Simulrelease & DB Rating Delta");
    expect(status.textContent).toContain("Ep 10 Paid Lock-In Window");
    expect(bar.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);

    expect(screen.getByTestId("compare-hub-link-studio-benchmark").getAttribute("href")).toBe("/compare/studio");
    expect(screen.getByTestId("compare-hub-link-tech-showcase").getAttribute("href")).toBe("/tech");

    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    expect(screen.getAllByRole("menuitem").map((item) => item.getAttribute("href")))
      .toEqual([null, "/about/compare#ai-collab-compare", "/compare/studio#ai-collab-compare", null]);
    expect(screen.getAllByRole("menuitem").at(-1)?.textContent).toBe("Intro, sound, and numbers");
  });
});
