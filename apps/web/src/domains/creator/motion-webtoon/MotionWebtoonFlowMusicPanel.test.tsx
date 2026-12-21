// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FLOW_MUSIC_16_CUES, type FlowMusicCueTrack } from "@/shared/audio/flow-music-cue-catalog";
import {
  FLOW_FOCUS_RADIO_8,
  FLOW_STINGERS_12,
  FLOW_VOCAL_OST_12,
} from "@/shared/audio/flow-music-suite-catalog";
import { useI18n } from "@/shared/lib/i18n";

import { MotionWebtoonExportPanel } from "./MotionWebtoonExportPanel";
import { MotionWebtoonFlowMusicPanel } from "./MotionWebtoonFlowMusicPanel";
import { MotionCustomBgmContext, type AudioBufferLike, type MotionCustomBgmPcm } from "./motion-webtoon-flow-music";
import { defaultCutDirection, type MotionEpisode } from "./motion-webtoon-model";

const copyTextMock = vi.hoisted(() => vi.fn(async (_text: string) => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

const BANNED_HYPE_RE = new RegExp(
  [
    ["극대", "화"], ["압도", "적"], ["혁신", "적"], ["차세", "대"], ["초격", "차"], ["독보", "적"], ["패러", "다임"],
    ["원활한\\s+", "워크플로우"], ["하는 것을 ", "가능하게"], ["직관적인 ", "경험을 제공"],
    ["Veo 3\\.", "1 Fast"], ["gfl", "ow"],
  ].map((parts) => parts.join("")).join("|"),
  "u",
);
const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/u;

function sampleEpisode(): MotionEpisode {
  return {
    id: "ep-panel-test",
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
        bgm: { sceneMood: "mystery", crossfadeSeconds: 0.5, duckingDb: -9 },
        dialogues: [{ id: "d1", text: "이 책장이 움직였어.", characterId: "c1", startOffsetSeconds: 0.3 }],
      },
    ],
  };
}

function makeFakeWavFile(name = "moonlit-lyria4.wav"): File {
  const bytes = new Uint8Array(64);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  bytes.set([0x57, 0x41, 0x56, 0x45], 8);
  return new File([bytes], name, { type: "audio/wav" });
}

function Harness({ decodeAudioData }: { readonly decodeAudioData: (data: ArrayBuffer) => Promise<AudioBufferLike> }) {
  const [customBgm, setCustomBgm] = useState<MotionCustomBgmPcm | null>(null);
  const episode = sampleEpisode();
  return (
    <MotionCustomBgmContext.Provider value={customBgm}>
      <MotionWebtoonFlowMusicPanel
        episode={episode}
        customBgmAudio={customBgm}
        onCustomBgmChange={setCustomBgm}
        decodeAudioData={decodeAudioData}
      />
      <MotionWebtoonExportPanel episode={episode} />
    </MotionCustomBgmContext.Provider>
  );
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  copyTextMock.mockReset();
  copyTextMock.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  vi.restoreAllMocks();
});

