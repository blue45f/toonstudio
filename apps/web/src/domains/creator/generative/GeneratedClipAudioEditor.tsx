import { useEffect, useId, useRef, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { GENERATED_VIDEO_AUDIO_LIMITS, type GeneratedVideoAudioTrack } from "./generated-video-audio";
import { generatedVideoCaptionsVtt, type GeneratedVideoCaption } from "./generated-video-captions";

const BUTTON = "min-h-11 min-w-11 rounded-xl border border-line bg-card px-3 py-2 text-sm font-semibold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50";
const FIELD = "min-h-11 min-w-0 w-full rounded-xl border border-line bg-card px-3 py-2 text-sm text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function GeneratedClipAudioEditor({ tracks, captions, busy, includeAudio, canPreview, preview, validationMessage, onImport, onChange, onToggleAudio, onPreview }: {
  readonly tracks: readonly GeneratedVideoAudioTrack[]; readonly busy: boolean; readonly includeAudio: boolean;
  readonly captions: readonly GeneratedVideoCaption[];
  readonly canPreview: boolean; readonly preview: Blob | null; readonly validationMessage: string;
  readonly onImport: (files: readonly File[]) => void; readonly onChange: (tracks: readonly GeneratedVideoAudioTrack[]) => void;
  readonly onToggleAudio: () => void; readonly onPreview: () => void;
}) {
  const t = useT(); const bt = useBilingual("GeneratedClipAudioEditor"); const input = useRef<HTMLInputElement>(null);
  return <section data-testid="generated-video-audio" aria-label={t("studio.videoEdit.audioTitle", "대사·효과음 배치")} className="min-w-0 space-y-3 rounded-2xl border border-line p-3">
    <h3 className="font-bold">{t("studio.videoEdit.audioTitle", "대사·효과음 배치")}</h3>
    <p className="text-sm leading-6 text-fg-2">{bt("WAV·MP3, 라이브러리 효과음, 생성한 대사를 합해 최대 4개 배치합니다. 파일당 3분·24MiB이며, 출력 범위를 벗어난 구간은 직접 줄여 주세요. 원본 영상의 소리는 위의 원본 소리 설정에서 켤 수 있어요.", "Place up to four WAV/MP3 files, library effects, and generated dialogue tracks in total. Each file may be up to three minutes and 24 MiB. Trim tracks that extend beyond the output. Enable the video's original audio in the source-audio settings above.")}</p>
    <p className="text-sm leading-6 text-fg-2">{bt("‘첨부 오디오 포함’을 켜면 배치한 대사·효과음을 영상에 넣습니다. WebM은 Opus, MP4는 AAC 오디오로 출력합니다. 브라우저가 AAC 인코딩을 지원하지 않으면 MP4 변환기에서 연결한 ToonBridge를 선택할 수 있어요.", "Enable attached audio to include your dialogue and sound effects. WebM uses Opus; MP4 uses AAC. If your browser cannot encode AAC, choose your connected ToonBridge in the MP4 converter selector.")}</p>
    <input ref={input} type="file" hidden accept="audio/wav,audio/x-wav,audio/mpeg,.wav,.mp3" multiple aria-label={t("studio.videoEdit.audioFiles", "대사·효과음 파일")} onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; onImport(files); }} />
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={busy || tracks.length >= GENERATED_VIDEO_AUDIO_LIMITS.maxTracks} onClick={() => input.current?.click()}>{t("studio.videoEdit.importAudio", "WAV·MP3 가져오기")}</button>
      <button type="button" className={BUTTON} disabled={busy} aria-pressed={includeAudio} onClick={onToggleAudio}>{t("studio.videoEdit.includeAudio", "첨부 오디오 포함")}: {includeAudio ? t("studio.videoEdit.on", "켬") : t("studio.videoEdit.off", "끔")}</button>
      <button type="button" className={BUTTON} disabled={busy || !canPreview} onClick={onPreview}>{t("studio.videoEdit.previewMix", "혼합 오디오 미리듣기")}</button>
    </div>
    {validationMessage && <p className="rounded-xl border border-line bg-card p-3 text-sm text-fg" data-testid="generated-audio-validation">{validationMessage}</p>}
    {preview && <GeneratedAudioPreview blob={preview} captions={captions} />}
    <ol className="min-w-0 space-y-3">{tracks.map((track, index) => <AudioRow key={`${track.id}:${track.timelineStartSec}:${track.sourceStartSec}:${track.sourceEndSec}:${track.volume}`} track={track} index={index} busy={busy} onApply={(next) => onChange(tracks.map((entry) => entry.id === track.id ? next : entry))} onRemove={() => onChange(tracks.filter((entry) => entry.id !== track.id))} />)}</ol>
  </section>;
}

