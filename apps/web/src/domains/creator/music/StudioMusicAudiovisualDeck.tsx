import { ChevronDown, Film, Headphones, Volume1, Volume2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";

import {
  findStudioAudiovisualArtwork,
  GEMINI_ULTRA_AUDIOVISUAL_8,
  STUDIO_AUDIOVISUAL_PRESETS_6,
  type StudioAudiovisualPreset,
} from "@/shared/audio/studio-audiovisual-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { playSfx } from "@/shared/fx";
import { useI18n } from "@/shared/lib/i18n";
import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { MusicStatus } from "@toonstudio/contracts/studio-music";

const FULL_GAIN_VOLUME = 1.0;
const DUCKED_GAIN_VOLUME = 0.35;
const SILENT_CAPTION_VTT = "data:text/vtt;charset=utf-8,WEBVTT";

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";

export interface StudioMusicVisualHeroProps {
  readonly starterCount: number;
}

/**
 * 스튜디오 음악 페이지 시각 우선 히어로.
 * <h1>은 상위 StudioMusicPage 헤더가 소유하고, AtelierPageVisualHero는 <h2>를 렌더한다.
 */
export function StudioMusicVisualHero({ starterCount }: StudioMusicVisualHeroProps) {
  const bt = useBilingual("StudioMusicPage");
  return (
    <AtelierPageVisualHero
      testId="studio-music-visual-hero"
      imageSrc="/brand/atelier-page-heroes/hero-studio-music.webp"
      imageAlt={bt("웹툰 오리지널 OST·폴리·더킹 믹싱 스튜디오 일러스트", "Webtoon original OST, foley, and ducking studio illustration")}
      title={bt("장면에 맞는 오리지널 OST", "Original OST for your scene")}
      subtitle={bt("보컬 OST부터 장면 BGM까지 한 화면에서 만들어요.", "Score vocal OSTs and scene BGM in one workspace.")}
      chips={[
        { label: bt("애니 OST 스타터", "OST starters"), value: String(starterCount) },
        { label: bt("시청각 프리셋", "AV presets"), value: String(STUDIO_AUDIOVISUAL_PRESETS_6.length) },
        { label: bt("대사 더킹 기준", "Dialogue duck"), value: "-9 dB" },
      ]}
      disclosureLabel={bt("제작 도구 구성 · 안내", "Toolkit overview & guide")}
      disclosureCount={4}
    >
      <ul
        className="m-0 flex list-none flex-wrap gap-2 p-0 text-xs text-fg-2"
        aria-label={bt("제작 도구 구성", "What's included")}
      >
        <li className="rounded-full border border-line bg-canvas px-3 py-1">
          {bt("7개 애니 OST 스타터", "7 anime OST starters")}
        </li>
        <li className="rounded-full border border-line bg-canvas px-3 py-1">
          {bt("OP · ED · 캐릭터 · 배틀 테마", "OP · ED · character · battle themes")}
        </li>
        <li className="rounded-full border border-line bg-canvas px-3 py-1">
          {bt("보컬 스타일 + AI 가사", "Vocal styles + AI lyrics")}
        </li>
        <li className="rounded-full border border-line bg-canvas px-3 py-1">Eleven Music v2.5</li>
      </ul>
      <p className="m-0 text-xs leading-relaxed text-fg-3">
        {bt(
          "오프닝·엔딩 보컬부터 장면 BGM까지 작품 감정에 맞는 오리지널 OST를 설계해요.",
          "Design an original vocal OST or scene BGM matched to your webtoon's emotion.",
        )}
      </p>
    </AtelierPageVisualHero>
  );
}

/**
 * 시각 우선 OST · Foley · -9 dB 더킹 청음 데크.
 * 초기 마운트 시 <audio>/<video>를 생성하지 않으며 클릭 시 preload="none"으로 마운트한다.
 */
export function StudioMusicAudiovisualDeck() {
  const bt = useBilingual("StudioMusicPage");
  const lang = useI18n((state) => state.lang);
  const isEn = !lang.toLowerCase().startsWith("ko");

  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    () => STUDIO_AUDIOVISUAL_PRESETS_6[0]?.id ?? "preset-foley-turn",
  );
  const [audioOpen, setAudioOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [ducked, setDucked] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const activePreset = useMemo<StudioAudiovisualPreset>(
    () =>
      STUDIO_AUDIOVISUAL_PRESETS_6.find((preset) => preset.id === selectedPresetId) ??
      STUDIO_AUDIOVISUAL_PRESETS_6[0]!,
    [selectedPresetId],
  );
  const activeArtwork = useMemo(
    () => findStudioAudiovisualArtwork(activePreset.artworkId),
    [activePreset.artworkId],
  );

  const liveVolume = ducked ? DUCKED_GAIN_VOLUME : FULL_GAIN_VOLUME;

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = liveVolume;
    }
  }, [audioOpen, liveVolume, activePreset.id]);

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const next = STUDIO_AUDIOVISUAL_PRESETS_6.find((item) => item.id === presetId);
    if (!next?.videoSrc) {
      setVideoOpen(false);
    }
  };

  const captionLang = isEn ? "en" : "ko";
  const captionLabel = bt("자막", "Captions");

  return (
    <section
      data-testid="studio-music-audiovisual-deck"
      aria-label={bt("시청각 OST·폴리·더킹 청음 데크", "Audiovisual OST, Foley & Ducking Audition Deck")}
      className="space-y-4 rounded-2xl border border-line bg-card p-4 sm:p-5 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <AudioSpectrumMeter
            mode="ost"
            size="compact"
            bars={12}
            bpm={124}
            active={audioOpen || videoOpen}
          />
          <div className="min-w-0">
            <h2 className="text-base font-bold text-fg">
              {bt("OST · 폴리 · -9 dB 더킹 청음 데크", "OST · Foley · -9 dB Ducking Audition Deck")}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <span className="rounded-full border border-line bg-panel px-2.5 py-1 font-mono font-semibold text-fg-2">
            {`${activePreset.loudnessLufs} LUFS`}
          </span>
          <span
            data-testid="music-av-duck-readout"
            className={cn(
              "rounded-full border px-2.5 py-1 font-mono font-semibold",
              ducked
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-panel text-fg-2",
            )}
          >
            {ducked
              ? bt(`35% · ${activePreset.duckingDb} dB 적용`, `35% · ${activePreset.duckingDb} dB Duck`)
              : bt("100% · 0 dB 원음", "100% · 0 dB Full")}
          </span>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div className="space-y-3 rounded-xl border border-line bg-panel/60 p-3">
          <div className="overflow-hidden rounded-lg border border-line bg-canvas">
            <img
              src={activeArtwork.src}
              alt={isEn ? activeArtwork.titleEn : activeArtwork.titleKo}
              width={activeArtwork.width}
              height={activeArtwork.height}
              loading="lazy"
              decoding="async"
              className="aspect-video w-full object-cover"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-bold text-fg">
              {isEn ? activePreset.titleEn : activePreset.titleKo}
            </span>
            <span className="rounded-full border border-accent/40 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent">
              {isEn ? activePreset.badgeEn : activePreset.badgeKo}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="music-av-audition-toggle"
              aria-expanded={audioOpen}
              onClick={() => setAudioOpen((open) => !open)}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none",
                FOCUS_RING,
                audioOpen
                  ? "border-accent bg-accent text-on-accent"
                  : "border-accent bg-accent-soft text-accent hover:bg-accent/15",
              )}
            >
              <Headphones size={15} aria-hidden="true" />
              <span>
                {audioOpen
                  ? bt("실음원 닫기", "Hide audio")
                  : isEn
                    ? activePreset.audioLabelEn
                    : activePreset.audioLabelKo}
              </span>
            </button>

            <button
              type="button"
              data-testid="music-av-duck-toggle"
              aria-pressed={ducked}
              onClick={() => setDucked((prev) => !prev)}
              className={cn(
                "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold tabular-nums transition-colors motion-reduce:transition-none",
                FOCUS_RING,
                ducked
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg hover:bg-raised",
              )}
            >
              {ducked ? <Volume1 size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
              <span>{bt("대사 -9 dB 더킹", "Dialogue -9 dB Duck")}</span>
            </button>

            {activePreset.videoSrc ? (
              <button
                type="button"
                data-testid="music-av-video-toggle"
                aria-expanded={videoOpen}
                onClick={() => setVideoOpen((open) => !open)}
                className={cn(
                  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none",
                  FOCUS_RING,
                  videoOpen
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg hover:bg-raised",
                )}
              >
                <Film size={15} aria-hidden="true" />
                <span>{videoOpen ? bt("영상 스터디 닫기", "Hide study clip") : bt("영상 스터디 보기", "Preview study clip")}</span>
              </button>
            ) : null}
          </div>

          {audioOpen ? (
            <div
              data-testid="music-av-audio-player"
              className="rounded-xl border border-line bg-card p-2.5"
            >
              <audio
                key={activePreset.id}
                ref={audioRef}
                data-testid="music-av-audition-audio"
                data-volume={liveVolume.toFixed(2)}
                controls
                preload="none"
                src={activePreset.audioSrc}
                aria-label={isEn ? activePreset.audioLabelEn : activePreset.audioLabelKo}
                className="h-11 w-full"
              >
                <track kind="captions" src={SILENT_CAPTION_VTT} srcLang={captionLang} label={captionLabel} />
              </audio>
            </div>
          ) : null}

          {videoOpen && activePreset.videoSrc ? (
            <div
              data-testid="music-av-video-player"
              className="overflow-hidden rounded-xl border border-line bg-canvas"
            >
              <video
                key={activePreset.videoSrc}
                data-testid="music-av-audition-video"
                controls
                preload="none"
                playsInline
                poster={activePreset.videoPoster}
                src={activePreset.videoSrc}
                aria-label={isEn ? activePreset.titleEn : activePreset.titleKo}
                className="aspect-video w-full object-cover"
              >
                <track kind="captions" src={SILENT_CAPTION_VTT} srcLang={captionLang} label={captionLabel} />
              </video>
            </div>
          ) : null}
        </div>

        <div className="flex flex-col justify-between gap-3">
          <div
            role="group"
            aria-label={bt("시청각 연출 프리셋 6종", "6 Audiovisual Directing Presets")}
            className="grid gap-2 sm:grid-cols-2"
          >
            {STUDIO_AUDIOVISUAL_PRESETS_6.map((preset) => {
              const artwork = findStudioAudiovisualArtwork(preset.artworkId);
              const selected = preset.id === activePreset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`music-av-preset-${preset.id}`}
                  aria-pressed={selected}
                  onClick={() => handleSelectPreset(preset.id)}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border p-2 text-left transition-colors motion-reduce:transition-none",
                    FOCUS_RING,
                    selected
                      ? "border-accent bg-accent-soft text-fg"
                      : "border-line bg-canvas text-fg hover:border-accent/45 hover:bg-panel",
                  )}
                >
                  <img
                    src={artwork.src}
                    alt=""
                    aria-hidden="true"
                    width={96}
                    height={54}
                    loading="lazy"
                    decoding="async"
                    className="h-12 w-20 shrink-0 rounded-lg border border-line object-cover"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold text-fg">
                      {isEn ? preset.titleEn : preset.titleKo}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] font-medium text-fg-3 tabular-nums">
                      {`${isEn ? preset.badgeEn : preset.badgeKo} · ${preset.loudnessLufs} LUFS`}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <details className="group rounded-xl border border-line bg-panel/60 px-3 py-1">
            <summary
              className={cn(
                "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden",
                FOCUS_RING,
              )}
            >
              <span>
                {bt(
                  `시청각 레퍼런스 원화 ${GEMINI_ULTRA_AUDIOVISUAL_8.length}종 · 더킹 연출 메모`,
                  `${GEMINI_ULTRA_AUDIOVISUAL_8.length} Audiovisual Reference Plates & Ducking Notes`,
                )}
              </span>
              <ChevronDown
                size={15}
                aria-hidden="true"
                className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <div className="space-y-2 border-t border-line/70 py-2.5 text-xs leading-relaxed text-fg-2">
              <p className="m-0">{isEn ? activeArtwork.captionEn : activeArtwork.captionKo}</p>
              <div className="flex flex-wrap gap-1.5">
                {GEMINI_ULTRA_AUDIOVISUAL_8.map((plate) => (
                  <span
                    key={plate.id}
                    className="rounded-full border border-line bg-card px-2 py-0.5 text-[11px] text-fg-3"
                  >
                    {isEn ? plate.tagEn : plate.tagKo}
                  </span>
                ))}
              </div>
            </div>
          </details>
        </div>
      </div>
    </section>
  );
}

