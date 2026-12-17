// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TitleDetailBreadcrumb } from "./TitleDetailBreadcrumb";
import { TitleDetailPage } from "./TitleDetailPage";
import { titleEpisodeRowState } from "./title-episode-navigation";

import { useI18n } from "@/shared/lib/i18n-core";

const resource = vi.hoisted(() => ({
  loading: true,
  error: null as string | null,
  notFound: false,
  data: null as Record<string, unknown> | null,
}));
vi.mock("@/platform/use-api-resource", () => ({
  useApiResource: () => ({ ...resource, reload: vi.fn() }),
}));
vi.mock("@/platform/environment/use-app-config", () => ({ useAppConfig: () => ({ showSynopsis: true }) }));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(), useJsonLd: vi.fn(), useMetaDescription: vi.fn(),
  useMetaRobots: vi.fn(), usePageSocialMeta: vi.fn(),
}));

const initialLanguage = useI18n.getState().lang;
afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
});

describe("작품 상세에서 목록 복귀", () => {
  it.each([
    ["ko", "작품 목록", "작품 탐색 경로"],
    ["en", "Story list", "Story navigation"],
  ])("%s에서 현재 작품을 알리고 직접 방문해도 목록으로 이동한다", (lang, label, name) => {
    useI18n.setState({ lang });
    render(<MemoryRouter initialEntries={["/title/direct-visit"]}>
      <Routes>
        <Route path="/title/:slug" element={<TitleDetailBreadcrumb title="아주 긴 제목을 가진 작품의 다음 이야기" />} />
        <Route path="/explore" element={<h1>탐색 목록 도착</h1>} />
      </Routes>
    </MemoryRouter>);
    const navigation = screen.getByRole("navigation", { name });
    expect(navigation.querySelector('[aria-current="page"]')?.textContent).toBe("아주 긴 제목을 가진 작품의 다음 이야기");
    const link = within(navigation).getByRole("link", { name: label });
    expect(link.getAttribute("href")).toBe("/explore");
    fireEvent.click(link);
    expect(screen.getByRole("heading", { name: "탐색 목록 도착" })).toBeTruthy();
  });

  it.each([
    [true, null, false],
    [false, "상세 조회 실패", false],
    [false, null, true],
  ])("로딩=%s 오류=%s 없는 작품=%s에서도 탐색 경로를 제공한다", (loading, error, notFound) => {
    useI18n.setState({ lang: "ko" });
    Object.assign(resource, { loading, error, notFound });
    render(<MemoryRouter initialEntries={["/title/unavailable"]}><TitleDetailPage /></MemoryRouter>);
    const navigation = screen.getByRole("navigation", { name: "작품 탐색 경로" });
    expect(within(navigation).getByRole("link", { name: "작품 목록" }).getAttribute("href")).toBe("/explore");
    expect(navigation.querySelector('[aria-current="page"]')?.textContent).toBe("작품 상세");
    if (loading) expect(screen.getByRole("status", { name: "작품 정보를 불러오는 중" })).toBeTruthy();
  });
});

it("오류 재시도에 페이지 호출부의 48px 논리 최소크기를 지정한다 (실측 아님)", () => {
  useI18n.setState({ lang: "ko" });
  Object.assign(resource, { loading: false, error: "상세 조회 실패", notFound: false });
  render(<MemoryRouter initialEntries={["/title/unavailable"]}><TitleDetailPage /></MemoryRouter>);
  const alert = screen.getByRole("alert");
  expect(alert.classList.contains("[&>button]:[min-block-size:3rem]!")).toBe(true);
  expect(within(alert).getByRole("button").parentElement).toBe(alert);
});

it.each([undefined, "아주 긴 작품 제목을 가진 현재 작품"])("작품 목록 복귀는 제목=%s에서도 48px 논리 경계와 실제 목록 경로를 유지한다 (실측 아님)", (title) => {
  useI18n.setState({ lang: "ko" });
  render(<MemoryRouter initialEntries={["/title/direct-visit"]}>
    <Routes>
      <Route path="/title/:slug" element={<TitleDetailBreadcrumb title={title} />} />
      <Route path="/explore" element={<h1>작품 목록 도착</h1>} />
    </Routes>
  </MemoryRouter>);
  const back = within(screen.getByRole("navigation", { name: "작품 탐색 경로" })).getByRole("link", { name: "작품 목록" });
  expect(back.classList.contains("min-h-12")).toBe(true);
  expect(back.classList.contains("min-w-12")).toBe(true);
  expect(back.classList.contains("[min-block-size:3rem]!")).toBe(true);
  expect(back.classList.contains("-ml-2")).toBe(true);
  back.focus();
  expect(document.activeElement).toBe(back);
  fireEvent.click(back);
  expect(screen.getByRole("heading", { name: "작품 목록 도착" })).toBeTruthy();
});

