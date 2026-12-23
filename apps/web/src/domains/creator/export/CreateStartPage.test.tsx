// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createStudioProject,
  readStudioProjectLibrary,
  STUDIO_PROJECT_LIBRARY_STORAGE_KEY,
} from "../project/project-library-store";
import { CreateStartPage } from "../CreateStartPage";

import { useI18n } from "@/shared/lib/i18n";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}${location.hash}`}</output>;
}

function HistoryBack() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate(-1)}>테스트 이전 주소</button>;
}

function ComposerHashNavigation({ idea = "" }: { readonly idea?: string }) {
  const navigate = useNavigate();
  const query = idea ? `?idea=${encodeURIComponent(idea)}` : "";
  return <>
    <button type="button" onClick={() => navigate(`/create${query}#ai-composer`)}>테스트 콘티 해시 이동</button>
    <button type="button" onClick={() => navigate(`/create${query}#notes`)}>테스트 다른 해시 이동</button>
    <button type="button" onClick={() => navigate("/create?from=home#ai-composer")}>테스트 쿼리만 변경</button>
  </>;
}

function renderStartSheet(initialEntry: string, extra?: ReactNode) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <CreateStartPage />
      <LocationProbe />
      {extra}
    </MemoryRouter>,
  );
}

function openToolbox() {
  const toolbox = screen.getByTestId("create-start-toolbox") as HTMLDetailsElement;
  if (!toolbox.open) {
    fireEvent.click(within(toolbox).getByText(useI18n.getState().lang === "en" ? "Other tools" : "다른 도구", { selector: "summary" }));
    fireEvent(toolbox, new Event("toggle"));
  }
  return toolbox;
}

function openMoreStartMethods() {
  openToolbox();
  fireEvent.click(screen.getByRole("link", { name: "다른 방법으로 시작" }));
}

function openMoreTopics() {
  openToolbox();
  fireEvent.click(screen.getByRole("link", { name: "도구 모음" }));
  fireEvent.click(screen.getByRole("link", { name: "이야기 주제 고르기" }));
}

