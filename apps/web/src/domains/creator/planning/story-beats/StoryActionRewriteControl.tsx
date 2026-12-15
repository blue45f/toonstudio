import "./story-production-i18n";
import { useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { applyStoryActionRewrite, requestStoryActionRewrite, storyActionRewriteFingerprint, type StoryActionRewriteCandidate } from "./story-action-rewrite";
import { useStoryProductionCandidate, type StoryProductionControlProps } from "./use-story-production-candidate";

const BTN = "min-h-11 min-w-11 rounded-lg border border-line px-3 text-xs text-fg focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";
export function StoryActionRewriteControl({ document, readCurrent, readOnly = false, onUpdateDocument, selectedCutIds }: StoryProductionControlProps & { readonly selectedCutIds: readonly string[] }) {
  const t = useT();
  const [instruction, setInstruction] = useState("");
  const ids = document.cuts.filter((cut) => selectedCutIds.includes(cut.id)).map((cut) => cut.id);
  const key = ids.length && ids.length <= 200 ? storyActionRewriteFingerprint(document, ids) : `${document.projectId}:empty`;
  const task = useStoryProductionCandidate<StoryActionRewriteCandidate>(JSON.stringify([key, instruction]), readOnly);
  return <section className="space-y-2 rounded-lg border border-line p-3 [word-break:keep-all]" aria-label={t("storyProduction.rewriteSelectedPanelActions")}>
    <label className="block text-xs text-fg">{t("storyProduction.actionRewriteInstructions")}<textarea value={instruction} maxLength={3_000} disabled={task.busy || readOnly} onChange={(event) => setInstruction(event.target.value)} className="mt-1 min-h-20 w-full rounded border border-line bg-field p-2 text-fg" /></label>
    <p className="text-xs text-fg-2">{t("storyProduction.suggestChangesToSelectedActionDescriptionsDialogueSpeakersAnd")}</p>
    <div className="flex flex-wrap gap-2"><button className={BTN} type="button" disabled={readOnly || task.busy || !instruction.trim() || !ids.length || ids.length > 200} onClick={() => void task.run((signal) => requestStoryActionRewrite(readCurrent(), ids, instruction, signal))}>{t("storyProduction.suggestActionRewrite")}</button>{task.busy && <button className={BTN} type="button" onClick={task.cancel}>{t("storyProduction.cancel")}</button>}</div>
    {task.error && <p role="alert" className="text-xs text-danger">{task.error}</p>}
    {task.candidate && <div className="space-y-2 text-xs text-fg"><p>{task.candidate.analysis}</p><ol className="space-y-2">{task.candidate.actions.map((action) => <li key={action.cutId}><p className="text-fg-2">{document.cuts.find((cut) => cut.id === action.cutId)?.actionSummary}</p><p>{action.actionSummary}</p></li>)}</ol><div className="flex flex-wrap gap-2"><button className={BTN} type="button" disabled={task.busy || readOnly} onClick={() => void task.apply((candidate, guard) => onUpdateDocument((current) => applyStoryActionRewrite(current, candidate), undefined, guard))}>{t("storyProduction.applyReviewedActions")}</button><button className={BTN} type="button" disabled={task.busy} onClick={task.discard}>{t("storyProduction.discardSuggestion")}</button></div></div>}
  </section>;
}
