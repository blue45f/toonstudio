// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Title } from "@/shared/lib/types";

import { TitleEpisodeSection } from "./TitleEpisodeSection";
import type { TitleEpisode } from "./title-episodes";

import { useI18n } from "@/shared/lib/i18n-core";

const appConfigState = vi.hoisted(() => ({ showAvailability: true }));

vi.mock("@/platform/environment/use-app-config", () => ({
  useAppConfig: () => ({
    monetizationEnabled: false,
    showCovers: true,
    showPricing: true,
    showAvailability: appConfigState.showAvailability,
    showSynopsis: true,
    showRelatedInfo: true,
    loading: false,
  }),
}));

vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => null,
}));
vi.mock("@/shared/components/cover-image", () => ({
  CoverImage: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

const initialLanguage = useI18n.getState().lang;

function makeTitle(overrides: Partial<Title> = {}): Title {
  return {
    id: "title-1",
    slug: "fog-signal",
    type: "webtoon",
    title: "안개 속의 신호",
    author: "김작가",
    genres: ["미스터리"],
    tags: [],
    synopsis: "줄거리",
    cover: ["oklch(0.45 0.14 260)", "oklch(0.28 0.1 290)"],
    status: "ongoing",
    ageRating: "15",
    releaseYear: 2025,
    updateDays: ["월", "목"],
    availability: [],
    stats: {
      views: 1200000,
      likes: 34000,
      bookmarks: 12000,
      ratingAvg: 9.8,
      ratingCount: 4210,
      ratingDist: [1, 2, 5, 20, 72],
      rankDelta: 0,
      trendingScore: 88,
      completionRate: 86,
      bingeIndex: 92,
    },
    ...overrides,
  };
}

const EPISODES: TitleEpisode[] = [
  { number: 1, title: "신호의 시작", publishedAt: "2026-08-03", likes: 1200 },
  { number: 2, title: "안개가 짙어지면", publishedAt: "2026-08-10", likes: 980 },
  { number: 3, title: "마지막 전파", publishedAt: "2026-08-17", likes: 1500 },
  { number: 4, status: "scheduled" },
];

function renderSection(title: Title, episodes?: readonly TitleEpisode[]) {
  return render(
    <MemoryRouter>
      <TitleEpisodeSection title={title} episodes={episodes} />
    </MemoryRouter>,
  );
}

function openEpisodeTools() {
  const summary = screen.getByText("회차 찾기 · 보기 설정");
  const details = summary.closest("details");
  if (!details) throw new Error("회차 찾기 설정이 없습니다.");
  expect(details.open).toBe(false);
  fireEvent.click(summary);
  expect(details.open).toBe(true);
  return details;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  appConfigState.showAvailability = true;
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

describe("TitleEpisodeSection — 회차 데이터가 없을 때 (현재 계약)", () => {
  it("행을 지어내지 않고 빈 상태와 연재 요약을 정직하게 보여준다", () => {
    renderSection(makeTitle());
    expect(screen.getByRole("heading", { name: /회차/ })).toBeTruthy();
    expect(screen.getByText("회차별 목록은 아직 제공되지 않아요")).toBeTruthy();
    expect(screen.getByText("연재중")).toBeTruthy();
    expect(screen.getByText("월·목 연재")).toBeTruthy();
    // 정렬 토글·회차 링크는 데이터가 있을 때만
    expect(screen.queryByRole("button", { name: "최신부터" })).toBeNull();
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href") ?? "");
    expect(hrefs.some((href) => href.includes("/read/"))).toBe(false);
  });

  it("총 회차 수가 메타에 있으면 빈 상태에도 총수를 표기한다", () => {
    renderSection(makeTitle({ totalEpisodes: 128 }));
    expect(screen.getByText("총 128화")).toBeTruthy();
  });

  it("빈 배열([])도 빈 <ol>이 아니라 빈 상태 안내를 그린다", () => {
    renderSection(makeTitle(), []);
    expect(screen.getByTestId("title-episodes-empty")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText("회차별 목록은 아직 제공되지 않아요")).toBeTruthy();
  });
});

describe("TitleEpisodeSection — 빈 상태의 외부 플랫폼 안내 (D-9)", () => {
  const NAVER_URL = "https://comic.naver.com/webtoon/list?titleId=123";

  it("연재처 URL이 있으면 빈 상태 안에 외부 플랫폼 버튼이 직접 이어진다", () => {
    renderSection(
      makeTitle({
        availability: [{ platformId: "naver-webtoon", pricing: "free", url: NAVER_URL }],
      }),
    );
    expect(screen.getByText("외부 플랫폼에서 보기")).toBeTruthy();
    const cta = screen.getByRole("link", { name: "네이버 웹툰에서 보기 (새 탭)" });
    expect(cta.getAttribute("href")).toBe(
      `/api/go/naver-webtoon?to=${encodeURIComponent(NAVER_URL)}`,
    );
    expect(cta.getAttribute("target")).toBe("_blank");
    expect(cta.getAttribute("rel")).toContain("noopener");
    expect(screen.getByText("무료 공개")).toBeTruthy();
  });

  it("플랫폼이 4곳을 넘으면 앞 3곳만 버튼으로, 나머지는 상세 플랫폼 안내 앵커로 잇는다", () => {
    renderSection(
      makeTitle({
        availability: [
          { platformId: "munpia", pricing: "paid", url: "https://novel.munpia.com/1" },
          { platformId: "ridi", pricing: "paid", url: "https://ridibooks.com/books/1" },
          { platformId: "lezhin", pricing: "subscription", url: "https://www.lezhin.com/ko/comic/x" },
          { platformId: "kakao-page", pricing: "wait-free", url: "https://page.kakao.com/content/1" },
          { platformId: "naver-webtoon", pricing: "free", url: NAVER_URL },
        ],
      }),
    );
    // 무료 → 기다무 → 구독 순으로 앞 3곳
    expect(screen.getByRole("link", { name: "네이버 웹툰에서 보기 (새 탭)" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "카카오페이지에서 보기 (새 탭)" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "레진코믹스에서 보기 (새 탭)" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /리디에서 보기/ })).toBeNull();
    const more = screen.getByRole("link", { name: "다른 플랫폼 2곳 더 보기" });
    expect(more.getAttribute("href")).toBe("#title-availability");
  });

  it("연재처는 알지만 URL이 없으면 링크를 지어내지 않고 준비 중 + 내부 동선을 제공한다", () => {
    renderSection(
      makeTitle({ availability: [{ platformId: "naver-webtoon", pricing: "free" }] }),
    );
    expect(screen.getByText("외부 플랫폼에서 보기")).toBeTruthy();
    expect(screen.getByText(/네이버 웹툰/)).toBeTruthy();
    expect(screen.getByText("링크 준비 중")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /네이버 웹툰에서 보기/ })).toBeNull();
    // 막다른 화면이 되지 않게 내부 동선은 항상 있다
    expect(
      screen.getByRole("link", { name: "김작가의 다른 작품" }).getAttribute("href"),
    ).toBe(`/author/${encodeURIComponent("김작가")}`);
    expect(screen.getByRole("link", { name: "비슷한 작품 탐색하기" }).getAttribute("href")).toBe(
      "/explore",
    );
  });

  it("플랫폼 정보가 전혀 없어도 내부 동선으로 흐름이 이어진다", () => {
    renderSection(makeTitle({ availability: [] }));
    expect(screen.getByText("아직 연결된 연재 플랫폼이 없어요.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "비슷한 작품 탐색하기" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "김작가의 다른 작품" })).toBeTruthy();
  });

  it("플랫폼 노출 킬스위치가 꺼져 있으면 외부 링크·플랫폼명을 빈 상태에도 노출하지 않는다", () => {
    appConfigState.showAvailability = false;
    renderSection(
      makeTitle({
        availability: [{ platformId: "naver-webtoon", pricing: "free", url: NAVER_URL }],
      }),
    );
    expect(screen.queryByRole("link", { name: /네이버 웹툰에서 보기/ })).toBeNull();
    expect(screen.queryByText(/네이버 웹툰/)).toBeNull();
    expect(screen.getByRole("link", { name: "비슷한 작품 탐색하기" })).toBeTruthy();
  });
});

describe("TitleEpisodeSection — 회차 데이터가 있을 때", () => {
  it("긴 목록은 한 구간씩 보이고 더 보기에서 새 회차로 초점을 옮긴다", () => {
    const list = Array.from({ length: 19 }, (_, index) => ({ number: index + 1, title: `검증 회차 ${index + 1}` }));
    renderSection(makeTitle(), list);
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "회차 더 보기 · 14개 남음" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    const firstAdded = screen.getByRole("link", { name: /검증 회차 14/ });
    expect(document.activeElement).toBe(firstAdded);
    const guide = new URL(firstAdded.getAttribute("href") ?? "", "https://local.invalid");
    expect(guide.pathname).toBe("/title/fog-signal/read/14");
    expect(guide.searchParams.get("fromEpisodes")).toBe("episodeRows=10");
  });

  it("최신부터 정렬로 행을 그리고 썸네일·제목·날짜·좋아요·배지를 보여준다", () => {
    vi.setSystemTime(new Date("2026-08-18T12:00:00Z"));
    try {
      renderSection(makeTitle(), EPISODES);
    } finally {
      vi.useRealTimers();
    }
    const list = screen.getByRole("list");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    // 최신부터: 4(예정) → 3 → 2 → 1
    expect(items[0]?.textContent).toContain("공개 예정");
    expect(items[1]?.textContent).toContain("마지막 전파");
    expect(items[1]?.textContent).toContain("NEW");
    expect(items[1]?.textContent).toContain("1.5천");
    expect(items[3]?.textContent).toContain("신호의 시작");
    // 공개 예정 회차는 링크가 아니다
    expect(within(items[0]!).queryByRole("link")).toBeNull();
    const link = within(items[1]!).getByRole("link");
    expect(link.getAttribute("href")).toBe("/title/fog-signal/read/3");
  });

  it("정렬 토글로 첫 화부터로 바꿀 수 있다", () => {
    renderSection(makeTitle(), EPISODES);
    openEpisodeTools();
    fireEvent.click(screen.getByRole("button", { name: "첫 화부터" }));
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items[0]?.textContent).toContain("신호의 시작");
    expect(screen.getByRole("button", { name: "첫 화부터" }).getAttribute("aria-pressed")).toBe("true");
    // REA 뷰 모드 토글(목록형 / 컴팩트 칩) 전환 검증
    const viewGroup = screen.getByTestId("episodes-rea-view-mode");
    const compactBtn = within(viewGroup).getByRole("button", { name: "컴팩트형" });
    fireEvent.click(compactBtn);
    expect(compactBtn.getAttribute("aria-pressed")).toBe("true");
  });

  it("뷰어에서 남긴 진도가 있으면 이어보기 바와 읽음 배지가 붙는다", () => {
    window.localStorage.setItem(
      "toonstudio.reader-progress.v1.guest",
      JSON.stringify({ "fog-signal": { episode: 2, ratio: 0.82, updatedAt: Date.now() } }),
    );
    renderSection(makeTitle(), EPISODES);
    expect(screen.getByText("2화 · 82% 읽음")).toBeTruthy();
    const continueLink = screen.getByRole("link", { name: "이어서 읽기" });
    expect(continueLink.getAttribute("href")).toBe("/title/fog-signal/read/2");
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    const ep1 = items.find((item) => item.textContent?.includes("신호의 시작"));
    const ep2 = items.find((item) => item.textContent?.includes("안개가 짙어지면"));
    expect(ep1?.textContent).toContain("읽음");
    expect(ep2?.textContent).toContain("읽는 중 82%");
    expect(continueLink.closest("details")).toBeNull();
    openEpisodeTools();
    expect(screen.getByTestId("episodes-binge-estimate").textContent).toContain("예상 정주행 약 12분");

    const searchInput = screen.getByTestId("episodes-search-input");
    fireEvent.change(searchInput, { target: { value: "마지막" } });
    const filteredItems = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(filteredItems).toHaveLength(1);
    expect(filteredItems[0]?.textContent).toContain("마지막 전파");
  });
});



describe("회차 이어보기 공개 상태", () => {
  it.each([0.5, 1])("기존 진도 %s가 있어도 미확인 회차를 이어보기로 만들지 않는다", (ratio) => {
    window.localStorage.setItem(
      "toonstudio.reader-progress.v1.guest",
      JSON.stringify({ "fog-signal": { episode: 2, ratio, updatedAt: Date.now() } }),
    );
    renderSection(makeTitle({ totalEpisodes: 100 }));
    expect(screen.queryByRole("link", { name: "이어서 읽기" })).toBeNull();
    expect(screen.queryByRole("link", { name: "다음 화 보기" })).toBeNull();
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href")?.includes("/read/"))).toBe(false);
  });

  it("부분 회차 목록의 빈 번호를 다음 화로 만들지 않는다", () => {
    window.localStorage.setItem(
      "toonstudio.reader-progress.v1.guest",
      JSON.stringify({ "fog-signal": { episode: 2, ratio: 1, updatedAt: Date.now() } }),
    );
    renderSection(makeTitle({ totalEpisodes: 100 }), [{ number: 2 }, { number: 4 }]);
    expect(screen.queryByRole("link", { name: "다음 화 보기" })).toBeNull();
  });

  it("다 읽은 회차 다음이 공개 예정이면 다음 화 버튼을 만들지 않는다", () => {
    window.localStorage.setItem(
      "toonstudio.reader-progress.v1.guest",
      JSON.stringify({ "fog-signal": { episode: 3, ratio: 1, updatedAt: Date.now() } }),
    );
    renderSection(makeTitle(), EPISODES);
    expect(screen.queryByRole("link", { name: "다음 화 보기" })).toBeNull();
  });

  it("다음 회차가 공개 상태면 기존 다음 화 동선을 유지한다", () => {
    window.localStorage.setItem(
      "toonstudio.reader-progress.v1.guest",
      JSON.stringify({ "fog-signal": { episode: 2, ratio: 1, updatedAt: Date.now() } }),
    );
    renderSection(makeTitle(), EPISODES);
    expect(screen.getByRole("link", { name: "다음 화 보기" }).getAttribute("href"))
      .toBe("/title/fog-signal/read/3");
  });
});


describe("회차 탐색의 모바일 터치 영역", () => {
  it("검색과 정렬·표시 방식에 48px 최소높이와 16px 입력을 지정한다 (실측 아님)", () => {
    renderSection(makeTitle(), EPISODES);
    openEpisodeTools();
    expect(screen.getByRole("searchbox").className).toContain("min-h-12");
    for (const label of ["최신부터", "첫 화부터", "리스트형", "컴팩트형"]) {
      expect(screen.getByRole("button", { name: label }).className).toContain("min-h-12");
    }
    fireEvent.click(screen.getByRole("button", { name: "컴팩트형" }));
    expect(screen.getByRole("button", { name: "컴팩트형" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "안개" } });
    expect(screen.getByRole("link", { name: /안개가 짙어지면/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /신호의 시작/ })).toBeNull();
  });
});


it("검색 결과가 없으면 설정을 다시 열고 검색을 지워 원래 목록으로 돌아간다", () => {
  renderSection(makeTitle(), EPISODES);
  const tools = openEpisodeTools();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "없는 회차" } });
  expect(screen.getByRole("status").textContent).toContain("검색 결과가 없어요");
  expect(screen.queryByTestId("title-episodes-empty")).toBeNull();
  expect(screen.queryByRole("list")).toBeNull();
  fireEvent.click(screen.getByText("회차 찾기 · 보기 설정"));
  expect(tools.open).toBe(false);
  const clear = screen.getByRole("button", { name: "검색 지우기" });
  expect(clear.className).toContain("min-h-12");
  fireEvent.click(clear);
  expect(tools.open).toBe(true);
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.getByRole("searchbox").getAttribute("value")).toBe("");
  expect(screen.getAllByRole("listitem")).toHaveLength(EPISODES.length);
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
});

it("설정을 접어도 검색어·정렬·목록 선택과 원래 입력 노드를 유지한다", () => {
  renderSection(makeTitle(), EPISODES);
  const tools = openEpisodeTools();
  const field = screen.getByRole("searchbox") as HTMLInputElement;
  fireEvent.change(field, { target: { value: "안개" } });
  fireEvent.click(screen.getByRole("button", { name: "첫 화부터" }));
  fireEvent.click(screen.getByRole("button", { name: "컴팩트형" }));
  const summary = tools.querySelector("summary");
  if (!summary) throw new Error("설정 제목이 없습니다.");
  summary.focus();
  fireEvent.click(summary);
  expect(tools.open).toBe(false);
  expect(document.activeElement).toBe(summary);
  fireEvent.click(summary);
  expect(tools.open).toBe(true);
  expect(screen.getByRole("searchbox")).toBe(field);
  expect(field.value).toBe("안개");
  expect(screen.getByRole("button", { name: "첫 화부터" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "컴팩트형" }).getAttribute("aria-pressed")).toBe("true");
});
