import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Music,
  ShieldAlert,
  Trash2,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import type { JSX } from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import {
  FLOW_MUSIC_16_CUES,
  getFlowMusicCueById,
  type FlowMusicCueTrack,
} from "@/shared/audio/flow-music-cue-catalog";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";

import {
  buildMotionEpisodeFlowMusicPrompt,
  importFlowMusicAudioFile,
  type AudioBufferLike,
  type MotionCustomBgmPcm,
} from "./motion-webtoon-flow-music";
import type { MotionEpisode, MotionSceneMood } from "./motion-webtoon-model";

export interface MotionWebtoonFlowMusicPanelProps {
  readonly episode: MotionEpisode;
  readonly customBgmAudio: MotionCustomBgmPcm | null;
  readonly onCustomBgmChange: (next: MotionCustomBgmPcm | null) => void;
  /** Lyria 4 기본 큐 1-클릭 적용 콜백(선택). 기존 호출부와 호환된다. */
  readonly onApplyCue?: (cue: FlowMusicCueTrack) => void;
  /** 단위 테스트용 디코더 주입(선택). 프로덕션에서는 브라우저 AudioContext를 사용한다. */
  readonly decodeAudioData?: (data: ArrayBuffer) => Promise<AudioBufferLike>;
}

const MOOD_DEFAULT_CUE_ID: Readonly<Record<MotionSceneMood, string>> = {
  battle: "boss-climax",
  tension: "cyber-chase",
  romance: "rofan-waltz",
  daily: "school-breeze",
  sad: "sad-rain",
  mystery: "noir-alley",
  comedy: "comedy-bounce",
  horror: "horror-corridor",
};

const QUICK_MOOD_IDS = [
  "atelier-focus",
  "rofan-waltz",
  "murim-duel",
  "cyber-chase",
  "noir-alley",
  "boss-climax",
] as const;

