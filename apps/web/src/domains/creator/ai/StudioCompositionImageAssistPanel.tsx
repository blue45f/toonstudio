import { useEffect, useId, useRef, useState } from "react";
import { useI18n } from "@/shared/lib/i18n";
import { useRevealOnChange } from "./assist/use-reveal-on-change";
import { StudioCompositionGenerationBriefPanel } from "./StudioCompositionGenerationBriefPanel";
import type { CompositionGenerationRequest, CompositionGenerationSnapshot } from "./studio-composition-generation-brief";
import type { StudioMannequinCaptureResult } from "../scene-3d/studio-mannequin-scene";
import type { StudioMannequinReferenceBundle } from "../scene-3d/perspective/studio-mannequin-reference-bundle";
import { isStudioAiConfigured, loadEffectiveStudioAiSettings } from "./studio-ai-settings";
import { useStudioServerFreeImageStatus } from "../workspace/server-ai-client";
import { runStudioCompositionReferenceGeneration, STUDIO_COMPOSITION_GENERATION_TIMEOUT_MS, type StudioCompositionReferenceKind } from "./studio-composition-reference-generation";
import { generateStudioCompositionReferenceImage, measureStudioCompositionImage, studioCompositionReferenceProviderReady } from "./studio-composition-reference-runtime";
import { STUDIO_COMPOSITION_REFERENCE_COPY } from "./studio-composition-reference-i18n";


export interface StudioCompositionImageAssistPanelProps {
  readonly snapshot: CompositionGenerationSnapshot | null;
  readonly contextKey: string;
  readonly captureReference: (signal: AbortSignal) => Promise<StudioMannequinCaptureResult>;
  readonly captureOpenPoseReference?: (signal: AbortSignal) => Promise<StudioMannequinCaptureResult>;
  readonly captureHandReferences?: (kind: StudioCompositionReferenceKind, signal: AbortSignal) => Promise<StudioMannequinReferenceBundle>;
  readonly onInsert: (result: StudioMannequinCaptureResult) => Promise<boolean | void> | boolean | void;
  readonly onInsertCaptureFallback: () => void;
  readonly onBusyChange: (busy: boolean) => void;
  readonly onInserted?: () => Promise<boolean> | boolean;
  readonly captureFallbackMode?: "canvas" | "download";
  readonly disabled?: boolean;
}

function readImageSettings() {
  try { return loadEffectiveStudioAiSettings(globalThis.sessionStorage, globalThis.localStorage).settings; }
  catch { return loadEffectiveStudioAiSettings(null).settings; }
}

