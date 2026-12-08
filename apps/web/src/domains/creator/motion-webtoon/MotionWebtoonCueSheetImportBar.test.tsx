// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { MotionWebtoonCueSheetImportBar } from "./MotionWebtoonCueSheetImportBar";
import { buildMotionEpisodeCueSheetCsv } from "./motion-webtoon-cuesheet-csv";
import {
  defaultCutBgmCue,
  defaultCutDirection,
  type MotionEpisode,
} from "./motion-webtoon-model";

const SAMPLE_EP: MotionEpisode = {
  id: "ep-bar-1",
  titleKo: "큐시트 테스트",
  titleEn: "Cue-sheet test",
  characters: [],
  cuts: [
    {
      id: "cut-1",
      imageUrl: "https://example.test/1.png",
      altKo: "컷 1",
      altEn: "Cut 1",
      direction: defaultCutDirection(),
      transitionIn: "cut",
      bgm: defaultCutBgmCue(),
      dialogues: [],
    },
  ],
};

describe("MotionWebtoonCueSheetImportBar", () => {
  beforeEach(() => {
    useI18n.setState({ lang: "ko" });
  });

  afterEach(() => {
    cleanup();
    useI18n.setState({ lang: "ko" });
  });

  it("붙여넣은 큐시트 CSV를 반영하고 1클릭 되돌리기(Undo) 및 영어 모드 무한글을 보장한다", () => {
    const onApplyImport = vi.fn();

    const csv = buildMotionEpisodeCueSheetCsv(
      SAMPLE_EP,
      "zdepth-5layer-parallax",
      "scroll-velocity-1to1",
      { aspectRatio: "3:4" },
    ).replace(
      "1,cut-1,zoom-in,6,cut,daily,0,0,none,ease-in-out,50%/50%,50%/50%,3:4,720x960",
      "1,cut-1,shake,4,flash,battle,0,'-6,impact@0.10s,linear,30%/25%,70%/75%,9:16,720x1280",
    );

    const { rerender } = render(
      <MotionWebtoonCueSheetImportBar
        episode={SAMPLE_EP}
        aspectRatio="3:4"
        onApplyImport={onApplyImport}
      />,
    );

    expect(screen.getByLabelText("큐시트 CSV 파일 가져오기").getAttribute("type")).toBe("file");
    fireEvent.change(screen.getByTestId("mw-cuesheet-paste-textarea"), {
      target: { value: csv },
    });
    fireEvent.click(screen.getByTestId("mw-cuesheet-paste-apply-btn"));

    expect(onApplyImport).toHaveBeenCalledTimes(1);
    const firstPayload = onApplyImport.mock.calls[0]?.[0];
    expect(firstPayload.importedAspectRatio).toBe("9:16");
    expect(firstPayload.episode.cuts[0].direction.cameraMove).toBe("shake");
    expect(firstPayload.episode.cuts[0].direction.focusStart).toEqual({ x: 0.3, y: 0.25 });

    fireEvent.click(screen.getByTestId("mw-cuesheet-import-undo-btn"));
    expect(onApplyImport).toHaveBeenCalledTimes(2);
    expect(onApplyImport.mock.calls[1]?.[0].episode).toBe(SAMPLE_EP);
    expect(onApplyImport.mock.calls[1]?.[0].importedAspectRatio).toBe("3:4");

    act(() => {
      useI18n.setState({ lang: "en" });
    });
    rerender(
      <MotionWebtoonCueSheetImportBar
        episode={SAMPLE_EP}
        aspectRatio="3:4"
        onApplyImport={onApplyImport}
      />,
    );
    expect(screen.getByTestId("mw-cuesheet-import-bar").textContent).not.toMatch(/[가-힣]/u);
    expect(screen.getByLabelText("Import cue-sheet CSV file").getAttribute("type")).toBe("file");
  });
});
