import { describe, expect, it } from "vitest";
import {
  draftEpisodeSequence, editSequenceEntry, previewEpisodeReply, reviewedEpisodes, sequencePanelPreview,
  type EpisodeSequenceInput,
} from "../story-episode-sequence";
import { storyRhythmLine, type StoryRhythm } from "../story-rhythm";
import { combinePages, measurePage, type ReadBubbles } from "./image-reference";
import { readScriptReference } from "./read-script-reference";
import { readReferenceRhythm, rhythmChoices } from "./reference-rhythm";
import { referenceTurn } from "./reference-turn";
import { referenceMotifs } from "./reference-motifs";

function script(body: string) {
  const result = readScriptReference(body, "원고", false);
  if ("error" in result || !result.episodes[0]) throw new Error("대본을 읽지 못함");
  return result.episodes[0];
}
function page(tops: number[], heights: number[] = []) {
  return {
    width: 200, height: 2500, level: "high" as const, undetectable: [],
    panels: tops.map((y, i) => ({
      order: i, x: 0, y, width: 200, height: heights[i] ?? 100, warnings: [], level: "high" as const,
    })),
  };
}
const read: ReadBubbles = { width: 200, height: 2500, bubbles: 2, skippedVertical: 0, skippedEmpty: 0, blocks: [
  { kind: "bubble-text", text: "나침반", confidence: 0.99, textBox: { x1: 10, y1: 10, x2: 180, y2: 48 } },
  { kind: "bubble-text", text: "기다려", confidence: 0.99, textBox: { x1: 10, y1: 125, x2: 180, y2: 168 } },
] };
const input: EpisodeSequenceInput = {
  source: { title: "3화", body: "장면 1 — 골목\n하은: 어디까지 왔어?", synopsis: "", logline: "", number: 4 },
  count: 3, lead: "하은", direction: "clue", ko: true, defaultPanels: 9,
  events: "직접 쓴 사건\n둘째 화의 약속", finale: "하은: “이제 같이 가자.”",
};

