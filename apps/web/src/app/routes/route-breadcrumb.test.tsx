// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router-dom";

import { appRoutes } from "./groups/app-routes";
import { resolveBreadcrumbTrail } from "./route-breadcrumb";
import { AppBreadcrumb, withRouteBreadcrumb } from "../components/breadcrumb";
import { withPageBreadcrumb } from "../components/page-breadcrumb";

afterEach(cleanup);

describe("route breadcrumb trails", () => {
  it("resolves curated 2-depth trails with a home root and a current page", () => {
    const trail = resolveBreadcrumbTrail("/market/browse");
    expect(trail.map((item) => item.ko)).toEqual(["홈", "마켓", "둘러보기"]);
    expect(trail[0]).toMatchObject({ href: "/" });
    expect(trail[1]).toMatchObject({ href: "/market" });
    expect(trail.at(-1)?.href).toBeUndefined();
  });

  it("normalizes trailing slashes before lookup", () => {
    expect(resolveBreadcrumbTrail("/about/technology/guides/").map((item) => item.ko))
      .toEqual(["홈", "소개", "기술", "적용 가이드"]);
  });

  it("returns an empty trail for uncurated paths instead of guessing labels", () => {
    expect(resolveBreadcrumbTrail("/some/future/page")).toEqual([]);
  });

  it("points every curated trail href at a registered route", () => {
    const registered = new Set(appRoutes.map((route) => route.path));
    const staticPaths = appRoutes
      .map((route) => route.path)
      .filter((path) => !path.includes(":") && !path.includes("*"));
    let covered = 0;
    for (const path of staticPaths) {
      const trail = resolveBreadcrumbTrail(path);
      if (trail.length === 0) continue;
      covered += 1;
      for (const item of trail) {
        if (item.href) expect(registered.has(item.href), `${path} -> ${item.href}`).toBe(true);
      }
    }
    expect(covered).toBeGreaterThan(20);
  });
});

describe("AppBreadcrumb", () => {
  it("marks the last item as the current page and links the ancestors", () => {
    render(
      <MemoryRouter>
        <AppBreadcrumb items={resolveBreadcrumbTrail("/market/browse")} />
      </MemoryRouter>,
    );
    const nav = screen.getByRole("navigation", { name: "현재 위치" });
    expect(nav).toBeTruthy();
    expect(screen.getByRole("link", { name: "홈" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "마켓" }).getAttribute("href")).toBe("/market");
    const current = screen.getByText("둘러보기");
    expect(current.getAttribute("aria-current")).toBe("page");
  });

  it("renders nothing for an empty trail", () => {
    const { container } = render(
      <MemoryRouter>
        <AppBreadcrumb items={[]} />
      </MemoryRouter>,
    );
    expect(container.querySelector("nav")).toBeNull();
  });

  it("withRouteBreadcrumb wraps a route element without touching the page itself", () => {
    const wrapped = withRouteBreadcrumb(resolveBreadcrumbTrail("/market/browse"), <div data-page="">page</div>);
    const { container } = render(<MemoryRouter>{wrapped}</MemoryRouter>);
    expect(container.querySelector("nav")).not.toBeNull();
    expect(container.querySelector("[data-page]")).not.toBeNull();
  });

  it("loads the route breadcrumb without delaying or remounting the page", async () => {
    const content = withPageBreadcrumb("/market/browse", <main>본문</main>);
    render(<MemoryRouter>{content}</MemoryRouter>);
    const page = screen.getByRole("main");
    const navigation = await screen.findByRole("navigation", { name: "현재 위치" });
    expect(navigation.querySelector('[aria-current="page"]')?.textContent).toBe("둘러보기");
    expect(screen.getByRole("main")).toBe(page);
  });

  it("withRouteBreadcrumb passes the element through when no trail is curated", () => {
    const wrapped = withRouteBreadcrumb([], <div data-page="">page</div>);
    const { container } = render(<MemoryRouter>{wrapped}</MemoryRouter>);
    expect(container.querySelector("nav")).toBeNull();
    expect(container.querySelector("[data-page]")).not.toBeNull();
  });
});

