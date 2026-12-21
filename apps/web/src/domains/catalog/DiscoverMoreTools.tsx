import {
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
} from "lucide-react";
import { useState } from "react";

import { SiteStepList } from "@/domains/legal/public/site-step-list";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SiteArtSurfaceSpotlight } from "@/shared/components/site-experience/SiteArtSurfaceSpotlight";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { runSafeSameDocumentViewTransition as runSameDocumentViewTransition } from "@/shared/lib/safe-view-transition";
import { cn } from "@/shared/lib/utils";
import {
  DISCOVER_SERIALIZATION_TRACKS,
  type DiscoverSerializationTrackId,
} from "@/shared/navigation/discover-serialization-tracks";
import Link from "@/shared/navigation/router-link";

import { DiscoverTagTriggerFinderCard } from "./DiscoverHubEnhancementCards";
import {
  DiscoverDestinationGrid,
  DiscoverVisualTrackPanel,
  type DiscoverDestinationItem,
} from "./DiscoverVisualTrackCard";
import { snapshotDateLabel, type DiscoverHomeSnapshot } from "./discover-home";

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

const TRACK_EN_LABELS: Readonly<Record<DiscoverSerializationTrackId, string>> = {
  all: "All Unified Tracks",
  originals: "Weekly Originals",
  canvas: "Open Canvas League",
  "wait-free": "Wait-Until-Free (WUF)",
  "cuts-short": "Short-form Cuts & Trailers",
};

const DESTINATIONS: readonly DiscoverDestinationItem[] = [
  { href: "/search", icon: Search, domain: "3d", chip: ["검색", "Search"], title: ["정확히 검색", "Exact search"], body: ["찾는 작품·작가·태그가 있을 때", "When you know a story, creator or tag"] },
  { href: "/explore", icon: Compass, domain: "3d", chip: ["필터", "Filter"], title: ["조건으로 탐색", "Explore by filters"], body: ["장르·태그·상태·플랫폼을 좁혀 발견", "Narrow by genre, tag, status and platform"] },
  { href: "/recommend", icon: Heart, domain: "character", chip: ["취향", "Taste"], title: ["맞춤 추천", "Recommendations"], body: ["내 평가와 선호 장르를 반영한 추천", "Picks from your ratings and favorite genres"] },
  { href: "/ranking", icon: TrendingUp, domain: "draw", chip: ["차트", "Chart"], title: ["통합 랭킹", "Rankings"], body: ["인기·급상승·평점 등 여러 신호로 비교", "Compare popularity, momentum and ratings"] },
  { href: "/calendar", icon: CalendarDays, domain: "market", chip: ["요일", "Schedule"], title: ["연재 캘린더", "Release calendar"], body: ["요일별로 업데이트되는 작품 확인", "See which stories update on each day"] },
  { href: "/random", icon: Shuffle, domain: "character", chip: ["무작위", "Shuffle"], title: ["무작위 작품", "Random story"], body: ["고르기 어려울 때 한 편씩 미리 보기", "Preview one pick at a time when choosing is hard"] },
  { href: "/compare", icon: Swords, domain: "3d", chip: ["비교", "Compare"], title: ["두 작품 비교", "Compare two"], body: ["두 작품의 연재 요일과 읽을 곳 비교", "Compare release days and where to read"] },
  { href: "/library", icon: Library, domain: "market", chip: ["서재", "Library"], title: ["내 서재", "My library"], body: ["저장·평가·읽기 상태로 돌아가기", "Return to saved, rated and in-progress stories"] },
  { href: "/cuts", icon: Clapperboard, domain: "draw", chip: ["컷츠", "Cuts"], title: ["숏폼 컷츠", "Short-form Cuts"], body: ["짧은 세로형 클립으로 명장면 미리 보기", "Preview iconic scenes in vertical short clips"] },
  { href: "/character-chat", icon: MessageCircle, domain: "character", chip: ["대화", "Talk"], title: ["캐릭터 토크", "Character Talk"], body: ["작가가 승인한 설정으로 작품 속 인물과 대화", "Chat with characters using author-approved canon"] },
  // 탐색에서 이어지는 다음 행동 — 작품을 보고 난 뒤 이야기를 나누거나, 내 장면의 참고자료를 찾는다.
  { href: "/community", icon: MessagesSquare, domain: "collab", chip: ["광장", "Plaza"], title: ["작품 이야기 나누기", "Talk about stories"], body: ["작품·작가·팬카페 커뮤니티에서 감상 나누기", "Share impressions in story, creator and fan cafe communities"] },
  { href: "/research", icon: Telescope, domain: "market", chip: ["자료", "Ref"], title: ["참고자료 찾기", "Find references"], body: ["다음 컷에 쓸 사진, 3D 소재, 글꼴", "Images, 3D assets and fonts for your next panel"], highlight: true },
  { href: "/create", icon: NotebookPen, domain: "draw", chip: ["창작", "Create"], title: ["내 작품 만들기", "Create your own story"], body: ["새 원고에서 나의 이야기 시작하기", "Start your own story in a new manuscript"] },
  { href: "/studio/growth-ip#rights", icon: Globe2, domain: "collab", chip: ["IP", "IP"], title: ["IP 확장 · 3컷 파일럿", "IP expansion & 3-cut pilot"], body: ["내 작품의 2차 판권·시즌 펀딩·QR 굿즈 기획", "Plan secondary IP rights, season funding and QR goods"] },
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
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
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
                aria-label={`${bt(...TRACK_SHORT_LABELS[track.id])} · ${bt(track.label, TRACK_EN_LABELS[track.id])}`}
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
        {activeTrack ? <DiscoverVisualTrackPanel track={activeTrack} /> : null}
      </section>

      <div className="border-t border-line/70 pt-5">
        <DiscoverTagTriggerFinderCard />
        <DiscoverDestinationGrid
          destinations={DESTINATIONS.filter(
            (destination) => !["/explore", "/ranking", "/calendar"].includes(destination.href),
          )}
        />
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
        {snapshot ? (
          <SurfaceTelemetryAudioHud
            testId="discover-catalog-telemetry-hud"
            title={bt("추천 선반 구성 분포", "Curated shelf composition")}
            locale={isKo ? "ko" : "en"}
            segments={[
              { id: "today", label: bt("요일 업데이트", "Daily updates"), value: snapshot.todayReleases.length, tone: "accent" },
              { id: "rated", label: bt("평점 상위", "Top rated"), value: snapshot.topRated.length, tone: "good" },
              { id: "free", label: bt("기다무·무료", "Wait-free"), value: snapshot.waitFree.length, tone: "cool" },
              { id: "new", label: bt("신작", "New releases"), value: snapshot.newest.length, tone: "warn" },
            ]}
          />
        ) : null}
        <div className="discover-hub-catalog border-t border-line/60 pt-3">
          <CatalogSnapshotLine snapshot={snapshot} loading={loading} />
        </div>
      </div>
    </div>
  );
}
