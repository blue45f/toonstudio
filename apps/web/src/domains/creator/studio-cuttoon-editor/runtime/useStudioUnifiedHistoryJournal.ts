import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

import {
  createStudioHistoryJournal,
  readStudioHistoryJournalRedoEntry,
  readStudioHistoryJournalUndoEntry,
  recordStudioHistoryJournalPagesSteps,
  studioHistoryPlacesSteps,
  type StudioOffPagePlaces,
  type StudioPlacesMove,
  type StudioPlacesSteps,
} from "../../studio-history-journal";

import type { StudioCharacterBible } from "../../studio-character-bible";
import type { StudioPageHistoryJournal } from "../../project/page-editor-types";
import type { StudioWriterRoomDocument } from "../../studio-writer-room";

type FollowPlaces = (steps: StudioPlacesSteps) => void;

/** 페이지의 내용을 옮긴 단계를 하거나 되돌릴 때, 페이지 밖에 적힌 안내선·댓글 핀·대칭 축도 함께 옮긴다. */
export function useStudioPlacesFollower(
  followPlacesRef: RefObject<FollowPlaces | null>,
  places: StudioOffPagePlaces,
  setPlaces: (next: StudioOffPagePlaces) => void,
): void {
  const latest = useRef(places);
  const backs = useRef(new WeakMap<StudioPlacesMove, ReturnType<StudioPlacesMove>["back"]>());
  useLayoutEffect(() => {
    latest.current = places;
    followPlacesRef.current = ({ undone, done }) => {
      let next = latest.current;
      for (const move of undone) next = backs.current.get(move)?.(next) ?? next;
      for (const move of done) {
        const moved = move(next);
        backs.current.set(move, moved.back);
        next = moved.next;
      }
      latest.current = next;
      setPlaces(next);
    };
  });
}

/** Orders snapshot and sidecar undo entries on one timeline without duplicating page payloads. */
export function useStudioUnifiedHistoryJournal() {
  const [historyJournal, setHistoryJournalState] = useState<StudioPageHistoryJournal>(() =>
    createStudioHistoryJournal()
  );
  const historyJournalRef = useRef(historyJournal);
  historyJournalRef.current = historyJournal;

  const followPlacesRef = useRef<FollowPlaces | null>(null);
  const commitStudioHistoryJournal = useCallback((next: StudioPageHistoryJournal): void => {
    const steps = studioHistoryPlacesSteps(historyJournalRef.current, next);
    historyJournalRef.current = next;
    setHistoryJournalState(next);
    if (steps.undone.length > 0 || steps.done.length > 0) followPlacesRef.current?.(steps);
  }, []);
  const recordStudioHistoryJournalPages = useCallback((
    addedSteps: number,
    nextUndoDepth: number,
    // 과정 리플레이 메타(선택) — 호출자가 아는 범위에서만 넘긴다. 없으면 종전 동작과 동일.
    replayMeta?: { readonly at?: number; readonly changedPageIds?: readonly string[] },
  ): void => {
    if (addedSteps <= 0) return;
    commitStudioHistoryJournal(
      recordStudioHistoryJournalPagesSteps(historyJournalRef.current, {
        addedSteps,
        nextUndoDepth,
        ...(replayMeta ?? {}),
      }),
    );
  }, [commitStudioHistoryJournal]);
  const resetStudioHistoryJournal = useCallback((): void => {
    commitStudioHistoryJournal(
      createStudioHistoryJournal<StudioCharacterBible, StudioWriterRoomDocument>(),
    );
  }, [commitStudioHistoryJournal]);

  return {
    commitStudioHistoryJournal,
    followPlacesRef,
    historyJournal,
    historyJournalRef,
    recordStudioHistoryJournalPages,
    resetStudioHistoryJournal,
    studioHistorySidecarRedoAvailable:
      readStudioHistoryJournalRedoEntry(historyJournal)?.kind === "sidecar",
    studioHistorySidecarUndoAvailable:
      readStudioHistoryJournalUndoEntry(historyJournal)?.kind === "sidecar",
  } as const;
}
