"use no memo";
// 도우미는 같은 호스트의 컷이 삭제되거나 교체되어도 다시 그린다.
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import type { StudioBg3dShot } from "./studio-bg3d-scene-document";
import { hasSavedFraming } from "./studio-stage-framing-export";

export { hasSavedFraming };

type FramingHost = Partial<Pick<StudioBg3dSceneAssistantHost,
  "sharedStageSessionScopeKey" | "operation" | "cutWorkId" | "cutDocumentKey" | "open" | "savedShots">>;

export function framingScope(h: FramingHost) {
  return JSON.stringify([h.sharedStageSessionScopeKey, h.operation ?? "insert", h.cutWorkId, h.cutDocumentKey]);
}

interface Selection {
  readonly scope: string;
  readonly last?: string;
  readonly marked: readonly string[];
}

/** 도우미 안에서는 단계가 바뀌어도 확정한 표시와 마지막 구도만 남긴다. 원고에는 기록하지 않는다. */
export function useStageFramingSelection(h: FramingHost) {
  const [saved, setSaved] = useState<Selection | null>(null);
  const scope = framingScope(h);
  const available = new Set(h.savedShots?.filter(hasSavedFraming).map(shot => shot.id));
  // 다른 단계에서 삭제한 구도를 실행 취소로 되살려도 예전 표시를 복원하지 않는다.
  if (saved && (h.open === false || saved.scope !== scope)) setSaved(null);
  else if (saved && ((saved.last !== undefined && !available.has(saved.last)) || saved.marked.some(id => !available.has(id)))) {
    setSaved({ scope, last: saved.last && available.has(saved.last) ? saved.last : undefined,
      marked: saved.marked.filter(id => available.has(id)) });
  }
  return {
    scope, available, last: saved?.last, marked: saved?.marked ?? [],
    setLast: (last: string) => setSaved(previous => ({ scope, last, marked: previous?.marked ?? [] })),
    setMarked: (marked: readonly string[]) => setSaved(previous => ({ scope, last: previous?.last, marked })),
  };
}

export type StageFramingSelection = ReturnType<typeof useStageFramingSelection>;

/** 포커스와 편집 중인 표시는 구도 패널을 떠나면 버린다. */
export function useStageFramingNavigation(
  shots: readonly StudioBg3dShot[], selection: StageFramingSelection, locked: boolean, allowSingleMark = false,
) {
  const { available, last, marked, setLast, setMarked } = selection;
  const list = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const focus = useRef<HTMLButtonElement | null>(null);
  const [cursor, setCursor] = useState<string>();
  const [draft, setDraft] = useState<readonly string[] | null>(null);
  const canStep = available.size > 1;
  const canMark = canStep || (allowSingleMark && available.size === 1);
  if (cursor !== undefined && !available.has(cursor)) setCursor(undefined);
  if (draft && !canMark) setDraft(null);
  else if (draft?.some(id => !available.has(id))) setDraft(draft.filter(id => available.has(id)));
  const saved = new Set(marked);
  const selected = draft ? new Set(draft) : saved;
  const orderedIds = Array.from(available).filter(id => selected.has(id));
  const tabStop = cursor ?? last ?? available.values().next().value;
  const activeIndex = shots.findIndex(shot => shot.id === last);
  const candidates = shots.flatMap(({ id }, index) => available.has(id) && (!saved.size || saved.has(id))
    ? [{ id, index }] : []);
  // 직접 연 컷이 표시 밖에 있어도 현재 위치에서 가장 가까운 앞뒤 구도로 이어 간다.
  const previous = candidates.filter(item => item.index < activeIndex).pop() ?? candidates[candidates.length - 1];
  const next = candidates.find(item => item.index > activeIndex) ?? candidates[0];

  useLayoutEffect(() => {
    const old = focus.current;
    if (!old || (old.isConnected && !old.disabled)) return;
    focus.current = null;
    if (locked || document.activeElement !== document.body) return;
    (list.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]') ?? saveButton.current)?.focus();
  });

  const applied = (id: string) => {
    setLast(id);
    setCursor(id);
  };
  useLayoutEffect(() => {
    // 다시 열 때도 포커스와 바깥 패널 위치를 유지하고 목록만 스크롤한다.
    if (activeIndex < 0) return;
    const grid = list.current;
    if (!grid || grid.scrollHeight <= grid.clientHeight) return;
    const item = grid.querySelectorAll("button")[activeIndex];
    if (!item) return;
    const frame = grid.getBoundingClientRect();
    const card = item.getBoundingClientRect();
    if (card.top < frame.top + 4) grid.scrollTop += card.top - frame.top - 4;
    else if (card.bottom > frame.bottom - 4) grid.scrollTop += card.bottom - frame.bottom + 4;
  }, [activeIndex, last]);
  const moveFocus = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (locked || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const key = event.key;
    const distance = key === "ArrowRight" || key === "Home" ? 1 : key === "ArrowLeft" || key === "End" ? -1
      : key === "ArrowUp" ? -3 : key === "ArrowDown" ? 3 : 0;
    if (!distance) return;
    event.preventDefault();
    event.stopPropagation();
    let target = key === "Home" ? 0 : key === "End" ? shots.length - 1 : index + distance;
    const cards = list.current?.querySelectorAll("button");
    while (cards?.[target]?.disabled) target += distance;
    cards?.[target]?.focus();
  };
  const toggle = (id: string) => {
    setDraft(current => !current ? null : current.includes(id)
      ? current.filter(item => item !== id) : [...current, id]);
  };
  const edit = () => {
    if (draft) setMarked(draft);
    setDraft(draft ? null : marked);
  };
  const cancel = () => {
    setDraft(null);
    editButton.current?.focus();
  };
  const clear = () => {
    setDraft([]);
    editButton.current?.focus();
  };
  return {
    list, editButton, saveButton, selected, orderedIds, canStep, canMark, last, tabStop, editing: draft !== null,
    previous: previous?.id, next: next?.id, toggle, edit, clear, cancel, applied, moveFocus,
    focusCard(button: HTMLButtonElement, id: string) {
      focus.current = button;
      setCursor(id);
    },
    blurCard() { focus.current = null; },
  };
}
