import { describe, expect, it } from "vitest";
import {
  draftEpisodeSequence, editSequenceEntry, previewSequenceTargets, reviewedEpisodes,
  sequenceEntryIssue, type EpisodeSequenceInput, type SequenceEntry,
} from "./story-episode-sequence";
import { createSequenceBudget, previewSequenceBudget, sequenceBudgetRange, type SequenceBudget } from "./story-sequence-budget";

const input: EpisodeSequenceInput = {
  source: { title: "1화 · 막차", body: "장면 1 — 승강장\n유리: “표를 볼게.”", synopsis: "", logline: "", number: 2 },
  direction: "clue", lead: "", events: "", finale: "", ko: true, count: 5, defaultPanels: 10,
};
function preview(rows: readonly SequenceEntry[], budget: SequenceBudget) {
  const result = previewSequenceBudget(rows, budget.episodes.length, budget, true);
  if (!result.ok) throw new Error(result.message);
  expect(result.total).toBe(Number(budget.total));
  for (const [i, row] of rows.entries()) {
    expect(result.rows[i]?.draft).toBe(row.draft);
    expect(result.rows[i]?.analysis).toBe(row.analysis);
  }
  return result;
}

describe("여러 화에 총 컷 수 나누기", () => {
  it("고정한 4화를 뺀 46컷만 나누고 초안과 기존 회차별 목표를 보존한다", () => {
    const rows = editSequenceEntry(draftEpisodeSequence(input), 2, { count: "14", body: "내가 쓴 4화 지문" });
    const initial = createSequenceBudget(rows);
    expect(initial.total).toBe("54");
    expect(sequenceBudgetRange(initial)).toMatchObject({ fixed: 1, reserved: 14, maximum: 734 });
    const result = preview(rows, { ...initial, byScript: false, total: "60" });
    expect(result.rows.map(row => row.count)).toEqual(["12", "12", "14", "11", "11"]);
    expect(result.changes.map(item => item.number)).toEqual([2, 3, 5, 6]);
    expect(result.rows[2]).toBe(rows[2]);
    expect(rows.map(row => row.count)).toEqual(["10", "10", "14", "10", "10"]);
    expect(createSequenceBudget(result.rows).episodes.map(item => item.fixed)).toEqual([false, false, true, false, false]);
    expect(reviewedEpisodes(result.rows, true)?.[2]).not.toHaveProperty("countEdited");
  });

  it("불러온 기획과 표에서 고친 목표는 고정하고 숨긴 뒷부분은 계산과 수정에서 뺀다", () => {
    const plan = { episodeId: "preserved", title: "아침", body: "유리: “표를 줄게.”", targetCutCount: 21 };
    const source = draftEpisodeSequence({ ...input, planned: new Map([[3, plan]]) });
    const edit = previewSequenceTargets(source, 3, "9, -, 10", true);
    if (!edit.ok) throw new Error(edit.message);
    const rows = edit.rows;
    const budget = createSequenceBudget(rows.slice(0, 3));
    expect(budget.episodes.map(row => row.fixed)).toEqual([true, true, false]);
    const changed = preview(rows, { ...budget, total: "42" });
    expect(changed.changes).toEqual([{ number: 4, before: "10", after: "12" }]);
    for (const index of [0, 1, 3, 4]) expect(changed.rows[index]).toBe(rows[index]);
    const released = preview(rows, { ...budget, total: "24", episodes: budget.episodes.map(row => ({ ...row, fixed: false })) });
    expect(released.rows[1]?.count).not.toBe("21");
    expect(released.rows[1]?.draft).toBe(plan);
    expect(plan.targetCutCount).toBe(21);
  });

  it("대사가 긴 화에 더 배정하되 상한을 넘기지 않고 남은 컷을 다시 나눈다", () => {
    const draft = draftEpisodeSequence({ ...input, count: 3 });
    let rows: readonly SequenceEntry[] = draft;
    for (const [i, body] of ["비가 그쳤다.", "비가 그쳤다.", "유리: “" + "아직 기다려. ".repeat(20) + "”"].entries()) {
      rows = editSequenceEntry(rows, i, { body });
    }
    const budget = createSequenceBudget(rows);
    const result = preview(rows, { ...budget, total: "30" });
    expect(Number(result.rows[2]?.count)).toBeGreaterThan(Number(result.rows[0]?.count));
    expect(preview(rows, { ...budget, total: "400" }).rows.map(row => row.count)).toEqual(["110", "110", "180"]);
    expect(preview(rows, { ...budget, byScript: false }).changes).toEqual([]);
  });

  it("장면 경계와 지문을 합칠 수 있는 실제 한도를 모두 지킨다", () => {
    const draft = draftEpisodeSequence({ ...input, count: 2 });
    const rows = editSequenceEntry(editSequenceEntry(draft, 0, { body: "가".repeat(12_200) }), 1,
      { body: "장면 1 — 새벽\n해가 뜬다.\n장면 2 — 아침\n비가 내린다." });
    const budget = createSequenceBudget(rows);
    const { minimum } = sequenceBudgetRange(budget);
    const [long, scenes] = budget.episodes;
    expect(long?.minimum).toBeGreaterThan(1);
    expect(scenes?.minimum).toBe(2);
    if (!long) throw new Error("긴 지문을 확인하세요.");
    expect(sequenceEntryIssue({ ...long.row, count: String(long.minimum - 1) }, true)).toContain(`최소 ${long.minimum}컷`);
    const result = preview(rows, { ...budget, total: String(minimum) });
    expect(result.rows.every(row => !sequenceEntryIssue(row, true))).toBe(true);
    expect(previewSequenceBudget(rows, 2, { ...budget, total: String(minimum - 1) }, true).ok).toBe(false);
  });

  it("합칠 때 생기는 줄바꿈까지 12,000자면 한 컷에 담고 한 글자가 더 있으면 다음 컷을 남긴다", () => {
    const draft = draftEpisodeSequence({ ...input, count: 2 });
    const text = (length: number) => Array.from({ length: 20 }, (_, i) => "가".repeat(i ? 599 : length)).join("\n");
    const rows = editSequenceEntry(editSequenceEntry(draft, 0, { body: text(600) }), 1, { body: text(601) });
    const budget = createSequenceBudget(rows);
    expect(budget.episodes.map(item => item.minimum)).toEqual([1, 2]);
    expect(preview(rows, { ...budget, total: "3" }).rows.map(row => row.count)).toEqual(["1", "2"]);
  });

  it("이미 고친 대본, 다른 목차와 편수에 예전 미리보기를 반영하지 않는다", () => {
    const rows = draftEpisodeSequence(input);
    const budget = createSequenceBudget(rows);
    expect(previewSequenceBudget(editSequenceEntry(rows, 0, { body: "수정함" }), 5, budget, true).ok).toBe(false);
    expect(previewSequenceBudget(rows, 4, budget, true).ok).toBe(false);
    const empty = editSequenceEntry(rows, 1, { body: "" });
    expect(previewSequenceBudget(empty, 5, createSequenceBudget(empty), true)).toMatchObject({ ok: false, message: expect.stringContaining("3화") });
    expect(previewSequenceBudget([], 0, createSequenceBudget([]), false).ok).toBe(false);
  });

  it("미정인 목표나 고정된 오류를 임의로 채우지 않고 고정을 풀고 대본으로 다시 계산할 수 있다", () => {
    const rows = editSequenceEntry(draftEpisodeSequence(input), 1, { count: "" });
    const budget = { ...createSequenceBudget(rows), total: "50" };
    expect(previewSequenceBudget(rows, 5, budget, false)).toMatchObject({ ok: false, message: expect.stringContaining("Episode 3") });
    const unlocked = { ...budget, episodes: budget.episodes.map(item => ({ ...item, fixed: false })) };
    expect(previewSequenceBudget(rows, 5, { ...unlocked, byScript: false }, true).ok).toBe(false);
    expect(preview(rows, unlocked).rows[1]?.count).toMatch(/^[1-9]/u);
    const valid = draftEpisodeSequence(input);
    const defaults = createSequenceBudget(valid);
    const all = { ...defaults, episodes: defaults.episodes.map(item => ({ ...item, fixed: true })) };
    expect(previewSequenceBudget(valid, 5, all, true).ok).toBe(false);
  });

  it.each(["", "0", "1", "2.5", "3e2", "-4", "901", "18001", " 100", "∞", "1000컷"])(
    "범위 밖이거나 정수가 아닌 총량 %s는 일부만 반영하지 않는다", total => {
      const rows = draftEpisodeSequence(input);
      const result = previewSequenceBudget(rows, 5, { ...createSequenceBudget(rows), total }, true);
      expect(result.ok).toBe(false);
      expect(result).not.toHaveProperty("rows");
      expect(rows.map(row => row.count)).toEqual(Array(5).fill("10"));
    },
  );

  it("100편의 최소·최대 및 그 사이에서 매번 정확한 합계를 만들고 기존 비율로 되돌린다", () => {
    const rows = draftEpisodeSequence({ ...input, count: 100, defaultPanels: undefined,
      panelTargets: Array.from({ length: 100 }, (_, i) => 7 + i) });
    const budget = createSequenceBudget(rows);
    const { minimum, maximum } = sequenceBudgetRange(budget);
    expect(maximum).toBe(18_000);
    expect(preview(rows, { ...budget, byScript: false }).changes).toHaveLength(0);
    for (const total of [minimum, minimum + 1, 5_113, maximum - 1, maximum]) {
      const result = preview(rows, { ...budget, total: String(total) });
      expect(result.rows.every(row => Number(row.count) <= 180 && !sequenceEntryIssue(row, true))).toBe(true);
    }
  });
});
