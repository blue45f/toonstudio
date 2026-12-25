import {
  ArrowUpRight, Check, ChevronDown, Copy, Download, Film, Mic2, Music, Play, Radio, ShieldAlert, Trash2, Upload, Volume2, Waves, X, Zap,
} from "lucide-react";
import type { JSX } from "react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { FLOW_MUSIC_16_CUES, getFlowMusicCueById, type FlowMusicCueTrack } from "@/shared/audio/flow-music-cue-catalog";
import {
  FLOW_FOCUS_RADIO_8, FLOW_STINGERS_12, FLOW_VOCAL_OST_12,
  type FlowMusicFocusRadioTrack, type FlowMusicStingerTrack, type FlowMusicVocalOstTrack,
} from "@/shared/audio/flow-music-suite-catalog";
import { FLOW_SOCIAL_HOOKS_10 } from "@/shared/audio/google-ultra-media-packs";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";

import {
  buildMotionEpisodeFlowMusicPrompt, importFlowMusicAudioFile, type AudioBufferLike, type MotionCustomBgmPcm,
} from "./motion-webtoon-flow-music";
import type { MotionEpisode, MotionSceneMood } from "./motion-webtoon-model";

export interface MotionWebtoonFlowMusicPanelProps {
  readonly episode: MotionEpisode;
  readonly customBgmAudio: MotionCustomBgmPcm | null;
  readonly onCustomBgmChange: (next: MotionCustomBgmPcm | null) => void;
  readonly onApplyCue?: (cue: FlowMusicCueTrack) => void;
  readonly decodeAudioData?: (data: ArrayBuffer) => Promise<AudioBufferLike>;
}

const MOOD_DEFAULT_CUE_ID: Readonly<Record<MotionSceneMood, string>> = {
  battle: "boss-climax", tension: "cyber-chase", romance: "rofan-waltz", daily: "school-breeze",
  sad: "sad-rain", mystery: "noir-alley", comedy: "comedy-bounce", horror: "horror-corridor",
};
const QUICK_MOOD_IDS = ["atelier-focus", "rofan-waltz", "murim-duel", "cyber-chase", "noir-alley", "boss-climax"] as const;
const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";

type FlowMusicCategoryId = "cues" | "vocal" | "stingers" | "radio";
interface FlowMusicCategorySpec {
  readonly id: FlowMusicCategoryId;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly tracks: readonly FlowMusicCueTrack[];
}

const normalizeVocalOst = (tr: FlowMusicVocalOstTrack): FlowMusicCueTrack => ({
  id: tr.id, src: tr.src, labelKo: tr.labelKo, labelEn: tr.labelEn,
  genreKo: `${tr.roleKo} · ${tr.langTag}`, genreEn: `${tr.roleEn} · ${tr.langTag}`,
  bpm: tr.bpm, durationSec: tr.durationSec, lufsTarget: tr.lufsTarget,
  instrumentsKo: `보컬 OST (${tr.langTag}) · ${tr.roleKo}`, instrumentsEn: `Vocal OST (${tr.langTag}) · ${tr.roleEn}`,
  moodEn: `${tr.roleEn} vocal theme (${tr.langTag})`, promoFriendly: true,
});

const normalizeStinger = (tr: FlowMusicStingerTrack): FlowMusicCueTrack => ({
  id: tr.id, src: tr.src, labelKo: tr.labelKo, labelEn: tr.labelEn,
  genreKo: tr.kind === "stinger" ? "컷 스팅어" : "공간 환경음", genreEn: tr.kind === "stinger" ? "Cut Stinger" : "Spatial Ambience",
  bpm: tr.kind === "stinger" ? "SFX" : "AMB", durationSec: tr.durationSec, lufsTarget: tr.lufsTarget,
  instrumentsKo: tr.kind === "stinger" ? "컷 전환 징글 · 임팩트" : "공간 앰비언스 · 루프",
  instrumentsEn: tr.kind === "stinger" ? "Cut transition stinger" : "Spatial ambient bed",
  moodEn: tr.moodTag ?? tr.referenceCategory ?? tr.kind, promoFriendly: tr.kind === "stinger",
});

