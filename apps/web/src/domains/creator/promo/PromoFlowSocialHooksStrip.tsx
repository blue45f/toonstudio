import { useMemo, useState } from "react";
import { Download, Film, Play, Smartphone, X } from "lucide-react";

import { FLOW_SOCIAL_HOOKS_10, type FlowSocialHookItem } from "@/shared/audio/google-ultra-media-packs";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface PromoFlowSocialHooksStripProps {
  readonly disabled?: boolean;
}

type HookFilterId = "all" | FlowSocialHookItem["origin"];

const EMPTY_CAPTIONS_VTT = "data:text/vtt;charset=utf-8,WEBVTT";
const MOTION_CLASS =
  "transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const FILTER_CHIP_BASE = `inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold [word-break:keep-all] tabular-nums ${MOTION_CLASS}`;
const CARD_ACTION_BASE = `inline-flex min-h-11 w-full min-w-0 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold [word-break:keep-all] tabular-nums ${MOTION_CLASS}`;

const FILTER_TABS: readonly {
  readonly id: HookFilterId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly count: number;
}[] = Object.freeze([
  { id: "all", labelKo: "전체", labelEn: "All", count: FLOW_SOCIAL_HOOKS_10.length },
  {
    id: "flow-native-vertical",
    labelKo: "Flow 9:16",
    labelEn: "Flow 9:16",
    count: FLOW_SOCIAL_HOOKS_10.filter((item) => item.origin === "flow-native-vertical").length,
  },
  {
    id: "flowmusic-veo-reframe",
    labelKo: "OST 훅",
    labelEn: "OST Hooks",
    count: FLOW_SOCIAL_HOOKS_10.filter((item) => item.origin === "flowmusic-veo-reframe").length,
  },
]);

/**
 * Flow 9:16 세로 숏폼 훅 10편 포스터 레일.
 * 클릭 전에는 `<video>`를 마운트하지 않고 정적 9:16 WebP 포스터만 표시한다.
 */
