import { useEffect, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { getLang } from "@/shared/lib/i18n-core";
import { MOTION_CLOUD_VOICES, isMotionCloudVoice, motionCloudVoiceFor, type MotionDialogueIssue } from "./motion-dialogue-cloud-model";
import type { MotionEpisode } from "./motion-webtoon-model";
import type { MotionCloudDialogueController } from "./use-motion-cloud-dialogue";
import { buildCaptionTrack, serializeCaptionsVtt } from "./motion-webtoon-captions";
import { MotionDialogueRecoveryNotice } from "./MotionDialogueRecoveryNotice";
import { MotionCustomVoiceLibrary } from "./MotionCustomVoiceLibrary";

const ERRORS: Readonly<Record<MotionDialogueIssue, readonly [string, string]>> = {
  "no-dialogue": ["읽을 대사가 없어요.", "There is no dialogue to synthesize."],
  duration: ["클라우드 대사는 회차 길이 60초 이하에서 만들 수 있어요.", "Cloud dialogue supports episodes up to 60 seconds."],
  clips: ["대사는 한 번에 48개까지 만들 수 있어요.", "Generate up to 48 dialogue clips at a time."],
  text: ["각 대사는 1,500자 이하로 줄여 주세요.", "Keep each dialogue clip within 1,500 characters."],
  timing: ["컷을 벗어나거나 비어 있는 대사 타이밍을 고쳐 주세요.", "Fix dialogue timing that is empty or outside its panel."],
  "generated-timing": ["생성된 음성이 배정 구간보다 길어요. 대사 시작 시각이나 컷 길이를 조정한 뒤 다시 시도해 주세요. 완료된 대사는 이 세션에서 재사용해요.", "The generated voice is longer than its assigned interval. Adjust the dialogue start or panel duration, then retry. Completed dialogue is reused in this session."],
  character: ["모든 대사에 등록된 화자를 연결해 주세요.", "Assign a registered speaker to every dialogue line."],
  "custom-voice": ["선택한 복제 음성의 계정 소유권·동의·공급자 확인 상태를 확인해 주세요. 기존 WAV는 보관하지만 새 합성은 중단해요.", "Check the selected custom voice's ownership, consent and provider verification. Existing WAV files are retained; new synthesis is blocked."],
  storage: ["저장된 음성을 확인하지 못해 중복 과금을 막고 생성을 멈췄어요. 기기 저장을 다시 확인해 주세요.", "Saved audio could not be checked. Generation is blocked to prevent duplicate charges. Retry device storage."],
  generation: ["음성을 완성하지 못했어요. 선택한 공급자 연결·로그인·요청 한도를 확인한 뒤 다시 시도해 주세요. 완료된 대사는 이 세션에서 재사용해요.", "Could not finish the voice. Check the selected provider, sign-in and request limits, then retry. Completed clips are reused in this session."],
  cancelled: ["음성 생성을 취소했어요. 완료된 대사는 이 세션에서 재시도에 재사용해요.", "Voice generation was cancelled. Completed clips can be reused when retrying in this session."],
};

export function MotionCloudDialogueControls({ episode, controller: c, disabled }: {
  readonly episode: MotionEpisode; readonly controller: MotionCloudDialogueController; readonly disabled: boolean;
}) {
  const t = useBilingual("motion-webtoon.cloud-dialogue");
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [captionsUrl, setCaptionsUrl] = useState<string | null>(null);
  const blob = c.result?.blob ?? null;
  const lang = getLang().toLowerCase().startsWith("en") ? "en" : "ko";
  const captions = serializeCaptionsVtt(buildCaptionTrack(episode), lang);
  useEffect(() => {
    if (!blob) { setAudioUrl(null); return; }
    const url = URL.createObjectURL(blob);
    setAudioUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  useEffect(() => {
    if (!blob) { setCaptionsUrl(null); return; }
    const url = URL.createObjectURL(new Blob([captions], { type: "text/vtt" }));
    setCaptionsUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blob, captions]);
  const busy = c.kind === "generating" || c.saving || c.customVoices.busy;
  const issue = c.validationIssue ?? c.issue;
  const speakers = episode.characters.filter((character) => episode.cuts.some((cut) => cut.dialogues.some((line) => line.characterId === character.id && line.text.trim())));
  return <fieldset className="my-3 min-w-0 space-y-3 rounded-lg border border-line p-3 [word-break:keep-all]" data-testid="mw-cloud-dialogue">
    <legend className="px-1 text-sm font-semibold">{t("영상에 넣을 실제 대사 음성", "Recorded dialogue for export")}</legend>
    <p className="text-xs text-fg-2">{t("Gemini 기본 음색 · ElevenLabs 등록 음성 · 60초 이하 · 최대 48대사 · 대사당 1,500자. 아래 생성 버튼을 누르면 유료 공급자 요청이 실행돼요. ToonStudio 크레딧 차감은 연결되지 않았어요. 브라우저 미리 듣기와 음색이 다를 수 있어요.", "Gemini preset voices · ElevenLabs custom voices · up to 60 seconds · 48 clips · 1,500 characters per clip. The generation button sends a paid provider request. ToonStudio credit billing is not connected. Voices may differ from browser speech previews.")}</p>
    {!c.signedIn ? <p className="text-sm text-fg-2">{t("로그인하면 계정별 음성을 생성하고 이 기기에 보관할 수 있어요.", "Sign in to generate account-scoped voices and save them on this device.")}</p> : null}
    <div className="grid min-w-0 gap-2 sm:grid-cols-2">
      {speakers.map((character) => <label key={character.id} className="mw-field min-w-0 text-fg!">
        <span className="break-words">{lang === "en" ? character.nameEn || character.nameKo : character.nameKo || character.nameEn}</span>
        <select aria-label={t(`${character.nameKo || character.nameEn} 대사 음색`, `${character.nameEn || character.nameKo} dialogue voice`)}
          className="min-h-11 min-w-0 w-full" value={motionCloudVoiceFor(character, c.voices)} disabled={disabled || !c.preferencesLoaded}
          onChange={(event) => { if (isMotionCloudVoice(event.target.value)) c.changeVoice(character.id, event.target.value); }}>
          {MOTION_CLOUD_VOICES.map((voice) => <option key={voice} value={voice}>Gemini · {voice}</option>)}
          {c.customVoices.voices.filter((voice) => voice.state === "ready" && !voice.revokedAtIso).map((voice) => <option key={voice.id} value={`custom:${voice.id}`}>ElevenLabs · {voice.name}</option>)}
          {motionCloudVoiceFor(character, c.voices).startsWith("custom:") && !c.customVoices.voices.some((voice) => `custom:${voice.id}` === motionCloudVoiceFor(character, c.voices) && voice.state === "ready" && !voice.revokedAtIso)
            ? <option value={motionCloudVoiceFor(character, c.voices)}>{t("선택한 등록 음성 · 확인 필요", "Selected custom voice · unavailable")}</option> : null}
        </select>
      </label>)}
    </div>
    <MotionCustomVoiceLibrary key={c.customVoiceOwnerKey} library={c.customVoices} signedIn={c.signedIn} onRevoke={c.cancel} />
    {c.preferencesIssue || c.issue === "storage" ? <div role="alert" className="space-y-2 text-sm text-fg-2">
      <p>{t(...ERRORS.storage)}</p>
      <button className="mw-btn min-h-11!" type="button" onClick={c.reload} disabled={disabled || busy || Boolean(c.result && !c.saved)}>{t("기기 저장 다시 확인", "Retry device storage")}</button>
    </div> : null}
    {issue && issue !== "storage" ? <p role={issue === "no-dialogue" ? "status" : "alert"} className="text-sm text-fg-2">{t(...ERRORS[issue])}</p> : null}
    {c.signedIn && c.kind === "loading" && !c.validationIssue && !c.preferencesIssue ? <p role="status" className="text-sm">{t("저장된 대사 음성 확인 중…", "Checking saved dialogue audio…")}</p> : null}
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" data-testid="mw-cloud-dialogue-generate" className="mw-btn min-h-11!" disabled={disabled || !c.signedIn || !c.preferencesLoaded || !c.fingerprint || c.issue === "storage" || Boolean(c.validationIssue) || Boolean(c.result) || busy || c.recoveryBlocked}
        onClick={() => { void c.generate(); }}>{busy ? t(`대사 생성 ${Math.round((c.progress ?? 0) * 100)}%`, `Generating dialogue ${Math.round((c.progress ?? 0) * 100)}%`) : t(`클라우드 음성 ${c.clipCount}개 생성 · 유료 공급자 요청`, `Generate ${c.clipCount} cloud voices · paid provider request`)}</button>
      {c.kind === "generating" ? <button type="button" className="mw-btn min-h-11!" onClick={c.cancel}>{t("생성 취소", "Cancel generation")}</button> : null}
    </div>
    {c.recoveryFull ? <p role="alert" className="text-sm text-fg-2">{t("현재 탭의 음성 복구 공간이 가득 찼어요. 앞서 저장하지 못한 음성을 보관한 뒤 다시 생성해 주세요.", "This tab's voice recovery capacity is full. Preserve earlier unsaved voices before generating again.")}</p> : null}
    {c.recovery ? <MotionDialogueRecoveryNotice key={c.key} result={c.recovery} saving={c.recoverySaving} onRetry={c.retryRecoverySave} onDismiss={c.dismissRecovery} /> : null}
    {c.result ? <div className="space-y-2" role="status">
      <p className="text-sm">{c.saved ? t("대사 WAV를 이 기기에 저장했어요. 같은 입력은 다시 과금하지 않고 복원해요.", "Dialogue WAV is saved on this device. Matching input restores it without another synthesis charge.") : t("음성은 생성됐지만 기기에 저장하지 못했어요. 현재 탭에만 보관 중이니 닫거나 새로고침하기 전에 WAV를 다운로드하거나 저장을 재시도해 주세요.", "Voice was generated but device storage failed. It is kept only in this tab; download the WAV or retry saving before closing or reloading.")}</p>
      {c.result.overrunClipIds.length > 0 ? <p role="alert" className="text-sm font-semibold">{t(`${c.result.overrunClipIds.length}개 대사가 배정 구간보다 길어 잘렸어요. 아래 음성을 듣고 문장을 줄이거나 컷 길이를 늘린 뒤 다시 생성해 주세요.`, `${c.result.overrunClipIds.length} clips exceeded their allotted time and were trimmed. Listen below, then shorten the lines or extend their panels before regenerating.`)}</p> : null}
      {audioUrl ? <><audio controls src={audioUrl} className="max-w-full" aria-label={t("생성된 대사 음성 확인", "Preview generated dialogue")}>
        <track kind="captions" src={captionsUrl ?? undefined} srcLang={lang} label={t("대사 자막", "Dialogue captions")} default />
      </audio>
        <a className="mw-btn inline-flex min-h-11! items-center" href={audioUrl} download="toonstudio-dialogue.wav">{t("대사 원본 WAV 다운로드", "Download dialogue WAV")}</a></> : null}
      {!c.saved ? <button type="button" className="mw-btn min-h-11!" disabled={Boolean(c.saving)} onClick={() => { void c.retrySave(); }}>{t("음성 저장 재시도 · 생성 없음", "Retry saving · no synthesis")}</button> : null}
    </div> : <p className="text-xs text-fg-2">{t("대사를 생성하지 않으면 오디오 내보내기에 음악과 효과음만 포함돼요.", "Without generated dialogue, audio export contains only music and sound effects.")}</p>}
  </fieldset>;
}
