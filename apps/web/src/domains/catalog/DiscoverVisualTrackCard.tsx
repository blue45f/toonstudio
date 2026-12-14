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
  readonly tag: readonly [string, string];
  readonly summaryKo: string;
  readonly summaryEn: string;
  readonly labelEn: string;
  readonly secondaryEn: string;
}

const TRACK_VISUAL_SPECS: Readonly<Record<DiscoverSerializationTrackId, TrackVisualSpec>> = {
  all: {
    src: "/assets/site-experience/site-art-v1/cards/nb-discover-spotlight-640.webp",
    domain: "3d",
    tag: ["통합 트랙", "All tracks"],
    summaryKo: "정기 연재·자유 연재·기다리면 무료·짧은 컷츠를 한 화면에서 넘겨 봐요.",
    summaryEn: "Browse originals, open series, wait-free hits, and short cuts in one view.",
    labelEn: "All Unified Tracks",
    secondaryEn: "Live Rankings",
  },
  originals: {
    src: "/assets/site-experience/site-art-v1/cards/nb-ranking-constellation-640.webp",
    domain: "draw",
    tag: ["요일 정식", "Weekly"],
    summaryKo: "월~일 공식 연재작과 주간 화제작을 요일 흐름에 맞춰 찾아봐요.",
    summaryEn: "Follow Monday-to-Sunday official series and weekly spotlight picks.",
    labelEn: "Weekly Originals",
    secondaryEn: "Originals Chart",
  },
  canvas: {
    src: "/assets/site-experience/site-art-v1/cards/nb-community-plaza-640.webp",
    domain: "collab",
    tag: ["자유 연재", "Indie"],
    summaryKo: "작가가 자유롭게 올린 신작과 독자 추천으로 성장하는 도전작을 만나요.",
    summaryEn: "Discover creator-published indie series powered by reader momentum.",
    labelEn: "Open Canvas League",
    secondaryEn: "Start Canvas Series",
  },
  "wait-free": {
    src: "/assets/site-experience/site-art-v1/cards/nb-library-archive-640.webp",
    domain: "market",
    tag: ["무료 회차", "Wait-Free"],
    summaryKo: "시간마다 무료 회차가 열리는 인기작과 전편 무료 정주행작을 모았어요.",
    summaryEn: "Catch timer-unlocked hits and full-free bingeable stories together.",
    labelEn: "Wait-Until-Free (WUF)",
    secondaryEn: "Browse WUF Titles",
  },
  "cuts-short": {
    src: "/assets/site-experience/site-art-v1/cards/nb-showcase-premiere-640.webp",
    domain: "character",
    tag: ["숏폼 컷츠", "Short Cuts"],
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
        className="grid aspect-video w-full place-items-center rounded-xl border border-line bg-panel px-3 text-center text-xs font-semibold text-fg-2"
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
      className="aspect-video w-full rounded-xl border border-line/70 object-cover"
    />
  );
}

/** 연재 트랙 선택 시 대형 16:9 리마스터 아트워크와 1줄 요약, 44px 진입 링크를 제공한다. */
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
      className="atelier-chromatic-card ink-cascade mt-3 grid gap-4 p-4 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] sm:items-center"
    >
      <div className="min-w-0">
        <TrackVisualArtwork
          src={spec.src}
          alt={bt(`${trackTitle} 안내 아트워크`, `${trackTitle} visual guide artwork`)}
          fallbackLabel={track.badge}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold text-fg"
            style={{ borderColor: pigment.border, backgroundColor: pigment.soft }}
          >
            <span aria-hidden="true" className="size-1.5 rounded-full" style={{ backgroundColor: pigment.main }} />
            {bt(...spec.tag)}
          </span>
          <strong className="text-sm font-semibold text-fg [word-break:keep-all]">{trackTitle}</strong>
        </div>
        <p className="min-w-0 text-xs leading-relaxed text-fg-2 [word-break:keep-all] sm:text-sm">
          {bt(spec.summaryKo, spec.summaryEn)}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={track.primaryRoute}
            className={buttonClass({ size: "sm", className: "ink-arrow min-h-11 gap-1.5 rounded-lg px-4 text-xs font-medium" })}
          >
            {trackTitle} {bt("열기", "Open")}
            <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" />
          </Link>
          <Link
            href={track.secondaryRoute}
            className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 rounded-lg px-3.5 text-xs font-medium" })}
          >
            {bt(track.secondaryLabel, spec.secondaryEn)}
          </Link>
        </div>
      </div>
    </div>
  );
}

/** 탐색 보조 목적지 타일 그리드 — 역할별 도메인 안료 칩과 입체 호버 카드를 적용한다. */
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
              badge={
                <span
                  aria-hidden="true"
                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold text-fg"
                  style={{ borderColor: pigment.border, backgroundColor: pigment.soft }}
                >
                  <span className="size-1.5 rounded-full" style={{ backgroundColor: pigment.main }} />
                  {bt(...destination.chip)}
                </span>
              }
              className={cn("atelier-chromatic-card h-full", destination.highlight ? "border-line-strong bg-panel" : undefined)}
            />
          </div>
        );
      })}
    </div>
  );
}
