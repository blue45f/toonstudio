import type { StudioStoryBeat } from "./storyboard-planner";

export const MAX_STORY_PANELS = 180;

export interface PanelOrigin {
  readonly first: number;
  readonly last: number;
  readonly inserted: boolean;
}
export interface StoryPanelPreview {
  readonly beats: readonly StudioStoryBeat[];
  readonly origins: readonly PanelOrigin[];
  readonly removed: readonly number[];
}

/** 작업 전 컷 번호를 표시하되 연속된 번호는 한 범위로 묶는다. */
export function panelNumberRanges(indices: readonly number[]) {
  const ranges: string[] = [];
  for (let i = 0; i < indices.length; i++) {
    const start = indices[i]! + 1;
    while (i + 1 < indices.length && indices[i + 1] === indices[i]! + 1) i++;
    const end = indices[i]! + 1;
    ranges.push(start === end ? String(start) : `${start}–${end}`);
  }
  return ranges.join(", ");
}

/** 정리한 반응 컷 번호는 합칠 범위에서 제외한다. */
export function joinedPanelNumbers(first: number, last: number, removed: readonly number[]) {
  const skipped = new Set(removed);
  const indices = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  return panelNumberRanges(indices.filter(i => !skipped.has(i)));
}

/** 대사가 길거나 중요한 동작이 있는 컷부터 호흡을 나눈다. 같은 점수라면 앞쪽을 먼저 쓴다. */
export function distributeExtraPanels(weights: readonly number[], extra: number): number[] {
  const counts = weights.map(() => 0);
  for (let step = 0; step < extra && weights.length; step++) {
    let best = 0, highest = -1;
    weights.forEach((weight, index) => {
      const score = weight / ((counts[index] ?? 0) + 1);
      if (score > highest) { highest = score; best = index; }
    });
    counts[best] = (counts[best] ?? 0) + 1;
  }
  return counts;
}

type PanelSegments = ReadonlyMap<string, number>;

/** 중간에 다른 화나 미지정 컷이 있으면 앞뒤가 같은 장면이어도 따로 조절한다. */
export function selectChapterPanels(all: readonly StudioStoryBeat[], chapterId: string) {
  const beats: StudioStoryBeat[] = [];
  const segments = new Map<string, number>();
  let segment = 0;
  for (const beat of [...all].sort((a, b) => a.order - b.order)) {
    if (beat.sourceChapterId !== chapterId) {
      segment++;
      continue;
    }
    beats.push(beat);
    segments.set(beat.id, segment);
  }
  return { beats, segments };
}

function sameSequence(left: StudioStoryBeat, right: StudioStoryBeat, segments?: PanelSegments) {
  return left.sourceChapterId === right.sourceChapterId && (left.episodeId ?? null) === (right.episodeId ?? null)
    && segments?.get(left.id) === segments?.get(right.id);
}

function sameScene(left: StudioStoryBeat, right: StudioStoryBeat, segments?: PanelSegments) {
  return left.sceneId === right.sceneId && left.locationId === right.locationId && sameSequence(left, right, segments);
}

export function minimumPanelCount(beats: readonly StudioStoryBeat[], segments?: PanelSegments) {
  return beats.reduce((count, beat, i) => {
    const previous = beats[i - 1];
    return previous && sameScene(previous, beat, segments) ? count : count + 1;
  }, 0);
}

function panelWeight(beat: StudioStoryBeat) {
  return 1 + Math.min(1, beat.summary.length / 80) + Math.min(2, beat.dialogue.length / 35)
    + (beat.kind === "reveal" || beat.kind === "action" ? 1 : 0);
}

function untouchedReaction(beat: StudioStoryBeat) {
  return beat.kind === "reaction" && !beat.dialogue && Boolean(beat.suggestedReaction) && beat.summary === beat.suggestedReaction;
}

interface PanelCountOptions {
  readonly max?: number;
  readonly joined?: ReadonlySet<string>;
  readonly segments?: PanelSegments;
}

function planInserts(beats: readonly StudioStoryBeat[], target: number, ko: boolean, options?: PanelCountOptions): StoryPanelPreview {
  // 이어 그린 컷은 한 묶음으로 두고 매 회차의 마지막 묶음 앞에만 반응을 넣는다.
  const starts = beats.flatMap((beat, i) => i > 0 && options?.joined?.has(beat.id) ? [] : [i]);
  const endOf = (i: number) => (starts[i + 1] ?? beats.length) - 1;
  const weights = starts.map((_, i) => panelWeight(beats[endOf(i)]!));
  const counts = distributeExtraPanels(weights, target - beats.length);
  const used = new Set(beats.map(beat => beat.id));
  const next: StudioStoryBeat[] = [], origins: PanelOrigin[] = [];
  let sequence = 0;
  const id = () => {
    let value: string;
    do { value = `reaction-panel-${++sequence}`; } while (used.has(value));
    return value;
  };
  const cues = ko ? [
    "상대의 표정을 가까이 잡고 한 박자 쉰다.", "시선이 닿은 곳을 보여 준다.", "손끝의 작은 움직임을 따라간다.",
    "같은 공간을 멀리서 잡아 두 사람 사이의 거리를 보여 준다.", "대사 없이 주변의 변화를 한 컷 더 보여 준다.",
  ] : [
    "Hold on the listener’s expression.", "Cut to what catches their eye.", "Follow a small movement of the hand.",
    "Pull back to show the distance between them.", "Let a silent change in the surroundings register.",
  ];
  starts.forEach((start, group) => {
    const end = endOf(group);
    const followingBeat = beats[end + 1];
    const before = !followingBeat || !sameSequence(beats[end]!, followingBeat, options?.segments);
    const index = before ? start : end;
    const beat = beats[index]!;
    const original = () => {
      for (let i = start; i <= end; i++) {
        next.push({ ...beats[i]!, order: next.length });
        origins.push({ first: i, last: i, inserted: false });
      }
    };
    if (!before) original();
    const following = (before ? beat : followingBeat)?.summary;
    for (let i = 0; i < (counts[group] ?? 0); i++) {
      // 마지막 대사 앞에는 앞뒤 컷에 배정한 반응이 나란히 놓일 수 있다.
      const preceding = next.at(-1)?.summary;
      const choices = cues.filter(cue => cue !== preceding && cue !== following);
      const cue = choices[(sequence + (beat.dialogue ? 0 : beat.kind === "action" ? 2 : 1)) % choices.length]!;
      next.push({
        ...beat, id: id(), order: next.length, dialogue: "", kind: "reaction",
        summary: cue, suggestedReaction: cue,
      });
      origins.push({ first: index, last: index, inserted: true });
    }
    if (before) original();
  });
  return { beats: next, origins, removed: [] };
}