/** 두 작품을 만들고 연 시각을 고정해 최근 순서를 결정적으로 만든다. */
function seedTwoProjects() {
  createStudioProject(window.localStorage, { id: "older", title: "오래된 작품", kind: "webtoon" });
  createStudioProject(window.localStorage, { id: "newer", title: "최근 작품", kind: "webtoon" });
  const state = readStudioProjectLibrary(window.localStorage);
  const next = {
    ...state,
    projects: state.projects.map((project) => ({
      ...project,
      lastOpenedAt: project.id === "newer" ? "2026-10-05T00:00:00.000Z" : "2026-10-01T00:00:00.000Z",
    })),
  };
  window.localStorage.setItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY, JSON.stringify(next));
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CreateStartPage (작품 시작 시트)", () => {
  it("다른 시작 화면에서 기존 레인 5개를 고르고 작품 시작으로 돌아갈 수 있다", () => {
    renderStartSheet("/create");
    openMoreStartMethods();

    expect(screen.getByRole("heading", { level: 1, name: "다른 방법으로 시작" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "그리기" })).toBeNull();
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);
    expect(screen.getByRole("link", { name: /템플릿으로 시작하기/ }).getAttribute("href")).toBe("/studio/templates");
    // 콘티 레인은 레인을 명시해 넘긴다(S2-7) — 양식 시작점 초기값은 storyboard, 생성 뒤 에디터에 착지한다.
    expect(screen.getByRole("link", { name: /콘티부터 시작하기/ }).getAttribute("href")).toBe("/studio/new?lane=storyboard&start=storyboard");
    // 이야기 레인도 레인을 명시한다 — 시작점 초기값은 아이디어, 생성 뒤 기획 섹션에 착지한다.
    expect(screen.getByRole("link", { name: /이야기부터 시작하기/ }).getAttribute("href")).toBe("/studio/new?lane=idea&start=idea");
    // 빈 원고 레인은 "바로 그리기"와 같은 일(원탭 새 웹툰)을 한다. href는 새 탭·스크립트 실패 때의 폴백으로
    // bare /studio/new(레인 없는 딥링크)와 구분되도록 ?lane=blank를 유지한다(S2-7).
    expect(screen.getByRole("link", { name: /바로 그리기/ }).getAttribute("href")).toBe("/studio/new?lane=blank");
    // 가져오기 레인 — 가진 파일로 이어 시작하는 길도 관문의 레인 중 하나다.
    expect(screen.getByRole("link", { name: /가져와서 시작하기/ }).getAttribute("href")).toBe("/studio/import");
    fireEvent.click(screen.getByRole("link", { name: "작품 시작으로 돌아가기" }));
    openToolbox();
    fireEvent.click(screen.getByTestId("create-start-section-continue"));
    expect(screen.getByRole("heading", { name: "이어서 작업하기" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /바로 그리기/ }).getAttribute("href")).toBe("/studio/new?lane=blank");
  });

  it("모바일 뷰포트에서도 장르 프리셋·제작 순서 펼침을 보여 준다", () => {
    // 접힌 <details>라 화면을 차지하지 않지만, 모바일에서는 아예 렌더링되지
    // 않던 누락을 막는다. 뷰포트와 무관하게 같은 펼침을 보여 줘야 한다.
    // jsdom에는 matchMedia가 없어 직접 할당하고 테스트 뒤 원래대로 돌린다.
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === "(max-width: 767px)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }) as unknown) as typeof window.matchMedia;
    try {
      renderStartSheet("/create");

      expect(screen.queryByText("제작 순서")).toBeNull();
      openToolbox();
      expect(screen.getByText("제작 순서")).toBeTruthy();
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });

  it("최근 작품이 없으면 비어 있음을 알리고 바로 그리기로 먼저 안내한다", () => {
    renderStartSheet("/create?section=continue");

    expect(screen.getByText(/아직 작업한 작품이 없어요/)).toBeTruthy();
    // 빈 상태의 주 행동은 첫 작품 만들기다. 둘러보기는 보조로 남는다.
    const continueCard = screen.getByRole("heading", { name: "이어서 작업하기" }).closest("section");
    expect(continueCard).not.toBeNull();
    const cardLinks = within(continueCard as HTMLElement).getAllByRole("link");
    expect(cardLinks[0]?.getAttribute("href")).toBe("/studio/new?lane=blank");
    expect(screen.getByRole("link", { name: /작업실 둘러보기/ }).getAttribute("href")).toBe("/studio");
    expect(screen.queryByRole("link", { name: /모든 작품 보기/ })).toBeNull();
    // 게스트에게는 저장 범위를 정직하게 알린다.
    expect(screen.getByText(/지금은 이 기기에만 저장돼요/)).toBeTruthy();
  });

  it("최근 작품은 최근에 연 순서로 작품 화면 링크와 함께 보여 준다", () => {
    seedTwoProjects();
    renderStartSheet("/create?section=continue");

    const newer = screen.getByRole("link", { name: /최근 작품 이어서 작업/ });
    const older = screen.getByRole("link", { name: /오래된 작품 이어서 작업/ });
    expect(newer.getAttribute("href")).toContain("/studio/p/newer");
    expect(older.getAttribute("href")).toContain("/studio/p/older");
    expect(
      newer.compareDocumentPosition(older) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: /모든 작품 보기/ }).getAttribute("href")).toBe("/studio");
  });

  it("최근 작품에 기록된 썸네일이 있으면 표지로 보여 주고, 없으면 제목 첫 글자로 돌아간다", () => {
    createStudioProject(window.localStorage, { id: "with-thumb", title: "표지 있는 작품", kind: "webtoon" });
    createStudioProject(window.localStorage, { id: "no-thumb", title: "표지 없는 작품", kind: "webtoon" });
    const state = readStudioProjectLibrary(window.localStorage);
    const next = {
      ...state,
      projects: state.projects.map((project) => ({
        ...project,
        thumbnailUrl: project.id === "with-thumb" ? "https://example.test/cover.webp" : null,
        lastOpenedAt: project.id === "with-thumb" ? "2026-10-05T00:00:00.000Z" : "2026-10-01T00:00:00.000Z",
      })),
    };
    window.localStorage.setItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY, JSON.stringify(next));
    renderStartSheet("/create?section=continue");

    const withThumb = screen.getByRole("link", { name: /표지 있는 작품 이어서 작업/ });
    expect(withThumb.querySelector("img")?.getAttribute("src")).toBe("https://example.test/cover.webp");
    const noThumb = screen.getByRole("link", { name: /표지 없는 작품 이어서 작업/ });
    expect(noThumb.querySelector("img")).toBeNull();
    expect(noThumb.textContent).toContain("표");
  });

  it("갤러리는 /showcase와 창작자 갤러리로 안내만 하고 본문을 중복하지 않는다", () => {
    renderStartSheet("/create?section=continue");

    expect(screen.getByRole("link", { name: /창작 갤러리/ }).getAttribute("href")).toBe("/showcase");
    expect(screen.getByRole("link", { name: /창작자 커리어 갤러리/ }).getAttribute("href")).toBe("/collaborate/gallery");
  });

  it("갤러리 보기 조건을 단 옛 주소는 같은 조건으로 /showcase에 넘긴다", () => {
    renderStartSheet("/create?tab=works&sort=popular&tag=%EC%95%A1%EC%85%98");

    expect(screen.getByTestId("location").textContent).toBe(
      "/showcase?tab=works&sort=popular&tag=%EC%95%A1%EC%85%98",
    );
    expect(screen.queryByRole("heading", { name: "무엇을 만들까요?" })).toBeNull();
  });

  it("갤러리와 무관한 조건만 있으면 시작 시트를 그대로 연다", () => {
    renderStartSheet("/create?from=home");

    expect(screen.getByTestId("location").textContent).toBe("/create?from=home");
    expect(screen.getByRole("heading", { name: "무엇을 만들까요?" })).toBeTruthy();
  });

  it("첫 화면에는 하단 탭과 겹치는 '내 작업' 뒤로 단추가 없고, 접힌 도구는 안에 든 것을 말한다", () => {
    renderStartSheet("/create");

    // 하단 탭의 '내 작업'과 같은 두 번째 진입을 두지 않는다.
    expect(screen.queryByRole("link", { name: /^내 작업$/u })).toBeNull();
    expect(document.querySelector(".create-start-library-link")).toBeNull();
    const toolboxSummary = screen.getByTestId("create-start-toolbox").querySelector("summary");
    // 보이는 글자가 곧 이름이다. 음성으로 부르는 사람도 같은 말로 찾는다.
    expect(toolboxSummary?.hasAttribute("aria-label")).toBe(false);
    expect(toolboxSummary?.textContent).toBe("다른 도구");
    // 카드 이름은 누르면 일어나는 일이다.
    const guide = screen.getByTestId("create-start-persona-guide");
    expect(within(guide).getByRole("link", { name: "이야기부터 쓰기" }).getAttribute("href")).toBe("/create?intent=my-story");
  });

  it("기본 화면은 주요 시작에 집중하고 추가 규격과 도구는 처음 펼칠 때 불러와 입력을 유지한다", async () => {
    renderStartSheet("/create");
    openToolbox();
    const atelierDisclosure = screen.getByTestId("create-atelier-disclosure") as HTMLDetailsElement;
    expect(atelierDisclosure.open).toBe(false);
    expect(screen.queryByTestId("create-grand-atelier-presets")).toBeNull();
    expect(screen.queryByTestId("beginner-instant-comic-wizard")).toBeNull();
    const atelierSummary = within(atelierDisclosure).getByText("규격·제작 도구");
    fireEvent.click(atelierSummary);
    const atelierPresets = await screen.findByTestId("create-grand-atelier-presets");
    // 규격을 고르는 카드는 마법사로 가며, 이름도 "바로 그리기"가 아니라 하는 일대로 짓는다.
    expect(within(atelierPresets).queryByRole("link", { name: /바로 그리기/ })).toBeNull();
    expect(within(atelierPresets).getByRole("link", { name: /세로 웹툰.*이 규격으로 만들기/ }).getAttribute("href"))
      .toContain("/studio/new?lane=blank&preset=webtoon-standard");
    expect(within(atelierPresets).getByRole("link", { name: /4컷 만화.*4컷 규격으로 만들기/ }).getAttribute("href"))
      .toContain("/studio/new?lane=blank&preset=instatoon-square");
    // 가로 스케치는 보조 선택으로 남고, 받지 않는 형식(CLIP)을 약속하지 않는다.
    expect(within(atelierPresets).getByRole("link", { name: /가로 스케치.*가로 스케치 열기/ })).toBeTruthy();
    expect(atelierPresets.textContent).not.toMatch(/CLIP|클튜/u);
    // 규격 카드는 실제로 만들어지는 크기를 쓰고, 확인할 수 없는 플랫폼 이름·장수·자동 기능을 말하지 않는다.
    expect(within(atelierPresets).getByText("800 × 12,800 px")).toBeTruthy();
    expect(atelierPresets.textContent).not.toMatch(/네이버|카카오|최대 10장|자동/u);
    // 펼친 영역에 근거 없는 개수 표기·단계 번호 머리말이 없다.
    const atelier = screen.getByTestId("create-grand-atelier");
    expect(atelier.textContent).not.toMatch(/\d+종|STEP|30초|70%/u);
    expect(atelier.querySelector('a[href="/studio/ai-lab"]')).toBeNull();

    const proDisclosure = screen.getByTestId("create-pro-tools-disclosure") as HTMLDetailsElement;
    expect(proDisclosure.open).toBe(false);
    expect(within(proDisclosure).getByText("규격 직접 정하기 · 전문 도구")).toBeTruthy();

    const aiDisclosure = screen.getByTestId("create-ai-blueprint-disclosure") as HTMLDetailsElement;
    expect(aiDisclosure.open).toBe(false);
    expect(within(aiDisclosure).getByText("AI 콘티")).toBeTruthy();

    fireEvent.click(within(proDisclosure).getByText("규격 직접 정하기 · 전문 도구"));
    const specBuilder = screen.getByTestId("create-inline-spec-builder");
    fireEvent.change(within(specBuilder).getByLabelText("캔버스 가로 폭 픽셀"), { target: { value: "1080" } });
    expect(within(specBuilder).getByTestId("create-inline-spec-submit").getAttribute("href"))
      .toBe("/studio/new?lane=blank&width=1080&height=12800&dpi=300&collab=team");
    expect(within(proDisclosure).getByText("브러시 만들기")).toBeTruthy();
    const wizardTitle = screen.getByLabelText("제목") as HTMLInputElement;
    fireEvent.change(wizardTitle, { target: { value: "다시 펼쳐도 남는 내 이야기" } });
    fireEvent.click(atelierSummary);
    expect(atelierDisclosure.open).toBe(false);
    expect(screen.getByLabelText("제목")).toBe(wizardTitle);
    fireEvent.click(atelierSummary);
    expect(atelierDisclosure.open).toBe(true);
    expect(wizardTitle.value).toBe("다시 펼쳐도 남는 내 이야기");
    const toolbox = screen.getByTestId("create-start-toolbox") as HTMLDetailsElement;
    fireEvent.click(within(toolbox).getByText("다른 도구", { selector: "summary" }));
    expect(toolbox.open).toBe(false);
    expect(screen.getByLabelText("제목")).toBe(wizardTitle);
    openToolbox();
    expect(wizardTitle.value).toBe("다시 펼쳐도 남는 내 이야기");
    expect(within(specBuilder).getByTestId("create-inline-spec-submit").getAttribute("href"))
      .toBe("/studio/new?lane=blank&width=1080&height=12800&dpi=300&collab=team");

    const guide = screen.getByTestId("create-start-persona-guide");
    expect(within(guide).getByRole("link", { name: "이야기부터 쓰기" })).toBeTruthy();
    expect(within(guide).getByRole("button", { name: "그리기" })).toBeTruthy();
    expect(within(guide).getAllByRole("link")).toHaveLength(1);
    expect(within(guide).getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByTestId("create-rea-story-pipeline")).toBeNull();
    expect(screen.queryByTestId("create-start-genre-starters")).toBeNull();
    fireEvent.click(within(screen.getByTestId("create-workflow-disclosure")).getByText("제작 순서"));
    expect(await screen.findByTestId("create-rea-story-pipeline")).toBeTruthy();
    expect(screen.getByRole("link", { name: "장르로 시작" }).getAttribute("href")).toBe("/create?section=presets");
    expect(within(guide).getByRole("link", { name: "이야기부터 쓰기" }).getAttribute("href")).toBe("/create?intent=my-story");
    expect(within(guide).getByRole("button", { name: "그리기" })).toBeTruthy();
    // 두 그림 전체가 각각 하나의 실제 시작 동작이다.
    const choiceCards = guide.querySelectorAll(":scope > article");
    expect(choiceCards).toHaveLength(2);
    expect(choiceCards[0]?.classList.contains("create-start-choice-drawing")).toBe(true);
    expect(choiceCards[1]?.classList.contains("create-start-choice-story")).toBe(true);
    expect(screen.getByRole("link", { name: "템플릿" }).getAttribute("href")).toBe("/studio/templates");
    expect(screen.getByRole("link", { name: "가져오기" }).getAttribute("href")).toBe("/studio/import");
    expect(screen.queryByText(/가입 없이 이 기기에 자동 저장/)).toBeNull();
  });

  it("두 시작 선택 뒤 최근 원고를 보여 주고 도구와 시연은 요청 전까지 숨긴다", async () => {
    seedTwoProjects();
    const { container } = renderStartSheet("/create");
    const recent = await screen.findByRole("link", { name: "최근 작품 이어서 작업" });
    const choices = screen.getByTestId("create-start-persona-guide");
    expect(choices.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("studio-interactive-motion-stage")).toBeNull();
    expect(screen.queryByTestId("create-rea-story-pipeline")).toBeNull();
    // 내 작업으로 가는 길은 하단 탭이 맡는다 — 시작 화면 머리에 같은 진입을 하나 더 두지 않는다.
    expect(screen.queryByRole("link", { name: "내 작업" })).toBeNull();
    expect(container.querySelector(".create-start-learning")).toBeNull();
    openToolbox();
    const learning = container.querySelector(".create-start-learning");
    expect(learning).not.toBeNull();
    const disclosures = Array.from(learning?.querySelectorAll("details") ?? []);
    expect(disclosures.map((disclosure) => disclosure.dataset.testid)).toEqual([
      "create-workflow-disclosure", "create-motion-disclosure", "create-conti-rhythm-disclosure",
    ]);
    expect(disclosures.every((disclosure) => !disclosure.open)).toBe(true);
    expect(screen.getByText("제작 순서")).toBeTruthy();
    expect(learning?.querySelector(".create-start-learning-body")).toBeNull();
  });

  it("한 줄 콘티는 처음 펼칠 때 불러오고 다시 접어도 작성 중인 아이디어를 유지한다", async () => {
    renderStartSheet("/create");
    openToolbox();
    const aiDisclosure = screen.getByTestId("create-ai-blueprint-disclosure") as HTMLDetailsElement;
    expect(aiDisclosure.open).toBe(false);
    expect(screen.queryByTestId("ai-quick-blueprint-composer")).toBeNull();
    const summary = within(aiDisclosure).getByText("AI 콘티");
    await act(async () => {
      const toggled = new Promise<Event>((resolve) => aiDisclosure.addEventListener("toggle", resolve, { once: true }));
      fireEvent.click(summary);
      await toggled;
    });
    expect(aiDisclosure.open).toBe(true);
    await act(() => vi.dynamicImportSettled());
    const ideaInput = within(aiDisclosure).getByLabelText("웹툰 아이디어 한 줄 입력") as HTMLInputElement;
    fireEvent.change(ideaInput, { target: { value: "달에서 만난 고양이" } });
    fireEvent.click(summary);
    expect(aiDisclosure.open).toBe(false);
    expect(screen.getByLabelText("웹툰 아이디어 한 줄 입력")).toBe(ideaInput);
    fireEvent.click(summary);
    expect(aiDisclosure.open).toBe(true);
    expect(ideaInput.value).toBe("달에서 만난 고양이");
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);
  });

  it("전달받은 아이디어가 있으면 한 줄 콘티를 바로 펼쳐 불러온다", async () => {
    renderStartSheet(`/create?idea=${encodeURIComponent("달에서 만난 고양이")}`);
    const aiDisclosure = screen.getByTestId("create-ai-blueprint-disclosure") as HTMLDetailsElement;
    expect(aiDisclosure.open).toBe(true);
    const ideaInput = await screen.findByLabelText("웹툰 아이디어 한 줄 입력") as HTMLInputElement;
    expect(ideaInput.value).toBe("달에서 만난 고양이");
    expect(screen.queryByTestId("create-grand-atelier-presets")).toBeNull();
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);
  });

  it("아이디어 없는 콘티 해시 딥링크도 작성기를 펼치고 앵커를 마운트한다", async () => {
    renderStartSheet("/create#ai-composer");
    const aiDisclosure = screen.getByTestId("create-ai-blueprint-disclosure") as HTMLDetailsElement;
    expect(aiDisclosure.open).toBe(true);
    const composer = await screen.findByTestId("ai-quick-blueprint-composer");
    expect(composer.id).toBe("ai-composer");
    expect((within(composer).getByLabelText("웹툰 아이디어 한 줄 입력") as HTMLInputElement).value).toBe("");
    expect(screen.queryByTestId("create-grand-atelier-presets")).toBeNull();
  });

  it("아이디어가 유지되는 주소에서도 명시적 콘티 해시 재진입은 두 펼침을 다시 연다", async () => {
    renderStartSheet("/create?idea=abc#ai-composer", <ComposerHashNavigation idea="abc" />);
    const input = await screen.findByLabelText("웹툰 아이디어 한 줄 입력");
    const ai = screen.getByTestId("create-ai-blueprint-disclosure") as HTMLDetailsElement;
    const toolbox = screen.getByTestId("create-start-toolbox") as HTMLDetailsElement;
    fireEvent.click(within(ai).getByText("AI 콘티"));
    fireEvent(ai, new Event("toggle"));
    fireEvent.click(within(toolbox).getByText("다른 도구", { selector: "summary" }));
    fireEvent(toolbox, new Event("toggle"));
    fireEvent.click(screen.getByRole("button", { name: "테스트 다른 해시 이동" }));
    expect(ai.open || toolbox.open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "테스트 콘티 해시 이동" }));
    expect(ai.open && toolbox.open).toBe(true);
    expect(screen.getByLabelText("웹툰 아이디어 한 줄 입력")).toBe(input);
  });

  it("콘티 해시 이동은 작성기를 열되 사용자가 접으면 다음 해시 이동까지 그대로 둔다", async () => {
    renderStartSheet("/create", <ComposerHashNavigation />);
    expect(screen.queryByTestId("ai-quick-blueprint-composer")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "테스트 콘티 해시 이동" }));
    const aiDisclosure = screen.getByTestId("create-ai-blueprint-disclosure") as HTMLDetailsElement;
    expect((screen.getByTestId("create-start-toolbox") as HTMLDetailsElement).open).toBe(true);
    const ideaInput = await screen.findByLabelText("웹툰 아이디어 한 줄 입력") as HTMLInputElement;
    expect(aiDisclosure.open).toBe(true);
    fireEvent.change(ideaInput, { target: { value: "해시 이동 뒤에도 남는 이야기" } });
    fireEvent.click(within(aiDisclosure).getByText("AI 콘티"));
    fireEvent(aiDisclosure, new Event("toggle"));
    expect(aiDisclosure.open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "테스트 쿼리만 변경" }));
    expect(aiDisclosure.open).toBe(false);
    expect(screen.getByLabelText("웹툰 아이디어 한 줄 입력")).toBe(ideaInput);
    fireEvent.click(screen.getByRole("button", { name: "테스트 다른 해시 이동" }));
    expect(aiDisclosure.open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "테스트 콘티 해시 이동" }));
    expect(aiDisclosure.open).toBe(true);
    expect(ideaInput.value).toBe("해시 이동 뒤에도 남는 이야기");
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);
  });

  it("영어 로케일에서 두 시작 선택과 별도 제작 도구 화면에 한글이 누수되지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    renderStartSheet("/create");
    openToolbox();
    const atelierDisclosure = screen.getByTestId("create-atelier-disclosure");
    expect(atelierDisclosure.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.click(within(atelierDisclosure).getByText("Formats & tools"));
    expect((await screen.findByTestId("create-grand-atelier")).textContent).not.toMatch(/[가-힣]/u);
    const guide = screen.getByTestId("create-start-persona-guide");
    expect(guide.textContent).not.toMatch(/[가-힣]/u);
    openToolbox();
    fireEvent.click(screen.getByTestId("create-start-section-pipeline"));
    const pipeline = screen.getByTestId("create-rea-story-pipeline");
    expect(pipeline.textContent).not.toMatch(/[가-힣]/u);
    for (const step of ["Plan", "Cast & world", "Script & board", "Art", "Review", "Save & export", "Series"]) {
      expect(within(pipeline).getByText(step, { selector: 'strong' })).toBeTruthy();
    }
    const publishStep = within(pipeline).getByRole("link", { name: "Save & export · Download artwork" });
    expect(publishStep.getAttribute("href")).toBe("/studio/publish");
    const publishNote = document.getElementById(publishStep.getAttribute("aria-describedby") ?? "");
    expect(publishNote?.textContent).toContain("Preparing files does not publish them externally");
    expect(publishNote?.textContent).toContain("Upload and schedule in the destination channel");
    expect(screen.queryByTestId("create-start-persona-guide")).toBeNull();
    for (const stepLink of within(pipeline).getAllByRole("link")) {
      expect(stepLink.className).toContain("min-h-11");
    }
  });

  it("시작 화면은 48px 목적지 링크 세 개로 구분하고 이동한 화면만 보여 준다", () => {
    renderStartSheet("/create?from=home#start");
    openToolbox();
    const navigation = screen.getByRole("navigation", { name: "다른 시작 화면" });
    const links = within(navigation).getAllByRole("link");
    expect(links).toHaveLength(3);
    for (const link of links) {
      expect(link.style.minHeight).toBe("48px");
      expect(link.style.minWidth).toBe("48px");
      expect(link.className).toContain("focus-visible:outline");
      expect(link.className).toContain("scroll-my-24");
    }
    const pipeline = within(navigation).getByRole("link", { name: "도구 모음" });
    expect(pipeline.getAttribute("href")).toBe("/create?from=home&section=pipeline#start");
    fireEvent.click(pipeline);
    expect(screen.getByTestId("location").textContent).toBe("/create?from=home&section=pipeline#start");
    expect(screen.queryByRole("navigation", { name: "다른 시작 화면" })).toBeNull();
    expect(screen.queryByRole("region", { name: "다른 방법으로 시작 · 기획, 콘티, 템플릿, 파일" })).toBeNull();
    expect(screen.getByRole("link", { name: "작품 시작으로 돌아가기" }).getAttribute("href")).toBe("/create?from=home#start");
    const publishLink = screen.getByRole("link", { name: /원고 파일로 받기/ });
    expect(document.getElementById(publishLink.getAttribute("aria-describedby") ?? "")?.textContent)
      .toContain("파일 준비만으로 외부에 게시되지 않아요");
  });

  it.each(["pipeline", "tools"])("%s 도구 화면은 장르·주제를 중복하지 않고 관련 화면으로 연결한다", (section) => {
    renderStartSheet(`/create?from=home&section=${section}#notes`);
    expect(screen.getByRole("heading", { level: 1, name: "도구 모음" })).toBeTruthy();
    expect(screen.getByTestId("create-rea-story-pipeline")).toBeTruthy();
    expect(screen.queryByTestId("create-start-genre-starters")).toBeNull();
    expect(screen.queryByRole("heading", { name: "내 이야기로 시작하기" })).toBeNull();
    const related = screen.getByRole("navigation", { name: "관련 시작 화면" });
    expect(within(related).getAllByRole("link")).toHaveLength(3);
    expect(within(related).getByRole("link", { name: "이야기 주제 고르기" }).getAttribute("href"))
      .toBe("/create?from=home&section=topics#notes");
    expect(within(related).queryByRole("link", { name: "도구 모음" })).toBeNull();
  });

  it("주제와 장르를 별도 화면에서 고르고 query·hash·브라우저 Back을 보존한다", async () => {
    renderStartSheet("/create?from=home&idea=idea#notes", <HistoryBack />);
    openToolbox();
    fireEvent.click(within(screen.getByTestId("create-workflow-disclosure")).getByText("제작 순서"));
    fireEvent.click(await screen.findByRole("link", { name: "장르로 시작" }));
    fireEvent.click(screen.getByRole("link", { name: "이야기 주제 고르기" }));
    expect(screen.getByTestId("location").textContent).toBe("/create?from=home&idea=idea&section=topics#notes");
    expect(screen.getByRole("list", { name: "이야기 주제 바로 고르기" })).toBeTruthy();
    expect(screen.queryByTestId("create-rea-story-pipeline")).toBeNull();
    expect(screen.queryByTestId("create-start-genre-starters")).toBeNull();
    expect(screen.getByRole("link", { name: "자유로운 이야기" }).getAttribute("href"))
      .toBe("/create?from=home&idea=idea&intent=my-story&topic=free-story#notes");
    fireEvent.click(screen.getByRole("link", { name: "장르 프리셋 고르기" }));
    expect(screen.getByTestId("create-start-genre-starters")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "이야기 주제 바로 고르기" })).toBeNull();
    expect(screen.queryByTestId("create-rea-story-pipeline")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "테스트 이전 주소" }));
    expect(await screen.findByRole("list", { name: "이야기 주제 바로 고르기" })).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/create?from=home&idea=idea&section=topics#notes");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "이야기 주제 고르기" }));
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);
  });

  it("기본 화면은 실제 최근 작업 한 건을 먼저 보여 주고 전체 이어가기는 별도 화면에서 찾는다", () => {
    seedTwoProjects();
    renderStartSheet("/create");
    expect(screen.getByRole("link", { name: "최근 작품 이어서 작업" }).getAttribute("href")).toContain("/studio/p/newer");
    expect(screen.queryByRole("link", { name: "오래된 작품 이어서 작업" })).toBeNull();
    openToolbox();
    fireEvent.click(screen.getByTestId("create-start-section-continue"));
    expect(screen.getByRole("link", { name: "오래된 작품 이어서 작업" })).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/create?section=continue");
  });

  it("최근 작업 이미지가 열리지 않아도 제목과 이어가기 경로를 유지한다", () => {
    seedTwoProjects();
    const state = readStudioProjectLibrary(window.localStorage);
    window.localStorage.setItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY, JSON.stringify({
      ...state,
      projects: state.projects.map((project) => ({ ...project, thumbnailUrl: "/missing-cover.webp" })),
    }));
    renderStartSheet("/create");
    const recent = screen.getByRole("link", { name: "최근 작품 이어서 작업" });
    const image = recent.querySelector("img");
    expect(image).not.toBeNull();
    if (!image) throw new Error("최근 작품 이미지가 없습니다.");
    fireEvent.error(image);
    expect(recent.querySelector("img")).toBeNull();
    expect(recent.textContent).toContain("최근 작품");
    expect(recent.getAttribute("href")).toContain("/studio/p/newer");
  });

  it.each(["/create", "/create?section=continue"])("%s에서 목록 읽기 실패를 빈 상태로 표시하지 않고 재시도 후 원래 작품을 복원한다", (route) => {
    seedTwoProjects();
    const original = readStudioProjectLibrary(window.localStorage);
    const getItem = Storage.prototype.getItem;
    const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key: string) {
      if (key === STUDIO_PROJECT_LIBRARY_STORAGE_KEY) throw new DOMException("Storage denied", "SecurityError");
      return getItem.call(this, key);
    });
    renderStartSheet(route);
    expect(screen.getByRole("alert").textContent).toBe("최근 작업을 확인하지 못했어요.");
    expect(screen.queryByText(/아직 작업한 작품이 없어요/)).toBeNull();
    expect(screen.getByRole("link", { name: "내 작업 보기" }).getAttribute("href")).toBe("/studio");
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    expect(screen.getByRole("alert").textContent).toContain("확인하지 못했어요");
    expect(screen.queryByText(/아직 작업한 작품이 없어요/)).toBeNull();
    read.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "다시 불러오기" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("link", { name: "최근 작품 이어서 작업" }).getAttribute("href")).toContain("/studio/p/newer");
    expect(screen.getByTestId("location").textContent).toBe(route);
    expect(readStudioProjectLibrary(window.localStorage)).toEqual(original);
  });

  it.each(["lanes", "pipeline", "continue", "tools", "topics", "presets"])("%s에서 추천 시작으로 돌아오면 목적 제목으로 초점을 복원한다", (section) => {
    renderStartSheet(`/create?from=home&section=${section}`);
    const back = screen.getByRole("link", { name: "작품 시작으로 돌아가기" });
    back.focus();
    expect(document.activeElement).toBe(back);

    fireEvent.click(back);

    const heading = screen.getByRole("heading", { level: 1, name: "무엇을 만들까요?" });
    expect(heading.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(heading);
    expect(screen.queryByRole("link", { name: "작품 시작으로 돌아가기" })).toBeNull();
    expect(screen.getByTestId("location").textContent).toBe("/create?from=home");
  });

  it("첫 진입의 초점은 유지하고 페이지 이동과 복귀에서는 제목을 안내한다", () => {
    renderStartSheet("/create");
    const heading = screen.getByRole("heading", { level: 1, name: "무엇을 만들까요?" });
    expect(document.activeElement).not.toBe(heading);
    openToolbox();
    fireEvent.click(screen.getByRole("link", { name: "도구 모음" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "도구 모음" }));
    fireEvent.click(screen.getByRole("link", { name: "작품 시작으로 돌아가기" }));
    expect(screen.getByRole("heading", { level: 1, name: "무엇을 만들까요?" })).toBe(heading);
    expect(document.activeElement).toBe(heading);
  });

  it("구역 이동 뒤 브라우저 Back으로 추천 시작과 URL을 함께 복원한다", async () => {
    renderStartSheet("/create?from=home", <HistoryBack />);
    openToolbox();
    fireEvent.click(screen.getByTestId("create-start-section-pipeline"));
    expect(screen.getByTestId("location").textContent).toBe("/create?from=home&section=pipeline");
    expect(screen.queryByTestId("create-start-persona-guide")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "테스트 이전 주소" }));
    expect(await screen.findByTestId("create-start-persona-guide")).toBeTruthy();
    expect(screen.getByTestId("location").textContent).toBe("/create?from=home");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "무엇을 만들까요?" }));
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);
  });

  it("기본 이야기 선택은 전달받은 아이디어와 주제를 잃지 않는다", () => {
    const idea = "달에서 길 잃은 로봇";
    renderStartSheet(`/create?topic=free-story&idea=${encodeURIComponent(idea)}`);
    const href = screen.getByRole("link", { name: "이야기부터 쓰기" }).getAttribute("href");
    const query = new URL(href ?? "", "http://localhost").searchParams;
    expect(query.get("intent")).toBe("my-story");
    expect(query.get("topic")).toBe("free-story");
    expect(query.get("idea")).toBe(idea);
    expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);
  });

});