export interface StudioMusicTempoArcPreviewProps {
  readonly bpm: number;
  readonly seconds: number;
  readonly arc: string;
  readonly busy: boolean;
}

export function StudioMusicTempoArcPreview({
  bpm,
  seconds,
  arc,
  busy,
}: StudioMusicTempoArcPreviewProps) {
  const bt = useBilingual("StudioMusicPage");
  const [tempoPulse, setTempoPulse] = useState(0);
  const [tempoAuditioning, setTempoAuditioning] = useState(false);
  const tempoTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (tempoTimerRef.current !== null) {
        window.clearInterval(tempoTimerRef.current);
        tempoTimerRef.current = null;
      }
    },
    [],
  );

  const auditionTempoBeat = () => {
    if (tempoTimerRef.current !== null) {
      window.clearInterval(tempoTimerRef.current);
      tempoTimerRef.current = null;
    }
    if (tempoAuditioning) {
      setTempoAuditioning(false);
      return;
    }
    setTempoAuditioning(true);
    setTempoPulse((prev) => prev + 1);
    playSfx("tick", 0.36);
    const intervalMs = Math.max(300, Math.round(60_000 / Math.max(60, Math.min(180, bpm))));
    let beats = 1;
    tempoTimerRef.current = window.setInterval(() => {
      beats += 1;
      setTempoPulse((prev) => prev + 1);
      playSfx(beats % 4 === 1 ? "confirm" : "tick", 0.3);
      if (beats >= 4 && tempoTimerRef.current !== null) {
        window.clearInterval(tempoTimerRef.current);
        tempoTimerRef.current = null;
        setTempoAuditioning(false);
      }
    }, intervalMs);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-canvas px-3.5 py-2.5">
      <div className="flex items-center gap-3">
        <AudioSpectrumMeter
          mode="ost"
          size="stage"
          bars={16}
          bpm={bpm}
          active={busy || tempoAuditioning}
          pulseKey={tempoPulse}
        />
        <div className="flex items-center gap-2 text-xs tabular-nums text-fg-2">
          <svg viewBox="0 0 56 20" width="56" height="20" aria-hidden="true" className="shrink-0 text-accent">
            <path
              d={
                arc === "climax" || arc === "drop"
                  ? "M2 16 C 14 15, 22 3, 30 3 C 38 3, 44 12, 54 10"
                  : arc === "calm" || arc === "steady"
                    ? "M2 12 C 16 9, 28 14, 40 10 C 46 8, 50 11, 54 10"
                    : "M2 17 C 18 16, 30 11, 42 6 L 54 3"
              }
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
          <span className="font-semibold text-fg">{bpm} BPM</span>
          <span className="text-fg-3">· {seconds}s</span>
        </div>
      </div>
      <button
        type="button"
        data-testid="studio-music-tempo-audition"
        aria-pressed={tempoAuditioning}
        onClick={auditionTempoBeat}
        className={cn(
          "inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-accent",
          tempoAuditioning
            ? "border-accent bg-accent-soft text-accent"
            : "border-line bg-panel text-fg hover:border-accent/50",
        )}
      >
        <Volume2 size={14} aria-hidden="true" />
        <span>{tempoAuditioning ? bt("박자 정지", "Stop beat") : bt("박자 들어보기", "Hear tempo")}</span>
      </button>
    </div>
  );
}

