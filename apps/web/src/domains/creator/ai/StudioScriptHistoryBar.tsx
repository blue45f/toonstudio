/**
 * 콘티 대본 되돌리기 줄. 대본을 바꾸는 단추는 입력칸에서 멀리 떨어져 있어, 무엇이 바뀌었는지와 되돌리기를
 * 스크롤 영역 바닥에 붙여 어디서 눌러도 보이게 한다. 창 본문의 안쪽 여백(`p-3 sm:p-4`)만큼 넓혀 바닥과 양옆에 맞춘다.
 */
import { Redo2, Undo2 } from "lucide-react";
import type { ReactElement } from "react";

import { STUDIO_EASE, STUDIO_FOCUS_RING } from "../studio-panel-ui";

import type { ScriptChange, ScriptHistory } from "./use-script-history";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const BUTTON = cn(
  "inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-2 text-xs font-bold text-fg transition-colors hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
  STUDIO_EASE,
  STUDIO_FOCUS_RING,
);

export function StudioScriptHistoryBar({ history }: { readonly history: ScriptHistory }): ReactElement {
  const bt = useBilingual("StudioScriptHistoryBar");
  const { change, canUndo, canRedo } = history;
  const shown = canUndo || canRedo;

  function describe(done: ScriptChange | null): string {
    switch (done?.kind) {
      case "added": return bt("대본에 {count}줄을 넣었어요.", "Lines added to the script: {count}.").replace("{count}", () => String(done.lines));
      case "replaced": return bt("대본 전체를 새 내용으로 바꿨어요.", "Replaced the whole script.");
      case "edited": return bt("대본을 고쳤어요.", "Edited the script.");
      case "undone": return bt("바꾸기 전 대본으로 되돌렸어요.", "Went back to the script from before the change.");
      case "redone": return bt("바꾼 대본을 다시 적용했어요.", "Applied the change again.");
      default: return bt("되돌리기를 누르면 고치기 전 대본으로 돌아가요.", "Undo brings back the script from before your edits.");
    }
  }

  return (
    <div
      data-testid="studio-script-history-bar"
      className={cn(shown && "sticky -bottom-3 z-10 -mx-3 -mb-3 mt-3 flex items-center gap-2 border-t border-line-strong bg-panel px-3 py-2 sm:-bottom-4 sm:-mx-4 sm:-mb-4 sm:px-4")}
    >
      {/* 안내 자리는 늘 두어야 화면 낭독기가 바뀐 내용을 읽는다. */}
      <p role="status" className="min-w-0 flex-1 text-xs font-semibold text-fg [word-break:keep-all]">{shown ? describe(change) : ""}</p>
      {shown ? (
        <div className="flex shrink-0 gap-1.5">
          <button type="button" data-testid="script-undo-btn" disabled={!canUndo} onClick={history.undo} className={BUTTON}>
            <Undo2 size={13} aria-hidden="true" />
            {bt("되돌리기", "Undo")}
          </button>
          <button type="button" data-testid="script-redo-btn" disabled={!canRedo} onClick={history.redo} className={BUTTON}>
            <Redo2 size={13} aria-hidden="true" />
            {bt("다시 적용", "Redo")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