export function StudioCompositionImageAssistPanel(props: StudioCompositionImageAssistPanelProps) {
  const locale = useI18n((state) => state.lang.startsWith("ko") ? "ko" : "en");
  const copy = STUDIO_COMPOSITION_REFERENCE_COPY[locale];
  const [settings] = useState(readImageSettings);
  const freeImage = useStudioServerFreeImageStatus();
  const provider = { settings, freeImage };
  const ready = studioCompositionReferenceProviderReady(provider);
  const [busy, setBusy] = useState(false);
  const generationControlsRef = useRevealOnChange<HTMLDivElement>(busy);
  const [referenceKind, setReferenceKind] = useState<StudioCompositionReferenceKind>("composition");
  const [includeHands, setIncludeHands] = useState(false);
  const handsReady = Boolean(props.captureHandReferences) && studioCompositionReferenceProviderReady(provider, 2);
  const generationReady = ready && (!includeHands || handsReady);
  const referenceChoiceId = useId();
  const selectedKind = props.captureOpenPoseReference ? referenceKind : "composition";
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const activeRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const contextRef = useRef(props.contextKey);
  contextRef.current = props.contextKey;
  const busyCallbackRef = useRef(props.onBusyChange);
  busyCallbackRef.current = props.onBusyChange;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; activeRef.current?.abort(); busyCallbackRef.current(false); };
  }, []);
  useEffect(() => () => { activeRef.current?.abort(); }, [props.contextKey]);

  async function generate(request: CompositionGenerationRequest) {
    if (activeRef.current || props.disabled || !generationReady || !props.snapshot) return;
    const controller = new AbortController();
    const context = props.contextKey;
    activeRef.current = controller;
    let timedOut = false;
    const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, STUDIO_COMPOSITION_GENERATION_TIMEOUT_MS);
    setBusy(true);
    busyCallbackRef.current(true);
    setNotice(null);
    try {
      const outcome = await runStudioCompositionReferenceGeneration({
        request, signal: controller.signal, referenceKind: selectedKind,
        capture: selectedKind === "openpose" && props.captureOpenPoseReference ? props.captureOpenPoseReference : props.captureReference,
        captureBundle: includeHands && props.captureHandReferences ? (signal) => props.captureHandReferences?.(selectedKind, signal) ?? Promise.reject(new Error("Hand reference capture is not available")) : undefined,
        generate: (reference, prompt, signal, additional) => additional
          ? generateStudioCompositionReferenceImage(provider, reference, prompt, signal, additional)
          : generateStudioCompositionReferenceImage(provider, reference, prompt, signal),
        measure: measureStudioCompositionImage,
        isCurrent: () => mountedRef.current && contextRef.current === context,
        onInsert: props.onInsert,
      });
      if (!mountedRef.current) return;
      if (outcome.ok) {
        let persisted = true;
        try { persisted = (await props.onInserted?.()) !== false; } catch { persisted = false; }
        if (mountedRef.current) setNotice({ text: !persisted ? copy.persist : props.captureFallbackMode === "download" ? copy.downloaded : copy.inserted, error: !persisted });
      } else {
        const changed = contextRef.current !== context;
        const text = changed ? copy.document : timedOut ? copy.timeout : outcome.reason === "cancelled" ? copy.cancelled : copy[outcome.reason];
        setNotice({ text, error: outcome.reason !== "cancelled" || changed || timedOut });
      }
    } finally {
      clearTimeout(timeout);
      if (activeRef.current === controller) {
        activeRef.current = null;
        busyCallbackRef.current(false);
        if (mountedRef.current) setBusy(false);
      }
    }
  }

  return (
    <div className="min-w-0 space-y-2 [word-break:keep-all]" data-testid="composition-image-assist">
      <p className="text-xs leading-5 text-fg-2">{ready ? isStudioAiConfigured(settings) ? copy.byok : copy.free : copy.configure}</p>
      {!ready ? <a href="/settings/ai" className="inline-flex min-h-11 items-center text-xs font-semibold text-accent underline">{copy.settings}</a> : null}
      <fieldset disabled={busy || props.disabled} className="m-0 min-w-0 border-0 p-0 disabled:opacity-70" aria-busy={busy}>
        {props.captureOpenPoseReference ? (
          <div role="radiogroup" aria-label={copy.referenceKind} className="mb-3 space-y-1">
            <p className="text-xs font-semibold text-fg">{copy.referenceKind}</p>
            {(["composition", "openpose"] as const).map((kind) => (
              <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line px-3 text-xs text-fg">
                <input type="radio" name={referenceChoiceId} value={kind} checked={selectedKind === kind} onChange={() => setReferenceKind(kind)} />
                {kind === "openpose" ? copy.openPoseKind : copy.compositionKind}
              </label>
            ))}
            {selectedKind === "openpose" ? <p className="text-xs leading-5 text-fg-2">{copy.openPoseHint}</p> : null}
          </div>
        ) : null}
        {props.captureHandReferences ? (
          <div className="mb-3 space-y-1" data-studio-mannequin-hand-reference="true">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line px-3 text-xs text-fg">
              <input type="checkbox" checked={includeHands} disabled={!handsReady && !includeHands} onChange={(event) => setIncludeHands(event.currentTarget.checked)} />
              {copy.handReference}
            </label>
            <p className="text-xs leading-5 text-fg-2">{handsReady ? copy.handReferenceHint : copy.handReferenceUnavailable}</p>
          </div>
        ) : null}
        <StudioCompositionGenerationBriefPanel
          snapshot={props.snapshot} onInsertCaptureFallback={props.onInsertCaptureFallback}
          captureFallbackMode={props.captureFallbackMode} locale={locale}
          onRequestGeneration={generationReady ? (request) => { void generate(request); } : undefined}
        />
      </fieldset>
      {busy ? (
        <div ref={generationControlsRef} className="space-y-2">
          <p role="status" className="text-xs leading-5 text-fg-2">{copy.busy}</p>
          <button type="button" onClick={() => activeRef.current?.abort()} className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-xs font-semibold text-fg">{copy.cancel}</button>
        </div>
      ) : null}
      {notice ? <p role={notice.error ? "alert" : "status"} className={`text-xs leading-5 ${notice.error ? "text-danger" : "text-fg-2"}`}>{notice.text}</p> : null}
    </div>
  );
}
