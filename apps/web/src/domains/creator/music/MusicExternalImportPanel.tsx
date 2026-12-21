import {
  ChevronDown,
  ExternalLink,
  FileAudio,
  Music2,
  Plus,
  ShieldCheck,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useMemo, useState } from "react";

import {
  FLOW_MUSIC_16_CUES,
  getFlowMusicCueById,
  type FlowMusicCueTrack,
} from "@/shared/audio/flow-music-cue-catalog";
import { useI18n } from "@/shared/lib/i18n";

import type { LocalMusicTrack } from "./studio-music-client";
import type { MusicBrief } from "@toonstudio/contracts/studio-music";

import {
  findMusicProvider,
  MUSIC_PROVIDER_CATALOG,
  type MusicProviderId,
} from "./studio-music-provider-catalog";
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

const FLOW_CUE_MOOD_MAP: Readonly<Record<string, string>> = {
  "atelier-focus": "healing",
  "rofan-waltz": "royal",
  "murim-duel": "martial",
  "cyber-chase": "action",
  "school-breeze": "school",
  "noir-alley": "noir",
  "healing-cafe": "healing",
  "boss-climax": "epic",
  "sad-rain": "sad",
  "comedy-bounce": "comedy",
  "horror-corridor": "horror",
  "world-opening": "fantasy",
  "trailer-hook": "action",
  "ending-afterglow": "sad",
  "fantasy-library": "fantasy",
  "citypop-night": "office",
};

const FLOW_CUE_PURPOSE_MAP: Readonly<Record<string, string>> = {
  "trailer-hook": "trailer",
  "world-opening": "opening",
  "ending-afterglow": "ending",
};

function parseCueMidpointBpm(bpmRange: string): number {
  const parts = bpmRange
    .split(/[^0-9]+/u)
    .map((part) => Number.parseInt(part, 10))
    .filter((value) => Number.isFinite(value));
  if (parts.length === 0) return 96;
  const average = Math.round(parts.reduce((sum, value) => sum + value, 0) / parts.length);
  return Math.max(60, Math.min(180, average));
}

function buildFlowCueMusicBrief(
  cue: FlowMusicCueTrack,
  baseBrief: MusicBrief,
  ko: boolean,
): MusicBrief {
  const title = (ko ? cue.labelKo : cue.labelEn).trim().slice(0, 80);
  const defaultScene = ko
    ? `${cue.genreKo} · ${cue.instrumentsKo} (${cue.moodEn})`
    : `${cue.genreEn} · ${cue.instrumentsEn} (${cue.moodEn})`;
  const scene = (baseBrief.scene.trim() || defaultScene).slice(0, 600);
  const uniqueInstruments = Array.from(new Set(baseBrief.instruments)).slice(0, 4);
  return {
    ...baseBrief,
    title,
    scene,
    mood: FLOW_CUE_MOOD_MAP[cue.id] ?? "healing",
    purpose: FLOW_CUE_PURPOSE_MAP[cue.id] ?? "bgm",
    seconds: 30,
    bpm: parseCueMidpointBpm(cue.bpm),
    instruments: uniqueInstruments.length > 0 ? uniqueInstruments : ["piano", "strings"],
    vocals: false,
    lyrics: "",
    rightsConfirmed: true,
  };
}

const inputClass =
  "w-full min-h-11 rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-accent bg-accent px-4 py-2 text-sm font-semibold text-on-accent [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 hover:bg-accent/90 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 hover:border-accent/60 hover:bg-raised enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
