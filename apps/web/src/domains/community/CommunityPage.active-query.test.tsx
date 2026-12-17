// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CommunityPage } from "./CommunityPage";

vi.mock("./components/fan-cafe-panel", () => ({
  FanCafePanel: ({ targetLabel }: { targetLabel?: string }) => (
    <div data-testid="fan-cafe-panel">{targetLabel}</div>
  ),
}));
vi.mock("./components/community-activity-preview", () => ({
  CommunityActivityPreview: () => <div data-testid="activity-preview" />,
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: () => undefined,
}));

function UrlProbe() {
  const loc = useLocation();
  return <output data-testid="community-active-url">{loc.pathname}{loc.search}{loc.hash}</output>;
}

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("CommunityPage 활성 검색·출처 조건 칩 및 더보기 속 화면 링크 복사", () => {
  it("?q=&provenance= 진입 시 개별 해제 가능한 44px(min-h-11) 칩을 표시하고 view·hash를 보존한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/community?view=all&provenance=human-verified&q=%ED%8C%90%ED%83%80%EC%A7%80#feed"]}>
        <CommunityPage />
        <UrlProbe />
      </MemoryRouter>,
    );

    const bar = screen.getByTestId("community-active-query-bar");
    expect(bar).toBeTruthy();

    const clearQueryChip = screen.getByTestId("community-clear-query-chip");
    const clearProvChip = screen.getByTestId("community-clear-provenance-chip");
    expect(clearQueryChip.className).toContain("min-h-11");
    expect(clearProvChip.className).toContain("min-h-11");
    // 보기 링크 복사는 칩 줄에서 빠져 더보기 안에 있다.
    expect(screen.queryByTestId("community-copy-view-link")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "보기 링크 복사" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(String(writeText.mock.calls[0]?.[0])).toContain("provenance=human-verified");

    fireEvent.click(clearQueryChip);
    const afterQueryClear = new URL(screen.getByTestId("community-active-url").textContent ?? "", "http://localhost");
    expect(afterQueryClear.searchParams.has("q")).toBe(false);
    expect(afterQueryClear.searchParams.get("provenance")).toBe("human-verified");
    expect(afterQueryClear.searchParams.get("view")).toBe("all");
    expect(afterQueryClear.hash).toBe("#feed");

    fireEvent.click(screen.getByTestId("community-clear-provenance-chip"));
    expect(screen.queryByTestId("community-active-query-bar")).toBeNull();
  });
});
