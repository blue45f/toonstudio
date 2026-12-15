import "../../localization/creator-media-i18n";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { CreatorMediaLocaleBoundary } from "../../localization/CreatorMediaLocaleBoundary";
import { analyzeStoryImage, applyStoryImageAnalysis, StoryImageAnalysisError, storyImageAnalysisFingerprint,
  type StoryImageAnalysisChoices, type StoryImageAnalysisInput, type StoryImageAnalysisReceipt } from "./story-image-analysis";
import { isStoryVisionSelectionCurrent, type StoryVisionSelection } from "./story-vision-request";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
interface StoryImageAnalysisControlProps {
  readonly input: StoryImageAnalysisInput;
  readonly selection: Omit<StoryVisionSelection, "consentConfirmed"> | null;
  readonly routeLabel: string;
  readonly disabled?: boolean;
  /** 소유자가 최신 원고를 갱신하는 트랜잭션 안에서 applyStoryImageAnalysis를 다시 검사해야 한다. */
  readonly onApply: (receipt: StoryImageAnalysisReceipt, choices: StoryImageAnalysisChoices, guard: () => boolean) => boolean | void | Promise<boolean | void>;
}

export function StoryImageAnalysisControl(props: StoryImageAnalysisControlProps) {
  return <CreatorMediaLocaleBoundary><ImageAnalysisSession {...props} /></CreatorMediaLocaleBoundary>;
}

