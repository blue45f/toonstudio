// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { ComparePage } from "./ComparePage";

vi.mock("@/shared/components/compare-view", () => ({
  CompareView: ({ initialA, initialB }: { initialA?: string; initialB?: string }) => (
    <div data-testid="mock-compare-view">{`${initialA ?? ""}:${initialB ?? ""}`}</div>
  ),
}));

vi.mock("@/shared/components/site-contextual-subnav", () => ({
  SiteContextualSubNav: () => <nav data-testid="mock-subnav" />,
}));

describe("ComparePage URL deep-link sync and share link", () => {
  it("restores lens and cohort from URL query parameters while preserving a and b", () => {
    render(
      <MemoryRouter initialEntries={["/compare?a=alpha-work&b=beta-work&lens=binge-velocity&cohort=ep10-lock-in"]}>
        <ComparePage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("mock-compare-view").textContent).toBe("alpha-work:beta-work");
    expect(screen.getByTestId("compare-rea-lens-binge-velocity").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("compare-rea-cohort-ep10-lock-in").getAttribute("aria-pressed")).toBe("true");
  });

  it("updates active lens state and copies canonical share URL with query parameters", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/compare?a=alpha-work&b=beta-work"]}>
        <ComparePage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("compare-rea-lens-global-simulrelease"));
    expect(screen.getByTestId("compare-rea-lens-global-simulrelease").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByTestId("compare-copy-share-url"));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const copiedUrl = String(writeText.mock.calls[0]?.[0] ?? "");
    expect(copiedUrl).toContain("a=alpha-work");
    expect(copiedUrl).toContain("b=beta-work");
    expect(copiedUrl).toContain("lens=global-simulrelease");
    expect(screen.getByTestId("compare-copy-share-feedback")).toBeTruthy();
  });
});
