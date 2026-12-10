import { describe, expect, it } from "vitest";

import {
  STUDIO_ROUTE_MANIFEST,
  resolveStudioRoute,
  studioRouteOwnsDocumentTitle,
} from "./studio-route-manifest";

describe("Studio route manifest", () => {
  it.each(["/studio/space", "/studio/p/project-1/space"])("직접 소유하는 %s에서 장소만 바꾸면 외부 RouteStage key도 유지한다", (pathname) => {
    const first = resolveStudioRoute({ pathname, search: "?place=creator-cafe&worldEdit=1" });
    const next = resolveStudioRoute({ pathname, search: "?place=personal-atelier&worldEdit=1" });
    expect(first.lifecycleKey).toBe(`${pathname}?worldEdit=1`);
    expect(next.lifecycleKey).toBe(first.lifecycleKey);
    expect(resolveStudioRoute({ pathname, search: "?place=personal-atelier" }).lifecycleKey).not.toBe(first.lifecycleKey);
    expect(resolveStudioRoute({ pathname: "/studio/p/project-2/space", search: "?place=creator-cafe&worldEdit=1" }).lifecycleKey).not.toBe(first.lifecycleKey);
  });

  it("declares one owner for each Studio route family", () => {
    expect([...new Set(STUDIO_ROUTE_MANIFEST.map((route) => route.kind))].sort()).toEqual([
      "assets",
      "companion",
      "composition",
      "editor",
      "lift3d",
      "placeholder",
      "production",
      "publish",
      "stories",
      "storyworld",
    ]);
    expect(STUDIO_ROUTE_MANIFEST.find((route) => route.kind === "stories")).toMatchObject({
      id: "studio-stories",
      ownsDocumentTitle: true,
    });
    expect(new Set(STUDIO_ROUTE_MANIFEST.map((route) => route.id)).size).toBe(
      STUDIO_ROUTE_MANIFEST.length,
    );
  });

  it.each([
    [
      "/studio",
      "?id=work-1&room=team-a",
      "editor",
      "/studio/work/work-1/canvas?room=team-a",
      "/studio/work:work-1/editor",
    ],
    [
      "/studio",
      "?remix=source-1&room=team-a",
      "editor",
      "/studio/remix/source-1/canvas?room=team-a",
      "/studio/remix:source-1/editor",
    ],
    [
      "/studio",
      "?drawingShell=app&uiMode=focus&startTool=draw&source=pwa",
      "editor",
      "/studio/canvas?drawingShell=app&uiMode=focus&startTool=draw&source=pwa",
      "/studio/draft/editor",
    ],
    [
      "/studio",
      "?startTool=draw",
      "editor",
      "/studio/canvas?startTool=draw",
      "/studio/draft/editor",
    ],
    [
      "/studio/work/work-1/comic",
      "",
      "editor",
      "/studio/work/work-1/comic",
      "/studio/work:work-1/editor",
    ],
    [
      "/studio/work/work-1/animation",
      "",
      "editor",
      "/studio/work/work-1/animation",
      "/studio/work:work-1/editor",
    ],
    [
      "/studio/work/work-1/brushes",
      "",
      "editor",
      "/studio/work/work-1/brushes",
      "/studio/work:work-1/editor",
    ],
    [
      "/studio/work/work-1/bg3d",
      "",
      "editor",
      "/studio/work/work-1/bg3d",
      "/studio/work:work-1/editor",
    ],
    [
      "/studio/work/work-1/poser",
      "",
      "editor",
      "/studio/work/work-1/poser",
      "/studio/work:work-1/editor",
    ],
    [
      "/studio/work/work-1/character",
      "",
      "editor",
      "/studio/work/work-1/character",
      "/studio/work:work-1/editor",
    ],
    [
      "/studio/work/work-1/3d/dcc/shot",
      "",
      "editor",
      "/studio/work/work-1/3d/dcc/shot",
      "/studio/work:work-1/editor",
    ],
    [
      "/studio",
      "?mode=upload&id=work-1&titleId=title-2",
      "publish",
      "/studio/work/work-1/publish?titleId=title-2",
      "/studio/work:work-1/publish",
    ],
    [
      "/studio/upload",
      "?challengeId=challenge-1",
      "publish",
      "/studio/publish?challengeId=challenge-1",
      "/studio/draft/publish",
    ],
    [
      "/studio/publish",
      "?id=legacy-work&seriesId=series-1",
      "publish",
      "/studio/work/legacy-work/publish?seriesId=series-1",
      "/studio/work:legacy-work/publish",
    ],
    [
      "/studio/work/work-1/publish",
      "",
      "publish",
      "/studio/work/work-1/publish",
      "/studio/work:work-1/publish",
    ],
    [
      "/studio/tools-companion",
      "?view=review&session=primary-1",
      "companion",
      "/studio/companion/review?view=review&session=primary-1",
      "/studio/companion/review",
    ],
    [
      "/studio/lift3d",
      "?subject=background",
      "lift3d",
      "/studio/lift3d?subject=background",
      "/studio/lift3d",
    ],
    [
      "/studio/lift3d",
      "?subject=nope",
      "lift3d",
      "/studio/lift3d",
      "/studio/lift3d",
    ],
    [
      "/studio/storyworld",
      "",
      "storyworld",
      "/studio/storyworld",
      "/studio/draft/storyworld",
    ],
    [
      "/studio/storyworld",
      "?id=work-1&room=team-a",
      "storyworld",
      "/studio/work/work-1/storyworld?room=team-a",
      "/studio/work:work-1/storyworld",
    ],
    [
      "/studio/remix/source-1/storyworld",
      "?room=team-a",
      "storyworld",
      "/studio/remix/source-1/storyworld?room=team-a",
      "/studio/remix:source-1/storyworld",
    ],
    [
      "/studio/projects",
      "",
      "production",
      "/studio/projects",
      "/studio/projects",
    ],
    [
      "/studio/share",
      "?scope=work%3Awork-1",
      "production",
      "/studio/share?scope=work%3Awork-1",
      "/studio/work:work-1/share",
    ],
    [
      "/studio/join",
      "?invite=ts-demo",
      "production",
      "/studio/join?invite=ts-demo",
      "/studio/join",
    ],
    [
      "/studio/assets",
      "",
      "placeholder",
      "/studio/assets",
      "/studio/assets",
    ],
    [
      "/studio/work/work-1/assets",
      "",
      "assets",
      "/studio/work/work-1/assets",
      "/studio/work:work-1/assets",
    ],
    [
      "/studio/remix/source-1/assets",
      "",
      "assets",
      "/studio/remix/source-1/assets",
      "/studio/remix:source-1/assets",
    ],
    [
      "/studio/review",
      "",
      "production",
      "/studio/review",
      "/studio/review",
    ],
    [
      "/studio/versions",
      "?tab=history",
      "production",
      "/studio/versions?tab=history",
      "/studio/versions",
    ],
    [
      "/studio/share",
      "?scope=work%3Awork-1",
      "production",
      "/studio/share?scope=work%3Awork-1",
      "/studio/work:work-1/share",
    ],
    [
      "/studio/join",
      "?invite=ts-demo",
      "production",
      "/studio/join?invite=ts-demo",
      "/studio/join",
    ],
    [
      "/studio/work/work-1/present",
      "",
      "production",
      "/studio/work/work-1/present",
      "/studio/work:work-1/present",
    ],
    [
      "/studio/work/work-1/review",
      "",
      "production",
      "/studio/work/work-1/review",
      "/studio/work:work-1/review",
    ],
    [
      "/studio/remix/source-1/present",
      "",
      "production",
      "/studio/remix/source-1/present",
      "/studio/remix:source-1/present",
    ],
    [
      "/studio/work/work-1/versions",
      "?tab=history",
      "production",
      "/studio/work/work-1/versions?tab=history",
      "/studio/work:work-1/versions",
    ],
    [
      "/studio/companion/review",
      "?view=eink-redline&contrast=mono&motion=none&episode=ep-14&page=3",
      "companion",
      "/studio/companion/review?view=eink-redline&contrast=mono&motion=none&episode=ep-14&page=3",
      "/studio/companion/review",
    ],
    [
      "/studio/assets",
      "",
      "placeholder",
      "/studio/assets",
      "/studio/assets",
    ],
  ] as const)(
    "resolves %s%s to its canonical route",
    (pathname, search, kind, canonicalHref, lifecycleKey) => {
      expect(resolveStudioRoute({ pathname, search })).toMatchObject({
        canonicalHref,
        kind,
        lifecycleKey,
      });
    },
  );

  it.each([
    ["/studio", "?mode=upload&mode=upload", "invalid-mode"],
    ["/studio/3d/dcc/model", "?mode=upload", "invalid-mode"],
    ["/studio/storyworld", "?mode=upload", "invalid-mode"],
    ["/studio", "?id=work-1&remix=source-1", "identity-conflict"],
    ["/studio/remix/source-1/canvas", "?remix=source-2", "identity-conflict"],
    ["/studio/work/work-1/publish", "?id=work-2", "work-id-conflict"],
    ["/studio/companion/unknown", "", "invalid-path"],
    ["/studio/avatar", "", "invalid-path"],
    ["/studio/work/work-1/history", "", "invalid-path"],
  ] as const)("fails closed for %s%s", (pathname, search, errorCode) => {
    expect(resolveStudioRoute({ pathname, search })).toMatchObject({
      errorCode,
      kind: "invalid",
      ownsDocumentTitle: false,
    });
  });

  it("assigns title ownership to mounted Studio children only", () => {
    expect(studioRouteOwnsDocumentTitle({ pathname: "/studio/publish" })).toBe(true);
    expect(studioRouteOwnsDocumentTitle({
      pathname: "/studio/companion/navigator",
      search: "?view=navigator",
    })).toBe(true);
    expect(studioRouteOwnsDocumentTitle({ pathname: "/studio/lift3d" })).toBe(true);
    expect(studioRouteOwnsDocumentTitle({ pathname: "/studio/storyworld" })).toBe(true);
    expect(studioRouteOwnsDocumentTitle({ pathname: "/studio/projects" })).toBe(true);
    expect(studioRouteOwnsDocumentTitle({ pathname: "/studio/assets" })).toBe(false);
    // 작품 스코프 에셋은 플레이스홀더가 아니라 실제 그리드 화면이라 제목을 직접 소유한다.
    expect(studioRouteOwnsDocumentTitle({ pathname: "/studio/work/work-1/assets" })).toBe(true);
    expect(studioRouteOwnsDocumentTitle({ pathname: "/studio/remix/source-1/assets" })).toBe(true);
    expect(studioRouteOwnsDocumentTitle({ pathname: "/studio/avatar" })).toBe(false);
  });
});
