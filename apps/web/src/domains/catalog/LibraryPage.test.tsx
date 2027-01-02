// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LibraryPage } from "./LibraryPage";
import type { LibraryView } from "@/shared/components/library-view";

const mocks = vi.hoisted(() => ({
  userId: null as string | null,
  locale: "ko",
  diaryEntries: [{ titleId: "saved-diary-title" }],
  library: vi.fn(),
  diary: vi.fn(),
  translate: vi.fn((_scope: string, _sourceLocale: string, source: string) => source),
}));

vi.mock("@/shared/lib/store", () => ({
  useApp: (selector: (state: { userId: string | null }) => unknown) =>
    selector({ userId: mocks.userId }),
}));
vi.mock("@/domains/engagement/public/engagement-store", () => ({
  useEngagement: (selector: (state: { diaryEntries: { titleId: string }[] }) => unknown) =>
    selector({ diaryEntries: mocks.diaryEntries }),
}));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingualI18nRevision: () => undefined,
  useBilingual: () => (ko: string, en: string) => mocks.locale === "en" ? en : ko,
  getActiveI18nLocale: () => mocks.locale,
  translateCurrentStaticSourceText: mocks.translate,
}));
vi.mock("@/shared/components/library-view", () => ({
  LibraryView: (props: ComponentProps<typeof LibraryView>) => {
    mocks.library(props);
    return <section aria-label="기존 서재 콘텐츠">{props.renderDiaryTab?.({})}</section>;
  },
}));
vi.mock("@/domains/engagement/public/LibraryDiaryTab", () => ({
  LibraryDiaryTab: (props: { titlesById: unknown }) => { mocks.diary(props); return null; },
}));
vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/shared/components/my-space-module-chrome", () => ({
  MySpaceModuleChrome: () => <nav aria-label="내 공간 복귀"><a href="/my">내 공간</a></nav>,
}));
vi.mock("@/shared/components/site-contextual-subnav", () => ({
  SiteContextualSubNav: ({ pathnameOverride }: { pathnameOverride: string }) =>
    <nav aria-label="관련 탐색" data-path={pathnameOverride} />,
}));
vi.mock("@/shared/navigation/router-link", () => ({
  default: ({ href, children, ...props }: ComponentProps<"a">) => <a href={href} {...props}>{children}</a>,
}));

function renderPage(tab?: string) {
  return render(<MemoryRouter initialEntries={[tab === undefined ? "/library" : `/library?tab=${tab}`]}><LibraryPage /></MemoryRouter>);
}

beforeEach(() => { vi.clearAllMocks(); mocks.userId = null; mocks.locale = "ko"; });
afterEach(cleanup);

