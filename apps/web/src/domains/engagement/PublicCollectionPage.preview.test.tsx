// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n-core";

import { PublicCollectionPage } from "./PublicCollectionPage";
import { encodePublicCollectionSnapshot } from "./public-list-share";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  fallback: vi.fn(),
  copy: vi.fn(),
  library: { reads: { harbor: "reading" }, createCollection: vi.fn(), toggleInCollection: vi.fn() },
}));

vi.mock("@/platform/api", () => ({ apiFetch: mocks.apiFetch, publicCatalogFetch: mocks.apiFetch }));
vi.mock("@/shared/catalog/catalog-static-engine", () => ({ handleStaticCatalogRequest: mocks.fallback }));
vi.mock("@/shared/lib/store", () => ({ useApp: (select: (state: typeof mocks.library) => unknown) => select(mocks.library) }));
vi.mock("@/shared/lib/copy-text", () => ({ copyText: mocks.copy }));
vi.mock("@/shared/components/title-card", () => ({
  TitleCard: ({ title }: { title: { id: string; title: string } }) => <div data-testid={"work-" + title.id}>{title.title}</div>,
}));
vi.mock("@/shared/components/title-poster", () => ({
  TitlePoster: ({ title }: { title: { id: string } }) => <div data-testid={"poster-" + title.id} />,
}));

const works = [
  { id: "sunset", title: "노을", slug: "afterglow", author: "민하", artist: "해솔",
    genres: ["일상"], ageRating: "12", synopsis: "해가 질 때 등대에 불이 켜진다." },
  { id: "locked", title: "겨울", slug: "winter", author: "비공개 작가", ageRating: "19", synopsis: "보호 대상" },
  { id: "unknown", title: "비", slug: "rain", synopsis: "등급 미확인" },
  { id: "harbor", title: "항구", slug: "harbor", author: "소라", altTitles: ["All Hands"],
    genres: ["일상"], ageRating: "all", synopsis: "갈매기가 종이를 문다." },
];

const snapshot = encodePublicCollectionSnapshot({
  version: 1, name: "바다 산책", emoji: "bookmark", description: "짧은 이야기",
  titleIds: ["harbor", "locked", "unknown", "sunset"], createdAt: "2026-12-12T00:00:00.000Z",
});

const initialLang = useI18n.getState().lang;

const openMenu = (name: string) => fireEvent.keyDown(screen.getByRole("button", { name: (spoken) => spoken.endsWith(name) }), { key: "Enter" });

