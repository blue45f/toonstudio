// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CURATED_LEARNING_RESOURCES } from "@/domains/learn/public/learning-resources";

import { StudioContextualLearningPanel } from "./StudioContextualLearningPanel";
import {
  recommendStudioLearningResources,
  resolveStudioLearningFocus,
} from "./studio-contextual-learning";

afterEach(() => {
  cleanup();
});

describe("StudioContextualLearningPanel", () => {
  it("renders tool-matched recommendations, step badges, library link, and safe external link attributes", () => {
    const focus = resolveStudioLearningFocus("croquis-pose", "storyboard");
    const expectedResources = recommendStudioLearningResources(
      CURATED_LEARNING_RESOURCES,
      focus,
      4,
    );

    const { container } = render(
      <StudioContextualLearningPanel tool="croquis-pose" focusStage="storyboard" />,
    );

    const panel = screen.getByTestId("studio-contextual-learning-panel");
    expect(panel).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "인체 · 포즈 · 투시" })).toBeTruthy();

    const stepGroup = screen.getByLabelText("추천 제작 단계");
    expect(stepGroup.textContent).toContain("캐릭터");
    expect(stepGroup.textContent).toContain("드로잉");

    const libraryLink = screen.getByRole("link", { name: "전체 자료 보기" });
    expect(libraryLink.getAttribute("href")).toBe("/learn/resources?step=character");
    expect(libraryLink.getAttribute("target")).toBe("_blank");
    expect(libraryLink.getAttribute("rel")).toBe("noopener noreferrer");

    const cards = container.querySelectorAll("article");
    expect(cards).toHaveLength(expectedResources.length);
    for (const resource of expectedResources) {
      expect(screen.getByRole("heading", { level: 4, name: resource.title })).toBeTruthy();
    }

    // `toonstudio-perspective` and `clip-perspective-ruler` point to `/studio/bg3d` practice route.
    const practiceLinks = screen.getAllByRole("link", { name: "실습 열기" });
    expect(practiceLinks.length).toBeGreaterThan(0);
    expect(
      practiceLinks.some((link) => link.getAttribute("href") === "/studio/bg3d"),
    ).toBe(true);

    const anchors = container.querySelectorAll("a");
    expect(anchors.length).toBeGreaterThanOrEqual(expectedResources.length + 1);
    for (const anchor of anchors) {
      expect(anchor.getAttribute("target")).toBe("_blank");
      expect(anchor.getAttribute("rel")).toBe("noopener noreferrer");
    }
  });

  it("omits the practice link when practicePath points to /studio root", () => {
    render(<StudioContextualLearningPanel tool="scroll-pacing" focusStage="draft" />);

    const threePanelsTitle = screen.getByRole("heading", {
      level: 4,
      name: "한 문장에서 세 컷의 이야기로",
    });
    const card = threePanelsTitle.closest("article");
    expect(card).toBeTruthy();
    expect(card?.textContent).toContain("강좌 보기");
    expect(card?.textContent).not.toContain("실습 열기");
  });

  it("tracks focusStage when tool is focus-timer", () => {
    const { rerender } = render(
      <StudioContextualLearningPanel tool="focus-timer" focusStage="background-3d" />,
    );

    expect(screen.getByRole("heading", { level: 3, name: "배경 · 3D" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "전체 자료 보기" }).getAttribute("href")).toBe(
      "/learn/resources?step=background",
    );

    rerender(<StudioContextualLearningPanel tool="focus-timer" focusStage="finishing-sfx" />);
    expect(screen.getByRole("heading", { level: 3, name: "식자 · 후가공" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "전체 자료 보기" }).getAttribute("href")).toBe(
      "/learn/resources?step=lettering",
    );
    expect(
      screen.getByRole("heading", { level: 4, name: "완성 원고를 게시용 파일로 검수하기" }),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "실습 열기" }).getAttribute("href")).toBe(
      "/studio/publish",
    );
  });
});