describe("원고에서 찾은 호흡을 새 지문으로 제안", () => {
  it("파일마다 다른 크기를 보정하고 이어 붙인 뒤의 컷 번호를 쓴다", () => {
    const a = measurePage("큰 원고", page([0, 400, 1000]));
    const b = measurePage("작은 원고", page([0, 120, 300]));
    const cues = readReferenceRhythm(combinePages("두 장", [a, b]));
    expect(cues).toEqual([{ kind: "pause", scene: 3, first: 6, last: 6, pixels: 80, baseline: 20 }]);
  });

  it("나란한 컷의 여백 0은 빼고 다른 컷 중앙값의 1.5배부터 표시한다", () => {
    const tall = measurePage("긴 컷", page([0, 0, 120, 240], [100, 100, 100, 150]));
    expect(readReferenceRhythm(combinePages("원고", [tall]))).toEqual([
      { kind: "vertical", scene: 3, first: 4, last: 4, pixels: 150, baseline: 100 },
    ]);
    const flat = measurePage("비슷한 컷", page([0, 120, 249], [100, 100, 149]));
    expect(readReferenceRhythm(combinePages("원고", [flat]))).toEqual([]);
    const tied = measurePage("같은 여백", page([0, 120, 260, 400]));
    expect(readReferenceRhythm(combinePages("원고", [tied]))).toEqual([]);
  });

  it("기기에서 읽은 말풍선은 대사가 이어지는 구간만 표시하고 인식 누락을 침묵으로 해석하지 않는다", () => {
    const frames = page([0, 120, 240, 360, 480, 600]);
    const episode = combinePages("원고", [measurePage("세로 원고", frames, read)]);
    expect(readReferenceRhythm(episode)).toEqual([{ kind: "exchange", scene: 1, first: 1, last: 2 }]);
    expect(referenceTurn(episode)?.text[0]).not.toMatch(/긴 설명/u);
    const missing = { ...read, blocks: read.blocks.map(block => ({ ...block, confidence: 0.2 })) };
    for (const text of [missing, "failed" as const, undefined]) {
      expect(readReferenceRhythm(combinePages("미인식", [measurePage("파일", frames, text)]))).toEqual([]);
    }
  });

  it("전체 경계가 불확실한 원고는 등장 소재와 연출에 자동으로 쓰지 않는다", () => {
    const layout = { ...page([0, 120, 300]), level: "low" as const };
    const result = combinePages("경계", [measurePage("원고", layout, read)]);
    expect(readReferenceRhythm(result)).toEqual([]);
    expect(referenceTurn(result)).toBeUndefined();
    expect(referenceMotifs([result])).toEqual([]);
  });

  it("컷 번호가 5에서 시작해도 원고 순서로 위치를 정하고 표시만 있는 빈 컷은 제외한다", () => {
    const result = script("컷 5 세진: 이리 와.\n컷 6 하은: 잠깐만.\n컷 7\n컷 8 불이 켜진다.\n컷 9 눈을 뜬다.\n컷 10 문이 닫힌다.");
    const cues = readReferenceRhythm(result);
    expect(cues).toEqual([
      { kind: "exchange", scene: 1, first: 5, last: 6 },
      { kind: "silent", scene: 3, first: 8, last: 10 },
    ]);
    expect(JSON.stringify(cues)).not.toMatch(/세진|잠깐만|켜진다/u);
    for (const text of ["1컷\n2컷\n3컷", "컷 1 하나\n컷 3 둘\n컷 4 셋", "하은: 가자.\n하은: 지금이야.\n세진: 네."]) {
      expect(readReferenceRhythm(script(text))).toEqual([]);
    }
  });

  it("참고할 순서는 남겨 두고 기획과 아주 짧은 화는 건너뛴다", () => {
    const a = readReferenceRhythm(script("1컷 비\n2컷 바람\n3컷 햇빛"));
    const b = readReferenceRhythm(script("1컷 하은: 기다려.\n2컷 지우: 뭐야?\n3컷 표"));
    const choices = rhythmChoices([a, b], [10, 0, 1, 2, 5, 9, 181, 3.5]);
    expect(choices.map(options => options[0]?.kind ?? "-")).toEqual(["silent", "-", "-", "-", "silent", "exchange", "-", "-"]);
    const selected = choices.flatMap(options => options.map(item => storyRhythmLine(item.mark, true)));
    expect(new Set(selected).size).toBe(selected.length);
    expect(rhythmChoices([], [10, 10])).toEqual([[], []]);
  });

  it.each([1, 2, 3] as const)("%d번째 장면에만 한 줄을 넣고 사건, 대사 교체, 결말과 다음 화 도입을 유지한다", scene => {
    const mark: StoryRhythm = { kind: "pause", scene, variation: 0 };
    const addition = storyRhythmLine(mark, true);
    const baseline = draftEpisodeSequence(input);
    const rows = draftEpisodeSequence({ ...input, rhythm: [mark, undefined, undefined] });
    const first = rows[0], next = rows[1];
    if (!first || !next) throw new Error("회차가 필요합니다.");
    expect(first.draft.body.split("\n").filter(line => line !== addition).join("\n")).toBe(baseline[0]?.draft.body);
    expect(first.draft.body.split(/장면 \d — /u)[scene]).toContain(addition);
    expect(first.draft.body.split(addition)).toHaveLength(2);
    expect(first.summary).toBe("직접 쓴 사건");
    expect(next.draft).toEqual(baseline[1]?.draft);
    expect(rows[2]?.draft.body.endsWith(input.finale)).toBe(true);
    const changed = previewEpisodeReply(first, "reversal", true, input.lead, rows.slice(1));
    expect(changed?.draft.body).toContain(addition);
    expect(sequencePanelPreview(first, true)?.beats).toHaveLength(9);
    const edited = editSequenceEntry(rows, 0, { body: first.draft.body.replace(addition, "고친 지문") });
    expect(reviewedEpisodes(edited, true)?.[0]?.body).toContain("고친 지문");
    expect(reviewedEpisodes(edited, true)?.[0]).not.toHaveProperty("rhythm");
  });

  it("가져온 기획과 1~2컷 초안에는 지문을 넣지 않으며 영문 대본은 영어로 작성한다", () => {
    const mark: StoryRhythm = { kind: "silent", scene: 3, variation: 2 };
    const plan = { title: "확정", body: "고칠 수 없는 원문", targetCutCount: 14, episodeId: "original" };
    const rows = draftEpisodeSequence({ ...input, events: "", planned: new Map([[4, plan]]), rhythm: [mark, mark, mark],
      ko: false, defaultPanels: undefined, panelTargets: [0, 2, 9] });
    expect(rows[0]?.draft).toBe(plan);
    expect(rows[1]?.draft.body).not.toContain(storyRhythmLine(mark, false));
    expect(rows[2]?.draft.body).toContain(storyRhythmLine(mark, false));
    expect(rows[2]?.draft.body).not.toContain(storyRhythmLine(mark, true));
  });
});
