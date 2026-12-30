import { describe, expect, it } from "vitest";
import { createStudioStoryDevelopmentDocument, MAX_STORY_CHAPTERS } from "./story-adaptation";
import { clueSubplots } from "./story-clue-subplots";
import { nextChapterNumber, type StoryDirection } from "./story-continuation";
import {
  draftEpisodeSequence, editSequenceEntry, extendEpisodeSequence, previewEpisodeReply, previewSequenceTargets, replaceSequenceEvent, reviewedEpisodes, sequenceEntryIssue,
  type EpisodeSequenceInput,
} from "./story-episode-sequence";
import { MAX_STORY_PANELS } from "./story-panel-count";
import { relationshipSubplots } from "./story-relationship-subplots";
import { reversalSubplots } from "./story-reversal-subplots";
import { readStudioStorySceneSources } from "./studio-story-scene-source";
import { planStudioSequence } from "../studio-shell/studio-story-plan-update";

const source = {
  title: "8화 · 등대", body: "장면 1 — 등대\n도윤: “해가 뜨면 출발해.”\n효과음: 파도",
  synopsis: "", logline: "", number: 9,
};
const input: EpisodeSequenceInput = { source, count: 3, direction: "clue", events: "", finale: "", lead: "", ko: true };
const directions: StoryDirection[] = ["clue", "relationship", "reversal"];

