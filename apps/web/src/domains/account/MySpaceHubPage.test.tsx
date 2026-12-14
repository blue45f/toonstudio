// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MySpaceHubPage } from "./MySpaceHubPage";

import type { PropsWithChildren } from "react";

const fixtures = vi.hoisted(() => ({
  continuity: {
    version: 1 as const,
    recent: [] as Array<{ id: "studio" | "ranking"; href: string; visitedAt: number }>,
    plan: null,
  },
  app: {
    reads: {} as Record<string, string>,
    ratings: {} as Record<string, number>,
    collections: [] as unknown[],
  },
}));

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  getActiveI18nLocale: () => "ko",
  translateBilingualValueForActiveLocale: (_scope: string, ko: unknown) => ko,
  translateCurrentStaticSourceText: (_scope: string, _locale: string, value: string) => value,
  useBilingual: () => (ko: string) => ko,
  useBilingualI18nRevision: () => undefined,
}));

vi.mock("@/shared/lib/i18n", () => ({
  useI18n: (selector: (state: { lang: string }) => unknown) => selector({ lang: "ko" }),
}));

const continuityMocks = vi.hoisted(() => ({
  label: (): string => "창작 스튜디오",
  description: (): string => "마지막 문서와 작업 위치로 돌아가기",
}));

vi.mock("@/shared/lib/creator-continuity", () => ({
  subscribeCreatorContinuity: () => () => undefined,
  getCreatorContinuitySnapshot: () => fixtures.continuity,
  getCreatorContinuityServerSnapshot: () => fixtures.continuity,
  creatorDestinationLabel: () => continuityMocks.label(),
  creatorRecentDestinationDescription: () => continuityMocks.description(),
}));

vi.mock("@/shared/lib/store", () => ({
  useHydrated: () => true,
  useApp: (selector: (state: typeof fixtures.app) => unknown) => selector(fixtures.app),
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ status: "unauthenticated" }),
}));

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

vi.mock("@/shared/components/purpose-experience-stage", () => ({
  PurposeExperienceStage: () => <div data-testid="purpose-stage" />,
  FriendlyQuickGuide: ({ title }: { title: string }) => <div>{title}</div>,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

function MySpaceRouteProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return <><output data-testid="my-space-route">{location.pathname}{location.search}{location.hash}</output><output data-testid="my-space-state">{JSON.stringify(location.state)}</output><button type="button" onClick={() => navigate(-1)}>테스트 뒤로</button><button type="button" onClick={() => navigate(1)}>테스트 앞으로</button></>;
}

function renderPage(initialEntry = "/my") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <MySpaceHubPage />
      <MySpaceRouteProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  fixtures.continuity.recent = [];
  fixtures.app.reads = {};
  fixtures.app.ratings = {};
  fixtures.app.collections = [];
  continuityMocks.label = () => "창작 스튜디오";
  continuityMocks.description = () => "마지막 문서와 작업 위치로 돌아가기";
});

afterEach(cleanup);