function openCollection(extra = "") {
  const router = createMemoryRouter(
    [{ path: "/lists/:slug", element: <PublicCollectionPage /> }],
    { initialEntries: ["/lists/sea?snapshot=" + encodeURIComponent(snapshot) + extra] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  mocks.apiFetch.mockImplementation(async () => Response.json({ items: works }));
  mocks.copy.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  useI18n.setState({ lang: initialLang });
});

describe("공개 컬렉션에서 작품 살펴보기", () => {
  it("원래 순서로 미리보기를 넘기며 보호·등급 미확인 작품의 추가 정보는 노출하지 않는다", async () => {
    openCollection();
    const opener = await screen.findByRole("button", { name: "항구 미리보기" });
    expect(screen.getByTestId("work-locked")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "겨울 미리보기" })).toBeNull();
    expect(screen.queryByRole("button", { name: "비 미리보기" })).toBeNull();
    opener.focus();
    fireEvent.click(opener);
    const first = await screen.findByRole("dialog", { name: "항구" });
    fireEvent.keyDown(first, { key: "ArrowRight" });
    const second = await screen.findByRole("dialog", { name: "노을" });
    expect(screen.getByRole("link", { name: "작품 상세 보기" }).getAttribute("href")).toBe("/title/afterglow");
    expect(screen.queryByText("보호 대상")).toBeNull();
    fireEvent.keyDown(second, { key: "ArrowLeft" });
    await screen.findByRole("dialog", { name: "항구" });
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
    expect(mocks.apiFetch).toHaveBeenCalledTimes(1);
    expect(mocks.library.createCollection).not.toHaveBeenCalled();
    expect(mocks.library.toggleInCollection).not.toHaveBeenCalled();
  });

  it("다른 작품까지 본 뒤 뒤로 한 번에 검색 결과와 이전 초점을 복원한다", async () => {
    const router = openCollection("&q=" + encodeURIComponent("일상") + "&readFilter=all");
    const opener = await screen.findByRole("button", { name: "항구 미리보기" });
    const entry = router.state.location;
    fireEvent.click(opener);
    fireEvent.click(await screen.findByRole("button", { name: "다음 작품" }));
    await screen.findByRole("dialog", { name: "노을" });
    expect(router.state.location.search).toBe(entry.search);
    await act(async () => { await router.navigate(-1); });
    await waitFor(() => expect(document.activeElement).toBe(opener));
    expect(router.state.location.key).toBe(entry.key);
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("일상");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("작가와 장르를 함께 찾고 all도 일반 검색어로 유지하며 일치 항목이 없으면 초기화한다", async () => {
    const router = openCollection();
    await screen.findByTestId("work-harbor");
    // 찾기 칸은 더보기에서 연다.
    expect(screen.queryByRole("searchbox")).toBeNull();
    openMenu("더보기");
    fireEvent.click(screen.getByRole("menuitem", { name: "작품·작가·장르 검색" }));
    const input = await screen.findByRole("searchbox");
    fireEvent.change(input, { target: { value: "해솔 일상" } });
    await waitFor(() => expect(screen.queryByTestId("work-harbor")).toBeNull());
    expect(screen.getByTestId("work-sunset")).toBeTruthy();
    fireEvent.change(input, { target: { value: "all" } });
    expect(await screen.findByTestId("work-harbor")).toBeTruthy();
    expect(new URLSearchParams(router.state.location.search).get("q")).toBe("all");
    fireEvent.change(input, { target: { value: "비공개 작가" } });
    fireEvent.click(await screen.findByRole("button", { name: "필터 초기화" }));
    await waitFor(() => expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe(""));
    expect(new URLSearchParams(router.state.location.search).get("snapshot")).toBe(snapshot);
    expect(screen.getByTestId("work-harbor")).toBeTruthy();
  });

  it("공개 링크와 복사 실패 시의 수동 주소에 개인 검색·읽기 필터를 담지 않는다", async () => {
    mocks.copy.mockResolvedValueOnce(false);
    openCollection("&q=all&readFilter=reading&extra=discard");
    await screen.findByTestId("work-harbor");
    openMenu("더보기");
    fireEvent.click(screen.getByRole("menuitem", { name: "공개 링크 복사" }));
    const address = await screen.findByRole<HTMLInputElement>("textbox", { name: "공유 주소" });
    const url = new URL(address.value);
    expect(url.origin).toBe(window.location.origin);
    expect([...url.searchParams.entries()]).toEqual([["snapshot", snapshot]]);
    expect(mocks.copy).toHaveBeenCalledWith(address.value);
    openMenu("독서 상태 필터");
    expect(screen.getByRole("menuitemcheckbox", { name: "보는 중" }).getAttribute("aria-checked")).toBe("true");
  });

  it("표지는 열두 편까지 보이고 더 보기로 나머지를 펴며 새 표지로 초점을 옮긴다", async () => {
    const many = Array.from({ length: 15 }, (_, index) => ({ id: `m${index}`, title: `작품 ${index}`, slug: `m${index}`, author: "소라", ageRating: "all", synopsis: "" }));
    mocks.apiFetch.mockImplementation(async () => Response.json({ items: many }));
    const token = encodePublicCollectionSnapshot({ version: 1, name: "긴 목록", emoji: "bookmark", description: "", titleIds: many.map((work) => work.id), createdAt: "2026-12-12T00:00:00.000Z" });
    const router = createMemoryRouter([{ path: "/lists/:slug", element: <PublicCollectionPage /> }], { initialEntries: ["/lists/long?snapshot=" + encodeURIComponent(token)] });
    render(<RouterProvider router={router} />);
    await screen.findByTestId("work-m0");
    expect(screen.queryByTestId("work-m12")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "작품 3편 더 보기" }));
    expect(screen.getByTestId("work-m14")).toBeTruthy();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("작품 12 미리보기");
  });

  it("불러오기가 실패해도 같은 목록에서 다시 시도하고 영문 안내를 제공한다", async () => {
    useI18n.setState({ lang: "en" });
    mocks.apiFetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
    mocks.fallback.mockResolvedValueOnce(new Response(null, { status: 503 }));
    openCollection();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Preview 항구" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(mocks.apiFetch).toHaveBeenCalledTimes(2);
  });
});
