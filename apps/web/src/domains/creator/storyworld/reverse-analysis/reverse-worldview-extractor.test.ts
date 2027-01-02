import { describe, expect, it } from "vitest";

import { STORYWORLD_DEMO_PROJECT } from "../studio-storyworld-causality";
import {
  extractEpisodeLines,
  parseEpisodeSourcesFromStoryworld,
  parseEpisodeSourcesFromText,
} from "./reverse-episode-parser";
import { extractReverseWorldviewCore } from "./reverse-worldview-extractor";

const MULTI_EPISODE_SCRIPT = `
1화: 옥상의 열쇠
장소: 학교 옥상
컷 1 [클로즈업]
서준: "유나야, 이 열쇠를 왜 숨긴 거야?"
유나: "선배, 비밀이니까 아직 묻지 마세요."
[소품: 열쇠]
청명길드가 학교 옥상을 감시하고 있었다.
서준은 올해 19세였다.
다음 날 아침

2화: 밝혀진 진실
장소: 학교 옥상
컷 1 [와이드샷]
서준: "열쇠의 정체는 결국 여기서 드러났구나."
유나: "네, 그 편지는 청명길드가 보냈어요."
[소품: 열쇠, 편지]
서준은 이제 17세라고 우겼다.
서준: "민호가 사망했어."
민호: "아니, 나는 회상 아니야."
`.trim();

