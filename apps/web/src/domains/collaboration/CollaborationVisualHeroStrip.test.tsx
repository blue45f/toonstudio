// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { CollaborationVisualHeroStrip } from "./CollaborationVisualHeroStrip";

const HANGUL = /[가-힣]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

describe("CollaborationVisualHeroStrip", () => {
  it("mounts both NotebookLM collaboration guides only on click with preload='none' and adds no posting/login links", () => {
    const { container } = render(
      <CollaborationVisualHeroStrip variant="board" activeFilterCount={2} />,
    );

    expect(screen.getByTestId("collaboration-visual-hero-strip")).toBeTruthy();
    expect(container.querySelector("audio")).toBeNull();
    expect(screen.queryByRole("link", { name: "올리기" })).toBeNull();
    expect(screen.queryByRole("button", { name: /로그인/ })).toBeNull();

    const heroImg = screen.getByTestId("hero-collab-board").querySelector("img");
    expect(heroImg?.getAttribute("src")).toBe(
      "/brand/atelier-page-heroes/collaboration-board-salon-hero.webp",
    );
    expect(
      container.querySelector('img[src="/brand/toonstudio-premium-icons/collab.webp"]'),
    ).toBeTruthy();
    expect(screen.getByTestId("jewel-media-dock-collaboration-board-salon")).toBeTruthy();
    expect(container.querySelector("video")).toBeNull();

    const fitBtn = screen.getByTestId("collab-audio-toggle-market-fit-collab");
    const crdtBtn = screen.getByTestId("collab-audio-toggle-crdt-collab");
    expect(fitBtn.className).toContain("min-h-11");
    expect(crdtBtn.className).toContain("min-h-11");

    fireEvent.click(fitBtn);
    const fitAudio = screen.getByTestId("collab-audio-player-market-fit-collab");
    expect(fitAudio.getAttribute("preload")).toBe("none");
    expect(fitAudio.hasAttribute("controls")).toBe(true);
    expect(fitAudio.getAttribute("src")).toBe(
      "/audio/notebooklm-guides/guide-market-fit-collab.mp3",
    );

    fireEvent.click(crdtBtn);
    const crdtAudio = screen.getByTestId("collab-audio-player-crdt-collab");
    expect(crdtAudio.getAttribute("preload")).toBe("none");
    expect(crdtAudio.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-crdt-collab.mp3");

    fireEvent.click(crdtBtn);
    expect(container.querySelector("audio")).toBeNull();
  });

  it("keeps zero Hangul in EN mode for board, recruiting, and plaza variants and maps recruiting assets", () => {
    useI18n.setState({ lang: "en" });
    for (const [variant, testId, expectedHero, expectedIcon, expectedDock] of [
      [
        "board",
        "hero-collab-board",
        "/brand/atelier-page-heroes/collaboration-board-salon-hero.webp",
        "/brand/toonstudio-premium-icons/collab.webp",
        "jewel-media-dock-collaboration-board-salon",
      ],
      [
        "recruiting",
        "hero-collab-recruiting",
        "/brand/atelier-page-heroes/recruiting-board-studio-hero.webp",
        "/brand/toonstudio-premium-icons/notifications.webp",
        "jewel-media-dock-recruiting-board-studio",
      ],
      [
        "plaza",
        "hero-collab-plaza",
        "/brand/atelier-page-heroes/collaboration-board-salon-hero.webp",
        "/brand/toonstudio-premium-icons/collab.webp",
        "jewel-media-dock-collaboration-board-salon",
      ],
    ] as const) {
      const { container } = render(<CollaborationVisualHeroStrip variant={variant} />);
      expect(screen.getByTestId(testId).querySelector("img")?.getAttribute("src")).toBe(expectedHero);
      expect(container.querySelector(`img[src="${expectedIcon}"]`)).toBeTruthy();
      expect(screen.getByTestId(expectedDock)).toBeTruthy();
      const summary = container.querySelector("summary");
      if (summary) fireEvent.click(summary);
      fireEvent.click(screen.getByTestId("collab-audio-toggle-crdt-collab"));

      expect(container.textContent).not.toMatch(HANGUL);
      for (const element of container.querySelectorAll("[aria-label], img[alt], track[label]")) {
        const value =
          element.getAttribute("aria-label") ??
          element.getAttribute("alt") ??
          element.getAttribute("label") ??
          "";
        expect(value).not.toMatch(HANGUL);
      }
      cleanup();
    }
  });
});
