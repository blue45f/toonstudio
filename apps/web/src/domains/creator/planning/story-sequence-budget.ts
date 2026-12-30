import { MAX_STORY_CHAPTERS } from "./story-adaptation";
import { previewSequenceTargets, type SequenceEntry } from "./story-episode-sequence";
import { distributeExtraPanels, MAX_STORY_PANELS, minimumPanelCount, panelWeight } from "./story-panel-count";

export function createSequenceBudget(visible: readonly SequenceEntry[]) {
  const episodes = visible.map(row => {
    const current = Number(row.count);
    const valid = Number.isSafeInteger(current) && current >= 1 && current <= MAX_STORY_PANELS;
    return {
      row, current: valid ? current : 0, minimum: Math.max(1, minimumPanelCount(row.analysis.beats)),
      weight: row.analysis.beats.reduce((sum, beat) => sum + panelWeight(beat), 0),
      fixed: initiallyFixed(row),
    };
  });
  const total = episodes.every(entry => entry.current) ? String(episodes.reduce((n, entry) => n + entry.current, 0)) : "";
  return { episodes, total, byScript: true };
}

export function initiallyFixed(row: SequenceEntry) {
  return Boolean(row.countEdited || row.draft.episodeId);
}

export type SequenceBudget = ReturnType<typeof createSequenceBudget>;

export function sequenceBudgetRange({ episodes }: SequenceBudget) {
  const fixed = episodes.filter(item => item.fixed);
  const free = episodes.filter(item => !item.fixed);
  const reserved = fixed.reduce((sum, item) => sum + item.current, 0);
  return {
    reserved, fixed: fixed.length, free,
    blocked: fixed.find(item => item.current < item.minimum),
    minimum: reserved + free.reduce((sum, item) => sum + item.minimum, 0),
    maximum: reserved + free.length * MAX_STORY_PANELS,
  };
}

export function previewSequenceBudget(
  rows: readonly SequenceEntry[], visible: number, budget: SequenceBudget, ko: boolean,
): ReturnType<typeof previewSequenceTargets> {
  const { episodes, byScript } = budget;
  const fail = (message: string) => ({ ok: false as const, message });
  if (!visible || visible > MAX_STORY_CHAPTERS || episodes.length !== visible || episodes.some(({ row }, i) => rows[i] !== row)) {
    return fail(ko ? "목차가 바뀌었어요. 총 컷 수를 다시 정해 주세요." : "The outline changed. Set a new total.");
  }
  const { free, blocked, minimum, maximum } = sequenceBudgetRange(budget);
  if (blocked) return fail(ko
    ? `${blocked.row.number}화는 최소 ${blocked.minimum}컷이 필요해요. 고정을 풀거나 목차에서 컷 수를 고쳐 주세요.`
    : `Episode ${blocked.row.number} needs at least ${blocked.minimum} panels. Unlock it or edit its count.`);
  if (!free.length) return fail(ko ? "컷 수를 조정할 회차의 고정을 풀어 주세요." : "Unlock at least one episode.");
  const missing = !byScript && free.find(item => !item.current);
  if (missing) return fail(ko
    ? `${missing.row.number}화의 컷 수를 먼저 정하거나 ‘대본에 맞춰’를 선택하세요.`
    : `Set the count for episode ${missing.row.number} or choose “Use scripts”.`);
  const total = Number(budget.total);
  if (!/^\d{1,5}$/u.test(budget.total) || total < minimum || total > maximum) return fail(ko
    ? `고정한 컷을 포함해 총 ${minimum}~${maximum}컷 사이의 정수로 입력하세요.`
    : `Enter a whole number from ${minimum} to ${maximum}, including locked panels.`);
  const weights = free.map(item => byScript ? item.weight : item.current);
  const extra = distributeExtraPanels(weights, total - minimum, {
    counts: free.map(item => item.minimum), maximum: MAX_STORY_PANELS,
  });
  let index = 0;
  const values = episodes.map(item => item.fixed ? "-" : String(item.minimum + (extra[index++] ?? 0)));
  const proposal = previewSequenceTargets(rows, visible, values.join(","), ko, "budget");
  return proposal.ok && proposal.total !== total
    ? fail(ko ? "컷 수가 달라졌어요. 목차를 다시 확인해 주세요." : "Panel counts changed. Check the outline again.")
    : proposal;
}
