// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GlobalBooksPage } from "./GlobalBooksPage";
import {
  buildGlobalBooksBibliographyCsv,
  filterBookResourcesByProvider,
  parseBookProviderFilter,
} from "./global-books-bibliography-csv";

import type { CreatorResource } from "@/shared/lib/creator-resources";

vi.mock("./ProviderStatus", () => ({ ProviderStatus: () => null }));

const request = vi.fn<typeof fetch>();
const clipboardWrite = vi.fn(async (_text: string): Promise<void> => undefined);
const fetchedAt = "2026-09-07T12:00:00.000Z";

function makeBook(provider: "openlibrary" | "googlebooks" | "openbd", title: string): CreatorResource {
  return {
    id: `${provider}:${title}`,
    provider,
    title,
    creator: "=Author",
    description: "Edition metadata",
    sourceUrl: provider === "openbd"
      ? "https://openbd.jp/"
      : provider === "googlebooks"
        ? "https://books.google.com/books?id=GB1"
        : "https://openlibrary.org/works/OL1W",
    license: provider === "openbd" ? "book-promotion" : "metadata-only",
    licenseUrl: "",
    credit: "+Publisher",
    fetchedAt,
    dateLabel: "2026",
    isbn: "9784088820118",
  };
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="books-location">{location.pathname}{location.search}</output>;
}

function renderBooks(entry = "/research/books") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <GlobalBooksPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  clipboardWrite.mockReset().mockResolvedValue(undefined);
  request.mockReset().mockImplementation(async (raw) => {
    const provider = new URL(String(raw), "https://local.test").searchParams.get("provider");
    if (provider === "openlibrary") {
      return Response.json({
        provider: "openlibrary",
        status: "ready",
        items: [makeBook("openlibrary", "Open Library Manga")],
        page: 1,
        hasMore: false,
        fetchedAt,
        message: "",
      });
    }
    return Response.json({
      provider: "googlebooks",
      status: "ready",
      items: [makeBook("googlebooks", "Google Books Manga")],
      page: 1,
      hasMore: false,
      fetchedAt,
      message: "",
    });
  });
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    clipboard: { writeText: clipboardWrite },
    locks: { request: async (_name: string, _opts: unknown, op: () => unknown) => op() },
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("글로벌 도서 제공처 필터 및 서지 CSV 내보내기", () => {
  it("UTF-8 BOM과 수식 주입 방지를 적용해 글로벌 서지 CSV를 생성한다", () => {
    const sample = [makeBook("openlibrary", "=Formula Book"), makeBook("openbd", "JP Edition")];
    const csv = buildGlobalBooksBibliographyCsv(sample);
    expect(csv.startsWith("\uFEFF판본ID,제공처,제목,저자,출판연도,ISBN,이용구분,크레딧,원문URL,조회시각\r\n")).toBe(true);
    expect(csv).toContain("'=Formula Book");
    expect(csv).toContain("'=Author");
    expect(csv).toContain("'+Publisher");
    expect(csv).toContain("도서 소개 목적");

    expect(parseBookProviderFilter("googlebooks")).toBe("googlebooks");
    expect(parseBookProviderFilter("invalid")).toBe("all");
    expect(filterBookResourcesByProvider(sample, "openbd")).toHaveLength(1);
  });

  it("제공처 필터를 URL과 동기화하고 검색 링크 복사 및 서지 CSV 내보내기를 지원한다", async () => {
    const createUrl = vi.fn(() => "blob:books-csv");
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = vi.fn();
    });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    renderBooks("/research/books?q=manga&page=1");
    expect(await screen.findByRole("heading", { name: "Open Library Manga" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Google Books Manga" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Google Books/ }));
    expect(screen.queryByRole("heading", { name: "Open Library Manga" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Google Books Manga" })).toBeTruthy();
    expect(screen.getByTestId("books-location").textContent).toContain("provider=googlebooks");

    fireEvent.click(screen.getByRole("button", { name: "검색 링크 복사" }));
    await waitFor(() => expect(clipboardWrite).toHaveBeenCalledTimes(1));
    expect(clipboardWrite.mock.calls[0]![0]).toContain("provider=googlebooks");
    expect(screen.getByRole("button", { name: "검색 링크 복사됨" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "서지 CSV 내보내기" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick.mock.instances[0]).toHaveProperty("download", "toonstudio-global-books-bibliography.csv");

    fireEvent.click(screen.getByRole("button", { name: /^openBD/ }));
    expect(screen.getByText("선택한 제공처 필터에 해당하는 판본이 없어요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "전체 제공처 보기" }));
    expect(screen.getByRole("heading", { name: "Open Library Manga" })).toBeTruthy();
  });
});
