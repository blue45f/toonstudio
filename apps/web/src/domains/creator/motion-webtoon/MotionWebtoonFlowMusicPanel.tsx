import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Music,
  ShieldAlert,
  Trash2,
  Upload,
} from "lucide-react";
import type { JSX } from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";

import {
  buildMotionEpisodeFlowMusicPrompt,
  importFlowMusicAudioFile,
  type AudioBufferLike,
  type MotionCustomBgmPcm,
} from "./motion-webtoon-flow-music";
import type { MotionEpisode } from "./motion-webtoon-model";

export interface MotionWebtoonFlowMusicPanelProps {
  readonly episode: MotionEpisode;
  readonly customBgmAudio: MotionCustomBgmPcm | null;
  readonly onCustomBgmChange: (next: MotionCustomBgmPcm | null) => void;
  /** 단위 테스트용 디코더 주입(선택). 프로덕션에서는 브라우저 AudioContext를 사용한다. */
  readonly decodeAudioData?: (data: ArrayBuffer) => Promise<AudioBufferLike>;
}

const BTN_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 hover:border-accent/60 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const PRIMARY_BTN_CLASS =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-accent bg-accent px-3.5 py-2 text-xs font-bold text-on-accent [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 hover:opacity-95 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function MotionWebtoonFlowMusicPanel({
  episode,
  customBgmAudio,
  onCustomBgmChange,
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
          <AudioSpectrumMeter
            mode="ost"
            size="compact"
            bars={5}
            bpm={Math.round((scorePlan.bpmRange.min + scorePlan.bpmRange.max) / 2)}
            active={Boolean(customBgmAudio)}
          />
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent">
            {t("Flow 음악 큐", "Flow Music Cue")}
          </span>
          <span className="rounded-full bg-panel px-2.5 py-0.5 font-mono text-xs font-semibold text-fg-2 tabular-nums">
            {customBgmAudio
              ? t(`BGM 적용 · ${customBgmAudio.durationSec.toFixed(1)}초`, `BGM Active · ${customBgmAudio.durationSec.toFixed(1)}s`)
              : `${scorePlan.bpmRange.label} · ${scorePlan.totalDurationSec.toFixed(1)}s`}
          </span>
          <ChevronDown size={15} className="shrink-0 text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </span>
      </summary>

      <div className="grid gap-3 border-t border-line py-3.5 text-xs">
        <span
          aria-hidden="true"
          data-testid="motion-flow-music-banner"
          className="block h-16 w-full rounded-xl bg-raised bg-cover bg-center sm:h-20"
          style={{ backgroundImage: "url('/brand/atelier-editorial/ai-mode-flow-music-cue.webp')" }}
        />

        {/* 4구간 비례 무드 아크 타임라인 바 */}
        <div className="flex h-7 w-full overflow-hidden rounded-xl border border-line bg-panel text-[11px] font-semibold tabular-nums" aria-hidden="true">
          {scorePlan.arcSegments.map((seg, idx) => {
            const spanSec = Math.max(0.5, seg.endSec - seg.startSec);
            const pct = Math.max(12, Math.round((spanSec / Math.max(1, scorePlan.totalDurationSec)) * 100));
            const tones = ["bg-accent/15 text-accent", "bg-raised text-fg", "bg-accent text-on-accent", "bg-canvas text-fg-2"] as const;
            return (
              <span
                key={seg.stage}
                style={{ width: `${pct}%` }}
                className={`flex items-center justify-center truncate border-r border-line px-2 last:border-r-0 ${tones[idx % tones.length]}`}
              >
                {t(seg.labelKo, seg.labelEn)} {seg.endSec.toFixed(0)}s
              </span>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 space-y-1.5">
            <p className="m-0 text-sm font-semibold text-fg">
              {t("회차 무드에 맞춰 프롬프트를 복사하고 오디오를 믹스해요.", "Copy a mood-matched prompt and mix your local audio.")}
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

        <div className="flex flex-wrap items-center gap-2">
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
            className={PRIMARY_BTN_CLASS}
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
