import { Suspense, useId, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { GENERATED_VIDEO_CC0_PROVENANCE, GENERATED_VIDEO_CC0_SOUNDS, GENERATED_VIDEO_VOICES, type GeneratedVideoLibraryRequest, type GeneratedVideoLibraryScope, type GeneratedVideoVoice } from "./generated-video-audio-library";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

const SavedMusic = lazyRetry(
  async () => ({ default: (await import("./GeneratedVideoSavedMusicPicker")).GeneratedVideoSavedMusicPicker }),
  "GeneratedVideoSavedMusicPicker",
);

export function GeneratedVideoAudioLibrary({ disabled, onAdd, scope }: {
  readonly disabled: boolean; readonly onAdd: (request: GeneratedVideoLibraryRequest) => void; readonly scope?: GeneratedVideoLibraryScope | null;
}) {
  const t = useBilingual("studio.generative.audioLibraryUi"); const id = useId();
  const [soundId, setSoundId] = useState<string>(GENERATED_VIDEO_CC0_SOUNDS[0].id);
  const [voice, setVoice] = useState<GeneratedVideoVoice>("Charon");
  const [text, setText] = useState(""); const [start, setStart] = useState("0");
  const [sourceStart, setSourceStart] = useState("0"); const [duration, setDuration] = useState("1");
  const [musicOpen, setMusicOpen] = useState(false);
  return <section data-testid="generated-video-audio-library" aria-label={t("효과음·음성 만들기", "Sound effects and dialogue")} className="min-w-0 space-y-3 rounded-2xl border border-line p-3">
    <h3 className="font-bold">{t("효과음·음성 만들기", "Sound effects and dialogue")}</h3>
    <label htmlFor={`${id}-start`} className="block min-w-0 max-w-64 space-y-1 text-sm text-fg-2"><span>{t("추가할 영상 위치 (초)", "Position in video (seconds)")}</span><input id={`${id}-start`} className={FIELD} type="number" min="0" max="240" step="0.01" value={start} disabled={disabled} onChange={(event) => setStart(event.target.value)} /></label>
    {scope && <details onToggle={(event) => setMusicOpen(event.currentTarget.open)} className="min-w-0 rounded-xl border border-line p-3"><summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold">{t("저장한 생성 음악·음원 가져오기", "Add saved generated music and tracks")}</summary>{musicOpen && <Suspense fallback={<p role="status">{t("음악 보관함을 여는 중…", "Opening music library…")}</p>}><SavedMusic key={scope.ownerId + ":" + scope.projectId} scope={scope} startSec={Number(start)} disabled={disabled} onAdd={onAdd} /></Suspense>}</details>}
    <fieldset disabled={disabled} className="min-w-0 space-y-3">
      <legend className="mb-2 text-sm font-semibold">{t("CC0 효과음", "CC0 sound effects")}</legend>
      <label htmlFor={`${id}-sound`} className="block space-y-1 text-sm text-fg-2"><span>{t("효과음 선택", "Choose a sound")}</span><select id={`${id}-sound`} className={FIELD} value={soundId} onChange={(event) => setSoundId(event.target.value)}>{GENERATED_VIDEO_CC0_SOUNDS.map((sound) => <option key={sound.id} value={sound.id}>{t(sound.titleKo, sound.titleEn)} · {sound.durationSec}s</option>)}</select></label>
      <div className="grid min-w-0 grid-cols-2 gap-2">
        <label htmlFor={`${id}-in`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("원본 시작 (초)", "Source start (seconds)")}</span><input id={`${id}-in`} className={FIELD} type="number" min="0" step="0.01" value={sourceStart} onChange={(event) => setSourceStart(event.target.value)} /></label>
        <label htmlFor={`${id}-duration`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("추가 길이 (초)", "Length to add (seconds)")}</span><input id={`${id}-duration`} className={FIELD} type="number" min="0.01" step="0.01" value={duration} onChange={(event) => setDuration(event.target.value)} /></label>
      </div>
      <button type="button" className={BUTTON} onClick={() => onAdd({ kind: "cc0", id: soundId, startSec: Number(start), sourceStartSec: Number(sourceStart), durationSec: Number(duration) })}>{t("효과음 추가", "Add sound")}</button>
    </fieldset>
    <p className="text-sm leading-6 text-fg-2">Ylmir · CC0 1.0. <a className="inline-flex min-h-11 items-center underline" href={GENERATED_VIDEO_CC0_PROVENANCE.sourceUrl} target="_blank" rel="noreferrer">{t("효과음 출처", "Sound source")}</a>{" · "}<a className="inline-flex min-h-11 items-center underline" href={GENERATED_VIDEO_CC0_PROVENANCE.licenseUrl} target="_blank" rel="noreferrer">{t("라이선스", "License")}</a></p>
    <fieldset disabled={disabled} className="min-w-0 space-y-3 border-t border-line pt-3">
      <legend className="mb-2 text-sm font-semibold">{t("대사 음성 생성", "Generate dialogue")}</legend>
      <label htmlFor={`${id}-voice`} className="block space-y-1 text-sm text-fg-2"><span>{t("음성 선택", "Choose a voice")}</span><select id={`${id}-voice`} className={FIELD} value={voice} onChange={(event) => { const next = GENERATED_VIDEO_VOICES.find((entry) => entry === event.target.value); if (next) setVoice(next); }}>{GENERATED_VIDEO_VOICES.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select></label>
      <label htmlFor={`${id}-text`} className="block space-y-1 text-sm text-fg-2"><span>{t("읽을 대사 (최대 1,500자)", "Dialogue (up to 1,500 characters)")}</span><textarea id={`${id}-text`} className={`${FIELD} min-h-24`} maxLength={1500} value={text} onChange={(event) => setText(event.target.value)} /></label>
      <p className="text-sm leading-6 text-fg-2">{t("생성을 누르면 연결된 Gemini 음성 API에 대사가 전송되며 사용료가 발생할 수 있어요. 생성한 파일의 전체 길이를 추가합니다. 영상보다 길면 오디오 구간을 직접 줄여 주세요.", "Generating sends your dialogue to the configured Gemini voice API and may incur charges. The complete generated audio is added. If it is longer than the video, adjust its range.")}</p>
      <button type="button" className={BUTTON} disabled={disabled || !text.trim()} onClick={() => onAdd({ kind: "voice", voice, text, startSec: Number(start) })}>{t("음성 생성 후 추가", "Generate and add voice")}</button>
    </fieldset>
  </section>;
}
