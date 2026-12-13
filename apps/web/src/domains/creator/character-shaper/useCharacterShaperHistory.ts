/**
 * Character Shaper — bounded label + snapshot history.
 *
 * The Shaper does not own a scene document, so its history stores *whole host snapshots* rather
 * than diffs: one entry per commit, holding the label shown in the summary bar and the raw host
 * state as it was **before** that commit. Undo restores that snapshot and moves the pre-undo state
 * onto the redo stack, so a redo is exact even when the runtime's own history reacted to the same
 * change (pose / expression keep their native transactions; inside the dialog the Shaper entry is
 * the one the creator sees).
 *
 * The stack is bounded at 60 entries — the oldest is dropped, never the newest — and every helper
 * here is pure, so `useCharacterShaperHistory` is a thin `useState` wrapper the binding can drive
 * from event handlers.
 */

import { useCallback, useEffect, useMemo, useState } from "react";

import type { CharacterPresetCommitInk, CharacterShaperHistoryState } from "./character-shaper-ui-contract";

/** Maximum number of undo steps kept per dialog session (brief §4). */
export const CHARACTER_SHAPER_HISTORY_LIMIT = 60;
/** Retention budget per undo/redo branch; both branches together stay below ~16 MiB. */
export const CHARACTER_SHAPER_HISTORY_MAX_ESTIMATED_BYTES = 8 * 1024 * 1024;

/** How many labels the summary bar tooltip shows. */
export const CHARACTER_SHAPER_HISTORY_LABEL_PREVIEW = 5;

/**
 * 호스트 스냅숏 밖에 있는 값(G12: 프리셋과 함께 바꾼 3D 펜선)을 같은 기록 단계로 묶는다. 실행 취소 · 다시 실행이
 * 스냅숏을 되돌릴 때 함께 부른다. 기록이 반대쪽 더미로 옮겨 가도 링크는 그 단계를 따라간다.
 */
export interface CharacterShaperHistoryLink {
  undo(): void;
  redo(): void;
}

export interface CharacterShaperHistoryEntry<TSnapshot> {
  /** Korean step label, e.g. "눈: 순정 반짝눈". */
  readonly label: string;
  /** Host state as it was before the labelled step ran. */
  readonly snapshot: TSnapshot;
  readonly link?: CharacterShaperHistoryLink;
}

export interface CharacterShaperHistoryStack<TSnapshot> {
  /** Oldest first; the last entry is the one `undo` restores. */
  readonly past: readonly CharacterShaperHistoryEntry<TSnapshot>[];
  /** Oldest first; the last entry is the one `redo` restores. */
  readonly future: readonly CharacterShaperHistoryEntry<TSnapshot>[];
}

export function createCharacterShaperHistory<TSnapshot>(): CharacterShaperHistoryStack<TSnapshot> {
  return { past: [], future: [] };
}

function estimateHistoryValueBytes(value: unknown, seen: WeakSet<object>): number {
  if (value == null) return 8;
  if (typeof value === "string") return 16 + value.length * 2;
  if (typeof value === "number" || typeof value === "bigint") return 8;
  if (typeof value === "boolean") return 4;
  if (typeof value !== "object") return 16;
  if (seen.has(value)) return 0;
  seen.add(value);
  if (value instanceof ArrayBuffer) return 64 + value.byteLength;
  if (ArrayBuffer.isView(value)) return 64 + value.byteLength;
  if (Array.isArray(value)) {
    return 64 + value.reduce((total, item) => total + estimateHistoryValueBytes(item, seen), 0);
  }
  let total = 64;
  try {
    for (const [key, item] of Object.entries(value)) {
      total += 24 + key.length * 2 + estimateHistoryValueBytes(item, seen);
    }
  } catch {
    total += 128;
  }
  return total;
}

export function estimateCharacterShaperHistoryEntryBytes<TSnapshot>(
  entry: CharacterShaperHistoryEntry<TSnapshot>,
): number {
  return 96 + entry.label.length * 2 + estimateHistoryValueBytes(entry.snapshot, new WeakSet());
}

