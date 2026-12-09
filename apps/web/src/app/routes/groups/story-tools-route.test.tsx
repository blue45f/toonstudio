// @vitest-environment jsdom
import { matchRoutes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { creatorRoutes } from "./creator.routes";
import { resolveRouteStageDesign } from "../route-stage-design";
import { STUDIO_DISCOVERY_ROUTE_IDS, studioRoutePath } from "@/domains/creator/studio-route-registry";

describe("집필 도구의 실제 라우트 등록", () => {
  it("직접 주소가 편집기 wildcard 대신 lazy 집필 화면을 가리킨다", () => {
    const route = matchRoutes([...creatorRoutes], "/studio/story-tools?tool=comic-script")?.at(-1)?.route;
    expect(route?.id).toBe("creator-story-tools");
    expect(route?.path).toBe(studioRoutePath("story-tools"));
    expect(route?.element).toBeTruthy();
    expect(STUDIO_DISCOVERY_ROUTE_IDS).toContain("story-tools");
    expect(resolveRouteStageDesign("/studio/story-tools")).toMatchObject({
      domain: "story",
      matchedBy: "studio-registry",
    });
  });
  it("기존 제작 세션 경로는 StudioRouter에 계속 위임한다", () => {
    expect(matchRoutes([...creatorRoutes], "/studio/compose/new")?.at(-1)?.route.id).toBe("creator-studio");
    expect(matchRoutes([...creatorRoutes], "/studio/work/work-1/compose/new")?.at(-1)?.route.id).toBe("creator-studio");
  });
});