const chipClass =
  "inline-flex min-h-11 items-center justify-center rounded-xl border px-3 py-2 text-xs font-semibold [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent";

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
  const [cueFilter, setCueFilter] = useState<FlowCueFilter>("all");
  const [cueQuery, setCueQuery] = useState("");
  const [selectedCueId, setSelectedCueId] = useState<string>(FLOW_MUSIC_16_CUES[0]!.id);
  const [showCueAudition, setShowCueAudition] = useState(false);
  const provider = useMemo(() => findMusicProvider(providerId), [providerId]);
  const selectedCue = useMemo(() => getFlowMusicCueById(selectedCueId), [selectedCueId]);

  const promoCueCount = useMemo(
    () => FLOW_MUSIC_16_CUES.filter((cue) => cue.promoFriendly).length,
    [],
  );
  const sceneCueCount = FLOW_MUSIC_16_CUES.length - promoCueCount;

  const filteredCues = useMemo(() => {
    const normalizedQuery = cueQuery.trim().toLowerCase();
    return FLOW_MUSIC_16_CUES.filter((cue) => {
      if (cueFilter === "promo" && !cue.promoFriendly) return false;
      if (cueFilter === "scene" && cue.promoFriendly) return false;
      if (!normalizedQuery) return true;
      const haystack = [
        cue.id,
        cue.labelKo,
        cue.labelEn,
        cue.genreKo,
        cue.genreEn,
        cue.instrumentsKo,
        cue.instrumentsEn,
        cue.bpm,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [cueFilter, cueQuery]);

  const importFlowCue = async (cue: FlowMusicCueTrack) => {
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

    setBusy(true);
    setImportingCueId(cue.id);
    try {
      let response: Response;
      try {
        response = await fetch(cue.src);
      } catch {
        throw new Error(
          t(
            `오프라인이거나 네트워크가 끊겨 ${cue.labelKo} 음원을 가져오지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.`,
            `Could not load ${cue.labelEn} while offline or disconnected. Check your connection and try again.`,
          ),
        );
      }
      if (!response.ok) {
        throw new Error(
          t(
            `${cue.labelKo} 음원을 불러오지 못했어요 (HTTP ${response.status}). 잠시 후 다시 시도해 주세요.`,
            `Could not load ${cue.labelEn} (HTTP ${response.status}). Please try again later.`,
          ),
        );
      }

      const audioBuffer = await response.arrayBuffer();
      const cueFile = new File([audioBuffer], `${cue.id}.mp3`, { type: "audio/mpeg" });
      const cueBrief = buildFlowCueMusicBrief(cue, brief, ko);
      const track = await importExternalMusicTrack(cueFile, "ace-step-local", cueBrief, ownerId);
      await onImport(track);
      onNotice(
        t(
          `Flow Music(Lyria 4) · ${cue.labelKo} 트랙을 검증해 이 기기 보관함에 추가했어요.`,
          `Verified and added Flow Music (Lyria 4) · ${cue.labelEn} to this device library.`,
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

  return (
    <section
      aria-labelledby="external-music-import-heading"
      className="space-y-4 rounded-3xl border border-line bg-card p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="external-music-import-heading" className="flex items-center gap-2 text-xl font-bold">
            <FileAudio size={20} aria-hidden /> 생성 결과 가져오기
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-fg-2">
            외부 서비스나 ACE-Step 로컬 CLI에서 만든 MP3·WAV를 검사한 뒤 기존 개인 보관함과 작품 BGM 흐름에 연결해요.
            ToonStudio가 외부 계정에 로그인하거나 유료 생성을 자동 실행하지는 않아요.
          </p>
        </div>
        <a
          href={provider.homeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line px-3 text-xs font-semibold hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent"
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
          <p className="text-xs text-fg-3">
            선택: {file.name} · {(file.size / 1024 / 1024).toFixed(1)}MB
          </p>
        ) : null}
        <p className="text-xs leading-5 text-fg-3">{provider.rightsNote}</p>

        <label className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-3 text-xs leading-5">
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

      <details
        open
        data-testid="flow-music-cue-deck"
        className="group border-t border-line pt-5"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-base font-bold text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span className="flex flex-wrap items-center gap-2">
            <Music2 size={18} className="text-accent" aria-hidden="true" />
            <span>{t("Flow Music (Lyria 4) 16종 즉시 추가", "Flow Music (Lyria 4) 16-Track Quick Add")}</span>
            <span className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
              -14 LUFS · 16
            </span>
          </span>
          <ChevronDown
            size={16}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>

        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label={t("Flow Music 16종 분위기 필터", "Filter Flow Music 16 cues")} className="flex flex-wrap gap-2">
              {(
                [
                  { id: "all", label: t(`전체 (${FLOW_MUSIC_16_CUES.length})`, `All (${FLOW_MUSIC_16_CUES.length})`) },
                  { id: "promo", label: t(`예고편·액션 (${promoCueCount})`, `Promo & Action (${promoCueCount})`) },
                  { id: "scene", label: t(`장면·감성 (${sceneCueCount})`, `Scene & Mood (${sceneCueCount})`) },
                ] as const
              ).map((item) => {
                const active = cueFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`flow-cue-filter-${item.id}`}
                    aria-pressed={active}
                    onClick={() => setCueFilter(item.id)}
                    className={`${chipClass} ${
                      active
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-canvas text-fg hover:border-accent/50 hover:bg-panel"
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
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

          {filteredCues.length > 0 ? (
            <ul
              data-testid="flow-music-cue-list"
              aria-label={t("Flow Music 16종 무드 목록", "Flow Music 16 mood cues")}
              className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-4"
            >
              {filteredCues.map((cue) => {
                const selected = cue.id === selectedCue.id;
                return (
                  <li key={cue.id}>
                    <button
                      type="button"
                      data-testid={`flow-cue-option-${cue.id}`}
                      aria-pressed={selected}
                      onClick={() => {
                        setSelectedCueId(cue.id);
                        onError("");
                      }}
                      className={`flex min-h-11 w-full flex-col justify-center gap-0.5 rounded-xl border px-3 py-2 text-left [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent ${
                        selected
                          ? "border-accent bg-accent/10 text-fg"
                          : "border-line bg-canvas text-fg hover:border-accent/50 hover:bg-panel"
                      }`}
                    >
                      <span className="text-xs font-bold">{t(cue.labelKo, cue.labelEn)}</span>
                      <span className="text-[11px] text-fg-3 tabular-nums">
                        {t(cue.genreKo, cue.genreEn)} · {cue.bpm} BPM
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="m-0 rounded-xl border border-dashed border-line px-3 py-4 text-center text-xs text-fg-3 [word-break:keep-all]">
              {t("조건에 맞는 무드가 없어요. 검색어를 지워 16종을 확인해 주세요.", "No moods match this filter. Clear search to view all 16 cues.")}
            </p>
          )}

          <div
            data-testid="flow-cue-active-bar"
            className="space-y-3 rounded-xl border border-line bg-canvas p-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-fg [word-break:keep-all]">
                    {t(selectedCue.labelKo, selectedCue.labelEn)}
                  </span>
                  <span className="rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-[11px] font-semibold text-accent tabular-nums">
                    {`Lyria 4 · ${selectedCue.lufsTarget} LUFS · ${selectedCue.bpm} BPM · ${selectedCue.durationSec}s`}
                  </span>
                </div>
                <p className="m-0 text-xs text-fg-2 [word-break:keep-all]">
                  {t(selectedCue.instrumentsKo, selectedCue.instrumentsEn)}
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
                  onClick={() => void importFlowCue(selectedCue)}
                  className={buttonClass}
                >
                  <Plus size={15} aria-hidden="true" />
                  <span>
                    {importingCueId === selectedCue.id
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
                {/* eslint-disable-next-line jsx-a11y/media-has-caption -- Instrumental Lyria 4 soundtrack cue without speech or lyrics. */}
                <audio
                  key={selectedCue.id}
                  data-testid="flow-cue-audition-audio"
                  controls
                  preload="none"
                  src={selectedCue.src}
                  aria-label={t(
                    `${selectedCue.labelKo} -14 LUFS 미리듣기`,
                    `Preview ${selectedCue.labelEn} -14 LUFS track`,
                  )}
                  className="w-full"
                />
              </div>
            ) : null}
          </div>
        </div>
      </details>
    </section>
  );
}
