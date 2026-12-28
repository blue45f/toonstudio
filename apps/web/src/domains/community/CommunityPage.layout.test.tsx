// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { CommunityPage } from "./CommunityPage";

// 레이아웃 경계 테스트: 실제 API/E2E 검증이 아니다.
const i18n = vi.hoisted(() => ({locale: "ko", copies: new Map<string, {ko:string;en:string}>()}));
vi.mock("@/shared/lib/i18n-bilingual-copy", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/shared/lib/i18n-bilingual-copy")>(),
  useBilingual: () => (ko: string, en: string) => (i18n.locale === "en" ? en : ko),
  defineBilingualText: (namespace:string, id:string, ko:string, en:string) => {
    const key = `${namespace}.${id}`; i18n.copies.set(key,{ko,en}); return key;
  },
  useBilingualI18nRevision: () => undefined,
  formatI18nTemplate: (text:string, values:Record<string,string>) => text.replace(/\{(\w+)\}/g, (_,key:string) => values[key] ?? ""),
}));
vi.mock("@/shared/lib/i18n", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/shared/lib/i18n")>(),
  useT: () => (key:string) => {
  const entry = i18n.copies.get(key); return entry ? (i18n.locale === "en" ? entry.en : entry.ko) : key;
}}));
vi.mock("./components/fan-cafe-panel", () => ({FanCafePanel: ({scope,targetLabel,compact,hideSpaceGuide,routeSearch}: {scope:string;targetLabel:string;compact?:boolean;hideSpaceGuide?:boolean;routeSearch?:{query:string;onChange:(query:string)=>void}}) =>
  <div data-testid="fan-cafe-boundary" data-scope={scope} data-compact={String(compact)} data-hide-guide={String(hideSpaceGuide)} data-search={routeSearch?.query}>
    <h2>{targetLabel}</h2><div role="alert">테스트 전용 API 오류</div><button type="button">다시 시도</button>
    {routeSearch ? <button type="button" onClick={() => routeSearch.onChange("별무리")}>테스트 글 검색</button> : null}
  </div>}));
vi.mock("./components/community-activity-preview", () => ({CommunityActivityPreview: () => <div data-testid="activity-boundary">활동</div>}));
vi.mock("@/shared/components/site-contextual-subnav", () => ({SiteContextualSubNav: () => <nav aria-label="문맥 안내" />}));
vi.mock("@/shared/seo/use-document-title", () => ({useDocumentTitle: () => undefined}));
function ViewProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  return <><output data-testid="community-view-url">{location.pathname}{location.search}{location.hash}</output><button type="button" onClick={() => navigate(-1)}>테스트 뒤로</button></>;
}
function page(entry = "/community?view=all") { return render(<MemoryRouter initialEntries={[entry]}><CommunityPage /><ViewProbe /></MemoryRouter>); }
function disclosure(label:string): HTMLDetailsElement {
  const details = screen.getByText(label).closest("details");
  if (!details) throw new Error("details 누락");
  return details;
}
function openMore() { fireEvent.keyDown(screen.getByRole("button",{name:i18n.locale === "en" ? "More" : "더보기"}),{key:"Enter"}); }
function menuItem(name:string) { return screen.getByRole("menuitem",{name}); }
/** 구역 고르기는 켜짐 상태가 있는 항목이라 menuitemcheckbox다. */
function sectionItem(name:string) { return screen.getByRole("menuitemcheckbox",{name}); }
function precedes(first:Element, second:Element) { return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING); }
beforeEach(() => {
  i18n.locale = "ko";
  localStorage.clear();
  setStudioUiExperienceLevel("simple");
});
afterEach(cleanup);

