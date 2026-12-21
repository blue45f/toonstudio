import { ChevronDown, ExternalLink, FileAudio, Music2, Plus, ShieldCheck, Volume2, VolumeX } from "lucide-react";
import { useMemo, useState } from "react";

import { FLOW_MUSIC_16_CUES, getFlowMusicCueById, type FlowMusicCueTrack } from "@/shared/audio/flow-music-cue-catalog";
import {
  FLOW_STEM_PACKS_4,
  FLOW_STINGERS_12,
  FLOW_VOCAL_OST_12,
  getFlowStingerById,
  getFlowVocalOstById,
  type FlowMusicStingerTrack,
  type FlowMusicVocalOstTrack,
} from "@/shared/audio/flow-music-suite-catalog";
import { useI18n } from "@/shared/lib/i18n";

import type { LocalMusicTrack } from "./studio-music-client";
import type { MusicBrief } from "@toonstudio/contracts/studio-music";

import { FlowMusicStemMixerDeck } from "./FlowMusicStemMixerDeck";
import { findMusicProvider, MUSIC_PROVIDER_CATALOG, type MusicProviderId } from "./studio-music-provider-catalog";
import { importExternalMusicTrack } from "./studio-music-import";
import { subStatusText } from "../status-i18n/studio-sub-status-i18n";
import { resolveStudioMusicPageError } from "../status-i18n/studio-producer-error-i18n";

interface MusicExternalImportPanelProps {
  readonly brief: MusicBrief;
  readonly ownerId: string;
  readonly trackCount: number;
  readonly disabled: boolean;
  readonly onImport: (track: LocalMusicTrack) => Promise<void>;
  readonly onNotice: (message: string) => void;
  readonly onError: (message: string) => void;
}

type FlowCueFilter = "all" | "promo" | "scene";
type FlowLibraryTab = "cues" | "vocal" | "stingers" | "stems";
type FlowStingerFilter = "all" | "stinger" | "ambience";
type FlowImportableItem =
  | { readonly kind: "cue"; readonly data: FlowMusicCueTrack }
  | { readonly kind: "vocal"; readonly data: FlowMusicVocalOstTrack }
  | { readonly kind: "stinger"; readonly data: FlowMusicStingerTrack };

interface TrackCardOption {
  readonly id: string;
  readonly testId: string;
  readonly title: string;
  readonly subtitle: string;
  readonly badge?: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
}

const CAPTION_TRACK_SRC = "data:text/vtt;charset=utf-8,WEBVTT";

const FLOW_CUE_MOOD_MAP: Readonly<Record<string, string>> = {
  "atelier-focus": "healing", "rofan-waltz": "royal", "murim-duel": "martial", "cyber-chase": "action",
  "school-breeze": "school", "noir-alley": "noir", "healing-cafe": "healing", "boss-climax": "epic",
  "sad-rain": "sad", "comedy-bounce": "comedy", "horror-corridor": "horror", "world-opening": "fantasy",
  "trailer-hook": "action", "ending-afterglow": "sad", "fantasy-library": "fantasy", "citypop-night": "office",
};

const FLOW_CUE_PURPOSE_MAP: Readonly<Record<string, string>> = {
  "trailer-hook": "trailer", "world-opening": "opening", "ending-afterglow": "ending",
};

const FLOW_VOCAL_MOOD_MAP: Readonly<Record<string, string>> = {
  "shonen-sky-op": "action", "rofan-starlight-ed": "royal", "tokyo-twilight-op": "youth",
  "cyber-overdrive-anthem": "action", "murim-moonblade-theme": "martial", "cafe-rainletter-song": "healing",
  "villain-throne-aria": "epic", "magical-ribbon-op": "fantasy", "seoul-midnight-citypop": "office",
  "dungeon-raid-guild-song": "hunter", "summer-coast-encore": "healing", "atelier-curtain-call": "sad",
};

const FLOW_STINGER_MOOD_MAP: Readonly<Record<string, string>> = {
  tension: "thriller", nostalgia: "sad", comedy: "comedy", mystery: "mystery", romance: "romance", triumph: "epic",
};

function parseCueMidpointBpm(bpmRange: string): number {
  const parts = bpmRange.split(/[^0-9]+/u).map((part) => Number.parseInt(part, 10)).filter(Number.isFinite);
  if (parts.length === 0) return 96;
  const average = Math.round(parts.reduce((sum, value) => sum + value, 0) / parts.length);
  return Math.max(60, Math.min(180, average));
}

