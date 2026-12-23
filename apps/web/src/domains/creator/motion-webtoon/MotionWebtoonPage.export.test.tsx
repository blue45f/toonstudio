// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useToastStore } from "@/shared/lib/toast-store";

import { MotionWebtoonPage } from "./MotionWebtoonPage";
import {
  buildMotionEpisodeCueSheetCsv,
  parseMotionAspectParam,
  parseMotionRigParams,
} from "./motion-webtoon-cuesheet-csv";
import type { MotionEpisode } from "./motion-webtoon-model";

import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: vi.fn(async () => true),
}));

describe("MotionWebtoonPage rig query sync, share link, and cue-sheet CSV", () => {
  beforeEach(() => {
    useI18n.setState({ lang: "ko" });
    window.localStorage.clear();
    window.history.replaceState(null, "", "/studio/motion-webtoon");
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    useI18n.setState({ lang: "ko" });
    window.localStorage.clear();
    window.history.replaceState(null, "", "/studio/motion-webtoon");
  });

  it("parses rig/pacing/aspect query params and builds formula-safe cue-sheet CSV with focusStart/focusEnd & exportResolution", () => {
    expect(
      parseMotionRigParams("?rig=camera-shake-haptic&pacing=reduced-motion-safe"),
    ).toEqual({
      scrollRig: "camera-shake-haptic",
      syncPacing: "reduced-motion-safe",
    });
    expect(parseMotionRigParams("?rig=invalid&pacing=unknown")).toEqual({
      scrollRig: "zdepth-5layer-parallax",
      syncPacing: "scroll-velocity-1to1",
    });
    expect(parseMotionAspectParam("?aspect=9:16")).toBe("9:16");
    expect(parseMotionAspectParam("?aspect=9x16")).toBe("9:16");
    expect(parseMotionAspectParam("?aspect=unknown")).toBe("3:4");

    const episode: MotionEpisode = {
      id: "ep-92",
      titleKo: "+액션 회차",
      titleEn: "Action Episode",
      characters: [{ id: "c1", nameKo: "주인공", nameEn: "Hero", presetId: "narrator" }],
      cuts: [
        {
          id: "cut-1",
          imageUrl: "/sample.webp",
          altKo: "첫 컷",
          altEn: "First cut",
          direction: {
            cameraMove: "zoom-in",
            durationSeconds: 2.5,
            intensity: 0.7,
            easing: "ease-out",
            focusStart: { x: 0.36, y: 0.28 },
            focusEnd: { x: 0.72, y: 0.68 },
          },
          transitionIn: "fade",
          bgm: { sceneMood: "tension", crossfadeSeconds: 0.8, duckingDb: -6 },
          dialogues: [],
          sfxCues: [{ kind: "dark", atSeconds: 0.1 }],
        },
      ],
    };
    const csv = buildMotionEpisodeCueSheetCsv(
      episode,
      "spring-balloon-physics",
      "viewport-dwell-trigger",
      { aspectRatio: "9:16" },
    );
    expect(csv.startsWith("\uFEFFepisodeId,episodeTitleKo,episodeTitleEn,")).toBe(true);
    expect(csv).toContain(
      "duckingDb,sfxCueSummary,easingPreset,focusStart,focusEnd,aspectRatio,exportResolution",
    );
    expect(csv).toContain("'+액션 회차");
    expect(csv).toContain(
      "zoom-in,2.5,fade,tension,0,'-6,dark@0.10s,ease-out,36%/28%,72%/68%,9:16,720x1280",
    );
  });

  it("initializes rig/pacing/aspect from URL, copies share link, exports CSV, and keeps en Hangul-free", async () => {
    window.history.replaceState(
      null,
      "",
      "/studio/motion-webtoon?rig=camera-shake-haptic&pacing=reduced-motion-safe&aspect=9:16",
    );

    render(<MotionWebtoonPage />);

    expect(
      screen.getByTestId("motion-rea-rig-camera-shake-haptic").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByTestId("motion-rea-pacing-reduced-motion-safe").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByTestId("mw-aspect-preset-9x16").getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "회차 공유 링크 복사" }));
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(
        expect.stringContaining("aspect=9%3A16#motion-episode="),
      ),
    );

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:motion-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "공유 링크 복사됨" })).toBeTruthy();
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "링크를 복사했어요", tone: "success" });
    // 막힌 클립보드도 조용히 끝나지 않는다.
    vi.mocked(copyText).mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("menuitem", { name: /링크 복사/u }));
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ message: "링크를 복사하지 못했어요", tone: "error" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "연출 큐시트 CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    const bar = screen.getByTestId("motion-webtoon-rea-parallax-bar");
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
  });
});
