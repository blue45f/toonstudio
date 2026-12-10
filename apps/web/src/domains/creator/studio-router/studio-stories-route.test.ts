import { describe, expect, it } from "vitest";
import { resolveStudioRoute, studioRouteOwnsDocumentTitle } from "./studio-route-manifest";

describe("스토리 문서 전용 경로", () => {
  it.each([
    ["/studio/stories", "", "/studio/stories", null, null],
    ["/studio/stories/", "?id=work-1", "/studio/work/work-1/stories", "work-1", null],
    ["/studio/work/work-1/stories", "", "/studio/work/work-1/stories", "work-1", null],
    ["/studio/remix/source-1/stories", "?room=team-a", "/studio/remix/source-1/stories?room=team-a", null, "source-1"],
  ])("%s에서 문서와 정식 주소를 유지한다", (pathname, search, canonicalHref, workId, remixSourceWorkId) => {
    expect(resolveStudioRoute({ pathname, search: search ?? "" })).toMatchObject({ kind: "stories", canonicalHref, workId, remixSourceWorkId });
  });
  it.each([
    ["/studio/stories", "?mode=upload"], ["/studio/stories", "?id=a&remix=b"],
    ["/studio/work/a/stories", "?id=b"], ["/studio/remix/%00/stories", ""],
    ["/studio/work/../stories", ""], ["/studio/stories/extra", ""],
  ])("충돌하거나 잘못된 정체성을 거절한다: %s%s", (pathname, search) => {
    expect(resolveStudioRoute({ pathname, search }).kind).toBe("invalid");
  });
  it("계정 밖의 route identity와 편집 표면을 혼동하지 않는다", () => {
    const story = resolveStudioRoute({ pathname: "/studio/work/a/stories" });
    const world = resolveStudioRoute({ pathname: "/studio/work/a/storyworld" });
    const remake = resolveStudioRoute({ pathname: "/studio/remix/a/stories" });
    expect(story.lifecycleKey).not.toBe(world.lifecycleKey);
    expect(story.lifecycleKey).not.toBe(remake.lifecycleKey);
    expect(studioRouteOwnsDocumentTitle({ pathname: "/studio/stories" })).toBe(true);
  });

  it.each(["stories", "storyworld"] as const)("%s의 정식 경로와 이전 query 경로에서 불투명한 문서 ID를 보존한다", (surface) => {
    for (const scope of ["work", "remix"] as const) {
      for (const identity of ["/", "part/one", "%2F", "작품 1", "stories", "storyworld"]) {
        const canonicalPathname = `/studio/${scope}/${encodeURIComponent(identity)}/${surface}`;
        const direct = resolveStudioRoute({ pathname: `${canonicalPathname}/`, search: "?room=team-a" });
        expect(direct).toMatchObject({
          kind: surface,
          canonicalPathname,
          canonicalHref: `${canonicalPathname}?room=team-a`,
          workId: scope === "work" ? identity : null,
          remixSourceWorkId: scope === "remix" ? identity : null,
          lifecycleKey: `/studio/${scope}:${encodeURIComponent(identity)}/${surface}`,
        });
        const search = new URLSearchParams({ [scope === "work" ? "id" : "remix"]: identity, room: "team-a" });
        expect(resolveStudioRoute({ pathname: `/studio/${surface}`, search })).toEqual(direct);
      }
    }
  });

  it.each(["stories", "storyworld"] as const)("%s라는 작품 ID만 있는 주소를 스토리 표면으로 오인하지 않는다", (identity) => {
    for (const scope of ["work", "remix"] as const) {
      expect(resolveStudioRoute({ pathname: `/studio/${scope}/${identity}` })).toMatchObject({
        kind: "editor",
        canonicalPathname: `/studio/${scope}/${identity}/canvas`,
        workspaceRoute: {
          workId: scope === "work" ? identity : null,
          remixSourceWorkId: scope === "remix" ? identity : null,
        },
      });
    }
  });
});
