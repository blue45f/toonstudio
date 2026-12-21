// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GEMINI_VEO_STUDIES_5, NOTEBOOKLM_AUDIO_GUIDES_6 } from "@/shared/audio/google-ultra-media-packs";
import { useI18n } from "@/shared/lib/i18n";

import { CreatorAudioGuideDeck } from "./CreatorAudioGuideDeck";
import { LearningHome } from "./LearningHome";

const HAS_HANGUL_RE = /[\uAC00-\uD7A3]/u;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("CreatorAudioGuideDeck", () => {
  it("전체 모드에서 6개 오디오 가이드를 커버·칩·2열 버튼으로 렌더링하고 클릭 전에는 audio/video를 마운트하지 않는다", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = render(<CreatorAudioGuideDeck />);

    const grid = screen.getByTestId("audio-guide-grid");
    const cards = grid.querySelectorAll("article[data-guide-id]");
    expect(cards).toHaveLength(NOTEBOOKLM_AUDIO_GUIDES_6.length);
    expect(container.querySelectorAll("audio")).toHaveLength(0);
    expect(container.querySelectorAll("video")).toHaveLength(0);

    for (const guide of NOTEBOOKLM_AUDIO_GUIDES_6) {
      const card = grid.querySelector(`article[data-guide-id="${guide.id}"]`) as HTMLElement;
      const img = card.querySelector("img") as HTMLImageElement;
      expect(img.getAttribute("src")).toBe(guide.cover);
      expect(img.getAttribute("loading")).toBe("lazy");
      expect(img.getAttribute("decoding")).toBe("async");
      expect(img.getAttribute("width")).toBe("640");
      expect(img.getAttribute("height")).toBe("360");
      expect(card.querySelectorAll("ul li")).toHaveLength(3);
      expect(within(card).getByTestId(`audio-guide-download-${guide.id}`).getAttribute("href")).toBe(guide.src);
    }

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("미리듣기 클릭 시에만 preload='none' audio와 실제 VTT 자막 track을 마운트하고 닫으면 제거한다", () => {
    const { container } = render(<CreatorAudioGuideDeck />);
    const first = NOTEBOOKLM_AUDIO_GUIDES_6[0]!;
    const playBtn = screen.getByTestId(`audio-guide-play-${first.id}`);

    expect(playBtn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(playBtn);

    expect(playBtn.getAttribute("aria-pressed")).toBe("true");
    const audio = screen.getByTestId(`audio-guide-audio-${first.id}`) as HTMLAudioElement;
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.getAttribute("src")).toBe(first.src);
    const track = audio.querySelector('track[kind="captions"]');
    expect(track).toBeTruthy();
    expect(track?.getAttribute("src")).toBe(first.captionsSrc);
    expect(track?.getAttribute("srclang")).toBe("ko");

    fireEvent.click(playBtn);
    expect(container.querySelectorAll("audio")).toHaveLength(0);
  });

  it("compact 모드는 기본 4편을 보여 주고 토글 버튼으로 6편 전체를 펼치고 접는다", () => {
    render(<CreatorAudioGuideDeck compact />);
    const grid = screen.getByTestId("audio-guide-grid");
    expect(grid.querySelectorAll("article[data-guide-id]")).toHaveLength(4);

    const toggle = screen.getByTestId("audio-guide-toggle-all");
    fireEvent.click(toggle);
    expect(grid.querySelectorAll("article[data-guide-id]")).toHaveLength(6);

    fireEvent.click(toggle);
    expect(grid.querySelectorAll("article[data-guide-id]")).toHaveLength(4);
  });

  it("접힌 Veo 연출 스터디 disclosures에서 5편 포스터를 보여 주고 재생 클릭 시에만 video+captions를 마운트한다", () => {
    const { container } = render(<CreatorAudioGuideDeck />);
    const disclosure = screen.getByTestId("veo-direction-studies-disclosure") as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    expect(container.querySelectorAll("video")).toHaveLength(0);

    const grid = screen.getByTestId("veo-direction-studies-grid");
    expect(grid.querySelectorAll("article[data-study-id]")).toHaveLength(GEMINI_VEO_STUDIES_5.length);

    const firstStudy = GEMINI_VEO_STUDIES_5[0]!;
    const playStudyBtn = screen.getByTestId(`veo-study-play-${firstStudy.id}`);
    fireEvent.click(playStudyBtn);

    const video = screen.getByTestId(`veo-study-video-${firstStudy.id}`) as HTMLVideoElement;
    expect(video.getAttribute("preload")).toBe("none");
    expect(video.hasAttribute("playsinline")).toBe(true);
    expect(video.getAttribute("src")).toBe(firstStudy.src);
    const track = video.querySelector('track[kind="captions"]');
    expect(track).toBeTruthy();
    expect(track?.getAttribute("srclang")).toBe("ko");

    fireEvent.click(playStudyBtn);
    expect(container.querySelectorAll("video")).toHaveLength(0);
  });

  it("EN 모드에서는 오디오 덱·플레이어·Veo 스터디 전체에 한글이 0자이고 LearningHome 접기 영역에도 정상 통합된다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<CreatorAudioGuideDeck />);
    fireEvent.click(screen.getByTestId(`audio-guide-play-${NOTEBOOKLM_AUDIO_GUIDES_6[0]!.id}`));
    fireEvent.click(screen.getByTestId(`veo-study-play-${GEMINI_VEO_STUDIES_5[0]!.id}`));

    expect(HAS_HANGUL_RE.test(container.textContent ?? "")).toBe(false);
    const videoTrack = container.querySelector("video track");
    expect(videoTrack?.getAttribute("srclang")).toBe("en");
    expect(HAS_HANGUL_RE.test(videoTrack?.getAttribute("label") ?? "")).toBe(false);
    expect(HAS_HANGUL_RE.test(decodeURIComponent(videoTrack?.getAttribute("src") ?? ""))).toBe(false);

    cleanup();
    useI18n.setState({ lang: "ko" });
    render(<MemoryRouter initialEntries={["/learn?view=today"]}><LearningHome /></MemoryRouter>);
    const mentor = screen.getByTestId("learning-home-mentor-chat-disclosure");
    const audioDisclosure = screen.getByTestId("learn-audio-guides-disclosure") as HTMLDetailsElement;
    expect(audioDisclosure.id).toBe("learn-audio-guides");
    expect(audioDisclosure.open).toBe(false);
    expect(mentor.compareDocumentPosition(audioDisclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("소스가 240줄 이하이며 원시 색상·transition-all·금지 과장어를 포함하지 않는다", () => {
    const candidates = [
      resolve(process.cwd(), "apps/web/src/domains/learn/CreatorAudioGuideDeck.tsx"),
      resolve(process.cwd(), "src/domains/learn/CreatorAudioGuideDeck.tsx"),
    ];
    const sourcePath = candidates.find((candidate) => existsSync(candidate)) ?? candidates[0]!;
    const source = readFileSync(sourcePath, "utf8");
    const lines = source.trimEnd().split("\n");
    expect(lines.length).toBeLessThanOrEqual(240);
    expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/u);
    expect(source).not.toMatch(/\btransition-all\b/u);
    expect(source).not.toMatch(/극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우|하는\s+것을\s+가능하게|직관적인\s+경험을\s+제공/u);
    expect(source).toContain("min-h-11");
    expect(source).toContain("grid-cols-2 gap-1.5");
    expect(source).toContain("[word-break:keep-all]");
    expect(source).toContain("tabular-nums");
  });
});
