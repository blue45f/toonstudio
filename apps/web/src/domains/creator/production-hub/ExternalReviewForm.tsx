import { FileCheck2, LoaderCircle, MapPin, X } from "lucide-react";
import type { FormEvent, RefObject } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import type { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, type useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { ReviewDraftPin } from "./external-review-frames";

type T = ReturnType<typeof useT>;
type Decision = "comment" | "approve" | "request-changes";

function decisionTone(decision: Decision): string {
  if (decision === "approve") return "border-good bg-good/10 text-good";
  if (decision === "request-changes") return "border-bad bg-bad/10 text-bad";
  return "border-accent bg-accent-soft text-accent";
}

/** 판정을 적는 폼. 값은 화면이 들고 있어 판을 닫아도 남는다. */
export function ExternalReviewForm({
  reviewerName, decision, note, allowedDecisions, selectedPin, draftRestored, submitting, error, fieldError, reviewerNameRef, noteRef, t, bt, decisionLabel,
  onSubmit, onReviewerName, onDecision, onNote, onClearPin,
}: {
  readonly reviewerName: string;
  readonly decision: Decision;
  readonly note: string;
  readonly allowedDecisions: readonly Decision[];
  readonly selectedPin: ReviewDraftPin | null;
  readonly draftRestored: boolean;
  readonly submitting: boolean;
  readonly error: string | null;
  readonly fieldError: "name" | "note" | null;
  readonly reviewerNameRef: RefObject<HTMLInputElement | null>;
  readonly noteRef: RefObject<HTMLTextAreaElement | null>;
  readonly t: T;
  readonly bt: ReturnType<typeof useBilingual>;
  readonly decisionLabel: (t: T, decision: Decision) => string;
  readonly onSubmit: (event: FormEvent) => void;
  readonly onReviewerName: (value: string) => void;
  readonly onDecision: (value: Decision) => void;
  readonly onNote: (value: string) => void;
  readonly onClearPin: () => void;
}) {
  return (
    <form noValidate onSubmit={onSubmit}>
      <fieldset disabled={submitting} className="contents">
      {draftRestored ? <p role="status" className="text-sm font-semibold text-accent">{t("extreview.draft.restored")}</p> : null}
      <label className="mt-3 block text-sm font-semibold text-fg-2">{t("extreview.form.name")}<input ref={reviewerNameRef} required aria-invalid={fieldError === "name"} aria-describedby={fieldError === "name" ? "extreview-form-error" : undefined} className="mt-1.5 min-h-11 w-full rounded-lg border border-line bg-panel px-3 text-sm text-fg" value={reviewerName} onChange={(event) => { onReviewerName(event.target.value); }} autoComplete="name" /></label>
      {selectedPin ? (
        <div data-extreview-selected-pin="true" className="mt-3 flex items-center justify-between gap-2 text-sm font-semibold text-accent tabular-nums">
          <span className="inline-flex items-center gap-1.5" role="status" aria-live="polite">
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
            {formatI18nTemplate(bt("이미지 {v0} 선택된 핀 좌표: X {v1}% · Y {v2}%", "Image {v0} pinned: X {v1}% · Y {v2}%"), { v0: String(selectedPin.imageIndex + 1), v1: selectedPin.xPercent, v2: selectedPin.yPercent })}
          </span>
          <button
            type="button"
            onClick={() => onClearPin()}
            aria-label={bt("선택된 핀 좌표 해제", "Clear selected pin coordinate")}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-accent hover:bg-card/50"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}
      <fieldset className="mt-4"><legend className="text-xs font-semibold text-fg-2">{t("extreview.form.decision")}</legend><div className="mt-2 grid gap-2 sm:grid-cols-3">{allowedDecisions.map((value) => <label key={value} className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm font-bold", decision === value ? decisionTone(value) : "border-line bg-panel text-fg-2")}><input type="radio" name="decision" value={value} checked={decision === value} onChange={() => onDecision(value)} />{decisionLabel(t, value)}</label>)}</div></fieldset>
      <label className="mt-3 block text-sm font-semibold text-fg-2">{t("extreview.form.note")}<textarea ref={noteRef} required={decision !== "approve"} aria-invalid={fieldError === "note"} aria-describedby={fieldError === "note" ? "extreview-form-error" : undefined} className="mt-1.5 min-h-32 w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm text-fg" value={note} onChange={(event) => { onNote(event.target.value); }} onKeyDown={(event) => { if (event.nativeEvent.isComposing || event.keyCode === 229) return; if ((event.metaKey || event.ctrlKey) && event.key === "Enter") { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder={decision === "approve" ? t("extreview.form.notePlaceholderApprove") : t("extreview.form.notePlaceholderOther")} /></label>
      {error ? <div id="extreview-form-error" role="alert" className="mt-3 rounded-lg border border-bad/35 bg-bad/10 p-3 text-xs text-fg">{error}</div> : null}
      <button type="submit" className={cn(buttonClass({ className: "min-h-11" }), "mt-4 w-full")} disabled={submitting}>{submitting ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : <FileCheck2 className="size-4" aria-hidden="true" />}{submitting ? t("extreview.form.submitting") : t("extreview.form.record", { decision: decisionLabel(t, decision) })}</button>
      <details className="mt-3 text-sm text-fg-2"><summary className="min-h-11 cursor-pointer py-3 font-semibold">{bt("기록·감사 안내", "Recording & audit note")}</summary><p>{t("extreview.form.auditNote")}</p></details>
      </fieldset>
    </form>
  );
}
