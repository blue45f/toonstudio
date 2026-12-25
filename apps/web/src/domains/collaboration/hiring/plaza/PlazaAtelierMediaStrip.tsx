/**
 * 구인 광장 시청각 아틀리에 띠:
 * - Nano Banana 구인 광장 파노라마 원화 + 6대 분야 바로 걷기 칩
 * - Google Flow Music (`Lyria 4`, `-14 LUFS`) 작업실 집중 라디오 4채널 (클릭 시에만 `<audio preload="none">` 마운트)
 * - Google Flow `Veo` 작업 풍경 짧은 영상 + `NotebookLM` 협업 흐름도·오디오 브리핑 서랍 (클릭 시에만 마운트)
 * - `h1~h3` 및 `data-plaza-primary`를 쓰지 않으며, 모든 문구를 `usePlazaCopy()`로 제공해 영어 모드 한글 0자를 보장한다.
 */

import { ChevronDown, Film, Headphones, MapPin, Play, Radio, X } from "lucide-react";
import { createElement, memo, useState } from "react";

import { getFlowFocusRadioById, getFlowStingerById, getFlowVeoMusicVideoById } from "@/shared/audio/flow-music-suite-catalog";

import { usePlazaCopy } from "./plaza-copy";
import { PLAZA_GUILD_ICONS, PLAZA_ZONE_ORDER, PLAZA_ZONE_PIGMENT } from "./plaza-guild-icons";
import { PLAZA_ZONE_ROOM_ART } from "./plaza-room-art-catalog";
import type { PlazaZoneId } from "./plaza-types";

export interface PlazaAtelierMediaStripProps {
  readonly stageZoneId?: PlazaZoneId | null;
  readonly onJumpZone: (zone: PlazaZoneId) => void;
}

type PlazaRadioPresetId = "ink" | "color" | "story" | "cafe";

const RADIO_PRESETS: readonly {
  readonly id: PlazaRadioPresetId;
  readonly copyKey: "media.radioInk" | "media.radioColor" | "media.radioStory" | "media.radioCafe";
  readonly src: string;
  readonly meta: string;
}[] = Object.freeze([
  (() => {
    const track = getFlowFocusRadioById("ink-lineart-lofi");
    return { id: "ink" as const, copyKey: "media.radioInk" as const, src: track.src, meta: `${track.bpm} BPM · ${track.lufsTarget} LUFS` };
  })(),
  (() => {
    const track = getFlowFocusRadioById("coloring-warm-rhodes");
    return { id: "color" as const, copyKey: "media.radioColor" as const, src: track.src, meta: `${track.bpm} BPM · ${track.lufsTarget} LUFS` };
  })(),
  (() => {
    const track = getFlowFocusRadioById("storyboard-rain-piano");
    return { id: "story" as const, copyKey: "media.radioStory" as const, src: track.src, meta: `${track.bpm} BPM · ${track.lufsTarget} LUFS` };
  })(),
  (() => {
    const track = getFlowStingerById("seongsu-wood-cafe-murmur");
    return { id: "cafe" as const, copyKey: "media.radioCafe" as const, src: track.src, meta: `${track.durationSec}s · ${track.lufsTarget} LUFS` };
  })(),
]);

const ATELIER_REEL = getFlowVeoMusicVideoById("sunlit-atelier-mv");
const HERO_ART_PRIMARY = "/brand/atelier-plaza-stage/hero-plaza-atelier-wide.webp";
const HERO_ART_FALLBACK = "/assets/virtual-studio/studio-art-v16/spaces/space-creator-plaza.webp";
const GUIDE_CRDT_IMG = "/brand/notebooklm-infographics/crdt-collab.webp";
const GUIDE_LETTER_IMG = "/brand/notebooklm-infographics/global-lettering.webp";
const GUIDE_CRDT_AUDIO = "/audio/notebooklm-guides/guide-crdt-collab.mp3";
const GUIDE_CRDT_VTT = "/audio/notebooklm-guides/guide-crdt-collab.vtt";
const EMPTY_VTT_URI = "data:text/vtt;charset=utf-8,WEBVTT";

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const CHIP_BTN = `inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all] ${FOCUS}`;

