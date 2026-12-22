// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { introItemProps, PAGE_INTRO_DURATION_MS } from "./page-intro-utils";
import { PageIntro } from "./PageIntro";

function stubMatchMedia(reduced: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduced && query === "(prefers-reduced-motion: reduce)",
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
}

function renderIntro(initialPath = "/market") {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <PageIntro variant="market">
        <p>본문 콘텐츠</p>
      </PageIntro>
    </MemoryRouter>,
  );
}

function state(): string | null {
  return document.querySelector(".page-intro")?.getAttribute("data-page-intro") ?? null;
}

beforeEach(() => {
  stubMatchMedia(false);
  window.sessionStorage.clear();
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("PageIntro", () => {
  it("화면을 덮는 층이나 건너뛰기 안내 없이 본문만 그린다", () => {
    const { container, getByText } = renderIntro();
    expect(getByText("본문 콘텐츠")).not.toBeNull();
    expect(container.querySelector(".page-intro")?.children).toHaveLength(1);
    expect(container.textContent).toBe("본문 콘텐츠");
  });

  it("진입 때 본문 연출을 시작하고 1초 안에 끝낸다", () => {
    renderIntro();
    expect(state()).toBe("playing");
    expect(PAGE_INTRO_DURATION_MS).toBeLessThan(1000);
    act(() => { vi.advanceTimersByTime(PAGE_INTRO_DURATION_MS); });
    expect(state()).toBe("done");
  });

  it("세션에서 이미 본 페이지는 다시 재생하지 않고, 다른 페이지는 각자 1회씩 재생한다", () => {
    window.sessionStorage.setItem("ts-page-intro:v1:/market", "1");
    const seen = renderIntro("/market");
    expect(state()).toBe("done");
    seen.unmount();
    renderIntro("/market/browse");
    expect(state()).toBe("playing");
  });

  it("prefers-reduced-motion이면 움직이지 않는다", () => {
    stubMatchMedia(true);
    renderIntro();
    expect(state()).toBe("done");
  });

  it("연출이 끝나면 세션에 기록한다", () => {
    renderIntro();
    act(() => { vi.advanceTimersByTime(PAGE_INTRO_DURATION_MS); });
    expect(window.sessionStorage.getItem("ts-page-intro:v1:/market")).toBe("1");
  });
});

describe("introItemProps", () => {
  it("스태거 인덱스를 style 변수로 전달한다", () => {
    const props = introItemProps(3);
    expect(props["data-intro-item"]).toBeDefined();
    expect((props.style as Record<string, number>)["--intro-index"]).toBe(3);
  });

  it("인덱스 상한을 둬 전체 연출이 1초를 넘지 않게 한다", () => {
    const props = introItemProps(99);
    expect((props.style as Record<string, number>)["--intro-index"]).toBeLessThanOrEqual(12);
  });
});
