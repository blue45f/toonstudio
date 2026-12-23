// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ReferencePage } from "./ReferencePage";
import { REFERENCE_STORAGE_KEY } from "./reference-storage";

vi.mock("./reference-api", () => ({
  fetchReferenceResult: vi.fn().mockResolvedValue({
    items: [],
    total: 0,
    hasNext: false,
    cached: false,
    fetchedAt: "2026-12-05T00:00:00.000Z",
  }),
}));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

function openMenu(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: (spoken) => spoken.endsWith(name) }), { key: "Enter" });
}

describe("ReferencePage recent searches & notebook curation tools", () => {
  it("records recent searches in sessionStorage without breaking single searchbox/combobox invariants", () => {
    render(
      <MemoryRouter initialEntries={["/references"]}>
        <ReferencePage />
      </MemoryRouter>,
    );

    expect(screen.getAllByRole("searchbox")).toHaveLength(1);
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    openMenu("더보기");
    expect(screen.getAllByRole("menuitem").map((item) => item.getAttribute("href"))).toEqual(["https://www.kmas.or.kr/guide/openapi", "/studio", "/studio?tool=fresh-ideas", null, null]);
    // 이용 안내는 탭이 아니라 이 안에 있고, 열려 있는 동안에만 탭 줄에도 보인다.
    expect(screen.queryByRole("button", { name: "이용 안내" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "이용 안내" }));
    expect(screen.getByRole("button", { name: "이용 안내" }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(screen.getByRole("button", { name: "작품 검색" }));
    expect(screen.queryByRole("button", { name: "이용 안내" })).toBeNull();
    openMenu("더보기");
    // 소개는 머리의 더보기 맨 끝에 있다.
    expect(screen.getAllByRole("menuitem").at(-1)?.textContent).toBe("소개·소리·숫자");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    expect(screen.queryByRole("button", { name: /대원씨아이/ })).toBeNull();
    fireEvent.focus(screen.getByRole("searchbox"));
    fireEvent.click(screen.getByRole("button", { name: /대원씨아이/ }));
    expect(screen.getByTestId("reference-recent-searches")).toBeTruthy();
    expect(screen.getByTestId("reference-recent-chip-0").textContent).toContain("대원씨아이");

    fireEvent.click(screen.getByTestId("reference-clear-recent-btn"));
    expect(screen.queryByTestId("reference-recent-searches")).toBeNull();
  });

  it("sorts saved notes, filters by genre, and copies all filtered citations to clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });

    const storedPayload = {
      version: 1,
      notes: [
        {
          savedAt: "2026-12-01T00:00:00.000Z",
          note: "액션 연출 참고",
          item: {
            id: "kmas:1",
            title: "하늘의 검",
            subtitle: "",
            writer: "김작가",
            illustrator: "박화백",
            publisher: "다산코믹스",
            platform: "",
            genre: "무협",
            age: "15세",
            isbn: "9788900000001",
            outline: "",
          },
        },
        {
          savedAt: "2026-12-04T00:00:00.000Z",
          note: "일상 톤 참고",
          item: {
            id: "kmas:2",
            title: "가을 골목길",
            subtitle: "",
            writer: "이작가",
            illustrator: "이작가",
            publisher: "학산문화사",
            platform: "",
            genre: "일상",
            age: "전체",
            isbn: "9788900000002",
            outline: "",
          },
        },
      ],
    };
    window.localStorage.setItem(REFERENCE_STORAGE_KEY, JSON.stringify(storedPayload));

    render(
      <MemoryRouter initialEntries={["/references?view=notes"]}>
        <ReferencePage />
      </MemoryRouter>,
    );

    const initialArticles = screen.getAllByTestId(/reference-note-item-/);
    expect(initialArticles).toHaveLength(2);
    expect(initialArticles[0]?.getAttribute("data-testid")).toBe("reference-note-item-kmas:2");

    openMenu("연구노트 정렬");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "제목순" }));
    const byTitle = screen.getAllByTestId(/reference-note-item-/);
    expect(byTitle[0]?.getAttribute("data-testid")).toBe("reference-note-item-kmas:2");

    openMenu("장르 필터");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "무협" }));
    const filteredArticles = screen.getAllByTestId(/reference-note-item-/);
    expect(filteredArticles).toHaveLength(1);
    expect(filteredArticles[0]?.getAttribute("data-testid")).toBe("reference-note-item-kmas:1");

    openMenu("노트 관리");
    fireEvent.click(screen.getByRole("menuitem", { name: "일괄 출처 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(String(writeText.mock.calls[0]?.[0])).toContain("하늘의 검");
    expect(String(writeText.mock.calls[0]?.[0])).not.toContain("가을 골목길");
  });
});
