// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CreatorHubPage } from "./CreatorHubPage";
import { isIntroShown, openIntro } from "./scene-test-helpers";
import { RESEARCH_DESK_SESSION_KEY } from "./research-desk-session";

import type { CreatorResource, CreatorWorkspace } from "@/shared/lib/creator-resources";

import { creatorWorkspaceStorageKey } from "@/shared/lib/creator-workspace-persistence";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

// 이 테스트들은 비로그인 상태라 워크스페이스가 게스트 파티션 키에 저장된다(소유자 스코프).
const GUEST_WORKSPACE_KEY = creatorWorkspaceStorageKey("guest");

vi.mock("./ProviderStatus", () => ({ ProviderStatus: () => <p>provider-status-loaded</p> }));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}{location.hash}</output>;
}

function resource(options: Partial<CreatorResource> & Pick<CreatorResource, "id" | "provider" | "title">): CreatorResource {
  const sourceUrl = options.provider === "met"
    ? "https://www.metmuseum.org/art/collection/search/1"
    : options.provider === "bizinfo"
      ? "https://www.bizinfo.go.kr/example"
      : "https://openlibrary.org/works/OL1W";
  return {
    creator: "Creator",
    description: "Detailed visual reference",
    sourceUrl,
    license: options.provider === "met" ? "CC0" : "metadata-only",
    licenseUrl: "",
    credit: "Provider",
    fetchedAt: "2026-09-08T00:00:00.000Z",
    ...options,
  };
}

function workspace(values: Partial<CreatorWorkspace> = {}): CreatorWorkspace {
  return { version: 1, saved: [], story: {}, checks: [], ...values };
}

function renderPage(entry = "/research") {
  return render(<MemoryRouter initialEntries={[entry]}><CreatorHubPage /><LocationProbe /></MemoryRouter>);
}

function openSourceTools() {
  const summary = screen.getByText("자료 도구");
  fireEvent.click(summary);
  expect(summary.closest("details")?.open).toBe(true);
}

function openDeskTab(name: RegExp | string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /^리서치 데스크 작업 영역: /u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}

/** 지금 열린 작업 영역의 이름이 적힌 단추. */
const areaMenu = (current: string) => screen.getByRole("button", { name: `리서치 데스크 작업 영역: ${current}` });


beforeEach(() => {
  localStorage.clear();
  setStudioUiExperienceLevel("simple");
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), {
    locks: { request: async (_name: string, _options: unknown, operation: () => unknown) => operation() },
  }));
});

