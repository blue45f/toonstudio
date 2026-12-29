// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ReverseWorldviewReport } from "../storyworld/reverse-analysis/reverse-analysis-types";
import { clearReverseWorldviewReport, saveReverseWorldviewReport } from "../storyworld/reverse-analysis/reverse-worldview-report-store";
import { splitStudioGlossaryText, STUDIO_TRANSLATION_MEMORY_MAX_GLOSSARY_RULES } from "../studio-translation-glossary";

import { StudioDialogueGlossaryEditor } from "./StudioDialogueGlossaryEditor";
import {
  bindReverseWorldviewToGlossary,
  loadSavedReverseWorldviewReport,
  parseReverseWorldviewReportJson,
  REVERSE_WORLDVIEW_REPORT_STORAGE_KEY,
} from "./studio-worldview-glossary-binding";

function makeSampleReport(): ReverseWorldviewReport {
  return {
    projectTitle: "검은 별의 기록",
    generatedAtIso: "2026-12-28T00:00:00.000Z",
    episodeCount: 5,
    totalChars: 12000,
    characters: [
      {
        id: "c1",
        name: "강민수",
        aliases: ["민수", "검은 매"],
        mentionCount: 40,
        dialogueLineCount: 25,
        episodeNumbers: [1, 2, 3],
        basis: "measured",
        evidence: [],
      },
      {
        id: "c2",
        name: "서지연",
        aliases: [],
        mentionCount: 28,
        dialogueLineCount: 19,
        episodeNumbers: [1, 2],
        basis: "measured",
        evidence: [],
      },
    ],
    relations: [],
    locations: [
      { id: "l1", name: "은빛 탑", kind: "location", count: 4, episodeNumbers: [1, 2], basis: "measured", evidence: [] },
      { id: "l2", name: "뒷골목", kind: "location", count: 1, episodeNumbers: [2], basis: "measured", evidence: [] },
    ],
    factions: [
      { id: "f1", name: "백야 기사단", kind: "faction", count: 6, episodeNumbers: [1, 3], basis: "measured", evidence: [] },
    ],
    props: [
      { id: "p1", name: "성좌의 나침반", kind: "prop", count: 3, episodeNumbers: [1, 4], basis: "measured", evidence: [] },
    ],
    timeline: [],
    foreshadows: [],
    conflicts: [],
    voiceFingerprints: [
      {
        characterId: "c1",
        characterName: "강민수",
        lineCount: 25,
        averageLengthChars: 18,
        dominantRegister: "banmal",
        registerCounts: { banmal: 20, haeyo: 2, hapsyo: 0, haoche: 0, archaic: 0, neutral: 3 },
        registerRatios: { banmal: 0.8, haeyo: 0.08, hapsyo: 0, haoche: 0, archaic: 0, neutral: 0.12 },
        topEndings: [{ term: "~야", count: 9 }, { term: "~지", count: 5 }],
        addressTerms: [{ term: "누나", count: 4 }, { term: "단장", count: 2 }],
        signatureWords: [],
        suggestedForbiddenWords: [],
        basis: "measured",
        sampleQuotes: [],
      },
      {
        characterId: "c2",
        characterName: "서지연",
        lineCount: 19,
        averageLengthChars: 22,
        dominantRegister: "hapsyo",
        registerCounts: { banmal: 0, haeyo: 3, hapsyo: 14, haoche: 0, archaic: 0, neutral: 2 },
        registerRatios: { banmal: 0, haeyo: 0.16, hapsyo: 0.74, haoche: 0, archaic: 0, neutral: 0.1 },
        topEndings: [{ term: "~습니다", count: 10 }],
        addressTerms: [{ term: "민수 씨", count: 6 }],
        signatureWords: [],
        suggestedForbiddenWords: [],
        basis: "measured",
        sampleQuotes: [],
      },
    ],
    directingDna: {
      episodeCount: 5,
      averageCutsPerEpisode: 42,
      cutCountBasis: "measured",
      totalDialogueChars: 5400,
      averageBalloonChars: 21,
      averageSentenceChars: 16,
      actionRatio: 0.3,
      dialogueRatio: 0.6,
      silenceRatio: 0.1,
      shotTagDistribution: [],
      cliffhangerDistribution: [],
      episodes: [],
    },
    directingPromptHint: "",
    warnings: [],
    aiEnrichment: null,
  };
}

