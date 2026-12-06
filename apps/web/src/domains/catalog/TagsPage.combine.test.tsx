// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TagsPage } from "./TagsPage";

const resource = vi.hoisted(() => ({ read: vi.fn(), reload: vi.fn() }));
vi.mock("@/platform/use-api-resource", () => ({ useApiResource: resource.read }));

beforeEach(() => {
  resource.read.mockReturnValue({
    data: {
      tags: [
        { tag: "회귀", count: 420 },
        { tag: "힐링", count: 310 },
        { tag: "학원물", count: 190 },
      ],
    },
    loading: false,
    error: null,
    reload: resource.reload,
  });
});

afterEach(cleanup);

describe("TagsPage 다중 태그 조합 모드 및 주소 복사", () => {
  it("다중 태그 조합 모드를 켜면 여러 태그를 선택해 /explore?tags=회귀,힐링 교집합 링크를 생성한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    render(
      <MemoryRouter initialEntries={["/tags?sort=name"]}>
        <TagsPage />
      </MemoryRouter>,
    );

    const combineBtn = screen.getByTestId("tags-combine-mode-toggle");
    const copyBtn = screen.getByTestId("tags-copy-url-btn");
    expect(combineBtn.className).toContain("min-h-11");
    expect(copyBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/tags?sort=name");

    fireEvent.click(combineBtn);
    expect(combineBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("tags-multi-select-bar")).toBeTruthy();

    fireEvent.click(screen.getByTestId("tags-select-btn-회귀"));
    fireEvent.click(screen.getByTestId("tags-select-btn-힐링"));

    const exploreLink = screen.getByTestId("tags-combine-explore-link");
    expect(exploreLink.className).toContain("min-h-11");
    expect(exploreLink.getAttribute("href")).toBe(
      `/explore?tags=${encodeURIComponent("회귀")},${encodeURIComponent("힐링")}`,
    );

    fireEvent.click(screen.getByTestId("tags-remove-selected-회귀"));
    expect(exploreLink.getAttribute("href")).toBe(`/explore?tags=${encodeURIComponent("힐링")}`);
  });

  it("최대 5개를 초과해 6번째 태그를 누르면 한도 안내 메시지를 표시한다", () => {
    resource.read.mockReturnValue({
      data: {
        tags: [
          { tag: "회귀", count: 420 },
          { tag: "힐링", count: 310 },
          { tag: "학원물", count: 190 },
          { tag: "먼치킨", count: 150 },
          { tag: "로판", count: 140 },
          { tag: "무협", count: 110 },
        ],
      },
      loading: false,
      error: null,
      reload: resource.reload,
    });

    render(
      <MemoryRouter initialEntries={["/tags"]}>
        <TagsPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId("tags-combine-mode-toggle"));
    for (const tag of ["회귀", "힐링", "학원물", "먼치킨", "로판"]) {
      fireEvent.click(screen.getByTestId(`tags-select-btn-${tag}`));
    }
    expect(screen.queryByTestId("tags-limit-notice")).toBeNull();

    fireEvent.click(screen.getByTestId("tags-select-btn-무협"));
    expect(screen.getByTestId("tags-limit-notice").textContent).toContain("최대 5개");
  });
});
