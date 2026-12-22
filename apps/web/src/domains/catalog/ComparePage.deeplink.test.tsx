// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { useToastStore } from "@/shared/lib/toast-store";

import { ComparePage } from "./ComparePage";

vi.mock("@/shared/components/compare-view", () => ({
  CompareView: ({ initialA, initialB }: { initialA?: string; initialB?: string }) => (
    <div data-testid="mock-compare-view">{`${initialA ?? ""}:${initialB ?? ""}`}</div>
  ),
}));

vi.mock("@/shared/components/site-contextual-subnav", () => ({
  SiteContextualSubNav: () => <nav data-testid="mock-subnav" />,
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

describe("ComparePage URL deep-link sync and share link", () => {
  it("restores lens and cohort from URL query parameters while preserving a and b", () => {
    render(
      <MemoryRouter initialEntries={["/compare?a=alpha-work&b=beta-work&lens=binge-velocity&cohort=ep10-lock-in"]}>
        <ComparePage />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("mock-compare-view").textContent).toBe("alpha-work:beta-work");
    expect(picked("비교 관점")).toEqual(["정주행 가속도 (무료분→유료분)"]);
    expect(picked("회차별 구간")).toEqual(["10화 유료 전환 구간"]);
  });

  it("updates active lens state and copies canonical share URL with query parameters", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/compare?a=alpha-work&b=beta-work"]}>
        <ComparePage />
      </MemoryRouter>,
    );

    choose("비교 관점", "글로벌 동시연재·DB 평점 편차");
    expect(picked("비교 관점")).toEqual(["글로벌 동시연재·DB 평점 편차"]);

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "비교 주소 복사" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    const copiedUrl = String(writeText.mock.calls[0]?.[0] ?? "");
    expect(copiedUrl).toContain("a=alpha-work");
    expect(copiedUrl).toContain("b=beta-work");
    expect(copiedUrl).toContain("lens=global-simulrelease");
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "비교 주소를 복사했어요", tone: "success" }));
  });
});
