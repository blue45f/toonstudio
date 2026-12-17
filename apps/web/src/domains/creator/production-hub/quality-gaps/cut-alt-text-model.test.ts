import { describe, expect, it } from "vitest";

import {
  buildDialogueScript,
  buildDialogueScriptLines,
  evaluateCutAltText,
  summarizeAltTextCoverage,
  summarizeDialogueScript,
  type CutAltTextInput,
} from "./cut-alt-text-model";

function cut(partial: Partial<CutAltTextInput> & { cutId: string }): CutAltTextInput {
  return { label: partial.cutId, dialogueLines: [], ...partial };
}

const cuts: CutAltTextInput[] = [
  cut({
    cutId: "c1",
    label: "1컷",
    altText: "달빛 아래 기사단이 성문 앞에 서 있다.",
    dialogueLines: [
      { kind: "stage-direction", text: "성문이 천천히 열린다." },
      { kind: "dialogue", speaker: "루나", text: "드디어 도착했어요." },
      { kind: "sound-effect", text: "끼이익" },
    ],
  }),
  cut({
    cutId: "c2",
    label: "2컷",
    dialogueLines: [
      { kind: "narration", text: "그날 밤, 맹세가 시작됐다." },
      { kind: "dialogue", text: "누구냐!" },
    ],
  }),
  cut({ cutId: "c3", label: "3컷", decorative: true }),
  cut({ cutId: "c4", label: "4컷", altText: "짧음" }),
];

describe("컷 대체텍스트 완성도 검사", () => {
  it("충분한 대체텍스트는 complete, 없으면 missing이다", () => {
    expect(evaluateCutAltText(cuts[0] as CutAltTextInput).status).toBe("complete");
    const missing = evaluateCutAltText(cuts[1] as CutAltTextInput);
    expect(missing.status).toBe("missing");
    expect(missing.findings[0]?.severity).toBe("error");
  });

  it("장식 컷은 비어 있어도 누락으로 세지 않는다", () => {
    const result = evaluateCutAltText(cuts[2] as CutAltTextInput);
    expect(result.status).toBe("decorative");
    expect(result.findings).toHaveLength(0);
  });

  it("너무 짧거나 컷 이름과 똑같으면 needs-review다", () => {
    const short = evaluateCutAltText(cuts[3] as CutAltTextInput);
    expect(short.status).toBe("needs-review");
    expect(short.findings.map((finding) => finding.code)).toContain("alt-too-short");

    const sameAsLabel = evaluateCutAltText(
      cut({ cutId: "c5", label: "아주 긴 컷 이름입니다", altText: "아주 긴 컷 이름입니다" }),
    );
    expect(sameAsLabel.findings.map((finding) => finding.code)).toEqual(["alt-equals-label"]);

    const noShortCheck = evaluateCutAltText(cuts[3] as CutAltTextInput, { minRecommendedLength: 0 });
    expect(noShortCheck.status).toBe("complete");
  });

  it("회차 전체 완성도와 누락 컷 목록을 집계한다", () => {
    const summary = summarizeAltTextCoverage(cuts);
    expect(summary.totalCuts).toBe(4);
    expect(summary.completeCount).toBe(1);
    expect(summary.decorativeCount).toBe(1);
    expect(summary.needsReviewCount).toBe(1);
    expect(summary.missingCutIds).toEqual(["c2"]);
    // 장식 컷을 뺀 3컷 중 2컷에 대체텍스트가 있다.
    expect(summary.coverageRatio).toBeCloseTo(2 / 3);
  });

  it("셀 컷이 없으면 비율을 지어내지 않고 null이다", () => {
    expect(summarizeAltTextCoverage([]).coverageRatio).toBeNull();
    expect(summarizeAltTextCoverage([cut({ cutId: "d", decorative: true })]).coverageRatio).toBeNull();
  });
});