describe("CommunityPage 대화 우선 배치", () => {
  it("기본 화면은 실제 피드 하나에 집중하고 오류·재시도 영역을 접지 않는다", () => {
    page("/community");
    openMore();
    expect(sectionItem("대화방 · 통합 피드").getAttribute("aria-checked")).toBe("true");
    expect(sectionItem("승격 리그 · 활동").getAttribute("aria-checked")).toBe("false");
    fireEvent.keyDown(document.activeElement ?? document.body,{key:"Escape"});
    expect(screen.queryByTestId("activity-boundary")).toBeNull();
    expect(screen.queryByTestId("community-rea-interactive-workbench")).toBeNull();
    const feed = screen.getByTestId("fan-cafe-boundary");
    expect(feed.closest("details")).toBeNull();
    expect(feed.dataset).toMatchObject({scope:"all",compact:"true",hideGuide:"true"});
    expect(screen.getByRole("alert").textContent).toBe("테스트 전용 API 오류");
    expect(screen.getByRole("button",{name:"다시 시도"})).toBeTruthy();
  });
  it("제목·범위 탭·피드가 상단에 오고 보조 갈래 접기와 리그·홍보가 피드 뒤에 놓이며 채움 강조 CTA는 하나만 유지한다", () => {
    const { container } = page();
    const feed = screen.getByTestId("fan-cafe-boundary");
    expect(container.querySelector('[data-spectrum-domain="collab"]')).not.toBeNull();
    const heading = screen.getByRole("heading",{level:1,name:"커뮤니티"});
    expect((heading.textContent ?? "").length).toBeLessThanOrEqual(10);
    const tabs = screen.getByTestId("community-scope-tabs");
    const auxDisclosure = screen.getByTestId("community-auxiliary-disclosure") as HTMLDetailsElement;
    const doors = screen.getByRole("group",{name:"커뮤니티 갈래"});
    expect(precedes(heading, tabs)).toBe(true);
    expect(precedes(tabs, feed)).toBe(true);
    expect(precedes(feed, auxDisclosure)).toBe(true);
    expect(auxDisclosure.open).toBe(false);
    expect(auxDisclosure.className).not.toContain("community-layout-disclosure");
    expect(auxDisclosure.querySelector("summary svg")?.getAttribute("class")).toContain("group-open/community-disclosure:rotate-180");
    // 세 장은 장면 그림을 품은 링크다.
    expect(doors.querySelectorAll("a.picture-tile")).toHaveLength(3);
    expect(doors.querySelectorAll(".picture-tile__art")).toHaveLength(3);
    // 채운 단추는 글쓰기 하나뿐이다.
    expect(container.querySelectorAll(".scene-action:not([data-tone='line'])").length).toBe(1);
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    for (const name of ["승격 리그 · 활동","작품 홍보 · 예고편"]) {
      const section = screen.getByRole("heading",{name});
      expect(section.closest("details")).toBeNull();
      expect(precedes(feed, section)).toBe(true);
    }
    const promoteGrid = screen.getByTestId("community-promote-visual-grid");
    expect(promoteGrid.querySelectorAll("a.picture-tile")).toHaveLength(4);
    expect(promoteGrid.querySelectorAll("img")).toHaveLength(4);
    // 쪽 머리 위 작은 머리말·역할 배지·절차 줄을 두지 않는다.
    expect(screen.queryByTestId("community-plaza-hero-stage")).toBeNull();
    expect(screen.queryByTestId("community-plaza-flow-strip")).toBeNull();
  });
  it("네 범주와 참여 행동은 더보기에 보존하고 중복 문맥 서브내비는 겹치지 않는다", () => {
    page();
    expect(screen.queryByRole("navigation", { name: "문맥 안내", hidden: true })).toBeNull();
    expect(screen.queryByTestId("community-quick-guide")).toBeNull();
    openMore();
    for (const [name, href] of [["작품","/community/title"],["작가","/community/author"],["팬카페","/community/pencafe"],["회원 카페","/community/cafes"],["영감을 내 웹툰으로","/studio/new"]] as const) {
      expect(menuItem(name).getAttribute("href"), name).toBe(href);
    }
  });
  it("네 가지 구역 전환을 더보기에서 보존하고 고른 구역만 보인다", () => {
    page();
    openMore(); fireEvent.click(sectionItem("승격 리그 · 활동"));
    expect(screen.queryByTestId("fan-cafe-boundary")).toBeNull();
    expect(screen.getByTestId("activity-boundary")).toBeTruthy();
    openMore(); fireEvent.click(sectionItem("작품 홍보 · 예고편"));
    expect(screen.getByTestId("community-promote-visual-grid")).toBeTruthy();
    expect(screen.queryByTestId("community-promotion-league-strip")).toBeNull();
    openMore(); fireEvent.click(sectionItem("대화방 · 통합 피드"));
    expect(screen.getByTestId("fan-cafe-boundary")).toBeTruthy();
    expect(screen.queryByTestId("community-rea-interactive-workbench")).toBeNull();
    openMore(); fireEvent.click(sectionItem("전체 보기"));
    expect(screen.getByTestId("fan-cafe-boundary")).toBeTruthy();
    expect(screen.getByTestId("community-promotion-league-strip")).toBeTruthy();
    expect(screen.getByTestId("community-promote-visual-grid")).toBeTruthy();
  });
  it("연재 예시의 숫자를 실적처럼 표시하지 않고 선택한 단계에 맞는 작업으로 연결한다", () => {
    page("/community?view=league&q=episode#return");
    const strip = screen.getByTestId("community-promotion-league-strip");
    expect(strip.textContent).not.toMatch(/\d+%/u);
    for (const [label, href] of [
      ["1단계 · 오픈 연재", "/create"],
      ["2단계 · 승격 후보", "/community/promote"],
      ["3단계 · 정식 연재", "/calendar"],
      ["4단계 · 수익·IP", "/studio/revenue"],
    ] as const) {
      const step = screen.getByRole("button", { name: label });
      fireEvent.click(step);
      expect(step.getAttribute("aria-pressed")).toBe("true");
      const panel = document.getElementById(step.getAttribute("aria-controls") ?? "");
      expect(panel?.hidden).toBe(false);
      expect(panel?.querySelector("a")?.getAttribute("href")).toBe(href);
      expect(strip.querySelectorAll("article:not([hidden])")).toHaveLength(1);
    }
    expect(screen.getByTestId("community-view-url").textContent).toBe("/community?view=league&q=episode#return");
  });

  it("구역 URL을 공유·새로고침하고 기존 검색값·fragment·뒤로가기를 보존한다", () => {
    page("/community?provenance=human-verified&view=league#conversation");
    expect(screen.getByTestId("community-promotion-league-strip")).toBeTruthy();
    expect(screen.queryByTestId("fan-cafe-boundary")).toBeNull();
    openMore(); fireEvent.click(sectionItem("작품 홍보 · 예고편"));
    expect(screen.getByTestId("community-view-url").textContent).toBe("/community?provenance=human-verified&view=promote#conversation");
    openMore(); fireEvent.click(sectionItem("대화방 · 통합 피드"));
    expect(screen.getByTestId("community-view-url").textContent).toBe("/community?provenance=human-verified#conversation");
    fireEvent.click(screen.getByRole("button", { name: "테스트 뒤로" }));
    expect(screen.getByTestId("community-view-url").textContent).toBe("/community?provenance=human-verified&view=promote#conversation");
    expect(screen.getByTestId("community-promote-visual-grid")).toBeTruthy();
  });
  it("공개 검색과 구역, 기존 매개변수, fragment를 함께 보존하고 뒤로 가면 이전 구역으로 돌아간다", () => {
    page("/community?view=all&utm_source=reading&q=%EC%84%A0%ED%96%89%EA%B2%80%EC%83%89#conversation");
    expect(screen.getByTestId("fan-cafe-boundary").getAttribute("data-search")).toBe("선행검색");
    fireEvent.click(screen.getByRole("button", { name: "테스트 글 검색" }));
    const readUrl = () => new URL(screen.getByTestId("community-view-url").textContent ?? "", "https://local.invalid");
    expect(readUrl().searchParams.get("q")).toBe("별무리");
    expect(readUrl().searchParams.get("view")).toBe("all");
    expect(readUrl().searchParams.get("utm_source")).toBe("reading");
    expect(readUrl().hash).toBe("#conversation");
    openMore(); fireEvent.click(sectionItem("승격 리그 · 활동"));
    expect(screen.queryByTestId("fan-cafe-boundary")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "테스트 뒤로" }));
    expect(screen.getByTestId("fan-cafe-boundary").getAttribute("data-search")).toBe("별무리");
    expect(readUrl().searchParams.get("view")).toBe("all");
  });

  it("네이티브 summary 클릭과 Escape 닫기·초점 복귀를 지원한다", () => {
    page(); const details = disclosure("창작 활동 지원 도구");
    const summary = details.querySelector("summary"); if (!summary) throw new Error("summary 누락");
    fireEvent.click(summary); expect(details.open).toBe(true);
    const link = details.querySelector("a"); if (!link) throw new Error("링크 누락");
    link.focus(); fireEvent.keyDown(link,{key:"Escape"}); expect(details.open).toBe(false); expect(document.activeElement).toBe(summary);
    fireEvent.click(summary); expect(details.open).toBe(true);
    fireEvent.click(summary); expect(details.open).toBe(false);
  });
  it("모든 보조 이동과 네 범주를 유지하고 리뷰·타임랩스는 등록된 주소로 연결한다", () => {
    const {container} = page();
    openMore();
    const hrefs = new Set([...Array.from(container.querySelectorAll("a"), link => link.getAttribute("href")), ...screen.getAllByRole("menuitem").map(item => item.getAttribute("href"))]);
    for (const href of ["/showcase","/collaborate","/community/events","/studio/new","/community/title","/community/author","/community/pencafe","/community/cafes","/community/promote","/reviews","/community/timelapses","/community/promote/new","/showcase/promo","/cuts","/newsletter","/community/participate","/community/promote?stage=amateur","/community/promote?kind=trailer","/community?provenance=human-verified","/community?provenance=ai-assisted","/creator/membership","/team/recruiting"]) expect(hrefs.has(href),href).toBe(true);
    expect(hrefs.has("/community/reviews")).toBe(false);
    expect(hrefs.has("/community/timelapse")).toBe(false);
  });
  it("홍보 구역에서 미연결 예시 시뮬레이터 없이 실제 창작 지원 링크만 제공한다", () => {
    page("/community?view=promote");
    expect(screen.queryByTestId("community-rea-interactive-workbench")).toBeNull();
    expect(screen.getByTestId("community-rea-creator-showcase-bar")).toBeTruthy();
  });
  it("추가된 탐색·접기·리그·쇼케이스 문구가 영어 useT 경로에서도 한글 누출 없이 동작한다", () => {
    i18n.locale = "en";const {container} = page();
    expect(screen.getByRole("heading",{name:"Community"})).toBeTruthy();
    expect(screen.getByRole("link",{name:"Write"}).getAttribute("href")).toBe("/community/cafes");
    expect(screen.getByRole("group",{name:"Community spaces"}).textContent).not.toMatch(/[가-힣]/u);
    expect(disclosure("Creator support tools").open).toBe(false);
    expect(container.querySelector(".scene-head__bar")?.textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("community-promote-visual-grid").textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("community-promotion-league-strip").textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByTestId("community-rea-creator-showcase-bar").textContent).not.toMatch(/[가-힣]/u);
    openMore();
    expect(sectionItem("All sections")).toBeTruthy();
    for (const item of [...screen.getAllByRole("menuitem"), ...screen.getAllByRole("menuitemcheckbox")]) expect(item.textContent ?? "").not.toMatch(/[가-힣]/u);
  });
  it("CSS에 44px 대상·초점·reduced-motion 제한이 존재한다", () => {
    const css = readFileSync(resolve("apps/web/src/domains/community/community-page-layout.css"),"utf8");
    expect(css).toContain("min-height: 44px");expect(css).toContain(":focus-visible");expect(css).toContain("prefers-reduced-motion: reduce");
  });
  it("44px 계약을 최상위 CSS 규칙으로 파싱하고 ID·클래스 우선순위와 양 논리 축을 확인한다", () => {
    const style = document.createElement("style");
    style.textContent = readFileSync(resolve("apps/web/src/domains/community/community-page-layout.css"), "utf8");
    document.head.append(style);
    try {
      const rules = Array.from(style.sheet?.cssRules ?? []);
      const selectors = ["button", "summary", "a[href]", '[role="button"]']
        .map(target => `#main-content .community-layout ${target}`);
      const matches = rules.filter((rule): rule is CSSStyleRule => "selectorText" in rule
        && typeof rule.selectorText === "string" && rule.selectorText.includes("#main-content"));
      expect(matches).toHaveLength(1);
      const contract = matches[0];
      expect(contract.selectorText.split(",").map(selector => selector.trim())).toEqual(selectors);
      for (const selector of contract.selectorText.split(",")) {
        expect(selector.match(/#[\w-]+/g)).toEqual(["#main-content"]);
        expect(selector.match(/\.[\w-]+/g)).toEqual([".community-layout"]);
        expect(selector).not.toMatch(/:where|:is/);
      }
      expect(contract.style.getPropertyValue("min-block-size")).toBe("44px");
      expect(contract.style.getPropertyValue("min-inline-size")).toBe("44px");
      expect(contract.parentRule).toBeNull();
    } finally { style.remove(); }
  });
  it("44px scoped 선택자가 버튼·링크·summary에 적용되고 체크박스와 외부에는 적용되지 않는다", () => {
    const {container} = render(<main id="main-content"><MemoryRouter><CommunityPage /></MemoryRouter><button type="button">범위 밖</button></main>);
    const targets = 'button, summary, a[href], [role="button"]';
    const controls = container.querySelectorAll(`.community-layout :is(${targets})`);
    expect(controls.length).toBeGreaterThan(10);
    const selector = targets.split(",").map(target => `#main-content .community-layout ${target.trim()}`).join(",");
    for (const control of controls) expect(control.matches(selector)).toBe(true);
    expect(screen.getByRole("button", {name:"범위 밖"}).matches(selector)).toBe(false);
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    container.querySelector(".community-layout")?.append(checkbox);
    expect(checkbox.matches(selector)).toBe(false);
  });
});