describe("route breadcrumb trails — 2026-10-13 UX coverage expansion", () => {
  it("shows where light entertainment pages live instead of leaving them unlocated", () => {
    expect(resolveBreadcrumbTrail("/fortune/tarot").map((item) => item.ko))
      .toEqual(["홈", "운세", "타로"]);
    expect(resolveBreadcrumbTrail("/cuts/studio").map((item) => item.ko))
      .toEqual(["홈", "컷츠", "컷츠 클립 만들기"]);
  });

  it("resolves four-level trails for nested research archives", () => {
    const trail = resolveBreadcrumbTrail("/research/open-data/nasa");
    expect(trail.map((item) => item.ko))
      .toEqual(["홈", "창작 리서치", "공개 데이터 창작실", "NASA"]);
    expect(trail[2]).toMatchObject({ href: "/research/open-data" });
    expect(trail.at(-1)?.href).toBeUndefined();
  });

  it("covers the major second-depth surfaces in every product area", () => {
    const registered = new Set(appRoutes.map((route) => route.path));
    const staticPaths = appRoutes
      .map((route) => route.path)
      .filter((path) => !path.includes(":") && !path.includes("*"));
    let covered = 0;
    for (const path of staticPaths) {
      if (resolveBreadcrumbTrail(path).length > 0) covered += 1;
    }
    expect(covered).toBeGreaterThanOrEqual(115);
    expect(registered.has("/fortune")).toBe(true);
  });

  it("누락됐던 핵심 정본 경로 26종과 /my=내 공간 부모 라벨을 빠짐없이 제공한다", () => {
    const corePaths = [
      "/studio", "/create", "/production", "/community", "/research",
      "/showcase", "/reviews", "/opportunities", "/team", "/home",
      "/hub", "/sitemap", "/settings", "/notifications",
      "/studio/comic", "/studio/easy-comic", "/studio/space",
      "/studio/storyworld", "/studio/assets/characters/new",
      "/fortune", "/play", "/now", "/about", "/about/studio", "/cuts", "/events",
    ] as const;
    for (const path of corePaths) {
      const trail = resolveBreadcrumbTrail(path);
      expect(trail.length, path).toBeGreaterThanOrEqual(2);
      expect(trail[0]).toMatchObject({ ko: "홈", href: "/" });
    }
    for (const personalPath of ["/account/points", "/library", "/me", "/memberships", "/settings", "/notifications"]) {
      const trail = resolveBreadcrumbTrail(personalPath);
      expect(trail[1], personalPath).toMatchObject({ ko: "내 공간", href: "/my" });
    }
  });

  it("동적 상세 패턴 10종의 브레드크럼을 정확히 해석하고 부모 링크가 등록된 경로를 가리킨다", () => {
    const registered = new Set(appRoutes.map((route) => route.path));
    const dynamicCases = [
      ["/studio/p/proj-1/overview", ["홈", "스튜디오", "프로젝트 홈"]],
      ["/studio/p/proj-1/d/doc-1", ["홈", "스튜디오", "원고 에디터"]],
      ["/production/projects/proj-1/episodes", ["홈", "제작", "회차 관리"]],
      ["/production/projects/proj-1/episodes/ep-1", ["홈", "제작", "회차 작업실"]],
      ["/market/resource/res-1", ["홈", "마켓", "소재 상세"]],
      ["/community/post/post-1", ["홈", "커뮤니티", "게시글"]],
      ["/community/cafes/cafe-1", ["홈", "커뮤니티", "장르 카페", "카페 상세"]],
      ["/collaborate/col-1", ["홈", "구인·의뢰", "의뢰·모집 상세"]],
      ["/showcase/work/work-1", ["홈", "창작 갤러리", "작품 상세"]],
      ["/sitemap/create", ["홈", "전체 메뉴", "원고 제작"]],
      ["/events/summer-contest", ["홈", "이벤트", "이벤트 상세"]],
      ["/author/kim-artist", ["홈", "작품 찾기", "작가 디렉터리", "작가 상세"]],
    ] as const;

    for (const [path, expectedKo] of dynamicCases) {
      const trail = resolveBreadcrumbTrail(path);
      expect(trail.map((item) => item.ko), path).toEqual([...expectedKo]);
      for (const item of trail) {
        if (item.href) expect(registered.has(item.href), `${path} -> ${item.href}`).toBe(true);
      }
      expect(trail.at(-1)?.href).toBeUndefined();
    }
  });
});
