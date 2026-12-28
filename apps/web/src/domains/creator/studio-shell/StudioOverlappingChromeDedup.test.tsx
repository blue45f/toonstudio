// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioEditorLandingNotice } from "../studio-cuttoon-editor/StudioEditorLandingNotice";
import { STUDIO_EDITOR_OPENING_SLOW_NOTICE_MS } from "../studio-router/routes/studio-editor-opening-state";
import { StudioEditorOpeningCover } from "../studio-router/routes/StudioEditorOpeningCover";
import { StudioStageHandoffBar } from "./StudioStageHandoffBar";

function markVisible(el: HTMLElement): HTMLElement {
  el.getClientRects = () => [{}] as unknown as DOMRectList;
  return el;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  window.sessionStorage.clear();
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-studio-canvas-focus-mode");
  document.body.innerHTML = "";
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    media: "",
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
  document.documentElement.removeAttribute("data-studio-canvas-focus-mode");
  document.body.innerHTML = "";
  useI18n.setState({ lang: "ko" });
});

describe("중복 진입 안내 억제", () => {
  it("환영 카드나 집중 바가 보이면 착지 낭독과 제목 초점 이동을 억제하고 영수증만 기록한다", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
    window.history.replaceState(null, "", "/studio/p/p-1/d/d-1");
    window.sessionStorage.setItem(
      "toonstudio:studio-quick-start-receipt:v1:browser:abc:/:webtoon",
      JSON.stringify({ projectId: "p-1", documentId: "d-1" }),
    );
    const welcome = markVisible(document.createElement("section"));
    welcome.setAttribute("data-studio-cinematic-canvas-welcome", "true");
    const title = markVisible(document.createElement("button"));
    title.setAttribute("data-studio-document-popover-trigger", "true");
    document.body.append(welcome, title);

    const { container } = render(<StudioEditorLandingNotice />);
    vi.advanceTimersByTime(50);

    expect(container.querySelector("[data-studio-landing-notice]")?.textContent).toBe("");
    expect(document.activeElement).not.toBe(title);
    expect(window.sessionStorage.getItem("toonstudio:studio-quick-start-landed:d-1")).toBe("1");
  });

  it("집중 캔버스 모드에서는 데스크톱 열기 덮개가 단일 44px 상단 바 뼈대만 그린다", () => {
    document.documentElement.setAttribute("data-studio-canvas-focus-mode", "focus");
    render(
      <MemoryRouter>
        <StudioEditorOpeningCover />
      </MemoryRouter>,
    );
    const cover = document.querySelector("[data-studio-editor-opening-cover]");
    expect(cover?.getAttribute("data-studio-editor-opening-focus")).toBe("true");
    expect(cover?.querySelectorAll("[data-studio-editor-opening-focus-bar]")).toHaveLength(1);
    expect(cover?.querySelector("[data-studio-editor-opening-rail]")).toBeNull();
  });

  it("집중 바나 환영 카드가 보일 때 느린 열기 덮개는 중복 복귀 링크를 숨긴다", () => {
    vi.useFakeTimers();
    const focusBar = markVisible(document.createElement("div"));
    focusBar.setAttribute("data-studio-canvas-focus-bar", "true");
    document.body.append(focusBar);

    render(
      <MemoryRouter>
        <StudioEditorOpeningCover projectOverviewHref="/studio/p/p-1/overview" />
      </MemoryRouter>,
    );
    act(() => {
      vi.advanceTimersByTime(STUDIO_EDITOR_OPENING_SLOW_NOTICE_MS);
    });
    expect(screen.getByRole("status").textContent).toBe("원고를 여는 데 시간이 걸리고 있어요.");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("compact 단계 막대는 집중 바가 보이면 중복 제목·이동 줄·긴 안내문을 숨기고 단일 깊이 접힘을 유지한다", () => {
    const focusBar = markVisible(document.createElement("div"));
    focusBar.setAttribute("data-studio-canvas-focus-bar", "true");
    document.body.append(focusBar);

    const { container } = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioStageHandoffBar currentStageId="main-studio" compact />
      </MemoryRouter>,
    );
    const nav = container.querySelector('[data-studio-stage-handoff-bar="true"]');
    expect(nav?.getAttribute("data-handoff-compact-quiet")).toBe("true");
    expect(nav?.querySelector("h2")).toBeNull();
    expect(nav?.querySelector(".webtoon-route__note")).toBeNull();
    expect(nav?.querySelectorAll("details details")).toHaveLength(0);
    expect(screen.getByRole("list", { name: "제작 순서" }).querySelectorAll("li")).toHaveLength(7);
  });

  it("compact 단계 막대는 지연 마운트되는 집중 바가 나타나면 중복 제목·안내문을 숨긴다", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioStageHandoffBar currentStageId="main-studio" compact />
      </MemoryRouter>,
    );
    const nav = container.querySelector('[data-studio-stage-handoff-bar="true"]');
    expect(nav?.querySelector("h2")).not.toBeNull();

    const focusBar = markVisible(document.createElement("div"));
    focusBar.setAttribute("data-studio-canvas-focus-bar", "true");
    await act(async () => {
      document.body.append(focusBar);
      await Promise.resolve();
    });
    expect(nav?.getAttribute("data-handoff-compact-quiet")).toBe("true");
    expect(nav?.querySelector("h2")).toBeNull();
  });

  it("단계 막대는 영어 화면에서 한글 없이 간결 라벨을 노출한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioStageHandoffBar currentStageId="main-studio" />
      </MemoryRouter>,
    );
    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
    expect(container.textContent).toContain("More tools");
  });
});