function buildFlowItemMusicBrief(item: FlowImportableItem, baseBrief: MusicBrief, ko: boolean): MusicBrief {
  const uniqueInstruments = Array.from(new Set(baseBrief.instruments)).slice(0, 4);
  const instruments = uniqueInstruments.length > 0 ? uniqueInstruments : ["piano", "strings"];
  const title = (ko ? item.data.labelKo : item.data.labelEn).trim().slice(0, 80);

  if (item.kind === "cue") {
    const cue = item.data;
    const defaultScene = ko ? `${cue.genreKo} · ${cue.instrumentsKo} (${cue.moodEn})` : `${cue.genreEn} · ${cue.instrumentsEn} (${cue.moodEn})`;
    return {
      ...baseBrief, title, scene: (baseBrief.scene.trim() || defaultScene).slice(0, 600),
      mood: FLOW_CUE_MOOD_MAP[cue.id] ?? "healing", purpose: FLOW_CUE_PURPOSE_MAP[cue.id] ?? "bgm",
      seconds: 30, bpm: parseCueMidpointBpm(cue.bpm), instruments, vocals: false, lyrics: "", rightsConfirmed: true,
    };
  }
  if (item.kind === "vocal") {
    const vocal = item.data;
    const defaultScene = ko ? `${vocal.roleKo} · 보컬 OST (${vocal.langTag})` : `${vocal.roleEn} · Vocal OST (${vocal.langTag})`;
    const purpose = vocal.id.endsWith("-op")
      ? "opening"
      : vocal.id.endsWith("-ed") || vocal.id === "summer-coast-encore" || vocal.id === "atelier-curtain-call"
        ? "ending"
        : "ost";
    const lyricsLanguage = vocal.langTag.startsWith("JA") ? "ja" : vocal.langTag === "EN" ? "en" : "ko";
    const fallbackLyrics = ko ? `[보컬 OST] ${vocal.labelKo} (${vocal.langTag})` : `[Vocal OST] ${vocal.labelEn} (${vocal.langTag})`;
    return {
      ...baseBrief, title, scene: (baseBrief.scene.trim() || defaultScene).slice(0, 600),
      mood: FLOW_VOCAL_MOOD_MAP[vocal.id] ?? "epic", purpose, seconds: 45,
      bpm: parseCueMidpointBpm(vocal.bpm), instruments, vocals: true,
      lyrics: (baseBrief.lyrics.trim() || fallbackLyrics).slice(0, 1200), lyricsLanguage, rightsConfirmed: true,
    };
  }
  const stinger = item.data;
  const defaultScene = ko
    ? `${stinger.kind === "stinger" ? "컷 전환 징글" : "공간 환경음"} · ${stinger.labelKo}`
    : `${stinger.kind === "stinger" ? "Cut Stinger" : "Spatial Ambience"} · ${stinger.labelEn}`;
  return {
    ...baseBrief, title, scene: (baseBrief.scene.trim() || defaultScene).slice(0, 600),
    mood: stinger.moodTag ? (FLOW_STINGER_MOOD_MAP[stinger.moodTag] ?? "healing") : "healing",
    purpose: stinger.kind === "stinger" ? "trailer" : "bgm",
    seconds: stinger.kind === "stinger" ? 15 : 30, bpm: stinger.kind === "stinger" ? 110 : 80,
    instruments, vocals: false, lyrics: "", rightsConfirmed: true,
  };
}

const motionCls =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent";
const inputClass =
  "w-full min-h-11 rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";
const buttonClass =
  `inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-accent bg-accent px-4 py-2 text-sm font-semibold text-on-accent [word-break:keep-all] hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-50 ${motionCls}`;
const secondaryButtonClass =
  `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg [word-break:keep-all] hover:border-accent/60 hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50 ${motionCls}`;
const chipClass =
  `inline-flex min-h-11 items-center justify-center rounded-xl border px-3 py-2 text-xs font-semibold [word-break:keep-all] tabular-nums ${motionCls}`;
const optionCardClass =
  `flex min-h-11 w-full flex-col justify-center gap-0.5 rounded-xl border px-3 py-2 text-left [word-break:keep-all] ${motionCls}`;
