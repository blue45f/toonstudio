// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLOW_VEO_MUSIC_VIDEOS_8 } from "@/shared/audio/flow-music-suite-catalog";
import { useI18n } from "@/shared/lib/i18n";

import { PromoFlowVeoMvGallery } from "./PromoFlowVeoMvGallery";
import { PromoGoogleAiProPackSection } from "./PromoGoogleAiProPackSection";
import { emptyPromoProject } from "./promo-model";
import { EMPTY_FLOW_ACCOUNT_BUDGET } from "./video-credit-budget";

const initialLang = useI18n.getState().lang;

const BANNED_HYPE_RE = new RegExp(
  [
    ["극대", "화"],
    ["압도", "적"],
    ["혁신", "적"],
    ["차세", "대"],
    ["초격", "차"],
    ["독보", "적"],
    ["패러", "다임"],
    ["원활한\\s+", "워크플로우"],
    ["하는 것을 ", "가능하게"],
    ["직관적인 ", "경험을 제공"],
  ]
    .map((parts) => parts.join(""))
    .join("|"),
  "u",
);

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PromoFlowVeoMvGallery", () => {
  it("renders all 8 16:9 poster reels with zero initial <video>, zero fetch, zero storage writes, and >=44px controls", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = render(<PromoFlowVeoMvGallery />);
    const gallery = screen.getByTestId("promo-flow-veo-mv-gallery");
    const grid = screen.getByTestId("promo-flow-veo-mv-grid");

    expect(within(grid).getAllByRole("listitem")).toHaveLength(8);
    expect(container.querySelectorAll("video")).toHaveLength(0);

    const imgs = [...grid.querySelectorAll<HTMLImageElement>("img")];
    expect(imgs).toHaveLength(8);
    expect(imgs.map((img) => img.getAttribute("src"))).toEqual(
      FLOW_VEO_MUSIC_VIDEOS_8.map((mv) => mv.posterSrc),
    );
    for (const img of imgs) {
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("width")).toBe("640");
      expect(img.getAttribute("height")).toBe("360");
    }

    for (const mv of FLOW_VEO_MUSIC_VIDEOS_8) {
      const card = screen.getByTestId(`promo-flow-veo-mv-card-${mv.id}`);
      expect(card.textContent).toContain("Veo 16:9 · 14s");
      const download = screen.getByTestId(`promo-flow-veo-mv-download-${mv.id}`);
      expect(download.getAttribute("href")).toBe(mv.videoSrc);
      expect(download.getAttribute("download")).toBe(`${mv.id}.mp4`);
    }

    for (const control of [...within(gallery).getAllByRole("button"), ...within(gallery).getAllByRole("link")]) {
      expect(control.className).toContain("min-h-11");
      expect(control.className).not.toContain("transition-all");
    }

    expect(gallery.textContent).not.toMatch(BANNED_HYPE_RE);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("lazily mounts exactly one <video> with caption track when clicked, switches cleanly, and falls back on poster error", () => {
    const { container } = render(<PromoFlowVeoMvGallery />);
    const first = FLOW_VEO_MUSIC_VIDEOS_8[0]!;
    const second = FLOW_VEO_MUSIC_VIDEOS_8[1]!;

    expect(container.querySelector("video")).toBeNull();

    // Activate first reel
    const firstToggle = screen.getByTestId(`promo-flow-veo-mv-toggle-${first.id}`);
    fireEvent.click(firstToggle);
    expect(firstToggle.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelectorAll("video")).toHaveLength(1);

    const firstVideo = screen.getByTestId(`promo-flow-veo-mv-video-${first.id}`);
    expect(firstVideo.getAttribute("src")).toBe(first.videoSrc);
    expect(firstVideo.getAttribute("poster")).toBe(first.posterSrc);
    expect(firstVideo.getAttribute("preload")).toBe("none");
    expect(firstVideo.hasAttribute("controls")).toBe(true);

    const track = firstVideo.querySelector("track");
    expect(track).not.toBeNull();
    expect(track?.getAttribute("kind")).toBe("captions");
    expect(track?.getAttribute("src")).toBe("data:text/vtt;charset=utf-8,WEBVTT");
    expect(track?.getAttribute("srclang")).toBe("ko");
    expect(track?.getAttribute("label")).toBe("자막");

    // Switching to second reel swaps the single active <video>
    fireEvent.click(screen.getByTestId(`promo-flow-veo-mv-toggle-${second.id}`));
    expect(container.querySelectorAll("video")).toHaveLength(1);
    expect(screen.queryByTestId(`promo-flow-veo-mv-video-${first.id}`)).toBeNull();
    expect(screen.getByTestId(`promo-flow-veo-mv-video-${second.id}`).getAttribute("src")).toBe(second.videoSrc);

    // Closing returns to 0 <video> elements
    fireEvent.click(screen.getByTestId(`promo-flow-veo-mv-toggle-${second.id}`));
    expect(container.querySelectorAll("video")).toHaveLength(0);

    // Poster image error cleanly falls back without leaving broken <img>
    const secondCard = screen.getByTestId(`promo-flow-veo-mv-card-${second.id}`);
    const posterImg = secondCard.querySelector("img");
    expect(posterImg).not.toBeNull();
    if (posterImg) fireEvent.error(posterImg);
    expect(secondCard.querySelector("img")).toBeNull();
    expect(screen.getByTestId(`promo-flow-veo-mv-fallback-${second.id}`)).toBeTruthy();
  });

  it("renders Hangul-free English UI in both poster and active video states", () => {
    useI18n.setState({ lang: "en" });
    render(<PromoFlowVeoMvGallery />);
    const gallery = screen.getByTestId("promo-flow-veo-mv-gallery");
    expect(gallery.textContent).not.toMatch(/[가-힣]/u);

    const first = FLOW_VEO_MUSIC_VIDEOS_8[0]!;
    fireEvent.click(screen.getByTestId(`promo-flow-veo-mv-toggle-${first.id}`));
    expect(gallery.textContent).not.toMatch(/[가-힣]/u);

    const track = screen.getByTestId(`promo-flow-veo-mv-video-${first.id}`).querySelector("track");
    expect(track?.getAttribute("srclang")).toBe("en");
    expect(track?.getAttribute("label")).toBe("Captions");
  });

  it("mounts inside PromoGoogleAiProPackSection with lazy <video> behavior preserved", () => {
    const { container } = render(
      <PromoGoogleAiProPackSection
        project={emptyPromoProject()}
        hookArchetype="cliffhanger-0to3s"
        applyAtelierArtDirectionLock={true}
        account={EMPTY_FLOW_ACCOUNT_BUDGET}
        onAccountChange={vi.fn()}
      />,
    );

    expect(screen.getByTestId("promo-flow-veo-mv-gallery")).toBeTruthy();
    expect(container.querySelectorAll("video")).toHaveLength(0);

    const first = FLOW_VEO_MUSIC_VIDEOS_8[0]!;
    fireEvent.click(screen.getByTestId(`promo-flow-veo-mv-toggle-${first.id}`));
    expect(container.querySelectorAll("video")).toHaveLength(1);
    expect(screen.getByTestId(`promo-flow-veo-mv-video-${first.id}`).getAttribute("src")).toBe(first.videoSrc);
  });
});
