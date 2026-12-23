// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import { ResourceSearchPage } from "./ResourceSearchPage";
import { closeMore, moreItem } from "./scene-test-helpers";

vi.mock("./ResourceLayout", () => ({
  ResourceLayout: ({ title, heroStage, children }: { title: string; heroStage?: ReactNode; children: ReactNode }) => (
    <main>
      <h1>{title}</h1>
      {heroStage}
      {children}
    </main>
  ),
  LocalSaveNotice: () => null,
}));

vi.mock("./workspace", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./workspace")>();
  return {
    ...actual,
    useCreatorWorkspace: () => ({
      workspace: {
        saved: [
          {
            id: "nasa:1",
            provider: "nasa",
            title: "Apollo Lunar Horizon",
            creator: "NASA Archive",
            description: "High contrast lunar surface horizon photograph",
            credit: "NASA Public Domain",
            sourceUrl: "/mock/apollo-1",
            imageUrl: "/mock/apollo-1-thumb.jpg",
            fetchedAt: "2026-12-04",
            usage: "public_domain",
          },
          {
            id: "nasa:2",
            provider: "nasa",
            title: "Nebula Telemetry Log",
            creator: "JPL Mission Ops",
            description: "Spectral mission metadata without preview image",
            credit: "NASA/JPL",
            sourceUrl: "/mock/nebula-2",
            imageUrl: "",
            fetchedAt: "2026-12-04",
            usage: "public_domain",
          },
        ],
        notes: "",
      },
      update: vi.fn(),
      error: "",
      ready: true,
      saving: false,
      writable: true,
    }),
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ResourceSearchPage result refinement and saved export button", () => {
  it("filters saved items by keyword, -exclude, images-only, and sort order", () => {
    render(
      <MemoryRouter initialEntries={["/research/space-assets"]}>
        <ResourceSearchPage provider="nasa" />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: /저장한 자료 2/ }));
    expect(screen.getByTestId("resource-result-refine-bar")).toBeTruthy();
    expect(moreItem("출처 내보내기").getAttribute("aria-disabled")).toBeNull();
    expect(moreItem("전체 저장 보드").getAttribute("href")).toBe("/research#saved-board");
    closeMore();

    const sortSelect = screen.getByLabelText("결과 정렬") as HTMLSelectElement;
    fireEvent.change(sortSelect, { target: { value: "creator" } });
    const headingsAfterCreatorSort = screen.getAllByRole("heading", { level: 3 }).map((el) => el.textContent);
    expect(headingsAfterCreatorSort).toEqual(["Nebula Telemetry Log", "Apollo Lunar Horizon"]);

    const imagesToggle = screen.getByRole("button", { name: "이미지만 보기" });
    fireEvent.click(imagesToggle);
    expect(imagesToggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("heading", { level: 3 }).map((el) => el.textContent)).toEqual(["Apollo Lunar Horizon"]);

    fireEvent.click(screen.getByRole("button", { name: "재검색 초기화" }));
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(2);

    fireEvent.change(screen.getByLabelText("결과 내 재검색"), { target: { value: "-nebula" } });
    expect(screen.getAllByRole("heading", { level: 3 }).map((el) => el.textContent)).toEqual(["Apollo Lunar Horizon"]);
  });
});
