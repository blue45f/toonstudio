import "./story-production-i18n";
import { useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { insertStoryContinuation, storyContinuationSource } from "./story-image-continuation";
import { storyImageFingerprint, type StoryCutImageOptions } from "./story-image-generation";
import { useStoryProductionCandidate, type StoryProductionControlProps } from "./use-story-production-candidate";

const BTN = "min-h-11 min-w-11 rounded-lg border border-line px-3 text-xs text-fg focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";
export function StoryContinuationControl({ document, readCurrent, readOnly = false, onUpdateDocument, cutId, generationBusy, onGenerateCut, onCancelGeneration }: StoryProductionControlProps & {
  readonly cutId: string;
  readonly generationBusy: boolean;
  readonly onGenerateCut: (id: string, options: StoryCutImageOptions) => Promise<void>;
  readonly onCancelGeneration: () => void;
}) {
  const t = useT();
  const [instruction, setInstruction] = useState("");
  const original = document.cuts.find((cut) => cut.id === cutId)?.generatedImage;
  const inputKey = storyImageFingerprint({ projectId: document.projectId, cutId, original });
  const task = useStoryProductionCandidate<null>(inputKey, readOnly);
  const run = () => void task.run(async (signal) => {
    const before = readCurrent();
    const next = insertStoryContinuation(before, cutId, instruction);
    const current = () => !signal.aborted && !readOnly && storyImageFingerprint({ projectId: readCurrent().projectId, cutId, original: readCurrent().cuts.find((cut) => cut.id === cutId)?.generatedImage }) === inputKey;
    const applied = await onUpdateDocument((documentNow) => {
      if (!current() || documentNow !== before) throw new Error(t("storyProduction.theManuscriptChangedANewPanelWasNotAdded"));
      return next.document;
    }, undefined, current);
    signal.throwIfAborted();
    if (applied === false || !current()) throw new Error(t("storyProduction.theNewPanelCouldNotBeSavedGenerationWas"));
    storyContinuationSource(readCurrent(), next.cut.id, cutId);
    await onGenerateCut(next.cut.id, { mode: "generate", continuationCutId: cutId, instruction });
    return null;
  });
  return <section className="space-y-2 rounded-lg border border-line p-3 [word-break:keep-all]" aria-label={t("storyProduction.continueFromThePrecedingImage")}>
    <label className="block text-xs text-fg">{t("storyProduction.actionInTheNextPanel")}<textarea className="mt-1 min-h-20 w-full rounded border border-line bg-field p-2 text-fg" value={instruction} maxLength={3_000} disabled={readOnly || task.busy || generationBusy} onChange={(event) => setInstruction(event.target.value)} /></label>
    <div className="flex flex-wrap gap-2"><button className={BTN} type="button" disabled={readOnly || task.busy || generationBusy || !original || !instruction.trim() || document.cuts.length >= 2_000} onClick={run}>{t("storyProduction.addAndGenerateTheNextPanel")}</button>{task.busy && <button className={BTN} type="button" onClick={() => { task.cancel(); onCancelGeneration(); }}>{t("storyProduction.cancel")}</button>}</div>
    {task.error && <p role="alert" className="text-xs text-danger">{task.error}</p>}
  </section>;
}