describe("대사 스크립트 내보내기", () => {
  it("화자·지문·내레이션·효과음을 구분해 내보낸다", () => {
    const script = buildDialogueScript(cuts.slice(0, 2), { title: "1화 스크립트" });
    expect(script).toBe(
      [
        "1화 스크립트",
        "",
        "[1컷]",
        "(성문이 천천히 열린다.)",
        "루나: 드디어 도착했어요.",
        "효과음: 끼이익",
        "",
        "[2컷]",
        "내레이션: 그날 밤, 맹세가 시작됐다.",
        "화자 미상: 누구냐!",
      ].join("\n"),
    );
  });

  it("대사 없는 컷은 기본으로 건너뛰고, 옵션을 켜면 남긴다", () => {
    expect(buildDialogueScriptLines(cuts)).not.toContain("[3컷]");
    const withEmpty = buildDialogueScriptLines(cuts, { includeEmptyCuts: true });
    expect(withEmpty).toContain("[3컷]");
    expect(withEmpty).toContain("(장식 컷)");
    expect(withEmpty).toContain("(대사 없음)");
  });

  it("대체텍스트를 함께 내보내면 없는 컷은 없다고 적는다", () => {
    const lines = buildDialogueScriptLines(cuts.slice(0, 2), { includeAltText: true });
    expect(lines).toContain("(대체텍스트) 달빛 아래 기사단이 성문 앞에 서 있다.");
    expect(lines).toContain("(대체텍스트 없음)");
  });

  it("장식 컷은 스크립트에 남을 때 늘 (장식 컷)으로 적는다", () => {
    const decorative = cut({ cutId: "d1", label: "장식", decorative: true });
    const decorativeWithDialogue = cut({
      cutId: "d2",
      label: "장식 대사",
      decorative: true,
      dialogueLines: [{ kind: "sound-effect", text: "반짝" }],
    });

    // 기본값에서는 대사 없는 컷과 함께 건너뛴다.
    expect(buildDialogueScriptLines([decorative])).toEqual([]);
    // 빈 컷을 남기면 (대사 없음)이 아니라 (장식 컷)이다.
    expect(buildDialogueScriptLines([decorative], { includeEmptyCuts: true })).toEqual([
      "[장식]",
      "(장식 컷)",
    ]);
    // 대체텍스트를 함께 내보내도 (대체텍스트 없음)이 아니라 (장식 컷)이다.
    expect(buildDialogueScriptLines([decorative], { includeAltText: true })).toEqual([
      "[장식]",
      "(장식 컷)",
    ]);
    expect(
      buildDialogueScriptLines([decorative], { includeAltText: true, includeEmptyCuts: true }),
    ).toEqual(["[장식]", "(장식 컷)"]);
    // 대사가 있는 장식 컷도 대체텍스트 줄은 (장식 컷)이다.
    expect(buildDialogueScriptLines([decorativeWithDialogue], { includeAltText: true })).toEqual([
      "[장식 대사]",
      "(장식 컷)",
      "효과음: 반짝",
    ]);
    // 영어 스크립트도 같은 자리에서 장식 컷임을 적는다.
    expect(
      buildDialogueScriptLines([decorative], { locale: "en", includeEmptyCuts: true }),
    ).toEqual(["[장식]", "(Decorative cut)"]);
    expect(
      buildDialogueScriptLines([decorative], { locale: "en", includeAltText: true }),
    ).toEqual(["[장식]", "(Decorative cut)"]);
  });

  it("컷 머리글을 끄고 빈 대사 줄을 건너뛴다", () => {
    const lines = buildDialogueScriptLines(
      [
        cut({
          cutId: "c9",
          label: "9컷",
          dialogueLines: [
            { kind: "dialogue", speaker: "루나", text: "  " },
            { kind: "dialogue", speaker: "루나", text: "가요." },
          ],
        }),
      ],
      { includeCutLabels: false },
    );
    expect(lines).toEqual(["루나: 가요."]);
  });

  it("스크립트 요약에서 대사 없는 컷과 화자 미상 줄을 센다", () => {
    const summary = summarizeDialogueScript(cuts);
    expect(summary.totalCuts).toBe(4);
    expect(summary.cutsWithDialogue).toBe(2);
    expect(summary.cutsWithoutDialogueIds).toEqual(["c3", "c4"]);
    expect(summary.unknownSpeakerLineCount).toBe(1);
    expect(summary.script).toContain("[1컷]");
  });

  it("finding 문구는 컷 이름을 자리표시로 분리한다", () => {
    const missing = evaluateCutAltText(cut({ cutId: "c7", label: "비밀 컷 이름" }));
    expect(missing.findings[0]?.detail.ko).toBe("{label}에 대체텍스트가 없어요.");
    expect(missing.findings[0]?.detail.ko).not.toContain("비밀 컷 이름");
    expect(missing.findings[0]?.detailValues).toEqual({ label: "비밀 컷 이름" });

    const short = evaluateCutAltText(cut({ cutId: "c8", label: "8컷", altText: "짧음" }));
    expect(short.findings[0]?.detail.ko).toContain("{length}자");
    expect(short.findings[0]?.detailValues).toEqual({ label: "8컷", length: 2 });
  });

  it("locale이 영어면 스크립트 고정 문구를 영어로 낸다", () => {
    const lines = buildDialogueScriptLines(cuts.slice(0, 2), {
      locale: "en-US",
      includeAltText: true,
      includeEmptyCuts: true,
    });
    expect(lines).toContain("(Alt text) 달빛 아래 기사단이 성문 앞에 서 있다.");
    expect(lines).toContain("(No alt text)");
    expect(lines).toContain("Unknown speaker: 누구냐!");
    expect(lines).toContain("Narration: 그날 밤, 맹세가 시작됐다.");
    expect(lines).toContain("Sound effect: 끼이익");

    expect(buildDialogueScriptLines(cuts, { locale: "en", includeEmptyCuts: true })).toContain(
      "(No dialogue)",
    );
    // locale을 주지 않으면 기존 한국어 문구를 유지한다.
    expect(buildDialogueScriptLines(cuts.slice(1, 2))).toContain("화자 미상: 누구냐!");
  });
});