describe("reverse-worldview-extractor", () => {
  it("말풍선에 적힌 침묵과 연출 지문을 구분하고 인용부호를 한 겹만 벗긴다", () => {
    const { lines } = extractEpisodeLines({
      episodeNumber: 8, title: "메아리",
      rawText: "1컷 “(침묵)”\n2컷 [지우] “내 대답은 “그래””\n3컷 클로즈업: 주먹을 쥔다.\n4컷 (침묵)",
    });
    expect(lines.map(line => line.kind)).toEqual(["dialogue", "dialogue", "action", "silence"]);
    expect(lines[0]?.text).toBe("(침묵)");
    expect(lines[1]).toMatchObject({ speakerName: "지우", text: "내 대답은 “그래”" });
    expect(lines[2]?.speakerName).toBeUndefined();
  });

  it("컷 표기 뒤 대사와 지문을 읽되 근거에는 줄 번호와 원문을 남긴다", () => {
    const raw = [
      "1컷 소리: 기다려!", "[컷 2] [은우] 나침반", "CUT #3: 지우：여기야?", "Panel 4 - “어디로?”",
      "5 컷 (정적)", "6컷", "장소: 항구 창고", "7컷 [클로즈업] 문을 밀친다.", "8컷 [소품: 나침반]",
    ];
    const { lines, hasExplicitCutMarkers } = extractEpisodeLines({
      episodeNumber: 8, title: "항구", rawText: raw.join("\r\n"),
    });
    expect(hasExplicitCutMarkers).toBe(true);
    expect(lines.map(line => line.cutNumber)).toEqual([1, 2, 3, 4, 5, 6, 6, 7, 8]);
    expect(lines.map(line => line.rawText)).toEqual(raw);
    expect(lines.map(line => line.lineIndex)).toEqual(raw.map((_, index) => index));
    expect(lines.filter(line => line.kind === "dialogue").map(line => [line.speakerName, line.text])).toEqual([
      ["소리", "기다려!"], ["은우", "나침반"], ["지우", "여기야?"], [undefined, "어디로?"],
    ]);
    expect(lines[4]?.kind).toBe("silence");
    expect(lines[5]?.kind).toBe("header");
    expect(lines[6]?.locationHint).toBe("항구 창고");
    expect(lines[7]?.shotTags).toContain("CU(클로즈업)");
    expect(lines[8]?.propHints).toEqual(["나침반"]);
    expect(lines.filter(line => line.locationHint)).toHaveLength(1);
  });

  it("회상과 현재, 컷 머리의 장소, 긴 말풍선을 잃지 않는다", () => {
    const dialogue = "그때 “나침반”이라고 했어. ".repeat(23).trim();
    const { lines } = extractEpisodeLines({
      episodeNumber: 8, title: "기억", rawText: [
        "컷 1 항구 창고 [회상]", "1컷짜리 사진을 본다.", "컷 2 [현재]", "“" + dialogue + "”",
        "3컷 “4컷”", "5컷까지 아무 말도 없었다.",
      ].join("\n"),
    });
    expect(lines[0]).toMatchObject({ kind: "header", locationHint: "항구 창고", isFlashback: true });
    expect(lines[1]).toMatchObject({ kind: "narration", cutNumber: 1, isFlashback: true });
    expect(lines[2]).toMatchObject({ kind: "header", isFlashback: false, cutNumber: 2 });
    expect(lines[3]).toMatchObject({ kind: "dialogue", text: dialogue, cutNumber: 2 });
    expect(lines[4]).toMatchObject({ kind: "dialogue", text: "4컷", cutNumber: 3 });
    expect(lines[5]).toMatchObject({ kind: "narration", cutNumber: 3 });
  });

  it("다중 회차 스크립트·JSON·StoryworldProject 입력을 회차 배열로 파싱한다", () => {
    const fromScript = parseEpisodeSourcesFromText(MULTI_EPISODE_SCRIPT);
    expect(fromScript).toHaveLength(2);
    expect(fromScript[0]?.episodeNumber).toBe(1);
    expect(fromScript[1]?.episodeNumber).toBe(2);

    const fromJson = parseEpisodeSourcesFromText(
      JSON.stringify([{ episodeNumber: 3, title: "항구", text: "서준: \"도착했어.\"" }]),
    );
    expect(fromJson).toHaveLength(1);
    expect(fromJson[0]?.episodeNumber).toBe(3);

    const fromProject = parseEpisodeSourcesFromText(JSON.stringify(STORYWORLD_DEMO_PROJECT));
    expect(fromProject.length).toBeGreaterThan(0);

    const directProject = parseEpisodeSourcesFromStoryworld(STORYWORLD_DEMO_PROJECT);
    expect(directProject.length).toBeGreaterThan(0);
  });

  it("인물·동시 출현 관계망·세력·로케이션·소품·타임라인·복선·충돌 후보를 실측/추정으로 구분해 추출한다", () => {
    const episodes = parseEpisodeSourcesFromText(MULTI_EPISODE_SCRIPT);
    const core = extractReverseWorldviewCore(episodes, { projectTitle: "옥상 프로젝트" });

    const seojun = core.characters.find((c) => c.name === "서준");
    const yuna = core.characters.find((c) => c.name === "유나");
    expect(seojun?.basis).toBe("measured");
    expect(seojun?.dialogueLineCount).toBe(3);
    expect(seojun?.evidence[0]?.episodeNumber).toBe(1);
    expect(yuna?.basis).toBe("measured");

    const edge = core.relations.find(
      (r) => (r.fromName === "서준" && r.toName === "유나") || (r.fromName === "유나" && r.toName === "서준"),
    );
    expect(edge).toBeDefined();
    expect(edge?.basis).toBe("measured");
    expect(edge?.coOccurrenceCount).toBeGreaterThanOrEqual(1);

    expect(core.factions.some((f) => f.name === "청명길드")).toBe(true);
    expect(core.locations.some((l) => l.name.includes("옥상"))).toBe(true);
    expect(core.props.some((p) => p.name === "열쇠")).toBe(true);
    expect(core.timeline[0]?.timeCues).toContain("다음 날 아침");

    const secretForeshadow = core.foreshadows.find((f) => f.keyword === "비밀");
    expect(secretForeshadow?.status).toBe("open");
    expect(secretForeshadow?.basis).toBe("inferred");

    const keyForeshadow = core.foreshadows.find((f) => f.keyword === "열쇠");
    expect(keyForeshadow?.status).toBe("paid");

    expect(core.conflicts.some((c) => c.kind === "age-or-time" && c.basis === "inferred")).toBe(true);
    expect(core.conflicts.some((c) => c.kind === "status-reversal" && c.basis === "inferred")).toBe(true);
    // '서준: "민호가 사망했어."'는 민호만 사망 대상으로 잡아 서준을 오탐하지 않아야 한다.
    expect(core.conflicts.some((c) => c.kind === "status-reversal" && c.summary.includes("서준의 사망"))).toBe(false);
  });

  it("컷 표지가 없는 원고는 블록 단위 추정으로 표시하고 샷 태그를 추출한다", () => {
    const { lines, hasExplicitCutMarkers } = extractEpisodeLines({
      episodeNumber: 1,
      title: "테스트",
      rawText: "클로즈업으로 바라본 골목.\n\n서준이 물었다. \"괜찮아?\"",
    });
    expect(hasExplicitCutMarkers).toBe(false);
    expect(lines.some((line) => line.shotTags.includes("CU(클로즈업)"))).toBe(true);
    expect(lines.some((line) => line.kind === "dialogue" && line.speakerName === "서준")).toBe(true);
  });

  it("정규식 메타문자가 포함된 인물명에서도 사망 판정이 예외 없이 동작한다", () => {
    const script = [
      "1화: 기억",
      '민수: "나 여기 있어."',
      '해설자: "민수 (아역)은 결국 사망했다."',
      "2화: 재등장",
      '민수: "회상 아닌데?"',
      '해설자: "A+B가 목숨을 잃었다."',
    ].join("\n");
    const core = extractReverseWorldviewCore(parseEpisodeSourcesFromText(script), {
      seedProject: {
        ...STORYWORLD_DEMO_PROJECT,
        characters: [
          { id: "c-minsu-young", name: "민수 (아역)", aliases: ["민수"] },
          { id: "c-ab", name: "A+B" },
        ],
      },
    });
    expect(core.conflicts.some((c) => c.kind === "status-reversal" && c.summary.includes("민수 (아역)"))).toBe(true);
  });
});
