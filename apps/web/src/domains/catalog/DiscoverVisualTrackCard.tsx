import { ArrowRight, type LucideIcon } from "lucide-react";
import { useState, type CSSProperties } from "react";

import { SiteLinkCard } from "@/domains/legal/public/site-link-card";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import type {
  DiscoverSerializationTrack,
  DiscoverSerializationTrackId,
} from "@/shared/navigation/webtoon-platform-router-ux-model";

export type DiscoverDomainPigment = "draw" | "3d" | "character" | "market" | "collab";

export interface DiscoverDestinationItem {
  readonly href: string;
  readonly icon: LucideIcon;
  readonly title: readonly [string, string];
  readonly body: readonly [string, string];
  readonly domain: DiscoverDomainPigment;
  readonly chip: readonly [string, string];
  readonly highlight?: boolean;
}

interface TrackVisualSpec {
  readonly src: string;
  readonly domain: DiscoverDomainPigment;
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly labelEn: string;
  readonly secondaryEn: string;
}

const TRACK_VISUAL_SPECS: Readonly<Record<DiscoverSerializationTrackId, TrackVisualSpec>> = {
  all: {
    src: "/assets/site-experience/site-art-v1/cards/nb-discover-spotlight-640.webp",
    domain: "3d",
    summaryKo: "정기 연재·자유 연재·기다리면 무료·짧은 컷츠를 한 화면에서 넘겨 봐요.",
    summaryEn: "Browse originals, open series, wait-free hits, and short cuts in one view.",
    labelEn: "All Unified Tracks",
    secondaryEn: "Live Rankings",
  },
  originals: {
    src: "/assets/site-experience/site-art-v1/cards/nb-ranking-constellation-640.webp",
    domain: "draw",
    summaryKo: "월~일 공식 연재작과 주간 화제작을 요일 흐름에 맞춰 찾아봐요.",
    summaryEn: "Follow Monday-to-Sunday official series and weekly spotlight picks.",
    labelEn: "Weekly Originals",
    secondaryEn: "Originals Chart",
  },
  canvas: {
    src: "/assets/site-experience/site-art-v1/cards/nb-community-plaza-640.webp",
    domain: "collab",
    summaryKo: "작가가 자유롭게 올린 신작과 독자 추천으로 성장하는 도전작을 만나요.",
    summaryEn: "Discover creator-published indie series powered by reader momentum.",
    labelEn: "Open Canvas League",
    secondaryEn: "Start Canvas Series",
  },
  "wait-free": {
    src: "/assets/site-experience/site-art-v1/cards/nb-library-archive-640.webp",
    domain: "market",
    summaryKo: "시간마다 무료 회차가 열리는 인기작과 전편 무료 정주행작을 모았어요.",
    summaryEn: "Catch timer-unlocked hits and full-free bingeable stories together.",
    labelEn: "Wait-Until-Free (WUF)",
    secondaryEn: "Browse WUF Titles",
  },
  "cuts-short": {
    src: "/assets/site-experience/site-art-v1/cards/nb-showcase-premiere-640.webp",
    domain: "character",
    summaryKo: "1분 안팎 세로 컷츠와 트레일러로 작품 분위기를 빠르게 미리 봐요.",
    summaryEn: "Preview story mood in under a minute with vertical cuts and trailers.",
    labelEn: "Short-form Cuts & Trailers",
    secondaryEn: "Open Cuts Feed",
  },
};

function domainPigmentVars(domain: DiscoverDomainPigment) {
  const main = `var(--spectrum-pigment-${domain})`;
  const soft = `var(--spectrum-pigment-${domain}-soft)`;
  const border = `var(--spectrum-pigment-${domain}-border)`;
  return {
    main,
    soft,
    border,
    style: {
      "--spectrum-domain-pigment": main,
      "--spectrum-domain-pigment-soft": soft,
      "--spectrum-domain-pigment-border": border,
    } as CSSProperties,
  };
}

const ARTWORK_HAIRLINE_FRAME =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10 [[data-design-theme=contrast]_&]:outline-line-strong forced-colors:outline-[CanvasText]";

