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

function fourPanels(manuscript: string) {
  return compileManuscriptToEpisodePlan({
    manuscript, inputKind: "dialogue-script", formatId: "four-cut-strip", genreId: "modern-action",
    characters: [{ id: "a", name: "유리", appearanceLock: "갈색 눈", outfitLock: "코트", copyScope: "face-and-outfit-only" }],
    locations: [{ id: "s", name: "광장", atmosphereLock: "노을" }],
    policy: { autoGenerateImages: false, enableFallbackModel: false, primaryModelLabel: "기본", fallbackModelLabel: "대체" },
  });
}

describe("원고·소설 → 5종 연출 포맷 컷 콘티 컴파일러 & 인물 고정 & 리롤", () => {
  it.each([0, 1, 2, 3])("원문 %i행은 나머지를 빈 컷으로 남기고 시드 재추첨과 예상 비용에서 제외한다", (count) => {
    const lines = ["유리： “기다려!”", "지민: 무슨 일이야?", "유리: 가방을 두고 왔어."].slice(0, count);
    const plan = fourPanels(lines.join("\n") || " \n\t ");
    expect(plan.panels).toHaveLength(4);
    expect(plan.panels.slice(0, count).map((panel) => panel.dialogueLineKo)).toEqual(lines);
    const rerolled = rerollAllEpisodePanels(plan);
    for (const panel of plan.panels.slice(count)) {
      expect(panel).toMatchObject({ isBlank: true, sceneActionKo: "", dialogueLineKo: "", visualPromptKo: "",
        matchedCharacters: [], matchedLocation: null, balloonCharCount: 0 });
      expect(rerolled.panels[panel.panelNumber - 1]).toBe(panel);
    }
    expect(plan.forecast.estimatedCreditsSavedByManualGate).toBe(count * 4);
    expect(plan.compiledMarkdown.match(/빈 컷/gu)).toHaveLength(4 - count);
    expect(plan.compiledMarkdown).not.toContain("정적만 흐르는 공간");
  });

  it("화자가 명시된 한 줄은 마침표가 여러 개여도 대사를 임의로 잘라 빈 컷을 채우지 않는다", () => {
    const speech = "유리: 「잠깐. 이걸 봐.」";
    expect(fourPanels(speech).panels.map((panel) => panel.dialogueLineKo)).toEqual([speech, "", "", ""]);
  });

  it("한 컷에 두 화자의 대사가 배치되면 원본 표기와 각 발화의 줄 경계를 보존한다", () => {
    const plan = fourPanels("첫 장면\n다음 장면\n문이 열린다\n유리: 안녕.\n지민： “반가워!”");
    expect(plan.panels[3]?.dialogueLineKo).toBe("유리: 안녕.\n지민： “반가워!”");
    expect(plan.compiledMarkdown).toMatch(/유리: 안녕\.\n- 말풍선 대사 .*지민： “반가워!”/u);
    expect(rerollAllEpisodePanels(plan).panels[3]?.dialogueLineKo).toBe(plan.panels[3]?.dialogueLineKo);
    const sentence = "가".repeat(27);
    const pair = fourPanels(`첫 장면\n다음 장면\n마지막 장면\n유리: ${sentence}\n지민: ${sentence}`);
    expect(pair.panels[3]?.balloonWithinMobileLimit).toBe(true);
  });

  it("4컷 편집기에서 원문을 지우고 다시 채워도 비어 있는 컷에 생성용 문구나 리롤 버튼이 생기지 않는다", () => {
    render(<StudioEpisodeFormatCompilerCard seedManuscript="유리: 안녕!" />);
    fireEvent.change(screen.getByLabelText("표현 포맷 선택 (5종)"), { target: { value: "four-cut-strip" } });
    const source = screen.getByLabelText("분할할 웹소설·시놉시스·대본 원문");
    expect(screen.getAllByText(/빈 컷 ·/u)).toHaveLength(3);
    fireEvent.change(source, { target: { value: "  " } });
    expect(screen.getAllByText(/빈 컷 ·/u)).toHaveLength(4);
    expect(screen.getByTestId("reroll-all-panels-btn").hasAttribute("disabled")).toBe(true);
    fireEvent.change(source, { target: { value: "유리: 안녕!\n지민: 반가워!" } });
    expect(screen.getByTestId("compiled-panel-card-2").textContent).toContain("지민: 반가워!");
    expect(screen.queryByTestId("reroll-panel-btn-3")).toBeNull();
    expect(screen.getByTestId("reroll-all-panels-btn").hasAttribute("disabled")).toBe(false);
  });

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
