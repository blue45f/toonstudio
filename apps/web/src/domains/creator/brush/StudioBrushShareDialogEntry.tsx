import { useEffect, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { createStudioIntentLazyLoader } from "../workspace/intent-lazy-loader";
import type { StudioSavedBrush } from "./studio-brush-library";

const shareDialogLoader = createStudioIntentLazyLoader(() => import("./StudioBrushShareDialog"));
type ShareDialog = typeof import("./StudioBrushShareDialog").StudioBrushShareDialog;
type EntryState = { readonly phase: "loading" | "failed" }
  | { readonly phase: "ready"; readonly Dialog: ShareDialog };

const CONTROL = "min-h-11 rounded-lg border border-line px-3 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent";

export function StudioBrushShareDialogEntry({ brush, trigger, onClose }: {
  readonly brush: StudioSavedBrush;
  readonly trigger: HTMLButtonElement;
  readonly onClose: () => void;
}) {
  const bt = useBilingual("StudioBrushShareDialogEntry");
  const [entry, setEntry] = useState<EntryState>({ phase: "loading" });
  useEffect(() => {
    if (entry.phase !== "loading") return;
    let active = true;
    void shareDialogLoader.load().then(
      ({ StudioBrushShareDialog: Dialog }) => { if (active) setEntry({ phase: "ready", Dialog }); },
      () => { if (active) setEntry({ phase: "failed" }); },
    );
    return () => { active = false; };
  }, [entry.phase]);

  if (entry.phase === "ready") return <entry.Dialog brush={brush} trigger={trigger} onClose={onClose} />;

  const failed = entry.phase === "failed";
  return (
    <div className="space-y-2 text-xs text-fg-2">
      {failed ? (
        <p role="alert">{bt("브러시 공유 화면을 열지 못했어요. 내보내기에서 같은 설정을 받을 수 있어요.", "The brush share dialog could not open. Use Export to download the same settings.")}</p>
      ) : <p role="status">{bt("브러시 공유 화면을 여는 중…", "Opening brush sharing…")}</p>}
      <div className="flex flex-wrap gap-2">
        {failed ? <button type="button" className={CONTROL} onClick={() => setEntry({ phase: "loading" })}>{bt("다시 시도", "Try again")}</button> : null}
        <button type="button" className={CONTROL} onClick={() => {
          onClose();
          if (trigger.isConnected) trigger.focus({ preventScroll: true });
        }}>{bt("공유 준비 닫기", "Close share preparation")}</button>
      </div>
    </div>
  );
}
