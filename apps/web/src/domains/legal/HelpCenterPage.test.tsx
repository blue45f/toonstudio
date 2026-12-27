// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HelpCenterPage } from "./HelpCenterPage";

import { useI18n } from "@/shared/lib/i18n-core";

vi.mock("./BrowserReadinessDiagnostics", () => ({ BrowserReadinessDiagnostics: () => <div data-testid="diagnostics" /> }));
vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("@/shared/components/site-experience/WorkflowIllustration", () => ({
  WorkflowIllustration: () => <span data-testid="workflow-illustration" />,
}));

function renderHelp() {
  return render(
    <MemoryRouter initialEntries={["/help"]}>
      <HelpCenterPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

function topicLinks() {
  return screen.getAllByRole("link", { name: /관련 화면 열기/ });
}

function openMore() {
  const trigger = screen.getByRole("button", { name: "더보기" });
  fireEvent.keyDown(trigger, { key: "Enter" });
}

describe("HelpCenterPage", () => {
  it("첫 화면은 제목·검색 하나·그림 타일 여덟 장이고, 문의 경로는 ⋯ 안에 있다", () => {
    renderHelp();
    expect(screen.getByRole("heading", { level: 1, name: "도움말" })).toBeTruthy();
    expect(screen.getAllByRole("searchbox")).toHaveLength(1);
    const tiles = within(screen.getByRole("group", { name: "도움말 주제" })).getAllByRole("button");
    expect(tiles.map((tile) => tile.textContent?.trim())).toEqual(["처음", "그리기", "저장", "말풍선", "소재", "팀", "계정", "오류"]);
    openMore();
    expect(screen.getByRole("menuitem", { name: /전체 기능 찾기/ }).getAttribute("href")).toBe("/sitemap");
    expect(screen.getByRole("menuitem", { name: /이용 문의/ }).getAttribute("href")).toBe("/support");
    expect(screen.getByRole("menuitem", { name: /제보/ }).getAttribute("href")).toBe("/feedback");
  });

  it("filters topics by Korean or English keywords and the tiles hide while searching", () => {
    renderHelp();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "라이선스" } });
    expect(topicLinks().map((link) => link.getAttribute("href"))).toEqual(["/market"]);
    expect(screen.queryByRole("group", { name: "도움말 주제" })).toBeNull();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "backup" } });
    expect(topicLinks().map((link) => link.getAttribute("href"))).toEqual(["/studio"]);

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "말풍선" } });
    expect(topicLinks().map((link) => link.getAttribute("href"))).toEqual(["/studio/manual"]);
  });

  it.each([
    ["처음", "새로 만들기에서", "/studio/new"],
    ["그리기", "브러시를 고르고", "/studio/brushes"],
    ["저장", "파일로 내보내 두세요", "/studio"],
    ["말풍선", "대사를 넣고", "/studio/comic"],
    ["소재", "라이선스", "/market"],
    ["팀", "구인 광장", "/team"],
    ["계정", "로그인 없이도", "/settings"],
    ["오류", "서비스 상태를 확인", "/status"],
  ])("그림 %j를 누르면 첫 줄이 해결 방법이고 그 자리로 가는 단추가 곁에 있다", (label, fix, href) => {
    renderHelp();
    const tile = screen.getByRole("button", { name: label });
    fireEvent.click(tile);
    expect(tile.getAttribute("aria-pressed")).toBe("true");
    const answer = screen.getByRole("region", { name: new RegExp(fix) });
    expect(answer.firstElementChild?.textContent).toContain(fix);
    expect(within(answer).getAllByRole("link")[0]?.getAttribute("href")).toBe(href);
  });

  it.each([
    ["로그인이 안 돼요", "/settings"],
    ["브러시가 안 보여요", "/studio/manual"],
    ["speech balloon", "/studio/manual"],
  ])("understands problem sentences such as %j", (query, href) => {
    renderHelp();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
    expect(topicLinks()[0]?.getAttribute("href")).toBe(href);
  });

  it("searches the FAQ too and expands the matching questions", () => {
    renderHelp();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "로그인이 안 돼요" } });
    const question = screen.getByText("로그인이 안 되면 어떻게 하나요?").closest("details");
    expect(question?.hasAttribute("open")).toBe(true);
    expect(screen.queryByText("웹툰 작업은 어디서 시작하나요?")).toBeNull();
  });

  it("adds related screens from the site directory without repeating topic cards", () => {
    renderHelp();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "서비스 상태" } });
    const heading = screen.getByRole("heading", { level: 3, name: "관련 화면" });
    const cards = heading.parentElement?.querySelectorAll("a[data-site-link-card]") ?? [];
    const hrefs = [...cards].map((card) => card.getAttribute("href"));
    expect(hrefs).toContain("/status");
    const topicHrefs = screen.queryAllByRole("link", { name: /관련 화면 열기/ }).map((link) => link.getAttribute("href"));
    expect(hrefs.some((href) => topicHrefs.includes(href))).toBe(false);
    // 주제가 하나도 맞지 않아도 막다른 빈 상태 대신 관련 화면으로 안내한다.
    expect(screen.queryByText("일치하는 주제를 찾지 못했어요.")).toBeNull();
  });

  it("offers a way out when nothing matches", () => {
    renderHelp();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "존재하지않는주제" } });
    expect(screen.getByText("일치하는 주제를 찾지 못했어요.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /전체 기능 찾기/ }).getAttribute("href")).toBe("/sitemap");
    fireEvent.click(screen.getByRole("button", { name: "검색어 지우기" }));
    expect(within(screen.getByRole("group", { name: "도움말 주제" })).getAllByRole("button")).toHaveLength(8);
  });

  it("includes manual articles in help search results (S2-9 arrival point)", () => {
    renderHelp();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "밑색" } });
    const heading = screen.getByRole("heading", { level: 3, name: "매뉴얼 문서" });
    const cards = heading.parentElement?.querySelectorAll("a[data-site-link-card]") ?? [];
    const hrefs = [...cards].map((card) => card.getAttribute("href"));
    // learn §2.16의 예시 질문("밑색이 새요")이 닿아야 할 바로 그 문서가 결과에 있다.
    expect(hrefs).toContain("/studio/manual/selection-fill");
    expect(screen.queryByText("일치하는 주제를 찾지 못했어요.")).toBeNull();
  });

  it("reaches manual articles from a problem sentence too", () => {
    renderHelp();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "저장이 안 돼요" } });
    const heading = screen.getByRole("heading", { level: 3, name: "매뉴얼 문서" });
    const cards = heading.parentElement?.querySelectorAll("a[data-site-link-card]") ?? [];
    const hrefs = [...cards].map((card) => card.getAttribute("href"));
    expect(hrefs).toContain("/studio/manual/save-recovery");
  });

  it("includes courses in help search results (unified search aggregation)", () => {
    renderHelp();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "콘티" } });
    const heading = screen.getByRole("heading", { level: 3, name: "강좌" });
    const cards = heading.parentElement?.querySelectorAll("a[data-site-link-card]") ?? [];
    const hrefs = [...cards].map((card) => card.getAttribute("href"));
    // /learn 강좌 검색(matchesSearch)이 닿는 바로 그 강좌가 도움말 결과에도 있다.
    expect(hrefs).toContain("/learn/lessons/story-board");
    expect(screen.queryByText("일치하는 주제를 찾지 못했어요.")).toBeNull();
  });

  it("does not show the empty state when only a course matches", () => {
    renderHelp();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "소실점" } });
    const heading = screen.getByRole("heading", { level: 3, name: "강좌" });
    const cards = heading.parentElement?.querySelectorAll("a[data-site-link-card]") ?? [];
    const hrefs = [...cards].map((card) => card.getAttribute("href"));
    expect(hrefs).toContain("/learn/lessons/camera-perspective");
    expect(screen.queryByText("일치하는 주제를 찾지 못했어요.")).toBeNull();
  });

  it("오류 그림은 제보·문의와 자가 진단을 답 안에 둔다", () => {
    renderHelp();
    expect(screen.queryByTestId("diagnostics")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "오류" }));
    expect(screen.getByTestId("diagnostics")).toBeTruthy();
    expect(screen.getByRole("link", { name: "제보" }).getAttribute("href")).toBe("/feedback");
    expect(screen.getByRole("link", { name: "문의" }).getAttribute("href")).toBe("/support");
  });

  it("FAQ가 딸린 그림은 답 아래에 접힌 질문으로 보여 주고 같은 그림을 다시 누르면 답을 닫는다", () => {
    renderHelp();
    const tile = screen.getByRole("button", { name: "저장" });
    fireEvent.click(tile);
    const question = screen.getByText("로컬 저장과 백업은 어떻게 다른가요?").closest("details");
    expect(question?.hasAttribute("open")).toBe(false);
    expect(question?.querySelector("summary")?.className).toBe("");
    fireEvent.click(tile);
    expect(tile.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByText("로컬 저장과 백업은 어떻게 다른가요?")).toBeNull();
  });

  it("restores focus to searchbox when clearing 0-result search, provides an inline clear button and clears on Escape", () => {
    renderHelp();
    const searchbox = screen.getByRole("searchbox") as HTMLInputElement;

    fireEvent.change(searchbox, {
      target: {
        value: "초장문검색어결과없음_LongUnbrokenQueryWithoutMatches_20261107",
      },
    });
    const inlineClear = screen.getByRole("button", { name: "검색어 초기화" });
    expect(inlineClear.className).toContain("help-search__clear");

    const emptyClear = screen.getByRole("button", { name: "검색어 지우기" });
    fireEvent.click(emptyClear);
    expect(searchbox.value).toBe("");
    expect(document.activeElement).toBe(searchbox);

    // 3) Escape key inside searchbox clears query
    fireEvent.change(searchbox, { target: { value: "말풍선" } });
    expect(searchbox.value).toBe("말풍선");
    fireEvent.keyDown(searchbox, { key: "Escape" });
    expect(searchbox.value).toBe("");
  });

  it("검색 결과가 있는 분류만 개수와 함께 보여 주고 초기화하면 빠른 이동을 숨긴다", () => {
    renderHelp();
    expect(screen.queryByRole("navigation", { name: "검색 결과 바로가기" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "소실점" } });
    expect(screen.getByRole("searchbox", { name: "도움말 검색" })).toBeTruthy();
    const navigation = screen.getByRole("navigation", { name: "검색 결과 바로가기" });
    const buttons = within(navigation).getAllByRole("button");
    expect(within(navigation).getByRole("button", { name: /강좌 \d+/ })).toBeTruthy();
    expect(within(navigation).queryByRole("button", { name: /도움말 주제/ })).toBeNull();
    expect(within(navigation).queryByRole("button", { name: /자주 묻는 질문/ })).toBeNull();
    for (const button of buttons) {
      const target = document.getElementById(button.getAttribute("aria-controls") ?? "");
      expect(target).toBeTruthy();
      expect(target?.getAttribute("tabindex")).toBe("-1");
      expect(button.closest(".help-results__jump")).toBeTruthy();
    }
    fireEvent.click(screen.getByRole("button", { name: "검색어 초기화" }));
    expect(screen.queryByRole("navigation", { name: "검색 결과 바로가기" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });

  it("결과 분류로 반복 이동해도 검색어를 유지하고 대상 제목으로 포커스를 옮긴다", () => {
    const scrollIntoView = vi.fn();
    const originalScroll = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      renderHelp();
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "저장이 안 돼요" } });
      const navigation = screen.getByRole("navigation", { name: "검색 결과 바로가기" });
      const buttons = within(navigation).getAllByRole("button");
      expect(within(navigation).getByRole("button", { name: /자주 묻는 질문/ })).toBeTruthy();
      for (const button of [...buttons, ...buttons]) {
        fireEvent.click(button);
        expect(document.activeElement?.id).toBe(button.getAttribute("aria-controls"));
        expect(scrollIntoView).toHaveBeenLastCalledWith({ block: "start", behavior: "instant" });
        expect(screen.getByRole("searchbox").getAttribute("value")).toBe("저장이 안 돼요");
      }
      expect(scrollIntoView).toHaveBeenCalledTimes(buttons.length * 2);
    } finally {
      HTMLElement.prototype.scrollIntoView = originalScroll;
    }
  });

  it("결과가 없는 검색과 공백 검색에서는 존재하지 않는 빠른 이동을 노출하지 않는다", () => {
    renderHelp();
    for (const query of ["없는결과_20261108", "   ", ""]) {
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
      expect(screen.queryByRole("navigation", { name: "검색 결과 바로가기" })).toBeNull();
    }
  });


  it("영어에서도 결과 분류와 이동 버튼의 접근 가능한 이름을 제공한다", () => {
    useI18n.getState().setLang("en");
    renderHelp();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search help" }), { target: { value: "save" } });
    const navigation = screen.getByRole("navigation", { name: "Jump to search results" });
    expect(within(navigation).getByRole("button", { name: /Manual articles \d+/ })).toBeTruthy();
    expect(within(navigation).getByRole("button", { name: /Help topics \d+/ })).toBeTruthy();
    expect(navigation.textContent).not.toContain("legacyUi.");
  });

  it("'처음' 그림의 답에서 5단계 웹툰 완성 공정을 콘티 띠(번호·이름 칸 링크)로 표시하고 검색 중에는 숨긴다", () => {
    renderHelp();
    expect(screen.queryByTestId("help-center-pipeline-roadmap")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "처음" }));
    const roadmap = screen.getByTestId("help-center-pipeline-roadmap");
    const strip = within(roadmap).getByRole("list", { name: "5단계 웹툰 완성 공정" });
    const links = within(strip).getAllByRole("link");
    expect(links).toHaveLength(5);
    expect(links.map((link) => link.textContent?.trim())).toEqual(["01 기획·콘티", "02 3D·소재·리서치", "03 작화·채색·식자", "04 검수·연재 협업", "05 출고·독자 발견"]);
    expect(links[0]?.getAttribute("href")).toBe("/studio/manual/episode-flow");
    expect(links[4]?.getAttribute("href")).toBe("/studio/manual/export");
    // 칸마다 단계 글리프(장식)를 그린다 — 이름은 이름표가 말한다.
    expect(roadmap.querySelectorAll("svg[data-glyph][aria-hidden='true']")).toHaveLength(5);

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "말풍선" } });
    expect(screen.queryByTestId("help-center-pipeline-roadmap")).toBeNull();
  });

  it("머리말(eyebrow)·설명 문단 없이 제목 한 줄만 둔다", () => {
    renderHelp();
    const heading = screen.getByRole("heading", { level: 1 });
    expect(document.querySelector("p.eyebrow")).toBeNull();
    expect(heading.textContent).toBe("도움말");
    const paragraphs = [...document.querySelectorAll(".help-page p:not(.sr-only)")];
    expect(paragraphs.filter((p) => !p.closest('[data-page-extras-panel][data-open="false"]'))).toHaveLength(0);
  });

  it("영어 화면의 첫 화면에는 한국어가 없다", () => {
    useI18n.getState().setLang("en");
    renderHelp();
    fireEvent.click(screen.getByRole("button", { name: "Saving" }));
    expect(document.querySelector(".help-page")?.textContent).not.toMatch(/[가-힣]/);
    expect(screen.getByTestId("help-center-atelier-card").textContent).not.toMatch(/[가-힣]/);
    expect(screen.getByTestId("help-center-faq-shelf").textContent).not.toMatch(/[가-힣]/);
  });

  it("화실 도움말 카드에 기존 WebP 이미지와 오류 폴백·단일 깊이 닫힌 FAQ 서랍을 표시한다", () => {
    const { container } = renderHelp();
    const card = screen.getByTestId("help-center-atelier-card");
    const heroImg = card.querySelector('img[src="/brand/atelier-page-heroes/help-center-hero.webp"]');
    expect(heroImg).toBeTruthy();
    expect(heroImg?.getAttribute("width")).toBe("960");
    expect(heroImg?.getAttribute("height")).toBe("540");
    expect(heroImg?.className).toContain("object-cover");
    fireEvent.error(heroImg!);
    expect(card.querySelector("img")).toBeNull();
    expect(card.textContent).toContain("도움말 책상");

    const faqShelf = screen.getByTestId("help-center-faq-shelf") as HTMLDetailsElement;
    expect(faqShelf.open).toBe(false);
    expect(container.querySelector("details details")).toBeNull();
    faqShelf.open = true;
    fireEvent(faqShelf, new Event("toggle"));
    expect(faqShelf.textContent).toContain("로컬 저장과 백업은 어떻게 다른가요?");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "로그인이 안 돼요" } });
    expect(screen.queryByTestId("help-center-faq-shelf")).toBeNull();
  });
});