describe("MySpaceHubPage next-action center", () => {
  it("starts a new user from create, import or the isolated sample without foregrounding zero stats", () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "아직 이어 갈 스튜디오 작업이 없어요" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "작품 시작하기" }).getAttribute("href")).toBe("/create");
    expect(screen.getByRole("link", { name: "기존 파일 가져오기" }).getAttribute("href")).toBe("/studio/import");
    expect(screen.getByRole("link", { name: "10분 샘플로 보기" }).getAttribute("href")).toBe("/production/projects/sample-project/overview");
    expect(screen.queryByText("읽기 상태")).toBeNull();
    expect(screen.getAllByRole("link", { name: /알림/ }).some((link) => link.getAttribute("href") === "/notifications")).toBe(true);
  });

  it("resumes the most recent Studio location and shows activity only when it exists", () => {
    fixtures.continuity.recent = [{
      id: "studio",
      href: "/studio/p/project-1/d/document-1?resume=latest",
      visitedAt: Date.parse("2026-09-26T01:00:00.000Z"),
    }];
    fixtures.app.reads = { work: "reading" };
    fixtures.app.ratings = { work: 4.5 };
    fixtures.app.collections = [{ id: "favorites" }];

    renderPage();

    expect(screen.getByRole("heading", { name: "가장 최근 작업부터 이어가세요" })).toBeTruthy();
    expect(screen.getByText("마지막 문서와 작업 위치로 돌아가기")).toBeTruthy();
    expect(screen.getByRole("link", { name: /이어서 작업/ }).getAttribute("href")).toBe(
      "/studio/p/project-1/d/document-1?resume=latest",
    );
    // 활동 수는 따로 된 통계 상자 대신 "내 기록"의 읽기 줄 한 곳에만 사실대로 적는다.
    expect(screen.queryByText("읽기 상태")).toBeNull();
    expect(screen.getByTestId("my-space-pulse-summary-reader").textContent).toBe("서재 기록 3건");
    expect(screen.getByText("읽기 1 · 평가 1 · 컬렉션 1")).toBeTruthy();
  });

  it("offers continuing once: one filled action, no second or third resume entry, and no card nested in the continue card", () => {
    const resumeHref = "/studio/p/project-1/d/document-1?resume=latest";
    fixtures.continuity.recent = [{ id: "studio", href: resumeHref, visitedAt: Date.parse("2026-09-26T01:00:00.000Z") }];

    renderPage();

    const root = screen.getByTestId("my-space-hub-root");
    const links = [...root.querySelectorAll("a")];
    expect(links.filter((link) => link.getAttribute("href") === resumeHref)).toHaveLength(1);
    expect(screen.queryByTestId("my-space-pulse-top-cta")).toBeNull();
    expect(screen.queryByText(/스튜디오 바로 열기|최근 열었던 스튜디오 작업부터 이어가요/u)).toBeNull();

    // 채움 단추(주홍 바탕)는 이어서 작업 하나뿐이다.
    const filled = [...root.querySelectorAll("a, button")].filter((node) => /(?:^|\s)bg-accent(?:\s|$)/u.test(node.className));
    expect(filled.map((node) => node.textContent?.trim())).toEqual(["이어서 작업"]);
    expect(screen.getByRole("link", { name: "작업 복구 자료" }).className).toContain("border-line");

    // 이어서 하기 카드 안에는 테두리 카드가 없다(최근 위치는 글 줄로 쓴다).
    const continueCard = screen.getByTestId("my-space-primary-action").closest("[data-my-space-next-action]")?.firstElementChild;
    expect(continueCard).toBeTruthy();
    for (const node of continueCard?.querySelectorAll("div, p, span") ?? []) {
      expect(node.className).not.toMatch(/(?:^|\s)border(?:\s|$)/u);
    }
    expect(screen.getByRole("link", { name: "모든 작품" }).getAttribute("href")).toBe("/studio");
    expect(screen.queryByText("모든 프로젝트")).toBeNull();
  });

  it("names the page once and lists shortcuts as grouped rows without per-row 'open' labels", () => {
    renderPage();

    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("내 공간");
    expect(screen.queryByText("내 작업과 기록")).toBeNull();
    const header = screen.getByTestId("my-space-hub-root").querySelector("[data-my-space-header]");
    expect(header?.textContent).toBe("내 공간");

    const results = screen.getByTestId("my-space-destination-results");
    expect(results.querySelectorAll("[data-site-link-card]")).toHaveLength(0);
    // 바로가기 묶음은 위의 내 기록 줄·필터 칩과 같은 순서(읽기 → 창작 → 계정·AI)라 세로로 짝이 맞는다.
    const groupOrder = [...results.querySelectorAll("[data-my-space-group]")].map((group) => group.getAttribute("data-my-space-group"));
    expect(groupOrder).toEqual(["reader", "creator", "account"]);
    const pulseOrder = [...screen.getByTestId("my-space-daily-pulse-ribbon").querySelectorAll("[data-testid^='my-space-pulse-mode-']")]
      .map((row) => row.getAttribute("data-testid")?.replace("my-space-pulse-mode-", ""));
    expect(pulseOrder).toEqual(groupOrder);
    expect(within(results).getAllByRole("listitem")).toHaveLength(14);
    expect(results.textContent).not.toMatch(/열기/u);
    expect(within(results).getByRole("link", { name: /작품 목록/u }).getAttribute("href")).toBe("/studio");

    // 같은 목적지(내 소재)를 두 번 두지 않는다 — 바로가기에 한 번만 있다.
    const root = screen.getByTestId("my-space-hub-root");
    expect([...root.querySelectorAll("a")].filter((link) => link.getAttribute("href") === "/market/library")).toHaveLength(1);
  });

  it("uses the control radius for the search, link and CSV toggles instead of capsules", () => {
    renderPage();
    for (const id of ["my-space-search-toggle", "my-space-copy-view-link", "my-space-export-csv"]) {
      const node = screen.getByTestId(id);
      expect(node.className).not.toContain("rounded-full");
      expect(node.className).toContain("rounded-[var(--site-control-radius)]");
      expect(node.className).not.toMatch(/(?:^|\s)bg-accent(?:\s|$)/u);
    }
    fireEvent.click(screen.getByTestId("my-space-search-toggle"));
    expect(screen.getByTestId("my-space-search-toggle").className).not.toMatch(/(?:^|\s)bg-accent(?:\s|$)/u);
    expect(screen.getByTestId("my-space-destination-search").className).not.toContain("rounded-full");
  });

  it("does not call a browsing destination 'work' when no Studio visit exists", () => {
    fixtures.continuity.recent = [{ id: "ranking", href: "/ranking", visitedAt: Date.parse("2026-09-26T01:00:00.000Z") }];

    renderPage();

    expect(screen.getByRole("heading", { name: "최근에 보던 곳으로 돌아가기" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "가장 최근 작업부터 이어가세요" })).toBeNull();
    expect(screen.getByRole("link", { name: /이어서 보기/ }).getAttribute("href")).toBe("/ranking");
  });

  it("exposes role-based filter buttons with 44px touch target classes, preserves selection state, and links to AI settings and asset points", () => {
    renderPage();
    const filterGroup = screen.getByRole("group", { name: "내 공간 역할별 보기" });
    const filterButtons = within(filterGroup).getAllByRole("button");
    expect(filterButtons).toHaveLength(4);
    for (const button of filterButtons) {
      expect(button.className).toContain("min-h-11");
      expect(button.className).toContain("min-w-11");
      expect(button.className).toContain("h-auto");
      expect(button.className).toContain("focus-visible:ring-2");
      expect(button.className).not.toContain("min-h-9");
      expect(button.className).not.toContain("h-8");
    }

    fireEvent.click(screen.getByTestId("my-space-role-filter-all"));
    expect(screen.getByTestId("my-space-role-filter-all").getAttribute("aria-pressed")).toBe("true");
    // 명시적인 전체 보기에서는에서는 상시 검색창·보조 건수 문구·오류 배너를 노출하지 않는다
    expect(screen.queryByTestId("my-space-destination-search")).toBeNull();
    expect(screen.queryByTestId("my-space-filter-status")).toBeNull();
    expect(screen.queryByTestId("my-space-filter-empty")).toBeNull();
    expect(screen.getByRole("link", { name: /AI 연결 설정/ }).getAttribute("href")).toBe("/settings/ai");
    expect(screen.getByRole("link", { name: /포인트·정산/ }).getAttribute("href")).toBe("/account/points");

    // 역할 필터 선택 시에만 현재 필터 건수가 나타나고 aria-pressed와 표시 카드가 보존된다
    fireEvent.click(screen.getByTestId("my-space-role-filter-account"));
    expect(screen.getByTestId("my-space-role-filter-account").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("my-space-role-filter-all").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("my-space-filter-status").textContent).toContain("4 / 14");
    expect(screen.queryByTestId("my-space-destination-search")).toBeNull();
    expect(screen.getByRole("link", { name: /AI 연결 설정/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /포인트·정산/ })).toBeNull();

    fireEvent.click(screen.getByTestId("my-space-role-filter-creator"));
    expect(screen.getByTestId("my-space-role-filter-creator").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("my-space-role-filter-account").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("my-space-filter-status").textContent).toContain("6 / 14");
    expect(screen.getByRole("link", { name: /포인트·정산/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /AI 연결 설정/ })).toBeNull();

    fireEvent.click(screen.getByTestId("my-space-role-filter-all"));
    expect(screen.getByTestId("my-space-role-filter-all").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByTestId("my-space-filter-status")).toBeNull();
    expect(screen.getByRole("link", { name: /AI 연결 설정/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /포인트·정산/ })).toBeTruthy();
  });

  it("handles empty/corrupted continuity timestamps, blank labels, and invalid href entries without crashing", () => {
    fixtures.continuity.recent = [
      { id: "studio", href: "", visitedAt: Number.NaN },
      { id: "studio", href: "/studio/p/recovered-project", visitedAt: Number.NaN },
    ];
    continuityMocks.label = () => "   ";
    continuityMocks.description = () => "";

    renderPage();

    expect(screen.getByTestId("my-space-recent-title").textContent).toBe("최근 작업 공간");
    expect(screen.getByTestId("my-space-recent-description").textContent).toBe("이전에 열었던 화면으로 바로 이동해요.");
    expect(screen.getByText("방금 전")).toBeTruthy();
    expect(screen.getByRole("link", { name: /이어서 작업/ }).getAttribute("href")).toBe("/studio/p/recovered-project");
  });

  it("renders decorative 3D emblem tiles cleanly and preserves long Korean/English titles without truncation", () => {
    const longBilingualTitle =
      "초장편 판타지 스튜디오 프로젝트 · UltraLongWebtoonEpisodeProductionWorkflowWithBilingualDirectorCutEdition2026_Chapter99_FinalRevision";
    const longBilingualDescription =
      "마지막 편집 캔버스와 컷 레이어 복원 지점 · /studio/p/ultra-long-bilingual-project-2026/d/episode-99-director-cut-storyboard";
    fixtures.continuity.recent = [
      { id: "studio", href: "/studio/p/long-title", visitedAt: Date.parse("2026-10-01T12:00:00.000Z") },
    ];
    continuityMocks.label = () => longBilingualTitle;
    continuityMocks.description = () => longBilingualDescription;

    renderPage();

    const titleEl = screen.getByTestId("my-space-recent-title");
    const descEl = screen.getByTestId("my-space-recent-description");
    expect(titleEl.textContent).toBe(longBilingualTitle);
    expect(titleEl.className).toContain("break-words");
    expect(titleEl.className).not.toContain("truncate");
    expect(descEl.textContent).toBe(longBilingualDescription);
    expect(descEl.className).toContain("break-words");

    // 14개 바로가기가 장식용 3D 엠블럼(alt="") 타일 그리드로 렌더링되며 명시적 크기를 갖춘다.
    const root = screen.getByTestId("my-space-hub-root");
    const emblems = [...root.querySelectorAll<HTMLImageElement>("[data-my-space-emblem-grid] img")];
    expect(emblems).toHaveLength(14);
    for (const img of emblems) {
      expect(img.getAttribute("alt")).toBe("");
      expect(img.getAttribute("width")).toBeTruthy();
      expect(img.getAttribute("height")).toBeTruthy();
    }
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("내 공간");
  });

  it("shows a 0-result filter state with a 44px reset button and reveals search only on demand ('/' or URL query) with Escape recovery", async () => {
    renderPage("/my?role=unknown-category");

    // 잘못된 URL role 파라미터로 0건이 되었을 때만 빈 상태와 검색/복원 버튼을 표시한다
    const emptyState = screen.getByTestId("my-space-filter-empty");
    expect(emptyState.textContent).toContain("선택한 조건에 맞는 바로가기가 없어요 (0건)");
    const resetButton = screen.getByTestId("my-space-filter-reset");
    expect(resetButton.className).toContain("min-h-11");
    expect(resetButton.className).toContain("min-w-11");

    fireEvent.click(resetButton);
    expect(screen.queryByTestId("my-space-filter-empty")).toBeNull();
    expect(screen.queryByTestId("my-space-destination-search")).toBeNull();
    expect(screen.queryByTestId("my-space-filter-status")).toBeNull();
    expect(screen.getByTestId("my-space-role-filter-all").getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(screen.getByTestId("my-space-role-filter-all"));

    // 필요할 때('/') 검색 입력을 드러내고 0건 안내 및 Escape 복원 검증
    fireEvent.keyDown(screen.getByTestId("my-space-role-filter-all"), { key: "/" });
    const searchInput = await screen.findByTestId("my-space-destination-search");
    await waitFor(() => expect(document.activeElement).toBe(searchInput));
    fireEvent.change(searchInput, { target: { value: "존재하지않는바로가기키워드999" } });
    expect(screen.getByTestId("my-space-filter-empty")).toBeTruthy();
    expect(screen.getByTestId("my-space-filter-status").textContent).toContain("0 / 14");

    fireEvent.keyDown(searchInput, { key: "Escape" });
    expect(screen.queryByTestId("my-space-filter-empty")).toBeNull();
    expect(screen.queryByTestId("my-space-destination-search")).toBeNull();
    expect(screen.queryByTestId("my-space-filter-status")).toBeNull();

    // 역할 필터 버튼 내 키보드 화살표·Home·End·Escape 탐색 복원성 검증
    fireEvent.keyDown(screen.getByTestId("my-space-role-filter-all"), { key: "ArrowRight" });
    expect(screen.getByTestId("my-space-role-filter-reader").getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(screen.getByTestId("my-space-role-filter-reader"));

    fireEvent.keyDown(screen.getByTestId("my-space-role-filter-reader"), { key: "End" });
    expect(screen.getByTestId("my-space-role-filter-account").getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(screen.getByTestId("my-space-role-filter-account"));

    fireEvent.keyDown(screen.getByTestId("my-space-role-filter-account"), { key: "ArrowLeft" });
    expect(screen.getByTestId("my-space-role-filter-creator").getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(screen.getByTestId("my-space-role-filter-creator"));

    fireEvent.keyDown(screen.getByTestId("my-space-role-filter-creator"), { key: "Escape" });
    expect(screen.getByTestId("my-space-role-filter-all").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByTestId("my-space-filter-status")).toBeNull();
    expect(document.activeElement).toBe(screen.getByTestId("my-space-role-filter-all"));
  });

  it("provides a 44px touch-discoverable search toggle and places primary action and destinations ahead of progressive disclosure guides", async () => {
    fixtures.continuity.recent = [
      { id: "studio", href: "/studio/p/project-1/d/document-1?resume=latest", visitedAt: Date.parse("2026-10-01T12:00:00.000Z") },
    ];
    renderPage("/my");

    const root = screen.getByTestId("my-space-hub-root");
    const nextAction = root.querySelector("[data-my-space-next-action='true']");
    const destinations = root.querySelector("#my-space-destinations")?.closest("section");
    const moreDetails = screen.getByTestId("my-space-more-details");
    expect(nextAction).toBeTruthy();
    expect(destinations).toBeTruthy();
    expect(moreDetails.hasAttribute("open")).toBe(false);
    if (nextAction && destinations) {
      expect(Boolean(nextAction.compareDocumentPosition(destinations) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
      expect(Boolean(destinations.compareDocumentPosition(moreDetails) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    }

    const searchToggle = screen.getByTestId("my-space-search-toggle");
    expect(searchToggle.className).toContain("min-h-11");
    expect(searchToggle.className).toContain("min-w-11");
    expect(searchToggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("my-space-destination-search")).toBeNull();

    // 터치/클릭 1회로 검색 입력이 열리고 포커스가 이동한다
    fireEvent.click(searchToggle);
    expect(searchToggle.getAttribute("aria-expanded")).toBe("true");
    const searchInput = await screen.findByTestId("my-space-destination-search");
    await waitFor(() => expect(document.activeElement).toBe(searchInput));

    fireEvent.change(searchInput, { target: { value: "서재" } });
    expect(screen.getByTestId("my-space-filter-status").textContent).toContain("1 / 14");

    // 다시 터치 토글을 누르면 검색어가 초기화되고 입력창이 닫힌다
    fireEvent.click(searchToggle);
    expect(searchToggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("my-space-destination-search")).toBeNull();
    expect(screen.queryByTestId("my-space-filter-status")).toBeNull();
  });
});



it("기본 내 공간(/my)은 choose 게이트 없이 즉시 전체 바로가기 14개를 노출하고 역할 필터 선택 시 해당 목적만 좁혀 보여 준다", () => {
  renderPage();
  expect(screen.getByTestId("my-space-role-filter-all").getAttribute("aria-pressed")).toBe("true");
  expect(within(screen.getByTestId("my-space-destination-results")).getAllByRole("link")).toHaveLength(14);
  expect(screen.queryByTestId("my-space-filter-empty")).toBeNull();
  for (const id of ["reader", "creator", "account"]) {
    expect(screen.getByTestId(`my-space-role-filter-${id}`).getAttribute("aria-pressed")).toBe("false");
  }
  fireEvent.click(screen.getByTestId("my-space-role-filter-reader"));
  const results = screen.getByTestId("my-space-destination-results");
  expect(within(results).getAllByRole("link")).toHaveLength(4);
  expect(within(results).getByRole("link", { name: /내 서재/u }).getAttribute("href")).toBe("/library");
  expect(within(results).queryByRole("link", { name: /프로젝트/u })).toBeNull();
  fireEvent.click(screen.getByTestId("my-space-role-filter-all"));
  expect(within(screen.getByTestId("my-space-destination-results")).getAllByRole("link")).toHaveLength(14);
});

it("role·q를 URL 단일 출처로 사용하고 중복 query·fragment·state와 Back/Forward를 보존한다", () => {
  render(<MemoryRouter initialEntries={[{ pathname: "/my", search: "?role=reader&q=%EC%84%9C%EC%9E%AC&x=1&x=2", hash: "#records", state: { source: "continuity" } }]}><MySpaceHubPage /><MySpaceRouteProbe /></MemoryRouter>);
  expect(screen.getByTestId("my-space-role-filter-reader").getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByTestId("my-space-role-filter-account"));
  const query = screen.getByTestId("my-space-destination-search");
  fireEvent.change(query, { target: { value: "AI" } });
  expect(screen.getByTestId("my-space-route").textContent).toBe("/my?role=account&q=AI&x=1&x=2#records");
  expect(screen.getByTestId("my-space-state").textContent).toBe('{"source":"continuity"}');
  expect(screen.getByRole("link", { name: /AI 연결 설정/u }).getAttribute("href")).toBe("/settings/ai");
  fireEvent.click(screen.getByRole("button", { name: "테스트 뒤로" }));
  expect(screen.getByTestId("my-space-role-filter-reader").getAttribute("aria-pressed")).toBe("true");
  expect((screen.getByTestId("my-space-destination-search") as HTMLInputElement).value).toBe("서재");
  expect(screen.getByTestId("my-space-route").textContent).toBe("/my?role=reader&q=%EC%84%9C%EC%9E%AC&x=1&x=2#records");
  fireEvent.click(screen.getByRole("button", { name: "테스트 앞으로" }));
  expect(screen.getByTestId("my-space-role-filter-account").getAttribute("aria-pressed")).toBe("true");
  expect((screen.getByTestId("my-space-destination-search") as HTMLInputElement).value).toBe("AI");
});

it("역할을 고르지 않아도 검색은 전체 바로가기를 찾고 공유 주소에서 같은 결과를 연다", () => {
  renderPage("/my?q=AI");
  expect(screen.getByTestId("my-space-route").textContent).toBe("/my?q=AI");
  expect(within(screen.getByTestId("my-space-destination-results")).getAllByRole("link")).toHaveLength(1);
  expect(screen.getByRole("link", { name: /AI 연결 설정/u }).getAttribute("href")).toBe("/settings/ai");
});

it("내 기록 목록이 바로가기 위에 표시되고 1탭으로 역할 필터를 전환·해제한다", () => {
  renderPage();
  const ribbon = screen.getByTestId("my-space-daily-pulse-ribbon");
  const destinations = screen.getByTestId("my-space-hub-root").querySelector("#my-space-destinations")?.closest("section");
  expect(destinations).toBeTruthy();
  if (destinations) {
    expect(Boolean(ribbon.compareDocumentPosition(destinations) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
  }
  expect(within(ribbon).getByTestId("my-space-pulse-summary-reader").textContent).toBe("아직 읽은 기록이 없어요");
  expect(within(ribbon).getByTestId("my-space-pulse-summary-creator").textContent).toBe("아직 연 창작 화면이 없어요");

  fireEvent.click(within(ribbon).getByTestId("my-space-pulse-mode-creator"));
  expect(screen.getByTestId("my-space-role-filter-creator").getAttribute("aria-pressed")).toBe("true");
  expect(within(screen.getByTestId("my-space-destination-results")).getAllByRole("link")).toHaveLength(6);

  fireEvent.click(within(ribbon).getByTestId("my-space-pulse-mode-creator"));
  expect(screen.getByTestId("my-space-role-filter-all").getAttribute("aria-pressed")).toBe("true");
  expect(within(screen.getByTestId("my-space-destination-results")).getAllByRole("link")).toHaveLength(14);
});
