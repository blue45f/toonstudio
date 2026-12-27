// @vitest-environment jsdom
import {
  TECH_DECK_CLIP_FPS,
  TECH_DECK_CLIP_SLIDES,
  TECH_DECK_SLIDE_DURATION_FRAMES,
  TECH_DECK_TOTAL_FRAMES,
  TechDeckPresentationFrameView,
  frameForDeckSlideIndex,
  slideIndexForDeckFrame,
} from "@toonstudio/product-tour-film";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { openMoreItem } from "./engineering-page-test-helpers";
import { TechPresentationDeckPage } from "./TechPresentationDeckPage";
import { TECH_PRESENTATION_DECK_SLIDES } from "./tech-presentation-deck-data";

vi.mock("@/shared/seo/use-document-title", () => ({ useDocumentTitle: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function renderPresentationDeck() {
  return render(
    <MemoryRouter initialEntries={["/about/technology/deck/ppt"]}>
      <TechPresentationDeckPage />
    </MemoryRouter>,
  );
}

describe("10슬라이드 기술 PPT 발표 모드 데이터 무결성", () => {
  it("10개 슬라이드마다 고유 id·고유 SVG 다이어그램·현재/목표 구분·3지표·3요점·실제 라우트를 갖춘다", () => {
    expect(TECH_PRESENTATION_DECK_SLIDES).toHaveLength(10);
    expect(new Set(TECH_PRESENTATION_DECK_SLIDES.map((s) => s.id)).size).toBe(10);
    expect(new Set(TECH_PRESENTATION_DECK_SLIDES.map((s) => s.visualKind)).size).toBe(10);

    TECH_PRESENTATION_DECK_SLIDES.forEach((slide, idx) => {
      expect(slide.slideNumber).toBe(idx + 1);
      expect(slide.keyMetrics).toHaveLength(3);
      expect(slide.takeaways).toHaveLength(3);
      expect(slide.implementationScope.current.ko.length).toBeGreaterThan(10);
      expect(slide.implementationScope.target.ko.length).toBeGreaterThan(10);
      expect(slide.speakerNotes.ko.length).toBeGreaterThan(20);
      expect(slide.deepLink.href.startsWith("/")).toBe(true);
    });
  });

  it("Remotion TechDeckPresentationClip 데이터와 프레임 매핑이 10슬라이드 30fps로 결정론적 동작한다", () => {
    expect(TECH_DECK_CLIP_SLIDES).toHaveLength(10);
    expect(TECH_DECK_CLIP_FPS).toBe(30);
    expect(TECH_DECK_TOTAL_FRAMES).toBe(10 * TECH_DECK_SLIDE_DURATION_FRAMES);
    expect(frameForDeckSlideIndex(0)).toBe(0);
    expect(frameForDeckSlideIndex(9)).toBe(9 * TECH_DECK_SLIDE_DURATION_FRAMES);
    expect(slideIndexForDeckFrame(0)).toBe(0);
    expect(slideIndexForDeckFrame(4 * TECH_DECK_SLIDE_DURATION_FRAMES + 10)).toBe(4);
    expect(slideIndexForDeckFrame(TECH_DECK_TOTAL_FRAMES + 999)).toBe(9);

    const { container } = render(
      <TechDeckPresentationFrameView
        frame={frameForDeckSlideIndex(7) + 20}
        fps={TECH_DECK_CLIP_FPS}
        reducedMotion
      />,
    );
    const frameRoot = container.querySelector("[data-tech-deck-slide-id]");
    expect(frameRoot?.getAttribute("data-tech-deck-slide-id")).toBe("hybrid-ai-ollama-gpu");
    expect(frameRoot?.getAttribute("data-tech-deck-slide-number")).toBe("8");
  });
});

describe("TechPresentationDeckPage 상호작용 및 발표 제어", () => {
  it("초기 01 / 10 슬라이드와 고유 SVG 다이어그램을 표시하고 버튼·화살표·필름스트립으로 이동한다", () => {
    renderPresentationDeck();

    const activeSlide = document.querySelector("[data-tech-ppt-slide]");
    expect(activeSlide?.getAttribute("data-tech-ppt-slide")).toBe("unified-architecture");
    expect(screen.getByTestId("tech-ppt-slide-counter").textContent).toBe("01 / 10");
    expect(
      activeSlide?.querySelector('[data-tech-slide-diagram="architecture-layers"]'),
    ).toBeTruthy();

    const prevButton = screen.getByRole("button", { name: /이전 슬라이드|Previous slide/u });
    const nextButton = screen.getByRole("button", { name: /다음 슬라이드|Next slide/u });
    expect(prevButton.hasAttribute("disabled")).toBe(true);
    expect(nextButton.hasAttribute("disabled")).toBe(false);

    // 버튼으로 다음 슬라이드
    fireEvent.click(nextButton);
    expect(screen.getByTestId("tech-ppt-slide-counter").textContent).toBe("02 / 10");
    expect(
      document.querySelector('[data-tech-ppt-slide="role-workflow-pipeline"] [data-tech-slide-diagram="workflow-8-stage"]'),
    ).toBeTruthy();

    // 키보드 ArrowRight / ArrowLeft
    fireEvent.keyDown(document, { key: "ArrowRight" });
    expect(screen.getByTestId("tech-ppt-slide-counter").textContent).toBe("03 / 10");
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    expect(screen.getByTestId("tech-ppt-slide-counter").textContent).toBe("02 / 10");

    // 필름스트립으로 10번 슬라이드 점프
    const filmstrip = screen.getByRole("navigation", { name: /슬라이드 필름스트립 이동|Slide filmstrip navigation/u });
    const buttons = within(filmstrip).getAllByRole("button");
    expect(buttons).toHaveLength(10);
    const lastSlideBtn = buttons[9];
    if (!lastSlideBtn) throw new Error("10th filmstrip button missing");
    fireEvent.click(lastSlideBtn);

    expect(screen.getByTestId("tech-ppt-slide-counter").textContent).toBe("10 / 10");
    expect(lastSlideBtn.getAttribute("aria-current")).toBe("step");
    expect(nextButton.hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("tech-ppt-slide-deeplink").getAttribute("href")).toBe("/integrations");
  });

  it("N 키와 버튼으로 발표자 노트를 열고 닫으며, 인쇄·PDF 버튼이 window.print()와 10장 인쇄 덱을 제공한다", () => {
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => {});
    renderPresentationDeck();

    expect(screen.queryByTestId("tech-ppt-speaker-notes")).toBeNull();
    fireEvent.keyDown(document, { key: "n" });
    const notes = screen.getByTestId("tech-ppt-speaker-notes");
    expect(notes.textContent).toContain("단일 권위 원칙");

    fireEvent.click(screen.getByRole("button", { name: /발표자 노트|Speaker notes/u }));
    expect(screen.queryByTestId("tech-ppt-speaker-notes")).toBeNull();

    fireEvent.click(openMoreItem(/인쇄·PDF|Print · PDF/u));
    expect(printSpy).toHaveBeenCalledTimes(1);

    const printDeck = document.querySelector("[data-tech-ppt-print-deck]");
    expect(printDeck?.getAttribute("aria-hidden")).toBe("true");
    expect(printDeck?.querySelectorAll(".tech-ppt-print-slide")).toHaveLength(10);
  });

  it("도구 줄에서 끈 단추는 사라지지 않고 초점을 지킨다", () => {
    renderPresentationDeck();
    for (const [item, name] of [
      [/^(자동 넘김|Auto-advance)$/u, /자동 넘김|advance/u],
      [/^(영상으로 보기|Play as film)$/u, /SVG 슬라이드 보기|SVG slide view|Remotion 16:9/u],
      [/^(발표자 노트|Speaker notes)$/u, /발표자 노트|Speaker notes/u],
    ] as const) {
      expect(screen.queryByRole("button", { name }), String(name)).toBeNull();
      fireEvent.keyDown(screen.getByRole("button", { name: /^(더보기|More)$/u }), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: item }));
      const tool = screen.getByRole("button", { name });
      expect(tool.getAttribute("aria-pressed")).toBe("true");
      act(() => tool.focus());
      fireEvent.click(tool);
      expect(tool.getAttribute("aria-pressed")).toBe("false");
      expect(document.activeElement, String(name)).toBe(tool);
    }
  });

  it("Space 자동 넘김은 기본 일시정지이며 재생 시 타이머로 넘기고, F 전체 화면은 API 부재 시 창 안 폴백 후 Esc로 닫는다", () => {
    vi.useFakeTimers();
    renderPresentationDeck();

    const autoAdvance = () => {
      fireEvent.keyDown(screen.getByRole("button", { name: /^(더보기|More)$/u }), { key: "Enter" });
      const checked = screen.getByRole("menuitemcheckbox", { name: /^(자동 넘김|Auto-advance)$/u }).getAttribute("aria-checked");
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      return checked;
    };
    expect(autoAdvance()).toBe("false");
    // 멈춰 있을 때는 더보기에만 있고, 넘기는 동안에는 멈춤 단추가 밖에 나온다.
    expect(screen.queryByRole("button", { name: /자동 넘김|advance/u })).toBeNull();

    // Space 키로 자동 넘김 시작
    fireEvent.keyDown(document, { key: " " });
    expect(screen.getByRole("button", { name: /자동 넘김 일시정지|Pause advance/u }).getAttribute("aria-pressed")).toBe("true");

    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(screen.getByTestId("tech-ppt-slide-counter").textContent).toBe("02 / 10");

    // 다시 Space로 정지
    fireEvent.keyDown(document, { key: " " });
    expect(screen.queryByRole("button", { name: /자동 넘김|advance/u })).toBeNull();
    expect(autoAdvance()).toBe("false");

    // F 키로 전체 화면 폴백 진입 & Esc로 종료
    fireEvent.keyDown(document, { key: "f" });
    expect(document.querySelector('[data-tech-ppt-fullscreen="true"]')).toBeTruthy();
    // 전체 화면에서는 더보기가 가려지므로 세 도구가 도구 줄에 모두 나온다.
    for (const name of [/자동 넘김 재생|Auto-advance/u, /Remotion 16:9/u, /발표자 노트|Speaker notes/u]) {
      expect(screen.getByRole("button", { name }).getAttribute("aria-pressed"), String(name)).toBe("false");
    }

    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelector('[data-tech-ppt-fullscreen="false"]')).toBeTruthy();
  });

  it("자동 넘김으로 이동한 뒤 슬라이드 링크를 복사하면 현재 슬라이드 쿼리(?slide=2)를 포함한다", () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    renderPresentationDeck();

    fireEvent.keyDown(document, { key: " " });
    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(screen.getByTestId("tech-ppt-slide-counter").textContent).toBe("02 / 10");

    fireEvent.click(openMoreItem(/^(슬라이드 링크|Slide link)$/u));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(String(writeText.mock.calls[0]?.[0])).toContain("/about/technology/deck/ppt?slide=2");
  });
});
