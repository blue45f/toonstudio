// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { StudioPinnedReviewHeroAudition } from "./StudioPinnedReviewHeroAudition";

afterEach(() => {
  useI18n.getState().setLang("ko");
  cleanup();
});

describe("StudioPinnedReviewHeroAudition", () => {
  it("전용 히어로와 프리셋 바를 렌더링하고 클릭 시에만 오디오·비디오를 마운트한다", () => {
    const onDiff = vi.fn();
    const onWatermark = vi.fn();
    const { container } = render(
      <StudioPinnedReviewHeroAudition
        itemCount={3}
        diffMode="side-by-side-sync"
        watermarkPolicy="c2pa-public-verified"
        onChangeDiffMode={onDiff}
        onChangeWatermarkPolicy={onWatermark}
      />,
    );

    const hero = screen.getByTestId("hero-pinned-review");
    expect(hero.querySelector("img")?.getAttribute("src")).toBe(
      "/brand/atelier-page-heroes/hero-pinned-review.webp",
    );
    expect(container.querySelector("h1")).toBeNull();
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelector("video")).toBeNull();
    expect(screen.queryByTestId("pinned-review-rea-ab-diff-bar")).toBeNull();

    fireEvent.click(screen.getByTestId("pinned-diff-preset-onion-skin-50pct"));
    expect(onDiff).toHaveBeenCalledWith("onion-skin-50pct");

    fireEvent.click(screen.getByTestId("pinned-watermark-preset-clean-press-kit"));
    expect(onWatermark).toHaveBeenCalledWith("clean-press-kit");

    const audioBtn = screen.getByTestId("pinned-review-audio-toggle");
    expect(audioBtn.className).toContain("min-h-11");
    fireEvent.click(audioBtn);
    const audioEl = screen.getByTestId("pinned-review-audio-player");
    expect(audioEl.getAttribute("preload")).toBe("none");
    expect(audioEl.hasAttribute("controls")).toBe(true);
    fireEvent.click(audioBtn);
    expect(container.querySelector("audio")).toBeNull();

    const videoBtn = screen.getByTestId("pinned-review-video-toggle");
    fireEvent.click(videoBtn);
    const videoEl = screen.getByTestId("pinned-review-video-player");
    expect(videoEl.getAttribute("preload")).toBe("none");
    expect(videoEl.hasAttribute("controls")).toBe(true);
    expect(videoEl.hasAttribute("playsinline")).toBe(true);
  });

  it("영문 로케일에서 한글 없이 렌더링한다", () => {
    useI18n.getState().setLang("en");
    const { container } = render(
      <StudioPinnedReviewHeroAudition
        itemCount={2}
        diffMode="side-by-side-sync"
        watermarkPolicy="c2pa-public-verified"
        onChangeDiffMode={vi.fn()}
        onChangeWatermarkPolicy={vi.fn()}
      />,
    );

    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
