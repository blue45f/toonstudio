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
