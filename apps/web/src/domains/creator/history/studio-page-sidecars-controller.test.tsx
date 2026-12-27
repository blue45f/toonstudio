// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { normalizeStudioCharacterBible } from "../studio-character-bible";
import { createStudioHistoryJournal } from "../studio-history-journal";
import { createEmptyStudioWriterRoomDocument } from "../studio-writer-room";

import { useStudioSidecarDocuments } from "./studio-page-sidecars-controller";

afterEach(cleanup);

describe("source sidecar hydration while editor mutations are locked", () => {
  it("loads authorized source state and refs without creating a local mutation or undo entry", () => {
    const markStudioDocumentChanged = vi.fn(() => false);
    const commitStudioHistoryJournal = vi.fn();
    const { result } = renderHook(() => useStudioSidecarDocuments({
      markStudioDocumentChanged,
      commitStudioHistoryJournal,
      historyJournalRef: { current: createStudioHistoryJournal() },
    }));
    const source = {
      characterBible: normalizeStudioCharacterBible(undefined),
      writerRoom: createEmptyStudioWriterRoomDocument(),
    };
    act(() => result.current.hydrateStudioSidecarSource(source));
    expect(result.current.characterBible).toBe(source.characterBible);
    expect(result.current.characterBibleRef.current).toBe(source.characterBible);
    expect(result.current.writerRoom).toBe(source.writerRoom);
    expect(result.current.writerRoomRef.current).toBe(source.writerRoom);
    expect(markStudioDocumentChanged).not.toHaveBeenCalled();
    expect(commitStudioHistoryJournal).not.toHaveBeenCalled();

    act(() => result.current.hydrateStudioSidecarDocuments({
      characterBible: normalizeStudioCharacterBible(undefined),
      writerRoom: createEmptyStudioWriterRoomDocument(),
    }));
    expect(markStudioDocumentChanged).toHaveBeenCalledOnce();
    expect(result.current.characterBible).toBe(source.characterBible);
    expect(result.current.writerRoom).toBe(source.writerRoom);
  });

  it("keeps animatic callbacks stable across rerenders and syncs sidecar refs via commit effects", () => {
    const markStudioDocumentChanged = vi.fn(() => true);
    const commitStudioHistoryJournal = vi.fn();
    const historyJournalRef = {
      current: createStudioHistoryJournal() as { entries: never[]; cursor: number },
    };
    const { result, rerender } = renderHook(() => useStudioSidecarDocuments({
      markStudioDocumentChanged,
      commitStudioHistoryJournal,
      historyJournalRef,
    }));

    const initialHydrate = result.current.hydrateAnimaticWorkspace;
    const initialCommit = result.current.commitAnimaticWorkspace;
    const nextBible = normalizeStudioCharacterBible({
      version: 1,
      characters: [{ id: "c1", name: "유나", role: "주연", traits: [] }],
    });

    act(() => {
      result.current.setCharacterBible(nextBible);
    });
    rerender();

    expect(result.current.characterBible).toBe(nextBible);
    expect(result.current.characterBibleRef.current).toBe(nextBible);
    expect(result.current.hydrateAnimaticWorkspace).toBe(initialHydrate);
    expect(result.current.commitAnimaticWorkspace).toBe(initialCommit);
  });
});
