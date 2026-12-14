import {
  ArrowRight,
  CalendarDays,
  Clapperboard,
  Compass,
  Globe2,
  Heart,
  Library,
  MessageCircle,
  MessagesSquare,
  NotebookPen,
  Search,
  Shuffle,
  Swords,
  Telescope,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { SiteLinkCard } from "@/domains/legal/public/site-link-card";
import { SiteStepList } from "@/domains/legal/public/site-step-list";
import { SiteArtSurfaceSpotlight } from "@/shared/components/site-experience/SiteArtSurfaceSpotlight";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { runSafeSameDocumentViewTransition as runSameDocumentViewTransition } from "@/shared/lib/safe-view-transition";
import { cn } from "@/shared/lib/utils";
import {
  DISCOVER_SERIALIZATION_TRACKS,
  type DiscoverSerializationTrackId,
} from "@/shared/navigation/discover-serialization-tracks";
import Link from "@/shared/navigation/router-link";

import { DiscoverTagTriggerFinderCard } from "./DiscoverHubEnhancementCards";
import { snapshotDateLabel, type DiscoverHomeSnapshot } from "./discover-home";

/** 카드·트랙 안내 일러스트가 깨지거나 오프라인일 때 빈 영역 대신 토큰 배지를 표시한다. */
function DiscoverCardArt({
  src,
  className,
  fallbackLabel,
}: {
  readonly src: string;
  readonly className?: string;
  readonly fallbackLabel: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = !src || failedSrc === src;
  return failed ? (
    <span
      aria-hidden="true"
      data-testid="discover-art-fallback"
      className={cn(
        "grid place-items-center bg-panel px-2 text-center text-xs font-semibold text-fg-2",
        className,
      )}
    >
      {fallbackLabel}
    </span>
  ) : (
    <img
      ref={(node) => {
        if (node && node.complete && node.naturalWidth === 0 && failedSrc !== src) {
          setFailedSrc(src);
        }
      }}
      src={src}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      onError={() => setFailedSrc(src)}
      className={className}
    />
  );
}

const TRACK_SHORT_LABELS: Readonly<Record<DiscoverSerializationTrackId, readonly [string, string]>> = {
  all: ["전체", "All"],
  originals: ["정기 연재", "Originals"],
  canvas: ["자유 연재", "Open series"],
  "wait-free": ["기다리면 무료", "Wait free"],
  "cuts-short": ["짧은 영상", "Short clips"],
};
/** 스냅샷 수치는 정확한 값이라 약식(6만) 대신 천 단위 구분으로 보여 준다. */
const COUNT_FORMAT = new Intl.NumberFormat("en-US");

const QUICK_DISCOVERY_PRESETS: readonly {
  readonly href: string;
  readonly label: readonly [string, string];
}[] = [
  { href: "/explore?status=ongoing&sort=popular", label: ["연재중 인기작", "Popular ongoing"] },
  { href: "/explore?status=completed&sort=popular", label: ["완결 정주행", "Completed binge"] },
  { href: "/explore?minRating=4.5&sort=rating", label: ["평점 4.5+ 명작", "4.5+ top rated"] },
  { href: "/cuts", label: ["숏폼 컷츠", "Short-form Cuts"] },
  { href: "/character-chat", label: ["AI 캐릭터 토크", "Character Talk"] },
];

const SERIALIZATION_TRACK_EN: Readonly<
  Record<DiscoverSerializationTrackId, { readonly label: string; readonly description: string; readonly secondaryLabel: string }>
> = {
  all: {
    label: "All Unified Tracks",
    description: "Browse weekly originals, open Canvas leagues, Wait-Until-Free hits, and short-form Cuts in one place.",
    secondaryLabel: "Live Rankings",
  },
  originals: {
    label: "Weekly Originals",
    description: "Explore official Monday-to-Sunday serialized series and weekly spotlight hits.",
    secondaryLabel: "Originals Chart",
  },
  canvas: {
    label: "Open Canvas League",
    description: "Discover indie series published freely by creators and promoted through reader momentum.",
    secondaryLabel: "Start Canvas Series",
  },
  "wait-free": {
    label: "Wait-Until-Free (WUF)",
    description: "Catch major serialized hits that unlock free episodes on a timer plus full-free binge titles.",
    secondaryLabel: "Browse WUF Titles",
  },
  "cuts-short": {
    label: "Short-form Cuts & Trailers",
    description: "Browse short clips and trailers to find a story.",
    secondaryLabel: "Open Cuts Feed",
  },
};

interface DiscoverDestination {
  readonly href: string;
  readonly icon: LucideIcon;
  readonly title: readonly [string, string];
  readonly body: readonly [string, string];
  /** 탐색을 넘어 제작으로 이어지는 진입점(리서치)은 눈에 띄게 강조한다. */
  readonly highlight?: boolean;
}

const DESTINATIONS: readonly DiscoverDestination[] = [
  { href: "/search", icon: Search, title: ["정확히 검색", "Exact search"], body: ["찾는 작품·작가·태그가 있을 때", "When you know a story, creator or tag"] },
  { href: "/explore", icon: Compass, title: ["조건으로 탐색", "Explore by filters"], body: ["장르·태그·상태·플랫폼을 좁혀 발견", "Narrow by genre, tag, status and platform"] },
  { href: "/recommend", icon: Heart, title: ["맞춤 추천", "Recommendations"], body: ["내 평가와 선호 장르를 반영한 추천", "Picks from your ratings and favorite genres"] },
  { href: "/ranking", icon: TrendingUp, title: ["통합 랭킹", "Rankings"], body: ["인기·급상승·평점 등 여러 신호로 비교", "Compare popularity, momentum and ratings"] },
  { href: "/calendar", icon: CalendarDays, title: ["연재 캘린더", "Release calendar"], body: ["요일별로 업데이트되는 작품 확인", "See which stories update on each day"] },
  { href: "/random", icon: Shuffle, title: ["무작위 작품", "Random story"], body: ["고르기 어려울 때 한 편씩 미리 보기", "Preview one pick at a time when choosing is hard"] },
  { href: "/compare", icon: Swords, title: ["두 작품 비교", "Compare two"], body: ["두 작품의 연재 요일과 읽을 곳 비교", "Compare release days and where to read"] },
  { href: "/library", icon: Library, title: ["내 서재", "My library"], body: ["저장·평가·읽기 상태로 돌아가기", "Return to saved, rated and in-progress stories"] },
  { href: "/cuts", icon: Clapperboard, title: ["숏폼 컷츠", "Short-form Cuts"], body: ["짧은 세로형 클립으로 명장면 미리 보기", "Preview iconic scenes in vertical short clips"] },
  { href: "/character-chat", icon: MessageCircle, title: ["캐릭터 토크", "Character Talk"], body: ["작가가 승인한 설정으로 작품 속 인물과 대화", "Chat with characters using author-approved canon"] },
  // 탐색에서 이어지는 다음 행동 — 작품을 보고 난 뒤 이야기를 나누거나, 내 장면의 참고자료를 찾는다.
  { href: "/community", icon: MessagesSquare, title: ["작품 이야기 나누기", "Talk about stories"], body: ["작품·작가·팬카페 커뮤니티에서 감상 나누기", "Share impressions in story, creator and fan cafe communities"] },
  { href: "/research", icon: Telescope, title: ["참고자료 찾기", "Find references"], body: ["다음 컷에 쓸 사진, 3D 소재, 글꼴", "Images, 3D assets and fonts for your next panel"], highlight: true },
  { href: "/create", icon: NotebookPen, title: ["내 작품 만들기", "Create your own story"], body: ["새 원고에서 나의 이야기 시작하기", "Start your own story in a new manuscript"] },
  { href: "/studio/growth-ip#rights", icon: Globe2, title: ["IP 확장 · 3컷 파일럿", "IP expansion & 3-cut pilot"], body: ["내 작품의 2차 판권·시즌 펀딩·QR 굿즈 기획", "Plan secondary IP rights, season funding and QR goods"] },
];

/** 공개 카탈로그 수치와 기준일은 실제 스냅샷만 사용한다. */
function CatalogSnapshotLine({ snapshot, loading }: { readonly snapshot: DiscoverHomeSnapshot | null; readonly loading: boolean }) {
  const bt = useBilingual("DiscoverHubPage");
  const dateLabel = snapshot?.generatedAt ? snapshotDateLabel(snapshot.generatedAt) : null;
  const rawStats = snapshot?.stats;
  const hasValidStats =
    rawStats != null &&
    typeof rawStats.titles === "number" &&
    Number.isFinite(rawStats.titles) &&
    typeof rawStats.platforms === "number" &&
    Number.isFinite(rawStats.platforms) &&
    typeof rawStats.genres === "number" &&
    Number.isFinite(rawStats.genres);
  const stats = hasValidStats
    ? [
        { label: bt("작품", "stories"), value: COUNT_FORMAT.format(rawStats.titles) },
        { label: bt("플랫폼", "platforms"), value: COUNT_FORMAT.format(rawStats.platforms) },
        { label: bt("장르", "genres"), value: COUNT_FORMAT.format(rawStats.genres) },
      ]
    : null;

  return (
    <div
      aria-label={bt("공개 카탈로그 요약", "Public catalog summary")}
      role="group"
      className={cn(
        "discover-hub-snapshot flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs",
        "border-line/70 text-fg-3",
      )}
    >
      {stats ? (
        <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {stats.map((stat) => (
            <div key={stat.label} className="flex items-baseline gap-1">
              <dt className="order-2">{stat.label}</dt>
              <dd className={cn("numeral order-1 text-sm font-semibold", "text-fg")}>{stat.value}</dd>
            </div>
          ))}
        </dl>
      ) : loading ? (
        <span data-slot="skeleton" aria-hidden="true" className="skeleton block h-4 w-56" />
      ) : (
        <span>{bt("카탈로그 요약을 지금은 확인할 수 없어요.", "The catalog summary isn't available right now.")}</span>
      )}
      <span className="flex flex-wrap items-center gap-x-1.5">
        {dateLabel ? <span>{`${dateLabel} ${bt("기준 공개 카탈로그", "public catalog snapshot")} ·`}</span> : null}
        <Link href="/about/data" className={cn("inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline", "text-accent")}>
          {bt("데이터 출처", "Data sources")}
        </Link>
      </span>
    </div>
  );
}

/** 처음 펼친 뒤에는 마운트를 유지해 연재 방식과 조건 선택을 보존한다. */
export function DiscoverMoreTools({ snapshot, loading }: {
  readonly snapshot: DiscoverHomeSnapshot | null;
  readonly loading: boolean;
}) {
  const bt = useBilingual("DiscoverHubPage");
  const [activeTrackId, setActiveTrackId] = useState<DiscoverSerializationTrackId>("all");
  const activeTrack =
    DISCOVER_SERIALIZATION_TRACKS.find((track) => track.id === activeTrackId) ??
    DISCOVER_SERIALIZATION_TRACKS[0];

  return (
    <div className="space-y-6">
      <div className="discover-hub-genres space-y-3">
        <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
          {bt("상황별 빠른 탐색", "Quick discovery presets")}
        </h3>
        <nav aria-label={bt("상황별 빠른 탐색", "Quick discovery presets")}>
          <ul className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible">
            {QUICK_DISCOVERY_PRESETS.map((preset) => (
              <li key={preset.href} className="shrink-0">
                <Link
                  href={preset.href}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel/70 px-3 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  {bt(...preset.label)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      <section
        aria-label={bt("연재 트랙 스위처", "Serialization track switcher")}
        data-testid="discover-serialization-track-switcher"
        className="discover-hub-tracks border-t border-line/70 pt-5"
      >
        <h3 className="mb-2.5 text-sm font-semibold text-fg [word-break:keep-all]">
          {bt("연재 방식으로 찾기", "Find by release format")}
        </h3>
        <div className="discover-hub-track-tabs" data-own-control-size="true" role="tablist" aria-label={bt("연재 트랙 선택", "Select serialization track")}>
          {DISCOVER_SERIALIZATION_TRACKS.map((track) => {
            const selected = track.id === activeTrackId;
            return (
              <button
                key={track.id}
                type="button"
                role="tab"
                id={`discover-track-${track.id}`}
                aria-controls="discover-track-panel"
                aria-label={`${bt(...TRACK_SHORT_LABELS[track.id])} · ${bt(track.label, SERIALIZATION_TRACK_EN[track.id].label)}`}
                tabIndex={selected ? 0 : -1}
                aria-selected={selected}
                onKeyDown={(event) => {
                  const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
                  if (!keys.includes(event.key)) return;
                  event.preventDefault();
                  const index = DISCOVER_SERIALIZATION_TRACKS.findIndex((item) => item.id === track.id);
                  const count = DISCOVER_SERIALIZATION_TRACKS.length;
                  const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? count - 1
                    : (index + (event.key === "ArrowRight" ? 1 : -1) + count) % count;
                  const next = DISCOVER_SERIALIZATION_TRACKS[nextIndex];
                  if (next) {
                    setActiveTrackId(next.id);
                    document.getElementById(`discover-track-${next.id}`)?.focus();
                  }
                }}
                onClick={() => {
                  runSameDocumentViewTransition(() => {
                    setActiveTrackId(track.id);
                  });
                }}
                className={cn(
                  "inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg border px-1 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none",
                  selected
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-panel/70 text-fg-2 hover:border-line-strong hover:text-fg",
                )}
              >
                <span aria-hidden="true">{bt(...TRACK_SHORT_LABELS[track.id])}</span>
              </button>
            );
          })}
        </div>
        {activeTrack ? (
          <div key={activeTrack.id} id="discover-track-panel" role="tabpanel" aria-labelledby={`discover-track-${activeTrack.id}`} className="ink-cascade mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-3 text-xs text-fg-2">
            <div className="flex min-w-0 items-center gap-3">
              <DiscoverCardArt
                src={
                  activeTrack.id === "originals"
                    ? "/assets/site-experience/site-art-v1/cards/nb-ranking-constellation-640.webp"
                    : activeTrack.id === "canvas"
                      ? "/assets/site-experience/site-art-v1/cards/nb-community-plaza-640.webp"
                      : activeTrack.id === "wait-free"
                        ? "/assets/site-experience/site-art-v1/cards/nb-library-archive-640.webp"
                        : activeTrack.id === "cuts-short"
                          ? "/assets/site-experience/site-art-v1/cards/nb-showcase-premiere-640.webp"
                          : "/assets/site-experience/site-art-v1/cards/nb-discover-spotlight-640.webp"
                }
                fallbackLabel={activeTrack.badge}
                className="h-12 w-20 shrink-0 rounded-lg border border-line/70 object-cover"
              />
              <p className="min-w-0 max-w-2xl break-keep [overflow-wrap:anywhere]">{bt(activeTrack.description, SERIALIZATION_TRACK_EN[activeTrack.id].description)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={activeTrack.primaryRoute}
                className={buttonClass({ size: "sm", className: "ink-arrow min-h-11 gap-1.5 rounded-lg px-4 text-xs font-medium" })}
              >
                {bt(activeTrack.label, SERIALIZATION_TRACK_EN[activeTrack.id].label)} {bt("열기", "Open")}
                <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" />
              </Link>
              <Link
                href={activeTrack.secondaryRoute}
                className={buttonClass({ variant: "ghost", size: "sm", className: "min-h-11 rounded-lg px-3.5 text-xs font-medium" })}
              >
                {bt(activeTrack.secondaryLabel, SERIALIZATION_TRACK_EN[activeTrack.id].secondaryLabel)}
              </Link>
            </div>
          </div>
        ) : null}
      </section>

      <div className="border-t border-line/70 pt-5">
        <DiscoverTagTriggerFinderCard />
        <div className="mt-4 grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2 sm:gap-3 lg:grid-cols-3">
          {DESTINATIONS.filter((destination) => !["/explore", "/ranking", "/calendar"].includes(destination.href)).map((destination) => (
            <SiteLinkCard key={destination.href} layout="tile" href={destination.href} icon={destination.icon}
              title={bt(...destination.title)} description={bt(...destination.body)}
              className={cn("h-full", destination.highlight ? "border-line-strong bg-panel" : undefined)} />
          ))}
        </div>
      </div>

      <div data-testid="discover-30s-guide" className="space-y-4 border-t border-line/70 pt-5">
        <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">
          {bt("처음이라면 30초 안내 · 카탈로그 출처", "30-second guide & catalog sources")}
        </h3>
        <SiteArtSurfaceSpotlight cardId="nb-discover-spotlight" compact collapsible={false} />
        <SiteStepList
          steps={[
            bt("찾는 제목이 있으면 위 검색창에 바로 입력해요.", "If you know the title, type it into the search field above."),
            bt("제목이 없으면 장르나 조건 탐색, 맞춤 추천을 골라요.", "If you only know your taste, pick a genre, Explore or Recommendations."),
            bt("결정이 어렵다면 랭킹·랜덤·비교로 후보를 줄여요.", "If choosing is hard, narrow candidates with Rankings, Random or Compare."),
          ]}
        />
        <div className="discover-hub-catalog border-t border-line/60 pt-3">
          <CatalogSnapshotLine snapshot={snapshot} loading={loading} />
        </div>
      </div>
    </div>
  );
}
