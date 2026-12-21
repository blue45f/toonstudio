import { Headphones, PauseCircle, Radio, Volume2, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import {
  FLOW_FOCUS_RADIO_8,
  listFlowStingersByKind,
  type FlowMusicFocusRadioTrack,
  type FlowMusicStingerTrack,
} from "@/shared/audio/flow-music-suite-catalog";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

type FlowRadioDeckTab = "radio" | "ambience";
type FlowRadioDeckChannel =
  | { readonly tab: "radio"; readonly item: FlowMusicFocusRadioTrack }
  | { readonly tab: "ambience"; readonly item: FlowMusicStingerTrack };

const FLOW_AMBIENCE_6 = listFlowStingersByKind("ambience");
const EMPTY_CAPTION_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const INTERACTIVE_MOTION =
  "transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const TAB_BASE = `inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs [word-break:keep-all] ${INTERACTIVE_MOTION} ${FOCUS_RING}`;
const CHIP_BASE = `inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs [word-break:keep-all] ${INTERACTIVE_MOTION} ${FOCUS_RING}`;

const DECK_TABS = [
  { id: "radio", labelKo: "집중 라디오", labelEn: "Focus Radio", count: FLOW_FOCUS_RADIO_8.length, Icon: Headphones },
  { id: "ambience", labelKo: "공간 환경음", labelEn: "Spatial Ambience", count: FLOW_AMBIENCE_6.length, Icon: Volume2 },
] as const;

export interface StudioVirtualSpaceFlowRadioDeckProps {
  readonly huddleActive: boolean;
}

export function StudioVirtualSpaceFlowRadioDeck({ huddleActive }: StudioVirtualSpaceFlowRadioDeckProps) {
  const bt = useBilingual("domains.creator.virtual-space.StudioVirtualSpaceFlowRadioDeck");
  const baseId = useId();
  const [activeTab, setActiveTab] = useState<FlowRadioDeckTab>("radio");
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const activeChannel = useMemo<FlowRadioDeckChannel | null>(() => {
    if (!activeChannelId) return null;
    const radio = FLOW_FOCUS_RADIO_8.find((track) => track.id === activeChannelId);
    if (radio) return { tab: "radio", item: radio };
    const ambience = FLOW_AMBIENCE_6.find((track) => track.id === activeChannelId);
    return ambience ? { tab: "ambience", item: ambience } : null;
  }, [activeChannelId]);

  useEffect(() => {
    if (huddleActive && audioRef.current) {
      audioRef.current.pause();
    }
  }, [huddleActive, activeChannelId]);

  const tabItems = activeTab === "radio" ? FLOW_FOCUS_RADIO_8 : FLOW_AMBIENCE_6;
  const activeLabel = activeChannel ? bt(activeChannel.item.labelKo, activeChannel.item.labelEn) : null;

  return (
    <div data-testid="studio-vspace-flow-radio-deck" className="mt-2 border-t border-line pt-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-sm font-medium text-fg [word-break:keep-all]">
          <Radio className="size-4 text-accent" aria-hidden="true" />
          <span>{bt("작업실 집중 라디오 · 공간음", "Workroom Focus Radio & Ambience")}</span>
        </p>

        <div
          role="tablist"
          aria-label={bt("작업실 오디오 채널 분류", "Workroom audio channel category")}
          className="inline-flex flex-wrap gap-1.5"
        >
          {DECK_TABS.map(({ id, labelKo, labelEn, count, Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                id={`${baseId}-tab-${id}`}
                aria-selected={selected}
                aria-controls={`${baseId}-panel`}
                data-testid={`flow-radio-tab-${id}`}
                onClick={() => setActiveTab(id)}
                className={`${TAB_BASE} ${
                  selected
                    ? "border-accent bg-accent font-semibold text-on-accent"
                    : "border-line bg-panel font-medium text-fg-2 hover:bg-raised hover:text-fg"
                }`}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{bt(labelKo, labelEn)}</span>
                <span className="tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {huddleActive && (
        <p
          role="status"
          data-testid="flow-radio-huddle-notice"
          className="mt-2 inline-flex w-full items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-2 text-xs font-medium text-fg-2 [word-break:keep-all]"
        >
          <PauseCircle className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span>{bt("허들 음성 대화 중 라디오가 일시정지됐어요", "Radio paused during voice huddle")}</span>
        </p>
      )}

      <div
        id={`${baseId}-panel`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${activeTab}`}
        className="mt-2 flex flex-wrap gap-1.5"
      >
        {tabItems.map((channel) => {
          const selected = activeChannelId === channel.id;
          const label = bt(channel.labelKo, channel.labelEn);
          const meta = "bpm" in channel
            ? `${bt(channel.taskKo, channel.taskEn)} · ${channel.bpm} BPM`
            : `${channel.durationSec}s`;
          return (
            <button
              key={channel.id}
              type="button"
              data-testid={`flow-radio-chip-${channel.id}`}
              aria-pressed={selected}
              onClick={() => setActiveChannelId(selected ? null : channel.id)}
              className={`${CHIP_BASE} ${
                selected
                  ? "border-accent bg-accent-soft font-semibold text-accent"
                  : "border-line bg-panel font-medium text-fg-2 hover:bg-raised hover:text-fg"
              }`}
            >
              <span>{label}</span>
              <span className={`tabular-nums text-[11px] ${selected ? "text-accent" : "text-fg-3"}`}>
                {meta}
              </span>
            </button>
          );
        })}
      </div>

      {activeChannel && activeLabel && (
        <div data-testid="flow-radio-player" className="mt-2.5 flex flex-col gap-2 rounded-xl border border-line bg-card p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="truncate text-xs font-semibold text-fg [word-break:keep-all]">{activeLabel}</span>
              <span className="shrink-0 tabular-nums text-[11px] text-fg-3">
                {activeChannel.tab === "radio"
                  ? `${activeChannel.item.bpm} BPM · ${activeChannel.item.lufsTarget} LUFS`
                  : `${activeChannel.item.durationSec}s · ${activeChannel.item.lufsTarget} LUFS`}
              </span>
            </div>
            <button
              type="button"
              data-testid="flow-radio-close-btn"
              aria-label={bt("라디오 플레이어 닫기", "Close radio player")}
              onClick={() => setActiveChannelId(null)}
              className={`inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-panel text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none ${FOCUS_RING}`}
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <audio
            ref={audioRef}
            key={activeChannel.item.id}
            data-testid="flow-radio-audio"
            controls
            loop
            preload="none"
            src={activeChannel.item.src}
            aria-label={`${activeLabel} ${bt("미리듣기", "preview")}`}
            className="w-full"
          >
            <track kind="captions" src={EMPTY_CAPTION_VTT} srcLang="ko" label={bt("자막", "Captions")} />
          </audio>
        </div>
      )}
    </div>
  );
}
