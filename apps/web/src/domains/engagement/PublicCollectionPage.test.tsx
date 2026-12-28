// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PublicCollectionPage } from "./PublicCollectionPage";
import { encodePublicCollectionSnapshot } from "./public-list-share";
import { useApp } from "@/shared/lib/store";

const apiMocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  staticRequest: vi.fn(),
}));

vi.mock("@/platform/api", () => ({
  apiFetch: (...args: unknown[]) => apiMocks.apiFetch(...args),
  publicCatalogFetch: (...args: unknown[]) => apiMocks.apiFetch(...args),
}));

vi.mock("@/shared/catalog/catalog-static-engine", () => ({
  handleStaticCatalogRequest: (...args: unknown[]) => apiMocks.staticRequest(...args),
}));

vi.mock("@/shared/components/title-card", () => ({
  TitleCard: ({ title }: { readonly title: { readonly id: string; readonly title: string } }) => (
    <div data-testid={`title-card-${title.id}`}>{title.title}</div>
  ),
}));

beforeEach(() => {
  window.localStorage.clear();
  useApp.getState().resetAll();
  apiMocks.apiFetch.mockReset();
  apiMocks.staticRequest.mockReset();
});

afterEach(() => {
  cleanup();
});

function mountSnapshot(token: string) {
  return render(
    <MemoryRouter initialEntries={[`/lists/weekend?snapshot=${encodeURIComponent(token)}`]}>
      <Routes>
        <Route path="/lists/:slug" element={<PublicCollectionPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("PublicCollectionPage", () => {
  it("falls back to static catalog engine when API returns 503 and displays reading completion progress", async () => {
    useApp.getState().setRead("t-1", "done");
    useApp.getState().setRead("t-2", "reading");

    const token = encodePublicCollectionSnapshot({
      version: 1,
      name: "주말 정주행 리스트",
      emoji: "📚",
      description: "플랫폼 횡단 추천작 모음",
      titleIds: ["t-1", "t-2"],
      createdAt: "2026-12-01T00:00:00.000Z",
    });

    apiMocks.apiFetch.mockResolvedValue(new Response("unavailable", { status: 503 }));
    apiMocks.staticRequest.mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [
            { id: "t-1", slug: "work-1", title: "첫 번째 작품" },
            { id: "t-2", slug: "work-2", title: "두 번째 작품" },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    mountSnapshot(token);

    await waitFor(() => {
      expect(screen.getByTestId("title-card-t-1")).toBeTruthy();
    });
    expect(screen.getByTestId("title-card-t-2")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();

    const progress = screen.getByTestId("public-collection-progress");
    expect(progress.textContent).toContain("1/2편 (50%)");
    expect(progress.textContent).toContain("보는 중 1편");
    const bar = screen.getByRole("progressbar", { name: "컬렉션 완독 진행률" });
    expect(bar.getAttribute("aria-valuenow")).toBe("50");
  });
});
