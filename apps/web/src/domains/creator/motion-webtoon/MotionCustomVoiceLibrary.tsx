import { useEffect, useRef, useState } from "react";
import { CUSTOM_VOICE_CONSENT_POLICY, CUSTOM_VOICE_MAX_SAMPLE_BYTES, type CustomVoice } from "@toonstudio/contracts/custom-voice";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { CustomVoiceConversionControl } from "./CustomVoiceConversionControl";
import type { CustomVoiceLibrary } from "./use-custom-voice-library";

const STATUS: Readonly<Record<CustomVoice["state"], readonly [string, string]>> = {
  creating: ["등록 결과 확인 중", "Registration pending"], ready: ["대사 생성에 사용 가능", "Ready for synthesis"],
  "verification-required": ["공급자의 목소리 확인 필요", "Provider verification required"],
  ambiguous: ["공급자 응답 미확인 · 자동 재등록 안 함", "Provider outcome unknown · no automatic retry"],
  "delete-pending": ["동의 철회됨 · 공급자 삭제 확인 대기", "Consent withdrawn · provider deletion pending"],
  deleted: ["공급자 삭제 완료", "Deleted by provider"],
};

export function MotionCustomVoiceLibrary({ library, signedIn, onRevoke }: { readonly library: CustomVoiceLibrary; readonly signedIn: boolean; readonly onRevoke: () => void }) {
  const t = useBilingual("motion-webtoon.custom-voice");
  const [name, setName] = useState(""); const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false); const [reading, setReading] = useState(false); const [fileError, setFileError] = useState(false);
  const mounted = useRef(true);
  const generation = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; generation.current += 1; };
  }, []);
  // 부모가 계정별 key로 마운트하므로 다른 계정으로 파일·동의 입력이 이어지지 않는다.
  const busy = reading || library.busy;
  const register = async () => {
    if (!file || !consent || !name.trim() || !library.configured || busy) return;
    const revision = ++generation.current; setReading(true); setFileError(false);
    try {
      if (file.size > CUSTOM_VOICE_MAX_SAMPLE_BYTES || file.size < 44 || !/\.wav$/iu.test(file.name)) throw new Error("sample");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (revision !== generation.current || !mounted.current) return;
      let binary = ""; for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      const ok = await library.create({ requestId: crypto.randomUUID(), name: name.trim(), sampleBase64: btoa(binary), consent: {
        policy: CUSTOM_VOICE_CONSENT_POLICY, ownVoice: true, allowSynthesis: true, allowProviderProcessing: true,
      } });
      if (ok && revision === generation.current && mounted.current) { setName(""); setFile(null); setConsent(false); }
    } catch { if (mounted.current) setFileError(true); }
    finally { if (mounted.current) setReading(false); }
  };
  return <details className="min-w-0 rounded-lg border border-line p-2 text-fg [word-break:keep-all]" data-testid="mw-custom-voices">
    <summary className="min-h-11 cursor-pointer px-1 py-3 text-sm font-semibold">{t("내 목소리 등록·삭제 (ElevenLabs)", "Register or delete my voice (ElevenLabs)")}</summary>
    <div className="min-w-0 space-y-3 p-1">
      <p className="text-xs text-fg-2">{t("본인 목소리의 PCM16 WAV 녹음(5~60초, 최대 6 MiB)을 등록해요. 녹음은 ElevenLabs로 전송되며, 등록과 대사 합성은 유료 공급자 요청입니다. ToonStudio 크레딧 차감은 연결되지 않았어요.", "Register a PCM16 WAV recording of your own voice (5–60 seconds, up to 6 MiB). Audio is sent to ElevenLabs. Registration and synthesis are paid provider requests; ToonStudio credit billing is not connected.")}</p>
      {!signedIn ? <p className="text-sm">{t("로그인한 계정에서만 등록할 수 있어요.", "Sign in to register your own voice.")}</p> : null}
      {signedIn && library.kind === "loading" ? <p role="status" className="text-sm">{t("내 음성 목록을 확인하고 있어요.", "Loading your voices.")}</p> : null}
      {signedIn && (library.kind === "error" || library.failedAction) ? <div role="alert" className="space-y-2 text-sm"><p>{t("요청 결과를 확인하지 못했어요. 목록을 다시 확인해 주세요. 미확인 등록은 자동으로 다시 보내지 않아요.", "The request outcome could not be confirmed. Reload your list; an uncertain registration is never automatically resubmitted.")}</p><button type="button" className="mw-btn min-h-11!" disabled={busy} onClick={library.reload}>{t("목록 다시 확인", "Reload voices")}</button></div> : null}
      {signedIn && library.kind === "ready" && !library.configured ? <p role="status" className="text-sm">{t("복제 음성 공급자가 현재 연결되지 않았어요. 기존 등록의 동의는 아래에서 철회할 수 있어요.", "The custom voice provider is currently unavailable. You can still withdraw consent for existing voices below.")}</p> : null}
      <label className="mw-field min-w-0 text-fg!"><span>{t("음성 이름", "Voice name")}</span><input className="min-h-11 min-w-0 w-full" value={name} maxLength={80} disabled={busy || !library.configured} onChange={(event) => setName(event.target.value)} /></label>
      <label className="mw-field min-w-0 text-fg!"><span>{t("내 목소리 WAV 녹음", "WAV recording of my voice")}</span><input type="file" accept=".wav,audio/wav,audio/x-wav" className="min-h-11 min-w-0 w-full max-w-full text-xs" disabled={busy || !library.configured} onChange={(event) => { setFile(event.target.files?.[0] ?? null); generation.current += 1; setFileError(false); }} /></label>
      <label className="flex min-h-11 min-w-0 items-start gap-2 text-sm"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={consent} disabled={busy || !library.configured} onChange={(event) => setConsent(event.target.checked)} /><span>{t("녹음은 제 실제 목소리이며, 이 목소리를 복제해 대사를 합성하고 ElevenLabs에서 처리·보관하는 것에 동의합니다. 언제든 아래에서 철회할 수 있습니다.", "This recording is my own voice. I consent to cloning it for speech synthesis and to ElevenLabs processing and storing it. I can withdraw consent below at any time.")}</span></label>
      {fileError ? <p role="alert" className="text-sm">{t("5~60초의 16비트 PCM WAV 파일(최대 6 MiB)을 선택해 주세요.", "Choose a 5–60 second, 16-bit PCM WAV file up to 6 MiB.")}</p> : null}
      <button type="button" className="mw-btn min-h-11!" disabled={!signedIn || !library.configured || !file || !name.trim() || !consent || busy} onClick={() => { void register(); }}>{busy ? t("요청 처리 중…", "Processing request…") : t("동의하고 내 목소리 등록 · 유료 요청", "Consent and register my voice · paid request")}</button>
      <p className="text-xs text-fg-2">{t("철회하면 새 대사 생성이 차단돼요. 공급자 삭제가 확인될 때까지 삭제 대기로 표시하며, 이미 만든 WAV·영상은 자동 삭제하지 않아요. 추가 본인 확인이 필요한 음성은 확인 전까지 사용할 수 없어요.", "Withdrawal blocks new synthesis. Deletion remains pending until confirmed by the provider. Existing WAV files and videos are not automatically deleted. Voices requiring additional provider verification cannot be used before verification.")}</p>
      <ul className="min-w-0 space-y-2">{library.voices.map((voice) => <li key={voice.id} className="min-w-0 space-y-2 rounded-lg border border-line p-2 text-sm">
        <p className="break-words font-semibold">{voice.name}</p><p>{t(...STATUS[voice.state])}</p>
        <div className="flex flex-wrap gap-2">
          {voice.state !== "deleted" && voice.state !== "ready" ? <button className="mw-btn min-h-11!" type="button" disabled={busy} onClick={() => { void library.refresh(voice.id); }}>{t("공급자 결과 확인", "Check provider result")}</button> : null}
          {voice.state !== "deleted" ? <button className="mw-btn min-h-11!" type="button" disabled={busy} onClick={() => { onRevoke(); void library.remove(voice.id); }}>{t(voice.state === "delete-pending" ? "삭제 확인 재시도" : "동의 철회하고 음성 삭제", voice.state === "delete-pending" ? "Retry deletion" : "Withdraw consent and delete voice")}</button> : null}
        </div>
        <CustomVoiceConversionControl voice={voice} disabled={busy || !signedIn || !library.configured} />
      </li>)}</ul>
    </div>
  </details>;
}