export interface StudioMusicServiceStatusBannerProps {
  readonly status: MusicStatus | null;
  readonly statusError: string;
  readonly ownerId: string;
  readonly buttonClass: string;
  readonly onRetryStatus: () => void;
  readonly onJumpImport: (event: MouseEvent<HTMLAnchorElement>) => void;
}

export function StudioMusicServiceStatusBanner({
  status,
  statusError,
  ownerId,
  buttonClass,
  onRetryStatus,
  onJumpImport,
}: StudioMusicServiceStatusBannerProps) {
  const bt = useBilingual("StudioMusicPage");
  return (
    <section
      aria-label={translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", "음악 서비스 상태")}
      className="space-y-2 rounded-xl border border-line bg-panel/40 p-4 text-sm leading-relaxed"
    >
      {statusError ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="m-0">{statusError}</p>
          <button type="button" className={buttonClass} onClick={onRetryStatus}>
            {translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", "연결 다시 확인")}
          </button>
        </div>
      ) : !status ? (
        <p role="status" className="m-0">
          {translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", "음악 서비스 연결을 확인하고 있어요.")}
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>
            {status.enabled
              ? translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", "Eleven Music 연결 설정됨")
              : translateCurrentStaticSourceText("domains.creator.music.StudioMusicPage", "ko", "음악 생성 연결 준비 중")}
          </strong>
          {!status.enabled ? (
            <a
              href="#music-import"
              onClick={onJumpImport}
              className="inline-flex min-h-11 items-center text-xs font-bold text-accent underline underline-offset-4"
            >
              {bt("외부 음원 가져오기로 계속하기", "Continue by importing audio")}
            </a>
          ) : null}
        </div>
      )}
      <details className="group rounded-lg border border-line/80 bg-card/60 px-3 py-0.5 text-xs text-fg-2">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-accent">
          <span>{bt("서비스 연결 · 크레딧 · 계정 안내", "Service status, credits & sign-in notes")}</span>
          <ChevronDown
            size={14}
            aria-hidden="true"
            className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        <div className="space-y-1.5 border-t border-line/70 py-2 leading-relaxed">
          {status?.enabled ? (
            <p className="m-0">
              {bt(
                "고품질 v2.5 모델로 만들어요. 실제 요청은 공급자 계정의 크레딧을 쓰고, 연결됐다고 해서 잔액이 남아 있다는 뜻은 아니에요.",
                "Uses the v2.5 model. Requests spend credits on the provider account; being connected does not guarantee remaining balance.",
              )}
            </p>
          ) : (
            <p className="m-0">
              {bt(
                "운영자가 음악 생성 연결과 이용 조건, 사용량 제한을 설정해야 해요. 아래에서 장면과 음악 설정을 미리 구성할 수 있어요. 데모 음원을 AI 결과로 표시하지 않아요.",
                "An administrator needs to configure the music provider, terms, and quotas. You can still prepare your brief below; demo audio is never shown as AI output.",
              )}
            </p>
          )}
          {statusError || (status && !status.enabled) ? (
            <p className="m-0">
              {bt(
                "생성이 준비되기 전에도 설정을 미리 구성하거나, 다른 서비스에서 만든 음원을 가져와 보관함·작품 연결까지 진행할 수 있어요.",
                "Before generation is ready you can still prepare the brief, or import audio made elsewhere and continue to your library and work.",
              )}
            </p>
          ) : null}
          {!ownerId ? (
            <p className="m-0">
              {bt(
                "음악 생성과 개인 보관함은 로그인 후 이용할 수 있어요. 사이트의 로그인 메뉴를 이용해 주세요.",
                "Sign in from the site menu to generate music and save tracks to your personal library.",
              )}
            </p>
          ) : null}
        </div>
      </details>
    </section>
  );
}
