// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import {
  addTgConceptInstance,
  buildTgToTdExportPackage,
  cloneTgExploreWorkConcepts,
  compileTgConceptsToPrompt,
  exportTgStoryDocument,
  generateTgPlotSuggestionAndQuestions,
  processTgStoryCanvas,
  publishTgStoryToExplore,
  recommendTgConceptValue,
  resetTgSplitCutDescription,
  splitTgStoryIntoCuts,
  TG_AUTOSAVE_DEBOUNCE_MS,
  TG_CANVAS_MAX_CHARS,
  TG_CONCEPT_FIELD_SPECS,
  TG_COVER_IMAGE_PRESETS,
  TG_FLOATING_SPLITTER_DIMENSIONS,
  TG_STARTER_PROMPT_SAMPLES,
  TG_SUPPORTED_FONTS,
  CREATOR_PLUS_CREDIT_COSTS,
  updateTgSplitCutDescription,
} from "../story-cut-splitter-suite";

describe("Tooning Stories (TG) & Cut Splitter & TG->TD Interlock Engine", () => {
  it("이야기 편집기의 저장 간격, 글꼴, 견본, 설정 칸을 정해 둔다", () => {
    expect(CREATOR_PLUS_CREDIT_COSTS.TG_PROMPT).toBe(3);
    expect(CREATOR_PLUS_CREDIT_COSTS.TG_SPLIT_CUT).toBe(3);
    expect(CREATOR_PLUS_CREDIT_COSTS.TG_EXPORT_TO_TD_PER_CUT).toBe(5);
    expect(TG_CANVAS_MAX_CHARS).toBe(8000);
    expect(TG_AUTOSAVE_DEBOUNCE_MS).toBe(3000);
    expect(TG_FLOATING_SPLITTER_DIMENSIONS).toEqual({ widthPx: 360, heightPx: 640 });
    expect(TG_SUPPORTED_FONTS).toHaveLength(9);
    expect(TG_COVER_IMAGE_PRESETS[0]?.widthPx).toBe(844);
    expect(TG_COVER_IMAGE_PRESETS[0]?.heightPx).toBe(264);
    expect(TG_STARTER_PROMPT_SAMPLES.length).toBeGreaterThanOrEqual(4);
    expect(TG_CONCEPT_FIELD_SPECS.length).toBeGreaterThanOrEqual(4);
  });

  it("recommends gender-aware concepts and enforces maxConceptAddCnt", () => {
    const maleRec = recommendTgConceptValue("character-profile", "male", 0);
    const femaleRec = recommendTgConceptValue("character-profile", "female", 0);
    expect(maleRec).toContain("강하준");
    expect(femaleRec).toContain("엘레나");

    const genreResult1 = addTgConceptInstance([], {
      fieldId: "genre-tone",
      selectedOption: "로맨스 판타지",
      inputText: "궁중 암투",
    });
    expect(genreResult1.added).toBe(true);

    const genreResult2 = addTgConceptInstance(genreResult1.entries, {
      fieldId: "genre-tone",
      selectedOption: "현대 액션",
      inputText: "헌터 각성",
    });
    expect(genreResult2.added).toBe(false);
    expect(genreResult2.reasonKo).toContain("최대 1개");

    const prompt = compileTgConceptsToPrompt("webtoon", genreResult1.entries);
    expect(prompt).toContain("[웹툰 이야기 설정]");
    expect(compileTgConceptsToPrompt("novel", [])).toBe("[웹소설 이야기 설정]\n- 정해 둔 설정 없음");
    expect(prompt).toContain("[로맨스 판타지] 궁중 암투");
  });

  it("processes Story Canvas cut markers, highlights, and 8000-char ceiling", () => {
    const raw =
      "[C#1] 첫 번째 컷 장면입니다. ==핵심 복선== 등장!\n<cut-marker data-cut-index=\"2\">C#2</cut-marker> 두 번째 장면.";
    const processed = processTgStoryCanvas(raw);
    expect(processed.isOverLimit).toBe(false);
    expect(processed.cutMarkers).toEqual(["C#1", "C#2"]);
    expect(processed.highlights).toEqual(["핵심 복선"]);
    expect(processed.htmlPreview).toContain("<mark>핵심 복선</mark>");

    const overLimit = processTgStoryCanvas("가".repeat(8100));
    expect(overLimit.isOverLimit).toBe(true);
    expect(overLimit.normalizedText).toHaveLength(8000);
  });

  it("splits story into C#N cuts, edits/resets descriptions, and builds TG->TD 3D Studio package", () => {
    const story =
      "회귀한 황녀가 눈빛을 빛내며 속삭인다.\n-----\n강하준: \"여기서 물러설 수 없다!\" 검을 휘두르며 달려간다.";
    const split = splitTgStoryIntoCuts(story);
    expect(split.cuts).toHaveLength(2);
    expect(split.creditCost).toBe(3);
    expect(split.markedCanvasText).toContain("[C#1]");
    expect(split.markedCanvasText).toContain("-----");

    const modified = updateTgSplitCutDescription(split.cuts, 1, "수정된 1컷 지문");
    expect(modified[0]?.isModified).toBe(true);
    expect(modified[0]?.description).toBe("수정된 1컷 지문");

    const restored = resetTgSplitCutDescription(modified, 1);
    expect(restored[0]?.isModified).toBe(false);
    expect(restored[0]?.description).toContain("회귀한 황녀가");

    const tdPkg = buildTgToTdExportPackage("story-99", "회귀 황녀", split.cuts);
    expect(tdPkg.deepLinkUrl).toBe("/3d-studio?storyId=story-99");
    expect(tdPkg.totalCuts).toBe(2);
    expect(tdPkg.totalCreditCost).toBe(10); // 2 cuts * 5 credits
    expect(tdPkg.cuts[0]?.cameraShotSize).toBe("CloseUpShot");
    expect(tdPkg.cuts[1]?.cameraShotSize).toBe("FullShot");
    expect(tdPkg.cuts[1]?.cameraAngle).toBe("LowAngle");
    expect(tdPkg.cuts[1]?.characterNames).toContain("강하준");
  });

  it("exports UTF-8 text formats and clones concept data", async () => {
    const htmlExport = await exportTgStoryDocument("테스트 작품", "[C#1] 본문 ==강조==", "Html", "Pretendard");
    expect(htmlExport.hasUtf8Bom).toBe(true);
    expect(Array.from(htmlExport.content.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(htmlExport.fileName).toBe("테스트 작품.html");

    const txtExport = await exportTgStoryDocument("테스트 작품", "본문", "Txt");
    expect(txtExport.hasUtf8Bom).toBe(true);
    expect(Array.from(txtExport.content.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);

    const suggestion = generateTgPlotSuggestionAndQuestions("webtoon", "배신과 비밀", []);
    expect(suggestion.followUpQuestions).toHaveLength(3);

    const published = publishTgStoryToExplore({
      exploreId: "exp-11",
      title: "탐색 작품",
      shareType: "Multiple",
      agentCategory: "webtoon",
      concepts: [{ instanceId: "c-1", fieldId: "worldbuilding", inputText: "제국 수도" }],
      canvasText: "본문",
      promptHistory: ["프롬프트 1"],
    });
    expect(published.knowHowPrompts).toEqual(["프롬프트 1"]);

    const cloned = cloneTgExploreWorkConcepts(published);
    expect(cloned.clonedConcepts[0]?.instanceId).toBe("remake-worldbuilding-1");
  });
});
