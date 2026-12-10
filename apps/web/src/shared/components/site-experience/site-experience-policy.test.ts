import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { matchRoutes } from "react-router-dom";
import { describe, expect, it } from "vitest";

import {
  KNOWN_ROUTE_ROOTS,
  isKnownRouteRoot,
  supportsRoutePurposeScene,
  supportsSiteExperience,
} from "./site-experience-policy";

import { appRoutes } from "@/app/routes/groups/app-routes";

const ROUTE_GROUPS_DIR = resolve(__dirname, "../../../app/routes/groups");

/** 라우터 정의(`path: "..."`, `route("id", "/...")`)에서 경로의 첫 마디를 모은다. */
function routerRoots(): Set<string> {
  const roots = new Set<string>();
  for (const file of readdirSync(ROUTE_GROUPS_DIR)) {
    if (!/\.tsx?$/u.test(file) || /\.test\./u.test(file)) continue;
    const source = readFileSync(resolve(ROUTE_GROUPS_DIR, file), "utf8");
    const paths = [
      ...[...source.matchAll(/\bpath:\s*"([^"]+)"/gu)].map((m) => m[1] ?? ""),
      ...[...source.matchAll(/\broute\(\s*"[^"]+",\s*"([^"]+)"/gu)].map((m) => m[1] ?? ""),
    ];
    for (const path of paths) {
      const root = path.replace(/^\//u, "").split("/", 1)[0]?.toLowerCase() ?? "";
      if (/^[a-z0-9][a-z0-9-]*$/u.test(root)) roots.add(root);
    }
  }
  return roots;
}

describe("site experience policy", () => {
  it("keeps promotional visual chrome off operational creator routes", () => {
    for (const pathname of [
      "/production",
      "/production/projects/demo/overview",
      "/studio",
      "/studio/new",
      "/admin/overview",
    ]) {
      expect(supportsSiteExperience(pathname), pathname).toBe(false);
    }
  });

  it("keeps the public discovery experience available on editorial routes", () => {
    for (const pathname of ["/discover", "/ranking", "/research", "/learn"]) {
      expect(supportsSiteExperience(pathname), pathname).toBe(true);
    }
  });

  it.each(["/auth/login", "/auth/signup", "/auth/reset-password/"])("계정 작업 %s에는 탐색용 안내와 효과를 붙이지 않는다", (pathname) => {
    expect(supportsSiteExperience(pathname)).toBe(false);
    expect(supportsRoutePurposeScene(pathname)).toBe(false);
  });

  it.each([
    ["/ai", "legacy-ai"],
    ["/login", "legacy-login"],
    ["/signup", "legacy-signup"],
  ])("이전 주소 %s는 정상 라우트이지만 리다이렉트에 공통 안내를 띄우지 않는다", (pathname, routeId) => {
    expect(matchRoutes(appRoutes, pathname)?.at(-1)?.route.id).toBe(routeId);
    expect(isKnownRouteRoot(pathname)).toBe(true);
    expect(supportsSiteExperience(pathname)).toBe(false);
    expect(supportsRoutePurposeScene(pathname)).toBe(false);
  });

  it("does not inject a generic route-purpose scene into production operations", () => {
    expect(supportsRoutePurposeScene("/production")).toBe(false);
    expect(supportsRoutePurposeScene("/production/projects/demo/review")).toBe(false);
  });

  it.each([
    "/discover", "/market", "/market/browse", "/learn", "/learn/paths/first-episode",
    "/community", "/community/events", "/collaborate/positions", "/about/technology/playbook",
    "/help", "/research/fonts", "/title/example", "/showcase/series/example",
  ])("공개 페이지 %s의 고유 표제 위에 공통 소개 카드를 쌓지 않는다", (pathname) => {
    expect(supportsSiteExperience(pathname)).toBe(true);
    expect(supportsRoutePurposeScene(pathname)).toBe(false);
    expect(supportsRoutePurposeScene(`${pathname}/`)).toBe(false);
  });
});

describe("studio-first destination ownership", () => {
  it.each(["/", "/home", "/studio", "/studio/", "/team", "/hub"])("does not prepend another promotional header to %s", (pathname) => {
    expect(supportsRoutePurposeScene(pathname)).toBe(false);
  });
  it("keeps document tasks concise and the actual live space immersive", () => {
    expect(supportsRoutePurposeScene("/studio/new")).toBe(false);
    expect(supportsRoutePurposeScene("/studio/p/work/overview")).toBe(false);
    expect(supportsRoutePurposeScene("/studio/p/work/space")).toBe(false);
  });
});


it.each(["/title/example/read/1", "/title/example/read/128/"])("리더 %s에 전역 안내를 끼워 넣지 않는다", (pathname) => {
  expect(supportsSiteExperience(pathname)).toBe(false);
  expect(supportsRoutePurposeScene(pathname)).toBe(false);
});

describe("라우터에 없는 경로(404)", () => {
  it.each(["/this-route-does-not-exist", "/zzz/deeper", "/STAGE-01"])("%s에는 여정 안내 띠를 붙이지 않는다", (pathname) => {
    expect(isKnownRouteRoot(pathname)).toBe(false);
    expect(supportsRoutePurposeScene(pathname)).toBe(false);
  });

  it("라우터에 있는 개인 화면은 그대로 여정 안내를 받는다", () => {
    for (const pathname of ["/settings/ai", "/notifications", "/me"]) {
      expect(isKnownRouteRoot(pathname), pathname).toBe(true);
      expect(supportsRoutePurposeScene(pathname), pathname).toBe(true);
    }
  });

  it.each(["/library", "/play"])("자체 작업 머리가 있는 캠퍼스 화면 %s에 공통 여정 안내를 덧붙이지 않는다", (pathname) => {
    const notFound = matchRoutes(appRoutes, pathname)?.at(-1)?.route.id === "not-found";
    expect(notFound).toBe(false);
    expect(isKnownRouteRoot(pathname)).toBe(true);
    expect(supportsRoutePurposeScene(pathname, { notFound })).toBe(false);
  });

  // 첫 마디는 라우터에 있지만 하위 경로가 없는 깊은 404. 라우터 일치 결과(notFound)로만 가려낼 수 있다.
  it.each(["/library/does-not-exist", "/settings/nope", "/notifications/zzz/deeper"])("깊은 404 %s는 라우터가 not-found로 그리고, 그 결과를 받으면 여정 띠를 끈다", (pathname) => {
    expect(matchRoutes(appRoutes, pathname)?.at(-1)?.route.id).toBe("not-found");
    expect(supportsRoutePurposeScene(pathname, { notFound: true })).toBe(false);
  });

  it("라우터가 실제 화면으로 그린 경로는 notFound가 아니고 여정 안내를 그대로 받는다", () => {
    for (const pathname of ["/settings/ai", "/notifications"]) {
      const notFound = matchRoutes(appRoutes, pathname)?.at(-1)?.route.id === "not-found";
      expect(notFound, pathname).toBe(false);
      expect(supportsRoutePurposeScene(pathname, { notFound }), pathname).toBe(true);
    }
  });

  it("알려진 첫 마디 목록이 라우터 정의와 양방향으로 맞는다", () => {
    const fromRouter = routerRoots();
    expect(fromRouter.size).toBeGreaterThan(50);
    expect([...fromRouter].filter((root) => !KNOWN_ROUTE_ROOTS.has(root)).sort(), "라우터에 새로 생긴 첫 마디").toEqual([]);
    expect([...KNOWN_ROUTE_ROOTS].filter((root) => !fromRouter.has(root)).sort(), "라우터에서 사라진 첫 마디").toEqual([]);
  });
});
