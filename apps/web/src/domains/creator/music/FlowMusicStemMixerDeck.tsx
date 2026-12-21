import { Layers, Mic, Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  FLOW_STEM_DIALOGUE_DUCK_DB,
  FLOW_STEM_PACKS_4,
  FLOW_STEM_ROLE_META,
  FLOW_STEM_ROLES,
  getFlowStemPackById,
  type FlowStemRole,
} from "@/shared/audio/flow-music-suite-catalog";
import { useI18n } from "@/shared/lib/i18n";

const DIALOGUE_DUCK_FACTOR = 0.35;
const CAPTION_TRACK_SRC = "data:text/vtt;charset=utf-8,WEBVTT";
const INITIAL_LEVELS: Readonly<Record<FlowStemRole, number>> = { drums: 100, bass: 100, harmony: 100, lead: 100 };
const INITIAL_FLAGS: Readonly<Record<FlowStemRole, boolean>> = { drums: false, bass: false, harmony: false, lead: false };

interface ChannelOutput {
  readonly effectiveMuted: boolean;
  readonly ducked: boolean;
  readonly effectiveGainPct: number;
  readonly effectiveVolume: number;
  readonly effectiveDbLabel: string;
}

const stripStemSuffix = (label: string) => label.replace(/\s*·\s*(?:4스템|4 Stems)$/u, "");

function formatGainDb(gainPct: number, ducked: boolean, baseLevel: number): string {
  if (gainPct <= 0) return "-∞ dB";
  if (ducked && baseLevel === 100) return `${FLOW_STEM_DIALOGUE_DUCK_DB} dB`;
  return `${Math.round(20 * Math.log10(gainPct / 100))} dB`;
}

function controlAudio(audio: HTMLAudioElement | null, action: "play" | "pause", seekSec?: number): void {
  if (!audio) return;
  try {
    if (typeof seekSec === "number" && Number.isFinite(seekSec)) audio.currentTime = seekSec;
    if (action === "play" && typeof audio.play === "function") {
      const result = audio.play();
      if (result && typeof result.catch === "function") void result.catch(() => {});
    } else if (action === "pause" && typeof audio.pause === "function") {
      audio.pause();
    }
  } catch {
    // Ignore jsdom or browser autoplay restrictions.
  }
}

const motionCls =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-accent";
const pillCls = `inline-flex min-h-11 items-center justify-center rounded-full border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] tabular-nums ${motionCls}`;
const stripBtnCls = `inline-flex min-h-11 min-w-11 flex-1 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-bold ${motionCls}`;

