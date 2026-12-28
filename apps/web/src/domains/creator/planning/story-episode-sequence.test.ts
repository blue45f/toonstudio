import { describe, expect, it } from "vitest";
import { createStudioStoryDevelopmentDocument, MAX_STORY_CHAPTERS } from "./story-adaptation";
import { nextChapterNumber, type StoryDirection } from "./story-continuation";
import {
  draftEpisodeSequence, editSequenceEntry, extendEpisodeSequence, replaceSequenceEvent, reviewedEpisodes, sequenceEntryIssue,
  type EpisodeSequenceInput,
} from "./story-episode-sequence";
import { MAX_STORY_PANELS } from "./story-panel-count";
import { readStudioStorySceneSources } from "./studio-story-scene-source";
import { planStudioSequence } from "../studio-shell/studio-story-plan-update";

const source = {
  title: "8화 · 등대", body: "장면 1 — 등대\n도윤: “해가 뜨면 출발해.”\n효과음: 파도",
  synopsis: "", logline: "", number: 9,
};
const input: EpisodeSequenceInput = { source, count: 3, direction: "clue", events: "", finale: "", lead: "", ko: true };
const directions: StoryDirection[] = ["clue", "relationship", "reversal"];

describe("여러 화 전개와 대본", () => {
  it.each([1, 2, 3, 4, 5, 7, 9, 12, 15, 37, 99])("%i편을 순서대로 이어 쓰고 회차별 분량을 결정한다", count => {
    for (const direction of directions) {
      const rows = draftEpisodeSequence({ ...input, count, direction });
      expect(rows).toHaveLength(count);
      expect(rows[0]?.draft.body).toContain("도윤: “해가 뜨면 출발해.”");
      expect(rows[0]?.draft.body).not.toContain("효과음");
      expect(rows.map(row => row.number)).toEqual(Array.from({ length: count }, (_, i) => 9 + i));
      const drafts = reviewedEpisodes(rows, true);
      expect(drafts).toHaveLength(count);
      rows.forEach((row, i) => {
        expect(row.draft.title.startsWith(`${i + 9}화 · `)).toBe(true);
        expect(row.draft.body).toContain("도윤은");
        expect(row.draft.body).toContain("장면 1 — 등대");
        expect(readStudioStorySceneSources(row.draft.body).scenes).toHaveLength(3);
        expect(row.analysis.beats.length).toBe(drafts?.[i]?.targetCutCount);
        if (i) expect(row.draft.body.split("\n")[1]).toBe(rows[i - 1]?.draft.body.split("\n").at(-1));
      });
      if (count <= 5) expect(new Set(rows.map(row => row.summary)).size).toBe(count);
    }
  });

  it.each([1, 2])("한 화당 %i컷을 지정하면 장면 경계가 넘지 않는 짧은 대본으로 짠다", defaultPanels => {
    const events = "등대가 폭풍 속에서 흔들린다.";
    const rows = draftEpisodeSequence({ ...input, defaultPanels, events });
    expect(rows[0]?.summary).toBe(events);
    expect(reviewedEpisodes(rows, true)?.map(row => row.targetCutCount)).toEqual(Array(3).fill(defaultPanels));
    for (const row of rows) expect(row.analysis.scenes).toHaveLength(defaultPanels);
  });

  it.each([
    ["clue", "장면 5 — 승강장\n수빈: “다음 열차가 와.”", "전광시계", "십 분 전의 내가"],
    ["relationship", "개찰구 앞에서 약속을 떠올렸다.", "가방 두 개", "손을 내민다"],
    ["relationship", "헤어진 날 가던 카페에 다시 들어간다.", "시럽", "내일도 여기서"],
    ["clue", "무전기에서 낯익은 잡음이 흘렀다.", "종이 두 번", "다시 종이 두 번"],
  ] as const)("이전 장면 단서와 선택한 전개를 따른다 (%s, %s)", (direction, body, first, end) => {
    for (const count of [3, 5]) {
      const rows = draftEpisodeSequence({ ...input, count, direction, source: { ...source, body } });
      expect(rows[0]?.draft.body).toContain(first);
      expect(rows.at(-1)?.draft.body).toContain(end);
      expect(rows.map(row => row.draft.body).join("")).not.toContain("지도");
      const custom = draftEpisodeSequence({ ...input, count, direction, source: { ...source, body }, events: "\n내 사건" });
      expect(custom[1]?.summary).toBe("내 사건");
      expect(custom[0]?.draft.body).not.toContain(first);
    }
  });

  it("원고의 바닷가를 배경으로 삼고 앞뒤에 적힌 소품으로 빈 회차를 잇는다", () => {
    const last = { ...source, body: "장면 1 — 해변 마을\n유리: “방파제 쪽에 뭔가 떠 있어.”" };
    const free = draftEpisodeSequence({ ...input, source: last });
    expect(free[0]?.summary).toContain("파도");
    expect(free.map(row => row.draft.body).join("")).not.toMatch(/지도|붉은 잉크/u);
    const event = "유리가 수첩 주인을 만난다.";
    const rows = draftEpisodeSequence({ ...input, source: last, events: `유리가 젖은 수첩을 줍는다.\n\n${event}` });
    expect(rows[1]?.summary).toContain("수첩을");
    expect(rows[1]?.draft.body).not.toContain("주인을 만난다");
    expect(rows[2]?.draft.body).toContain(event);
    expect(rows.map(r => r.draft.body).join("\n").split(event)).toHaveLength(2);
    const letter = draftEpisodeSequence({ ...input, count: 5, events: "기차표 뒤에 편지가 있다.\n\n편지의 주인을 찾는다." });
    expect(letter[1]?.summary).toContain("편지를");
    expect(letter[1]?.draft.body).not.toContain("주인을 찾는다");
    const unrelated = draftEpisodeSequence({ ...input, events: "저녁을 먹는다.\n\n다시 저녁이 온다." });
    expect(unrelated[1]?.summary).not.toMatch(/저녁을|편지를|수첩을/u);
  });

  it("다른 장소의 기획 다음에는 그 장소와 화자를 이어받되 작가가 고른 중심인물을 우선한다", () => {
    const plan = { episodeId: "p10", title: "바다", body: "장면 1 — 바닷가\n유리: “나부터 건널게.”", targetCutCount: 8 };
    const planned = new Map([[10, plan]]);
    const rows = draftEpisodeSequence({ ...input, planned });
    expect(rows[1]?.draft).toBe(plan);
    expect(rows[2]?.draft.body).toContain("장면 1 — 바닷가\n유리: “나부터 건널게.”\n유리는");
    const changed = draftEpisodeSequence({ ...input, planned, lead: "연우" });
    expect(changed[2]?.draft.body).toContain("연우는");
    expect(changed[2]?.draft.body).toContain("유리: “나부터 건널게.”");
  });

  it("늘릴 때 마지막 순간을 장소 이름으로 읽지 않고 이전 대본의 끝을 잇는다", () => {
    const original = draftEpisodeSequence({ ...input, finale: "한 걸음 먼저 올라선다." });
    const extra = extendEpisodeSequence(original, 5, input);
    expect(extra.slice(0, 3)).toEqual(original);
    expect(extra[3]?.draft.body).toContain("장면 1 — 등대\n한 걸음 먼저 올라선다.");
    expect(extra[3]?.draft.body).not.toContain("장면 1 — 마지막 순간");
    expect(extra[4]?.draft.body.endsWith("한 걸음 먼저 올라선다.")).toBe(false);
    expect(editSequenceEntry(extra, 2, { body: "서연: “멈춰.”" })[3]?.draft.body.split("\n")[1]).toBe("서연: “멈춰.”");
    expect(extendEpisodeSequence(extra, 101, input)).toBe(extra);
  });

  it.each([
    ["clue", "승강장", "십 분 전", "손가락"],
    ["clue", "등대", "손전등", "철문"],
    ["clue", "무전기", "두 걸음", "무너진"],
    ["clue", "지도", "손금", "골목"],
    ["relationship", "승강장", "손잡이", "개찰구"],
    ["relationship", "헤어진 날 찾은 카페", "컵 홀더", "커피"],
    ["relationship", "메시지", "펭귄", "펭귄"],
    ["reversal", "그림자", "구조 신호", "가로등"],
  ] as const)("3편에서 5편으로 늘리면 앞 결말에 이어지는 새 사건을 짠다 (%s, %s)", (direction, place, first, second) => {
    const options = { ...input, direction, source: { ...source, body: `장면 1 — ${place}\n지우: “봐.”` } };
    const three = draftEpisodeSequence(options);
    const five = extendEpisodeSequence(three, 5, options);
    expect(five.slice(0, 3)).toEqual(three);
    expect(new Set(five.map(row => row.summary)).size).toBe(5);
    expect(new Set(five.map(row => row.draft.body.split("\n").at(-1))).size).toBe(5);
    expect(five[3]?.draft.body).toContain(first);
    expect(five[4]?.draft.body).toContain(second);
    const four = extendEpisodeSequence(three, 4, options);
    expect(extendEpisodeSequence(four, 5, options).map(row => row.summary)).toEqual(five.map(row => row.summary));
    const next = draftEpisodeSequence({ ...options, count: 2, source: { ...source, number: 12, body: three[2]?.draft.body ?? "" } });
    expect(next.map(row => row.summary)).toEqual(five.slice(3).map(row => row.summary));
  });

  it("두 컷 대본도 이전 화의 장소를 유지하고 첫 장면부터 되풀이하지 않는다", () => {
    const options = { ...input, count: 1, defaultPanels: 2 };
    const one = draftEpisodeSequence(options);
    const five = extendEpisodeSequence(one, 5, options);
    expect(five.every(row => row.draft.body.startsWith("장면 1 — 등대\n"))).toBe(true);
    expect(new Set(five.map(row => row.summary)).size).toBe(5);
    expect(reviewedEpisodes(five, true)?.map(row => row.targetCutCount)).toEqual([2, 2, 2, 2, 2]);
  });

  it("긴 묶음이나 반복해서 늘린 분량에서 앞 사건과 결말을 바로 재사용하지 않는다", () => {
    for (const ko of [true, false]) for (const direction of directions) {
      const options = { ...input, ko, direction, source: { ...source, body: ko ? "골목에서 발소리가 들린다." : "Footsteps in the alley." } };
      const three = draftEpisodeSequence(options);
      const last = three[2];
      if (!last) throw new Error("마지막 화가 필요합니다.");
      const custom = ko ? "낯선 발소리가 따라붙는다." : "New footsteps follow.";
      const rewritten = extendEpisodeSequence(editSequenceEntry(three, 2, { body: custom }), 5, options);
      expect(rewritten[2]?.draft.body).toBe(custom);
      expect(rewritten[3]?.draft.body.split("\n")[1]).toBe(custom);
      const edited = editSequenceEntry(three, 2, { body: last.draft.body.replace(/[^\n]+$/u, custom) });
      for (const rows of [
        draftEpisodeSequence({ ...options, count: 12 }),
        extendEpisodeSequence(extendEpisodeSequence(three, 5, options), 8, options),
        extendEpisodeSequence(edited, 7, options),
      ]) {
        expect(new Set(rows.map(row => row.summary)).size).toBe(rows.length);
        expect(new Set(rows.map(row => row.draft.body.split("\n").at(-1))).size).toBe(rows.length);
        expect(rows.slice(1).every((row, i) => row.draft.body.split("\n")[1] === rows[i]?.draft.body.split("\n").at(-1))).toBe(true);
      }
    }
  });

  it("연출 메모나 전기차를 열차 장면으로 읽지 않는다", () => {
    const rows = draftEpisodeSequence({ ...input, source: { ...source, body: "전기차를 타고 이동한다.\n효과음: 기차 소리" } });
    expect(rows[0]?.draft.body).not.toContain("승강장");
  });

  it("한 컷짜리 대본은 앞 화의 마지막 대사만 바꿔도 목차에 적은 핵심 사건을 지킨다", () => {
    const rows = draftEpisodeSequence({ ...input, defaultPanels: 1, events: "문을 연다.\n열쇠를 찾는다." });
    const before = rows[1]?.summary;
    const edited = editSequenceEntry(rows, 0, { body: "시계가 멎는다." });
    expect(edited[1]?.draft.body.split("\n")[1]).toBe("시계가 멎는다.");
    expect(edited[1]?.summary).toBe(before);
    expect(edited[1]?.summary).toBe("열쇠를 찾는다.");
  });

  it("두 번째 장면의 첫 대사가 여러 줄이면 핵심 사건 입력으로 앞부분만 교체하지 않는다", () => {
    const rows = draftEpisodeSequence(input);
    const body = "장면 1 — 방\n컵이 깨진다.\n장면 2 — 거리\n해나: “비밀번호는\n#1234\n잊지 마.”\n장면 3 — 옥상\n불이 켜진다.";
    const row = editSequenceEntry(rows, 0, { body })[0];
    if (!row) throw new Error("편집할 회차가 없어요.");
    expect(row.eventLine).toBeUndefined();
    expect(replaceSequenceEvent(row, "다른 대사")).toBe(body);
    expect(row.analysis.beats[1]?.dialogue).toBe("비밀번호는 #1234 잊지 마.");
  });

  it("사건 칸을 비웠다가 입력해도 다음 대사는 그대로 보존한다", () => {
    const [original] = draftEpisodeSequence(input);
    if (!original?.eventLine) throw new Error("사건 줄이 필요해요.");
    const empty = editSequenceEntry([original], 0, { body: replaceSequenceEvent(original, "") })[0];
    if (!empty?.eventLine) throw new Error("빈 줄을 보존해야 해요.");
    const body = replaceSequenceEvent(empty, "고쳐 쓴 사건");
    expect(body).toEqual(original.draft.body.replace(original.summary, "고쳐 쓴 사건"));
    expect(editSequenceEntry([empty], 0, { body })[0]?.summary).toBe("고쳐 쓴 사건");
  });

  it("빈 줄을 건너뛰어 배정하고 지정한 대사로 마지막 회차를 끝낸다", () => {
    const events = "등대가 어두워진다.\r\n\r\n도윤이 불을 붙인다.\r\n";
    const finale = "유리: “드디어 돌아왔구나.”";
    const rows = draftEpisodeSequence({ ...input, events, finale, lead: "유리", defaultPanels: 35,
      source: { ...source, nextOpening: "뱃고동이 두 번 울린다." } });
    expect(rows[0]?.draft.body).toContain("유리는");
    expect(rows[0]?.draft.body).not.toContain("도윤은");
    expect(rows[0]?.draft.body.split("\n")[1]).toBe("뱃고동이 두 번 울린다.");
    expect(rows[0]?.draft.body).toContain("등대가 어두워진다.");
    expect(rows[1]?.draft.body).not.toContain("도윤이 불을 붙인다.");
    expect(rows[2]?.draft.body).toContain("도윤이 불을 붙인다.");
    expect(rows[2]?.draft.body.endsWith(finale)).toBe(true);
    expect(rows.flatMap(row => row.draft.body.split("\n")).filter(l => l === finale)).toHaveLength(1);
    expect(reviewedEpisodes(rows, true)?.map(item => item.targetCutCount)).toEqual([35, 35, 35]);
    expect(draftEpisodeSequence({ ...input, events, count: 2 })).toEqual([]);
  });

  it("편집한 결말로 다음 화의 첫 줄만 고치고, 직접 쓴 화는 덮어쓰지 않는다", () => {
    const rows = draftEpisodeSequence(input);
    const before = JSON.stringify(rows);
    const body = "지우: “안개 속에서 발소리가 들려.”";
    const named = editSequenceEntry(rows, 1, { title: "젖은 신발", count: "8" });
    const edited = editSequenceEntry(named, 0, { body });
    expect(edited[1]?.draft.body.split("\n")[1]).toBe(body);
    expect(edited[1]?.draft.title).toBe("젖은 신발");
    expect(edited[1]?.count).toBe("8");
    expect(edited[2]).toBe(rows[2]);
    const custom = editSequenceEntry(edited, 1, { body: "내가 쓴 장면.\n\n그대로 남을 마지막 줄." });
    const again = editSequenceEntry(custom, 0, { body: "길이 끊긴다." });
    expect(again[1]).toBe(custom[1]);
    expect(again[2]?.draft.body).toContain("그대로 남을 마지막 줄.");
    expect(JSON.stringify(rows)).toBe(before);
  });

  it("중간 기획의 본문과 목표 컷 수를 그대로 두고 그 마무리에서 이어 쓴다", () => {
    const plan = { episodeId: "p10", title: "바다", body: "장면 1 — 바닷가\n유리: “나부터 건널게.”", targetCutCount: 8 };
    const planned = new Map([[10, plan]]);
    const rows = draftEpisodeSequence({ ...input, planned, defaultPanels: 9 });
    const edited = editSequenceEntry(rows, 0, { body: "열쇠가 부러진다." });
    expect(edited[1]?.draft).toEqual(plan);
    expect(edited.map(item => item.count)).toEqual(["9", "8", "9"]);
    expect(edited[2]?.draft.body.split("\n")[1]).toBe("유리: “나부터 건널게.”");
    expect(draftEpisodeSequence({ ...input, planned, events: "\n내가 쓴 사건" })).toHaveLength(0);
    expect(draftEpisodeSequence({ ...input, planned, count: 2, finale: "다른 결말" })).toHaveLength(0);
  });

  it.each([0, -1, 1.2, Infinity, NaN, MAX_STORY_CHAPTERS + 1])("입력할 수 없는 화수 %s를 거절한다", count => {
    expect(draftEpisodeSequence({ ...input, count })).toEqual([]);
  });

  it("시작할 단서가 없으면 비워 두고 새 사건이 있으면 바로 시작한다", () => {
    const blank = { ...input, source: { ...source, body: "" } };
    expect(draftEpisodeSequence(blank)).toHaveLength(0);
    expect(draftEpisodeSequence({ ...blank, events: "버튼이 눌린다." })[0]?.draft.body).toContain("버튼이 눌린다.");
  });

  it("고친 대본의 장면 수와 분량을 확인하되 입력 자체는 그대로 유지한다", () => {
    const rows = draftEpisodeSequence(input);
    for (const patch of [{ count: "" }, { count: "1" }, { count: "1.5" }, { count: String(MAX_STORY_PANELS + 1) },
      { title: " " }, { body: "장면 1 — 빈 방" }, { body: "A".repeat(120001) }]) {
      expect(reviewedEpisodes(editSequenceEntry(rows, 1, patch), true)).toBeNull();
    }
    const script = "장면 1 — 역\n한 사람이 내린다.";
    const one = editSequenceEntry(rows, 1, { body: script, count: "1" });
    expect(reviewedEpisodes(one, true)?.[1]).toMatchObject({ targetCutCount: 1, body: script });
    const two = editSequenceEntry(one, 1, { body: script + "\n\n장면 2 — 승강장\n한 사람이 탄다." });
    expect(two[1]?.count).toBe("1");
    expect(two[1] && sequenceEntryIssue(two[1], true)).toContain("최소 2컷");
  });

  it("제목을 직접 바꿔도 다음 빈 번호부터 시작하고 영어 장면을 만든다", () => {
    const number = nextChapterNumber([{ title: "7화" }, { title: "A new start", episodeNumber: 12 }]);
    expect(number).toBe(13);
    const rows = draftEpisodeSequence({ ...input, ko: false, lead: "Jane", source: { ...source, number, body: "The last bus leaves." } });
    expect(rows[0]?.draft.title.startsWith("Episode 13 · ")).toBe(true);
    expect(rows[0]?.draft.body).toContain("Jane takes a breath");
    expect(rows[2]?.draft.body).toContain("Scene 3");
    expect(rows.every(row => !/[가-힣]/u.test(row.draft.body))).toBe(true);
  });
});

