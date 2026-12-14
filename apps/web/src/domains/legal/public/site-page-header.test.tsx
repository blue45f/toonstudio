// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SitePageHeader } from "./site-page-header";

afterEach(cleanup);

describe("목적 그림을 쓰는 공통 머리말", () => {
  it("목적 그림은 작게 분리하고 제목·행동 이름은 실제 텍스트로 제공한다", () => {
    const view = render(<SitePageHeader eyebrow="DISCOVER" title="작품 찾기" art="workflow:community" artPlacement="banner"
      actions={<button type="button">검색</button>} />);
    expect(screen.getByRole("heading", { level: 1, name: "작품 찾기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "검색" })).toBeTruthy();
    expect(view.container.querySelector('[data-visual-purpose="community"]')).not.toBeNull();
    expect(view.container.querySelector('[data-site-page-header-variant="banner"]')).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("실제 작품이나 페이지 고유 aside가 있으면 장식 그림보다 먼저 보여 준다", () => {
    const view = render(<SitePageHeader eyebrow="MY WORK" title="내 작품" art="workflow:create"
      aside={<img src="/my-cover.webp" alt="내가 만든 표지" />} />);
    expect(screen.getByRole("img", { name: "내가 만든 표지" })).toBeTruthy();
    expect(view.container.querySelector("[data-visual-purpose]")).toBeNull();
  });

  it("컴팩트 일러스트 아트는 모바일에서도 숨기지 않고 컴팩트 썸네일 그리드로 안전하게 보여 준다", () => {
    const view = render(<SitePageHeader eyebrow="COMPARE" title="비교" art="canvas-noir" />);
    const art = view.container.querySelector<HTMLImageElement>('[data-site-page-header-art="canvas-noir"]');
    expect(art).not.toBeNull();
    expect(art?.parentElement?.className).not.toContain("hidden");
    expect(art?.className).toContain("h-16");
    expect(art?.className).toContain("w-20");
    expect(art?.parentElement?.parentElement?.className).toContain("grid-cols-[minmax(0,1fr)_5rem]");
  });

  it("에디토리얼 배너 opt-in에서 artSrc가 주어지면 workflow 키여도 배너로 승격한다", () => {
    const view = render(
      <SitePageHeader
        eyebrow="FEATURES"
        title="기능 소개"
        art="workflow:plan"
        artSrc="/brand/illustrated-20260928/hero.webp"
        artPlacement="banner"
      />,
    );
    expect(view.container.querySelector('[data-site-page-header-variant="banner"]')).not.toBeNull();
    expect(view.container.querySelector<HTMLImageElement>('[data-site-page-header-art="workflow:plan"]')?.getAttribute("src"))
      .toBe("/brand/illustrated-20260928/hero.webp");
  });
});

describe("허브 머리의 한 꼴", () => {
  it("머리말은 선택 항목이라 넘기지 않으면 그리지 않고, 기본 면은 카드가 아닌 평면이다", () => {
    const view = render(<SitePageHeader title="작품 찾기" description="장르와 조건으로 고른다." />);
    const header = view.container.querySelector("header");
    expect(header?.getAttribute("data-site-page-header")).toBe("plain");
    expect(header?.className).not.toContain("bg-panel");
    expect(view.container.querySelector(".eyebrow")).toBeNull();
    const heading = screen.getByRole("heading", { level: 1, name: "작품 찾기" });
    expect(heading.className).toContain("text-[length:var(--site-task-heading-size)]");
    expect(heading.className).not.toMatch(/\bmt-/u);
  });

  it("머리말을 넘기면 강조색이 아니라 보조 글자색(fg-2)으로 그린다 — 큰 제목에서도", () => {
    for (const size of ["default", "hero"] as const) {
      const view = render(<SitePageHeader size={size} eyebrow="도움말" title="막힌 곳 찾기" />);
      const eyebrow = view.container.querySelector(".eyebrow");
      expect(eyebrow?.className).toContain("text-fg-2");
      expect(eyebrow?.className).not.toContain("text-accent");
      cleanup();
    }
  });

  it("소개 화면이 고른 카드 머리는 면 반경(rounded-lg)·불투명 면이고 정적 그림자를 두지 않는다", () => {
    const view = render(<SitePageHeader surface="panel" size="hero" title="요금제" />);
    const header = view.container.querySelector("header");
    expect(header?.getAttribute("data-site-page-header")).toBe("panel");
    const classes = header?.className.split(" ") ?? [];
    expect(classes).toContain("rounded-lg");
    expect(classes).toContain("bg-panel");
    expect(classes.some((name) => name.startsWith("shadow"))).toBe(false);
    expect(classes).not.toContain("rounded-3xl");
  });
});