const normalizeFocusRadio = (tr: FlowMusicFocusRadioTrack): FlowMusicCueTrack => ({
  id: tr.id, src: tr.src, labelKo: tr.labelKo, labelEn: tr.labelEn,
  genreKo: `${tr.taskKo} 포커스`, genreEn: `${tr.taskEn} Focus`,
  bpm: tr.bpm, durationSec: tr.durationSec, lufsTarget: tr.lufsTarget,
  instrumentsKo: `포커스 라디오 · ${tr.taskKo}`, instrumentsEn: `Focus Radio · ${tr.taskEn}`,
  moodEn: `${tr.taskEn} focus loop`, promoFriendly: false,
});

const FLOW_CATEGORY_LIST: readonly FlowMusicCategorySpec[] = Object.freeze([
  { id: "cues", titleKo: "장면 BGM", titleEn: "Scene BGM", tracks: FLOW_MUSIC_16_CUES },
  { id: "vocal", titleKo: "보컬 OST", titleEn: "Vocal OST", tracks: Object.freeze(FLOW_VOCAL_OST_12.map(normalizeVocalOst)) },
  { id: "stingers", titleKo: "징글·환경음", titleEn: "Stingers & Ambience", tracks: Object.freeze(FLOW_STINGERS_12.map(normalizeStinger)) },
  { id: "radio", titleKo: "포커스 라디오", titleEn: "Focus Radio", tracks: Object.freeze(FLOW_FOCUS_RADIO_8.map(normalizeFocusRadio)) },
]);
const FLOW_CATEGORY_BY_ID: Readonly<Record<FlowMusicCategoryId, FlowMusicCategorySpec>> = {
  cues: FLOW_CATEGORY_LIST[0]!, vocal: FLOW_CATEGORY_LIST[1]!, stingers: FLOW_CATEGORY_LIST[2]!, radio: FLOW_CATEGORY_LIST[3]!,
};
const VOCAL_LANG_BY_ID = new Map(FLOW_VOCAL_OST_12.map((item) => [item.id, item.langTag]));
const STINGER_KIND_BY_ID = new Map(FLOW_STINGERS_12.map((item) => [item.id, item.kind]));
const formatTempoLabel = (bpm: string): string => (/^\d/u.test(bpm) ? `${bpm} BPM` : bpm);
const formatBytes = (bytes: number): string =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(2)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function renderCategoryIcon(id: FlowMusicCategoryId): JSX.Element {
  if (id === "vocal") return <Mic2 size={14} className="shrink-0" aria-hidden="true" />;
  if (id === "stingers") return <Zap size={14} className="shrink-0" aria-hidden="true" />;
  if (id === "radio") return <Radio size={14} className="shrink-0" aria-hidden="true" />;
  return <Music size={14} className="shrink-0" aria-hidden="true" />;
}

const MOTION_CLASS =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BTN_CLASS = `inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-fg [word-break:keep-all] tabular-nums hover:border-accent/60 hover:bg-raised ${MOTION_CLASS}`;
const PRIMARY_BTN_CLASS = `inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border border-accent bg-accent px-3.5 py-2 text-xs font-bold text-on-accent [word-break:keep-all] tabular-nums hover:opacity-95 ${MOTION_CLASS}`;
const CHIP_BASE_CLASS = `inline-flex min-h-11 items-center justify-center rounded-full border px-3 py-1.5 text-xs font-semibold [word-break:keep-all] tabular-nums ${MOTION_CLASS}`;
const CHIP_IDLE_CLASS = `${CHIP_BASE_CLASS} border-line bg-panel text-fg-2 hover:border-accent/60 hover:text-fg`;
const CHIP_ACTIVE_CLASS = `${CHIP_BASE_CLASS} border-accent bg-accent-soft font-bold text-accent`;
const HOOK_ACTION_CLASS = `inline-flex min-h-11 w-full min-w-0 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold [word-break:keep-all] tabular-nums ${MOTION_CLASS}`;