const chipTone = (active: boolean) =>
  active ? "border-accent bg-accent text-on-accent" : "border-line bg-canvas text-fg hover:border-accent/50 hover:bg-panel";

export function MusicExternalImportPanel({
  brief,
  ownerId,
  trackCount,
  disabled,
  onImport,
  onNotice,
  onError,
}: MusicExternalImportPanelProps) {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const t = (koText: string, enText: string) => (ko ? koText : enText);

  const [providerId, setProviderId] = useState<MusicProviderId>("ace-step-local");
  const [file, setFile] = useState<File | null>(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [importingCueId, setImportingCueId] = useState<string | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [libraryTab, setLibraryTab] = useState<FlowLibraryTab>("cues");
  const [cueFilter, setCueFilter] = useState<FlowCueFilter>("all");
  const [stingerFilter, setStingerFilter] = useState<FlowStingerFilter>("all");
  const [cueQuery, setCueQuery] = useState("");
  const [selectedCueId, setSelectedCueId] = useState<string>(FLOW_MUSIC_16_CUES[0]!.id);
  const [selectedVocalId, setSelectedVocalId] = useState<string>(FLOW_VOCAL_OST_12[0]!.id);
  const [selectedStingerId, setSelectedStingerId] = useState<string>(FLOW_STINGERS_12[0]!.id);
  const [showCueAudition, setShowCueAudition] = useState(false);

  const provider = useMemo(() => findMusicProvider(providerId), [providerId]);
  const selectedCue = useMemo(() => getFlowMusicCueById(selectedCueId), [selectedCueId]);
  const selectedVocal = useMemo(() => getFlowVocalOstById(selectedVocalId), [selectedVocalId]);
  const selectedStinger = useMemo(() => getFlowStingerById(selectedStingerId), [selectedStingerId]);
  const activeImportableItem: FlowImportableItem = useMemo(
    () =>
      libraryTab === "vocal"
        ? { kind: "vocal", data: selectedVocal }
        : libraryTab === "stingers"
          ? { kind: "stinger", data: selectedStinger }
          : { kind: "cue", data: selectedCue },
    [libraryTab, selectedCue, selectedStinger, selectedVocal],
  );

  const promoCueCount = useMemo(() => FLOW_MUSIC_16_CUES.filter((cue) => cue.promoFriendly).length, []);
  const sceneCueCount = FLOW_MUSIC_16_CUES.length - promoCueCount;
  const cutStingerCount = useMemo(() => FLOW_STINGERS_12.filter((item) => item.kind === "stinger").length, []);
  const ambienceCount = FLOW_STINGERS_12.length - cutStingerCount;

  const filteredCues = useMemo(() => {
    const normalizedQuery = cueQuery.trim().toLowerCase();
    return FLOW_MUSIC_16_CUES.filter((cue) => {
      if (cueFilter === "promo" && !cue.promoFriendly) return false;
      if (cueFilter === "scene" && cue.promoFriendly) return false;
      if (!normalizedQuery) return true;
      return [cue.id, cue.labelKo, cue.labelEn, cue.genreKo, cue.genreEn, cue.instrumentsKo, cue.instrumentsEn, cue.bpm]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery);
    });
  }, [cueFilter, cueQuery]);

  const filteredStingers = useMemo(
    () => (stingerFilter === "all" ? FLOW_STINGERS_12 : FLOW_STINGERS_12.filter((item) => item.kind === stingerFilter)),
    [stingerFilter],
  );

  const importFlowCue = async (item: FlowImportableItem) => {
    if (disabled || busy) return;
    onError("");
    if (!ownerId) {
      onError(subStatusText("studio.subStatus.musicExt.loginRequired", "외부 음원을 개인 보관함에 넣으려면 먼저 로그인해 주세요."));
      return;
    }
    if (trackCount >= 20) {
      onError(subStatusText("studio.subStatus.musicExt.storageFull", "보관함은 최대 20곡이에요. 기존 음원을 다운로드한 뒤 삭제해 공간을 확보해 주세요."));
      return;
    }

    const { id, src, labelKo, labelEn } = item.data;
    setBusy(true);
    setImportingCueId(id);
    try {
      let response: Response;
      try {
        response = await fetch(src);
      } catch {
        throw new Error(
          t(
            `오프라인이거나 네트워크가 끊겨 ${labelKo} 음원을 가져오지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.`,
            `Could not load ${labelEn} while offline or disconnected. Check your connection and try again.`,
          ),
        );
      }
      if (!response.ok) {
        throw new Error(
          t(
            `${labelKo} 음원을 불러오지 못했어요 (HTTP ${response.status}). 잠시 후 다시 시도해 주세요.`,
            `Could not load ${labelEn} (HTTP ${response.status}). Please try again later.`,
          ),
        );
      }
      const audioBuffer = await response.arrayBuffer();
      const cueFile = new File([audioBuffer], `${id}.mp3`, { type: "audio/mpeg" });
      const cueBrief = buildFlowItemMusicBrief(item, brief, ko);
      const track = await importExternalMusicTrack(cueFile, "ace-step-local", cueBrief, ownerId);
      await onImport(track);
      onNotice(
        t(
          `Flow Music(Lyria 4) · ${labelKo} 트랙을 검증해 이 기기 보관함에 추가했어요.`,
          `Verified and added Flow Music (Lyria 4) · ${labelEn} to this device library.`,
        ),
      );
    } catch (reason) {
      onError(
        resolveStudioMusicPageError(reason)
          ?? (reason instanceof Error
            ? reason.message
            : t("Flow Music 트랙을 보관함에 추가하지 못했어요.", "Could not add the Flow Music track to your library.")),
      );
    } finally {
      setBusy(false);
      setImportingCueId(null);
    }
  };

  const importTrack = async () => {
    if (disabled || busy) return;
    onError("");
    if (!ownerId) {
      onError(subStatusText("studio.subStatus.musicExt.loginRequired", "외부 음원을 개인 보관함에 넣으려면 먼저 로그인해 주세요."));
      return;
    }
    if (trackCount >= 20) {
      onError(subStatusText("studio.subStatus.musicExt.storageFull", "보관함은 최대 20곡이에요. 기존 음원을 다운로드한 뒤 삭제해 공간을 확보해 주세요."));
      return;
    }
    if (!file) {
      onError(subStatusText("studio.subStatus.musicExt.fileRequired", "가져올 MP3 또는 WAV 파일을 선택해 주세요."));
      return;
    }
    if (!rightsConfirmed) {
      onError(subStatusText("studio.subStatus.musicExt.rightsRequired", "입력 자료 권리와 공급자 이용 조건을 확인해 주세요."));
      return;
    }

    setBusy(true);
    try {
      const track = await importExternalMusicTrack(file, providerId, brief, ownerId);
      await onImport(track);
      setFile(null);
      setRightsConfirmed(false);
      setFileInputKey((value) => value + 1);
      onNotice(subStatusText("studio.subStatus.musicExt.saved", { provider: provider.name }, "{provider} 결과를 검증해 이 기기 보관함에 저장했어요."));
    } catch (reason) {
      onError(resolveStudioMusicPageError(reason) ?? (reason instanceof Error ? reason.message : subStatusText("studio.subStatus.musicExt.importFailed", "외부 음원을 가져오지 못했어요.")));
    } finally {
      setBusy(false);
    }
  };

  const listMeta =
    libraryTab === "vocal"
      ? {
          testId: "flow-vocal-list",
          ariaLabel: t("Flow Music 보컬 OST 12곡", "Flow Music 12 Vocal OST tracks"),
          items: FLOW_VOCAL_OST_12.map<TrackCardOption>((track) => ({
            id: track.id,
            testId: `flow-vocal-option-${track.id}`,
            title: t(track.labelKo, track.labelEn),
            subtitle: `${t(track.roleKo, track.roleEn)} · ${track.bpm} BPM`,
            badge: track.langTag,
            selected: track.id === selectedVocal.id,
            onSelect: () => { setSelectedVocalId(track.id); onError(""); },
          })),
        }
      : libraryTab === "stingers"
        ? {
            testId: "flow-stinger-list",
            ariaLabel: t("Flow Music 징글·환경음 12종", "Flow Music 12 stingers and ambience"),
            items: filteredStingers.map<TrackCardOption>((item) => ({
              id: item.id,
              testId: `flow-stinger-option-${item.id}`,
              title: t(item.labelKo, item.labelEn),
              subtitle: `${item.kind === "stinger" ? t("징글", "Stinger") : t("환경음", "Ambience")} · ${item.durationSec}s`,
              selected: item.id === selectedStinger.id,
              onSelect: () => { setSelectedStingerId(item.id); onError(""); },
            })),
          }
        : {
            testId: "flow-music-cue-list",
            ariaLabel: t("Flow Music 16종 무드 목록", "Flow Music 16 mood cues"),
            items: filteredCues.map<TrackCardOption>((cue) => ({
              id: cue.id,
              testId: `flow-cue-option-${cue.id}`,
              title: t(cue.labelKo, cue.labelEn),
              subtitle: `${t(cue.genreKo, cue.genreEn)} · ${cue.bpm} BPM`,
              selected: cue.id === selectedCue.id,
              onSelect: () => { setSelectedCueId(cue.id); onError(""); },
            })),
          };

  const totalLibraryCount =
    FLOW_MUSIC_16_CUES.length + FLOW_VOCAL_OST_12.length + FLOW_STINGERS_12.length + FLOW_STEM_PACKS_4.length;

  return (
    <section
      aria-labelledby="external-music-import-heading"
      className="space-y-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="external-music-import-heading" className="flex items-center gap-2 text-xl font-bold [word-break:keep-all]">
            <FileAudio size={20} aria-hidden /> 생성 결과 가져오기
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2 [word-break:keep-all]">
            외부 서비스나 ACE-Step 로컬 CLI에서 만든 MP3·WAV를 검사한 뒤 기존 개인 보관함과 작품 BGM 흐름에 연결해요.
            ToonStudio가 외부 계정에 로그인하거나 유료 생성을 자동 실행하지는 않아요.
          </p>
        </div>
        <a
          href={provider.homeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-semibold transition-colors duration-150 hover:bg-panel motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-accent"
        >
          {provider.name}<ExternalLink size={14} aria-hidden />
        </a>
      </div>

      <fieldset disabled={disabled || busy} className="space-y-4 disabled:opacity-70">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-2 text-xs font-medium">
            생성 공급자
            <select
              className={inputClass}
              value={providerId}
              onChange={(event) => {
                setProviderId(event.target.value as MusicProviderId);
                setRightsConfirmed(false);
                onError("");
              }}
            >
              {MUSIC_PROVIDER_CATALOG.map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.name}</option>
              ))}
            </select>
          </label>
          <label className="space-y-2 text-xs font-medium">
            MP3 또는 WAV · 최대 20MB
            <input
              key={fileInputKey}
              className={inputClass}
              type="file"
              accept=".mp3,.wav,audio/mpeg,audio/wav,audio/x-wav"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setRightsConfirmed(false);
                onError("");
              }}
            />
          </label>
        </div>

        {file ? (
          <p className="text-xs text-fg-3 tabular-nums">
            선택: {file.name} · {(file.size / 1024 / 1024).toFixed(1)}MB
          </p>
        ) : null}
        <p className="text-xs leading-5 text-fg-3 [word-break:keep-all]">{provider.rightsNote}</p>

        <label className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-3 text-xs leading-5 [word-break:keep-all]">
          <input
            type="checkbox"
            className="mt-1"
            checked={rightsConfirmed}
            onChange={(event) => setRightsConfirmed(event.target.checked)}
          />
          <span>
            이 파일과 입력 자료를 쓸 권한이 있고, 생성할 때의 공급자 플랜과 다운로드, 상업 이용 조건을 직접 확인했어요.
          </span>
        </label>

        <button
          type="button"
          className={buttonClass}
          disabled={disabled || busy || !ownerId || !file || !rightsConfirmed || trackCount >= 20}
          onClick={() => void importTrack()}
        >
          <ShieldCheck size={16} aria-hidden />
          {busy ? subStatusText("studio.subStatus.musicExt.verifying", "검증·저장 중…") : "검증 후 보관함에 가져오기"}
        </button>
      </fieldset>

      <details open data-testid="flow-music-cue-deck" className="group border-t border-line pt-5">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-base font-bold text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span className="flex flex-wrap items-center gap-2">
            <Music2 size={18} className="text-accent" aria-hidden="true" />
            <span>{t("Flow Music (Lyria 4) 내장 라이브러리", "Flow Music (Lyria 4) Built-in Library")}</span>
            <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
              {`-14 LUFS · ${totalLibraryCount}`}
            </span>
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>

        <div className="mt-4 space-y-4">
          <div role="tablist" aria-label={t("Flow Music 카테고리 선택", "Flow Music categories")} className="flex flex-wrap gap-2">
            {(
              [
                { id: "cues", label: t(`장면 BGM ${FLOW_MUSIC_16_CUES.length}`, `Scene BGM ${FLOW_MUSIC_16_CUES.length}`) },
                { id: "vocal", label: t(`보컬 OST ${FLOW_VOCAL_OST_12.length}`, `Vocal OST ${FLOW_VOCAL_OST_12.length}`) },
                { id: "stingers", label: t(`징글·환경음 ${FLOW_STINGERS_12.length}`, `Stingers & Air ${FLOW_STINGERS_12.length}`) },
                { id: "stems", label: t(`4스템 믹서 ${FLOW_STEM_PACKS_4.length}`, `4-Stem Mixer ${FLOW_STEM_PACKS_4.length}`) },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={libraryTab === tab.id}
                data-testid={`flow-library-tab-${tab.id}`}
                onClick={() => { setLibraryTab(tab.id); setShowCueAudition(false); onError(""); }}
                className={`${chipClass} ${chipTone(libraryTab === tab.id)}`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {libraryTab === "stems" ? (
            <FlowMusicStemMixerDeck />
          ) : (
            <>
              {libraryTab === "cues" ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div role="group" aria-label={t("Flow Music 16종 분위기 필터", "Filter Flow Music 16 cues")} className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: "all", label: t(`전체 (${FLOW_MUSIC_16_CUES.length})`, `All (${FLOW_MUSIC_16_CUES.length})`) },
                        { id: "promo", label: t(`예고편·액션 (${promoCueCount})`, `Promo & Action (${promoCueCount})`) },
                        { id: "scene", label: t(`장면·감성 (${sceneCueCount})`, `Scene & Mood (${sceneCueCount})`) },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        data-testid={`flow-cue-filter-${item.id}`}
                        aria-pressed={cueFilter === item.id}
                        onClick={() => setCueFilter(item.id)}
                        className={`${chipClass} ${chipTone(cueFilter === item.id)}`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <input
                    type="search"
                    data-testid="flow-cue-search"
                    value={cueQuery}
                    onChange={(event) => setCueQuery(event.target.value)}
                    aria-label={t("Flow Music 16종 무드 검색", "Search Flow Music 16 moods")}
                    placeholder={t("무드·장르·악기 검색", "Search mood, genre, instrument")}
                    className="min-h-11 w-full rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-56"
                  />
                </div>
              ) : null}

              {libraryTab === "stingers" ? (
                <div role="group" aria-label={t("징글·환경음 필터", "Filter stingers and ambience")} className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: "all", label: t(`전체 (${FLOW_STINGERS_12.length})`, `All (${FLOW_STINGERS_12.length})`) },
                      { id: "stinger", label: t(`징글 (${cutStingerCount})`, `Stingers (${cutStingerCount})`) },
                      { id: "ambience", label: t(`환경음 (${ambienceCount})`, `Ambience (${ambienceCount})`) },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`flow-stinger-filter-${item.id}`}
                      aria-pressed={stingerFilter === item.id}
                      onClick={() => setStingerFilter(item.id)}
                      className={`${chipClass} ${chipTone(stingerFilter === item.id)}`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              ) : null}

              {listMeta.items.length > 0 ? (
                <ul data-testid={listMeta.testId} aria-label={listMeta.ariaLabel} className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-4">
                  {listMeta.items.map((option) => (
                    <li key={option.id}>
                      <button
                        type="button"
                        data-testid={option.testId}
                        aria-pressed={option.selected}
                        onClick={option.onSelect}
                        className={`${optionCardClass} ${option.selected ? "border-accent bg-accent-soft text-fg" : "border-line bg-canvas text-fg hover:border-accent/50 hover:bg-panel"}`}
                      >
                        <span className="flex items-center justify-between gap-1.5 text-xs font-bold">
                          <span>{option.title}</span>
                          {option.badge ? (
                            <span className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] font-semibold text-accent">
                              {option.badge}
                            </span>
                          ) : null}
                        </span>
                        <span className="text-[11px] text-fg-3 tabular-nums">{option.subtitle}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 rounded-xl border border-dashed border-line px-3 py-4 text-center text-xs text-fg-3 [word-break:keep-all]">
                  {t("조건에 맞는 무드가 없어요. 검색어를 지워 16종을 확인해 주세요.", "No moods match this filter. Clear search to view all 16 cues.")}
                </p>
              )}

              <div data-testid="flow-cue-active-bar" className="space-y-3 rounded-xl border border-line bg-canvas p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-fg [word-break:keep-all]">
                        {t(activeImportableItem.data.labelKo, activeImportableItem.data.labelEn)}
                      </span>
                      <span className="rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
                        {activeImportableItem.kind === "cue"
                          ? `Lyria 4 · ${activeImportableItem.data.lufsTarget} LUFS · ${activeImportableItem.data.bpm} BPM · ${activeImportableItem.data.durationSec}s`
                          : activeImportableItem.kind === "vocal"
                            ? `Lyria 4 · ${activeImportableItem.data.lufsTarget} LUFS · ${activeImportableItem.data.bpm} BPM · ${activeImportableItem.data.durationSec}s · ${activeImportableItem.data.langTag}`
                            : `Lyria 4 · ${activeImportableItem.data.lufsTarget} LUFS · ${activeImportableItem.data.durationSec}s`}
                      </span>
                    </div>
                    <p className="m-0 text-xs text-fg-2 [word-break:keep-all]">
                      {activeImportableItem.kind === "cue"
                        ? t(activeImportableItem.data.instrumentsKo, activeImportableItem.data.instrumentsEn)
                        : activeImportableItem.kind === "vocal"
                          ? t(activeImportableItem.data.roleKo, activeImportableItem.data.roleEn)
                          : activeImportableItem.data.kind === "stinger"
                            ? t("컷 전환 징글 · -14 LUFS", "Cut Stinger · -14 LUFS")
                            : t("공간 환경음 · -14 LUFS", "Spatial Ambience · -14 LUFS")}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="flow-cue-audition-btn"
                      aria-pressed={showCueAudition}
                      onClick={() => setShowCueAudition((open) => !open)}
                      className={secondaryButtonClass}
                    >
                      {showCueAudition ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                      <span>{showCueAudition ? t("미리듣기 닫기", "Hide preview") : t("트랙 미리듣기", "Preview track")}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="flow-cue-add-btn"
                      disabled={disabled || busy || !ownerId || trackCount >= 20}
                      onClick={() => void importFlowCue(activeImportableItem)}
                      className={buttonClass}
                    >
                      <Plus size={15} aria-hidden="true" />
                      <span>
                        {importingCueId === activeImportableItem.data.id
                          ? t("검증·추가 중…", "Verifying & adding…")
                          : t("라이브러리에 바로 추가", "Add to library now")}
                      </span>
                    </button>
                  </div>
                </div>

                {!ownerId ? (
                  <p className="m-0 text-xs text-fg-3 [word-break:keep-all]">
                    {t("로그인하면 선택한 트랙을 이 기기 보관함에 바로 추가할 수 있어요.", "Sign in to add the selected track directly to this device library.")}
                  </p>
                ) : trackCount >= 20 ? (
                  <p className="m-0 text-xs text-fg-3 [word-break:keep-all]">
                    {t("보관함이 20곡으로 가득 찼어요. 기존 곡을 정리한 뒤 추가해 주세요.", "Library is full (20 tracks). Remove an existing track first.")}
                  </p>
                ) : null}

                {showCueAudition ? (
                  <div data-testid="flow-cue-audition-player" className="border-t border-line pt-3">
                    <audio
                      key={`${activeImportableItem.kind}-${activeImportableItem.data.id}`}
                      data-testid="flow-cue-audition-audio"
                      controls
                      preload="none"
                      src={activeImportableItem.data.src}
                      aria-label={t(
                        `${activeImportableItem.data.labelKo} -14 LUFS 미리듣기`,
                        `Preview ${activeImportableItem.data.labelEn} -14 LUFS track`,
                      )}
                      className="w-full"
                    >
                      <track kind="captions" src={CAPTION_TRACK_SRC} srcLang={ko ? "ko" : "en"} label={t("자막", "Captions")} />
                    </audio>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>
      </details>
    </section>
  );
}