describe("여러 화 전개와 대본", () => {
  it.each(["10, 9, 8", "10컷·9컷·8컷", "10\t9\t8\r\n", "10\r\n9\r\n8\r\n", "10 panels，9，8"])(
    "표에서 복사한 목표 %s를 보이는 편수만큼 적용하고 숨긴 화와 원문을 유지한다", text => {
      const rows = draftEpisodeSequence({ ...input, count: 5, defaultPanels: 10 });
      const preview = previewSequenceTargets(rows, 3, text, true);
      if (!preview.ok) throw new Error(preview.message);
      expect(preview.total).toBe(27);
      expect(preview.changes).toEqual([
        { number: 10, before: "10", after: "9" }, { number: 11, before: "10", after: "8" },
      ]);
      expect(preview.rows.map(row => row.count)).toEqual(["10", "9", "8", "10", "10"]);
      expect(rows.map(row => row.count)).toEqual(Array(5).fill("10"));
      for (const i of [0, 3, 4]) expect(preview.rows[i]).toBe(rows[i]);
      for (const [i, row] of preview.rows.entries()) expect(row.draft).toBe(rows[i]?.draft);
    },
  );

  it.each(["8,9", "8,9,10,11", "8,,10", "8\n\n10", "\t8\t10", "8\t10\t", "8,1,10", "8,-1,10",
    "8,0,10", "8,181,10", "8,2.5,10", "8,1e1,10", "8,=SUM(A1),10", "8,10,9\n\n"])(
    "값이 빠지거나 잘못된 %s를 일부만 적용하지 않는다", text => {
      const rows = draftEpisodeSequence({ ...input, defaultPanels: 12 });
      const result = previewSequenceTargets(rows, rows.length, text, true);
      expect(result.ok).toBe(false);
      expect(result).not.toHaveProperty("rows");
      expect(rows.map(row => row.count)).toEqual(["12", "12", "12"]);
    },
  );

  it.each([
    [" 8컷， 181컷 ，10", 5, 9],
    ["10\t\t10", 3, 3],
    ["8\r\n0\r\n8\r\n", 2, 3],
    ["=1+1, 10, 10", 0, 4],
    ["10·10·  0 ", 8, 9],
  ] as const)("잘못된 값은 입력칸의 줄바꿈과 공백을 기준으로 선택한다 (%s)", (text, start, end) => {
    const rows = draftEpisodeSequence({ ...input, defaultPanels: 10 });
    expect(previewSequenceTargets(rows, 3, text, true)).toMatchObject({ ok: false, selection: { start, end } });
    expect(rows.map(row => row.count)).toEqual(["10", "10", "10"]);
  });

  it("개수가 맞아도 표의 여러 열을 임의로 펼치지 않는다", () => {
    const rows = draftEpisodeSequence({ ...input, count: 4 });
    expect(previewSequenceTargets(rows, 4, "10\t9\r\n8\t7\r\n", true)).toEqual({
      ok: false, message: "표에서 한 줄이나 한 열만 복사해 주세요.",
    });
  });

  it("가져온 기획의 목표는 대시로 유지하고 새 목표를 줘도 원본에는 기록하지 않는다", () => {
    const plan = { title: "아침", body: "서연: “더 기다려.”", episodeId: "preserved", targetCutCount: 18 };
    const rows = draftEpisodeSequence({ ...input, planned: new Map([[10, plan]]), defaultPanels: 9 });
    const kept = previewSequenceTargets(rows, 3, "6, -, 14", true);
    if (!kept.ok) throw new Error(kept.message);
    expect(kept.rows[1]).toBe(rows[1]);
    expect(kept.total).toBe(38);
    const changed = previewSequenceTargets(kept.rows, 3, "-, 15, -", false);
    if (!changed.ok) throw new Error(changed.message);
    expect(reviewedEpisodes(changed.rows, true)?.[1]).toMatchObject({ ...plan, targetCutCount: 15 });
    expect(plan.targetCutCount).toBe(18);
    expect(changed.rows[1]?.draft).toBe(plan);
  });

  it("100편 중 마지막 목표만 달라도 정확한 회차와 합계를 보여 준다", () => {
    const rows = draftEpisodeSequence({ ...input, count: 100, source: { ...source, number: 1 }, defaultPanels: 9 });
    const next = previewSequenceTargets(rows, 100, [...Array<string>(99).fill("-"), "180"].join("\n"), false);
    if (!next.ok) throw new Error(next.message);
    expect(next.changes).toEqual([{ number: 100, before: "9", after: "180" }]);
    expect(next.total).toBe(1071);
    expect(previewSequenceTargets(rows, 101, "-", false).ok).toBe(false);
    expect(previewSequenceTargets(rows, 100, "1".repeat(4097), false).ok).toBe(false);
  });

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

  it.each([
    ["clue", true, "장면 1 — 승강장\n지우: “네가 두고 간 나침반을 찾았어.”", "손끝의 북쪽", "서로의 북쪽"],
    ["relationship", true, "수아: “우산은 어디 뒀어?”", "젖은 어깨", "웅덩이 건너편"],
    ["reversal", true, "주머니 안에서 열쇠가 떨어진다.", "못 쓰는 열쇠", "눈높이"],
    ["clue", true, "녹음기를 집어 든다.", "한쪽만 들리는 비", "내가 틀린 음"],
    ["relationship", false, "Mia: “Did you pack your earphones?”", "Dead air", "Off script"],
    ["clue", false, "Pat: “I brought a compass.”", "True north", "Each other’s north"],
  ] as const)("마지막 장면의 소재를 다섯 화에 걸쳐 풀어낸다 (%s, %s, %s)", (direction, ko, body, title, ending) => {
    const options = { ...input, direction, ko, source: { ...source, body }, defaultPanels: 12 };
    const three = draftEpisodeSequence(options);
    const five = draftEpisodeSequence({ ...options, count: 5 });
    expect(three[0]?.draft.title).toContain(title);
    expect(five[4]?.draft.title).toContain(ending);
    expect(extendEpisodeSequence(three, 5, options)).toEqual(five);
    const edited = editSequenceEntry(three, 0, { title: "My first", count: "7" });
    const more = extendEpisodeSequence(edited, 5, options);
    expect(more[0]).toBe(edited[0]);
    expect(reviewedEpisodes(more, ko)?.map(row => row.targetCutCount)).toEqual([7, 12, 12, 12, 12]);
  });

  it("단어 일부를 소품으로 읽거나 작가의 사건과 마지막 장면에 새 줄거리를 덧붙이지 않는다", () => {
    const nearby = draftEpisodeSequence({ ...input, direction: "relationship", source: { ...source, body: "우산동에 도착했다." } });
    expect(nearby[0]?.draft.title).not.toContain("젖은 어깨");
    const events = "불빛이 꺼진다.";
    const finale = "수아: “다시 와.”";
    const rows = draftEpisodeSequence({ ...input, source: { ...source, body: "나침반을 들었다." }, events, finale });
    expect(rows[0]?.summary).toBe(events);
    expect(rows.at(-1)?.draft.body.endsWith(finale)).toBe(true);
    expect(rows.map(row => row.draft.title).join(" ")).not.toContain("손끝의 북쪽");
  });

  it("각 소재의 한국어 조사와 영어 단어를 읽고 다섯 화의 대사와 끝 장면을 순서대로 잇는다", () => {
    const stories = { clue: clueSubplots, relationship: relationshipSubplots, reversal: reversalSubplots };
    for (const direction of directions) {
      const known = new Set<string>();
      for (const story of stories[direction]) {
        for (const cue of story.cues) {
          expect(known.has(cue)).toBe(false);
          known.add(cue);
          const ko = /[가-힣]/u.test(cue);
          const body = ko ? `정민: “여기 ${cue}도 있어.”` : `Sky: “Look at that ${cue}!”`;
          const expected = ko ? story.ko : story.en;
          const rows = draftEpisodeSequence({ ...input, source: { ...source, body }, ko, direction, count: 5 });
          expect(rows.map(row => row.summary), cue).toEqual(expected.map(turn => turn[1]));
          for (const [i, turn] of expected.entries()) {
            const text = rows[i]?.draft.body ?? "";
            expect(text.includes(turn[2]) && text.endsWith(turn[3]), cue).toBe(true);
            expect(text.split("\n")[1]).toBe(expected[i - 1]?.[3] ?? body);
          }
        }
      }
    }
  });

  it("한 소품을 거듭 언급해도 앞서 발견한 같은 단서를 다시 제안하지 않는다", () => {
    const events = "편지를 줍는다.\n\n편지를 접는다.\n\n편지를 보낸다.";
    const rows = draftEpisodeSequence({ ...input, count: 5, events });
    expect(rows[1]?.summary).toContain("편지를 빛에");
    expect(rows[3]?.summary).toContain("편지 위에");
    expect(rows[4]?.summary).toBe("편지를 보낸다.");
  });

  it("마지막 대사를 고치고 편수를 늘려도 새로 등장한 소품을 저장 후 이어 쓸 때와 똑같이 읽는다", () => {
    const options = { ...input, direction: "relationship" as const, source: { ...source, body: "창밖을 바라본다." } };
    const short = draftEpisodeSequence(options);
    const body = short[2]?.draft.body.replace(/[^\n]+$/u, "수아: “우산은 어디 뒀어?”") ?? "";
    const edited = editSequenceEntry(short, 2, { body, count: "15" });
    const five = extendEpisodeSequence(edited, 5, options);
    const reopened = draftEpisodeSequence({ ...options, source: { ...options.source, body, number: 12 }, count: 2 });
    expect(five[2]).toBe(edited[2]);
    expect(five[3]?.draft.title).toContain("젖은 어깨");
    expect(five.slice(3).map(row => row.summary)).toEqual(reopened.map(row => row.summary));
  });

  it.each([14, 100])("%i편의 사건을 직접 적으면 빈칸 전용 줄거리가 작가의 대사와 결말에 끼어들지 않는다", count => {
    const events = Array.from({ length: count }, (_, i) => `${i + 1}번째 역에 기차가 멈춘다.`);
    const options = { ...input, count, events: events.join("\n"), source: { ...source, body: "열차가 들어온다." } };
    const rows = draftEpisodeSequence(options);
    expect(rows.map(row => row.summary)).toEqual(events);
    expect(rows.map(row => row.draft.body).join("\n")).not.toMatch(/저 손가락은 누구|사진을 옆으로|나침반|태엽 새|파란 실/u);
  });

  it.each([
    ["문이 닫히는 소리가 들린다.", "귀를 기울인다."],
    ["손가락이 떨린다.", "손가락을 살짝 구부린 채 멈춘다."],
    ["손바닥만 한 그림책이 펼쳐진다.", "잠시 숨을 고르고 고개를 든다."],
    ["불빛이 반짝인다.", "초점을 맞춘다."],
  ])("앞 화의 끝 장면에 맞게 첫 반응을 잡는다 (%s)", (body, reaction) => {
    const [row] = draftEpisodeSequence({ ...input, source: { ...source, body } });
    expect(row?.draft.body.split("\n")[2]).toContain(reaction);
  });

  it("긴 기획에서 빈 두 화만 골라 작은 사건을 마무리하고 지정한 기획과 사건의 순서를 보존한다", () => {
    const proposal = { title: "작가의 선택", episodeId: "season", body: "장면 1 — 터널\n혜수: “둘만 들어가자.”", targetCutCount: 7 };
    const planned = new Map([[12, proposal]]);
    const events = "기차가 떠난다.\n\n\n\n터널이 닫힌다.";
    const rows = draftEpisodeSequence({ ...input, count: 20, source: { ...source, body: "내일 떠날 채비를 한다." }, events, planned });
    expect(rows[1]?.draft.title).toContain("접힌 어깨");
    expect(rows[2]?.draft.title).toContain("어깨가 벌어지면");
    expect(rows[3]?.draft).toBe(proposal);
    expect(rows[3]?.count).toBe("7");
    expect(rows[4]?.summary).toBe("터널이 닫힌다.");
    expect(rows[4]?.draft.body).toContain("혜수: “둘만 들어가자.”");
    expect(new Set(rows.map(row => row.draft.body.split("\n").at(-1))).size).toBe(rows.length);
  });

  it.each(directions)("장편에서도 같은 대사와 끝 장면을 시간대만 바꿔 되풀이하지 않는다 (%s)", direction => {
    for (const ko of [true, false]) {
      const options = { ...input, direction, ko, source: { ...source, body: ko ? "창밖을 바라본다." : "A face at the window." } };
      const short = draftEpisodeSequence(options);
      const five = extendEpisodeSequence(short, 5, options);
      const long = extendEpisodeSequence(five, 50, options);
      const grown = extendEpisodeSequence(long, MAX_STORY_CHAPTERS, options);
      expect(grown.slice(0, 5)).toEqual(five);
      expect(grown.slice(5, 50)).toEqual(long.slice(5));
      for (const rows of [draftEpisodeSequence({ ...options, count: 20 }),
        draftEpisodeSequence({ ...options, count: MAX_STORY_CHAPTERS }), grown]) {
        const scripts = rows.map(row => readStudioStorySceneSources(row.draft.body).scenes);
        const endings = scripts.map(scenes => scenes[2]?.text);
        const lines = scripts.map(scenes => scenes[1]?.text.split("\n").at(-1));
        expect(new Set(endings).size).toBe(rows.length);
        expect(new Set(lines).size).toBe(rows.length);
        expect(new Set(rows.map(row => row.summary)).size).toBe(rows.length);
        expect(scripts.slice(1).every((scenes, i) => scenes[0]?.text.split("\n")[0] === endings[i])).toBe(true);
        if (!ko) expect(rows.some(row => /[가-힣]/u.test(row.draft.body))).toBe(false);
      }
    }
  });

  it("한 컷짜리 대본은 앞 화의 마지막 대사만 바꿔도 목차에 적은 핵심 사건을 지킨다", () => {
    const rows = draftEpisodeSequence({ ...input, defaultPanels: 1, events: "문을 연다.\n열쇠를 찾는다." });
    const before = rows[1]?.summary;
    const edited = editSequenceEntry(rows, 0, { body: "시계가 멎는다." });
    expect(edited[1]?.draft.body.split("\n")[1]).toBe("시계가 멎는다.");
    expect(edited[1]?.summary).toBe(before);
    expect(edited[1]?.summary).toBe("열쇠를 찾는다.");
  });

  it("한 컷 초안 끝을 직접 고쳐도 같은 화의 핵심 사건을 목차에 남긴다", () => {
    const event = "우표 한 장이 떨어진다.";
    const [row] = draftEpisodeSequence({ ...input, defaultPanels: 1, events: event });
    if (!row) throw new Error("첫 번째 초안이 필요해요.");
    const body = row.draft.body.replace(/[^\n]+$/u, "도윤: “누가 보냈지?”");
    expect(editSequenceEntry([row], 0, { body })[0]?.summary).toBe(event);
    expect(editSequenceEntry([row], 0, { body: body.replace(event, "봉투가 열린다.") })[0]?.summary).not.toBe(event);
  });

  it.each([1, 2, 8])("앞 화의 결말이 다음 화의 사건이나 결말과 같으면 한 번만 쓰고 새 결말로 다시 연결한다 (%i컷)", defaultPanels => {
    const event = "우표 한 장이 떨어진다.";
    const finale = "도윤: “이거 내 우표야.”";
    const rows = draftEpisodeSequence({ ...input, count: 2, defaultPanels, events: "\n" + event, finale });
    const same = editSequenceEntry(rows, 0, { body: event });
    expect(same[1]?.draft.body.split("\n").filter(line => line === event)).toHaveLength(1);
    const sameEnd = editSequenceEntry(same, 0, { body: finale });
    expect(sameEnd[1]?.draft.body.split("\n").filter(line => line === finale)).toHaveLength(1);
    const back = editSequenceEntry(sameEnd, 0, { body: "바람이 분다." });
    expect(back[1]?.draft.body.split("\n")[1]).toBe("바람이 분다.");
    expect(back[1]?.summary).toBe(event);
    expect(back[1]?.draft.body.endsWith(finale)).toBe(true);
    const manual = editSequenceEntry(same, 1, { body: "직접 고친 도입\n" + event });
    expect(editSequenceEntry(manual, 0, { body: finale })[1]).toBe(manual[1]);
  });

  it("처음부터 앞 화의 결말과 다음 화 사건이 겹쳐 도입을 뺀 경우도 새 결말로 이어간다", () => {
    const first = "유리창에 김이 서린다.";
    const plan = { episodeId: "first", title: "등대", body: first };
    const rows = draftEpisodeSequence({ ...input, count: 2, planned: new Map([[9, plan]]), events: "\n" + first });
    expect(rows[1]?.draft.body.split("\n").filter(line => line === first)).toHaveLength(1);
    const end = "우체국 문이 열린다.";
    const edited = editSequenceEntry(rows, 0, { body: end });
    expect(edited[1]?.draft.body.split("\n")[1]).toBe(end);
    expect(edited[1]?.summary).toBe(first);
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

describe("한 화의 다른 전개", () => {
  const event = "소연이 편지 봉투를 내민다.";
  const finale = "소연: “" + "기다릴게. ".repeat(50) + "다음 역에서 만나.”";

  it.each([1, 2, 8, 14])("%i컷에서도 지정한 도입·핵심 사건·긴 결말·목표를 그대로 두고 대사를 바꿨다가 복원한다", defaultPanels => {
    const nextOpening = "가로등이 꺼진다.";
    const [row] = draftEpisodeSequence({
      ...input, source: { ...source, nextOpening }, count: 1, lead: "지우", events: event, finale, defaultPanels,
    });
    if (!row?.reply) throw new Error("비교할 대사가 필요해요.");
    const before = JSON.stringify(row);
    const proposals = directions.map(direction => {
      const proposed = previewEpisodeReply(row, direction, true, "지우");
      if (!proposed?.reply) throw new Error("다른 전개가 필요해요.");
      expect(proposed.draft.body).toBe(row.draft.body.replace(row.reply?.text ?? "", proposed.reply.text));
      expect(proposed.draft.body).toContain(nextOpening);
      expect(proposed.draft.body.endsWith(finale)).toBe(true);
      expect(proposed.reply.text).toContain("지우: “");
      expect(proposed.summary).toBe(event);
      expect(proposed.analysis.scenes.length).toBe(row.analysis.scenes.length);
      const [draft] = reviewedEpisodes([proposed], true) ?? [];
      expect(draft).toEqual({ ...proposed.draft, episodeNumber: row.number, targetCutCount: defaultPanels });
      expect(previewEpisodeReply(proposed, "restore", true, "")).toEqual(row);
      return proposed.reply.text;
    });
    expect(new Set(proposals).size).toBe(3);
    expect(proposals[2]).toContain("지우가 첫 글자");
    expect(proposals[2]).toContain("내 글씨잖아");
    expect(JSON.stringify(row)).toBe(before);
  });

  it("제안 채택 뒤 제목과 앞 화 결말, 컷 수를 고친 다음 원래 대사만 되돌린다", () => {
    const rows = draftEpisodeSequence({ ...input, events: "\n" + event });
    const row = rows[1];
    if (!row?.reply) throw new Error("두 번째 대본이 필요해요.");
    const chosen = previewEpisodeReply(row, "reversal", true, "");
    if (!chosen) throw new Error("반전을 미리 볼 수 있어야 해요.");
    const changed = rows.map((item, i) => i === 1 ? chosen : item);
    const retitled = editSequenceEntry(changed, 1, { title: "편지의 주인", count: "14" });
    const updated = editSequenceEntry(retitled, 0, { body: "시계가 멈춘다." });
    const current = updated[1];
    if (!current) throw new Error("바뀐 회차가 필요해요.");
    const restored = previewEpisodeReply(current, "restore", true, "");
    expect(restored?.draft.title).toBe("편지의 주인");
    expect(restored?.count).toBe("14");
    expect(restored?.draft.body).toBe(editSequenceEntry(rows, 0, { body: "시계가 멈춘다." })[1]?.draft.body);
    expect(updated[2]).toBe(rows[2]);
  });

  it("받아들인 대사를 직접 고치면 원문을 덮지 않고 두 번째 장면에만 덧붙인다", () => {
    const [first] = draftEpisodeSequence({ ...input, events: event });
    if (!first) throw new Error("첫 번째 회차가 필요해요.");
    const changed = previewEpisodeReply(first, "clue", true, "");
    if (!changed?.reply) throw new Error("단서 대사가 필요해요.");
    const custom = "민서: “아직은\n보여 줄 수 없어.”  ";
    const body = changed.draft.body.replace(changed.reply.text, custom);
    const revised = editSequenceEntry([changed], 0, { body })[0];
    if (!revised) throw new Error("수정할 대본이 필요해요.");
    expect(previewEpisodeReply(revised, "restore", true, "")).toBeNull();
    const extra = previewEpisodeReply(revised, "relationship", true, "");
    if (!extra?.reply) throw new Error("새 대사를 덧붙일 수 있어야 해요.");
    expect(extra.draft.body).toContain(custom + "\n" + extra.reply.text);
    expect(extra.reply.original).toBe("");
    expect(previewEpisodeReply(extra, "restore", true, "")?.draft.body).toBe(body);
  });

  it("앞 화의 최신 결말이 제안한 대사와 같으면 취소할 때도 그 문장을 한 번 남긴다", () => {
    const rows = draftEpisodeSequence({ ...input, events: "\n" + event });
    const row = rows[1];
    if (!row) throw new Error("다음 화가 필요해요.");
    const proposed = previewEpisodeReply(row, "clue", true, "");
    const line = proposed?.reply?.text.split("\n").at(-1);
    if (!proposed || !line) throw new Error("제안한 대사가 필요해요.");
    const changed = rows.map((entry, i) => i === 1 ? proposed : entry);
    const second = editSequenceEntry(changed, 0, { body: line })[1];
    if (!second) throw new Error("두 번째 대본이 필요해요.");
    expect(second.draft.body.split("\n").filter(text => text === line)).toHaveLength(1);
    const restored = previewEpisodeReply(second, "restore", true, "");
    expect(restored?.draft.body.split("\n")[1]).toBe(line);
    expect(restored?.draft.body).toBe(editSequenceEntry(rows, 0, { body: line })[1]?.draft.body);
  });

  it("원래 대사를 다른 장면에 한 번 더 썼다면 취소 뒤 두 대사 모두 직접 쓴 문장으로 보호한다", () => {
    const [row] = draftEpisodeSequence({ ...input, count: 1, events: event, defaultPanels: 14, finale });
    if (!row?.reply) throw new Error("원래 대사가 필요해요.");
    const chosen = previewEpisodeReply(row, "reversal", true, "");
    if (!chosen?.reply) throw new Error("채택할 대사가 필요해요.");
    const ending = row.reply.text + "\n" + finale;
    const [edited] = editSequenceEntry([chosen], 0, { body: chosen.draft.body.replace(finale, ending) });
    if (!edited) throw new Error("수정한 대본이 필요해요.");
    const restored = previewEpisodeReply(edited, "restore", true, "");
    if (!restored) throw new Error("반복한 대사를 보존하고 전개를 취소할 수 있어야 해요.");
    expect(restored.draft.body).toBe(row.draft.body.replace(finale, ending));
    expect(restored.reply).toBeUndefined();
    expect(restored.count).toBe("14");
    const next = previewEpisodeReply(restored, "relationship", true, "도윤");
    if (!next?.reply) throw new Error("새 제안이 필요해요.");
    expect(next.reply.original).toBe("");
    expect(next.draft.body.split(row.reply.text)).toHaveLength(3);
    expect(previewEpisodeReply(next, "restore", true, "")?.draft.body).toBe(restored.draft.body);
  });

  it("채택한 제안 자체를 두 번 썼다면 어느 쪽도 임의로 취소하지 않는다", () => {
    const [row] = draftEpisodeSequence({ ...input, count: 1, events: event, finale });
    if (!row) throw new Error("초안이 필요해요.");
    const chosen = previewEpisodeReply(row, "reversal", true, "");
    if (!chosen?.reply) throw new Error("채택할 대사가 필요해요.");
    const body = chosen.draft.body.replace(finale, chosen.reply.text + "\n" + finale);
    const [edited] = editSequenceEntry([chosen], 0, { body });
    if (!edited) throw new Error("수정한 대본이 필요해요.");
    expect(edited.reply).toBeUndefined();
    expect(previewEpisodeReply(edited, "restore", true, "")).toBeNull();
    expect(edited.draft.body).toBe(body);
  });

  it("작가가 제안한 대사를 새 결말 장면으로 옮기면 이후 비교나 취소로 지우지 않는다", () => {
    const [row] = draftEpisodeSequence({ ...input, events: event, defaultPanels: 2 });
    if (!row) throw new Error("두 장면 초안이 필요해요.");
    const selected = previewEpisodeReply(row, "reversal", true, "");
    if (!selected?.reply) throw new Error("채택할 대사가 필요해요.");
    const newEnding = "장면 3 — 문밖\n" + selected.reply.text;
    const body = selected.draft.body.replace(selected.reply.text, newEnding);
    const [moved] = editSequenceEntry([selected], 0, { body, count: "3" });
    if (!moved) throw new Error("장면을 옮긴 초안이 필요해요.");
    expect(moved.analysis.scenes).toHaveLength(3);
    expect(previewEpisodeReply(moved, "restore", true, "")).toBeNull();
    const extra = previewEpisodeReply(moved, "clue", true, "");
    expect(extra?.draft.body).toContain(newEnding);
    expect(extra?.reply?.original).toBe("");
  });

  it.each([
    ["나", "메신저 입력 표시가 깜빡인다.", true, /나가 |빛의 간격/u],
    ["I", "Someone plays the last note.", false, /I \w+s\b|paper|name here/iu],
    ["You", "The words appear letter by letter.", false, /You \w+s\b|paper|name here/iu],
    ["민", "휴대폰으로 단체 사진을 찍으려고 모인다.", true, /접힌|사진을 뒤집|모서리/u],
  ] as const)("‘%s’의 지문 주어와 소재를 문맥에 맞게 고른다", (lead, events, ko, avoid) => {
    const [row] = draftEpisodeSequence({ ...input, source: { ...source, body: "…" }, count: 1, events, lead, ko });
    if (!row) throw new Error("초안이 필요해요.");
    for (const direction of directions) {
      const text = previewEpisodeReply(row, direction, ko, lead)?.reply?.text;
      expect(text).toContain(lead + ": “");
      expect(text).not.toMatch(avoid);
    }
  });

  it("가져온 기획과 장면 경계가 불분명한 원문에는 전개를 삽입하지 않는다", () => {
    const [draft] = draftEpisodeSequence(input);
    if (!draft) throw new Error("원본 대본이 필요해요.");
    const [imported] = draftEpisodeSequence({ ...input, planned: new Map([[9, { ...draft.draft, episodeId: "fixed" }]]) });
    const [manual] = editSequenceEntry([draft], 0, { body: "지우: “그대로 두자.”" });
    if (!imported || !manual) throw new Error("검사할 대본이 필요해요.");
    expect(previewEpisodeReply(imported, "clue", true, "")).toBeNull();
    expect(previewEpisodeReply(manual, "reversal", true, "")).toBeNull();
  });

  it("영어 편지도 이전 화 화자를 살리고 앞뒤에 사용한 대사와 겹치지 않게 제안한다", () => {
    const rows = draftEpisodeSequence({ ...input, ko: false, lead: "Mina", events: "A letter arrives.\nA letter is opened." });
    const first = rows[0], second = rows[1];
    if (!first || !second) throw new Error("두 회차가 필요해요.");
    const a = previewEpisodeReply(first, "reversal", false, "Mina");
    if (!a?.reply) throw new Error("첫 반전이 필요해요.");
    expect(a.reply.text).toContain("Mina: “Wait. That’s my handwriting.”");
    const b = previewEpisodeReply(second, "reversal", false, "Mina", [a]);
    expect(b?.reply?.text).not.toMatch(/[가-힣]/u);
    expect(b?.reply?.text).toContain("Mina: “");
    expect(b?.reply?.text).not.toBe(a.reply.text);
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