export function FlowMusicStemMixerDeck() {
  const lang = useI18n((state) => state.lang);
  const ko = lang.startsWith("ko");
  const t = (koText: string, enText: string) => (ko ? koText : enText);

  const [selectedPackId, setSelectedPackId] = useState<string>(FLOW_STEM_PACKS_4[0]!.id);
  const [levels, setLevels] = useState<Record<FlowStemRole, number>>(() => ({ ...INITIAL_LEVELS }));
  const [muted, setMuted] = useState<Record<FlowStemRole, boolean>>(() => ({ ...INITIAL_FLAGS }));
  const [soloed, setSoloed] = useState<Record<FlowStemRole, boolean>>(() => ({ ...INITIAL_FLAGS }));
  const [dialogueDucking, setDialogueDucking] = useState(false);
  const [stemsMounted, setStemsMounted] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const audioRefs = useRef<Record<FlowStemRole, HTMLAudioElement | null>>({ drums: null, bass: null, harmony: null, lead: null });
  const lastPackIdRef = useRef<string>(selectedPackId);
  const selectedPack = useMemo(() => getFlowStemPackById(selectedPackId), [selectedPackId]);
  const hasAnySolo = FLOW_STEM_ROLES.some((role) => soloed[role]);

  const channels = useMemo<Record<FlowStemRole, ChannelOutput>>(() => {
    const entries = FLOW_STEM_ROLES.map((role) => {
      const effectiveMuted = muted[role] || (hasAnySolo && !soloed[role]);
      const ducked = dialogueDucking && FLOW_STEM_ROLE_META[role].duckWithDialogue;
      const baseLevel = levels[role];
      const effectiveGainPct = effectiveMuted ? 0 : ducked ? Math.round(baseLevel * DIALOGUE_DUCK_FACTOR) : baseLevel;
      return [
        role,
        {
          effectiveMuted,
          ducked,
          effectiveGainPct,
          effectiveVolume: Math.max(0, Math.min(1, effectiveGainPct / 100)),
          effectiveDbLabel: formatGainDb(effectiveGainPct, ducked, baseLevel),
        },
      ] as const;
    });
    return Object.fromEntries(entries) as Record<FlowStemRole, ChannelOutput>;
  }, [dialogueDucking, hasAnySolo, levels, muted, soloed]);

  const channelsRef = useRef(channels);
  channelsRef.current = channels;

  useEffect(() => {
    if (!stemsMounted) return;
    for (const role of FLOW_STEM_ROLES) {
      const audio = audioRefs.current[role];
      if (!audio) continue;
      audio.muted = channels[role].effectiveMuted;
      audio.volume = channels[role].effectiveVolume;
    }
  }, [channels, selectedPack.id, stemsMounted]);

  useEffect(() => {
    if (!stemsMounted) {
      lastPackIdRef.current = selectedPack.id;
      return;
    }
    const packChanged = lastPackIdRef.current !== selectedPack.id;
    lastPackIdRef.current = selectedPack.id;
    const latest = channelsRef.current;
    const anchorTime = packChanged ? 0 : (audioRefs.current.drums?.currentTime ?? 0);
    for (const role of FLOW_STEM_ROLES) {
      const audio = audioRefs.current[role];
      if (!audio) continue;
      audio.muted = latest[role].effectiveMuted;
      audio.volume = latest[role].effectiveVolume;
      if (isPlaying) {
        controlAudio(audio, "play", packChanged || Math.abs(audio.currentTime - anchorTime) > 0.08 ? anchorTime : undefined);
      } else {
        controlAudio(audio, "pause");
      }
    }
  }, [isPlaying, selectedPack.id, stemsMounted]);

  useEffect(() => {
    if (!stemsMounted) return;
    const mountedNodes = FLOW_STEM_ROLES.map((role) => audioRefs.current[role]);
    return () => {
      for (const audio of mountedNodes) controlAudio(audio, "pause");
    };
  }, [selectedPack.id, stemsMounted]);

  const togglePlay = () => {
    if (!stemsMounted) {
      setStemsMounted(true);
      setIsPlaying(true);
      return;
    }
    setIsPlaying((playing) => !playing);
  };

  const resetMix = () => {
    setLevels({ ...INITIAL_LEVELS });
    setMuted({ ...INITIAL_FLAGS });
    setSoloed({ ...INITIAL_FLAGS });
    setDialogueDucking(false);
  };

  const packShortLabel = stripStemSuffix(t(selectedPack.labelKo, selectedPack.labelEn));

  return (
    <div data-testid="flow-stem-mixer-deck" className="space-y-3 rounded-2xl border border-line bg-canvas p-3.5 sm:p-4">
      <div role="group" aria-label={t("4스템 팩 선택", "Select 4-stem pack")} className="flex flex-wrap items-center gap-2">
        {FLOW_STEM_PACKS_4.map((pack) => {
          const active = pack.id === selectedPack.id;
          return (
            <button
              key={pack.id} type="button" data-testid={`flow-stem-pack-${pack.id}`} aria-pressed={active}
              onClick={() => setSelectedPackId(pack.id)}
              className={`${pillCls} ${active ? "border-accent bg-accent text-on-accent" : "border-line bg-panel text-fg hover:border-accent/50 hover:bg-raised"}`}
            >
              {stripStemSuffix(t(pack.labelKo, pack.labelEn))}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel p-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button" data-testid="flow-stem-play-btn" aria-pressed={isPlaying} onClick={togglePlay}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-accent bg-accent px-4 py-2 text-xs font-semibold text-on-accent [word-break:keep-all] hover:bg-accent/90 ${motionCls}`}
          >
            {isPlaying ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            <span>{isPlaying ? t("4스템 일시정지", "Pause 4 Stems") : t("4스템 동시 재생", "Play 4 Stems")}</span>
          </button>
          <button
            type="button" data-testid="flow-stem-duck-btn" aria-pressed={dialogueDucking}
            onClick={() => setDialogueDucking((active) => !active)}
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] tabular-nums ${motionCls} ${dialogueDucking ? "border-accent bg-accent-soft text-accent" : "border-line bg-canvas text-fg hover:border-accent/60 hover:bg-raised"}`}
          >
            <Mic size={14} aria-hidden="true" />
            <span>{t("대사 더킹 (-9 dB) 체감", "Dialogue Ducking (-9 dB)")}</span>
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 py-1 font-mono text-[11px] font-semibold text-fg-2 tabular-nums">
            <Layers size={12} className="text-accent" aria-hidden="true" />
            {`${t(selectedPack.genreKo, selectedPack.genreEn)} · ${selectedPack.bpm} BPM · ${selectedPack.durationSec}s`}
          </span>
          <button
            type="button" data-testid="flow-stem-reset-btn" onClick={resetMix}
            className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-3 py-2 text-xs font-semibold text-fg-2 [word-break:keep-all] hover:border-accent/50 hover:bg-raised hover:text-fg ${motionCls}`}
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>{t("초기화", "Reset")}</span>
          </button>
        </div>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {FLOW_STEM_ROLES.map((role) => {
          const meta = FLOW_STEM_ROLE_META[role];
          const roleLabel = t(meta.labelKo, meta.labelEn);
          const channel = channels[role];
          return (
            <div
              key={role} data-testid={`flow-stem-strip-${role}`}
              className={`space-y-2.5 rounded-xl border bg-panel p-3 transition-colors duration-150 motion-reduce:transition-none ${soloed[role] || channel.ducked ? "border-accent/60" : "border-line"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-fg [word-break:keep-all]">{roleLabel}</span>
                <span data-testid={`flow-stem-gain-${role}`} className={`font-mono text-[11px] font-semibold tabular-nums ${channel.effectiveMuted ? "text-fg-3" : channel.ducked ? "text-accent" : "text-fg-2"}`}>
                  {`${channel.effectiveGainPct}% · ${channel.effectiveDbLabel}`}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-raised" aria-hidden="true">
                <div className={`h-full rounded-full transition-[width] duration-150 motion-reduce:transition-none ${channel.effectiveMuted ? "bg-line" : "bg-accent"}`} style={{ width: `${channel.effectiveGainPct}%` }} />
              </div>
              <input
                type="range" min={0} max={100} step={1} value={levels[role]}
                data-testid={`flow-stem-volume-${role}`} aria-label={t(`${roleLabel} 볼륨`, `${roleLabel} volume`)}
                onChange={(event) => {
                  const next = Number.parseInt(event.target.value, 10);
                  setLevels((prev) => ({ ...prev, [role]: Number.isFinite(next) ? Math.max(0, Math.min(100, next)) : prev[role] }));
                }}
                className="min-h-11 w-full cursor-pointer accent-accent"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button" data-testid={`flow-stem-mute-${role}`} aria-pressed={muted[role]}
                  aria-label={t(`${roleLabel} 음소거`, `Mute ${roleLabel}`)}
                  onClick={() => setMuted((prev) => ({ ...prev, [role]: !prev[role] }))}
                  className={`${stripBtnCls} ${muted[role] ? "border-accent bg-accent text-on-accent" : "border-line bg-canvas text-fg hover:border-accent/50 hover:bg-raised"}`}
                >
                  <VolumeX size={13} aria-hidden="true" /><span>M</span>
                </button>
                <button
                  type="button" data-testid={`flow-stem-solo-${role}`} aria-pressed={soloed[role]}
                  aria-label={t(`${roleLabel} 솔로`, `Solo ${roleLabel}`)}
                  onClick={() => setSoloed((prev) => ({ ...prev, [role]: !prev[role] }))}
                  className={`${stripBtnCls} ${soloed[role] ? "border-accent bg-accent-soft text-accent" : "border-line bg-canvas text-fg hover:border-accent/50 hover:bg-raised"}`}
                >
                  <Volume2 size={13} aria-hidden="true" /><span>S</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {stemsMounted ? (
        <div data-testid="flow-stem-audio-bank" className="sr-only">
          {FLOW_STEM_ROLES.map((role) => {
            const meta = FLOW_STEM_ROLE_META[role];
            return (
              <audio
                key={`${selectedPack.id}-${role}`} ref={(node) => { audioRefs.current[role] = node; }}
                data-testid={`flow-stem-audio-${role}`} src={selectedPack.stems[role]} preload="none" loop
                aria-label={t(`${packShortLabel} ${meta.labelKo} 스템`, `${packShortLabel} ${meta.labelEn} stem`)}
              >
                <track kind="captions" src={CAPTION_TRACK_SRC} srcLang={ko ? "ko" : "en"} label={t("자막", "Captions")} />
              </audio>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
