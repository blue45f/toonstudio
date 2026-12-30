import { describe, expect, it } from "vitest";
import { draftEpisodeSequence, reviewedEpisodes, type EpisodeSequenceInput } from "../story-episode-sequence";
import { propName, selectedStoryThread } from "../story-prop-thread";
import { placeStoryThread } from "../story-subplots";
import { readScriptReference } from "./read-script-reference";
import { asStoryMotif, motifsForDirection } from "./reference-motifs";
import { trackReferenceProp } from "./reference-prop";

const source = { title: "8화", number: 9, body: "", synopsis: "", logline: "" };
const input: EpisodeSequenceInput = { source, count: 5, direction: "clue", events: "", finale: "", lead: "", ko: true };
const prop = "유리팽이";

describe("내 소품 찾기", () => {
  it("한 이름을 정규화하고 회차 구분이나 대사, 지나치게 긴 문장은 거른다", () => {
    expect(propName(" \t은제   도장 ".normalize("NFD"))).toBe("은제 도장");
    expect(propName("R-07 태엽")).toBe("R-07 태엽");
    expect(propName("가".repeat(24))).toHaveLength(24);
    for (const invalid of ["", "      ", "129", "1화\n컷 2", "주인공: 누구야?", "새$이름", "문서\t- 2", "가".repeat(25)]) {
      expect(propName(invalid)).toBe("");
      expect(draftEpisodeSequence({ ...input, motif: { prop: invalid } })).toEqual([]);
    }
    expect(draftEpisodeSequence({ ...input, motif: prop })).toEqual([]);
  });

  it("컷 번호가 없는 회차도 기록하되 인물 이름과 제목, 다른 낱말, 원문을 빼고 같은 컷은 한 번만 센다", () => {
    const tracker = trackReferenceProp(prop);
    const raw = [
      "# 5화 유리팽이", "장면 1 — 유리팽이", "컷 1 유리팽이: 기다려.", "컷 2 유리팽이집 문이 열린다.",
      "6화", "컷 5 지우: 유리팽이를 찾아봐.", "바닥에 유리팽이가 보인다.", "6컷 쇠유리팽이를 치운다.",
      "7컷 유리팽이랑 종이 두 장을 주머니에 넣는다.", "7화", "누군가 유리팽이처럼 빙글빙글 돈다.",
    ].join("\n");
    const result = readScriptReference(raw, "대본", true, undefined, tracker.read);
    expect("episodes" in result && result.episodes.length).toBe(3);
    const found = tracker.result();
    expect(found).toEqual({ word: prop, personal: true, evidence: [{ source: 1, panels: [5, 7] }, { source: 2, panels: [] }] });
    expect(JSON.stringify([found, result])).not.toContain("주머니에");
    for (const key of ["clue", "relationship", "reversal"] as const) {
      expect(motifsForDirection([found], key)).toEqual([found]);
    }
    expect(asStoryMotif(found)).toEqual({ prop });
    expect(asStoryMotif({ word: "사진", evidence: [] })).toBe("사진");
  });

  it("띄어쓰기와 대소문자를 맞추되 문장과 잘린 이름을 억지로 연결하지 않는다", () => {
    const tracker = trackReferenceProp("Clockwork Bird");
    ["clockwork birdhouse", "Clockwork? Bird.", "CLOCKWORK BIRD", "CLOCKWORK-BIRD", "“Clockwork  Bird를 봐.”",
      "Aclockwork bird", "Clockwork Bird_1", "Clockwork Bird7", "Clockwork", "Bird"].forEach((text, i) => tracker.read(0, i + 1, text));
    expect(tracker.result().evidence).toEqual([{ source: 0, panels: [3, 5] }]);
    const stamp = trackReferenceProp("은제 도장");
    stamp.read(1, 6, "은제 도장으로 찍어 줘.".normalize("NFD"));
    stamp.read(1, 2, "여기 은제  도장도 있다.");
    stamp.read(1, 3, "은제도장함");
    expect(stamp.result().evidence).toEqual([{ source: 1, panels: [2, 6] }]);
  });
});

describe("내 소품으로 여러 화 미리 짜기", () => {
  it.each(["clue", "relationship", "reversal"] as const)("%s 전개를 한국어와 영어로 만들고 짧은 회차와 긴 회차에 맞춘다", direction => {
    for (const ko of [true, false]) {
      const motif = { prop: ko ? prop : "Clockwork Bird" };
      const story = selectedStoryThread(motif, direction, ko);
      if (!story) throw new Error(direction);
      expect(story[0][1]).toContain(ko ? "유리팽이를" : "Clockwork Bird");
      for (const count of [1, 2, 3, 5, 7, 100]) {
        const beats = placeStoryThread(story, count, new Set());
        const rows = draftEpisodeSequence({ ...input, count, ko, motif, direction, defaultPanels: 3 });
        expect(rows).toHaveLength(count);
        expect([...beats.keys()][0]).toBe(0);
        for (const [index, turn] of beats) expect(rows[index]?.draft.body).toContain(turn[1]);
        expect(reviewedEpisodes(rows, ko)).toHaveLength(count);
      }
    }
  });

  it("저장한 기획과 직접 쓴 사건, 컷 수, 결말을 보존하며 조사를 맞춘다", () => {
    const saved = { episodeId: "existing", title: "저장한 화", body: "원문", targetCutCount: 15 };
    const rows = draftEpisodeSequence({ ...input, motif: { prop: "은제 도장" }, direction: "reversal",
      events: "\n\n\n직접 쓴 사건", finale: "내가 정한 끝.", planned: new Map([[10, saved]]), panelTargets: [1, 0, 2, 12, 4] });
    expect(rows.map(row => row.count)).toEqual(["1", "15", "2", "12", "4"]);
    expect(rows[0]?.draft.body).toContain("은제 도장을");
    expect(rows[1]?.draft).toBe(saved);
    expect(rows[2]?.draft.body).toContain("은제 도장이");
    expect(rows[3]?.draft.body).toContain("직접 쓴 사건");
    expect(rows[3]?.draft.body).not.toContain("반납함에 은제 도장을 넣고");
    expect(rows[4]?.draft.body.endsWith("내가 정한 끝.")).toBe(true);
  });
});
