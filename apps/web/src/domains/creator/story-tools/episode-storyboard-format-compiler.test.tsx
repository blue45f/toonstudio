// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  compileManuscriptToEpisodePlan,
  EPISODE_READING_FORMATS,
  rerollAllEpisodePanels,
  rerollSingleEpisodePanel,
} from "./episode-storyboard-format-compiler";
import { StudioEpisodeFormatCompilerCard } from "./StudioEpisodeFormatCompilerCard";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  useBilingual: () => (ko: string) => ko,
}));

afterEach(cleanup);

describe("원고·소설 → 5종 연출 포맷 컷 콘티 컴파일러 & 인물 고정 & 리롤", () => {
  it("5종 연출 포맷을 모두 지원하고 4컷 만화 선택 시 기·승·전·결 4컷으로 고정 분할한다", () => {
    expect(EPISODE_READING_FORMATS).toHaveLength(5);
    const plan = compileManuscriptToEpisodePlan({
      manuscript: "첫 문장.\n서하: \"두 번째 대사.\"\n세 번째 반전.\n네 번째 결말.\n다섯 번째 여분.",
      inputKind: "novel-prose",
      formatId: "four-cut-strip",
      genreId: "regression-fantasy",
      requestedPanelCount: 8,
      characters: [
        {
          id: "c1",
          name: "서하",
          appearanceLock: "흑발 호박색 눈",
          outfitLock: "네이비 코트",
          copyScope: "face-and-outfit-only",
        },
      ],
      locations: [{ id: "l1", name: "시계탑", atmosphereLock: "푸른 달빛" }],
      policy: {
        autoGenerateImages: false,
        enableFallbackModel: true,
        primaryModelLabel: "기본 모델",
        fallbackModelLabel: "대체 모델",
      },
    });

    expect(plan.panels).toHaveLength(4);
    expect(plan.panels[0]?.beatRoleKo).toContain("기");
    expect(plan.panels[3]?.beatRoleKo).toContain("결");
    expect(plan.panels[1]?.visualPromptKo).toContain("얼굴·의상 고정: 흑발 호박색 눈 / 네이비 코트");
    expect(plan.forecast.estimatedCreditsSavedByManualGate).toBe(16);
  });

  it("단일 컷 리롤은 선택한 컷의 시드만 변경하고 대사·나머지 컷 시드는 보존한다", () => {
    const base = compileManuscriptToEpisodePlan({
      manuscript: "1번 장면\n2번 장면\n3번 장면",
      inputKind: "dialogue-script",
      formatId: "rtl-slanted-manga",
      genreId: "modern-action",
      requestedPanelCount: 3,
      characters: [],
      locations: [],
      policy: {
        autoGenerateImages: false,
        enableFallbackModel: true,
        primaryModelLabel: "기본",
        fallbackModelLabel: "대체",
      },
    });

    const single = rerollSingleEpisodePanel(base, 2);
    expect(single.panels[0]?.variationSeed).toBe(base.panels[0]?.variationSeed);
    expect(single.panels[1]?.variationSeed).not.toBe(base.panels[1]?.variationSeed);
    expect(single.panels[1]?.rerollRevision).toBe(1);
    expect(single.panels[1]?.dialogueLineKo).toBe(base.panels[1]?.dialogueLineKo);

    const all = rerollAllEpisodePanels(single);
    expect(all.panels[0]?.rerollRevision).toBe(1);
    expect(all.panels[1]?.rerollRevision).toBe(2);
    expect(all.panels[2]?.rerollRevision).toBe(1);
  });

  it("UI 카드에서 포맷 전환, 단일 컷 리롤, 전체 페이지 리롤이 즉시 동작한다", () => {
    render(<StudioEpisodeFormatCompilerCard seedManuscript={"장면 A\n장면 B\n장면 C\n장면 D"} />);
    const card1Before = screen.getByTestId("compiled-panel-card-1").textContent;
    const card2Before = screen.getByTestId("compiled-panel-card-2").textContent;

    fireEvent.click(screen.getByTestId("reroll-panel-btn-1"));
    expect(screen.getByTestId("compiled-panel-card-1").textContent).not.toBe(card1Before);
    expect(screen.getByTestId("compiled-panel-card-2").textContent).toBe(card2Before);

    fireEvent.click(screen.getByTestId("reroll-all-panels-btn"));
    expect(screen.getByTestId("compiled-panel-card-2").textContent).not.toBe(card2Before);
  });
});
