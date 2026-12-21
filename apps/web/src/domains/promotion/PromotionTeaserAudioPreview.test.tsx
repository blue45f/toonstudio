// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PromotionTeaserAudioPreview } from "./PromotionTeaserAudioPreview";

afterEach(cleanup);

describe("PromotionTeaserAudioPreview", () => {
  it("renders BPM-matched spectrum meter, energy curve SVG, stinger + voice triggers, and zero Hangul in English", () => {
    const { container, rerender } = render(
      <PromotionTeaserAudioPreview
        channel="pixiv-comic-pv-reel"
        hookWindow="15sec-cliffhanger"
        postCount={12}
        isKo
      />,
    );

    const root = screen.getByTestId("promotion-teaser-audio-preview");
    expect(root.textContent).toContain("122 BPM");
    expect(container.querySelector("svg[viewBox='0 0 280 28']")).not.toBeNull();

    const stingerBtn = screen.getByTestId("promotion-teaser-stinger-btn");
    const voiceBtn = screen.getByTestId("promotion-teaser-voice-btn");
    expect(stingerBtn.className).toContain("min-h-11");
    expect(voiceBtn.className).toContain("min-h-11");

    fireEvent.click(stingerBtn);
    expect(stingerBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(voiceBtn);
    expect(voiceBtn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(voiceBtn);
    expect(voiceBtn.getAttribute("aria-pressed")).toBe("false");

    rerender(
      <PromotionTeaserAudioPreview
        channel="pixiv-comic-pv-reel"
        hookWindow="15sec-cliffhanger"
        postCount={12}
        isKo={false}
      />,
    );
    expect(root.textContent).toContain("15s Cliffhanger Build (122 BPM)");
    expect(root.textContent).not.toMatch(/[가-힣]/u);
  });
});