describe("여러 화의 실제 컷 계획", () => {
  const initial = createStudioStoryDevelopmentDocument();
  const drafts = reviewedEpisodes(draftEpisodeSequence({ ...input, count: 5, defaultPanels: 60 }), true) ?? [];
  const chapters = [...initial.chapters, ...drafts.map((draft, i) =>
    ({ ...draft, id: `chapter-${i + 2}`, status: "draft" as const, sequenceId: "sequence" }))];

  it("5편 300컷을 서로 다른 장면과 회차에 배정하고 재적용을 막는다", () => {
    const result = planStudioSequence(chapters, [], "sequence", true);
    const beats = result?.beats ?? [];
    expect(beats).toHaveLength(300);
    expect(new Set(beats.map(beat => beat.id)).size).toBe(300);
    expect(new Set(beats.map(beat => beat.sceneId)).size).toBe(15);
    expect(beats.map(beat => beat.order)).toEqual(Array.from({ length: 300 }, (_, i) => i));
    for (const chapter of chapters.slice(1)) {
      const linked = beats.filter(beat => beat.sourceChapterId === chapter.id);
      expect(linked).toHaveLength(60);
      expect(linked.at(-1)?.summary).toBe(chapter.body.split("\n").at(-1));
    }
    expect(planStudioSequence(chapters, beats, "sequence", true)).toBeNull();
  });

  it("다른 대본과 연결된 같은 기획에 컷을 중복해서 넣지 않는다", () => {
    const beat = draftEpisodeSequence(input)[0]?.analysis.beats[0];
    if (!beat) throw new Error("기존 컷이 필요해요.");
    const original = { ...beat, episodeId: "season-episode", sourceChapterId: "deleted-chapter" };
    const imported = chapters.map(item => item.id === "chapter-3" ? { ...item, episodeId: "season-episode" } : item);
    const result = planStudioSequence(imported, [original], "sequence", true);
    expect(result?.beats).toHaveLength(241);
    expect(result?.beats?.filter(row => row.episodeId === original.episodeId)).toEqual([original]);
    expect(result?.beats?.some(row => row.sourceChapterId === "chapter-3")).toBe(false);
  });

  it("따옴표 안의 두 문장과 여러 줄 대사를 화자가 있는 한 컷으로 옮긴다", () => {
    const source = chapters[1];
    if (!source) throw new Error("대본이 필요합니다.");
    const text = "따라오는 게 아니야. 날 앞질러 가고 있어.";
    const script = { ...source, body: "앞을 본다.\n해나: “따라오는 게 아니야.\n날 앞질러 가고 있어.”", targetCutCount: 2 };
    const result = planStudioSequence([script], [], "sequence", true);
    expect(result?.beats?.at(-1)).toMatchObject({ summary: `해나: “${text}”`, dialogue: text, kind: "dialogue" });
  });

  it("먼저 작업한 중간 화를 살리고 그 전과 뒤에 새 컷을 넣는다", () => {
    const original = draftEpisodeSequence(input)[0]?.analysis.beats[0];
    if (!original) throw new Error("첫 컷이 필요합니다.");
    const existing = { ...original, sourceChapterId: "chapter-3", summary: "직접 그린 컷", order: 0 };
    const result = planStudioSequence(chapters, [existing], "sequence", true);
    expect(result?.beats).toHaveLength(241);
    expect(result?.beats?.[60]).toEqual({ ...existing, order: 60 });
    expect(existing.order).toBe(0);
    const broken = chapters.map(item => item.id === "chapter-4" ? { ...item, targetCutCount: 1 } : item);
    expect(planStudioSequence(broken, [existing], "sequence", true)?.error?.id).toBe("chapter-4");
  });
});
