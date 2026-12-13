"use no memo";
// 도우미는 같은 호스트의 컷이 삭제되거나 교체되어도 다시 그린다.
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

import type { StudioBg3dShot } from "./studio-bg3d-scene-document";
import { hasSavedFraming } from "./studio-stage-framing-export";

export { hasSavedFraming };

/** 구도 이름·등록 순서가 바뀌어도 표시는 컷을 따라간다. 원고에는 기록하지 않는다. */
export function useStageFramingNavigation(shots: readonly StudioBg3dShot[], locked: boolean, allowSingleMark = false) {
  const list = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const focus = useRef<HTMLButtonElement | null>(null);
  const [cursor, setCursor] = useState<string>();
  const [last, setLast] = useState<string>();
  const [marked, setMarked] = useState<readonly string[]>([]);
  const [draft, setDraft] = useState<readonly string[] | null>(null);
  const available = new Set(shots.filter(hasSavedFraming).map(shot => shot.id));
  const canStep = available.size > 1;
  const canMark = canStep || (allowSingleMark && available.size === 1);
  // 지워진 컷을 실행 취소로 되살려도 예전 표시나 포커스가 다시 생기지 않게 한다.
  if (last !== undefined && !available.has(last)) setLast(undefined);
  if (cursor !== undefined && !available.has(cursor)) setCursor(undefined);
  if (marked.some(id => !available.has(id))) setMarked(marked.filter(id => available.has(id)));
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
    // 화살표에 키보드 포커스와 바깥 패널 위치를 유지하고 목록만 스크롤한다.
    const grid = list.current;
    if (!grid || grid.scrollHeight <= grid.clientHeight) return;
    const item = grid.querySelectorAll("button")[shots.findIndex(shot => shot.id === id)];
    if (!item) return;
    const frame = grid.getBoundingClientRect();
    const card = item.getBoundingClientRect();
    if (card.top < frame.top + 4) grid.scrollTop += card.top - frame.top - 4;
    else if (card.bottom > frame.bottom - 4) grid.scrollTop += card.bottom - frame.bottom + 4;
  };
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
