// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLOW_SOCIAL_HOOKS_10 } from "@/shared/audio/google-ultra-media-packs";
import { useI18n } from "@/shared/lib/i18n";

import { MotionWebtoonFlowMusicPanel } from "../motion-webtoon/MotionWebtoonFlowMusicPanel";
import { defaultCutDirection, type MotionEpisode } from "../motion-webtoon/motion-webtoon-model";

import { PromoFlowSocialHooksStrip } from "./PromoFlowSocialHooksStrip";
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

const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/u;

function sampleEpisode(): MotionEpisode {
  return {
    id: "ep-hooks-test",
    titleKo: "달빛 서고",
    titleEn: "Moonlit Archive",
    characters: [{ id: "c1", nameKo: "아린", nameEn: "Arin", presetId: "narrator" }],
    cuts: [
      {
        id: "cut-1",
        imageUrl: "data:image/png;base64,aGVsbG8=",
        altKo: "컷 1",
        altEn: "Cut 1",
        direction: { ...defaultCutDirection(), durationSeconds: 4 },
        transitionIn: "fade",
        bgm: { sceneMood: "romance", crossfadeSeconds: 0.5, duckingDb: -9 },
        dialogues: [{ id: "d1", text: "벚꽃이 내린다.", characterId: "c1", startOffsetSeconds: 0.3 }],
      },
    ],
  };
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PromoFlowSocialHooksStrip", () => {
  it("renders all 10 vertical 9:16 posters with zero initial <video>, valid download links, >=44px controls, and zero fetch/storage writes", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = render(<PromoFlowSocialHooksStrip />);
    const strip = screen.getByTestId("promo-flow-social-hooks-strip");
    const rail = screen.getByTestId("promo-flow-social-hooks-rail");

    expect(within(rail).getAllByRole("listitem")).toHaveLength(10);
    expect(container.querySelectorAll("video")).toHaveLength(0);

    const imgs = [...rail.querySelectorAll<HTMLImageElement>("img")];
    expect(imgs).toHaveLength(10);
    expect(imgs.map((img) => img.getAttribute("src"))).toEqual(FLOW_SOCIAL_HOOKS_10.map((item) => item.poster));
    for (const img of imgs) {
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("decoding")).toBe("async");
      expect(img.getAttribute("width")).toBe("480");
      expect(img.getAttribute("height")).toBe("854");
    }

    for (const item of FLOW_SOCIAL_HOOKS_10) {
      const card = screen.getByTestId(`promo-flow-social-hook-card-${item.id}`);
      expect(card.textContent).toContain(`${item.durationSec}s`);
      const download = screen.getByTestId(`promo-flow-social-hook-download-${item.id}`);
      expect(download.getAttribute("href")).toBe(item.src);
      expect(download.getAttribute("download")).toBe(`${item.id}.mp4`);
    }

    for (const control of [...within(strip).getAllByRole("button"), ...within(strip).getAllByRole("link")]) {
      expect(control.className).toContain("min-h-11");
      expect(control.className).not.toContain("transition-all");
    }

    expect(strip.textContent).not.toMatch(BANNED_HYPE_RE);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("lazily mounts exactly one captioned <video preload=\"none\" playsInline> on Play click, switches cleanly, closes to 0, and handles poster error", () => {
    const { container } = render(<PromoFlowSocialHooksStrip />);
    const first = FLOW_SOCIAL_HOOKS_10[0]!;
    const second = FLOW_SOCIAL_HOOKS_10[1]!;

    expect(container.querySelector("video")).toBeNull();

    const firstToggle = screen.getByTestId(`promo-flow-social-hook-toggle-${first.id}`);
    fireEvent.click(firstToggle);
    expect(firstToggle.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelectorAll("video")).toHaveLength(1);

    const firstVideo = screen.getByTestId(`promo-flow-social-hook-video-${first.id}`);
    expect(firstVideo.getAttribute("src")).toBe(first.src);
    expect(firstVideo.getAttribute("poster")).toBe(first.poster);
    expect(firstVideo.getAttribute("preload")).toBe("none");
    expect(firstVideo.hasAttribute("controls")).toBe(true);
    expect(firstVideo.hasAttribute("playsinline")).toBe(true);

    const track = firstVideo.querySelector("track");
    expect(track).not.toBeNull();
    expect(track?.getAttribute("kind")).toBe("captions");
    expect(track?.getAttribute("src")).toBe("data:text/vtt;charset=utf-8,WEBVTT");
    expect(track?.getAttribute("srclang")).toBe("ko");
    expect(track?.getAttribute("label")).toBe("자막");

    fireEvent.click(screen.getByTestId(`promo-flow-social-hook-toggle-${second.id}`));
    expect(container.querySelectorAll("video")).toHaveLength(1);
    expect(screen.queryByTestId(`promo-flow-social-hook-video-${first.id}`)).toBeNull();
    expect(screen.getByTestId(`promo-flow-social-hook-video-${second.id}`).getAttribute("src")).toBe(second.src);

    fireEvent.click(screen.getByTestId(`promo-flow-social-hook-toggle-${second.id}`));
    expect(container.querySelectorAll("video")).toHaveLength(0);

    const secondCard = screen.getByTestId(`promo-flow-social-hook-card-${second.id}`);
    const posterImg = secondCard.querySelector("img");
    expect(posterImg).not.toBeNull();
    if (posterImg) fireEvent.error(posterImg);
    expect(secondCard.querySelector("img")).toBeNull();
    expect(screen.getByTestId(`promo-flow-social-hook-fallback-${second.id}`)).toBeTruthy();
  });

  it("switches filter tabs across 전체 10 / Flow 9:16 4 / OST 훅 6 and resets active video", () => {
    const { container } = render(<PromoFlowSocialHooksStrip />);
    const rail = screen.getByTestId("promo-flow-social-hooks-rail");
    const allTab = screen.getByTestId("promo-flow-social-hooks-filter-all");
    const flowTab = screen.getByTestId("promo-flow-social-hooks-filter-flow-native-vertical");
    const ostTab = screen.getByTestId("promo-flow-social-hooks-filter-flowmusic-veo-reframe");

    expect(allTab.textContent).toContain("전체 10");
    expect(flowTab.textContent).toContain("Flow 9:16 4");
    expect(ostTab.textContent).toContain("OST 훅 6");
    expect(allTab.getAttribute("aria-pressed")).toBe("true");
    expect(within(rail).getAllByRole("listitem")).toHaveLength(10);

    fireEvent.click(screen.getByTestId(`promo-flow-social-hook-toggle-${FLOW_SOCIAL_HOOKS_10[0]!.id}`));
    expect(container.querySelectorAll("video")).toHaveLength(1);

    fireEvent.click(flowTab);
    expect(flowTab.getAttribute("aria-pressed")).toBe("true");
    expect(allTab.getAttribute("aria-pressed")).toBe("false");
    expect(within(rail).getAllByRole("listitem")).toHaveLength(4);
    expect(container.querySelectorAll("video")).toHaveLength(0);

    fireEvent.click(ostTab);
    expect(ostTab.getAttribute("aria-pressed")).toBe("true");
    expect(within(rail).getAllByRole("listitem")).toHaveLength(6);

    fireEvent.click(allTab);
    expect(within(rail).getAllByRole("listitem")).toHaveLength(10);
  });

  it("renders Hangul-free EN mode across tabs and active captioned video", () => {
    useI18n.setState({ lang: "en" });
    render(<PromoFlowSocialHooksStrip />);
    const strip = screen.getByTestId("promo-flow-social-hooks-strip");

    expect(strip.textContent).not.toMatch(HANGUL_RE);
    expect(screen.getByTestId("promo-flow-social-hooks-filter-all").textContent).toContain("All 10");
    expect(screen.getByTestId("promo-flow-social-hooks-filter-flow-native-vertical").textContent).toContain("Flow 9:16 4");
    expect(screen.getByTestId("promo-flow-social-hooks-filter-flowmusic-veo-reframe").textContent).toContain("OST Hooks 6");

    const first = FLOW_SOCIAL_HOOKS_10[0]!;
    fireEvent.click(screen.getByTestId(`promo-flow-social-hook-toggle-${first.id}`));
    expect(strip.textContent).not.toMatch(HANGUL_RE);

    const track = screen.getByTestId(`promo-flow-social-hook-video-${first.id}`).querySelector("track");
    expect(track?.getAttribute("srclang")).toBe("en");
    expect(track?.getAttribute("label")).toBe("Captions");
  });

  it("mounts right below PromoFlowVeoMvGallery inside PromoGoogleAiProPackSection with lazy <video> preserved", () => {
    const { container } = render(
      <PromoGoogleAiProPackSection
        project={emptyPromoProject()}
        hookArchetype="cliffhanger-0to3s"
        applyAtelierArtDirectionLock={true}
        account={EMPTY_FLOW_ACCOUNT_BUDGET}
        onAccountChange={vi.fn()}
      />,
    );

    const gallery = screen.getByTestId("promo-flow-veo-mv-gallery");
    const strip = screen.getByTestId("promo-flow-social-hooks-strip");
    expect(gallery.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelectorAll("video")).toHaveLength(0);

    const first = FLOW_SOCIAL_HOOKS_10[0]!;
    fireEvent.click(screen.getByTestId(`promo-flow-social-hook-toggle-${first.id}`));
    expect(container.querySelectorAll("video")).toHaveLength(1);
    expect(screen.getByTestId(`promo-flow-social-hook-video-${first.id}`).getAttribute("src")).toBe(first.src);
  });

  it("exposes motion-flow-vertical-hooks-disclosure inside MotionWebtoonFlowMusicPanel with click-to-play captioned <video>", () => {
    const { container } = render(
      <MotionWebtoonFlowMusicPanel
        episode={sampleEpisode()}
        customBgmAudio={null}
        onCustomBgmChange={vi.fn()}
      />,
    );

    const disclosure = screen.getByTestId("motion-flow-vertical-hooks-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    expect(container.querySelectorAll("video")).toHaveLength(0);

    disclosure.setAttribute("open", "");
    const list = screen.getByTestId("motion-flow-vertical-hooks-list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(10);

    const first = FLOW_SOCIAL_HOOKS_10[0]!;
    fireEvent.click(screen.getByTestId(`motion-flow-vertical-hook-toggle-${first.id}`));
    expect(container.querySelectorAll("video")).toHaveLength(1);

    const video = screen.getByTestId(`motion-flow-vertical-hook-video-${first.id}`);
    expect(video.getAttribute("preload")).toBe("none");
    expect(video.hasAttribute("playsinline")).toBe(true);
    const track = video.querySelector("track");
    expect(track?.getAttribute("kind")).toBe("captions");
    expect(track?.getAttribute("srclang")).toBe("ko");

    fireEvent.click(screen.getByTestId(`motion-flow-vertical-hook-toggle-${first.id}`));
    expect(container.querySelectorAll("video")).toHaveLength(0);
  });
});
