// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BrandFilmStoryboard } from "./BrandFilmStoryboard";

import { useI18n } from "@/shared/lib/i18n";

const motionMocks = vi.hoisted(() => ({
  reducedMotion: false,
}));

vi.mock("motion/react", async () => {
  const actual = await vi.importActual<typeof import("motion/react")>("motion/react");
  return {
    ...actual,
    useReducedMotion: () => motionMocks.reducedMotion,
  };
});

describe("BrandFilmStoryboard 접근성·배경 영상 제어", () => {
  let playSpy: ReturnType<typeof vi.spyOn>;
  let pauseSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    motionMocks.reducedMotion = false;
    act(() => {
      useI18n.getState().setLang("ko");
    });
    playSpy = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    pauseSpy = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    playSpy.mockRestore();
    pauseSpy.mockRestore();
  });

  it("챕터 토글 묶음은 nav 대신 role='group' 으로 제공하고 WCAG 2.2.2 배경 영상 일시정지/재생을 지원한다", () => {
    const { container } = render(
      <MemoryRouter>
        <BrandFilmStoryboard />
      </MemoryRouter>,
    );

    const group = screen.getByRole("group", { name: "영상 챕터" });
    expect(group.tagName).toBe("DIV");
    expect(container.querySelector("nav.brand-film-storyboard__chapters")).toBeNull();

    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.autoplay).toBe(true);

    const toggle = screen.getByRole("button", { name: "배경 영상 일시정지" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    expect(pauseSpy).toHaveBeenCalled();
    const resumeButton = screen.getByRole("button", { name: "배경 영상 재생" });
    expect(resumeButton.getAttribute("aria-pressed")).toBe("true");
    expect(video?.autoplay).toBe(false);

    fireEvent.click(resumeButton);
    expect(playSpy).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "배경 영상 일시정지" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("prefers-reduced-motion 환경에서는 배경 영상을 자동 재생하지 않는다", () => {
    motionMocks.reducedMotion = true;
    const { container } = render(
      <MemoryRouter>
        <BrandFilmStoryboard />
      </MemoryRouter>,
    );

    const video = container.querySelector("video");
    expect(video).not.toBeNull();
    expect(video?.autoplay).toBe(false);
    expect(pauseSpy).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /배경 영상/u })).toBeNull();
  });
});