describe("작품 상세 중첩 접기 평탄화 및 단일 탭 전환", () => {
  const sampleTitle = {
    id: "t-flat-1",
    slug: "starlight-flat",
    type: "webtoon",
    title: "별빛 평탄화 테스트",
    author: "테스트 작가",
    genres: ["판타지"],
    tags: ["회귀", "성장"],
    synopsis: "중첩 접기 없는 작품 상세 테스트 시놉시스",
    cover: ["oklch(0.45 0.14 260)", "oklch(0.28 0.1 240)"],
    status: "ongoing",
    ageRating: "all",
    releaseYear: 2026,
    updateDays: ["월"],
    availability: [{ platformId: "naver-webtoon", pricing: "free", url: "https://comic.naver.com/" }],
    stats: {
      views: 12000,
      likes: 850,
      bookmarks: 430,
      ratingAvg: 4.8,
      ratingCount: 120,
      ratingDist: [2, 3, 5, 20, 90],
      rankDelta: 1,
      trendingScore: 88,
      completionRate: 76,
      bingeIndex: 82,
    },
  };
  const sampleDetail = {
    title: sampleTitle,
    original: sampleTitle,
    reviews: [],
    similar: [],
    byAuthor: [],
    adaptations: [],
    hasFamily: false,
    reviewAvg: 4.8,
    reviewCount: 120,
    generatedAt: "2026-11-08T00:00:00.000Z",
    source: "test",
  };

  afterEach(() => {
    resource.data = null;
  });

  it("렌더된 DOM에 중첩 <details>가 0건이고 보조·관련 도구를 단일 탭으로 전환한다", () => {
    useI18n.setState({ lang: "ko" });
    Object.assign(resource, { loading: false, error: null, notFound: false, data: sampleDetail });
    const { container } = render(
      <MemoryRouter initialEntries={["/title/starlight-flat"]}>
        <Routes>
          <Route path="/title/:slug" element={<TitleDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(container.querySelectorAll("details details")).toHaveLength(0);
    expect(screen.queryByTestId("title-creator-direct-bridge")).toBeNull();
    const coverStage = screen.getByTestId("title-detail-cover-stage");
    expect(coverStage.className).toContain("atelier-emblem-stage");
    // 표지·제목·이어 보기 다음의 요약 도식과 어디서 봐는 "한눈에 보기" 하나에 접혀 있다(접기 안 접기는 없다).
    const glance = screen.getByTestId("title-at-a-glance") as HTMLDetailsElement;
    expect(glance.open).toBe(false);
    const visualStrip = screen.getByTestId("title-visual-summary-strip");
    expect(visualStrip.closest("details")).toBe(glance);
    expect(within(visualStrip).getByTestId("title-summary-rating-bars")).toBeTruthy();
    expect(within(visualStrip).getByTestId("title-summary-completion-ring").textContent).toContain("76%");
    expect(within(visualStrip).getByTestId("title-summary-three-cut-diagram").querySelector("svg")).toBeTruthy();
    const promoted = screen.getByTestId("title-where-to-read-highlight");
    expect(promoted.closest("details")).toBe(glance);
    const promotedCta = within(promoted).getByTestId("title-promoted-three-cut-cta");
    expect(promotedCta.getAttribute("href")).toContain("/studio/");
    // 채운 단추는 이어 보기 하나다. 3컷 시작은 선 단추로 남는다.
    expect(promotedCta.className).not.toContain("bg-accent");

    const secondary = screen.getByTestId("title-detail-secondary-tools") as HTMLDetailsElement;
    const related = screen.getByTestId("title-detail-related-tools") as HTMLDetailsElement;
    expect(secondary.open).toBe(false);
    expect(related.open).toBe(false);
    expect(secondary.contains(related)).toBe(false);

    // 보조 도구 탭 전환 (감상처·가격 → 창작·바로가기)
    const secondaryTabs = within(secondary).getByRole("tablist", { name: "작품 보조 도구 선택" });
    fireEvent.click(within(secondaryTabs).getByRole("tab", { name: "창작·바로가기" }));
    expect(within(secondaryTabs).getByRole("tab", { name: "창작·바로가기" }).getAttribute("aria-selected")).toBe("true");
    const creationBridge = within(secondary).getByTestId("title-detail-creation-bridge");
    expect(creationBridge.tagName).toBe("SECTION");
    expect(within(creationBridge).getByRole("link", { name: "3컷 이야기 만들기" }).getAttribute("href")).toBe("/create");
  });

  it("연재처(availability) 데이터가 없는 작품에서도 3컷 연출 시작 브리지를 한눈에 보기 안에 둔다", () => {
    useI18n.setState({ lang: "ko" });
    Object.assign(resource, {
      loading: false,
      error: null,
      notFound: false,
      data: { ...sampleDetail, title: { ...sampleTitle, availability: [] } },
    });
    render(
      <MemoryRouter initialEntries={["/title/starlight-flat"]}>
        <Routes>
          <Route path="/title/:slug" element={<TitleDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const promoted = screen.getByTestId("title-where-to-read-highlight");
    expect(promoted.closest("details")).toBe(screen.getByTestId("title-at-a-glance"));
    expect(within(promoted).queryByText("어디서 봐")).toBeNull();
    const cta = within(promoted).getByTestId("title-promoted-three-cut-cta");
    expect(cta.getAttribute("href")).toContain("/studio/new?");
    expect(cta.getAttribute("href")).toContain("template=three-cut-remix");
    expect(cta.getAttribute("href")).toContain("lane=storyboard");
  });

  it.each([
    [undefined, false, "title-episode-row-3"],
    ["scheduled", false, "episodes"],
    [undefined, true, "outside-link"],
  ])("읽기 복귀 시 행 상태=%s, 초점 이동=%s에서 대상 %s에 초점을 둔다", (status, focusElsewhere, expectedId) => {
    useI18n.setState({ lang: "ko" });
    Object.assign(resource, { loading: true, error: null, notFound: false, data: null });
    const returnFixture = () => (
      <MemoryRouter initialEntries={["/reader"]}>
        <button id="outside-link" type="button">다른 메뉴</button>
        <Routes>
          <Route path="/reader" element={
            <Link to="/title/starlight-flat?episodeView=compact" state={titleEpisodeRowState("starlight-flat", 3)}>
              회차 행으로 복귀
            </Link>
          } />
          <Route path="/title/:slug" element={<TitleDetailPage />} />
        </Routes>
      </MemoryRouter>
    );
    const view = render(<div data-loaded={false}>{returnFixture()}</div>);
    fireEvent.click(screen.getByRole("link", { name: "회차 행으로 복귀" }));
    if (focusElsewhere) screen.getByRole("button", { name: "다른 메뉴" }).focus();
    Object.assign(resource, { loading: false, data: { ...sampleDetail, episodes: [{ number: 3, status }] } });
    view.rerender(<div data-loaded={true}>{returnFixture()}</div>);
    expect(document.activeElement?.id).toBe(expectedId);
  });

  it("직접 앵커(#title-character-talk) 진입 시 관련 도구 접기와 해당 탭을 자동으로 연다", () => {
    useI18n.setState({ lang: "ko" });
    Object.assign(resource, { loading: false, error: null, notFound: false, data: sampleDetail });
    render(
      <MemoryRouter initialEntries={["/title/starlight-flat#title-character-talk"]}>
        <Routes>
          <Route path="/title/:slug" element={<TitleDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );

    const related = screen.getByTestId("title-detail-related-tools") as HTMLDetailsElement;
    expect(related.open).toBe(true);
    const communityTab = within(related).getByRole("tab", { name: "유니버스·팬·캐릭터" });
    expect(communityTab.getAttribute("aria-selected")).toBe("true");
    const talkAnchor = document.getElementById("title-character-talk");
    expect(talkAnchor?.closest("[hidden]")).toBeNull();
  });
});

it.each([
  ["ko", "작품 상세를 불러오지 못했어요."],
  ["en", "Couldn't load this title."],
])("%s 오류 상태는 한 언어로만 안내하고 재시도 버튼을 둔다", (lang, title) => {
  useI18n.setState({ lang });
  Object.assign(resource, { loading: false, error: "서버 원문 메시지", notFound: false, data: null });
  render(<MemoryRouter initialEntries={["/title/unavailable"]}><TitleDetailPage /></MemoryRouter>);
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toContain(title);
  expect(within(alert).getByRole("button")).toBeTruthy();
  if (lang === "en") expect(alert.textContent ?? "").not.toMatch(/[가-힣]/u);
});