function GeneratedAudioPreview({ blob, captions }: { readonly blob: Blob; readonly captions: readonly GeneratedVideoCaption[] }) {
  const t = useT(); const [url, setUrl] = useState(""); const [captionUrl, setCaptionUrl] = useState<string | undefined>();
  useEffect(() => {
    const next = URL.createObjectURL(blob); const vtt = captions.length ? URL.createObjectURL(new Blob([generatedVideoCaptionsVtt(captions)], { type: "text/vtt" })) : undefined;
    setUrl(next); setCaptionUrl(vtt); return () => { URL.revokeObjectURL(next); if (vtt) URL.revokeObjectURL(vtt); };
  }, [blob, captions]);
  return <div className="min-w-0 space-y-2"><p className="text-sm text-fg-2">{t("studio.videoEdit.mixPreviewNotice", "현재 배치와 음량으로 혼합한 실제 PCM입니다. 오디오 포함을 켜면 같은 혼합 결과가 영상에 들어갑니다.")}</p>{url && <audio controls src={url} className="min-h-11 w-full" aria-label={t("studio.videoEdit.mixedAudio", "혼합한 오디오 재생")}><track kind="captions" label={t("studio.videoEdit.timedCaptions", "전체 시간 자막")} src={captionUrl} /></audio>}{url && <a href={url} download="toonstudio-audio-mix.wav" className={`${BUTTON} inline-flex items-center`}>{t("studio.videoEdit.downloadMix", "혼합 WAV 다운로드")}</a>}</div>;
}

function AudioRow({ track, index, busy, onApply, onRemove }: { readonly track: GeneratedVideoAudioTrack; readonly index: number; readonly busy: boolean; readonly onApply: (track: GeneratedVideoAudioTrack) => void; readonly onRemove: () => void }) {
  const t = useT(); const id = useId();
  const [at, setAt] = useState(String(track.timelineStartSec)); const [start, setStart] = useState(String(track.sourceStartSec)); const [end, setEnd] = useState(String(track.sourceEndSec)); const [volume, setVolume] = useState(String(track.volume));
  const [url, setUrl] = useState("");
  useEffect(() => { const next = URL.createObjectURL(track.blob); setUrl(next); return () => URL.revokeObjectURL(next); }, [track.blob]);
  return <li data-testid="generated-audio-track" className="min-w-0 space-y-2 rounded-xl border border-line p-3">
    <h4 className="break-words text-sm font-semibold">{index + 1}. {track.name}</h4>
    <p className="text-xs text-fg-2">{t("studio.videoEdit.audioApplied", "적용된 배치")}: {track.timelineStartSec.toFixed(2)}s · {track.sourceStartSec.toFixed(2)}–{track.sourceEndSec.toFixed(2)}s · {track.volume}×</p>
    <div className="grid min-w-0 grid-cols-2 gap-2">
      <label htmlFor={`${id}-at`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("studio.videoEdit.audioAt", "영상 시작 위치 (초)")}</span><input id={`${id}-at`} className={FIELD} type="number" min="0" step="0.01" disabled={busy} value={at} onChange={(event) => setAt(event.target.value)} /></label>
      <label htmlFor={`${id}-volume`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("studio.videoEdit.audioVolume", "음량 (배)")}</span><input id={`${id}-volume`} className={FIELD} type="number" min="0" max="2" step="0.1" disabled={busy} value={volume} onChange={(event) => setVolume(event.target.value)} /></label>
      <label htmlFor={`${id}-start`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("studio.videoEdit.audioStart", "오디오 원본 시작 (초)")}</span><input id={`${id}-start`} className={FIELD} type="number" min="0" step="0.01" disabled={busy} value={start} onChange={(event) => setStart(event.target.value)} /></label>
      <label htmlFor={`${id}-end`} className="min-w-0 space-y-1 text-sm text-fg-2"><span>{t("studio.videoEdit.audioEnd", "오디오 원본 끝 (초)")}</span><input id={`${id}-end`} className={FIELD} type="number" min="0" step="0.01" disabled={busy} value={end} onChange={(event) => setEnd(event.target.value)} /></label>
    </div>
    <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} disabled={busy} onClick={() => onApply({ ...track, timelineStartSec: Number(at), sourceStartSec: Number(start), sourceEndSec: Number(end), volume: Number(volume) })}>{t("studio.videoEdit.applyAudio", "배치·음량 적용")}</button><button type="button" className={BUTTON} disabled={busy} onClick={onRemove}>{t("studio.videoEdit.removeAudio", "오디오 제거")}</button>{url && <a href={url} download={track.name} className={`${BUTTON} inline-flex items-center`}>{t("studio.videoEdit.downloadAudioSource", "오디오 원본 다운로드")}</a>}</div>
  </li>;
}