function trimCharacterShaperHistory<TSnapshot>(
  entries: readonly CharacterShaperHistoryEntry<TSnapshot>[],
): readonly CharacterShaperHistoryEntry<TSnapshot>[] {
  const kept: CharacterShaperHistoryEntry<TSnapshot>[] = [];
  let retainedBytes = 0;
  for (let index = entries.length - 1; index >= 0 && kept.length < CHARACTER_SHAPER_HISTORY_LIMIT; index -= 1) {
    const entry = entries[index]!;
    const entryBytes = estimateCharacterShaperHistoryEntryBytes(entry);
    if (entryBytes > CHARACTER_SHAPER_HISTORY_MAX_ESTIMATED_BYTES) continue;
    if (retainedBytes + entryBytes > CHARACTER_SHAPER_HISTORY_MAX_ESTIMATED_BYTES) break;
    retainedBytes += entryBytes;
    kept.push(entry);
  }
  return kept.reverse();
}

/** Appends one step and drops the oldest entries beyond the count/byte bounds. A push clears redo. */
export function pushCharacterShaperHistory<TSnapshot>(
  stack: CharacterShaperHistoryStack<TSnapshot>,
  entry: CharacterShaperHistoryEntry<TSnapshot>,
): CharacterShaperHistoryStack<TSnapshot> {
  return {
    past: trimCharacterShaperHistory([...stack.past, entry]),
    future: [],
  };
}

export interface CharacterShaperHistoryTravel<TSnapshot> {
  readonly stack: CharacterShaperHistoryStack<TSnapshot>;
  /** The snapshot to restore, or `null` when there was nothing to travel to. */
  readonly restore: TSnapshot | null;
  readonly label: string | null;
  /** 그 단계에 묶인 스냅숏 밖 변경. */
  readonly link?: CharacterShaperHistoryLink;
}

/**
 * Moves one step back. `current` is the state right now; it becomes the redo entry so a redo
 * restores exactly what undo replaced.
 */
export function undoCharacterShaperHistory<TSnapshot>(
  stack: CharacterShaperHistoryStack<TSnapshot>,
  current: TSnapshot,
): CharacterShaperHistoryTravel<TSnapshot> {
  const entry = stack.past[stack.past.length - 1];
  if (!entry) return { stack, restore: null, label: null };
  return {
    stack: {
      past: stack.past.slice(0, -1),
      future: trimCharacterShaperHistory([
        ...stack.future,
        { label: entry.label, snapshot: current, ...(entry.link ? { link: entry.link } : {}) },
      ]),
    },
    restore: entry.snapshot,
    label: entry.label,
    ...(entry.link ? { link: entry.link } : {}),
  };
}

/** Moves one step forward, mirroring `undoCharacterShaperHistory`. */
export function redoCharacterShaperHistory<TSnapshot>(
  stack: CharacterShaperHistoryStack<TSnapshot>,
  current: TSnapshot,
): CharacterShaperHistoryTravel<TSnapshot> {
  const entry = stack.future[stack.future.length - 1];
  if (!entry) return { stack, restore: null, label: null };
  return {
    stack: {
      past: trimCharacterShaperHistory([
        ...stack.past,
        { label: entry.label, snapshot: current, ...(entry.link ? { link: entry.link } : {}) },
      ]),
      future: stack.future.slice(0, -1),
    },
    restore: entry.snapshot,
    label: entry.label,
    ...(entry.link ? { link: entry.link } : {}),
  };
}

/** The renderer-facing view of the stack (`CharacterShaperBinding.history`). */
export function characterShaperHistoryState<TSnapshot>(
  stack: CharacterShaperHistoryStack<TSnapshot>,
): CharacterShaperHistoryState {
  const recentLabels = stack.past
    .slice(Math.max(0, stack.past.length - CHARACTER_SHAPER_HISTORY_LABEL_PREVIEW))
    .map((entry) => entry.label)
    .reverse();
  const next = stack.future.at(-1);
  return {
    canUndo: stack.past.length > 0,
    canRedo: Boolean(next),
    ...(next ? { redoLabel: next.label } : {}),
    recentLabels,
    length: stack.past.length,
  };
}