/** 지연 로딩된 질문형 인터뷰를 기다리는 시간 — 부하가 큰 CI에서 첫 로딩이 기본 1초를 넘길 수 있다. */
const LAZY_FLOW_WAIT = { timeout: 10_000 } as const;

describe("CreateStartPage — 내 이야기 의도 카드", () => {
  // 질문형 인터뷰는 지연 로딩이다. 모듈 그래프를 먼저 데워 두어 첫 로딩 시간이 개별 테스트에 섞이지 않게 한다.
  beforeAll(async () => {
    await import("../my-story/MyStoryStartFlow");
  }, 60_000);

  it("주제 화면에서 자유로운 이야기와 기존 주제 6종의 바로가기를 고른다", () => {
    renderStartSheet("/create");
    openMoreTopics();

    const card = screen.getByRole("heading", { name: "내 이야기로 시작하기" }).closest("section");
    expect(card).not.toBeNull();
    const cta = within(card as HTMLElement).getByRole("link", { name: /내 이야기 풀어내기/ });
    expect(cta.getAttribute("href")).toBe("/create?intent=my-story");
    const topics = within(within(card as HTMLElement).getByRole("list", { name: "이야기 주제 바로 고르기" })).getAllByRole("link");
    expect(topics.map((link) => link.textContent)).toEqual(["자유로운 이야기", "회고", "가족", "동네", "경력", "안전 수칙", "금융 상식"]);
    expect(topics.map((link) => link.getAttribute("href"))).toEqual([
      "/create?intent=my-story&topic=free-story",
      "/create?intent=my-story&topic=retrospective",
      "/create?intent=my-story&topic=family",
      "/create?intent=my-story&topic=neighborhood",
      "/create?intent=my-story&topic=career",
      "/create?intent=my-story&topic=safety",
      "/create?intent=my-story&topic=finance",
    ]);
    // 개인 정보 안심 문구: 이 기기에만 임시 저장.
    expect(within(card as HTMLElement).getByText(/이 기기에만 임시 저장돼요/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: /이야기부터 시작하기/ })).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "작품 시작으로 돌아가기" }));
    openMoreStartMethods();
    // 주제 화면과 분리된 기존 다섯 레인도 계속 선택할 수 있다.
    expect(screen.getByRole("link", { name: /이야기부터 시작하기/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /가져와서 시작하기/ })).toBeTruthy();
  });

  it("?intent=my-story면 레인 대신 질문형 인터뷰를 열고 돌아가는 링크를 둔다", async () => {
    renderStartSheet("/create?intent=my-story");

    expect(await screen.findByRole("heading", { level: 1, name: "내 이야기를 웹툰으로" }, LAZY_FLOW_WAIT)).toBeTruthy();
    expect(screen.getByRole("link", { name: "다른 방법으로 시작" }).getAttribute("href")).toBe("/create");
    expect(screen.queryByRole("heading", { name: "무엇을 만들까요?" })).toBeNull();
    expect(screen.queryByRole("link", { name: /콘티부터 시작하기/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "어떤 이야기를 남기고 싶나요?" })).toBeTruthy();
  });

  it("topic을 알려 주면 그 주제의 첫 질문으로 바로 시작한다", async () => {
    renderStartSheet("/create?intent=my-story&topic=safety");

    expect(await screen.findByText("질문 1 / 6", undefined, LAZY_FLOW_WAIT)).toBeTruthy();
    expect(screen.getByRole("textbox", { name: /어떤 장소나 상황에서 일어나는 일인가요/ })).toBeTruthy();
  });

  it("홈 아이디어 쿼리를 첫 질문의 답변으로 전달한다", async () => {
    const idea = "달에서 길 잃은 로봇";
    renderStartSheet(`/create?intent=my-story&topic=free-story&idea=${encodeURIComponent(idea)}`);
    const input = await screen.findByRole("textbox", { name: "어떤 이야기를 만들고 싶나요?" }, LAZY_FLOW_WAIT);
    expect((input as HTMLTextAreaElement).value).toBe(idea);
    const returnHref = screen.getByRole("link", { name: "다른 방법으로 시작" }).getAttribute("href");
    const returnQuery = new URL(returnHref ?? "", "http://localhost").searchParams;
    expect(returnQuery.get("idea")).toBe(idea);
    expect(returnQuery.get("topic")).toBe("free-story");
    expect(returnQuery.has("intent")).toBe(false);
  });

  it("기존 구역 바로가기는 해당 내용만 있는 별도 화면을 연다", () => {
    renderStartSheet("/create?section=lanes");
    expect(screen.getByRole("region", { name: "다른 방법으로 시작 · 기획, 콘티, 템플릿, 파일" })).toBeTruthy();
    expect(screen.queryByTestId("create-start-persona-guide")).toBeNull();
    expect(screen.queryByTestId("create-rea-story-pipeline")).toBeNull();
    expect(screen.getByRole("link", { name: /콘티부터 시작하기/ })).toBeTruthy();
  });

  it("모르는 topic은 무시하고 주제 선택 화면을 보여 준다", async () => {
    renderStartSheet("/create?intent=my-story&topic=nope");

    expect(await screen.findByRole("heading", { name: "어떤 이야기를 남기고 싶나요?" }, LAZY_FLOW_WAIT)).toBeTruthy();
  });

  it("모르는 intent 값은 일반 시작 시트로 취급한다", () => {
    renderStartSheet("/create?intent=other");

    expect(screen.getByRole("heading", { name: "무엇을 만들까요?" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1, name: "내 이야기를 웹툰으로" })).toBeNull();
  });
});

