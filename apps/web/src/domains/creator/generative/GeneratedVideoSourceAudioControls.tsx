import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import type { EditableGeneratedClip } from "./generated-video-edit";

const t = (ko: string, en: string) => translateBilingualPair("studio.generative.sourceAudio", ko, en);
const BUTTON = "min-h-11 min-w-11 rounded-full border border-border bg-card px-3 py-2 text-sm font-semibold text-foreground disabled:opacity-50";

export interface GeneratedVideoSourceAudioControlsProps {
  readonly clips: readonly EditableGeneratedClip[];
  readonly enabled: boolean;
  readonly volumes?: Readonly<Record<string, number>>;
  readonly busy: boolean;
  readonly disabled?: boolean;
  readonly error?: string | null;
  readonly decodedSourceCount?: number;
  readonly onEnabledChange: (enabled: boolean) => void;
  readonly onVolumeChange: (clipId: string, volume: number) => void;
  readonly onRead: () => void;
}

/** 캐시·취소·저장은 부모가 소유한다. 이 패널은 실제 원본 해독의 상태와 선택을 표시한다. */
export function GeneratedVideoSourceAudioControls({ clips, enabled, volumes, busy, disabled = false, error, decodedSourceCount = 0, onEnabledChange, onVolumeChange, onRead }: GeneratedVideoSourceAudioControlsProps) {
  const blocked = busy || disabled || clips.length === 0;
  return <section className="min-w-0 space-y-3 rounded-3xl border border-border bg-card p-3 text-foreground [word-break:keep-all]" aria-label={t("원본 영상 소리", "Source video audio")} aria-busy={busy}>
    <h4 className="text-sm font-semibold">{t("원본 영상 소리", "Source video audio")}</h4>
    <p className="text-sm leading-6">{t("원본 MP4·WebM에서 실제 소리를 읽어요. 영상의 자르기·속도·역재생·페이드·교차 전환을 소리에도 적용하고, 별도 대사·효과음과 함께 혼합해요. 속도를 바꾸면 음높이도 바뀝니다.", "Read actual audio from MP4/WebM originals. Trimming, speed, reverse, fades and crossfades also apply to the audio, which is mixed with attached dialogue and effects. Changing speed also changes pitch.")}</p>
    <p className="text-sm leading-6">{t("단일 오디오 트랙이 연속된 MP4와 Opus WebM을 지원해요. 읽을 수 없는 원본을 자동으로 무음으로 바꾸지 않아요. 소리가 없는 구간은 원본 음량을 0으로 지정해 제외할 수 있어요.", "Supports MP4 and Opus WebM with one continuous audio track. Unreadable originals are not silently muted. Set a clip's source volume to zero to exclude it.")}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BUTTON} disabled={blocked} aria-pressed={enabled} onClick={() => onEnabledChange(!enabled)}>{enabled ? t("원본 소리 포함: 켬", "Source audio: on") : t("원본 소리 포함: 끔", "Source audio: off")}</button>
      <button type="button" className={BUTTON} disabled={blocked} onClick={onRead}>{busy ? t("원본 소리 읽는 중", "Reading source audio") : t("원본 소리 읽기·다시 읽기", "Read or retry source audio")}</button>
    </div>
    <p role="status" className="text-sm leading-6">{busy ? t("실제 오디오를 해독하고 있어요. 취소해도 원본 파일은 유지돼요.", "Decoding the actual audio. Cancelling preserves the original files.") : t("읽은 원본 파일 ", "Decoded source files: ") + decodedSourceCount}</p>
    {error && <p role="alert" className="rounded-xl border border-border bg-background p-3 text-sm leading-6 text-foreground">{error}</p>}
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      {clips.map((clip, index) => {
        const volume = volumes?.[clip.id] ?? 1; const id = "source-audio-volume-" + clip.id;
        return <div key={clip.id} className="min-w-0 rounded-2xl border border-border p-3">
          <label htmlFor={id} className="block text-sm font-semibold [overflow-wrap:anywhere]">{index + 1}. {clip.name} — {t("원본 음량", "Source volume")}</label>
          <div className="mt-2 flex min-w-0 items-center gap-3">
            <input id={id} type="range" min={0} max={2} step={0.05} value={volume} disabled={busy || disabled} onChange={(event) => onVolumeChange(clip.id, Number(event.target.value))} className="min-h-11 min-w-11 flex-1 accent-current" />
            <output htmlFor={id} className="shrink-0 text-sm tabular-nums">{volume.toFixed(2)}×</output>
          </div>
        </div>;
      })}
    </div>
  </section>;
}
