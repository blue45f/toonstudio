import { describe, expect, it } from "vitest";

import { STORYWORLD_DEMO_PROJECT, type StoryworldProject } from "../studio-storyworld-causality";
import { parseEpisodeSourcesFromText } from "./reverse-episode-parser";
import { analyzeReverseWorldview } from "./reverse-style-dna-extractor";
import {
  computeLevenshteinDistance,
  evaluateReverseContinuityGuardrail,
} from "./reverse-continuity-guardrail";

const CANON_SERIES_SCRIPT = `
1화: 옥상의 열쇠
장소: 학교 옥상
컷 1
서준: "열쇠는 왜 숨긴 거야? 빨리 말해."
서준: "이 열쇠는 절대 넘길 수 없어. 꼭 지켜야 해."
유나: "선배, 비밀이니까 아직 기다려 주세요."
유나: "선배, 지금은 위험해요. 함께 돌아가요."
[소품: 열쇠]

2화: 추락과 파손
장소: 항구 창고
컷 1
서준: "민호가 사망했어. 그리고 열쇠가 부서졌어."
민호: "아니, 나는 회상 아니야."
유나: "선배, 열쇠의 정체가 여기서 드러났어요."
[소품: 열쇠]

3화: 새로운 단서
장소: 중앙 도서관
컷 1
서준: "이 은색 반지가 단서야."
유나: "선배, 그 반지는 소중히 보관해야 해요."
[소품: 반지]
`.trim();

function buildCanonReport() {
  const seedProject: StoryworldProject = {
    ...STORYWORLD_DEMO_PROJECT,
    id: "guardrail-fixture",
    title: "옥상 사건",
    characters: [
      { id: "char-seojun", name: "서준", aliases: ["한서준"] },
      { id: "char-yuna", name: "유나", aliases: ["최유나"] },
      { id: "char-minho", name: "민호" },
    ],
    scenes: [],
    facts: [],
  };
  return analyzeReverseWorldview(parseEpisodeSourcesFromText(CANON_SERIES_SCRIPT, "옥상 사건"), {
    projectTitle: "옥상 사건",
    seedProject,
  });
}

