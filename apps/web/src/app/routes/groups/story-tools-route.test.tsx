// @vitest-environment jsdom
import "@/domains/creator/planning/__tests__/planning-device-database";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { matchRoutes, MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { StudioStoryToolsPage } from "@/domains/creator/story-tools/StudioStoryToolsPage";
import { resolveStudioRoute } from "@/domains/creator/studio-router/studio-route-manifest";
import { shouldPreserveStudioRouteLifecycle, studioRouteStageKey } from "@/domains/creator/project/workspace-route";
import { useApp } from "@/shared/lib/store";
import { RouteStage } from "../route-stage";
import { creatorRoutes } from "./creator.routes";
import { resolveRouteStageDesign } from "../route-stage-design";
import { STUDIO_DISCOVERY_ROUTE_IDS, studioRoutePath } from "@/domains/creator/workspace/route-registry";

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

function WritingRoute() {
  const { pathname, search } = useLocation();
  return <>
    <output data-testid="writing-url">{pathname}{search}</output>
    <RouteStage pathname={pathname} search={search} accessibleTitle="집필 도구">
      <StudioStoryToolsPage />
    </RouteStage>
  </>;
}

it("도구 전환과 복귀에서 언어·초안을 유지하고 인증 세대가 바뀌면 입력을 격리한다", async () => {
  const { userId, authGeneration, sessionToken } = useApp.getState();
  const value = (label: RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;
  const change = (label: RegExp, text: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: text } });
  const manuscript = "새벽 시장에서 주운 편지.\n첫 문장을 읽었다.";
  try {
    render(<MemoryRouter initialEntries={["/studio/story-tools?view=automation"]}><WritingRoute /></MemoryRouter>);
    const stage = document.querySelector("[data-route-stage-key]");
    expect(stage).toBeTruthy();
    change(/주제나 시작점/, manuscript);
    change(/^출력 언어/, "ja");
    change(/^작업 분류/, "places-locations");
    change(/^도구 검색/, "Fantasy location");
    change(/^집필 프리셋/, "fantasy-location");
    await waitFor(() => expect(screen.getByTestId("writing-url").textContent).toContain("view=automation&tool=fantasy-location"));
    expect(value(/^출력 언어/)).toBe("ja");
    expect(document.querySelector("[data-route-stage-key]")).toBe(stage);
    expect(value(/^도구 검색/)).toBe("Fantasy location");
    expect(value(/^작업 분류/)).toBe("places-locations");
    change(/^도구 검색/, "");
    change(/^작업 분류/, "all");
    change(/^집필 프리셋/, "story-idea");
    await waitFor(() => expect(value(/주제나 시작점/)).toBe(manuscript));
    expect(value(/^출력 언어/)).toBe("ja");
    act(() => useApp.setState({ userId: "writer-next", authGeneration: authGeneration + 1, sessionToken: null }));
    expect(value(/주제나 시작점/)).toBe("");
    expect(value(/^출력 언어/)).toBe("ko");
  } finally {
    cleanup();
    useApp.setState({ userId, authGeneration, sessionToken });
  }
});

it.each(["/studio/story-tools", "/studio/story-tools/"])("%s에서 tool만 작업실 식별자에서 제외한다", pathname => {
  const search = new URLSearchParams("view=manual&draftId=one&tool=comic-script");
  const from = { pathname, search };
  const next = { pathname, search: "?view=manual&draftId=one&tool=story-idea" };
  expect(resolveStudioRoute(from).lifecycleKey).toBe(studioRouteStageKey(next));
  expect(studioRouteStageKey(from)).toBe(pathname + "?view=manual&draftId=one");
  expect(shouldPreserveStudioRouteLifecycle(from, next)).toBe(true);
  expect(search.get("tool")).toBe("comic-script");
  for (const changed of ["?view=other&draftId=one", "?view=manual&draftId=two", "?view=manual&draftId=one&id=two"]) {
    expect(shouldPreserveStudioRouteLifecycle(from, { pathname, search: changed })).toBe(false);
  }
  expect(shouldPreserveStudioRouteLifecycle(from, { ...next, pathname: "/studio/generate" })).toBe(false);
});
