import { describe, expect, it } from "vitest";

import {
  isStudioRoutePathname as fullIsStudioRoutePathname,
  isStudioWorkspaceLocation as fullIsStudioWorkspaceLocation,
  isStudioWorkspaceRoutePathname as fullIsStudioWorkspaceRoutePathname,
  shouldPreserveStudioRouteLifecycle as fullShouldPreserveStudioRouteLifecycle,
  studioRouteStageKey as fullStudioRouteStageKey,
} from "@/domains/creator/project/workspace-route";
import {
  resolveStudioRoute,
  studioRouteOwnsDocumentTitle as fullStudioRouteOwnsDocumentTitle,
} from "@/domains/creator/studio-router/studio-route-manifest";

import {
  isStudioRoutePathname,
  isStudioWorkspaceLocation,
  isStudioWorkspaceRoutePathname,
  resolveStudioRouteStageMeta,
  shouldPreserveStudioRouteLifecycle,
  studioRouteOwnsDocumentTitle,
  studioRouteStageKey,
} from "./studio-route-predicates";

const SAMPLE_LOCATIONS: readonly (readonly [string, string])[] = [
  ["/", ""],
  ["/ranking", ""],
  ["/studio", ""],
  ["/studio", "?utm_source=campaign"],
  ["/studio", "?id=legacy-work"],
  ["/studio", "?mode=upload&id=legacy-work"],
  ["/studio", "?drawingShell=app&uiMode=focus&startTool=draw&source=pwa"],
  ["/studio", "?startTool=draw"],
  ["/studio/canvas", ""],
  ["/studio/canvas/poser", ""],
  ["/studio/poser", ""],
  ["/studio/work/work-1/canvas", ""],
  ["/studio/work/work-1/canvas", "?id=work-2"],
  ["/studio/work/work-1/canvas", "?id=work-1&id=work-1"],
  ["/studio/work/work-1/3d/dcc/model", ""],
  ["/studio/work/work-1/3d/dcc/shot", "?room=team-1"],
  ["/studio/work/work-1/3d/stage", ""],
  ["/studio/remix/source-1/animation", ""],
  ["/studio/p/project-1/d/doc-1", "?workspace=3d&tool3d=poser"],
  ["/studio/p/project-1/d/doc-1", "?workspace=invalid"],
  ["/studio/draft/draft-1", "?workspace=comic&focus=cut:1&language=ko-KR&version=v1"],
  ["/studio/publish", "?id=legacy-work"],
  ["/studio/work/work-1/publish", ""],
  ["/studio/compose/session-1", ""],
  ["/studio/work/work-1/compose/session-1", ""],
  ["/studio/tools-companion", "?session=primary-a-1234"],
  ["/studio/companion/review", "?view=review&session=primary-a-1234"],
  ["/studio/lift3d", "?subject=character"],
  ["/studio/work/work-1/storyworld", ""],
  ["/studio/projects", ""],
  ["/studio/work/work-1/versions", ""],
  ["/studio/review", ""],
  ["/studio/remix/source-1/present", ""],
  ["/studio/share", "?scope=work%3Awork-1"],
  ["/studio/join", "?invite=ts-demo"],
  ["/studio/assets", ""],
  ["/studio/work/work-1/assets", ""],
  ["/studio/generate", "?view=media&tool=image-create&id=work-a"],
  ["/studio/story-tools", "?tool=plot&id=work-a"],
  ["/studio/space", "?place=skyport"],
  ["/studio/p/project-1/space", "?place=skyport"],
  ["/studio/assets/brushes/new", "?brushTask=a"],
  ["/studio/work/work-1/brush-lab", "?brushTask=b"],
  ["/studio/avatar", ""],
  ["/studio//3d/dcc/model", ""],
];

describe("studio-route-predicates parity with full creator route modules", () => {
  it("matches workspace-route and studio-route-manifest on every sampled location", () => {
    for (const [pathname, search] of SAMPLE_LOCATIONS) {
      const loc = { pathname, search };
      expect(isStudioRoutePathname(pathname), pathname).toBe(fullIsStudioRoutePathname(pathname));
      expect(isStudioWorkspaceRoutePathname(pathname), pathname).toBe(
        fullIsStudioWorkspaceRoutePathname(pathname),
      );
      expect(isStudioWorkspaceLocation(loc), `${pathname}${search}`).toBe(
        fullIsStudioWorkspaceLocation(loc),
      );
      expect(studioRouteStageKey(loc), `${pathname}${search}`).toBe(fullStudioRouteStageKey(loc));
      expect(studioRouteOwnsDocumentTitle(loc), `${pathname}${search}`).toBe(
        fullStudioRouteOwnsDocumentTitle(loc),
      );
      const full = resolveStudioRoute(loc);
      const light = resolveStudioRouteStageMeta(loc);
      expect(light.kind, `${pathname}${search}`).toBe(full.kind);
      expect(light.lifecycleKey, `${pathname}${search}`).toBe(full.lifecycleKey);
      expect(light.ownsDocumentTitle, `${pathname}${search}`).toBe(full.ownsDocumentTitle);
      if (full.kind === "editor") {
        expect(light.workspaceSurface, `${pathname}${search}`).toBe(full.workspaceRoute.surface);
      }
    }
  });

  it("matches shouldPreserveStudioRouteLifecycle on transitions", () => {
    const pairs: readonly (readonly [readonly [string, string], readonly [string, string]])[] = [
      [["/studio/work/w1/canvas", ""], ["/studio/work/w1/bg3d", ""]],
      [["/studio/work/w1/canvas", ""], ["/studio/work/w2/canvas", ""]],
      [["/studio/generate", "?view=media&id=w1"], ["/studio/generate", "?view=tools&tool=x&id=w1"]],
      [["/studio/assets/brushes/new", "?brushTask=1"], ["/studio/assets/brushes/new", "?brushTask=2"]],
    ];
    for (const [[p1, s1], [p2, s2]] of pairs) {
      expect(shouldPreserveStudioRouteLifecycle({ pathname: p1, search: s1 }, { pathname: p2, search: s2 }))
        .toBe(fullShouldPreserveStudioRouteLifecycle({ pathname: p1, search: s1 }, { pathname: p2, search: s2 }));
    }
  });
});