export function PromoFlowSocialHooksStrip({ disabled = false }: PromoFlowSocialHooksStripProps) {
  const bt = useBilingual("PromoFlowSocialHooksStrip");
  const isKo = useI18n((state) => state.lang.startsWith("ko"));
  const [filter, setFilter] = useState<HookFilterId>("all");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [failedPosters, setFailedPosters] = useState<Readonly<Record<string, true>>>({});

  const visibleHooks = useMemo(
    () => (filter === "all" ? FLOW_SOCIAL_HOOKS_10 : FLOW_SOCIAL_HOOKS_10.filter((item) => item.origin === filter)),
    [filter],
  );

  return (
    <section
      data-testid="promo-flow-social-hooks-strip"
      aria-label={bt("Flow 9:16 숏폼 훅 포스터 레일", "Flow 9:16 Vertical Shorts Hook Poster Rail")}
      className="grid min-w-0 max-w-full gap-3 border-t border-line pt-3.5 [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 flex items-center gap-1.5 text-xs font-bold text-accent">
          <Smartphone size={14} aria-hidden="true" />
          <span>{bt("9:16 숏폼 훅 릴 · Flow & OST", "9:16 Vertical Shorts Hooks · Flow & OST")}</span>
        </h3>
        <span className="rounded-full border border-line bg-panel px-2.5 py-1 text-[11px] font-semibold text-fg-2 tabular-nums">
          {bt(`${visibleHooks.length}편 · 클릭 시 로드`, `${visibleHooks.length} shorts · loads on click`)}
        </span>
      </div>

      <div
        role="group"
        aria-label={bt("9:16 숏폼 훅 필터", "9:16 vertical shorts hook filter")}
        className="flex flex-wrap gap-1.5"
      >
        {FILTER_TABS.map((tab) => {
          const isSelected = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              data-testid={`promo-flow-social-hooks-filter-${tab.id}`}
              onClick={() => { setFilter(tab.id); setActiveId(null); }}
              className={`${FILTER_CHIP_BASE} ${
                isSelected
                  ? "border-accent bg-accent-soft font-bold text-accent"
                  : "border-line bg-panel text-fg-2 hover:border-accent/60 hover:text-fg"
              }`}
            >
              <span>{bt(tab.labelKo, tab.labelEn)}</span>{" "}
              <span className={`rounded-full px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${isSelected ? "bg-accent text-on-accent" : "bg-card text-fg-2"}`}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      <ul
        data-testid="promo-flow-social-hooks-rail"
        aria-label={bt("9:16 숏폼 훅 포스터 목록", "9:16 vertical shorts poster list")}
        className="m-0 flex min-w-0 max-w-full list-none snap-x snap-mandatory gap-3 overflow-x-auto p-0 pb-2 overscroll-x-contain"
      >
        {visibleHooks.map((item) => {
          const isActive = activeId === item.id;
          const title = bt(item.titleKo, item.titleEn);
          const posterFailed = failedPosters[item.id] === true;

          return (
            <li
              key={item.id}
              data-testid={`promo-flow-social-hook-card-${item.id}`}
              className={`flex w-52 shrink-0 snap-start flex-col justify-between gap-2 rounded-2xl border p-2 transition-colors duration-150 motion-reduce:transition-none sm:w-56 ${
                isActive ? "border-accent bg-panel" : "border-line bg-card"
              }`}
            >
              <div className="space-y-2">
                <div className="aspect-[9/16] w-full overflow-hidden rounded-lg border border-line bg-raised">
                  {isActive ? (
                    <video
                      key={item.id}
                      data-testid={`promo-flow-social-hook-video-${item.id}`}
                      controls
                      preload="none"
                      playsInline
                      poster={item.poster}
                      src={item.src}
                      aria-label={bt(`${item.titleKo} 9:16 숏폼 훅`, `${item.titleEn} 9:16 vertical hook`)}
                      className="block h-full w-full bg-canvas object-cover"
                    >
                      <track
                        kind="captions"
                        src={EMPTY_CAPTIONS_VTT}
                        srcLang={isKo ? "ko" : "en"}
                        label={bt("자막", "Captions")}
                      />
                    </video>
                  ) : posterFailed ? (
                    <div
                      data-testid={`promo-flow-social-hook-fallback-${item.id}`}
                      className="flex h-full w-full flex-col items-center justify-center gap-1 bg-raised px-2 text-center text-fg-2"
                    >
                      <Film size={20} aria-hidden="true" className="text-accent" />
                      <span className="text-[11px] font-semibold tabular-nums">{`9:16 · ${item.durationSec}s`}</span>
                    </div>
                  ) : (
                    <img
                      src={item.poster}
                      alt={bt(`${item.titleKo} 9:16 포스터`, `${item.titleEn} 9:16 poster`)}
                      width={480}
                      height={854}
                      loading="lazy"
                      decoding="async"
                      onError={() => setFailedPosters((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: true }))}
                      className="block h-full w-full object-cover"
                    />
                  )}
                </div>

                <div className="flex min-w-0 items-center justify-between gap-1.5 px-0.5">
                  <strong className="min-w-0 truncate text-xs font-bold text-fg" title={title}>{title}</strong>
                  <span className="shrink-0 rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-[11px] font-bold text-accent tabular-nums">
                    {`${item.durationSec}s`}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={isActive}
                  aria-label={
                    isActive
                      ? bt(`${item.titleKo} 9:16 훅 닫기`, `Close ${item.titleEn} 9:16 hook`)
                      : bt(`${item.titleKo} 9:16 훅 재생`, `Play ${item.titleEn} 9:16 hook`)
                  }
                  data-testid={`promo-flow-social-hook-toggle-${item.id}`}
                  onClick={() => setActiveId((prev) => (prev === item.id ? null : item.id))}
                  className={`${CARD_ACTION_BASE} ${
                    isActive
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg hover:border-accent/60 hover:bg-raised"
                  }`}
                >
                  {isActive ? <X size={13} className="shrink-0" aria-hidden="true" /> : <Play size={13} className="shrink-0" aria-hidden="true" />}
                  <span className="truncate">{isActive ? bt("닫기", "Close") : bt("재생", "Play")}</span>
                </button>
                <a
                  href={item.src}
                  download={`${item.id}.mp4`}
                  aria-label={bt(`${item.titleKo} MP4 저장`, `Download ${item.titleEn} MP4`)}
                  data-testid={`promo-flow-social-hook-download-${item.id}`}
                  className={`${CARD_ACTION_BASE} border-line bg-panel text-fg hover:border-accent/60 hover:bg-raised`}
                >
                  <Download size={13} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">MP4</span>
                </a>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