const BTN_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 hover:border-accent/60 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const PRIMARY_BTN_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-accent bg-accent px-3.5 py-2 text-xs font-bold text-on-accent [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 hover:opacity-95 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const CHIP_BASE_CLASS =
  "inline-flex min-h-11 items-center justify-center rounded-full border px-3 py-1.5 text-xs font-semibold [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const CHIP_IDLE_CLASS = `${CHIP_BASE_CLASS} border-line bg-panel text-fg-2 hover:border-accent/60 hover:text-fg`;
const CHIP_ACTIVE_CLASS = `${CHIP_BASE_CLASS} border-accent bg-accent-soft font-bold text-accent`;

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function MotionWebtoonFlowMusicPanel({
  episode,
  customBgmAudio,
  onCustomBgmChange,
  onApplyCue,
  decodeAudioData,
}: MotionWebtoonFlowMusicPanelProps): JSX.Element {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const baseId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  const [importing, setImporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedCueId, setSelectedCueId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [appliedCue, setAppliedCue] = useState<FlowMusicCueTrack | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!statusMessage && !copiedKey) return;
    const timer = globalThis.setTimeout(() => {
      if (mountedRef.current) {
        setStatusMessage("");
        setCopiedKey(null);
      }
    }, 2600);
    return () => globalThis.clearTimeout(timer);
  }, [statusMessage, copiedKey]);

  const localizedEpisode = useMemo<MotionEpisode>(
    () => (ko ? episode : { ...episode, titleKo: episode.titleEn || "Motion Webtoon" }),
    [episode, ko],
  );
  const scorePlan = useMemo(() => buildMotionEpisodeFlowMusicPrompt(localizedEpisode), [localizedEpisode]);
  const recommendedCueId = MOOD_DEFAULT_CUE_ID[scorePlan.dominantMood] ?? FLOW_MUSIC_16_CUES[0]!.id;
  const selectedCue = useMemo(
    () => getFlowMusicCueById(selectedCueId ?? recommendedCueId),
    [recommendedCueId, selectedCueId],
  );
  const quickCues = useMemo(() => {
    const uniqueIds = Array.from(new Set<string>([recommendedCueId, ...QUICK_MOOD_IDS])).slice(0, 6);
    return uniqueIds.map((id) => getFlowMusicCueById(id));
  }, [recommendedCueId]);

  const handleApplyCue = () => {
    setAppliedCue(selectedCue);
    onApplyCue?.(selectedCue);
    setStatusMessage(
      t(
        `장면 BGM 적용: ${selectedCue.labelKo} (${selectedCue.lufsTarget} LUFS)`,
        `Applied scene BGM: ${selectedCue.labelEn} (${selectedCue.lufsTarget} LUFS)`,
      ),
    );
  };

  const handleCopy = async (key: string, payload: string, okKo: string, okEn: string) => {
    const ok = await copyText(payload);
    if (!mountedRef.current) return;
    setCopiedKey(ok ? key : null);
    setStatusMessage(
      ok
        ? t(okKo, okEn)
        : t("클립보드 복사가 차단됐어요. 아래 원문을 직접 복사하세요.", "Clipboard blocked. Copy the prompt below manually."),
    );
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setErrorMessage("");
    setImporting(true);
    try {
      const decoded = await importFlowMusicAudioFile(file, { decodeAudioData });
      if (!mountedRef.current) return;
      onCustomBgmChange(decoded);
      setStatusMessage(
        t(
          `세션 BGM(${decoded.receipt.fileName})을 불러왔어요.`,
          `Loaded session BGM (${decoded.receipt.fileName}).`,
        ),
      );
    } catch (reason) {
      if (!mountedRef.current) return;
      setErrorMessage(
        ko && reason instanceof Error
          ? reason.message
          : t("오디오 파일을 디코딩하지 못했어요.", "Could not decode the audio file."),
      );
    } finally {
      if (mountedRef.current) setImporting(false);
    }
  };

  const handleGainChange = (gain: number) => {
    if (!customBgmAudio) return;
    onCustomBgmChange({ ...customBgmAudio, gain: Math.min(1, Math.max(0.05, gain)) });
  };

  return (
    <details
      data-testid="motion-flow-music-panel"
      data-execution-mode={scorePlan.executionMode}
      data-account-verified={String(scorePlan.accountVerified)}
      className="group mx-auto mt-4 max-w-[80rem] rounded-2xl border border-line bg-card px-4 py-1 [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 py-2 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <Music size={16} className="shrink-0 text-accent" aria-hidden="true" />
          <span>{t("Flow Music 씬 스코어 · 커스텀 BGM", "Flow Music Score & Custom BGM")}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent">
            {t("Flow 음악 큐", "Flow Music Cue")}
          </span>
          <span className="rounded-full bg-panel px-2.5 py-0.5 font-mono text-xs font-semibold text-fg-2 tabular-nums">
            {customBgmAudio
              ? t(`BGM 적용 · ${customBgmAudio.durationSec.toFixed(1)}초`, `BGM Active · ${customBgmAudio.durationSec.toFixed(1)}s`)
              : appliedCue
                ? `${ko ? appliedCue.labelKo : appliedCue.labelEn} · ${appliedCue.lufsTarget} LUFS`
                : `${scorePlan.bpmRange.label} · ${scorePlan.totalDurationSec.toFixed(1)}s`}
          </span>
          <ChevronDown size={15} className="shrink-0 text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </span>
      </summary>

      <div className="grid gap-3 border-t border-line py-3.5 text-xs">
        <span
          aria-hidden="true"
          data-testid="motion-flow-music-banner"
          className="block h-28 w-full rounded-2xl bg-raised bg-cover bg-center sm:h-32"
          style={{ backgroundImage: "url('/brand/atelier-editorial/ai-mode-flow-music-cue.webp')" }}
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 space-y-1.5">
            <p className="m-0 text-sm font-semibold text-fg">
              {t("16종 Lyria 4 큐를 바로 듣거나 회차 프롬프트를 복사해요.", "Preview 16 Lyria 4 cues or copy the episode score prompt.")}
            </p>
            <ul
              aria-label={t("회차 씬 스코어 요약", "Episode scene score summary")}
              className="m-0 flex list-none flex-wrap gap-1.5 p-0 tabular-nums"
            >
              <li className="rounded-full bg-accent-soft px-2.5 py-0.5 font-bold text-accent">
                {t("Flow 음악 큐", "Flow Music Cue")}
              </li>
              <li className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-semibold text-fg">
                {scorePlan.dominantMood}
              </li>
              <li className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-semibold text-fg-2">
                {scorePlan.bpmRange.label} · {scorePlan.totalDurationSec.toFixed(1)}s
              </li>
              <li className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-semibold text-fg-2">
                {t(`덕킹 ${scorePlan.duckingWindows.length}구간`, `${scorePlan.duckingWindows.length} duck cues`)}
              </li>
            </ul>
          </div>
          <a
            href={scorePlan.musicUrl}
            target="_blank"
            rel="noopener noreferrer"
            referrerPolicy="no-referrer"
            className={BTN_CLASS}
          >
            <span>{t("Flow Music 웹 이동", "Open Flow Music")}</span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>

        <div className="grid gap-2.5 border-t border-line/80 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
              <label htmlFor={`${baseId}-cue-select`} className="font-bold text-fg">
                {t("Lyria 4 큐", "Lyria 4 Cue")}
              </label>
              <span className="rounded-full bg-panel px-2.5 py-0.5 font-mono text-[11px] font-semibold text-fg-2">
                {ko ? selectedCue.genreKo : selectedCue.genreEn} · {selectedCue.bpm} BPM · {selectedCue.lufsTarget} LUFS
              </span>
            </div>
            <select
              id={`${baseId}-cue-select`}
              data-testid="motion-flow-music-cue-select"
              value={selectedCue.id}
              onChange={(event) => setSelectedCueId(event.target.value)}
              aria-label={t("Lyria 4 16종 큐 선택", "Select Lyria 4 cue")}
              className="min-h-11 max-w-full rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-fg [word-break:keep-all] tabular-nums transition-[border-color,background-color] duration-150 hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              {FLOW_MUSIC_16_CUES.map((cue) => (
                <option key={cue.id} value={cue.id}>
                  {ko ? cue.labelKo : cue.labelEn} · {cue.bpm} BPM
                </option>
              ))}
            </select>
          </div>

          <div
            role="group"
            aria-label={t("빠른 무드 큐", "Quick mood cues")}
            className="flex flex-wrap gap-1.5"
          >
            {quickCues.map((cue) => {
              const active = cue.id === selectedCue.id;
              return (
                <button
                  key={cue.id}
                  type="button"
                  data-testid={`motion-flow-music-cue-chip-${cue.id}`}
                  aria-pressed={active}
                  onClick={() => setSelectedCueId(cue.id)}
                  className={active ? CHIP_ACTIVE_CLASS : CHIP_IDLE_CLASS}
                >
                  {ko ? cue.labelKo : cue.labelEn}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="motion-flow-music-apply-cue-btn"
              onClick={handleApplyCue}
              className={PRIMARY_BTN_CLASS}
            >
              {appliedCue?.id === selectedCue.id ? (
                <Check size={14} aria-hidden="true" />
              ) : (
                <Music size={14} aria-hidden="true" />
              )}
              <span>
                {appliedCue?.id === selectedCue.id
                  ? t("장면 BGM 적용됨", "Scene BGM Applied")
                  : t("장면 BGM 적용", "Apply Scene BGM")}
              </span>
            </button>

            <button
              type="button"
              data-testid="motion-flow-music-preview-btn"
              aria-expanded={previewOpen}
              onClick={() => setPreviewOpen((prev) => !prev)}
              className={BTN_CLASS}
            >
              {previewOpen ? <X size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
              <span>{previewOpen ? t("미리듣기 닫기", "Hide Preview") : t("큐 미리듣기", "Preview Cue")}</span>
            </button>

            <button
              type="button"
              data-testid="motion-flow-music-copy-btn"
              onClick={() =>
                void handleCopy(
                  "scene-score",
                  scorePlan.clipboardText,
                  "씬 스코어 프롬프트를 복사했어요.",
                  "Copied the scene-score prompt.",
                )
              }
              className={BTN_CLASS}
            >
              {copiedKey === "scene-score" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              <span>{t("씬 스코어 프롬프트 복사", "Copy Score Prompt")}</span>
            </button>

            <input
              ref={fileInputRef}
              id={`${baseId}-audio-input`}
              data-testid="motion-flow-music-file-input"
              type="file"
              accept="audio/mpeg,audio/wav,audio/x-wav,audio/ogg,audio/mp4,.mp3,.wav,.ogg,.m4a"
              disabled={importing}
              className="sr-only"
              aria-label={t("Flow Music 로컬 오디오 파일 선택", "Choose local Flow Music audio file")}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void handleFileChange(file);
              }}
            />
            <button
              type="button"
              data-testid="motion-flow-music-upload-btn"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className={BTN_CLASS}
            >
              <Upload size={14} aria-hidden="true" />
              <span>{importing ? t("분석 중…", "Decoding…") : t("오디오 불러오기", "Import Audio")}</span>
            </button>

            {customBgmAudio ? (
              <button
                type="button"
                data-testid="motion-flow-music-clear-btn"
                onClick={() => {
                  onCustomBgmChange(null);
                  setErrorMessage("");
                  setStatusMessage(t("세션 BGM을 해제했어요.", "Removed custom session BGM."));
                }}
                className={BTN_CLASS}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>{t("BGM 해제", "Remove BGM")}</span>
              </button>
            ) : null}
          </div>

          {previewOpen ? (
            <div
              data-testid="motion-flow-music-preview-player"
              className="flex flex-wrap items-center gap-3 border-t border-line/70 pt-2.5"
            >
              {/* eslint-disable-next-line jsx-a11y/media-has-caption -- Instrumental Lyria 4 soundtrack cue without speech or lyrics. */}
              <audio
                key={selectedCue.id}
                data-testid="motion-flow-music-preview-audio"
                controls
                preload="none"
                src={selectedCue.src}
                aria-label={t(`${selectedCue.labelKo} 미리듣기`, `Preview ${selectedCue.labelEn}`)}
                className="h-11 w-full max-w-md"
              />
              <span className="text-[11px] text-fg-2 [word-break:keep-all] tabular-nums">
                {ko ? selectedCue.instrumentsKo : selectedCue.instrumentsEn} · {selectedCue.durationSec}s
              </span>
            </div>
          ) : null}

          {appliedCue ? (
            <div
              data-testid="motion-flow-music-applied-cue"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent-soft px-3 py-1.5 text-xs text-fg tabular-nums"
            >
              <span className="inline-flex flex-wrap items-center gap-1.5 font-semibold">
                <Check size={14} className="shrink-0 text-accent" aria-hidden="true" />
                <span>{t("적용된 장면 BGM", "Active Scene BGM")}</span>
                <strong className="text-accent">{ko ? appliedCue.labelKo : appliedCue.labelEn}</strong>
                <span className="font-mono text-[11px] text-fg-2">
                  {appliedCue.bpm} BPM · {appliedCue.lufsTarget} LUFS
                </span>
              </span>
              <button
                type="button"
                data-testid="motion-flow-music-clear-cue-btn"
                onClick={() => {
                  setAppliedCue(null);
                  setStatusMessage(t("적용된 장면 BGM 큐를 해제했어요.", "Cleared active scene BGM cue."));
                }}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-fg-2 [word-break:keep-all] transition-[background-color,color,transform] duration-150 hover:bg-card hover:text-fg enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <X size={13} aria-hidden="true" />
                <span>{t("해제", "Clear")}</span>
              </button>
            </div>
          ) : null}
        </div>

        {customBgmAudio ? (
          <div data-testid="motion-flow-music-receipt" className="grid gap-2.5 rounded-xl border border-line bg-panel/60 p-3 tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-fg">{customBgmAudio.receipt.fileName}</strong>
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-bold text-accent">
                <ShieldAlert size={12} aria-hidden="true" />
                {t("Rights BOM · 상업 권리 확인 필요", "Rights BOM · Commercial check required")}
              </span>
            </div>
            <dl className="m-0 grid gap-1.5 text-[11px] text-fg-2 sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="inline font-semibold text-fg">{t("출처: ", "Provider: ")}</dt><dd className="inline m-0 font-mono">{customBgmAudio.receipt.provider} / {customBgmAudio.receipt.model}</dd></div>
              <div><dt className="inline font-semibold text-fg">{t("규격: ", "Specs: ")}</dt><dd className="inline m-0 font-mono">{customBgmAudio.durationSec.toFixed(1)}s · {customBgmAudio.sampleRate}Hz · {customBgmAudio.receipt.channels}ch · {formatBytes(customBgmAudio.receipt.byteLength)}</dd></div>
              <div className="sm:col-span-2"><dt className="inline font-semibold text-fg">SHA-256: </dt><dd className="inline m-0 font-mono">{customBgmAudio.receipt.sha256Hex.slice(0, 24)}…</dd></div>
            </dl>
            <label htmlFor={`${baseId}-gain`} className="flex flex-wrap items-center gap-3 text-xs font-semibold text-fg">
              <span>{t(`BGM 볼륨 (${Math.round(customBgmAudio.gain * 100)}%)`, `BGM Level (${Math.round(customBgmAudio.gain * 100)}%)`)}</span>
              <input
                id={`${baseId}-gain`}
                data-testid="motion-flow-music-gain-slider"
                type="range"
                min={5}
                max={100}
                step={5}
                value={Math.round(customBgmAudio.gain * 100)}
                onChange={(event) => handleGainChange(Number(event.target.value) / 100)}
                className="min-h-11 w-44 accent-accent"
              />
            </label>
          </div>
        ) : null}

        <details data-testid="motion-flow-music-details" className="group/spec rounded-xl border border-line bg-panel/60">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-bold text-fg [&::-webkit-details-marker]:hidden">
            <span>{t("프롬프트 원문 · 4구간 무드 · FFmpeg · 오디오 규격", "Raw Prompt · Mood Arc · FFmpeg · Audio Specs")}</span>
            <ChevronDown size={14} className="shrink-0 text-fg-3 transition-transform group-open/spec:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <div className="grid gap-3 border-t border-line p-3">
            <div className="grid gap-2 sm:grid-cols-4" data-testid="motion-flow-music-arc-grid">
              {scorePlan.arcSegments.map((seg) => (
                <div key={seg.stage} className="rounded-xl border border-line bg-card p-2 tabular-nums">
                  <strong className="block text-fg">{t(seg.labelKo, seg.labelEn)} · {seg.startSec.toFixed(1)}–{seg.endSec.toFixed(1)}s</strong>
                  <span className="mt-0.5 block font-mono text-[11px] text-fg-2">{seg.mood}</span>
                </div>
              ))}
            </div>

            <pre
              data-testid="motion-flow-music-prompt-preview"
              className="m-0 overflow-x-auto rounded-xl border border-line bg-card p-3 font-mono text-[11px] leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]"
            >
              <code>{scorePlan.promptEn}</code>
            </pre>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="motion-flow-music-copy-ffmpeg-btn"
                onClick={() =>
                  void handleCopy(
                    "ffmpeg",
                    scorePlan.ffmpegMasteringCommand,
                    "-14 LUFS FFmpeg 명령을 복사했어요.",
                    "Copied the -14 LUFS FFmpeg command.",
                  )
                }
                className={BTN_CLASS}
              >
                {copiedKey === "ffmpeg" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                <span>{t("-14 LUFS FFmpeg 복사", "Copy -14 LUFS FFmpeg")}</span>
              </button>
              <span className="text-[11px] text-fg-2 tabular-nums">
                {t("MP3·WAV·OGG·M4A (20MB / 300초 · 세션 메모리 전용)", "MP3/WAV/OGG/M4A (<= 20 MB / 300s · session memory only)")}
              </span>
            </div>
          </div>
        </details>

        {errorMessage ? (
          <p role="alert" data-testid="motion-flow-music-error" className="m-0 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 font-semibold text-danger">
            {errorMessage}
          </p>
        ) : null}
        {statusMessage ? (
          <p role="status" aria-live="polite" data-testid="motion-flow-music-status" className="m-0 rounded-xl border border-line bg-panel px-3 py-2 font-semibold text-accent">
            {statusMessage}
          </p>
        ) : null}
      </div>
    </details>
  );
}
