import type { ClarificationThread, CutPlan } from "@toonstudio/contracts/production";

/** 질문·결정 목록에서 의견 한 장의 자리(쪽지를 누르면 여기로 간다). */
export function episodeQuestionAnchor(threadId: string): string {
  return `episode-question-${threadId}`;
}

export interface StripCut {
  readonly cut: CutPlan;
  readonly notes: readonly ClarificationThread[];
  readonly needsFix: boolean;
}

export function isOpenBlocking(thread: ClarificationThread): boolean {
  return thread.blocking && thread.status === "open";
}

/** 의견을 컷에 붙인다. 컷 의견은 그 컷, 장면 의견은 그 장면의 첫 컷, 나머지는 줄 아래. */
export function placeEpisodeNotes(cuts: readonly CutPlan[], threads: readonly ClarificationThread[]): {
  readonly cuts: readonly StripCut[];
  readonly loose: readonly ClarificationThread[];
} {
  const byCut = new Map<string, ClarificationThread[]>();
  const loose: ClarificationThread[] = [];
  for (const thread of threads) {
    const target = thread.scope.kind === "cut"
      ? cuts.find((cut) => cut.cutId === thread.scope.id)
      : thread.scope.kind === "scene"
        ? cuts.find((cut) => cut.sceneId === thread.scope.id)
        : undefined;
    if (!target) { loose.push(thread); continue; }
    byCut.set(target.cutId, [...(byCut.get(target.cutId) ?? []), thread]);
  }
  return {
    cuts: cuts.map((cut) => {
      const notes = byCut.get(cut.cutId) ?? [];
      return { cut, notes, needsFix: notes.some(isOpenBlocking) };
    }),
    loose,
  };
}

/** 질문·결정 목록에서 그 질문으로 옮겨 가고 초점을 둔다. 화면에 아직 없으면 false다. */
export function focusEpisodeQuestion(threadId: string): boolean {
  const target = document.getElementById(episodeQuestionAnchor(threadId));
  if (!target) return false;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  target.scrollIntoView?.({ block: "center", behavior: reduce ? "auto" : "smooth" });
  target.focus({ preventScroll: true });
  return true;
}
