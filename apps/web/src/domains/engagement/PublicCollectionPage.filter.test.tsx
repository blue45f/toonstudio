// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";
import { useApp } from "@/shared/lib/store";
import type { Title } from "@/shared/lib/types";

import { encodePublicCollectionSnapshot } from "./public-list-share";
import { buildPublicCollectionCsv } from "./public-collection-csv";
import { PublicCollectionPage } from "./PublicCollectionPage";

const apiMocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}));

vi.mock("@/platform/api", () => ({
  apiFetch: (...args: unknown[]) => apiMocks.apiFetch(...args),
  publicCatalogFetch: (...args: unknown[]) => apiMocks.apiFetch(...args),
}));

vi.mock("@/shared/components/title-card", () => ({
  TitleCard: ({ title }: { readonly title: { readonly id: string; readonly title: string } }) => (
    <div data-testid={`title-card-${title.id}`}>{title.title}</div>
  ),
}));

function SearchOut() {
  return <output data-testid="collection-search">{useLocation().search}</output>;
}

beforeEach(() => {
  window.localStorage.clear();
  useApp.getState().resetAll();
  useI18n.setState({ lang: "ko" });
  apiMocks.apiFetch.mockReset();
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("PublicCollectionPage read-status filter, snapshot preservation & CSV", () => {
  it("filters unread vs completed titles while preserving snapshot param and exports CSV", async () => {
    useApp.getState().setRead("t-done", "done");

    const token = encodePublicCollectionSnapshot({
      version: 1,
      name: "액션 추천작",
      emoji: "🔥",
      description: "주말 추천",
      titleIds: ["t-done", "t-unread"],
      createdAt: "2026-12-01T00:00:00.000Z",
    });

    apiMocks.apiFetch.mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [
            { id: "t-done", slug: "s1", title: "완독한 검객", genres: ["액션"] },
            { id: "t-unread", slug: "s2", title: "아직 안 본 마법사", genres: ["판타지"] },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    render(
      <MemoryRouter initialEntries={[`/lists/action?snapshot=${encodeURIComponent(token)}`]}>
        <SearchOut />
        <Routes>
          <Route path="/lists/:slug" element={<PublicCollectionPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByTestId("title-card-t-done")).toBeTruthy());
    expect(screen.getByTestId("title-card-t-unread")).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("button", { name: /독서 상태 필터$/u }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "안 읽음" }));
    expect(screen.queryByTestId("title-card-t-done")).toBeNull();
    expect(screen.getByTestId("title-card-t-unread")).toBeTruthy();
    expect(screen.getByTestId("collection-search").textContent).toContain("snapshot=");
    expect(screen.getByTestId("collection-search").textContent).toContain("readFilter=unread");

    const csv = buildPublicCollectionCsv(
      [{ id: "t-done", title: "완독한 검객", genres: ["액션"] } as unknown as Title],
      { "t-done": "done" },
      true,
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("완독한 검객");
    expect(csv).toContain("완독");
  });
});