function planCondensation(beats: readonly StudioStoryBeat[], target: number, segments?: PanelSegments): StoryPanelPreview | null {
  const removed: number[] = [];
  const rows = beats.map((beat, index) => ({
    beat, weight: panelWeight(beat), first: index, last: index,
  }));
  while (rows.length > target) {
    let best = -1, lowest = Infinity;
    for (let i = 0; i + 1 < rows.length; i++) {
      const left = rows[i], right = rows[i + 1];
      if (!left || !right || !sameScene(left.beat, right.beat, segments)) continue;
      if (untouchedReaction(left.beat) || untouchedReaction(right.beat)) { best = i; break; }
      if (left.beat.summary.length + right.beat.summary.length + 1 > 12_000) continue;
      const score = left.weight + right.weight + (left.beat.dialogue && right.beat.dialogue ? 3 : 0)
        + (i === 0 || i === rows.length - 2 ? 1 : 0);
      if (score < lowest) { best = i; lowest = score; }
    }
    const left = rows[best], right = rows[best + 1];
    if (!left || !right) return null;
    const a = left.beat, b = right.beat;
    if (untouchedReaction(a) || untouchedReaction(b)) {
      const discard = untouchedReaction(a) ? best : best + 1;
      removed.push(rows[discard]!.first);
      rows.splice(discard, 1);
      continue;
    }
    const dialogue = [a.dialogue, b.dialogue].filter(Boolean).join("\n");
    const merged: StudioStoryBeat = {
      ...a, summary: `${a.summary}\n${b.summary}`, dialogue,
      characterIds: Array.from(new Set([...a.characterIds, ...b.characterIds])),
      kind: a.kind === "reveal" || b.kind === "reveal" ? "reveal" : dialogue ? "dialogue" : a.kind,
    };
    rows.splice(best, 2, { beat: merged, weight: left.weight + right.weight, first: left.first, last: right.last });
  }
  return {
    removed: removed.sort((a, b) => a - b),
    beats: rows.map(({ beat }, order) => ({ ...beat, order })),
    origins: rows.map(({ first, last }) => ({ first, last, inserted: false })),
  };
}

export function previewStoryPanelCount(
  beats: readonly StudioStoryBeat[], target: number, ko: boolean,
  options?: PanelCountOptions,
): StoryPanelPreview | null {
  const maximum = Math.max(options?.max ?? MAX_STORY_PANELS, beats.length);
  if (!beats.length || !Number.isSafeInteger(target) || target < 1 || target > maximum) return null;
  const ordered = [...beats].sort((left, right) => left.order - right.order);
  if (target < minimumPanelCount(ordered, options?.segments)) return null;
  return target < ordered.length ? planCondensation(ordered, target, options?.segments) : planInserts(ordered, target, ko, options);
}

/** 지정 회차의 컷을 원래 자리에서만 바꾼다. 회차가 여러 구간에 걸쳐 있어도 다른 회차의 순서를 지킨다. */
export function replaceChapterPanels(
  all: readonly StudioStoryBeat[], chapterId: string, preview: StoryPanelPreview,
): readonly StudioStoryBeat[] {
  const used = new Set(all.map(beat => beat.id));
  const bySource = new Map<number, StudioStoryBeat[]>();
  let sequence = 0;
  preview.origins.forEach(({ first, inserted }, i) => {
    const beat = preview.beats[i];
    if (!beat || beat.sourceChapterId !== chapterId) throw new Error("Panel belongs to another chapter.");
    let id = beat.id;
    if (inserted) {
      while (used.has(id)) id = `reaction-panel-${++sequence}`;
      used.add(id);
    }
    const entries = bySource.get(first) ?? [];
    entries.push(id === beat.id ? beat : { ...beat, id });
    bySource.set(first, entries);
  });
  let source = 0;
  return [...all].sort((a, b) => a.order - b.order)
    .flatMap(beat => beat.sourceChapterId === chapterId ? (bySource.get(source++) ?? []) : [beat])
    .map((beat, order) => beat.order === order ? beat : { ...beat, order });
}