afterEach(() => {
  cleanup();
  setStudioUiExperienceLevel("simple");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("research command center", () => {
  it("검색 방법을 왕복해도 미제출 검색 문장 DOM을 유지하고 숨긴 검색의 단축키는 작동하지 않는다", () => {
    renderPage("/research");
    const query = screen.getByRole("searchbox", { name: "시각 레퍼런스 검색" });
    fireEvent.change(query, { target: { value: "미제출 문장" } });
    openDeskTab("장면으로 찾기");
    const sentence = screen.getByRole("searchbox", { name: /찾고 싶은 장면이나 소재를 문장으로/ });
    sentence.focus();
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    expect(document.activeElement).toBe(sentence);
    openDeskTab("진행 현황");
    expect(screen.getByRole("searchbox", { name: "시각 레퍼런스 검색" })).toBe(query);
    expect(query).toHaveProperty("value", "미제출 문장");
  });
  it.each(["#%E0%A4%A", "#missing-research-target", "#saved-board"])("%s 는 도구 밖이거나 잘못된 앵커이므로 안내를 열지 않는다", async (hash) => {
    const { container } = renderPage(`/research?view=board${hash}`);
    await waitFor(() => expect(areaMenu("저장 보드")).toBeTruthy());
    expect(container.querySelector<HTMLDetailsElement>("[data-research-tools-disclosure]")?.open).toBe(false);
    if (hash !== "#saved-board") expect(screen.getByTestId("location").textContent).toBe(`/research?view=board${hash}`);
  });

  it("자료 도구가 닫혀도 로컬 저장 안내와 읽기 실패를 숨기거나 원본을 덮지 않는다", async () => {
    localStorage.setItem(GUEST_WORKSPACE_KEY, "invalid-synthetic-backup");
    const { container } = renderPage();
    const tools = container.querySelector<HTMLDetailsElement>("[data-research-tools-disclosure]")!;
    expect(tools.open).toBe(false);
    const notice = screen.getByText(/자료와 기획서는 이 브라우저에만 저장돼요/u);
    expect(notice.closest("details")).toBeNull();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("저장 보드를 읽을 수 없어요");
    expect(alert.closest("details")).toBeNull();
    expect(localStorage.getItem(GUEST_WORKSPACE_KEY)).toBe("invalid-synthetic-backup");
    fireEvent.keyDown(areaMenu("진행 현황"), { key: "Enter" });
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(5);
  });

  it.each(["research-categories", "research-recipes", "research-recipe-bg3d", "%72esearch%2Drecipes", "research%2Drecipe-bg3d"])("%s 앵커는 자료 도구만 열고 저장 보드 탭과 URL을 보존한다", async (anchor) => {
    const { container } = renderPage(`/research?view=board#${anchor}`);
    await waitFor(() => expect(container.querySelector<HTMLDetailsElement>("[data-research-tools-disclosure]")?.open).toBe(true));
    expect(areaMenu("저장 보드")).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe(`/research?view=board#${anchor}`);
    expect(document.getElementById(decodeURIComponent(anchor))).toBeTruthy();
  });

  it("Router 링크로 자료 앵커에 이동하면 닫힌 도구를 열고 현재 탭을 유지한다", async () => {
    const { container } = render(<MemoryRouter initialEntries={["/research?view=board"]}><CreatorHubPage /><Link to="/research?view=board#research-categories">자료 범주로 이동</Link><LocationProbe /></MemoryRouter>);
    const tools = container.querySelector<HTMLDetailsElement>("[data-research-tools-disclosure]")!;
    expect(tools.open).toBe(false);
    fireEvent.click(screen.getByRole("link", { name: "자료 범주로 이동" }));
    await waitFor(() => expect(tools.open).toBe(true));
    expect(screen.getByRole("list", { name: "리서치 자료 범주" })).toBeTruthy();
    expect(areaMenu("저장 보드")).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/research?view=board#research-categories");
  });


  it("검색 다음에 작업 탭을 두고 부가 자료를 접어도 입력과 링크를 보존한다", async () => {
    const { container } = renderPage();
    const workspaceRegion = screen.getByRole("region", { name: "내 리서치 작업공간" });
    const tools = container.querySelector<HTMLDetailsElement>("[data-research-tools-disclosure]")!;
    expect(tools.open).toBe(false);
    expect(workspaceRegion.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 처음 온 사람에게는 접힌 글 대신 그림 세 칸이 작업 탭 바로 아래에 있다.
    const guide = screen.getByTestId("research-visual-starter-card");
    expect(within(guide).getAllByRole("listitem")).toHaveLength(3);
    expect(guide.closest("details")).toBeNull();
    const areas = areaMenu("진행 현황");
    expect(areas.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    openDeskTab("리서치 초점");
    const title = screen.getByLabelText<HTMLInputElement>("리서치 이름");
    fireEvent.change(title, { target: { value: "합성 리서치 초점" } });
    openSourceTools();
    expect(screen.getByRole("link", { name: /작품 메타데이터를 비교하려면/u }).getAttribute("href")).toBe("/research/catalog");
    fireEvent.click(screen.getByText("자료 도구"));
    expect(tools.open).toBe(false);
    openDeskTab("진행 현황");
    openDeskTab("리서치 초점");
    expect(screen.getByLabelText<HTMLInputElement>("리서치 이름").value).toBe("합성 리서치 초점");
    await waitFor(() => expect(JSON.parse(localStorage.getItem(RESEARCH_DESK_SESSION_KEY)!).title).toBe("합성 리서치 초점"));
  });


  it("starts with an honest empty state, validates a query, and navigates to the selected provider workflow", async () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "리서치" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "첫 장면의 근거를 하나 저장하세요" })).toBeTruthy();
    // 아무것도 하지 않은 첫 방문에는 0으로 채운 통계 대신 다음 행동과 짧은 안내만 보인다.
    expect(screen.queryByText("저장한 자료")).toBeNull();
    const steps = within(screen.getByTestId("research-visual-starter-card")).getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual([
      expect.stringContaining("장면 고르기"), expect.stringContaining("자료 찾기"), expect.stringContaining("노트에 붙이기"),
    ]);
    // 저장한 것이 없으면 출처 점검은 더보기에서 연다.
    expect(screen.queryByText("데이터 제공처 연결 상태와 한계 확인")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "출처 점검" }));
    expect(screen.getByText("출처 점검").closest("details")?.open).toBe(true);
    expect(screen.queryByText("provider-status-loaded")).toBeNull();

    const query = screen.getByRole("searchbox", { name: "시각 레퍼런스 검색" });
    fireEvent.change(query, { target: { value: "x" } });
    fireEvent.submit(query.closest("form")!);
    expect(screen.getByRole("alert").textContent).toContain("2~80자");

    fireEvent.click(screen.getByRole("button", { name: /글로벌 판본/u }));
    expect(screen.getByRole("searchbox", { name: "글로벌 판본 검색" }).getAttribute("placeholder")).toContain("Alice");
    // 추천 검색어는 빈 검색 칸에 초점이 올 때만 나온다.
    const bookQuery = screen.getByRole("searchbox", { name: "글로벌 판본 검색" });
    expect(screen.queryByRole("button", { name: "Alice in Wonderland" })).toBeNull();
    fireEvent.focus(bookQuery);
    fireEvent.change(bookQuery, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Alice in Wonderland" }));
    fireEvent.submit(screen.getByRole("searchbox", { name: "글로벌 판본 검색" }).closest("form")!);
    expect(screen.getByTestId("location").textContent).toBe("/research/books?q=Alice+in+Wonderland&page=1");

    const details = screen.getByText("데이터 제공처 연결 상태와 한계 확인").closest("details")!;
    details.open = true;
    fireEvent(details, new Event("toggle"));
    expect(await screen.findByText("provider-status-loaded")).toBeTruthy();
  });

  it("persists a bounded research focus, supports keyboard search, and records cross-source launches", async () => {
    renderPage();
    openDeskTab("리서치 초점");
    const title = screen.getByLabelText("리서치 이름");
    const question = screen.getByLabelText("핵심 질문");
    const context = screen.getByLabelText("시대·장소·제약");
    fireEvent.change(title, { target: { value: "1화 야간 역무실" } });
    fireEvent.change(question, { target: { value: "역무원이 쓰던 도구는 무엇인가?" } });
    fireEvent.change(context, { target: { value: "1920년대 겨울밤" } });
    fireEvent.click(screen.getByRole("button", { name: "작품·판본" }));

    const search = screen.getByRole("searchbox", { name: "글로벌 판본 검색" });
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    expect(document.activeElement).toBe(search);
    fireEvent.change(search, { target: { value: "Alice in Wonderland" } });
    expect(screen.getByRole("button", { name: "시각 레퍼런스에서 Alice in Wonderland 검색" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "작가 기회에서 Alice in Wonderland 검색" }));

    expect(screen.getByTestId("location").textContent).toBe("/opportunities?q=Alice+in+Wonderland&page=1");
    await waitFor(() => {
      const persisted = JSON.parse(localStorage.getItem(RESEARCH_DESK_SESSION_KEY)!) as { title: string; intent: string; history: unknown[] };
      expect(persisted).toMatchObject({ title: "1화 야간 역무실", intent: "edition" });
      expect(persisted.history).toHaveLength(1);
    });
    expect(screen.getByRole("button", { name: "작가 기회 검색어 Alice in Wonderland 다시 사용" })).toBeTruthy();
  });

  it("shows workspace evidence, recent sources, filtering, removal, and a downloadable research brief", async () => {
    const saved = [
      resource({ id: "met:costume", provider: "met", title: "Costume reference", imageUrl: "https://images.metmuseum.org/CRDImages/as/original/DP251139.jpg" }),
      resource({ id: "openlibrary:edition", provider: "openlibrary", title: "Edition reference" }),
      resource({ id: "bizinfo:grant", provider: "bizinfo", title: "Grant reference", deadline: "2026-09-20" }),
    ];
    localStorage.setItem(GUEST_WORKSPACE_KEY, JSON.stringify(workspace({
      saved,
      story: { title: "Night Train", protagonist: "Mina", desire: "Escape", obstacle: "Closed border" },
      checks: ["publish-rights"],
    })));
    const createUrl = vi.fn<(blob: Blob) => string>(() => "blob:research-brief");
    const revokeUrl = vi.fn();
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL = createUrl;
      static revokeObjectURL = revokeUrl;
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    const { container } = renderPage();
    const overview = screen.getByText("저장한 자료").closest("div")!;
    await waitFor(() => expect(within(overview).getByText("3")).toBeTruthy());
    expect(screen.getByRole("heading", { name: "다시 볼 자료" })).toBeTruthy();
    const checks = screen.getByText("출처 점검").closest("details")!;
    fireEvent.click(within(checks).getByText("출처 점검"));
    expect(checks.open).toBe(true);
    expect(screen.getByRole("heading", { name: "자료가 많은가보다 무엇이 비어 있는가" })).toBeTruthy();
    openSourceTools();
    expect(container.querySelector('img[src="https://images.metmuseum.org/CRDImages/as/original/DP251139.jpg"]')).toBeTruthy();
    expect(screen.getByRole("heading", { name: "무엇을 찾을 수 있나요" })).toBeTruthy();
    // 범주 타일은 이 브라우저에 저장한 자료 수를 제공처 기준으로 함께 보여 준다(Met 1개).
    const referenceTile = screen.getByRole("link", { name: /레퍼런스 아틀라스/u });
    expect(referenceTile.getAttribute("href")).toBe("/research/assets");
    expect(referenceTile.textContent).toContain("저장 1");

    openDeskTab(/저장 보드/u);
    expect(screen.getByTestId("location").textContent).toBe("/research?view=board");
    const board = screen.getByRole("heading", { name: "저장한 자료 찾기" }).closest("section")!;
    const boardQuery = within(board).getByRole("searchbox", { name: "제목·저작자·설명·ISBN 검색" });
    fireEvent.change(boardQuery, { target: { value: "Costume" } });
    expect(within(board).getByRole("status").textContent).toContain("전체 3개 중 1개");
    fireEvent.click(within(board).getByRole("button", { name: "필터 초기화" }));
    expect((boardQuery as HTMLInputElement).value).toBe("");

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "리서치 브리프 내보내기" }));
    expect(createUrl).toHaveBeenCalledTimes(1);
    expect(createUrl.mock.calls[0]![0]).toBeInstanceOf(Blob);
    expect(click.mock.instances[0]).toHaveProperty("download", "toonstudio-research-brief.md");
    act(() => vi.advanceTimersByTime(10_000));
    expect(revokeUrl).toHaveBeenCalledWith("blob:research-brief");
    vi.useRealTimers();

    fireEvent.click(within(board).getByRole("button", { name: "Costume reference 저장 해제" }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(GUEST_WORKSPACE_KEY)!).saved).toHaveLength(2));
  });

  it("merges a valid backup without discarding the current board", async () => {
    localStorage.setItem(GUEST_WORKSPACE_KEY, JSON.stringify(workspace({
      saved: [resource({ id: "met:current", provider: "met", title: "Current source" })],
      story: { title: "Current title" },
    })));
    vi.spyOn(window, "confirm").mockReturnValue(true);
    renderPage("/research?view=board");
    const input = await screen.findByLabelText("백업 합치기 · 현재 자료와 작성한 기획서 유지");
    const incoming = workspace({
      saved: [resource({ id: "openlibrary:new", provider: "openlibrary", title: "Backup source" })],
      story: { title: "Backup title", protagonist: "Backup protagonist" },
    });
    const file = new File([JSON.stringify(incoming)], "board.json", { type: "application/json" });
    if (typeof file.text !== "function") Object.defineProperty(file, "text", { value: async () => JSON.stringify(incoming) });
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByText("현재 작업을 유지하고 백업을 합쳤어요.")).toBeTruthy();
    const restored = JSON.parse(localStorage.getItem(GUEST_WORKSPACE_KEY)!) as CreatorWorkspace;
    expect(restored.saved.map((item) => item.title)).toEqual(["Current source", "Backup source"]);
    expect(restored.story.title).toBe("Current title");
    expect(restored.story.protagonist).toBe("Backup protagonist");
  });

  it("keeps source tools available on demand and every workspace area one tab away", async () => {
    localStorage.setItem(GUEST_WORKSPACE_KEY, JSON.stringify(workspace({
      saved: [
        resource({ id: "met:one", provider: "met", title: "One" }),
        resource({ id: "met:two", provider: "met", title: "Two" }),
        resource({ id: "met:three", provider: "met", title: "Three" }),
        resource({ id: "openlibrary:four", provider: "openlibrary", title: "Four" }),
      ],
      story: { title: "A", protagonist: "B", desire: "C", obstacle: "D" },
    })));
    renderPage("/research#saved-board");

    // 검색과 작업 탭을 먼저 두고, 범주·추천은 펼쳐서 접근한다.
    openSourceTools();
    expect(screen.getByRole("searchbox", { name: "시각 레퍼런스 검색" })).toBeTruthy();
    const categories = screen.getByRole("list", { name: "리서치 자료 범주" });
    expect(within(categories).getAllByRole("link").length).toBeGreaterThanOrEqual(10);
    expect(within(categories).getByRole("link", { name: /3D 모델·HDRI/u }).textContent).toContain("CC0");
    expect(within(categories).getByRole("link", { name: /공개 데이터/u }).textContent).toMatch(/출처 \d+곳/u);
    // 이용 조건은 타일 배지와 같은 낱말(CC0·참고용)로 한 줄 안내한다.
    const licenseLine = document.querySelector("[data-research-license-line]")?.textContent ?? "";
    expect(licenseLine).toContain("CC0");
    expect(licenseLine).toContain("참고용");
    expect(licenseLine).toContain("저장하면 출처·조건이 함께 남아요");
    expect(within(categories).getByRole("link", { name: /폰트·레터링/u }).getAttribute("href")).toBe("/research/fonts");
    const recipes = screen.getByRole("list", { name: "작업별 추천 조합" });
    const backgroundRecipe = within(recipes).getByRole("heading", { name: "3D 배경 세트" }).closest("article")!;
    expect(within(backgroundRecipe).getByRole("link", { name: /HDRI 조명/u }).getAttribute("href")).toBe("/research/3d-assets?q=sunset&page=1");
    expect(within(backgroundRecipe).getByRole("link", { name: /3D 배경에서 조립/u }).getAttribute("href")).toBe("/studio/bg3d");
    // 추천 조합 카드에는 생성형 예시 그림·장식 머리표가 없다.
    expect(recipes.querySelectorAll("img")).toHaveLength(0);
    expect(screen.queryByText("제작 연결 흐름")).toBeNull();

    // 예전 섹션 앵커(#saved-board)로 들어오면 저장 보드 탭이 열린다.
    await waitFor(() => expect(areaMenu("저장 보드")).toBeTruthy());
    expect(screen.getByRole("heading", { name: "저장한 자료 찾기" })).toBeTruthy();
    // 화면이 바뀌어도 패널은 자기 영역의 이름으로 읽힌다.
    expect(screen.getByRole("tabpanel", { name: "저장 보드" })).toBeTruthy();

    openDeskTab("장면으로 찾기");
    expect(areaMenu("장면으로 찾기")).toBeTruthy();
    // 지금 영역은 목록에서 하나만 켜져 있다.
    fireEvent.keyDown(areaMenu("장면으로 찾기"), { key: "Enter" });
    expect(screen.getAllByRole("menuitemcheckbox", { checked: true }).map((item) => item.textContent)).toEqual(["장면으로 찾기"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    // 한 번 연 패널은 숨김 상태로 유지되어 입력값을 잃지 않는다.
    expect(screen.getByRole("heading", { name: "저장한 자료 찾기", hidden: true }).closest("[role=tabpanel]")?.hasAttribute("hidden")).toBe(true);
    openDeskTab(/판단 노트/u);
    expect(screen.getByRole("heading", { name: "자료를 장면 선택으로 바꾸는 판단 노트" })).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/research?view=notes");
  });

  it("공정별 맞춤 리소스 추천 선택기를 통해 현재 제작 단계에 맞는 도구와 레퍼런스 DB를 즉시 제안한다", () => {
    renderPage("/research");

    openSourceTools();
    const recommender = screen.getByRole("region", {
      name: "지금 어느 작업 단계이신가요? 공정별 맞춤 리소스 추천",
    });
    expect(recommender).toBeTruthy();
    expect(within(recommender).getByRole("link", { name: /시대·복식·건축 고증 자료실/u }).getAttribute("href"))
      .toBe("/research/assets");

    fireEvent.click(within(recommender).getByRole("button", { name: "3D·배경" }));
    expect(within(recommender).getByRole("link", { name: /3D 배경 스테이지 조립/u }).getAttribute("href"))
      .toBe("/studio/bg3d");

    fireEvent.click(within(recommender).getByRole("button", { name: "식자·편집" }));
    expect(within(recommender).getByRole("link", { name: /상업 이용 가능 폰트·레터링/u }).getAttribute("href"))
      .toBe("/research/fonts");
  });

  it("GAP-R6-05: 아코디언 화살표 모션 감쇠, 320px 권리·최근 저장 카드 반응형 열 분할, 공정 토글 44px 타깃을 보장한다", async () => {
    localStorage.setItem(GUEST_WORKSPACE_KEY, JSON.stringify(workspace({
      saved: [
        resource({ id: "met:costume", provider: "met", title: "Costume reference" }),
      ],
    })));
    const { container } = renderPage("/research#research-coverage");

    const workspaceRoot = container.querySelector("#research-workspace")!;
    const chevrons = Array.from(workspaceRoot.querySelectorAll("summary svg.transition-transform"));
    expect(chevrons.length).toBeGreaterThanOrEqual(1);
    for (const chevron of chevrons) {
      expect(chevron.getAttribute("class") ?? "").toContain("motion-reduce:transition-none");
    }

    const rightsDl = container.querySelector("section[aria-labelledby='research-rights-title'] dl")!;
    expect(rightsDl).toBeTruthy();
    expect(rightsDl.className).toContain("grid-cols-1");
    expect(rightsDl.className).toContain("sm:grid-cols-3");

    await waitFor(() => expect(screen.getByRole("heading", { name: "다시 볼 자료" })).toBeTruthy());
    const recentGrid = container.querySelector("section[aria-labelledby='recent-research-title'] > div.grid")!;
    expect(recentGrid.className).toContain("grid-cols-1");
    expect(recentGrid.className).toContain("sm:grid-cols-3");

    openSourceTools();
    const stageGroup = screen.getByRole("group", { name: "작업 공정 선택" });
    expect(stageGroup.hasAttribute("data-own-control-size")).toBe(true);
    const stageButtons = within(stageGroup).getAllByRole("button");
    expect(stageButtons.length).toBeGreaterThanOrEqual(6);
    for (const btn of stageButtons) {
      expect(btn.className).toContain("min-h-11");
      expect(btn.className).toContain("focus-visible:outline-2");
      expect(btn.className).toContain("focus-visible:outline-offset-2");
      expect(btn.className).toContain("focus-visible:outline-accent");
    }
  });

  it("인터랙티브 장면 관찰 무대, 비주얼 스타터 카드, 6색 공정별 16:9 추천 카드와 압축 표면 안내를 렌더링한다", async () => {
    renderPage("/research");

    const studyStage = screen.getByTestId("research-scene-study-stage");
    expect(studyStage.className).toContain("atelier-chromatic-card");
    // 관찰 무대는 그림 귀퉁이의 소개 안에 있다.
    expect(isIntroShown(studyStage)).toBe(false);
    await openIntro();
    expect(isIntroShown(studyStage)).toBe(true);
    expect(studyStage.getAttribute("data-spectrum-domain")).toBe("3d");
    expect(studyStage.querySelector("img")).toBeNull();
    fireEvent.click(within(studyStage).getByRole("button", { name: "빛과 색" }));
    expect(studyStage.getAttribute("data-spectrum-domain")).toBe("character");

    const starterCard = screen.getByTestId("research-visual-starter-card");
    expect(screen.queryByText("저장한 자료")).toBeNull();
    // 세 칸은 각각 장식 장면 하나와 이름 하나를 갖는다. 누르는 곳은 바로 위 탭이 맡는다.
    const starterSteps = within(starterCard).getAllByRole("listitem");
    expect(starterSteps).toHaveLength(3);
    for (const step of starterSteps) {
      const scene = step.querySelector(".scene-panel__frame");
      expect(scene?.getAttribute("aria-hidden")).toBe("true");
      expect(step.querySelectorAll(".scene-panel")).toHaveLength(1);
    }
    expect(within(starterCard).queryAllByRole("button")).toHaveLength(0);

    openSourceTools();
    const surfaceDistinction = screen.getByTestId("research-surface-distinction");
    expect(within(surfaceDistinction).getByRole("link", { name: /작품 메타데이터를 비교하려면/u }).getAttribute("href"))
      .toBe("/research/catalog");

    const workflowGrid = screen.getByTestId("research-workflow-visual-grid");
    expect(within(workflowGrid).getByTestId("research-workflow-spectrum-track").children).toHaveLength(6);
    const workflowCards = within(workflowGrid).getByTestId("research-workflow-cards");
    expect(workflowCards.querySelectorAll("a.atelier-chromatic-card")).toHaveLength(3);
    const thumbs = workflowCards.querySelectorAll("img");
    expect(thumbs).toHaveLength(3);
    for (const img of thumbs) {
      expect(img.getAttribute("width")).toBe("640");
      expect(img.getAttribute("height")).toBe("360");
      expect(img.className).toContain("object-cover");
    }
  });

  it("간편·전문가 표시 밀도 전환 시 자료 도구가 자동 열림·접힘되고 리서치 초점 입력 상태와 보조 UI 계약이 유지된다", async () => {
    localStorage.setItem(GUEST_WORKSPACE_KEY, JSON.stringify(workspace({
      saved: [
        resource({
          id: "met:costume",
          provider: "met",
          title: "Costume reference",
          imageUrl: "https://images.metmuseum.org/CRDImages/as/original/DP251139.jpg",
        }),
      ],
    })));
    const { container } = renderPage("/research");

    const workspaceRegion = screen.getByRole("region", { name: "내 리서치 작업공간" });
    const tools = container.querySelector<HTMLDetailsElement>("[data-research-tools-disclosure]")!;
    const heroAnchor = workspaceRegion.nextElementSibling;
    expect(heroAnchor?.hasAttribute("data-page-extra-anchor")).toBe(true);
    expect(heroAnchor?.nextElementSibling).toBe(tools);
    expect(screen.getByTestId("research-hub-atelier-hero")).toBeTruthy();
    expect(workspaceRegion.getAttribute("data-ui-experience")).toBe("simple");
    expect(tools.open).toBe(false);
    expect(tools.className).toContain("group/research-tools");
    expect(tools.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/research-tools:rotate-180");
    expect(tools.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");

    // 최근 저장 썸네일(ink-cover)에 테마 대응 1px 안쪽 선이 적용된다.
    await waitFor(() => expect(container.querySelector(".ink-cover")).toBeTruthy());
    const recentCover = container.querySelector(".ink-cover")!;
    expect(recentCover.className).toContain(
      "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10",
    );

    // 출처 점검·제공처 상태 disclosure가 서로 독립된 named group을 쓴다.
    const checksDetails = screen.getByText("출처 점검").closest("details")!;
    const providersDetails = screen.getByText("데이터 제공처 연결 상태와 한계 확인").closest("details")!;
    expect(checksDetails.className).toContain("group/research-checks");
    expect(checksDetails.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/research-checks:rotate-180");
    expect(providersDetails.className).toContain("group/research-providers");
    expect(providersDetails.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/research-providers:rotate-180");

    // 오디오 브리핑 토글 버튼은 활성 시 채워진 주요 CTA 대신 부드러운 토글 칩 클래스를 쓴다.
    const audioToggle = screen.getByTestId("research-hub-audio-toggle");
    expect(audioToggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(audioToggle);
    expect(audioToggle.getAttribute("aria-pressed")).toBe("true");
    expect(audioToggle.className).toContain("border-accent/60 bg-accent-soft text-accent");
    expect(audioToggle.className).not.toContain("bg-accent text-on-accent");

    // 저장 보드 탭의 백업 가져오기 disclosure에도 named group 및 ChevronDown이 적용된다.
    openDeskTab(/저장 보드/u);
    const backupDetails = screen.getByText("백업 가져오기 · 합치기 또는 완전 대체").closest("details")!;
    expect(backupDetails.className).toContain("group/research-backup");
    expect(backupDetails.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/research-backup:rotate-180");
    expect(backupDetails.querySelector("summary svg")?.getAttribute("class")).toContain("motion-reduce:transition-none");

    // 리서치 초점 입력 상태에서 간편 ↔ 전문가 밀도를 전환해도 입력 DOM과 값이 유실되지 않는다.
    openDeskTab("리서치 초점");
    const focusTitleInput = screen.getByLabelText<HTMLInputElement>("리서치 이름");
    const focusQuestionInput = screen.getByLabelText<HTMLInputElement | HTMLTextAreaElement>("핵심 질문");
    fireEvent.change(focusTitleInput, { target: { value: "3화 비 오는 시장 골목" } });
    fireEvent.change(focusQuestionInput, { target: { value: "1980년대 간판과 천막 재질" } });

    act(() => {
      setStudioUiExperienceLevel("expert");
    });
    expect(workspaceRegion.getAttribute("data-ui-experience")).toBe("expert");
    expect(container.querySelector<HTMLDetailsElement>("[data-research-tools-disclosure]")).toBe(tools);
    expect(tools.open).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>("리서치 이름")).toBe(focusTitleInput);
    expect(focusTitleInput.value).toBe("3화 비 오는 시장 골목");
    expect(focusQuestionInput.value).toBe("1980년대 간판과 천막 재질");

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(workspaceRegion.getAttribute("data-ui-experience")).toBe("simple");
    expect(container.querySelector<HTMLDetailsElement>("[data-research-tools-disclosure]")).toBe(tools);
    expect(tools.open).toBe(false);
    expect(screen.getByLabelText<HTMLInputElement>("리서치 이름")).toBe(focusTitleInput);
    expect(focusTitleInput.value).toBe("3화 비 오는 시장 골목");
    expect(focusQuestionInput.value).toBe("1980년대 간판과 천막 재질");
  });
});


