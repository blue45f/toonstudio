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

    const defaultLens = screen.getByTestId("compare-rea-lens-retention-completion");
    const defaultCohort = screen.getByTestId("compare-rea-cohort-ep1-to-ep3");
    expect(defaultLens.getAttribute("aria-pressed")).toBe("true");
    expect(defaultCohort.getAttribute("aria-pressed")).toBe("true");

    const status = screen.getByTestId("compare-rea-multi-axis-status");
    expect(status.textContent).toContain("네이버 웹툰");
    expect(status.textContent).toContain("카카오페이지");
    expect(status.textContent).toContain("픽코마");
    expect(status.textContent).toContain("애니리스트");
    expect(status.textContent).toContain("망가업데이트");
    expect(status.textContent).toContain("타파스");

    fireEvent.click(screen.getByTestId("compare-rea-lens-global-simulrelease"));
    expect(screen.getByTestId("compare-rea-lens-global-simulrelease").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("compare-rea-lens-retention-completion").getAttribute("aria-pressed")).toBe("false");
    expect(compareView.getAttribute("data-lens")).toBe("global-simulrelease");
    expect(status.textContent).toContain("애니리스트·망가업데이트");

    fireEvent.click(screen.getByTestId("compare-rea-cohort-ep10-lock-in"));
    expect(screen.getByTestId("compare-rea-cohort-ep10-lock-in").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("compare-rea-cohort-ep1-to-ep3").getAttribute("aria-pressed")).toBe("false");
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

    const bridge = screen.getByTestId("compare-tool-bridge-banner");
    expect(bridge.querySelector('a[href="/compare/studio#ai-collab-compare"]')).toBeTruthy();
    expect(bridge.querySelector('a[href="/about/compare#ai-collab-compare"]')).toBeTruthy();
  });
});
