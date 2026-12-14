// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Compass } from "lucide-react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SiteFilterChips } from "./site-filter-chips";
import { SiteLinkCard } from "./site-link-card";
import { SiteDisclosure } from "./site-disclosure";
import { SitePageHeader } from "./site-page-header";
import { SiteStepList } from "./site-step-list";

afterEach(cleanup);

describe("public page primitives", () => {
  it("renders the shared header grammar: eyebrow, one h1, description, children and actions in order", () => {
    render(
      <SitePageHeader
        eyebrow="DISCOVER"
        icon={Compass}
        title="작품 탐색"
        titleId="discover-title"
        description="한 줄 설명"
        actions={<button type="button">주요 행동</button>}
        aside={<p>보조 영역</p>}
        asideClassName="hidden lg:block"
      >
        <input aria-label="검색" />
      </SitePageHeader>,
    );

    const heading = screen.getByRole("heading", { level: 1, name: "작품 탐색" });
    expect(heading.id).toBe("discover-title");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const search = screen.getByRole("textbox", { name: "검색" });
    const action = screen.getByRole("button", { name: "주요 행동" });
    expect(heading.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(search.compareDocumentPosition(action) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("보조 영역").parentElement?.className).toContain("hidden lg:block");
    // 기본 면은 평면(카드 머리는 소개 화면이 명시할 때만).
    expect(document.querySelector("[data-site-page-header]")?.getAttribute("data-site-page-header")).toBe("plain");
    expect(document.querySelector("[data-site-page-header]")?.getAttribute("data-site-page-header-size")).toBe("default");
  });

  it("기본 작업 헤더는 검색·행동·보조 조작부를 접지 않고 중립 표면으로 표시한다", () => {
    const { container } = render(
      <SitePageHeader
        eyebrow="LIBRARY"
        title="내 서재"
        actions={<button type="button">작품 추가</button>}
        aside={<button type="button">정렬 바꾸기</button>}
      >
        <input aria-label="서재 검색" />
      </SitePageHeader>,
    );
    const header = container.querySelector("header");
    // 기본 면은 배경 없는 평면 — 아래 구분선만 두어 본문 카드와 "카드 안의 카드"가 되지 않는다.
    expect(header?.className).toContain("border-b border-line");
    expect(header?.className).not.toContain("bg-panel");
    expect(header?.className).not.toContain("bg-gradient");
    expect(header?.querySelector("details")).toBeNull();
    expect(screen.getByRole("textbox", { name: "서재 검색" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "작품 추가" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "정렬 바꾸기" }).parentElement?.className).not.toContain("hidden");
  });

  it("uses a plain divider surface for workspace pages", () => {
    render(<SitePageHeader surface="plain" eyebrow="SETTINGS" title="설정" />);
    expect(document.querySelector("[data-site-page-header]")?.getAttribute("data-site-page-header")).toBe("plain");
    expect(screen.queryByText("한 줄 설명")).toBeNull();
  });

  it("shows the assigned header art as decoration when no aside is given", () => {
    const { container } = render(
      <SitePageHeader eyebrow="NEWS" title="소식" art="canvas-noir" />,
    );
    const art = container.querySelector<HTMLImageElement>("[data-site-page-header-art]");
    expect(art?.getAttribute("data-site-page-header-art")).toBe("canvas-noir");
    expect(art?.getAttribute("src")).toBe("/brand/illustrated-20260928/canvas-noir.webp");
    // 장식 아트는 작품·실제 화면으로 읽히지 않는다 (D-1 마스트헤드와 같은 계약).
    expect(art?.alt).toBe("");
    expect(art?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    expect(art?.parentElement?.className).not.toContain("hidden");
    expect(art?.className).toContain("w-20");
    expect(art?.className).toContain("lg:w-36");
    fireEvent.error(art as HTMLImageElement);
    expect(container.querySelector("[data-site-page-header-art]")).toBeNull();
  });

  it("prefers an explicit aside over header art", () => {
    const { container } = render(
      <SitePageHeader eyebrow="RANKING" title="랭킹" art="hero" aside={<p>보조 영역</p>} />,
    );
    expect(screen.getByText("보조 영역")).toBeTruthy();
    expect(container.querySelector("[data-site-page-header-art]")).toBeNull();
  });

  it("promotes the assigned art to a scrim banner only when the banner placement is requested", () => {
    const { container } = render(
      <SitePageHeader
        eyebrow="DISCOVER"
        title="작품 탐색"
        description="배너 위 설명"
        art="hero"
        artPlacement="banner"
      />,
    );
    const header = container.querySelector("[data-site-page-header]");
    expect(header?.getAttribute("data-site-page-header-variant")).toBe("banner");
    expect(header?.getAttribute("data-site-page-header-size")).toBe("default");
    expect(header?.lastElementChild?.className).toContain("min-h-0");
    // 아트는 측면 장식이 아니라 헤더 전면을 덮는 배경으로 그려진다.
    const art = container.querySelector<HTMLImageElement>("[data-site-page-header-art]");
    expect(art?.getAttribute("data-site-page-header-art")).toBe("hero");
    expect(art?.className).toContain("absolute");
    expect(art?.alt).toBe("");
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    // 제목·설명은 스크림 위 밝은 글자로 얹힌다.
    expect(screen.getByRole("heading", { level: 1, name: "작품 탐색" }).className).toContain("text-on-scrim");
    expect(screen.getByText("배너 위 설명").className).toContain("text-on-scrim/80");
  });

  it("명시적인 hero는 큰 배너와 아트 표현을 유지한다", () => {
    const { container } = render(
      <SitePageHeader size="hero" eyebrow="MARKET" title="소재 마켓" art="hero" artPlacement="banner" />,
    );
    const header = container.querySelector("header");
    expect(header?.getAttribute("data-site-page-header-size")).toBe("hero");
    expect(header?.getAttribute("data-site-page-header-variant")).toBe("banner");
    expect(header?.lastElementChild?.className).toContain("min-h-72 sm:min-h-80");
    expect(container.querySelector("[data-site-page-header-art]")).not.toBeNull();
  });

  it("uses an external art source for the banner when artSrc is given", () => {
    const { container } = render(
      <SitePageHeader
        eyebrow="COMMUNITY"
        title="커뮤니티"
        art="community"
        artSrc="/brand/workflow-20260928/community-960.webp"
        artSrcSet="/brand/workflow-20260928/community-320.webp 320w, /brand/workflow-20260928/community-960.webp 960w"
        artPlacement="banner"
        artCaption="브랜드 콘셉트 아트"
      />,
    );
    const header = container.querySelector("[data-site-page-header]");
    expect(header?.getAttribute("data-site-page-header-variant")).toBe("banner");
    // 풀 경로가 아니라 페이지가 지정한 외부 소스를 그대로 쓴다 (라벨은 art 키 유지).
    const art = container.querySelector<HTMLImageElement>("[data-site-page-header-art]");
    expect(art?.getAttribute("data-site-page-header-art")).toBe("community");
    expect(art?.getAttribute("src")).toBe("/brand/workflow-20260928/community-960.webp");
    expect(art?.getAttribute("srcset")).toContain("community-320.webp 320w");
    // 캡션은 배너 우상단 칩으로 얹힌다.
    expect(screen.getByText("브랜드 콘셉트 아트")).toBeTruthy();
  });

  it("keeps the aside layout even in banner placement when an aside is given", () => {
    const { container } = render(
      <SitePageHeader
        eyebrow="DISCOVER"
        title="작품 탐색"
        art="hero"
        artPlacement="banner"
        aside={<p>스포트라이트</p>}
      />,
    );
    expect(screen.getByText("스포트라이트")).toBeTruthy();
    const header = container.querySelector("[data-site-page-header]");
    expect(header?.getAttribute("data-site-page-header-variant")).toBeNull();
    expect(container.querySelector("[data-site-page-header-art]")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).className).not.toContain("text-on-scrim");
  });

  it("falls back to the plain panel when banner placement has no art to show", () => {
    const { container } = render(
      <SitePageHeader eyebrow="NEWS" title="소식" artPlacement="banner" />,
    );
    const header = container.querySelector("[data-site-page-header]");
    expect(header?.getAttribute("data-site-page-header-variant")).toBeNull();
    expect(header?.getAttribute("data-site-page-header")).toBe("plain");
    expect(header?.className).toContain("border-b border-line");
  });

  it("keeps the title readable on the scrim fallback when the banner art fails to load", () => {
    const { container } = render(
      <SitePageHeader eyebrow="NEWS" title="소식" art="canvas-noir" artPlacement="banner" />,
    );
    const art = container.querySelector<HTMLImageElement>("[data-site-page-header-art]");
    expect(art).not.toBeNull();
    fireEvent.error(art as HTMLImageElement);
    // 실패한 이미지만 걷어 내고 스크림 면(bg-scrim)+스크림 층(--art-scrim)은 남는다.
    expect(container.querySelector(".bg-scrim")).not.toBeNull();
    expect(container.querySelector("[data-site-page-header-art]")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "소식" }).className).toContain("text-on-scrim");
    const header = container.querySelector("[data-site-page-header]");
    expect(header?.getAttribute("data-site-page-header-variant")).toBe("banner");
  });

  it("makes the whole destination card one keyboard-reachable link with its title and description", () => {
    render(
      <MemoryRouter>
        <SiteLinkCard href="/explore" icon={Compass} title="조건으로 탐색" description="장르·태그로 좁히기" cta="열기" />
        <SiteLinkCard layout="compact" href="/ranking" icon={Compass} title="통합 랭킹" description="여러 신호로 비교" />
      </MemoryRouter>,
    );

    const card = screen.getByRole("link", { name: /조건으로 탐색.*장르·태그로 좁히기.*열기/ });
    expect(card.getAttribute("href")).toBe("/explore");
    expect(card.getAttribute("data-site-link-card")).toBe("default");
    const compact = screen.getByRole("link", { name: /통합 랭킹/ });
    expect(compact.getAttribute("data-site-link-card")).toBe("compact");
    expect(compact.textContent).not.toContain("열기");
  });

  it("passes click, hover, focus, touch and aria props through to the card link for cards that act on press", () => {
    const onClick = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    const onMouseEnter = vi.fn();
    const onFocus = vi.fn();
    const onTouchStart = vi.fn();
    render(
      <MemoryRouter>
        <p id="card-note">저장하지 못했어요</p>
        <SiteLinkCard
          href="/create"
          prefetch={false}
          icon={Compass}
          title="바로 그리기"
          description="새 원고 열기"
          cta="여는 중…"
          aria-busy
          aria-describedby="card-note"
          onClick={onClick}
          onMouseEnter={onMouseEnter}
          onFocus={onFocus}
          onTouchStart={onTouchStart}
        />
      </MemoryRouter>,
    );
    const card = screen.getByRole("link", { name: /바로 그리기/ });
    expect(card.getAttribute("href")).toBe("/create");
    expect(card.getAttribute("data-site-link-card")).toBe("default");
    expect(card.getAttribute("aria-busy")).toBe("true");
    expect(card.getAttribute("aria-describedby")).toBe("card-note");
    expect(card.hasAttribute("prefetch")).toBe(false);
    fireEvent.mouseEnter(card);
    fireEvent.focus(card);
    fireEvent.touchStart(card);
    fireEvent.click(card);
    expect(onMouseEnter).toHaveBeenCalledTimes(1);
    expect(onFocus).toHaveBeenCalledTimes(1);
    expect(onTouchStart).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("keeps a tile card's description for screen readers while showing only icon and name on phones", () => {
    render(
      <MemoryRouter>
        <SiteLinkCard layout="tile" href="/studio/manual" icon={Compass} title="Studio 사용법" description="캔버스·레이어·브러시를 찾아봅니다." cta="관련 화면 열기" />
      </MemoryRouter>,
    );
    const tile = screen.getByRole("link", { name: /Studio 사용법.*캔버스·레이어·브러시/ });
    expect(tile.getAttribute("data-site-link-card")).toBe("tile");
    // 설명은 휴대폰에서는 시각적으로 숨기되(sr-only) sm 이상에서 보인다.
    expect(screen.getByText("캔버스·레이어·브러시를 찾아봅니다.").className).toContain("sr-only");
    expect(screen.getByText("캔버스·레이어·브러시를 찾아봅니다.").className).toContain("sm:not-sr-only");
  });

  it("shows every filter choice with its count and reports the pressed one without relying on color", () => {
    const picked: string[] = [];
    render(
      <SiteFilterChips
        label="카테고리"
        value="event"
        onChange={(next) => picked.push(next)}
        chips={[
          { id: "all", label: "전체", count: 20 },
          { id: "event", label: "공모전", count: 6 },
          { id: "novel", label: "웹소설", count: 0 },
        ]}
      />,
    );
    const group = screen.getByRole("group", { name: "카테고리" });
    expect(group.querySelectorAll("button")).toHaveLength(3);
    const event = screen.getByRole("button", { name: /공모전/ });
    expect(event.getAttribute("aria-pressed")).toBe("true");
    expect(event.querySelector("svg")).not.toBeNull();
    expect(screen.getByRole("button", { name: /웹소설/ }).textContent).toContain("0");
    expect(screen.getByRole("button", { name: /전체/ }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: /전체/ }));
    expect(picked).toEqual(["all"]);
  });

  it("folds secondary guidance behind a one-line disclosure and lists numbered steps in order", () => {
    render(
      <SiteDisclosure title="처음이라면 30초 안내" summary="한 줄 요약">
        <SiteStepList steps={["검색한다", "조건으로 좁힌다", "결과를 비교한다"]} />
      </SiteDisclosure>,
    );
    const details = document.querySelector("details[data-site-disclosure]") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(screen.getByText("한 줄 요약")).toBeTruthy();
    const steps = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(steps).toEqual(["1검색한다", "2조건으로 좁힌다", "3결과를 비교한다"]);
    expect(screen.getByRole("list").tagName).toBe("OL");
  });
});