describe("콘텐츠 우선 개인 서재", () => {
  it("한 개의 짧은 제목과 보관 범위 단추 다음에 기존 콘텐츠를 놓는다", () => {
    renderPage();
    const heading = screen.getByRole("heading", { level: 1, name: "내 서재" });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const content = screen.getByRole("region", { name: "기존 서재 콘텐츠" });
    expect(content.closest("details")).toBeNull();
    expect(heading.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 모바일에서도 보이는 보관 범위 안내는 같은 도식을 직접 열 수 있다.
    const mark = screen.getByRole("button", { name: "이 브라우저에만 저장" });
    expect(mark).toBe(screen.getByTestId("library-device-mark"));
    expect(mark.getAttribute("title")).toMatch(/비로그인 상태에서는 서재와 감상 기록이 이 브라우저에 저장/);
    expect(mark.textContent).toBe("이 브라우저에만 저장");
    expect(mark.getAttribute("aria-expanded")).toBe("false");
    expect(mark.querySelectorAll("svg")).toHaveLength(2);
    fireEvent.click(mark);
    expect(mark.getAttribute("aria-expanded")).toBe("true");
    expect(document.getElementById(mark.getAttribute("aria-controls") ?? "")?.contains(screen.getByRole("figure", { name: "저장 위치" }))).toBe(true);
    fireEvent.click(mark);
    expect(mark.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("figure", { name: "저장 위치" })).toBeNull();
    expect(heading.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 안내 접기·3단계 여정 줄은 두지 않는다.
    expect(screen.queryByText("서재 사용법")).toBeNull();
    expect(screen.queryByRole("list", { name: "서재에서 추천까지 3단계" })).toBeNull();
  });

  it("탐색·추천 길은 더보기에 모으고 내 공간·관련 탐색은 콘텐츠 뒤에 그대로 둔다", () => {
    renderPage("taste");
    const content = screen.getByRole("region", { name: "기존 서재 콘텐츠" });
    const mySpace = screen.getByRole("navigation", { name: "내 공간 복귀" });
    expect(content.compareDocumentPosition(mySpace) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "관련 탐색" }).getAttribute("data-path")).toBe("/library");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /취향 분석/ }).getAttribute("href")).toBe("/library?tab=taste");
    expect(screen.getByRole("menuitem", { name: /맞춤 추천/ }).getAttribute("href")).toBe("/recommend");
    expect(screen.getByRole("menuitem", { name: /내 컬렉션/ }).getAttribute("href")).toBe("/library?tab=collections");
    // 장식 그림 카드와 서재 탭을 되풀이하던 4칸 카드는 두지 않는다(탭은 LibraryView가 그대로 제공).
    expect(screen.queryByTestId("spotlight")).toBeNull();
    expect(screen.queryByTestId("library-rea-pillar-cards")).toBeNull();
    // 메뉴를 열어도 기존 콘텐츠 인스턴스를 다시 만들지 않는다.
    expect(content.isConnected).toBe(true);
    expect(mocks.library).toHaveBeenCalledTimes(1);
  });

  it("로그인·로그아웃 뒤에도 저장 위치 도식(판 + 이름표)과 경고 한 줄로 계정·브라우저 몫을 구분한다", () => {
    mocks.userId = "member";
    const view = renderPage();
    // 도식은 더보기의 저장 위치에서 연다.
    expect(screen.queryByRole("figure", { name: "저장 위치" })).toBeNull();
    expect(screen.queryByTestId("library-device-mark")).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const storageItem = screen.getByRole("menuitemcheckbox", { name: "저장 위치" });
    expect(storageItem.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(storageItem);
    let diagram = screen.getByRole("figure", { name: "저장 위치" });
    const content = screen.getByRole("region", { name: "기존 서재 콘텐츠" });
    expect(diagram.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(diagram).getByText("로그인됨")).toBeTruthy();
    expect(diagram.querySelector("g[data-lit]")).not.toBeNull();
    expect(within(diagram).getByText("서재 · 평가 · 컬렉션").closest("li")?.hasAttribute("data-pending")).toBe(false);
    expect(within(diagram).getByText("감상 일기 · 기기 기록")).toBeTruthy();
    expect(screen.getByText("감상 일기와 이 기기 관찰 이력은 현재 브라우저에 저장돼요.")).toBeTruthy();
    mocks.userId = null;
    view.rerender(<MemoryRouter><LibraryPage /></MemoryRouter>);
    diagram = screen.getByRole("figure", { name: "저장 위치" });
    expect(within(diagram).getByText("로그인 안 됨")).toBeTruthy();
    expect(within(diagram).queryByText("로그인됨")).toBeNull();
    expect(diagram.querySelector("g[data-lit]")).toBeNull();
    // 로그인 전에는 계정 몫도 이 브라우저 칸에 있다.
    expect(within(diagram).getByText("서재 · 평가 · 컬렉션 · 감상 일기 · 기기 기록")).toBeTruthy();
    expect(screen.getByText(/비로그인 상태에서는 서재와 감상 기록이 이 브라우저에 저장/, { selector: "p" })).toBeTruthy();
    expect(screen.queryByText(/^감상 일기와 이 기기 관찰 이력은/)).toBeNull();
    // 로그인 상태에서 더보기로 연 도식은 로그아웃 뒤 보관 단추와도 같은 상태를 쓴다.
    const mark = screen.getByRole("button", { name: "이 브라우저에만 저장" });
    expect(mark.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(mark);
    expect(screen.queryByRole("figure", { name: "저장 위치" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    const closed = screen.getByRole("menuitemcheckbox", { name: "저장 위치" });
    expect(closed.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(closed);
    expect(mark.getAttribute("aria-expanded")).toBe("true");
  });

  it.each(["shelf", "rated", "diary", "alerts", "taste", "collections"])("%s 쿼리와 감상 일기 연결을 기존 LibraryView에 그대로 전달한다", (tab) => {
    renderPage(tab);
    expect(mocks.library.mock.calls[0]?.[0]).toMatchObject({ initialTab: tab, diaryEntries: mocks.diaryEntries });
    expect(mocks.library.mock.calls[0]?.[0].diaryEntries).toBe(mocks.diaryEntries);
    expect(mocks.diary.mock.calls[0]?.[0]).toEqual({ titlesById: {} });
  });

  it.each([undefined, "invalid", ""])("유효하지 않거나 없는 쿼리 %s는 기본 서재를 유지한다", (tab) => {
    renderPage(tab);
    expect(mocks.library.mock.calls[0]?.[0].initialTab).toBe("shelf");
  });

  it("새 안내 문구는 기존 bilingual 경로의 영어 기본값을 사용한다", () => {
    mocks.locale = "en";
    renderPage();
    const heading = screen.getByRole("heading", { level: 1, name: "My library" });
    // 머리말(제목·저장 범위 안내)에 한글이 남지 않는다.
    expect(heading.closest("header")?.textContent ?? "").not.toMatch(/[가-힣]/u);
    expect(screen.getByRole("button", { name: "Saved in this browser only" }).getAttribute("title")).toBe("Signed out, your shelf and notes are saved in this browser.");
    fireEvent.keyDown(screen.getByRole("button", { name: "More" }), { key: "Enter" });
    const items = [...screen.getAllByRole("menuitem"), ...screen.getAllByRole("menuitemcheckbox")];
    expect(items.some((item) => item.getAttribute("role") === "menuitemcheckbox")).toBe(true);
    for (const item of items) expect(item.textContent ?? "").not.toMatch(/[가-힣]/u);
  });

  it("서재 상단 액션·미리보기 버튼은 44px 터치 영역·keep-all·150ms 감속 가드를 갖추고 서재 CSS는 1강조 버튼·1px 썸네일 헤어라인을 강제한다", () => {
    renderPage();
    const mark = screen.getByTestId("library-device-mark");
    expect(mark.className).toContain("min-h-11");
    expect(mark.className).toContain("min-w-11");

    // 더보기 메뉴의 소개·소리·숫자 항목으로 패널을 열고 미리보기 토글·비디오 프레임을 확인한다.
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "소개·소리·숫자" }));
    const hero = screen.getByTestId("library-atelier-visual-hero");
    const previewDisclosure = within(hero).getByText("서재 사운드 · 모션 릴 미리보기").closest("details");
    if (previewDisclosure) {
      previewDisclosure.open = true;
      fireEvent(previewDisclosure, new Event("toggle"));
    }
    const previewButtons = within(hero).getAllByRole("button");
    expect(previewButtons.length).toBeGreaterThanOrEqual(2);
    for (const button of previewButtons) {
      expect(button.className).toContain("min-h-11");
      expect(button.className).toContain("[word-break:keep-all]");
      expect(button.className).toContain("duration-150");
      expect(button.className).toContain("motion-reduce:transition-none");
      expect(button.className).not.toContain("transition-all");
    }
    fireEvent.click(previewButtons[1]!);
    const video = hero.querySelector("video");
    expect(video?.className).toContain("outline-1");
    expect(video?.className).toContain("-outline-offset-1");
    expect(video?.className).toContain("outline-black/10");
    expect(video?.className).toContain("dark:outline-white/10");
    expect(video?.className).toContain("[[data-theme=light]_&]:outline-black/10");

    const libraryCss = readFileSync(resolve(import.meta.dirname, "library-page.css"), "utf8");
    expect(libraryCss).toContain("min-block-size: 2.75rem");
    expect(libraryCss).toContain("word-break: keep-all");
    expect(libraryCss).toContain("font-variant-numeric: tabular-nums");
    expect(libraryCss).toContain("outline-offset: -1px");
    expect(libraryCss).toContain('has([data-library-primary-cta="true"])');
    expect(libraryCss).toContain("article:has(> [data-title-card-bookmark]) > div:first-child");
    // 무제한 article 선택자가 감상 일기 탭(<article>) 헤더로 누수되지 않아야 한다.
    expect(libraryCss).not.toMatch(/(?<![:\w-])article\s*>\s*div:first-child/u);
    expect(libraryCss).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
