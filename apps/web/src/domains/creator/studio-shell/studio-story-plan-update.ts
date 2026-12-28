import { buildStudioStoryAdaptationPlan, incompleteStoryPlan, type StudioStoryChapter } from "../planning/story-adaptation";
import { previewStoryPanelCount } from "../planning/story-panel-count";
import { chapterPanelPosition, panelSourceForChapter } from "../planning/story-panel-source";
import type { StudioStoryBeat } from "../planning/storyboard-planner";

export function insertStudioPanels(
  current: readonly StudioStoryBeat[], added: readonly StudioStoryBeat[], at: number,
): StudioStoryBeat[] {
  return [...current.slice(0, at), ...added, ...current.slice(at)]
    .map((beat, order) => beat.order === order ? beat : { ...beat, order });
}

/** 대본 재분석 결과만 교체·추가한다. 원고와 저장 권한은 이 함수에서 변경하지 않는다. */
export function updateStudioStoryPlan(
  current: readonly StudioStoryBeat[],
  beats: readonly StudioStoryBeat[],
  mode: "replace" | "append",
  stamp: string,
): StudioStoryBeat[] {
  if (mode === "replace") return beats.map((beat, order) => ({ ...beat, order }));
  const sceneIds = new Map<string, string>();
  const appended = beats.map((beat, index) => {
    const sceneId = sceneIds.get(beat.sceneId)
      ?? `adaptation-scene:${stamp}:${sceneIds.size + 1}`;
    sceneIds.set(beat.sceneId, sceneId);
    return {
      ...beat,
      id: `adaptation-beat:${stamp}:${index + 1}`,
      sceneId,
      order: current.length + index,
    };
  });
  return [...current, ...appended];
}

/** 대본에서 새로 나눈 컷에는 새 ID를 주고, 다른 회차의 컷은 순서와 내용을 유지한다. */
export function replanStudioChapter(
  current: readonly StudioStoryBeat[], chapterId: string, beats: readonly StudioStoryBeat[], stamp: string,
): StudioStoryBeat[] | null {
  if (!chapterId || !beats.length || beats.some(beat => beat.sourceChapterId !== chapterId)) return null;
  const last = current.findLastIndex(beat => beat.sourceChapterId === chapterId);
  if (last < 0) return null;
  const replacement = updateStudioStoryPlan([], beats, "append", stamp);
  let index = 0;
  // 같은 회차를 여러 번 붙여 다른 화가 중간에 있어도 원래 자리를 먼저 채운다.
  return current.flatMap((beat, i) => {
    if (beat.sourceChapterId !== chapterId) return [beat];
    if (i === last) return replacement.slice(index);
    return index < replacement.length ? [replacement[index++]!] : [];
  }).map((beat, order) => beat.order === order ? beat : { ...beat, order });
}

/** 한꺼번에 짠 화 중 아직 컷이 없는 대본만 고른다. 개별 작업을 먼저 끝낸 화는 건너뛴다. */
export function unplannedSequence(
  chapters: readonly StudioStoryChapter[], current: readonly StudioStoryBeat[], sequenceId?: string,
) {
  if (!sequenceId) return [];
  const linked = new Set(current.map(beat => beat.sourceChapterId));
  const planned = new Set(current.map(beat => beat.episodeId));
  return chapters.filter(chapter => chapter.sequenceId === sequenceId && !linked.has(chapter.id)
    && (!chapter.episodeId || !planned.has(chapter.episodeId)));
}

/** 각 회차의 임시 장면 ID가 1부터 시작하므로 회차별로 새 ID를 만든 뒤 합친다. */
export function planStudioSequence(
  chapters: readonly StudioStoryChapter[], current: readonly StudioStoryBeat[], sequenceId: string, ko: boolean,
) {
  const pending = unplannedSequence(chapters, current, sequenceId);
  if (!pending.length) return null;
  const stamp = crypto.randomUUID();
  let result = current;
  for (const [index, chapter] of pending.entries()) {
    const analysis = buildStudioStoryAdaptationPlan(chapter.body);
    const preview = previewStoryPanelCount(analysis.beats, chapter.targetCutCount ?? 0, ko);
    if (!preview || incompleteStoryPlan(analysis)) {
      return { error: chapter } as const;
    }
    const source = panelSourceForChapter(chapter);
    const beats = preview.beats.map(beat => ({ ...beat, ...source }));
    const added = updateStudioStoryPlan([], beats, "append", `${stamp}:${index}`);
    result = insertStudioPanels(result, added, chapterPanelPosition(result, chapters, chapter.id));
  }
  return { beats: result } as const;
}
