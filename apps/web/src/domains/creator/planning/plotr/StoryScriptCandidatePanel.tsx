import { useT } from "@/shared/lib/i18n";
import type { StoryScriptCandidate } from "./story-script-assistance";

const BTN = "min-h-11 rounded-lg border border-line bg-card px-3 text-xs text-fg focus-visible:ring-2 focus-visible:ring-accent";
export function StoryScriptCandidatePanel({ candidate, busy, error, canApply, onApply, onDiscard, onCancel }: {
  candidate: StoryScriptCandidate | null; busy: boolean; error: string | null; canApply: boolean;
  onApply: () => void; onDiscard: () => void; onCancel: () => void;
}) {
  const t = useT();
  if (!candidate && !busy && !error) return null;
  return <section aria-label={t("story.ai.candidate", "AI 원고 후보 검토")} className="space-y-2 rounded-xl border border-line bg-panel p-3">
    {busy ? <div className="flex flex-wrap items-center gap-2"><span role="status">{t("story.ai.requesting", "연결된 AI에 요청 중이에요.")}</span><button type="button" className={BTN} onClick={onCancel}>{t("story.ai.cancel", "요청 취소")}</button></div> : null}
    {error ? <p role="alert" className="text-sm text-fg">{error}</p> : null}
    {candidate ? <>
      {candidate.script ? <textarea aria-label={t("story.ai.script", "적용할 원고 후보")} readOnly value={candidate.script} className="min-h-48 w-full rounded-lg border border-line bg-card p-3 text-sm text-fg" /> : null}
      {candidate.analysis ? <p className="whitespace-pre-wrap text-sm text-fg">{candidate.analysis}</p> : null}
      <div className="flex flex-wrap gap-2">{candidate.script ? <button type="button" className={BTN} disabled={!canApply || busy} onClick={onApply}>{t("story.ai.apply", "후보를 원고에 적용")}</button> : null}<button type="button" className={BTN} onClick={onDiscard}>{t("story.ai.discard", "후보 닫기")}</button></div>
    </> : null}
  </section>;
}
