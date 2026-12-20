// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PublicSiteAtelierJourney, PublicSiteNextSteps } from "./public-site-next-steps";
import { isPublicCreativeRoute } from "./site-public-routes";
import { workflowVisualForPath } from "./site-experience/workflow-route-art";

vi.mock("@/shared/lib/i18n", () => ({ useI18n: (selector: (state: { lang: string }) => string) => selector({ lang: "ko" }) }));
afterEach(cleanup);

describe("public site experience boundaries", () => {
  it.each(["/", "/studio", "/studio/assets", "/settings", "/my", "/admin", "/privacy", "/market/manage", "/sitemap", "/sitemap/all", "/sitemap/create"])("does not add promotional next steps on %s", (pathname) => {
    const { container } = render(<MemoryRouter><PublicSiteNextSteps pathname={pathname} /></MemoryRouter>);
    expect(container.children.length).toBe(0);
  });

  it.each(["/terms", "/privacy", "/copyright", "/privacy/"])("공개 정책 %s에는 장식 장면과 다음 작업 홍보를 추가하지 않는다", (pathname) => {
    expect(isPublicCreativeRoute(pathname)).toBe(true);
    const { container } = render(<MemoryRouter><PublicSiteAtelierJourney pathname={pathname} /><PublicSiteNextSteps pathname={pathname} /></MemoryRouter>);
    expect(container.children.length).toBe(0);
  });

  it.each(["/references", "/story-lab", "/about/crawler", "/research/assets"])("connects the public page %s", (pathname) => {
    expect(isPublicCreativeRoute(pathname)).toBe(true);
  });

  it.each(["/learn", "/learn/lessons/color-layers"])("%s 아래에는 다음 작업 글자 링크 셋만 펼쳐 둔다", (pathname) => {
    const { container } = render(<MemoryRouter><PublicSiteAtelierJourney pathname={pathname} /></MemoryRouter>);
    const nav = screen.getByRole("navigation", { name: "다음 작업" });
    expect(container.firstElementChild).toBe(nav);
    expect(Array.from(nav.querySelectorAll("a")).map((link) => link.getAttribute("href"))).toEqual(["/market/browse", "/story-lab", "/showcase"]);
    expect(Array.from(nav.querySelectorAll("a")).map((link) => link.textContent)).toEqual(["소재 고르기", "이야기 정리하기", "창작 쇼케이스"]);
    for (const link of nav.querySelectorAll("a")) {
      expect(link.getAttribute("href")?.startsWith("/studio")).toBe(false);
      expect(link.className).toContain("min-h-11");
    }
    // 접기·그림·영어 머리표·체험 데모를 다시 쌓지 않는다.
    expect(container.querySelector("details, img, video")).toBeNull();
    expect(container.textContent).not.toMatch(/[A-Z]{4,}|다음 챕터/u);
    expect(container.querySelector('[data-testid="atelier-workbench"]')).toBeNull();
  });

  it.each(["/explore", "/calendar", "/ranking", "/discover", "/search"])("작품을 읽고 고르는 %s에는 창작 쪽 다음 작업을 붙이지 않는다", (pathname) => {
    const { container } = render(<MemoryRouter><PublicSiteAtelierJourney pathname={pathname} /></MemoryRouter>);
    expect(container.children.length).toBe(0);
  });

  it("갤러리와 홍보 영상 제작의 그림 목적을 구별한다", () => {
    expect(workflowVisualForPath("/showcase")).toBe("community");
    expect(workflowVisualForPath("/showcase/works/demo")).toBe("community");
    expect(workflowVisualForPath("/showcase/promo")).toBe("publish");
  });
});
