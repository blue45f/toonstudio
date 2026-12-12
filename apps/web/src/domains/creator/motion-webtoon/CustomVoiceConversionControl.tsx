import "../localization/creator-media-i18n";
import { useCallback, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { CUSTOM_VOICE_MAX_SAMPLE_BYTES, inspectCustomVoiceWave, type CustomVoice } from "@toonstudio/contracts/custom-voice";
import { getAuthSessionRevision, getAuthUserId, listeners as authListeners } from "@/domains/auth/public/session/auth-session-state";
import { useT } from "@/shared/lib/i18n";
import { CreatorMediaLocaleBoundary } from "../localization/CreatorMediaLocaleBoundary";
import { customVoiceClient } from "./custom-voice-client";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50";
function subscribe(listener: () => void): () => void { authListeners.add(listener); return () => { authListeners.delete(listener); }; }
export function CustomVoiceConversionControl(props: { readonly voice: CustomVoice; readonly disabled: boolean }) {
  const authRevision = useSyncExternalStore(subscribe, getAuthSessionRevision, () => 0);
  const ownerId = getAuthUserId();
  if (!ownerId || props.voice.state !== "ready" || props.voice.revokedAtIso) return null;
  return <CreatorMediaLocaleBoundary><ConversionSession key={JSON.stringify([authRevision, ownerId, props.voice.id])} {...props} ownerId={ownerId} authRevision={authRevision} /></CreatorMediaLocaleBoundary>;
}

function ConversionSession({ voice, disabled, ownerId, authRevision }: {
  readonly voice: CustomVoice; readonly disabled: boolean; readonly ownerId: string; readonly authRevision: number;
}) {
  const t = useT(); const id = useId();
  const [transcript, setTranscript] = useState("");
  const [file, setFile] = useState<File | null>(null); const [consent, setConsent] = useState(false); const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState(""); const [statusKey, setStatusKey] = useState(""); const [url, setUrl] = useState<string | null>(null);
  const mounted = useRef(false); const operation = useRef<AbortController | null>(null); const epoch = useRef(0);
  const currentInput = useRef({ voice, disabled }); const resultUrl = useRef<string | null>(null); const requestKey = useRef<string | null>(null);
  const clear = useCallback(() => { if (resultUrl.current) URL.revokeObjectURL(resultUrl.current); resultUrl.current = null; }, []);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; epoch.current += 1; operation.current?.abort(); clear(); };
  }, [clear]);
  useLayoutEffect(() => {
    currentInput.current = { voice, disabled };
    if (disabled || voice.state !== "ready" || voice.revokedAtIso) {
      epoch.current += 1; operation.current?.abort(); operation.current = null; setBusy(false);
      // 다른 음성 행의 작업으로 잠시 잠겨도 완료한 다운로드는 유지한다.
      if (voice.state !== "ready" || voice.revokedAtIso) { clear(); setUrl(null); setTranscript(""); setStatusKey(""); }
    }
  }, [voice, disabled, clear]);

  async function convert() {
    if (!file || !consent || disabled || resultUrl.current || operation.current) return;
    const controller = new AbortController(); operation.current = controller; const started = ++epoch.current;
    const current = () => mounted.current && epoch.current === started && operation.current === controller && !controller.signal.aborted
      && getAuthSessionRevision() === authRevision && getAuthUserId() === ownerId && !currentInput.current.disabled
      && currentInput.current.voice.id === voice.id && currentInput.current.voice.state === "ready" && !currentInput.current.voice.revokedAtIso;
    setBusy(true); setErrorKey(""); setStatusKey(""); clear(); setUrl(null); let sent = false;
    try {
      if (file.size < 44 || file.size > CUSTOM_VOICE_MAX_SAMPLE_BYTES || !/\.wav$/iu.test(file.name)) throw new Error("source");
      const bytes = new Uint8Array(await file.arrayBuffer()); if (!current()) return;
      inspectCustomVoiceWave(bytes, { minSeconds: 1, maxSeconds: 60 });
      let binary = ""; for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      requestKey.current ??= `custom-voice-convert-${crypto.randomUUID()}`;
      sent = true;
      const output = await customVoiceClient.convert(voice.id, { expectedOwnerId: ownerId, audioBase64: btoa(binary),
        consent: { ownOrAuthorizedSource: true, allowVoiceConversion: true, allowProviderProcessing: true } }, requestKey.current, controller.signal);
      if (!current()) return;
      const nextUrl = URL.createObjectURL(output.blob); resultUrl.current = nextUrl; setUrl(nextUrl); setStatusKey("creatorMedia.voiceConversion.ready");
    } catch {
      if (current()) setErrorKey(sent ? "creatorMedia.voiceConversion.failed" : "creatorMedia.voiceConversion.invalidSource");
    } finally { if (mounted.current && operation.current === controller) { operation.current = null; setBusy(false); } }
  }
  return <section data-testid="custom-voice-conversion" aria-labelledby={`${id}-title`} className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]">
    <h4 id={`${id}-title`} className="text-sm font-bold">{t("creatorMedia.voiceConversion.title", { voice: voice.name })}</h4>
    <p className="text-sm leading-6 text-fg-2">{t("creatorMedia.voiceConversion.description")}</p>
    <label className="block min-w-0 space-y-1 text-sm"><span>{t("creatorMedia.voiceConversion.source")}</span>
      <input type="file" accept=".wav,audio/wav,audio/x-wav" disabled={disabled || busy} className="min-h-11 w-full min-w-0 max-w-full text-sm"
        onChange={(event) => { epoch.current += 1; operation.current?.abort(); operation.current = null; setBusy(false); setFile(event.target.files?.[0] ?? null); setTranscript(""); requestKey.current = null; clear(); setUrl(null); setConsent(false); setErrorKey(""); setStatusKey(""); }} />
    </label>
    <label className="flex min-h-11 items-start gap-2 py-2 text-sm leading-6">
      <input type="checkbox" className="mt-1 size-5 shrink-0" checked={consent} disabled={disabled || busy} onChange={(event) => {
        setConsent(event.currentTarget.checked);
        if (!event.currentTarget.checked && resultUrl.current) { clear(); setUrl(null); setStatusKey(""); setTranscript(""); }
      }} />
      <span>{t("creatorMedia.voiceConversion.consent")}</span>
    </label>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={disabled || busy || !file || !consent || url !== null} onClick={() => void convert()}>{t("creatorMedia.voiceConversion.convert")}</button>
      {busy ? <button type="button" className={BUTTON} onClick={() => {
        epoch.current += 1; operation.current?.abort(); operation.current = null; setBusy(false); setStatusKey("creatorMedia.voiceConversion.cancelled");
      }}>{t("creatorMedia.voiceConversion.cancel")}</button> : null}
    </div>
    {busy ? <p role="status" className="text-sm">{t("creatorMedia.voiceConversion.working")}</p> : null}
    {errorKey ? <p role="alert" className="text-sm leading-6">{t(errorKey)}</p> : null}
    {statusKey ? <p role="status" className="text-sm leading-6">{t(statusKey)}</p> : null}
    {url ? <div className="min-w-0 space-y-2">
      <audio controls src={url} aria-describedby={`${id}-transcript`} aria-label={t("creatorMedia.voiceConversion.preview")} className="w-full min-w-0 max-w-full">
        <track kind="captions" label={t("creatorMedia.voiceConversion.transcript")} default
          src={transcript.trim() ? "data:text/vtt;charset=utf-8," + encodeURIComponent("WEBVTT\n\n00:00:00.000 --> 00:01:00.000\n" +
            transcript.trim().replace(/\s+/gu, " ").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") + "\n") : undefined} />
      </audio>
      <label className="block text-sm">{t("creatorMedia.voiceConversion.transcript")}
        <textarea id={`${id}-transcript`} className="block min-h-11 w-full rounded border border-line bg-panel p-2 text-fg" maxLength={4000}
          value={transcript} onChange={(event) => setTranscript(event.currentTarget.value)} />
      </label>
      <a href={url} download="toonstudio-converted-voice-24000.wav" className={`${BUTTON} inline-flex items-center`}>{t("creatorMedia.voiceConversion.download")}</a>
    </div> : null}
  </section>;
}
