import "./story-production-i18n";
import { useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { applyStoryPanelLayout, requestStoryPanelLayout, storyPanelLayoutFingerprint, type StoryPanelLayoutCandidate } from "./story-panel-layout";
import { useStoryProductionCandidate, type StoryProductionControlProps } from "./use-story-production-candidate";

const BTN = "min-h-11 min-w-11 rounded-lg border border-line px-3 text-xs text-fg focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";

export function StoryPanelLayoutControl({ document, readCurrent, readOnly = false, onUpdateDocument }: StoryProductionControlProps) {
  const t = useT();
  const [instruction, setInstruction] = useState("");
  const task = useStoryProductionCandidate<StoryPanelLayoutCandidate>(JSON.stringify([storyPanelLayoutFingerprint(document), instruction]), readOnly);
  return <section className="space-y-2 rounded-lg border border-line p-3 [word-break:keep-all]" aria-label={t("storyProduction.aiPanelHeightSuggestions")}>
    <label className="block text-xs text-fg">{t("storyProduction.layoutDirection")}<textarea value={instruction} maxLength={3_000} disabled={task.busy || readOnly} onChange={(event) => setInstruction(event.target.value)} className="mt-1 min-h-20 w-full rounded border border-line bg-field p-2 text-fg" /></label>
    <p className="text-xs text-fg-2">{t("storyProduction.reviewedHeightsAffectPNGOutputAndNativePagesOriginal")}</p>
    <div className="flex flex-wrap gap-2"><button className={BTN} type="button" disabled={readOnly || task.busy || !document.cuts.length || document.cuts.length > 200} onClick={() => void task.run((signal) => requestStoryPanelLayout(readCurrent(), instruction, signal))}>{t("storyProduction.suggestHeights")}</button>
      {task.busy && <button className={BTN} type="button" onClick={task.cancel}>{t("storyProduction.cancel")}</button>}</div>
    {task.error && <p role="alert" className="text-xs text-danger">{task.error}</p>}
    {task.candidate && <div className="space-y-2"><ol className="space-y-1 text-xs text-fg">{task.candidate.panels.map((panel, index) => <li key={panel.cutId}>{index + 1}. ×{panel.heightWeight} · {panel.reason}</li>)}</ol>
      <div className="flex flex-wrap gap-2"><button className={BTN} type="button" disabled={task.busy || readOnly} onClick={() => void task.apply((candidate, guard) => onUpdateDocument((current) => applyStoryPanelLayout(current, candidate), undefined, guard))}>{t("storyProduction.applyReviewedHeights")}</button><button className={BTN} type="button" disabled={task.busy} onClick={task.discard}>{t("storyProduction.discardSuggestion")}</button></div></div>}
  </section>;
}
