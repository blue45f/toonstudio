import { describe, expect, it } from "vitest";
import { draftEpisodeSequence, reviewedEpisodes, type EpisodeSequenceInput } from "../story-episode-sequence";
import { selectedStoryThread } from "../story-prop-thread";
import { placeStoryThread } from "../story-subplots";
import { readScriptReference } from "./read-script-reference";

const source = { title: "10화", number: 11, body: "", synopsis: "", logline: "" };
const input: EpisodeSequenceInput = { source, count: 5, direction: "clue", events: "", finale: "", lead: "", ko: true };

function hints(text: string, split = true) {
  const result = readScriptReference(text, "작업 중인 대본", split);
  if ("error" in result) throw new Error(result.error);
  return result.payoffs;
}

describe("미회수 복선으로 쓸 수 있는 단서", () => {
  it("8화와 10화의 단서에서 대사, 화자, 제목을 떼고 처음과 최근 위치만 넘긴다", () => {
    const text = "8화 유리산\n1컷 소희: 잘 접어 둔 편지 봤어?\n2컷 편지에 묻은 모래를 턴다.\n10화 밤\n컷 1\n[소희] 편지의 주인이 아직 안 밝혀졌어.";
    const item = hints(text).find(item => item.payoff === "편지");
    expect(item).toEqual({ word: "편지", payoff: "편지", evidence: [
      { source: 0, episodeNumber: 8, panels: [1] }, { source: 1, episodeNumber: 10, panels: [1] },
    ] });
    expect(JSON.stringify(hints(text))).not.toMatch(/소희|유리산|모래|주인이|밤/u);
  });

  it("현재 대본과 컷 번호 없는 지문에 회차나 컷 수를 지어내지 않는다", () => {
    expect(hints("장면 1 — 항구\n아직 약속을 못 지켰어.", false)).toEqual([
      { word: "약속", payoff: "약속", evidence: [{ source: 0, panels: [] }] },
    ]);
    expect(hints("장면 1 — 항구\n편지를 아직 못 찾았어.", true)[0]?.evidence).toEqual([{ source: 0, panels: [] }]);
    expect(hints("9화\n1컷 편지는?\n2컷 편지는 여기 있어.\n3컷 편지를 접는다.")[0]?.evidence)
      .toEqual([{ source: 0, episodeNumber: 9, panels: [1, 3] }]);
  });

  it.each([
    "8화\n1컷 약속이 있어.\n10화\n1컷 약속을 지켰어.",
    "8화\n1컷 약속을 지켰어.\n2컷 약속을 다시 하자.",
    "8화\n1컷 편지의 주인을 찾는다.\n2컷 편지의 주인이 드러났다.\n3컷 편지가 또 왔다.",
    "8화\n1컷 편지의 비밀이 드러났다.",
    "8화\n1컷 [소품: 봉인]\n2컷 반지: 예언자야?\n3컷 일기예보가 틀렸어.",
    "8화\n1컷 약속을 했다.\n8화\n1컷 두 번째 약속.",
    "9화\n1컷 편지가 왔다.\n8화\n1컷 편지는 어디 있지?",
    "3화\n1컷 일기장이 있다.\n3컷 일기가 젖어 있다.",
    "3화\n1컷 숨긴 게 있나?\n2컷 사라진 화분.",
  ])("답이 나왔거나 순서가 불확실하거나 대상이 아닌 단서는 제외한다 · %s", text => {
    expect(hints(text)).toEqual([]);
  });
});

describe("복선을 회수할 회차 지정", () => {
  it.each(["편지", "약속", "열쇠", "일기", "반지", "예언", "비밀", "봉인", "정체", "표식"] as const)(
    "‘%s’ 단서의 단편과 연재 초안은 고른 화에서 다른 세 가지 결말을 보여 준다", payoff => {
      for (const ko of [true, false]) {
        const endings = new Set<string>();
        for (const direction of ["clue", "relationship", "reversal"] as const) {
          const motif = { payoff, episode: 13 };
          const story = selectedStoryThread(motif, direction, ko);
          if (!story) throw new Error(payoff);
          endings.add(story[4][1]);
          if (ko) expect(story[4][1]).toContain(payoff);
          else expect(story[4][1]).toMatch(/^[A-Z]/u);
          const rows = draftEpisodeSequence({ ...input, direction, ko, motif, defaultPanels: 3 });
          expect(rows).toHaveLength(5);
          expect(rows[2]?.summary).toBe(story[4][1]);
          expect(rows.filter(row => row.summary === story[4][1])).toHaveLength(1);
          const one = draftEpisodeSequence({ ...input, count: 1, direction, ko, motif: { payoff, episode: 11 }, defaultPanels: 1 });
          expect(one[0]?.draft.body).toContain(story[4][1]);
          expect(one[0]?.draft.body).not.toContain(story[0][1]);
        }
        expect(endings.size).toBe(3);
      }
    },
  );

  it.each([1, 2, 3, 4, 5, 7, 100])("%i편에서 미리 보여 준 사건과 생성한 대본이 일치한다", count => {
    const motif = { payoff: "편지", episode: 10 + count } as const;
    const story = selectedStoryThread(motif, "clue", true);
    if (!story) throw new Error("편지");
    const beats = placeStoryThread(story, count, new Set(), count - 1);
    expect(beats.size).toBe(Math.min(5, count));
    expect(beats.get(count - 1)).toBe(story[4]);
    const rows = draftEpisodeSequence({ ...input, motif, count, defaultPanels: 3 });
    expect(rows).toHaveLength(count);
    for (const [index, turn] of beats) expect(rows[index]?.draft.body).toContain(turn[1]);
    expect(reviewedEpisodes(rows, true)).toHaveLength(count);
  });

  it("기존 기획과 직접 쓴 사건·결말을 그대로 두고 회수 장면과 분량을 함께 배치한다", () => {
    const saved = { episodeId: "preserved", title: "내 제목", body: "원본\n한 줄\n", targetCutCount: 15 };
    const motif = { payoff: "편지", episode: 15 } as const;
    const rows = draftEpisodeSequence({ ...input, events: "\n\n직접 쓴 사건", finale: "정해 둔 끝.",
      motif, planned: new Map([[12, saved]]), panelTargets: [1, 0, 2, 12, 4] });
    expect(rows.map(row => row.count)).toEqual(["1", "15", "2", "12", "4"]);
    expect(rows[1]?.draft).toBe(saved);
    expect(rows[2]?.draft.body).toContain("직접 쓴 사건");
    expect(rows[4]?.draft.body).toContain(selectedStoryThread(motif, "clue", true)?.[4][1]);
    expect(rows[4]?.draft.body.endsWith("정해 둔 끝.")).toBe(true);
  });

  it.each([10, 11, 12, 13.2, 16, NaN, Infinity])("사건이 있는 화나 범위 밖의 %s화로 임의 이동하지 않는다", episode => {
    const planned = new Map([[12, { episodeId: "keep", body: "내 글", title: "이미 쓴 화" }]]);
    expect(draftEpisodeSequence({ ...input, motif: { payoff: "편지", episode }, planned, events: "손대지 않을 사건" })).toEqual([]);
  });
});
