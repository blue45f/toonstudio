import { useEffect, useRef } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioEditorLandingNotice } from "./StudioEditorLandingNotice";
import {
  STUDIO_HISTORY_NOTICE_ATTRIBUTES,
  STUDIO_UNDO_NOTICE_VISIBLE_MS,
  classifyStudioHistoryChange,
  readStudioHistoryReading,
} from "./studio-editor-notice-model";

/**
 * 편집기 루트의 history 깊이 속성을 지켜보다가 실제로 되돌렸을 때만 "되돌렸어요"를 띄운다.
 * 호스트·편집기는 다시 그리지 않는다: 글자는 미리 렌더한 빈 `role="status"`에 DOM으로만 쓴다.
 * 연타는 하나로 합친다(같은 글자를 고쳐 쓰고 사라지는 시각만 뒤로 민다).
 */
export function StudioUndoNotice() {
  const bt = useBilingual("studio.undoNotice");
  const textRef = useRef<HTMLSpanElement>(null);
  const copyRef = useRef({ undo: "", redo: "" });
  const undoCopy = bt("되돌렸어요", "Undone"), redoCopy = bt("다시 했어요", "Redone");
  useEffect(() => {
    copyRef.current = { undo: undoCopy, redo: redoCopy };
  }, [undoCopy, redoCopy]);

  useEffect(() => {
    const text = textRef.current;
    const root = text?.closest("[data-studio-history-undo-depth]") ?? document.querySelector("[data-studio-history-undo-depth]");
    if (!text || !root) return;
    let last = readStudioHistoryReading(root);
    let timer = 0;
    const observer = new MutationObserver(() => {
      const next = readStudioHistoryReading(root);
      const change = classifyStudioHistoryChange(last, next);
      last = next;
      if (!change) return;
      text.textContent = copyRef.current[change];
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { text.textContent = ""; }, STUDIO_UNDO_NOTICE_VISIBLE_MS);
    });
    observer.observe(root, { attributes: true, attributeFilter: [...STUDIO_HISTORY_NOTICE_ATTRIBUTES] });
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <div role="status" aria-live="polite" aria-atomic="true" data-studio-undo-notice-region="true"
      className="pointer-events-none absolute left-2 top-2 z-30 max-md:top-auto max-md:bottom-24 md:left-14">
      <span ref={textRef} data-studio-undo-notice="true"
        className="block rounded-lg border border-line bg-panel px-3 py-2 text-sm font-medium text-fg shadow-[var(--elevation-2)] empty:hidden" />
    </div>
  );
}

/** 작업공간이 늦게 불러오는 알림 묶음: 되돌리기 알림 + 원탭으로 연 새 원고의 착지 안내. */
export default function StudioEditorNotices() {
  return (
    <>
      <StudioUndoNotice />
      <StudioEditorLandingNotice />
    </>
  );
}