describe("reverse-continuity-guardrail", () => {
  it("말투 어조 이탈, 금지어 후보, 호칭 이탈, 과밀 말풍선 길이를 모두 감지한다", () => {
    const report = buildCanonReport();
    const result = evaluateReverseContinuityGuardrail({
      report,
      targetEpisodeNumber: 4,
      draftText: [
        '서준: "지금 즉시 보고하겠습니다."',
        '유나: "형님, ㅋㅋ 이건 말도 안 돼요."',
        '유나: "야, 당장 내려와요."',
        '서준: "이 긴 대사는 모바일 화면에서 한 말풍선에 다 담기에는 너무 길어서 두 개로 반드시 나눠야 읽기 편해져."',
      ].join("\n"),
    });

    const speechIssues = result.issues.filter((item) => item.kind === "speech-style-drift");
    expect(speechIssues.some((item) => item.speakerName === "서준" && item.titleKo.includes("말투 어조 이탈"))).toBe(true);
    expect(speechIssues.some((item) => item.speakerName === "서준" && item.titleKo.includes("금지어"))).toBe(true);
    expect(speechIssues.some((item) => item.speakerName === "유나" && item.titleKo.includes("호칭 이탈") && item.detailKo.includes("형님"))).toBe(true);
    expect(speechIssues.some((item) => item.speakerName === "유나" && item.titleKo.includes("금지어") && item.detailKo.includes("ㅋㅋ"))).toBe(true);
    expect(speechIssues.some((item) => item.speakerName === "유나" && item.titleKo.includes("호칭 이탈 의심"))).toBe(true);
    expect(speechIssues.some((item) => item.titleKo.includes("말풍선 글자 수 과밀") && item.suggestionKo.includes("분할 제안"))).toBe(true);
  });

  it("사망 인물 무회상 발화, 파손 소품 재등장, 후속 회차 소품 조기 등장, 회수 복선 재개방을 근거와 함께 잡는다", () => {
    const report = buildCanonReport();

    // 4화 초고: 사망 인물(2화 사망 민호) 무회상 발화 + 파손 소품(2화 파손 열쇠) 재등장 + 회수 완료 복선(열쇠) 재개방
    const ep4Result = evaluateReverseContinuityGuardrail({
      report,
      targetEpisodeNumber: 4,
      draftText: [
        '민호: "내가 돌아왔어."',
        '서준: "열쇠를 꺼내 문을 열었어."',
        '유나: "열쇠의 정체가 아직도 의문이에요?"',
      ].join("\n"),
    });

    const deceasedIssue = ep4Result.issues.find(
      (item) => item.kind === "timeline-or-prop-conflict" && item.titleKo.includes("사망·퇴장"),
    );
    expect(deceasedIssue?.severity).toBe("error");
    expect(deceasedIssue?.evidence.length).toBeGreaterThan(0);

    const destroyedPropIssue = ep4Result.issues.find(
      (item) => item.kind === "timeline-or-prop-conflict" && item.titleKo.includes("소실·파손 소품 '열쇠'"),
    );
    expect(destroyedPropIssue?.severity).toBe("error");
    expect(destroyedPropIssue?.evidence[0]?.episodeNumber).toBe(2);

    const foreshadowIssue = ep4Result.issues.find(
      (item) => item.kind === "timeline-or-prop-conflict" && item.titleKo.includes("회수 완료 복선 '열쇠'"),
    );
    expect(foreshadowIssue?.severity).toBe("warn");
    expect(foreshadowIssue?.evidence.length).toBeGreaterThan(0);

    // 2화 초고: 3화에 처음 등장하는 '반지' 조기 언급
    const ep2Result = evaluateReverseContinuityGuardrail({
      report,
      targetEpisodeNumber: 2,
      draftText: '서준: "주머니에서 반지를 꺼냈어."',
    });
    const futurePropIssue = ep2Result.issues.find(
      (item) => item.kind === "timeline-or-prop-conflict" && item.titleKo.includes("후속 회차 소품 '반지'"),
    );
    expect(futurePropIssue?.severity).toBe("error");
    expect(futurePropIssue?.evidence[0]?.episodeNumber).toBe(3);
  });

  it("회상 표기가 있는 장면에서는 사망 인물 발화와 파손 소품 등장을 허용한다", () => {
    const report = buildCanonReport();
    const result = evaluateReverseContinuityGuardrail({
      report,
      targetEpisodeNumber: 4,
      draftText: [
        "컷 1 [회상]",
        '민호: "열쇠를 잘 챙겨 둬."',
      ].join("\n"),
    });

    expect(result.issues.some((item) => item.kind === "timeline-or-prop-conflict")).toBe(false);
  });

  it("받침 없는 화자의 오타와 새 화자 안내에서도 이름에 맞는 조사를 붙인다", () => {
    const { issues } = evaluateReverseContinuityGuardrail({
      report: buildCanonReport(),
      targetEpisodeNumber: 4,
      speakerMap: { typo: "유라", guest: "아리" },
      pages: [{
        id: "scene",
        name: "4화 2페이지",
        elements: [
          { id: "typo", type: "bubble", variant: "speech", text: "여기예요." },
          { id: "guest", type: "bubble", variant: "speech", text: "곧 도착해요." },
        ],
      }],
    });
    const typo = issues.find(item => item.kind === "absent-character-reference" && item.elementId === "typo");
    const guest = issues.find(item => item.kind === "absent-character-reference" && item.elementId === "guest");
    expect(typo?.detailKo).toContain("'유라'는");
    expect(typo?.detailKo).toContain("'유나'와");
    expect(typo?.suggestionKo).toContain("'유나'로");
    expect(guest?.detailKo).toContain("'아리'는");
  });

  it("편집 거리 1 오타 인물명과 미등록 신규 화자를 구분하고 pages + speakerMap 입력을 지원한다", () => {
    expect(computeLevenshteinDistance("서준", "서진")).toBe(1);
    expect(computeLevenshteinDistance("서준", "도현")).toBe(2);

    const report = buildCanonReport();
    const result = evaluateReverseContinuityGuardrail({
      report,
      targetEpisodeNumber: 4,
      speakerMap: {
        "el-typo": "서진",
        "el-new": "도현",
        "el-voice": "한서준",
      },
      pages: [
        {
          id: "page-1",
          name: "4화 1페이지",
          elements: [
            { id: "el-typo", type: "bubble", variant: "speech", text: "여기 있어." },
            { id: "el-new", type: "bubble", variant: "speech", text: "처음 뵙겠습니다." },
            { id: "el-voice", type: "bubble", variant: "speech", text: "지금 보고하겠습니다." },
          ],
        },
      ],
    });

    const typoIssue = result.issues.find(
      (item) => item.kind === "absent-character-reference" && item.elementId === "el-typo",
    );
    expect(typoIssue?.severity).toBe("error");
    expect(typoIssue?.titleKo).toContain("오타 의심");
    expect(typoIssue?.titleKo).toContain("서준");
    expect(typoIssue?.detailKo).toContain("'서진'은 역분석");
    expect(typoIssue?.detailKo).toContain("'서준'과 한 글자");
    expect(typoIssue?.suggestionKo).toContain("'서준'으로");
    expect(typoIssue?.pageId).toBe("page-1");

    const newSpeakerIssue = result.issues.find(
      (item) => item.kind === "absent-character-reference" && item.elementId === "el-new",
    );
    expect(newSpeakerIssue?.severity).toBe("warn");
    expect(newSpeakerIssue?.titleKo).toContain("미등록 신규 화자");
    expect(newSpeakerIssue?.detailKo).toContain("'도현'은 역분석");

    // 별칭('한서준')은 오타가 아니라 서준으로 매칭되어 말투 가드가 동작해야 한다.
    expect(result.issues.some((item) => item.elementId === "el-voice" && item.kind === "absent-character-reference")).toBe(false);
    expect(result.issues.some((item) => item.elementId === "el-voice" && item.kind === "speech-style-drift")).toBe(true);
  });
});
