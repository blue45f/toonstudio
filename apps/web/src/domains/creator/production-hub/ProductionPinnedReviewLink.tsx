import { Check, Copy } from "lucide-react";
import { useRef, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type CopyFeedback = "copied" | "manual";
interface CopySelection {
  readonly path: string;
  readonly version: number;
  readonly feedback: CopyFeedback | null;
}

export function ProductionPinnedReviewLink({ path, enabled, onCopyAttempt }: {
  readonly path: string;
  readonly enabled: boolean;
  readonly onCopyAttempt: () => void;
}) {
  const bt = useBilingual("ProductionReviewWorkspace.triage");
  const [selection, setSelection] = useState<CopySelection>(() => ({ path, version: 0, feedback: null }));
  const [copying, setCopying] = useState(false);
  const attempt = useRef<number | null>(null);
  if (selection.path !== path) {
    setSelection({ path, version: selection.version + 1, feedback: null });
  }

  async function copy() {
    if (!enabled || attempt.current !== null) return;
    const started = selection.version;
    attempt.current = started;
    setCopying(true);
    setSelection((current) => ({ ...current, feedback: null }));
    const url = new URL(path, window.location.origin).href;
    let outcome: CopyFeedback = "manual";
    try {
      onCopyAttempt();
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        outcome = "copied";
      }
    } catch {
      // Restricted browsers can still expose the exact URL for manual copying.
    } finally {
      if (attempt.current === started) {
        attempt.current = null;
        setCopying(false);
      }
    }
    // A completed write from the previous selection must not label this link copied.
    setSelection((current) => current.version === started ? { ...current, feedback: outcome } : current);
  }

  const feedback = selection.path === path ? selection.feedback : null;
  return (
    <div className="grid min-w-0 max-w-full gap-2">
      <button type="button" data-review-copy-deep-link="true" disabled={!enabled || copying} onClick={() => void copy()}
        className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 min-w-11 justify-self-start gap-1.5 text-xs" })}>
        {feedback === "copied" ? <Check className="size-3.5 text-good" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
        {bt("검수 링크 복사", "Copy review link")}
      </button>
      {feedback === "copied" && (
        <p role="status" className="text-sm text-good">{bt("고정 검수 링크를 복사했어요.", "Copied the pinned review link.")}</p>
      )}
      {feedback === "manual" && (
        <div className="grid min-w-0 gap-1 text-sm">
          <p role="alert">{bt("자동으로 복사하지 못했어요. 아래 주소를 선택해 직접 복사해 주세요.", "Automatic copying failed. Select the address below and copy it manually.")}</p>
          <input aria-label={bt("직접 복사할 고정 검수 링크", "Pinned review link to copy manually")}
            className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-card px-2 text-sm text-fg focus-visible:ring-2 focus-visible:ring-accent"
            readOnly value={new URL(path, window.location.origin).href} onFocus={(event) => event.currentTarget.select()} />
        </div>
      )}
    </div>
  );
}
