/**
 * 단일 필터 대화상자의 초안 실행 취소·다시 실행(Procreate 조정 화면의 Undo the last change).
 *
 * React setState 와 같은 모양의 setDraft 를 돌려줘 호출부를 그대로 둔다. 같은 필드(값 묶음 안에서는 같은 값)만 잇달아
 * 바뀌면 마지막 변경 뒤 1초 안의 변경을 한 걸음으로 묶어, 슬라이더를 한 번 끌면 한 번에 되돌아간다. 필터 종류를 바꾸면
 * resetDraftHistory 로 기록을 새로 시작한다(되돌리기는 한 필터 안에서만 오간다). 잠겨 있으면(적용 중) 쓰지 않는다.
 * 여러 필드를 함께 바꾸는 한 동작(캔버스 끌기로 모션 블러 거리·각도)은 mergeKey 를 넘겨 한 걸음으로 묶는다.
 */
import { useCallback, useEffect, useEffectEvent, useState, type RefObject, type SetStateAction } from "react";

import {
  commitStudioFilterEditHistory,
  createStudioFilterEditHistory,
  isStudioFilterEditTextEntryTarget,
  redoStudioFilterEditHistory,
  studioFilterEditChange,
  studioFilterEditHistoryShortcut,
  undoStudioFilterEditHistory,
} from "./studio-filter-edit-history";
import { STUDIO_FILTER_EDIT_HISTORY_I18N_KO } from "./studio-filter-edit-history-i18n";

import type { StudioFilterDraft } from "./studio-filter-menu";

import { useT } from "@/shared/lib/i18n";

export interface StudioFilterDraftHistoryControls {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** 되돌리기·다시 하기를 한 횟수. 버튼 포커스를 옮기는 효과가 이 값으로 다시 돈다. */
  readonly step: number;
  /** 화면 읽기 프로그램에 알릴 마지막 되돌리기·다시 하기 결과. */
  readonly announcement: string;
  readonly undo: () => void;
  readonly redo: () => void;
}

/**
 * dialogRef 의 대화상자에 단축키(Ctrl/⌘+Z, Ctrl/⌘+Shift+Z·Ctrl/⌘+Y)를 단다. 글자 칸에서는 브라우저 글자 되돌리기에
 * 맡긴다.
 */
export function useStudioFilterDraftHistory(
  locked: boolean,
  dialogRef: RefObject<HTMLElement | null>,
  initial: () => StudioFilterDraft,
) {
  const t = useT();
  const [history, setHistory] = useState(() => createStudioFilterEditHistory(initial()));
  const [step, setStep] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const setDraft = useCallback((next: SetStateAction<StudioFilterDraft>, mergeKey?: string) => {
    const now = performance.now();
    setHistory((current) => {
      const value = typeof next === "function" ? next(current.present) : next;
      const change = studioFilterEditChange(current.present, value);
      return change.changed ? commitStudioFilterEditHistory(current, value, now, mergeKey ?? change.mergeKey) : current;
    });
  }, []);
  const resetDraftHistory = useCallback((draft: StudioFilterDraft) => setHistory(createStudioFilterEditHistory(draft)), []);
  const run = (direction: "undo" | "redo") => {
    const remaining = (direction === "undo" ? history.past : history.future).length - 1;
    if (locked || remaining < 0) return;
    setHistory(direction === "undo" ? undoStudioFilterEditHistory : redoStudioFilterEditHistory);
    setStep((value) => value + 1);
    const key = direction === "undo" ? "studio.filterHistory.undone" : "studio.filterHistory.redone";
    setAnnouncement(t(key, { count: remaining }, STUDIO_FILTER_EDIT_HISTORY_I18N_KO[key]));
  };
  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    const direction = studioFilterEditHistoryShortcut(event);
    if (!direction || event.isComposing || isStudioFilterEditTextEntryTarget(event.target)) return;
    event.preventDefault();
    run(direction);
  });
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const listener = (event: KeyboardEvent) => onShortcut(event);
    dialog.addEventListener("keydown", listener);
    return () => dialog.removeEventListener("keydown", listener);
  }, [dialogRef]);
  const draftHistory: StudioFilterDraftHistoryControls = {
    canUndo: !locked && history.past.length > 0,
    canRedo: !locked && history.future.length > 0,
    step,
    announcement,
    undo: () => run("undo"),
    redo: () => run("redo"),
  };
  return { draft: history.present, setDraft, resetDraftHistory, draftHistory };
}