export interface CharacterShaperHistoryController<TSnapshot> {
  readonly state: CharacterShaperHistoryState;
  /** Records one committed step. `before` is the host state prior to the step. */
  push(label: string, before: TSnapshot, link?: CharacterShaperHistoryLink): void;
  /** Returns the snapshot to restore, or `null` when there is nothing to undo. */
  undo(current: TSnapshot): TSnapshot | null;
  redo(current: TSnapshot): TSnapshot | null;
  /** Drops both stacks (new model, dialog reopened). */
  reset(): void;
}

export interface CharacterShaperHistoryOptions {
  /** V3 authority가 이력을 소유하면 호스트 snapshot 이력을 생성·변경하지 않는다. */
  readonly enabled?: boolean;
}

const EMPTY_CHARACTER_SHAPER_HISTORY_STATE: CharacterShaperHistoryState = {
  canUndo: false,
  canRedo: false,
  recentLabels: [],
  length: 0,
};

/**
 * React wrapper over the pure stack. The travel helpers need the *current* host state, which only
 * the caller can read, so `undo`/`redo` take it as an argument and return what to restore.
 */
export function useCharacterShaperHistory<TSnapshot>(
  { enabled = true }: CharacterShaperHistoryOptions = {},
): CharacterShaperHistoryController<TSnapshot> {
  const [stack, setStack] = useState<CharacterShaperHistoryStack<TSnapshot> | null>(
    () => enabled ? createCharacterShaperHistory<TSnapshot>() : null,
  );

  useEffect(() => {
    if (!enabled) setStack(null);
  }, [enabled]);

  const push = useCallback((label: string, before: TSnapshot, link?: CharacterShaperHistoryLink) => {
    if (!enabled) return;
    setStack((current) => pushCharacterShaperHistory(current ?? createCharacterShaperHistory<TSnapshot>(), { label, snapshot: before, ...(link ? { link } : {}) }));
  }, [enabled]);

  const undo = useCallback((current: TSnapshot): TSnapshot | null => {
    if (!enabled || !stack) return null;
    const travel = undoCharacterShaperHistory(stack, current);
    if (travel.restore === null) return null;
    setStack(travel.stack);
    travel.link?.undo();
    return travel.restore;
  }, [enabled, stack]);

  const redo = useCallback((current: TSnapshot): TSnapshot | null => {
    if (!enabled || !stack) return null;
    const travel = redoCharacterShaperHistory(stack, current);
    if (travel.restore === null) return null;
    setStack(travel.stack);
    travel.link?.redo();
    return travel.restore;
  }, [enabled, stack]);

  const reset = useCallback(() => {
    if (!enabled) return;
    setStack(createCharacterShaperHistory<TSnapshot>());
  }, [enabled]);

  const state = useMemo(
    () => enabled && stack ? characterShaperHistoryState(stack) : EMPTY_CHARACTER_SHAPER_HISTORY_STATE,
    [enabled, stack],
  );

  return useMemo(
    () => ({ state, push, undo, redo, reset }),
    [state, push, undo, redo, reset],
  );
}

/**
 * 프리셋 펜선(G12)을 지금 쓰고, 같은 기록 단계로 되돌릴 링크를 돌려준다. 펜선을 쓰지 못하면 오류를 던져
 * 호출자가 호스트 변경도 되돌리게 한다. 펜선 변경이 없으면 undefined.
 */
export function linkCharacterPresetInkHistory(ink: CharacterPresetCommitInk | undefined): CharacterShaperHistoryLink | undefined {
  if (!ink) return undefined;
  if (!ink.write(ink.next)) throw new Error("프리셋 펜선을 적용하지 못했어요.");
  return Object.freeze({
    undo: () => { ink.write(ink.previous); },
    redo: () => { ink.write(ink.next); },
  });
}