function ImageAnalysisSession({ input, selection, routeLabel, disabled = false, onApply }: StoryImageAnalysisControlProps) {
  const t = useT(); const id = useId(); const fingerprint = storyImageAnalysisFingerprint(input);
  const selectionKey = JSON.stringify(selection);
  const [consent, setConsent] = useState(false); const [busy, setBusy] = useState(false);
  const [applying, setApplying] = useState(false);
  const [candidate, setCandidate] = useState<StoryImageAnalysisReceipt | null>(null);
  const [summary, setSummary] = useState(false); const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [errorKey, setErrorKey] = useState(""); const [statusKey, setStatusKey] = useState("");
  const alive = useRef(false); const operation = useRef<AbortController | null>(null); const epoch = useRef(0);
  const latest = useRef({ fingerprint, selectionKey, disabled });
  useLayoutEffect(() => {
    alive.current = true;
    return () => { alive.current = false; epoch.current += 1; operation.current?.abort(); };
  }, []);
  useLayoutEffect(() => {
    latest.current = { fingerprint, selectionKey, disabled }; epoch.current += 1; operation.current?.abort(); operation.current = null;
    setBusy(false); setApplying(false); setCandidate(null); setConsent(false); setSelectedIds([]); setSummary(false); setErrorKey(""); setStatusKey("");
  }, [fingerprint, selectionKey, disabled]);

  async function analyze() {
    if (!selection || !consent || disabled || operation.current) return;
    const requestSelection = { ...selection, consentConfirmed: consent };
    const controller = new AbortController(); operation.current = controller; const started = ++epoch.current;
    const current = () => alive.current && epoch.current === started && operation.current === controller && !controller.signal.aborted
      && latest.current.fingerprint === fingerprint && latest.current.selectionKey === selectionKey && !latest.current.disabled && isStoryVisionSelectionCurrent(requestSelection);
    setBusy(true); setApplying(false); setCandidate(null); setErrorKey(""); setStatusKey("");
    try {
      const result = await analyzeStoryImage(input, requestSelection, controller.signal);
      if (current()) { setCandidate(result); setSummary(false); setSelectedIds([]); }
    } catch (error) {
      if (current()) setErrorKey(error instanceof StoryImageAnalysisError ? error.message : "creatorMedia.imageAnalysis.failed");
    } finally {
      if (alive.current && operation.current === controller) { operation.current = null; setBusy(false); }
    }
  }

  async function applyCandidate() {
    if (!candidate || disabled || operation.current || (!summary && !selectedIds.length)) return;
    const controller = new AbortController(); operation.current = controller; const started = ++epoch.current;
    const current = () => alive.current && epoch.current === started && operation.current === controller && !controller.signal.aborted
      && latest.current.fingerprint === fingerprint && latest.current.selectionKey === selectionKey && !latest.current.disabled
      && isStoryVisionSelectionCurrent(candidate.selection);
    const choices = { summary, dialogueIds: [...selectedIds] };
    setBusy(true); setApplying(true); setErrorKey(""); setStatusKey("");
    try {
      applyStoryImageAnalysis(input, candidate, choices);
      if (!current()) return;
      const applied = await onApply(candidate, choices, current);
      if (!current()) return;
      if (applied === false) throw new StoryImageAnalysisError("changed");
      setCandidate(null); setStatusKey("creatorMedia.imageAnalysis.applied");
    } catch (error) {
      if (current()) setErrorKey(error instanceof StoryImageAnalysisError ? error.message : "creatorMedia.imageAnalysis.failed");
    } finally {
      if (alive.current && operation.current === controller) { operation.current = null; setBusy(false); setApplying(false); }
    }
  }

  return <section data-testid="story-image-analysis" aria-labelledby={`${id}-title`}
    className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <h3 id={`${id}-title`} className="text-base font-bold">{t("creatorMedia.imageAnalysis.title")}</h3>
    <p className="text-sm leading-6 text-fg-2">{t("creatorMedia.imageAnalysis.description")}</p>
    <p className="text-sm leading-6">{selection ? routeLabel : t("creatorMedia.imageAnalysis.noRoute")}</p>
    <label className="flex min-h-11 items-start gap-2 py-2 text-sm leading-6">
      <input type="checkbox" className="mt-1 size-5 shrink-0" checked={consent} disabled={disabled || busy || !selection} onChange={(event) => setConsent(event.target.checked)} />
      <span>{t("creatorMedia.imageAnalysis.consent")}</span>
    </label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={disabled || busy || !selection || !consent} onClick={() => void analyze()}>{t("creatorMedia.imageAnalysis.analyze")}</button>
      {busy ? <button type="button" className={BUTTON} onClick={() => {
        epoch.current += 1; operation.current?.abort(); operation.current = null; setBusy(false); setStatusKey("creatorMedia.imageAnalysis.cancelled");
      }}>{t("creatorMedia.imageAnalysis.cancel")}</button> : null}
    </div>
    {busy ? <p role="status" className="text-sm">{t(applying ? "creatorMedia.imageAnalysis.applying" : "creatorMedia.imageAnalysis.working")}</p> : null}
    {errorKey ? <p role="alert" className="text-sm leading-6">{t(errorKey)}</p> : null}
    {statusKey ? <p role="status" className="text-sm leading-6">{t(statusKey)}</p> : null}
    {candidate ? <div className="min-w-0 space-y-3 rounded-xl border border-line bg-card p-3">
      <h4 className="text-sm font-bold">{t("creatorMedia.imageAnalysis.review")}</h4>
      <label className="flex min-h-11 items-start gap-2 py-2 text-sm leading-6">
        <input type="checkbox" className="mt-1 size-5 shrink-0" checked={summary} disabled={disabled || busy} onChange={(event) => setSummary(event.target.checked)} />
        <span><strong className="block">{t("creatorMedia.imageAnalysis.applySummary")}</strong>{candidate.result.summary}</span>
      </label>
      <ul className="space-y-2 text-sm leading-6">
        {candidate.result.characters.map((character) => <li key={character.id}><strong>{character.label}</strong> · {character.description}</li>)}
      </ul>
      <div className="space-y-2">
        {candidate.result.assignments.map((assignment) => {
          const line = input.cut.dialogues.find((entry) => entry.id === assignment.dialogueId);
          const character = candidate.result.characters.find((entry) => entry.id === assignment.characterId);
          if (!line || !character) return null;
          return <label key={line.id} className="flex min-h-11 items-start gap-2 py-2 text-sm leading-6">
            <input type="checkbox" className="mt-1 size-5 shrink-0" checked={selectedIds.includes(line.id)} disabled={disabled || busy}
              onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, line.id] : current.filter((value) => value !== line.id))} />
            <span><strong className="block">{t("creatorMedia.imageAnalysis.assign", { speaker: character.label })}</strong>{line.text}</span>
          </label>;
        })}
      </div>
      {candidate.result.limitations.length ? <ul className="space-y-1 text-sm leading-6 text-fg-2">{candidate.result.limitations.map((value, index) => <li key={`${index}-${value}`}>{value}</li>)}</ul> : null}
      <button type="button" className={BUTTON} disabled={disabled || busy || (!summary && !selectedIds.length)} onClick={() => void applyCandidate()}>{t("creatorMedia.imageAnalysis.apply")}</button>
    </div> : null}
  </section>;
}