function TrackVisualArtwork({
  src,
  alt,
  fallbackLabel,
}: {
  readonly src: string;
  readonly alt: string;
  readonly fallbackLabel: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) {
    return (
      <span
        aria-hidden="true"
        data-testid="discover-art-fallback"
        className={`grid aspect-video w-full place-items-center rounded-lg bg-panel px-3 text-center text-xs font-semibold text-fg-2 [word-break:keep-all] ${ARTWORK_HAIRLINE_FRAME}`}
      >
        {fallbackLabel}
      </span>
    );
  }
  return (
    <img
      ref={(node) => {
        if (node && node.complete && node.naturalWidth === 0 && failedSrc !== src) setFailedSrc(src);
      }}
      src={src}
      alt={alt}
      width={640}
      height={360}
      loading="lazy"
      decoding="async"
      onError={() => setFailedSrc(src)}
      className={`aspect-video w-full rounded-lg bg-panel object-cover ${ARTWORK_HAIRLINE_FRAME}`}
    />
  );
}

/** 연재 트랙 선택 시 동심 곡률의 16:9 아트워크와 1줄 요약, 44px 진입 링크를 제공한다. */
export function DiscoverVisualTrackPanel({ track }: { readonly track: DiscoverSerializationTrack }) {
  const bt = useBilingual("DiscoverVisualTrackCard");
  const spec = TRACK_VISUAL_SPECS[track.id];
  const pigment = domainPigmentVars(spec.domain);
  const trackTitle = bt(track.label, spec.labelEn);

  return (
    <div
      key={track.id}
      id="discover-track-panel"
      role="tabpanel"
      aria-labelledby={`discover-track-${track.id}`}
      data-testid="discover-visual-track-panel"
      data-spectrum-domain={spec.domain}
      style={pigment.style}
      className="ink-cascade mt-3 grid gap-4 rounded-[1.25rem] border border-line bg-card p-3 transition-[border-color,background-color] duration-150 ease-out hover:border-line-strong focus-within:border-line-strong motion-reduce:transition-none sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:items-center"
    >
      <div className="min-w-0">
        <TrackVisualArtwork
          src={spec.src}
          alt={bt(`${trackTitle} 안내 아트워크`, `${trackTitle} visual guide artwork`)}
          fallbackLabel={track.badge}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: pigment.main }} />
          <strong className="text-sm font-semibold text-fg [word-break:keep-all]">{trackTitle}</strong>
        </div>
        <p className="min-w-0 text-xs leading-relaxed text-fg-2 [word-break:keep-all] sm:text-sm">
          {bt(spec.summaryKo, spec.summaryEn)}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={track.primaryRoute}
            className={buttonClass({
              variant: "outline",
              size: "sm",
              className: "ink-arrow min-h-11 gap-1.5 rounded-lg px-4 text-xs font-medium [word-break:keep-all] motion-reduce:transform-none motion-reduce:transition-none",
            })}
          >
            {trackTitle} {bt("열기", "Open")}
            <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" />
          </Link>
          <Link
            href={track.secondaryRoute}
            className={buttonClass({
              variant: "ghost",
              size: "sm",
              className: "min-h-11 rounded-lg px-3.5 text-xs font-medium [word-break:keep-all] motion-reduce:transform-none motion-reduce:transition-none",
            })}
          >
            {bt(track.secondaryLabel, spec.secondaryEn)}
          </Link>
        </div>
      </div>
    </div>
  );
}

/** 탐색 보조 목적지 타일 그리드 — 중복 배지를 덜어 제목과 1줄 안내에 시선을 모은다. */
export function DiscoverDestinationGrid({ destinations }: { readonly destinations: readonly DiscoverDestinationItem[] }) {
  const bt = useBilingual("DiscoverVisualTrackCard");

  return (
    <div data-testid="discover-destination-grid" className="mt-4 grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2 sm:gap-3 lg:grid-cols-3">
      {destinations.map((destination) => {
        const pigment = domainPigmentVars(destination.domain);
        return (
          <div key={destination.href} data-spectrum-domain={destination.domain} style={pigment.style} className="min-w-0">
            <SiteLinkCard
              layout="tile"
              href={destination.href}
              icon={destination.icon}
              title={bt(...destination.title)}
              description={bt(...destination.body)}
              className={cn(
                "h-full min-h-11 duration-150 motion-reduce:transform-none motion-reduce:transition-none [word-break:keep-all]",
                destination.highlight ? "border-line-strong bg-panel" : undefined,
              )}
            />
          </div>
        );
      })}
    </div>
  );
}
