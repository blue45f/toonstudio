import "./story-production-i18n";
import { useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { appendStoryCharacterGroup, requestStoryCharacterGroup, storyCharacterGroupFingerprint, type StoryCharacterGroupCandidate } from "./story-character-group";
import { useStoryProductionCandidate, type StoryProductionControlProps } from "./use-story-production-candidate";

const BTN = "min-h-11 min-w-11 rounded-lg border border-line px-3 text-xs text-fg focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";
export function StoryCharacterGroupControl({ document, readCurrent, readOnly = false, onUpdateDocument }: StoryProductionControlProps) {
  const t = useT();
  const [description, setDescription] = useState("");
  const [count, setCount] = useState(2);
  const task = useStoryProductionCandidate<StoryCharacterGroupCandidate>(JSON.stringify([storyCharacterGroupFingerprint(document), description, count]), readOnly);
  return <section className="space-y-2 rounded-lg border border-line p-3 [word-break:keep-all]" aria-label={t("storyProduction.splitACharacterGroupIntoAssets")}>
    <label className="block text-xs text-fg">{t("storyProduction.characterGroupDescription")}<textarea value={description} maxLength={12_000} disabled={task.busy || readOnly} onChange={(event) => setDescription(event.target.value)} className="mt-1 min-h-20 w-full rounded border border-line bg-field p-2 text-fg" /></label>
    <label className="flex min-h-11 items-center gap-2 text-xs text-fg">{t("storyProduction.memberCount")}<select value={count} disabled={task.busy || readOnly} onChange={(event) => setCount(Number(event.target.value))} className="min-h-11 min-w-11 rounded border border-line bg-field px-2">{Array.from({ length: 11 }, (_, index) => index + 2).map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
    <p className="text-xs text-fg-2">{t("storyProduction.reviewedCharactersAreAppendedToExistingAssetsGenerateEach")}</p>
    <div className="flex flex-wrap gap-2"><button className={BTN} type="button" disabled={readOnly || task.busy || !description.trim() || document.assets.length + count > 2_000} onClick={() => void task.run((signal) => requestStoryCharacterGroup(readCurrent(), description, count, signal))}>{t("storyProduction.suggestIndividualCharacters")}</button>{task.busy && <button className={BTN} type="button" onClick={task.cancel}>{t("storyProduction.cancel")}</button>}</div>
    {task.error && <p role="alert" className="text-xs text-danger">{task.error}</p>}
    {task.candidate && <div className="space-y-2 text-xs text-fg"><ul className="space-y-2">{task.candidate.characters.map((member) => <li key={member.name}><strong>{member.name}</strong><p>{member.visualNote}</p><p>{member.costumeOrMaterial}</p></li>)}</ul><div className="flex flex-wrap gap-2"><button className={BTN} type="button" disabled={task.busy || readOnly} onClick={() => void task.apply((candidate, guard) => onUpdateDocument((current) => appendStoryCharacterGroup(current, candidate), undefined, guard))}>{t("storyProduction.appendReviewedCharacters")}</button><button className={BTN} type="button" disabled={task.busy} onClick={task.discard}>{t("storyProduction.discardSuggestion")}</button></div></div>}
  </section>;
}