describe("CreateStartPage — \"바로 그리기\"는 어디서나 같은 일", () => {
  /** 늦게 받는 생성 코드와 그 뒤의 화면 갱신이 끝날 때까지 기다린다. */
  const settle = async () => {
    await act(async () => {
      await vi.dynamicImportSettled();
    });
  };
  const location = () => screen.getByTestId("location").textContent ?? "";
  const projects = () => readStudioProjectLibrary(window.localStorage).projects;

  it("첫 화면과 펼친 규격 목록을 통틀어 \"그리기\" 이름의 조작은 새 웹툰을 여는 하나뿐이다", async () => {
    renderStartSheet("/create");
    openToolbox();
    fireEvent.click(screen.getByText("규격·제작 도구"));
    await screen.findByTestId("create-grand-atelier-presets");
    const quickDraw = screen.getByRole("button", { name: /^그리기$/u });
    expect(screen.queryByRole("link", { name: /^그리기$/u })).toBeNull();
    expect(projects()).toHaveLength(0);
    fireEvent.click(quickDraw);
    expect(projects()).toHaveLength(1);
    expect(projects()[0]).toMatchObject({ kind: "webtoon", templateId: "webtoon-vertical" });
    expect(location()).toMatch(/^\/studio\/p\/[^/]+\/d\/[^?]+\?workspace=comic&uiMode=basic&startTool=draw$/u);
  });

  it("'다른 방법으로 시작'의 빈 원고 카드도 마법사 없이 새 웹툰을 열고, 호버·포커스만으로는 만들지 않는다", async () => {
    renderStartSheet("/create?section=lanes");
    const card = screen.getByRole("link", { name: /바로 그리기/ });
    fireEvent.mouseEnter(card);
    card.focus();
    fireEvent.touchStart(card);
    await settle();
    expect(projects()).toHaveLength(0);
    fireEvent.click(card);
    fireEvent.click(card);
    await settle();
    expect(projects()).toHaveLength(1);
    expect(projects()[0]).toMatchObject({ kind: "webtoon", templateId: "webtoon-vertical" });
    expect(location()).toContain("?workspace=comic&uiMode=basic&startTool=draw");
    expect(location()).not.toContain("/studio/new");
  });

  it("저장하지 못하면 이동하지 않고 이유와 \"저장 없이 그려 보기\"를 알린다", async () => {
    renderStartSheet("/create?section=continue");
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked test storage", "QuotaExceededError");
    });
    const start = screen.getByRole("link", { name: /바로 그리기/ });
    fireEvent.click(start);
    await settle();
    expect(location()).toBe("/create?section=continue");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("이 브라우저에 새 작품을 저장하지 못했어요");
    expect(start.getAttribute("aria-describedby")).toBe(alert.id);
    expect(within(alert).getByRole("link", { name: /저장 없이 그려 보기/ }).getAttribute("href")).toBe("/studio/canvas");
    write.mockRestore();
    fireEvent.click(start);
    await settle();
    expect(projects()).toHaveLength(1);
    expect(location()).toContain("?workspace=comic&uiMode=basic&startTool=draw");
  });

  it("펼친 규격의 가로 스케치는 보조 선택으로 1600×1200 그림을 바로 연다", async () => {
    renderStartSheet("/create");
    openToolbox();
    fireEvent.click(screen.getByText("규격·제작 도구"));
    const presets = await screen.findByTestId("create-grand-atelier-presets");
    fireEvent.click(within(presets).getByRole("link", { name: /가로 스케치.*가로 스케치 열기/ }));
    await settle();
    expect(projects()).toHaveLength(1);
    expect(projects()[0]).toMatchObject({ kind: "illustration", templateId: "quick-sketch" });
    expect(location()).toContain("?workspace=draw&startTool=draw");
  });

  it("영어 모드의 원탭 시작 문구와 저장 실패 안내에 한글이 남지 않는다", async () => {
    useI18n.setState({ lang: "en" });
    renderStartSheet("/create?section=lanes");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked test storage", "QuotaExceededError");
    });
    const card = screen.getByRole("link", { name: /Start drawing/ });
    expect(card.textContent).not.toMatch(/[가-힣]/u);
    fireEvent.click(card);
    await settle();
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Draw without saving");
    expect(alert.textContent).not.toMatch(/[가-힣]/u);
  });

  it("나만의 화풍 · Style DNA 5종 엔진 접이는 기본 닫힘을 유지하고 펼칠 때만 지연 허브를 불러온다", async () => {
    renderStartSheet("/create");
    openToolbox();
    const styleDisclosure = screen.getByTestId("create-personal-style-disclosure") as HTMLDetailsElement;
    expect(styleDisclosure.open).toBe(false);
    expect(screen.queryByTestId("personal-style-quick-hub")).toBeNull();
    expect(within(styleDisclosure).getByText("나만의 화풍")).toBeTruthy();

    await act(async () => {
      const toggled = new Promise<Event>((resolve) => styleDisclosure.addEventListener("toggle", resolve, { once: true }));
      fireEvent.click(within(styleDisclosure).getByText("나만의 화풍"));
      await toggled;
    });
    expect(styleDisclosure.open).toBe(true);
    expect(await screen.findByTestId("personal-style-quick-hub", undefined, { timeout: 10_000 })).toBeTruthy();

    useI18n.setState({ lang: "en" });
    cleanup();
    renderStartSheet("/create");
    openToolbox();
    const enDisclosure = screen.getByTestId("create-personal-style-disclosure") as HTMLDetailsElement;
    expect(enDisclosure.open).toBe(false);
    expect(enDisclosure.textContent).not.toMatch(/[가-힣]/u);
  });
});
