// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MotionWebtoonPage } from "./MotionWebtoonPage";
import {
  buildMotionEpisodeCueSheetCsv,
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

  it("parses rig/pacing query params and builds formula-safe cue-sheet CSV with duckingDb & sfxCueSummary", () => {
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
          direction: { cameraMove: "zoom-in", durationSeconds: 2.5, intensity: 0.7 },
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
    );
    expect(csv.startsWith("\uFEFFepisodeId,episodeTitleKo,episodeTitleEn,")).toBe(true);
    expect(csv).toContain("duckingDb,sfxCueSummary");
    expect(csv).toContain("'+액션 회차");
    expect(csv).toContain("zoom-in,2.5,fade,tension,0,'-6,dark@0.10s");
  });

  it("initializes rig/pacing from URL, copies share link, exports CSV, and keeps en Hangul-free", async () => {
    window.history.replaceState(
      null,
      "",
      "/studio/motion-webtoon?rig=camera-shake-haptic&pacing=reduced-motion-safe",
    );

    render(<MotionWebtoonPage />);

    expect(
      screen.getByTestId("motion-rea-rig-camera-shake-haptic").getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen.getByTestId("motion-rea-pacing-reduced-motion-safe").getAttribute("aria-pressed"),
    ).toBe("true");

    const copyBtn = screen.getByTestId("motion-webtoon-copy-share-link");
    const exportBtn = screen.getByTestId("motion-webtoon-export-csv");
    expect(copyBtn.className).toContain("min-h-11");
    expect(exportBtn.className).toContain("min-h-11");

    fireEvent.click(copyBtn);
    await waitFor(() =>
      expect(copyText).toHaveBeenCalledWith(
        expect.stringContaining("#motion-episode="),
      ),
    );

    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:motion-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    fireEvent.click(exportBtn);
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    const bar = screen.getByTestId("motion-webtoon-rea-parallax-bar");
    expect(bar.textContent).not.toMatch(/[가-힣]/u);
  });
});