export function MotionWebtoonFlowMusicPanel({
  episode, customBgmAudio, onCustomBgmChange, onApplyCue, decodeAudioData,
}: MotionWebtoonFlowMusicPanelProps): JSX.Element {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const baseId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  const [importing, setImporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<FlowMusicCategoryId>("cues");
  const [selectedIds, setSelectedIds] = useState<Partial<Record<FlowMusicCategoryId, string>>>({});
  const [previewOpen, setPreviewOpen] = useState(false);
  const [appliedCue, setAppliedCue] = useState<FlowMusicCueTrack | null>(null);
  const [activeHookId, setActiveHookId] = useState<string | null>(null);
  const [failedHookPosters, setFailedHookPosters] = useState<Readonly<Record<string, true>>>({});

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!statusMessage && !copiedKey) return;
    const timer = globalThis.setTimeout(() => {
      if (mountedRef.current) { setStatusMessage(""); setCopiedKey(null); }
    }, 2600);
    return () => globalThis.clearTimeout(timer);
  }, [statusMessage, copiedKey]);

  const localizedEpisode = useMemo<MotionEpisode>(
    () => (ko ? episode : { ...episode, titleKo: episode.titleEn || "Motion Webtoon" }),
    [episode, ko],
  );
  const scorePlan = useMemo(() => buildMotionEpisodeFlowMusicPrompt(localizedEpisode), [localizedEpisode]);
  const recommendedCueId = MOOD_DEFAULT_CUE_ID[scorePlan.dominantMood] ?? FLOW_MUSIC_16_CUES[0]!.id;
  const activeSpec = FLOW_CATEGORY_BY_ID[activeCategory];
  const activeTracks = activeSpec.tracks;
  const selectedTrackId = selectedIds[activeCategory] ?? (activeCategory === "cues" ? recommendedCueId : activeTracks[0]!.id);
  const selectedCue = useMemo(
    () => activeTracks.find((item) => item.id === selectedTrackId) ?? activeTracks[0]!,
    [activeTracks, selectedTrackId],
  );
  const quickCues = useMemo(
    () => Array.from(new Set<string>([recommendedCueId, ...QUICK_MOOD_IDS])).slice(0, 6).map((id) => getFlowMusicCueById(id)),
    [recommendedCueId],
  );
  const visibleChips = activeCategory === "cues" ? quickCues : activeTracks;

  const handleSelectTrack = (trackId: string) => setSelectedIds((prev) => ({ ...prev, [activeCategory]: trackId }));
  const handleApplyCue = () => {
    setAppliedCue(selectedCue);
    onApplyCue?.(selectedCue);
    setStatusMessage(
      t(
        `${activeSpec.titleKo} 적용: ${selectedCue.labelKo} (${selectedCue.lufsTarget} LUFS)`,
        `Applied ${activeSpec.titleEn}: ${selectedCue.labelEn} (${selectedCue.lufsTarget} LUFS)`,
      ),
    );
  };
  const handleCopy = async (key: string, payload: string, okKo: string, okEn: string) => {
    const ok = await copyText(payload);
    if (!mountedRef.current) return;
    setCopiedKey(ok ? key : null);
    setStatusMessage(ok ? t(okKo, okEn) : t("클립보드 복사가 차단됐어요. 아래 원문을 직접 복사하세요.", "Clipboard blocked. Copy the prompt below manually."));
  };
  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setErrorMessage("");
    setImporting(true);
    try {
      const decoded = await importFlowMusicAudioFile(file, { decodeAudioData });
      if (!mountedRef.current) return;
      onCustomBgmChange(decoded);
      setStatusMessage(t(`세션 BGM(${decoded.receipt.fileName})을 불러왔어요.`, `Loaded session BGM (${decoded.receipt.fileName}).`));
    } catch (reason) {
      if (!mountedRef.current) return;
      setErrorMessage(ko && reason instanceof Error ? reason.message : t("오디오 파일을 디코딩하지 못했어요.", "Could not decode the audio file."));
    } finally {
      if (mountedRef.current) setImporting(false);
    }
  };
  const handleGainChange = (gain: number) => {
    if (!customBgmAudio) return;
    onCustomBgmChange({ ...customBgmAudio, gain: Math.min(1, Math.max(0.05, gain)) });
  };

  return (
    <section
      data-testid="motion-flow-music-panel"
      data-execution-mode={scorePlan.executionMode}
      data-account-verified={String(scorePlan.accountVerified)}
      aria-label={t("Flow Music 씬 스코어 · 커스텀 BGM", "Flow Music Score & Custom BGM")}
      className="mx-auto mt-4 max-w-[80rem] rounded-2xl border border-line bg-card px-4 py-1 [word-break:keep-all]"
    >
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 py-2 text-sm font-bold text-fg">
        <span className="inline-flex items-center gap-2">
          <Music size={16} className="shrink-0 text-accent" aria-hidden="true" />
          <span>{t("Flow Music 씬 스코어 · 커스텀 BGM", "Flow Music Score & Custom BGM")}</span>
          <AudioSpectrumMeter mode="ost" size="compact" bars={5} bpm={Math.round((scorePlan.bpmRange.min + scorePlan.bpmRange.max) / 2)} active={Boolean(customBgmAudio)} />
        </span>
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent">{t("Flow 음악 큐", "Flow Music Cue")}</span>
          <span className="rounded-full bg-panel px-2.5 py-0.5 font-mono text-xs font-semibold text-fg-2 tabular-nums">
            {customBgmAudio
              ? t(`BGM 적용 · ${customBgmAudio.durationSec.toFixed(1)}초`, `BGM Active · ${customBgmAudio.durationSec.toFixed(1)}s`)
              : appliedCue
                ? `${ko ? appliedCue.labelKo : appliedCue.labelEn} · ${appliedCue.lufsTarget} LUFS`
                : `${scorePlan.bpmRange.label} · ${scorePlan.totalDurationSec.toFixed(1)}s`}
          </span>
        </span>
      </div>

      <div className="grid min-w-0 gap-3 border-t border-line py-3.5 text-xs">
        <span
          aria-hidden="true"
          data-testid="motion-flow-music-banner"
          className="block h-28 w-full rounded-2xl bg-raised bg-cover bg-center sm:h-32"
          style={{ backgroundImage: "url('/brand/atelier-editorial/ai-mode-flow-music-cue.webp')" }}
        />

        <div className="flex h-7 w-full overflow-hidden rounded-xl border border-line bg-panel text-xs font-semibold tabular-nums" aria-hidden="true">
          {scorePlan.arcSegments.map((seg, idx) => {
            const pct = Math.max(12, Math.round((Math.max(0.5, seg.endSec - seg.startSec) / Math.max(1, scorePlan.totalDurationSec)) * 100));
            const tones = ["bg-accent/15 text-accent", "bg-raised text-fg", "bg-accent text-on-accent", "bg-canvas text-fg-2"] as const;
            return (
              <span key={seg.stage} style={{ width: `${pct}%` }} className={`flex items-center justify-center truncate border-r border-line px-2 last:border-r-0 ${tones[idx % tones.length]}`}>
                {t(seg.labelKo, seg.labelEn)} {seg.endSec.toFixed(0)}s
              </span>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 space-y-1.5">
            <p className="m-0 text-sm font-semibold text-fg">
              {t("장면 BGM·보컬 OST·징글·라디오 48곡을 바로 듣고 적용해요.", "Preview and apply 48 Flow Music tracks across 4 categories.")}
            </p>
            <ul aria-label={t("회차 씬 스코어 요약", "Episode scene score summary")} className="m-0 flex list-none flex-wrap gap-1.5 p-0 tabular-nums">
              <li className="rounded-full bg-accent-soft px-2.5 py-0.5 font-bold text-accent">{t("Flow 음악 큐", "Flow Music Cue")}</li>
              <li className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-semibold text-fg">{scorePlan.dominantMood}</li>
              <li className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-semibold text-fg-2">{scorePlan.bpmRange.label} · {scorePlan.totalDurationSec.toFixed(1)}s</li>
              <li className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-semibold text-fg-2">{t(`덕킹 ${scorePlan.duckingWindows.length}구간`, `${scorePlan.duckingWindows.length} duck cues`)}</li>
            </ul>
          </div>
          <a href={scorePlan.musicUrl} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer" className={BTN_CLASS}>
            <span>{t("Flow Music 웹 이동", "Open Flow Music")}</span>
            <ArrowUpRight size={14} aria-hidden="true" />
          </a>
        </div>

        <div className="grid gap-2.5 border-t border-line/80 pt-3">
          <div role="group" aria-label={t("Flow Music 카테고리", "Flow Music categories")} className="flex flex-wrap gap-1.5">
            {FLOW_CATEGORY_LIST.map((cat) => {
              const active = cat.id === activeCategory;
              return (
                <button key={cat.id} type="button" data-testid={`motion-flow-cat-${cat.id}`} aria-pressed={active} onClick={() => setActiveCategory(cat.id)} className={`${active ? CHIP_ACTIVE_CLASS : CHIP_IDLE_CLASS} gap-1.5`}>
                  {renderCategoryIcon(cat.id)}
                  <span>{t(cat.titleKo, cat.titleEn)}</span>{" "}
                  <span className={`rounded-full px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums ${active ? "bg-accent text-on-accent" : "bg-card text-fg-2"}`}>{cat.tracks.length}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
              <label htmlFor={`${baseId}-cue-select`} className="font-bold text-fg">{t(activeSpec.titleKo, activeSpec.titleEn)}</label>
              <span className="rounded-full bg-panel px-2.5 py-0.5 font-mono text-xs font-semibold text-fg-2">
                {ko ? selectedCue.genreKo : selectedCue.genreEn} · {formatTempoLabel(selectedCue.bpm)} · {selectedCue.lufsTarget} LUFS
              </span>
            </div>
            <select
              id={`${baseId}-cue-select`}
              data-testid="motion-flow-music-cue-select"
              value={selectedCue.id}
              onChange={(event) => handleSelectTrack(event.target.value)}
              aria-label={t(`${activeSpec.titleKo} ${activeTracks.length}곡 선택`, `Select from ${activeTracks.length} ${activeSpec.titleEn} tracks`)}
              className="min-h-11 max-w-full rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-fg [word-break:keep-all] tabular-nums transition-[border-color,background-color] duration-150 hover:border-accent/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              {activeTracks.map((cue) => (
                <option key={cue.id} value={cue.id}>{ko ? cue.labelKo : cue.labelEn} · {formatTempoLabel(cue.bpm)}</option>
              ))}
            </select>
          </div>

          <div role="group" aria-label={t(`${activeSpec.titleKo} 트랙 목록`, `${activeSpec.titleEn} tracks`)} className="flex flex-wrap gap-1.5">
            {visibleChips.map((cue) => {
              const active = cue.id === selectedCue.id;
              const vocalLang = activeCategory === "vocal" ? VOCAL_LANG_BY_ID.get(cue.id) : undefined;
              const stingerKind = activeCategory === "stingers" ? STINGER_KIND_BY_ID.get(cue.id) : undefined;
              return (
                <button key={cue.id} type="button" data-testid={`motion-flow-music-cue-chip-${cue.id}`} aria-pressed={active} onClick={() => handleSelectTrack(cue.id)} className={`${active ? CHIP_ACTIVE_CLASS : CHIP_IDLE_CLASS} gap-1.5`}>
                  {stingerKind === "stinger" ? <Zap size={12} className="shrink-0" aria-hidden="true" /> : stingerKind === "ambience" ? <Waves size={12} className="shrink-0" aria-hidden="true" /> : null}
                  <span>{ko ? cue.labelKo : cue.labelEn}</span>
                  {vocalLang ? <span className="rounded-full bg-card px-1.5 py-0.5 font-mono text-xs font-bold text-fg-2">{vocalLang}</span> : null}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" data-testid="motion-flow-music-apply-cue-btn" onClick={handleApplyCue} className={PRIMARY_BTN_CLASS}>
              {appliedCue?.id === selectedCue.id ? <Check size={14} aria-hidden="true" /> : <Music size={14} aria-hidden="true" />}
              <span>{appliedCue?.id === selectedCue.id ? t("장면 BGM 적용됨", "Scene BGM Applied") : t("장면 BGM 적용", "Apply Scene BGM")}</span>
            </button>
            <button type="button" data-testid="motion-flow-music-preview-btn" aria-expanded={previewOpen} onClick={() => setPreviewOpen((prev) => !prev)} className={BTN_CLASS}>
              {previewOpen ? <X size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
              <span>{previewOpen ? t("미리듣기 닫기", "Hide Preview") : t("큐 미리듣기", "Preview Cue")}</span>
            </button>
            <button type="button" data-testid="motion-flow-music-copy-btn" onClick={() => void handleCopy("scene-score", scorePlan.clipboardText, "씬 스코어 프롬프트를 복사했어요.", "Copied the scene-score prompt.")} className={BTN_CLASS}>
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
              onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void handleFileChange(file); }}
            />
            <button type="button" data-testid="motion-flow-music-upload-btn" disabled={importing} onClick={() => fileInputRef.current?.click()} className={BTN_CLASS}>
              <Upload size={14} aria-hidden="true" />
              <span>{importing ? t("분석 중…", "Decoding…") : t("오디오 불러오기", "Import Audio")}</span>
            </button>
            {customBgmAudio ? (
              <button type="button" data-testid="motion-flow-music-clear-btn" onClick={() => { onCustomBgmChange(null); setErrorMessage(""); setStatusMessage(t("세션 BGM을 해제했어요.", "Removed custom session BGM.")); }} className={BTN_CLASS}>
                <Trash2 size={14} aria-hidden="true" />
                <span>{t("BGM 해제", "Remove BGM")}</span>
              </button>
            ) : null}
          </div>

          {previewOpen ? (
            <div data-testid="motion-flow-music-preview-player" className="flex flex-wrap items-center gap-3 border-t border-line/70 pt-2.5">
              <audio key={`${activeCategory}:${selectedCue.id}`} data-testid="motion-flow-music-preview-audio" controls preload="none" src={selectedCue.src} aria-label={t(`${selectedCue.labelKo} 미리듣기`, `Preview ${selectedCue.labelEn}`)} className="h-11 w-full max-w-md">
                <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={ko ? "ko" : "en"} label={t("자막", "Captions")} />
              </audio>
              <span className="text-xs text-fg-2 [word-break:keep-all] tabular-nums">
                {ko ? selectedCue.instrumentsKo : selectedCue.instrumentsEn} · {selectedCue.durationSec}s
              </span>
            </div>
          ) : null}

          {appliedCue ? (
            <div data-testid="motion-flow-music-applied-cue" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent-soft px-3 py-1.5 text-xs text-fg tabular-nums">
              <span className="inline-flex flex-wrap items-center gap-1.5 font-semibold">
                <Check size={14} className="shrink-0 text-accent" aria-hidden="true" />
                <span>{t("적용된 장면 BGM", "Active Scene BGM")}</span>
                <strong className="text-accent">{ko ? appliedCue.labelKo : appliedCue.labelEn}</strong>
                <span className="font-mono text-xs text-fg-2">{formatTempoLabel(appliedCue.bpm)} · {appliedCue.lufsTarget} LUFS</span>
              </span>
              <button type="button" data-testid="motion-flow-music-clear-cue-btn" onClick={() => { setAppliedCue(null); setStatusMessage(t("적용된 장면 BGM 큐를 해제했어요.", "Cleared active scene BGM cue.")); }} className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-fg-2 [word-break:keep-all] hover:bg-card hover:text-fg ${MOTION_CLASS}`}>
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
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent">
                <ShieldAlert size={12} aria-hidden="true" />
                {t("Rights BOM · 상업 권리 확인 필요", "Rights BOM · Commercial check required")}
              </span>
            </div>
            <dl className="m-0 grid gap-1.5 text-xs text-fg-2 sm:grid-cols-2 lg:grid-cols-4">
              <div><dt className="inline font-semibold text-fg">{t("출처: ", "Provider: ")}</dt><dd className="inline m-0 font-mono">{customBgmAudio.receipt.provider} / {customBgmAudio.receipt.model}</dd></div>
              <div><dt className="inline font-semibold text-fg">{t("규격: ", "Specs: ")}</dt><dd className="inline m-0 font-mono">{customBgmAudio.durationSec.toFixed(1)}s · {customBgmAudio.sampleRate}Hz · {customBgmAudio.receipt.channels}ch · {formatBytes(customBgmAudio.receipt.byteLength)}</dd></div>
              <div className="sm:col-span-2"><dt className="inline font-semibold text-fg">SHA-256: </dt><dd className="inline m-0 font-mono">{customBgmAudio.receipt.sha256Hex.slice(0, 24)}…</dd></div>
            </dl>
            <label htmlFor={`${baseId}-gain`} className="flex flex-wrap items-center gap-3 text-xs font-semibold text-fg">
              <span>{t(`BGM 볼륨 (${Math.round(customBgmAudio.gain * 100)}%)`, `BGM Level (${Math.round(customBgmAudio.gain * 100)}%)`)}</span>
              <input id={`${baseId}-gain`} data-testid="motion-flow-music-gain-slider" type="range" min={5} max={100} step={5} value={Math.round(customBgmAudio.gain * 100)} onChange={(event) => handleGainChange(Number(event.target.value) / 100)} className="min-h-11 w-44 accent-accent" />
            </label>
          </div>
        ) : null}

        <details data-testid="motion-flow-vertical-hooks-disclosure" className="group/hooks min-w-0 max-w-full rounded-xl border border-line bg-panel/60">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold text-fg [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-1.5">
              <Film size={14} className="shrink-0 text-accent" aria-hidden="true" />
              <span>{t("9:16 세로 숏폼 훅 미리보기", "9:16 Vertical Shorts Hook Preview")}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="rounded-full bg-card px-2 py-0.5 font-mono text-xs font-semibold text-fg-2 tabular-nums">
                {t(`${FLOW_SOCIAL_HOOKS_10.length}편`, `${FLOW_SOCIAL_HOOKS_10.length} reels`)}
              </span>
              <ChevronDown size={14} className="shrink-0 text-fg-3 transition-transform group-open/hooks:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </span>
          </summary>
          <ul
            data-testid="motion-flow-vertical-hooks-list"
            aria-label={t("9:16 세로 숏폼 훅 목록", "9:16 vertical shorts hook list")}
            className="m-0 flex min-w-0 max-w-full list-none snap-x snap-mandatory gap-2.5 overflow-x-auto border-t border-line p-3 overscroll-x-contain"
          >
            {FLOW_SOCIAL_HOOKS_10.map((hook) => {
              const isActive = activeHookId === hook.id;
              const posterFailed = failedHookPosters[hook.id] === true;
              const title = ko ? hook.titleKo : hook.titleEn;
              return (
                <li
                  key={hook.id}
                  data-testid={`motion-flow-vertical-hook-card-${hook.id}`}
                  className={`flex w-52 shrink-0 snap-start flex-col justify-between gap-2 rounded-2xl border p-2 transition-colors duration-150 motion-reduce:transition-none ${isActive ? "border-accent bg-panel" : "border-line bg-card"}`}
                >
                  <div className="space-y-1.5">
                    <div className="aspect-[9/16] w-full overflow-hidden rounded-lg border border-line bg-raised">
                      {isActive ? (
                        <video key={hook.id} data-testid={`motion-flow-vertical-hook-video-${hook.id}`} controls preload="none" playsInline poster={hook.poster} src={hook.src} aria-label={t(`${hook.titleKo} 9:16 숏폼 훅`, `${hook.titleEn} 9:16 vertical hook`)} className="block h-full w-full bg-canvas object-cover">
                          <track kind="captions" src={EMPTY_CAPTIONS_VTT} srcLang={ko ? "ko" : "en"} label={t("자막", "Captions")} />
                        </video>
                      ) : posterFailed ? (
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-raised px-2 text-center text-fg-2">
                          <Film size={18} aria-hidden="true" className="text-accent" />
                          <span className="text-xs font-semibold tabular-nums">{`9:16 · ${hook.durationSec}s`}</span>
                        </div>
                      ) : (
                        <img src={hook.poster} alt={t(`${hook.titleKo} 9:16 포스터`, `${hook.titleEn} 9:16 poster`)} width={480} height={854} loading="lazy" decoding="async" onError={() => setFailedHookPosters((prev) => (prev[hook.id] ? prev : { ...prev, [hook.id]: true }))} className="block h-full w-full object-cover" />
                      )}
                    </div>
                    <div className="flex min-w-0 items-center justify-between gap-1 px-0.5">
                      <strong className="min-w-0 truncate text-xs font-bold text-fg" title={title}>{title}</strong>
                      <span className="shrink-0 rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-xs font-bold text-accent tabular-nums">{`${hook.durationSec}s`}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      aria-pressed={isActive}
                      aria-label={isActive ? t(`${hook.titleKo} 9:16 훅 닫기`, `Close ${hook.titleEn} 9:16 hook`) : t(`${hook.titleKo} 9:16 훅 재생`, `Play ${hook.titleEn} 9:16 hook`)}
                      data-testid={`motion-flow-vertical-hook-toggle-${hook.id}`}
                      onClick={() => setActiveHookId((prev) => (prev === hook.id ? null : hook.id))}
                      className={`${HOOK_ACTION_CLASS} ${isActive ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent/60 hover:bg-raised"}`}
                    >
                      {isActive ? <X size={13} className="shrink-0" aria-hidden="true" /> : <Play size={13} className="shrink-0" aria-hidden="true" />}
                      <span className="truncate">{isActive ? t("닫기", "Close") : t("재생", "Play")}</span>
                    </button>
                    <a href={hook.src} download={`${hook.id}.mp4`} aria-label={t(`${hook.titleKo} MP4 저장`, `Download ${hook.titleEn} MP4`)} data-testid={`motion-flow-vertical-hook-download-${hook.id}`} className={`${HOOK_ACTION_CLASS} border-line bg-panel text-fg hover:border-accent/60 hover:bg-raised`}>
                      <Download size={13} className="shrink-0" aria-hidden="true" />
                      <span className="truncate">MP4</span>
                    </a>
                  </div>
                </li>
              );
            })}
          </ul>
        </details>

        <details data-testid="motion-flow-music-details" className="group/spec rounded-xl border border-line bg-panel/60">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold text-fg [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <span>{t("프롬프트 원문 · 4구간 무드 · FFmpeg · 오디오 규격", "Raw Prompt · Mood Arc · FFmpeg · Audio Specs")}</span>
            <ChevronDown size={14} className="shrink-0 text-fg-3 transition-transform group-open/spec:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <div className="grid gap-3 border-t border-line p-3">
            <div className="grid gap-2 sm:grid-cols-4" data-testid="motion-flow-music-arc-grid">
              {scorePlan.arcSegments.map((seg) => (
                <div key={seg.stage} className="rounded-xl border border-line bg-card p-2 tabular-nums">
                  <strong className="block text-fg">{t(seg.labelKo, seg.labelEn)} · {seg.startSec.toFixed(1)}–{seg.endSec.toFixed(1)}s</strong>
                  <span className="mt-0.5 block font-mono text-xs text-fg-2">{seg.mood}</span>
                </div>
              ))}
            </div>
            <pre data-testid="motion-flow-music-prompt-preview" className="m-0 overflow-x-auto overscroll-contain rounded-xl border border-line bg-card p-3 font-mono text-xs leading-relaxed text-fg whitespace-pre-wrap [overflow-wrap:anywhere]">
              <code>{scorePlan.promptEn}</code>
            </pre>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" data-testid="motion-flow-music-copy-ffmpeg-btn" onClick={() => void handleCopy("ffmpeg", scorePlan.ffmpegMasteringCommand, "-14 LUFS FFmpeg 명령을 복사했어요.", "Copied the -14 LUFS FFmpeg command.")} className={BTN_CLASS}>
                {copiedKey === "ffmpeg" ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                <span>{t("-14 LUFS FFmpeg 복사", "Copy -14 LUFS FFmpeg")}</span>
              </button>
              <span className="text-xs text-fg-2 tabular-nums">
                {t("MP3·WAV·OGG·M4A (20MB / 300초 · 세션 메모리 전용)", "MP3/WAV/OGG/M4A (<= 20 MB / 300s · session memory only)")}
              </span>
            </div>
          </div>
        </details>

        {errorMessage ? <p role="alert" data-testid="motion-flow-music-error" className="m-0 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 font-semibold text-danger">{errorMessage}</p> : null}
        {statusMessage ? <p role="status" aria-live="polite" data-testid="motion-flow-music-status" className="m-0 rounded-xl border border-line bg-panel px-3 py-2 font-semibold text-accent">{statusMessage}</p> : null}
      </div>
    </section>
  );
}