afterEach(() => {
  cleanup();
  clearReverseWorldviewReport();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("studio-worldview-glossary-binding", () => {
  it("localStorage에 저장된 역세계관 보고서와 래핑 JSON을 방어적으로 읽고 깨진 JSON은 null을 반환한다", () => {
    expect(loadSavedReverseWorldviewReport(localStorage)).toBeNull();
    localStorage.setItem(REVERSE_WORLDVIEW_REPORT_STORAGE_KEY, "{broken-json");
    expect(loadSavedReverseWorldviewReport(localStorage)).toBeNull();
    expect(parseReverseWorldviewReportJson({ unrelated: true })).toBeNull();

    localStorage.setItem(
      REVERSE_WORLDVIEW_REPORT_STORAGE_KEY,
      JSON.stringify({ savedAt: "2026-12-28", report: makeSampleReport() }),
    );
    const loaded = loadSavedReverseWorldviewReport(localStorage);
    expect(loaded?.projectTitle).toBe("검은 별의 기록");
    expect(loaded?.characters).toHaveLength(2);
  });

  it("localStorage 저장이 실패해도 기본 읽기 경로는 보고서 저장소의 메모리 캐시 최신 보고서를 용어집에 반영한다", () => {
    const stale = makeSampleReport();
    localStorage.setItem(REVERSE_WORLDVIEW_REPORT_STORAGE_KEY, JSON.stringify(stale));

    const fresh: ReverseWorldviewReport = {
      ...makeSampleReport(),
      projectTitle: "새 분석 보고서",
      characters: [
        {
          id: "c-fresh",
          name: "한도윤",
          aliases: ["도윤"],
          mentionCount: 15,
          dialogueLineCount: 9,
          episodeNumbers: [1],
          basis: "measured",
          evidence: [],
        },
      ],
    };
    const quotaError = new DOMException("quota exceeded", "QuotaExceededError");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw quotaError;
    });
    const saveResult = saveReverseWorldviewReport(fresh);
    expect(saveResult.persistedToStorage).toBe(false);

    const loaded = loadSavedReverseWorldviewReport();
    expect(loaded?.projectTitle).toBe("새 분석 보고서");
    expect(loaded?.characters.map((c) => c.name)).toEqual(["한도윤"]);

    const bound = bindReverseWorldviewToGlossary({ currentGlossary: "" });
    expect(bound.ok).toBe(true);
    expect(bound.glossaryText).toContain("한도윤:");
    expect(bound.glossaryText).not.toContain("강민수:");
  });

  it("다른 탭에서 localStorage 보고서를 저장·삭제하면 구독 없이도 용어집 바인딩 읽기에 즉시 반영된다", () => {
    const first = makeSampleReport();
    expect(saveReverseWorldviewReport(first).persistedToStorage).toBe(true);
    const firstBound = bindReverseWorldviewToGlossary({ currentGlossary: "" });
    expect(firstBound.ok).toBe(true);
    expect(firstBound.glossaryText).toContain("강민수:");

    const updated: ReverseWorldviewReport = {
      ...makeSampleReport(),
      projectTitle: "다른 탭 새 분석",
      characters: [
        {
          id: "c-tab2",
          name: "윤서아",
          aliases: [],
          mentionCount: 20,
          dialogueLineCount: 12,
          episodeNumbers: [1],
          basis: "measured",
          evidence: [],
        },
      ],
    };
    localStorage.setItem(REVERSE_WORLDVIEW_REPORT_STORAGE_KEY, JSON.stringify(updated));
    const secondBound = bindReverseWorldviewToGlossary({ currentGlossary: "" });
    expect(secondBound.ok).toBe(true);
    expect(secondBound.sourceTitle).toBe("다른 탭 새 분석");
    expect(secondBound.glossaryText).toContain("윤서아:");
    expect(secondBound.glossaryText).not.toContain("강민수:");

    localStorage.removeItem(REVERSE_WORLDVIEW_REPORT_STORAGE_KEY);
    expect(loadSavedReverseWorldviewReport()).toBeNull();
    expect(bindReverseWorldviewToGlossary({ currentGlossary: "" }).ok).toBe(false);
  });

  it("기존 사용자 규칙은 대소문자 무시로 보존하고 인물 카드 번역은 원문: 번역명, 미정 항목은 원문:과 말투 메모로 합친다", () => {
    const res = bindReverseWorldviewToGlossary({
      currentGlossary: "강민수: Kang Min-su\n# 기존 작가 메모",
      report: makeSampleReport(),
      characterTranslations: {
        서지연: "Seo Jiyeon",
        "백야 기사단": "White Night Knights",
      },
    });

    expect(res.ok).toBe(true);
    expect(res.reason).toBe("bound");
    expect(res.preservedRuleCount).toBe(1);
    expect(res.addedMemoCount).toBe(2);

    const parts = splitStudioGlossaryText(res.glossaryText);
    const bySource = new Map(parts.rules.map((r) => [r.sourceTerm, r.targetTerm]));
    // 기존 사용자 규칙은 절대 덮어쓰지 않는다.
    expect(bySource.get("강민수")).toBe("Kang Min-su");
    // 인물 카드 번역이 있는 항목은 정본으로 채운다.
    expect(bySource.get("서지연")).toBe("Seo Jiyeon");
    expect(bySource.get("백야 기사단")).toBe("White Night Knights");
    // 정본이 없는 항목은 빈 targetTerm(`원문:`)으로 추가한다.
    expect(bySource.get("은빛 탑")).toBe("");
    expect(bySource.get("성좌의 나침반")).toBe("");
    // 말투·호칭 메모 줄은 규칙으로 오인되지 않고 memoLines로 안전하게 왕복한다.
    expect(parts.memoLines).toContain("# 기존 작가 메모");
    expect(parts.memoLines.some((m) => m.includes("강민수") && m.includes("반말") && m.includes("누나"))).toBe(true);
    expect(parts.memoLines.some((m) => m.includes("서지연") && m.includes("하십시오체") && m.includes("민수 씨"))).toBe(true);

    // 같은 보고서를 다시 바인딩하면 중복 없이 no_changes다.
    const second = bindReverseWorldviewToGlossary({
      currentGlossary: res.glossaryText,
      report: makeSampleReport(),
    });
    expect(second.ok).toBe(true);
    expect(second.reason).toBe("no_changes");
    expect(second.glossaryText).toBe(res.glossaryText);
  });

  it("규칙 수가 160개 상한을 넘지 않도록 자르고 truncatedRuleCount를 보고한다", () => {
    const hugeReport: ReverseWorldviewReport = {
      ...makeSampleReport(),
      characters: Array.from({ length: 180 }, (_, idx) => ({
        id: `c-${idx}`,
        name: `인물${idx + 1}`,
        aliases: [],
        mentionCount: 180 - idx,
        dialogueLineCount: 1,
        episodeNumbers: [1],
        basis: "measured",
        evidence: [],
      })),
    };
    const res = bindReverseWorldviewToGlossary({
      currentGlossary: "기존용어: Existing",
      report: hugeReport,
    });
    const parts = splitStudioGlossaryText(res.glossaryText);
    expect(parts.rules).toHaveLength(STUDIO_TRANSLATION_MEMORY_MAX_GLOSSARY_RULES);
    expect(res.truncatedRuleCount).toBeGreaterThan(0);
  });

  it("StudioDialogueGlossaryEditor의 역세계관 용어집 자동 바인딩 버튼이 localStorage 보고서를 반영한다", () => {
    const onGlossaryChange = vi.fn();
    const { rerender } = render(
      createElement(StudioDialogueGlossaryEditor, {
        glossary: "강민수: Min-su",
        onGlossaryChange,
      }),
    );

    const bindButton = screen.getByRole("button", { name: "역세계관 용어집 자동 바인딩" });
    expect(bindButton.className).toContain("min-h-11");

    // 보고서가 없을 때는 안내 문구만 띄우고 기존 용어집을 건드리지 않는다.
    fireEvent.click(bindButton);
    expect(onGlossaryChange).not.toHaveBeenCalled();
    expect(screen.getByText(/저장된 역세계관 분석 결과가 아직 없어요/)).toBeTruthy();

    localStorage.setItem(REVERSE_WORLDVIEW_REPORT_STORAGE_KEY, JSON.stringify(makeSampleReport()));
    fireEvent.click(bindButton);
    expect(onGlossaryChange).toHaveBeenCalledTimes(1);
    const updated = onGlossaryChange.mock.calls[0]![0] as string;
    expect(updated).toContain("강민수: Min-su");
    expect(updated).toContain("백야 기사단:");
    expect(updated).toContain("은빛 탑:");

    // 규칙 행 모드에서도 바인딩된 항목을 확인할 수 있다.
    rerender(
      createElement(StudioDialogueGlossaryEditor, {
        glossary: updated,
        onGlossaryChange,
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "규칙 행" }));
    expect((screen.getByLabelText("1번째 규칙 원문 표기") as HTMLInputElement).value).toBe("강민수");
  });
});
