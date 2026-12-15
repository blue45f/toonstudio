import "./story-production-i18n";
import { useEffect, useMemo, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { useUserAi } from "@/shared/ai/user-ai-store";
import { useStoryStyleAuth } from "./use-story-style-auth";
import { storyStyleAnalysisRoutes } from "./story-style-analysis";
import { storyImageFingerprint } from "./story-image-generation";
import { isStoryVisionSelectionCurrent } from "./story-vision-request";
import { appendStoryLongImageImport, requestStoryLongImageImport, storyLongImageDocumentFingerprint, type StoryLongImageCandidate } from "./story-long-image-import";
import { useStoryProductionCandidate, type StoryProductionControlProps } from "./use-story-production-candidate";

const BTN = "min-h-11 min-w-11 rounded-lg border border-line px-3 text-xs text-fg focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";
export function StoryLongImageImportControl({ document, readCurrent, readOnly = false, onUpdateDocument }: StoryProductionControlProps) {
  const t = useT();
  const { actorId, authRevision } = useStoryStyleAuth();
  const snapshot = useUserAi();
  const routes = useMemo(() => storyStyleAnalysisRoutes(snapshot.configuration), [snapshot.configuration]);
  const [routeId, setRouteId] = useState("");
  const route = routes.find((entry) => entry.routeId === routeId) ?? routes[0];
  const [source, setSource] = useState<{ file: File; revision: number } | null>(null);
  const [consentKey, setConsentKey] = useState<string | null>(null);
  const documentKey = useMemo(() => storyLongImageDocumentFingerprint(document), [document]);
  const key = storyImageFingerprint([documentKey, source?.revision, actorId, authRevision, snapshot.revision, route?.routeId]);
  useEffect(() => { setConsentKey(null); }, [key, readOnly]);
  const task = useStoryProductionCandidate<StoryLongImageCandidate>(key, readOnly);
  const [choices, setChoices] = useState<{ candidate: StoryLongImageCandidate; ids: readonly string[]; overlapsReviewed: boolean } | null>(null);
  const candidate = task.candidate;
  const selected = choices?.candidate === candidate ? choices.ids : candidate?.panels.map((panel) => panel.id) ?? [];
  const overlapsReviewed = choices?.candidate === candidate && choices.overlapsReviewed;
  const selection = route ? { actorId, authRevision, revision: snapshot.revision, routeId: route.routeId, consentConfirmed: consentKey === key } : null;
  const toggle = (id: string) => { if (candidate) setChoices({ candidate, ids: selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id], overlapsReviewed: false }); };
  return <section className="space-y-3 rounded-lg border border-line p-3 [word-break:keep-all]" aria-label={t("storyProduction.importPanelsFromALongWebtoonManuscript")}>
    <label className="block text-xs text-fg">{t("storyProduction.manuscriptImage")}<input className="block min-h-11 w-full py-2" type="file" accept="image/png,image/jpeg,image/webp" disabled={task.busy || readOnly} onChange={(event) => { const file = event.target.files?.[0]; setSource((previous) => file ? { file, revision: (previous?.revision ?? 0) + 1 } : null); setConsentKey(null); }} /></label>
    <p className="text-xs text-fg-2">{t("storyProduction.analyzeActual6000PixelWindowsWith600Pixel")}</p>
    <label className="block text-xs text-fg">{t("storyProduction.imageAnalysisConnection")}<select className="mt-1 min-h-11 w-full rounded border border-line bg-field px-2" value={route?.routeId ?? ""} disabled={task.busy || readOnly} onChange={(event) => { setRouteId(event.target.value); setConsentKey(null); }}>{!routes.length && <option value="">{t("storyProduction.noAvailableConnection")}</option>}{routes.map((entry) => <option key={entry.routeId} value={entry.routeId}>{entry.label} · {entry.textModel}</option>)}</select></label>
    <p className="text-xs text-fg-2">{route?.costPolicy === "user-funded-byok" ? t("storyProduction.usageChargesMayApplyToTheSelectedPersonalAI") : t("storyProduction.theSelectedFreeConnectionSRemainingReservationBudgetIs")}</p>
    <label className="flex min-h-11 items-center gap-2 text-xs text-fg"><input type="checkbox" className="size-5 shrink-0" disabled={task.busy || readOnly || !route || !source} checked={consentKey === key} onChange={(event) => setConsentKey(event.target.checked ? key : null)} />{t("storyProduction.iConfirmSendingAnalysisCopiesOfTheSelectedManuscript")}</label>
    <div className="flex flex-wrap gap-2"><button className={BTN} type="button" disabled={task.busy || readOnly || !source || !selection || consentKey !== key || document.cuts.length >= 2_000} onClick={() => { if (source && selection) void task.run((signal) => requestStoryLongImageImport(readCurrent(), source.file, selection, signal)); }}>{t("storyProduction.analyzeSplitCandidates")}</button>{task.busy && <button className={BTN} type="button" onClick={task.cancel}>{t("storyProduction.cancel")}</button>}</div>
    {task.busy && <p role="status" className="text-xs text-fg-2">{t("storyProduction.readingOriginalImageWindowsAndPreparingCroppedPanels")}</p>}
    {task.error && <p role="alert" className="text-xs text-danger">{task.error}</p>}
    {candidate && <div className="space-y-3"><div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-3">{candidate.panels.map((panel, index) => <article key={panel.id} className="min-w-0 space-y-1 [overflow-wrap:anywhere] rounded border border-line p-2 text-xs text-fg"><label className="flex min-h-11 items-center gap-2"><input className="size-5" type="checkbox" checked={selected.includes(panel.id)} disabled={task.busy || readOnly} onChange={() => toggle(panel.id)} />{t("storyProduction.splitCandidate")} {index + 1}</label><img src={panel.dataUrl} alt={panel.description} loading="lazy" className="mx-auto h-auto max-h-80 max-w-full rounded object-contain" /><p>{panel.description}</p><p className="tabular-nums">x {panel.rect.left} · y {panel.rect.top} · {panel.rect.width}×{panel.rect.height}</p>{panel.overlaps.length > 0 && <p className="text-fg">{t("storyProduction.thisOverlapsACandidateFromAnotherAnalysisWindowCheck")}</p>}</article>)}</div>
      {candidate.panels.some((panel) => panel.overlaps.length) && <label className="flex min-h-11 items-center gap-2 text-xs text-fg"><input className="size-5 shrink-0" type="checkbox" checked={Boolean(overlapsReviewed)} disabled={task.busy || readOnly} onChange={(event) => setChoices({ candidate, ids: selected, overlapsReviewed: event.target.checked })} />{t("storyProduction.iReviewedTheOriginalCoordinatesAndPossibleDuplicationOf")}</label>}
      <div className="flex flex-wrap gap-2"><button className={BTN} type="button" disabled={task.busy || readOnly || !selected.length} onClick={() => void task.apply((value, guard) => onUpdateDocument((current) => appendStoryLongImageImport(current, value, selected, Boolean(overlapsReviewed)), undefined, () => guard() && isStoryVisionSelectionCurrent(value.selection)))}>{t("storyProduction.appendSelectedPanels")}</button><button className={BTN} type="button" disabled={task.busy} onClick={task.discard}>{t("storyProduction.discardSuggestion")}</button></div>
    </div>}
  </section>;
}
