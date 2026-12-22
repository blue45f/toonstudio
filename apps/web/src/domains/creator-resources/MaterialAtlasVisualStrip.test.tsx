// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { MaterialAtlasVisualStrip } from "./MaterialAtlasVisualStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("MaterialAtlasVisualStrip", () => {
  it("exposes zero role='img' and zero checkboxes while mounting <audio preload='none'> on click", () => {
    const { container } = render(<MaterialAtlasVisualStrip assetCount={48} selectedCount={2} />);

    expect(screen.getByTestId("material-atlas-visual-strip")).toBeTruthy();
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(container.querySelector("audio")).toBeNull();

    const decorativeImages = container.querySelectorAll("img");
    expect(decorativeImages.length).toBeGreaterThanOrEqual(1);
    for (const img of decorativeImages) {
      expect(img.getAttribute("alt")).toBe("");
      expect(img.getAttribute("aria-hidden")).toBe("true");
    }

    const guideBtn = screen.getByTestId("material-atlas-audio-toggle-market-fit-collab");
    expect(guideBtn.className).toContain("min-h-11");
    fireEvent.click(guideBtn);

    const guideAudio = screen.getByTestId("material-atlas-audio-player-market-fit-collab");
    expect(guideAudio.getAttribute("preload")).toBe("none");
    expect(guideAudio.hasAttribute("controls")).toBe(true);
    expect(guideAudio.getAttribute("src")).toBe(
      "/audio/notebooklm-guides/guide-market-fit-collab.mp3",
    );

    const ambientBtn = screen.getByTestId("material-atlas-audio-toggle-background-3d-ambient");
    fireEvent.click(ambientBtn);
    const ambientAudio = screen.getByTestId("material-atlas-audio-player-background-3d-ambient");
    expect(ambientAudio.getAttribute("preload")).toBe("none");
    expect(ambientAudio.getAttribute("src")).toBe("/audio/flow-radio/background-3d-ambient.mp3");

    expect(container.textContent).not.toMatch(/Quixel Megascans|Clip Studio Material|REA PBR-툰/u);

    fireEvent.click(ambientBtn);
    expect(container.querySelector("audio")).toBeNull();
  });

  it("renders pure English with zero Hangul in EN mode", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<MaterialAtlasVisualStrip assetCount={48} selectedCount={0} />);

    const summary = container.querySelector("summary");
    if (summary) fireEvent.click(summary);
    fireEvent.click(screen.getByTestId("material-atlas-audio-toggle-background-3d-ambient"));

    expect(screen.queryAllByRole("img")).toHaveLength(0);
    expect(container.textContent).not.toMatch(HANGUL);
    for (const element of container.querySelectorAll("[aria-label], track[label]")) {
      const value = element.getAttribute("aria-label") ?? element.getAttribute("label") ?? "";
      expect(value).not.toMatch(HANGUL);
    }
  });
});
