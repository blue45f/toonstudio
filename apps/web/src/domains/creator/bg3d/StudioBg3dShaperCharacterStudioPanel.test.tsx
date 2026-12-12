// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioBg3dShaperCharacterStudioPanel } from "./StudioBg3dShaperCharacterStudioPanel";

afterEach(cleanup);

describe("StudioBg3dShaperCharacterStudioPanel", () => {
  it("renders all 3 studio modes, 11 webtoon archetypes, customizer sliders, and 44px touch targets", () => {
    const markup = renderToStaticMarkup(
      <StudioBg3dShaperCharacterStudioPanel />,
    );

    expect(markup).toContain("장면 캐릭터");
    expect(markup).toContain("표정·모션·잉킹");
    expect(markup).toContain("세로 연출 &amp; PSD");

    // Default Shaper tab + expanded archetypes + Luminous Atelier badge
    expect(markup).toContain("/brand/luminous-atelier-20261114/icon-studio-3d-pose.webp");
    expect(markup).toContain("8등신 소년만화 히어로");
    expect(markup).toContain("4등신 SD 치비 캐릭터");
    expect(markup).toContain("8.5등신 로판 북부대공");
    expect(markup).toContain("7.5등신 로판 황실 영애");
    expect(markup).toContain("8등신 무협 화산 검존");
    expect(markup).toContain("7.8등신 K-POP 아이돌 센터");
    expect(markup).toContain("min-h-11");
    expect(markup).not.toContain("transition-all");
    expect(markup).toContain("shaper-kitbash-disclosure");
    expect(markup).toContain("shaper-character-inspector-disclosure");
  });

  it("filters archetypes by genre, updates sliders/hair/outfit, and places 3D primitives in scene", () => {
    const onInsertScenePrimitives = vi.fn<import("./studio-bg3d-workbench-insertion").StudioBg3dInsertScenePrimitives>(() => true);
    const onStatusChange = vi.fn();

    render(
      <StudioBg3dShaperCharacterStudioPanel
        onInsertScenePrimitives={onInsertScenePrimitives}
        onStatusChange={onStatusChange}
      />,
    );

    // Filter to 로판·황실
    fireEvent.click(screen.getByTestId("shaper-genre-chip-rofan-royal"));
    expect(screen.getByTestId("shaper-archetype-northern-duke-85head")).toBeTruthy();
    expect(screen.getByTestId("shaper-archetype-rofan-princess-75head")).toBeTruthy();
    expect(screen.queryByTestId("shaper-archetype-sd-chibi-4head")).toBeNull();

    // Select 로판 북부대공 + customize sliders/hair/outfit/cel
    fireEvent.click(screen.getByTestId("shaper-archetype-northern-duke-85head"));
    fireEvent.change(screen.getByTestId("shaper-slider-head-ratio"), { target: { value: "8.8" } });
    fireEvent.click(screen.getByTestId("shaper-hair-male-lead-wolf"));
    fireEvent.click(screen.getByTestId("shaper-outfit-northern-duke-cape"));

    // Place character into 3D scene
    fireEvent.click(screen.getByTestId("shaper-place-scene-btn"));
    expect(onInsertScenePrimitives).toHaveBeenCalledTimes(1);
    const call = onInsertScenePrimitives.mock.calls[0];
    expect(call).toBeDefined();
    if (!call) throw new Error("배치 명령이 호출되지 않았습니다.");
    const [primitives, labelKo] = call;
    expect(primitives.length).toBeGreaterThanOrEqual(13);
    expect(labelKo).toContain("8.5등신 로판 북부대공");
    expect(labelKo).toContain("8.8등신");
    expect(onStatusChange).toHaveBeenCalledWith(expect.stringContaining("장면에 인체 모형을 배치했어요"));
  });

  it("인체 모형과 다른 원고의 캐릭터를 섞지 않고 현재 작품에서 3D 캐릭터를 연다", () => {
    const storageKey = "toonstudio:character-handoff:v1";
    const draft = JSON.stringify({ labelKo: "다른 작품의 인물", bodyBaseId: "sd-chibi", headRatio: 4 });
    const onInsertScenePrimitives = vi.fn(() => true);
    window.sessionStorage.setItem(storageKey, draft);
    try {
      render(
        <MemoryRouter initialEntries={["/studio/work/work-1/bg3d?page=two#cut-4"]}>
          <StudioBg3dShaperCharacterStudioPanel onInsertScenePrimitives={onInsertScenePrimitives} />
        </MemoryRouter>,
      );
      expect(screen.queryByText(/다른 작품의 인물/u)).toBeNull();
      const inspector = screen.getByTestId("shaper-character-inspector-disclosure");
      inspector.setAttribute("open", "");
      fireEvent.click(within(inspector).getByRole("button", { name: "포즈·소품" }));
      const links = screen.getAllByRole("link", { name: "3D 캐릭터 열기" });
      expect(links).toHaveLength(3);
      for (const link of links) {
        expect(link.getAttribute("href")).toBe("/studio/work/work-1/character?page=two#cut-4");
      }
      expect(onInsertScenePrimitives).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "장면에 인체 모형 배치" }));
      expect(window.sessionStorage.getItem(storageKey)).toBe(draft);
    } finally {
      window.sessionStorage.removeItem(storageKey);
    }
  });

  it.each([
    { returnPath: "/studio/p/series-a/d/chapter-1", preserve: true },
    { returnPath: "/studio/p/series-b/d/chapter-1", preserve: false },
    { returnPath: "https://outside.invalid/studio/p/series-a/d/chapter-1", preserve: false },
    { returnPath: "//outside.invalid/studio/p/series-a/d/chapter-1", preserve: false },
  ])("작품의 내부 쿼리와 검증한 원고 복귀 주소만 전달한다 ($returnPath)", async ({ returnPath, preserve }) => {
    const pathname = "/studio/p/series-a/d/chapter-1";
    const studioWorkspaceReturn = {
      version: 1, entryKey: "origin", pathname: returnPath, search: "?workspace=draw&page=two",
      workId: "chapter-1", remixSourceWorkId: null,
    };
    const state = { studioWorkspaceReturn, studioBg3dEditTarget: { pageId: "not-for-character" } };
    const search = "?workspace=3d&language=ko&page=two&room=team-a&focus=cut%3A8";
    function Result() {
      const location = useLocation();
      return <output data-testid="editor-location">{JSON.stringify(location.state)}</output>;
    }
    render(
      <MemoryRouter initialEntries={[{ pathname, search, hash: "#cut-8", state }]}>
        <StudioBg3dShaperCharacterStudioPanel />
        <Result />
      </MemoryRouter>,
    );
    const [link] = screen.getAllByRole("link", { name: "3D 캐릭터 열기" });
    if (!link) throw new Error("3D 캐릭터 링크가 없습니다.");
    const destination = new URL(link.getAttribute("href") ?? "", window.location.origin);
    expect(destination.origin).toBe(window.location.origin);
    expect(destination.pathname).toBe(pathname);
    expect(destination.hash).toBe("#cut-8");
    expect(Object.fromEntries(destination.searchParams)).toEqual({
      workspace: "3d", tool3d: "character", language: "ko", page: "two", room: "team-a", focus: "cut:8",
    });
    fireEvent.click(link);
    const expected = JSON.stringify(preserve ? { studioWorkspaceReturn } : null);
    await waitFor(() => expect(screen.getByTestId("editor-location").textContent).toBe(expected));
  });

  it("renders properly with disabled flag", () => {
    const markup = renderToStaticMarkup(
      <StudioBg3dShaperCharacterStudioPanel disabled />,
    );

    expect(markup).toContain("disabled");
  });
});