export const PlazaAtelierMediaStrip = memo(function PlazaAtelierMediaStrip({
  stageZoneId = null,
  onJumpZone,
}: PlazaAtelierMediaStripProps) {
  const { pc, zoneLabel } = usePlazaCopy();
  const normalizedStageZone = stageZoneId ?? null;
  const [pinned, setPinned] = useState<PlazaZoneId | "overview" | null>(null);
  const [lastStageZone, setLastStageZone] = useState<PlazaZoneId | null>(normalizedStageZone);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [activeRadioId, setActiveRadioId] = useState<PlazaRadioPresetId | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [reelOpen, setReelOpen] = useState(false);
  const [briefingOpen, setBriefingOpen] = useState(false);

  if (normalizedStageZone !== lastStageZone) {
    setLastStageZone(normalizedStageZone);
    if (normalizedStageZone !== null && normalizedStageZone !== pinned) {
      setPinned(null);
    }
  }

  const activeZoneId: PlazaZoneId | null = pinned === "overview" ? null : (pinned ?? normalizedStageZone);
  const activeRadio = RADIO_PRESETS.find((item) => item.id === activeRadioId) ?? null;
  const activeRoomArt = activeZoneId ? PLAZA_ZONE_ROOM_ART[activeZoneId] : null;
  const preferredSrc = activeRoomArt ? activeRoomArt.src : HERO_ART_PRIMARY;
  const fallbackSrc = activeRoomArt ? activeRoomArt.fallbackSrc : HERO_ART_FALLBACK;
  const showcaseSrc = failedSrc === preferredSrc ? fallbackSrc : preferredSrc;
  const showcaseAlt = activeRoomArt ? pc(activeRoomArt.altKey) : pc("media.heroAlt");

  return (
    <div
      role="group"
      aria-label={pc("media.region")}
      data-testid="plaza-atelier-media-strip"
      className="flex flex-col gap-3 rounded-xl border border-line bg-panel p-3 text-fg [word-break:keep-all]"
    >
      <div className="grid items-center gap-3 md:grid-cols-[minmax(0,264px)_minmax(0,1fr)]">
        <div className="flex flex-col gap-1.5">
          <div className="overflow-hidden rounded-lg border border-line bg-card">
            <img
              src={showcaseSrc}
              alt={showcaseAlt}
              width={1280}
              height={720}
              loading="lazy"
              decoding="async"
              data-testid="plaza-atelier-showcase-img"
              data-showcase-zone={activeZoneId ?? "plaza"}
              onError={() => {
                if (failedSrc !== preferredSrc) setFailedSrc(preferredSrc);
              }}
              className="aspect-video w-full object-cover"
            />
          </div>
          {activeRoomArt ? (
            <div className="flex items-center justify-between gap-2 px-0.5 text-xs">
              <span className="truncate font-medium text-fg-2">
                {zoneLabel(activeRoomArt.zoneId)} · {pc(activeRoomArt.craftSummaryKey)}
              </span>
              <button
                type="button"
                data-testid="plaza-showcase-reset-btn"
                onClick={() => setPinned("overview")}
                className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg px-2.5 text-xs font-medium text-accent underline-offset-4 hover:underline ${FOCUS}`}
              >
                {pc("media.allPlaza")}
              </button>
            </div>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
              <Radio size={14} aria-hidden="true" className="shrink-0 text-accent" />
              <span>{pc("media.title")}</span>
            </p>
            <button
              type="button"
              data-testid="plaza-media-guide-toggle"
              aria-expanded={guideOpen}
              onClick={() => setGuideOpen((open) => !open)}
              className={`${CHIP_BTN} border-line-strong bg-canvas text-fg-2 hover:bg-card hover:text-fg`}
            >
              <Film size={14} aria-hidden="true" className="shrink-0 text-accent" />
              <span>{pc("media.guideToggle")}</span>
              <ChevronDown
                size={14}
                aria-hidden="true"
                className={`shrink-0 transition-transform duration-150 motion-reduce:transition-none ${guideOpen ? "rotate-180" : ""}`}
              />
            </button>
          </div>

          <div
            role="group"
            aria-label={pc("media.quickZones")}
            data-testid="plaza-zone-quick-walk"
            className="flex flex-wrap gap-1.5"
          >
            {PLAZA_ZONE_ORDER.map((zoneId, index) => {
              const selected = activeZoneId === zoneId;
              return (
                <button
                  key={zoneId}
                  type="button"
                  data-testid={`plaza-quick-zone-${zoneId}`}
                  aria-pressed={selected}
                  onClick={() => {
                    if (activeZoneId === zoneId && pinned === zoneId) {
                      setPinned("overview");
                      return;
                    }
                    setPinned(zoneId);
                    onJumpZone(zoneId);
                  }}
                  className={`${CHIP_BTN} ${
                    selected
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-card hover:text-fg"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: PLAZA_ZONE_PIGMENT[zoneId] }}
                  />
                  {createElement(PLAZA_GUILD_ICONS[zoneId], {
                    size: 13,
                    strokeWidth: 1.6,
                    "aria-hidden": true,
                    className: "shrink-0 text-fg-2",
                  })}
                  <span>{zoneLabel(zoneId)}</span>
                  <span aria-hidden="true" className="text-[11px] text-fg-3 tabular-nums">
                    {index + 1}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label={pc("media.radioGroup")}
            data-testid="plaza-focus-radio-group"
            className="flex flex-wrap items-center gap-1.5"
          >
            {RADIO_PRESETS.map((preset) => {
              const pressed = activeRadioId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`plaza-radio-btn-${preset.id}`}
                  aria-pressed={pressed}
                  onClick={() => setActiveRadioId(pressed ? null : preset.id)}
                  className={`${CHIP_BTN} ${
                    pressed
                      ? "border-accent bg-accent-soft font-semibold text-fg"
                      : "border-line bg-canvas text-fg-2 hover:border-line-strong hover:bg-card hover:text-fg"
                  }`}
                >
                  {pressed ? (
                    <X size={13} aria-hidden="true" className="shrink-0 text-accent" />
                  ) : (
                    <Play size={13} aria-hidden="true" className="shrink-0 text-fg-2" />
                  )}
                  <span>{pc(preset.copyKey)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {activeRadio ? (
        <div
          data-testid="plaza-focus-radio-player-wrap"
          className="flex flex-col gap-2 rounded-lg border border-accent/50 bg-card p-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
              <Headphones size={13} aria-hidden="true" className="shrink-0 text-accent" />
              <span>{pc(activeRadio.copyKey)}</span>
              <span className="font-mono text-[11px] font-normal text-fg-3 tabular-nums">{activeRadio.meta}</span>
            </span>
            <button
              type="button"
              aria-label={pc("media.radioStop")}
              onClick={() => setActiveRadioId(null)}
              className={`inline-flex size-11 items-center justify-center rounded-lg text-fg-2 hover:bg-panel hover:text-fg ${FOCUS}`}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
          <audio
            key={activeRadio.id}
            data-testid={`plaza-radio-audio-${activeRadio.id}`}
            controls
            preload="none"
            src={activeRadio.src}
            aria-label={pc(activeRadio.copyKey)}
            className="w-full"
          >
            <track kind="captions" src={EMPTY_VTT_URI} srcLang="ko" label={pc("media.guideCaptions")} />
          </audio>
        </div>
      ) : null}

      {guideOpen ? (
        <div
          data-testid="plaza-media-guide-drawer"
          className="grid gap-3 border-t border-line pt-3 md:grid-cols-3"
        >
          <div className="flex flex-col gap-2 rounded-lg border border-line bg-card p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-fg">{pc("media.reelTitle")}</span>
              <button
                type="button"
                data-testid="plaza-reel-play-btn"
                aria-pressed={reelOpen}
                onClick={() => setReelOpen((v) => !v)}
                className={`${CHIP_BTN} border-line-strong bg-canvas px-2 text-xs text-fg`}
              >
                {reelOpen ? <X size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
                <span>{reelOpen ? pc("media.radioStop") : pc("media.reelTitle")}</span>
              </button>
            </div>
            {reelOpen ? (
              <video
                data-testid="plaza-veo-reel-video"
                controls
                preload="none"
                playsInline
                poster={ATELIER_REEL.posterSrc}
                src={ATELIER_REEL.videoSrc}
                aria-label={pc("media.reelTitle")}
                className="aspect-video w-full rounded-md bg-canvas object-cover"
              >
                <track kind="captions" src={EMPTY_VTT_URI} srcLang="ko" label={pc("media.guideCaptions")} />
              </video>
            ) : (
              <div className="overflow-hidden rounded-md border border-line bg-panel">
                <img
                  src={ATELIER_REEL.posterSrc}
                  alt={pc("media.reelTitle")}
                  width={960}
                  height={540}
                  loading="lazy"
                  decoding="async"
                  className="aspect-video w-full object-cover"
                />
              </div>
            )}
            <p className="text-xs text-fg-2">{pc("media.reelNote")}</p>
          </div>

          <div className="flex flex-col gap-2 rounded-lg border border-line bg-card p-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
              <MapPin size={13} aria-hidden="true" className="shrink-0 text-accent" />
              <span>{pc("media.guideCrdtTitle")}</span>
            </span>
            <div className="overflow-hidden rounded-md border border-line bg-panel">
              <img
                src={GUIDE_CRDT_IMG}
                alt={pc("media.guideCrdtTitle")}
                width={960}
                height={540}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
            </div>
            <button
              type="button"
              data-testid="plaza-guide-audio-toggle"
              aria-pressed={briefingOpen}
              onClick={() => setBriefingOpen((v) => !v)}
              className={`${CHIP_BTN} self-start ${
                briefingOpen
                  ? "border-accent bg-accent-soft text-fg"
                  : "border-line-strong bg-canvas text-fg-2 hover:text-fg"
              }`}
            >
              <Headphones size={13} aria-hidden="true" />
              <span>{pc("media.guideAudioBtn")}</span>
            </button>
            {briefingOpen ? (
              <audio
                data-testid="plaza-guide-audio-player"
                controls
                preload="none"
                src={GUIDE_CRDT_AUDIO}
                aria-label={pc("media.guideCrdtTitle")}
                className="w-full"
              >
                <track kind="captions" src={GUIDE_CRDT_VTT} srcLang="ko" label={pc("media.guideCaptions")} default />
              </audio>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 rounded-lg border border-line bg-card p-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
              <MapPin size={13} aria-hidden="true" className="shrink-0 text-cool" />
              <span>{pc("media.guideLetterTitle")}</span>
            </span>
            <div className="overflow-hidden rounded-md border border-line bg-panel">
              <img
                src={GUIDE_LETTER_IMG}
                alt={pc("media.guideLetterTitle")}
                width={960}
                height={540}
                loading="lazy"
                decoding="async"
                className="aspect-video w-full object-cover"
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
});
