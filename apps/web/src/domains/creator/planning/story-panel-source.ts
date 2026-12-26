import type { StudioStoryChapter } from "./story-adaptation";
import type { StudioStoryBeat } from "./storyboard-planner";

export const INITIAL_SCRIPT_CHAPTER_ID = "chapter-1";

/** 새 작품에 대본과 함께 넣는 컷만 첫 회차에 연결한다. */
export function initialScriptPanels(beats: readonly StudioStoryBeat[]): StudioStoryBeat[] {
  return beats.map(beat => ({ ...beat, sourceChapterId: INITIAL_SCRIPT_CHAPTER_ID }));
}

/** 대본 회차는 항상 기록하고, 시즌 기획에서 온 회차에만 기획 ID도 남긴다. */
export function panelSourceForChapter({ id, episodeId }: Pick<StudioStoryChapter, "id" | "episodeId">) {
  return { sourceChapterId: id, ...(episodeId ? { episodeId } : {}) };
}

/** 2화가 아직 비어 있으면 3화 첫 컷 앞에 넣는다. 회차가 없는 컷은 임의로 분류하지 않는다. */
export function chapterPanelPosition(
  beats: readonly StudioStoryBeat[], chapters: readonly Pick<StudioStoryChapter, "id">[], chapterId: string,
): number {
  const last = beats.findLastIndex(beat => beat.sourceChapterId === chapterId);
  if (last >= 0) return last + 1;
  const index = chapters.findIndex(item => item.id === chapterId);
  if (index < 0) return beats.length;
  const later = new Set(chapters.slice(index + 1).map(item => item.id));
  const next = beats.findIndex(beat => beat.sourceChapterId && later.has(beat.sourceChapterId));
  return next < 0 ? beats.length : next;
}

/** 대본을 지워도 컷과 시즌 기획은 남는다. 현존하는 회차의 컷은 가져오지 않는다. */
export function canLinkPanel(
  beat: StudioStoryBeat, chapter: StudioStoryChapter, chapterTitles: ReadonlyMap<string, string>,
): boolean {
  if (beat.sourceChapterId && chapterTitles.has(beat.sourceChapterId)) return false;
  return beat.episodeId == null || beat.episodeId === chapter.episodeId;
}