describe("MotionWebtoonFlowMusicPanel & ExportPanel context wiring", () => {
  it("copies episode score prompts, imports Flow Music audio into session memory, wires it to ExportPanel, and writes nothing to localStorage", async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const samples = new Float32Array(22050);
    const decodeAudioData = vi.fn(async (): Promise<AudioBufferLike> => ({
      sampleRate: 22050,
      duration: 12.5,
      numberOfChannels: 2,
      getChannelData: () => samples,
    }));

    render(<Harness decodeAudioData={decodeAudioData} />);

    const panel = screen.getByTestId("motion-flow-music-panel");
    panel.setAttribute("open", "");
    expect(panel.getAttribute("data-execution-mode")).toBe("plan-only");
    expect(panel.getAttribute("data-account-verified")).toBe("false");
    expect(panel.textContent).not.toMatch(BANNED_HYPE_RE);

    const banner = screen.getByTestId("motion-flow-music-banner");
    expect(banner.getAttribute("aria-hidden")).toBe("true");
    expect(banner.style.backgroundImage).toContain("/brand/atelier-editorial/ai-mode-flow-music-cue.webp");

    const details = screen.getByTestId("motion-flow-music-details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    for (const summary of panel.querySelectorAll("summary")) {
      expect(summary.className).toContain("min-h-11");
    }

    expect(screen.getByTestId("motion-flow-music-prompt-preview").textContent).toContain("달빛 서고");

    const externalLink = screen.getByRole("link", { name: /Flow Music 웹 이동/u });
    expect(externalLink.getAttribute("rel")).toContain("noopener");
    expect(externalLink.getAttribute("rel")).toContain("noreferrer");
    expect(externalLink.getAttribute("referrerpolicy")).toBe("no-referrer");

    fireEvent.click(screen.getByTestId("motion-flow-music-copy-btn"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    expect(String(copyTextMock.mock.calls[0]?.[0] ?? "")).toContain("LYRIA 4");

    // 위조된 파일 거부 검증
    const fileInput = screen.getByTestId("motion-flow-music-file-input");
    const fakeMp3 = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0])], "bad.mp3", {
      type: "audio/mpeg",
    });
    fireEvent.change(fileInput, { target: { files: [fakeMp3] } });
    expect(await screen.findByTestId("motion-flow-music-error")).toBeTruthy();
    expect(screen.queryByTestId("mw-export-custom-bgm-badge")).toBeNull();

    // 정상 WAV 임포트 -> 세션 메모리 영수증 + ExportPanel 연동 배지 표시
    fireEvent.change(fileInput, { target: { files: [makeFakeWavFile()] } });
    const receipt = await screen.findByTestId("motion-flow-music-receipt");
    expect(receipt.textContent).toContain("moonlit-lyria4.wav");
    expect(receipt.textContent).toContain("google-flow-music / lyria-4");
    expect(receipt.textContent).toContain("상업 권리 확인 필요");

    const exportBadge = screen.getByTestId("mw-export-custom-bgm-badge");
    expect(exportBadge.textContent).toContain("moonlit-lyria4.wav");

    // 볼륨 조절 & 해제
    fireEvent.change(screen.getByTestId("motion-flow-music-gain-slider"), { target: { value: "65" } });
    expect(receipt.textContent).toContain("65%");

    fireEvent.click(screen.getByTestId("motion-flow-music-clear-btn"));
    expect(screen.queryByTestId("motion-flow-music-receipt")).toBeNull();
    expect(screen.queryByTestId("mw-export-custom-bgm-badge")).toBeNull();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("mounts <audio preload=\"none\"> only after clicking preview and switches /audio/flow-cues src on mood change", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    render(
      <MotionWebtoonFlowMusicPanel
        episode={sampleEpisode()}
        customBgmAudio={null}
        onCustomBgmChange={vi.fn()}
      />,
    );

    const panel = screen.getByTestId("motion-flow-music-panel");
    panel.setAttribute("open", "");

    // 초기 렌더에서는 <audio>가 DOM에 존재하지 않아 자동 페치/마운트를 방지한다.
    expect(panel.querySelector("audio")).toBeNull();
    expect(screen.queryByTestId("motion-flow-music-preview-audio")).toBeNull();

    const cueSelect = screen.getByTestId("motion-flow-music-cue-select") as HTMLSelectElement;
    expect(cueSelect.options).toHaveLength(FLOW_MUSIC_16_CUES.length);
    expect(cueSelect.value).toBe("noir-alley");

    // 큐를 바꿔도 미리듣기 버튼을 누르기 전에는 <audio>를 마운트하지 않는다.
    fireEvent.click(screen.getByTestId("motion-flow-music-cue-chip-rofan-waltz"));
    expect(cueSelect.value).toBe("rofan-waltz");
    expect(panel.querySelector("audio")).toBeNull();

    // 미리듣기 클릭 후에만 <audio controls preload="none" src="/audio/flow-cues/...">를 마운트한다.
    const previewBtn = screen.getByTestId("motion-flow-music-preview-btn");
    expect(previewBtn.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(previewBtn);
    expect(previewBtn.getAttribute("aria-expanded")).toBe("true");

    const audio = screen.getByTestId("motion-flow-music-preview-audio") as HTMLAudioElement;
    expect(audio.hasAttribute("controls")).toBe(true);
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.getAttribute("src")).toBe("/audio/flow-cues/rofan-waltz.mp3");

    // 다른 큐로 전환 시 선택 큐 경로로 갱신된다.
    fireEvent.change(cueSelect, { target: { value: "citypop-night" } });
    const updatedAudio = screen.getByTestId("motion-flow-music-preview-audio") as HTMLAudioElement;
    expect(updatedAudio.getAttribute("preload")).toBe("none");
    expect(updatedAudio.getAttribute("src")).toBe("/audio/flow-cues/citypop-night.mp3");

    // 다시 클릭하면 <audio>를 언마운트한다.
    fireEvent.click(previewBtn);
    expect(panel.querySelector("audio")).toBeNull();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("applies the selected -14 LUFS scene BGM cue, invokes onApplyCue, and clears cleanly", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const onApplyCue = vi.fn<(cue: FlowMusicCueTrack) => void>();

    render(
      <MotionWebtoonFlowMusicPanel
        episode={sampleEpisode()}
        customBgmAudio={null}
        onCustomBgmChange={vi.fn()}
        onApplyCue={onApplyCue}
      />,
    );

    const panel = screen.getByTestId("motion-flow-music-panel");
    panel.setAttribute("open", "");
    expect(screen.queryByTestId("motion-flow-music-applied-cue")).toBeNull();

    fireEvent.click(screen.getByTestId("motion-flow-music-cue-chip-murim-duel"));
    fireEvent.click(screen.getByTestId("motion-flow-music-apply-cue-btn"));

    expect(onApplyCue).toHaveBeenCalledTimes(1);
    expect(onApplyCue.mock.calls[0]?.[0]).toMatchObject({
      id: "murim-duel",
      src: "/audio/flow-cues/murim-duel.mp3",
      lufsTarget: -14,
    });

    const appliedBadge = screen.getByTestId("motion-flow-music-applied-cue");
    expect(appliedBadge.textContent).toContain("무협 비무 대결");
    expect(appliedBadge.textContent).toContain("-14 LUFS");
    expect(screen.getByTestId("motion-flow-music-status").textContent).toContain("-14 LUFS");
    expect(panel.textContent).not.toMatch(BANNED_HYPE_RE);

    fireEvent.click(screen.getByTestId("motion-flow-music-clear-cue-btn"));
    expect(screen.queryByTestId("motion-flow-music-applied-cue")).toBeNull();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("renders zero Hangul in EN mode including preview and applied cue states", () => {
    useI18n.setState({ lang: "en" });
    render(
      <MotionWebtoonFlowMusicPanel
        episode={sampleEpisode()}
        customBgmAudio={null}
        onCustomBgmChange={vi.fn()}
      />,
    );

    const panel = screen.getByTestId("motion-flow-music-panel");
    panel.setAttribute("open", "");
    expect(panel.textContent).not.toMatch(HANGUL_RE);

    fireEvent.click(screen.getByTestId("motion-flow-music-preview-btn"));
    fireEvent.click(screen.getByTestId("motion-flow-music-apply-cue-btn"));

    expect(screen.getByTestId("motion-flow-music-preview-audio").getAttribute("src")).toBe(
      "/audio/flow-cues/noir-alley.mp3",
    );
    expect(screen.getByTestId("motion-flow-music-applied-cue").textContent).toContain("-14 LUFS");
    expect(panel.textContent).not.toMatch(HANGUL_RE);
  });

  it("switches across all 4 Flow Music categories with lazy captioned <audio>, normalized onApplyCue, and zero storage/fetch side effects", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const onApplyCue = vi.fn<(cue: FlowMusicCueTrack) => void>();

    render(
      <MotionWebtoonFlowMusicPanel
        episode={sampleEpisode()}
        customBgmAudio={null}
        onCustomBgmChange={vi.fn()}
        onApplyCue={onApplyCue}
      />,
    );

    const panel = screen.getByTestId("motion-flow-music-panel");
    panel.setAttribute("open", "");

    const catCues = screen.getByTestId("motion-flow-cat-cues");
    const catVocal = screen.getByTestId("motion-flow-cat-vocal");
    const catStingers = screen.getByTestId("motion-flow-cat-stingers");
    const catRadio = screen.getByTestId("motion-flow-cat-radio");

    for (const btn of [catCues, catVocal, catStingers, catRadio]) {
      expect(btn.className).toContain("min-h-11");
    }
    expect(catCues.getAttribute("aria-pressed")).toBe("true");
    expect(catVocal.getAttribute("aria-pressed")).toBe("false");
    expect(catCues.textContent).toContain("장면 BGM 16");
    expect(catVocal.textContent).toContain("보컬 OST 12");
    expect(catStingers.textContent).toContain("징글·환경음 12");
    expect(catRadio.textContent).toContain("포커스 라디오 8");

    const cueSelect = screen.getByTestId("motion-flow-music-cue-select") as HTMLSelectElement;

    // 보컬 OST 12: 칩 선택만으로는 <audio>를 마운트하지 않는다.
    fireEvent.click(catVocal);
    expect(catVocal.getAttribute("aria-pressed")).toBe("true");
    expect(catCues.getAttribute("aria-pressed")).toBe("false");
    expect(cueSelect.options).toHaveLength(FLOW_VOCAL_OST_12.length);
    fireEvent.click(screen.getByTestId("motion-flow-music-cue-chip-seoul-midnight-citypop"));
    expect(cueSelect.value).toBe("seoul-midnight-citypop");
    expect(panel.querySelector("audio")).toBeNull();

    // 미리듣기 클릭 시에만 <audio controls preload="none"> + <track kind="captions"> 마운트
    fireEvent.click(screen.getByTestId("motion-flow-music-preview-btn"));
    const vocalAudio = screen.getByTestId("motion-flow-music-preview-audio") as HTMLAudioElement;
    expect(vocalAudio.getAttribute("preload")).toBe("none");
    expect(vocalAudio.getAttribute("src")).toBe("/audio/flow-vocal-ost/seoul-midnight-citypop.mp3");
    const vocalTrack = vocalAudio.querySelector("track");
    expect(vocalTrack?.getAttribute("kind")).toBe("captions");
    expect(vocalTrack?.getAttribute("src")).toBe("data:text/vtt;charset=utf-8,WEBVTT");
    expect(vocalTrack?.getAttribute("srclang")).toBe("ko");
    expect(vocalTrack?.getAttribute("label")).toBe("자막");

    fireEvent.click(screen.getByTestId("motion-flow-music-apply-cue-btn"));
    expect(onApplyCue).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: "seoul-midnight-citypop",
        src: "/audio/flow-vocal-ost/seoul-midnight-citypop.mp3",
        labelKo: "한강 야경 시티팝",
        labelEn: "Amber Bridge City Pop",
        bpm: "114",
        durationSec: 45,
        lufsTarget: -14,
      }),
    );

    // 징글·환경음 12
    fireEvent.click(catStingers);
    expect(cueSelect.options).toHaveLength(FLOW_STINGERS_12.length);
    fireEvent.click(screen.getByTestId("motion-flow-music-cue-chip-bukchon-hanok-windchimes"));
    expect(screen.getByTestId("motion-flow-music-preview-audio").getAttribute("src")).toBe(
      "/audio/flow-stingers/bukchon-hanok-windchimes.mp3",
    );
    fireEvent.click(screen.getByTestId("motion-flow-music-apply-cue-btn"));
    expect(onApplyCue).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: "bukchon-hanok-windchimes",
        src: "/audio/flow-stingers/bukchon-hanok-windchimes.mp3",
        bpm: "AMB",
        durationSec: 22,
        lufsTarget: -14,
      }),
    );

    // 포커스 라디오 8
    fireEvent.click(catRadio);
    expect(cueSelect.options).toHaveLength(FLOW_FOCUS_RADIO_8.length);
    fireEvent.click(screen.getByTestId("motion-flow-music-cue-chip-night-deadline-synthwave"));
    expect(screen.getByTestId("motion-flow-music-preview-audio").getAttribute("src")).toBe(
      "/audio/flow-radio/night-deadline-synthwave.mp3",
    );
    fireEvent.click(screen.getByTestId("motion-flow-music-apply-cue-btn"));
    expect(onApplyCue).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: "night-deadline-synthwave",
        src: "/audio/flow-radio/night-deadline-synthwave.mp3",
        bpm: "108",
        durationSec: 45,
        lufsTarget: -14,
      }),
    );

    expect(panel.textContent).not.toMatch(BANNED_HYPE_RE);
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps all 4 categories and caption track Hangul-free in EN mode", () => {
    useI18n.setState({ lang: "en" });
    render(
      <MotionWebtoonFlowMusicPanel
        episode={sampleEpisode()}
        customBgmAudio={null}
        onCustomBgmChange={vi.fn()}
      />,
    );

    const panel = screen.getByTestId("motion-flow-music-panel");
    panel.setAttribute("open", "");

    expect(screen.getByTestId("motion-flow-cat-cues").textContent).toContain("Scene BGM 16");
    expect(screen.getByTestId("motion-flow-cat-vocal").textContent).toContain("Vocal OST 12");
    expect(screen.getByTestId("motion-flow-cat-stingers").textContent).toContain("Stingers & Ambience 12");
    expect(screen.getByTestId("motion-flow-cat-radio").textContent).toContain("Focus Radio 8");

    fireEvent.click(screen.getByTestId("motion-flow-music-preview-btn"));
    for (const catId of ["cues", "vocal", "stingers", "radio"] as const) {
      fireEvent.click(screen.getByTestId(`motion-flow-cat-${catId}`));
      fireEvent.click(screen.getByTestId("motion-flow-music-apply-cue-btn"));
      expect(panel.textContent).not.toMatch(HANGUL_RE);
      expect(panel.textContent).not.toMatch(BANNED_HYPE_RE);
      const track = screen.getByTestId("motion-flow-music-preview-audio").querySelector("track");
      expect(track?.getAttribute("srclang")).toBe("en");
      expect(track?.getAttribute("label")).toBe("Captions");
    }
  });
});
