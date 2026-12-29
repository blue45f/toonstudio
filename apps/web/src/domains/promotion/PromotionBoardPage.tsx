import { Bookmark, Clapperboard, Download, Film, Images, Link2, PenLine, Play, RefreshCw, Search, ShieldCheck, SlidersHorizontal, UsersRound, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { PROMOTION_GENRES, PROMOTION_KINDS, PROMOTION_STAGES } from "@toonstudio/contracts/promotion";
import {
  buildPromotionBoardCsv,
  downloadPromotionBoardCsv,
  parsePromotionChannelParam,
  parsePromotionHookWindowParam,
  type PromotionReaChannelId,
  type PromotionReaHookWindowId,
} from "./promotion-board-csv";
import { PromotionCard } from "./PromotionCard";
import { PromotionTeaserAudioPreview } from "./PromotionTeaserAudioPreview";
import { GENRE_EN, KIND_EN, STAGE_EN } from "./promotion-labels";
import { usePromotionFeed } from "./use-promotion-feed";
import "./promotion-community.css";

import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { toast } from "@/shared/lib/toast-store";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { LoadingState } from "@/shared/components/LoadingState";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { useStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";
import { cn } from "@/shared/lib/utils";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const SCOPE = "domains.promotion.PromotionBoardPage";
const PROMOTION_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["promotion-board"];

type PromotionStage = keyof typeof PROMOTION_STAGES;
type PromotionKind = keyof typeof PROMOTION_KINDS;
const STAGE_SCENES: Readonly<Record<PromotionStage, SceneId>> = { amateur: "planes", debut: "press", serializing: "wall" };
const KIND_SCENES: Readonly<Record<PromotionKind, SceneId>> = { series: "unveil", trailer: "cinema", process: "lapse", feedback: "note" };

export function PromotionBoardPage() {
  const bt = useBilingual(SCOPE);
  const lang = useI18n((state) => state.lang);
  const isKo = normalizeLocaleCode(lang) === "ko";
  useDocumentTitle(bt("신작·작가 홍보 커뮤니티 · ToonStudio", "New work & creator spotlight community · ToonStudio"));
  const userId = useApp((state) => state.userId);
  const location = useLocation();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [params, setParams] = useSearchParams(), [search, setSearch] = useState(params.get("q") ?? "");
  const promoChannel = parsePromotionChannelParam(params.get("channel"));
  const hookWindow = parsePromotionHookWindowParam(params.get("hook"));
  const { level: experienceLevel, isExpert } = useStudioUiExperienceLevel();
  const hasFunnelParams = params.has("channel") || params.has("hook");
  const [plannerOpen, setPlannerOpen] = useState(() => hasFunnelParams || isExpert);
  const prevExpertRef = useRef(isExpert);
  useEffect(() => {
    if (prevExpertRef.current === isExpert) return;
    prevExpertRef.current = isExpert;
    setPlannerOpen(isExpert);
  }, [isExpert]);
  const paramQuery = params.get("q") ?? "";
  useEffect(() => {
    setSearch(paramQuery);
  }, [paramQuery]);
  const filters = new URLSearchParams();
  for (const name of ["kind", "stage", "genre", "q", "mine", "saved"]) { const value = params.get(name); if (value) filters.set(name, value); }
  const feed = usePromotionFeed(filters.toString(), userId);
  const setFilter = (name: string, value: string) => setParams((previous) => { const next = new URLSearchParams(previous); if (value && value !== "all") next.set(name, value); else next.delete(name); return next; });
  const setPromoChannel = (nextChannel: PromotionReaChannelId) => {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextChannel === "canvas-first-ep-hook") next.delete("channel");
      else next.set("channel", nextChannel);
      return next;
    }, { replace: true });
  };
  const setHookWindow = (nextHook: PromotionReaHookWindowId) => {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextHook === "3sec-thumb-stop") next.delete("hook");
      else next.set("hook", nextHook);
      return next;
    }, { replace: true });
  };
  const removeSingleFilter = (name: string) => {
    if (name === "q") setSearch("");
    setFilter(name, "");
  };
  const copyFilteredLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${location.pathname}${location.search}${location.hash}`);
      toast(bt("홍보관 링크 복사됨", "Showcase link copied"), { tone: "success" });
    } catch {
      toast(bt("복사하지 못했어요. 주소를 직접 복사해 주세요.", "Could not copy. Copy the URL manually."), { tone: "error" });
    }
  };

  /** 활동 단계와 소개 종류를 그림판 하나에서 고른다. 고른 것을 한 번 더 누르면 풀린다. */
  const setPick = (name: "all" | "stage" | "kind", value = "") => setParams((previous) => {
    const next = new URLSearchParams(previous);
    if (name === "all") { next.delete("stage"); next.delete("kind"); }
    else if (next.get(name) === value) next.delete(name);
    else next.set(name, value);
    return next;
  });

  const activeChips: { key: string; label: string }[] = [];
  const kindVal = params.get("kind");
  if (kindVal && kindVal in PROMOTION_KINDS) {
    const koLabel = PROMOTION_KINDS[kindVal as keyof typeof PROMOTION_KINDS];
    activeChips.push({ key: "kind", label: bt(`유형: ${koLabel}`, `Type: ${KIND_EN[kindVal as keyof typeof PROMOTION_KINDS] ?? koLabel}`) });
  }
  const stageVal = params.get("stage");
  if (stageVal && stageVal in PROMOTION_STAGES) {
    const koLabel = PROMOTION_STAGES[stageVal as keyof typeof PROMOTION_STAGES];
    activeChips.push({ key: "stage", label: bt(`단계: ${koLabel}`, `Stage: ${STAGE_EN[stageVal as keyof typeof PROMOTION_STAGES] ?? koLabel}`) });
  }
  const stageEntries = Object.entries(PROMOTION_STAGES) as [PromotionStage, string][];
  const kindEntries = Object.entries(PROMOTION_KINDS) as [PromotionKind, string][];
  const picked = [
    ...stageEntries.filter(([value]) => value === stageVal).map(([value, label]) => bt(label, STAGE_EN[value])),
    ...kindEntries.filter(([value]) => value === kindVal).map(([value, label]) => bt(label, KIND_EN[value])),
  ];
  const genreVal = params.get("genre");
  if (genreVal) {
    activeChips.push({ key: "genre", label: bt(`장르: ${genreVal}`, `Genre: ${GENRE_EN[genreVal as keyof typeof GENRE_EN] ?? genreVal}`) });
  }
  if (paramQuery) {
    activeChips.push({ key: "q", label: bt(`검색: ${paramQuery}`, `Query: ${paramQuery}`) });
  }
  if (params.get("mine") === "true") {
    activeChips.push({ key: "mine", label: bt("내 게시물", "My posts") });
  }
  if (params.get("saved") === "true") {
    activeChips.push({ key: "saved", label: bt("저장한 작품", "Saved works") });
  }

  const publicPosts = (feed.page?.items ?? []).filter((post) => !post.hidden && !post.archived).slice(0, 24);
  const featuredPost = publicPosts.find((post) => post.cover);
  const handleExportCsv = () => {
    if (publicPosts.length === 0) return;
    const csv = buildPromotionBoardCsv(publicPosts, promoChannel, hookWindow, isKo);
    downloadPromotionBoardCsv("promotion-spotlight-feed.csv", csv);
  };

  const promoChannelOptions: readonly {
    id: PromotionReaChannelId;
    label: string;
    metric: string;
  }[] = [
    {
      id: "canvas-first-ep-hook",
      label: bt("첫 화 직행 표지 카드", "Ep 1 Direct Cover Card"),
      metric: bt(
        "대표 표지에서 1화로 바로 이어지는 진입 경로",
        "A direct path from the featured cover into episode 1",
      ),
    },
    {
      id: "pixiv-comic-pv-reel",
      label: bt("성우·모션 예고 숏폼", "Voice & Motion Teaser Reel"),
      metric: bt(
        "짧은 예고로 분위기를 전하고 책갈피 저장을 유도",
        "A short teaser sets the mood and invites bookmarking",
      ),
    },
    {
      id: "tapas-ink-earlybird",
      label: bt("초반 3화 동시 공개·응원 캠페인", "3-Episode Launch & Reader Cheer"),
      metric: bt(
        "첫 3화를 함께 공개해 정주행 진입을 돕고 응원을 모음",
        "Launching three episodes together helps binge entry and gathers support",
      ),
    },
    {
      id: "comiket-booth-crosspromo",
      label: bt("동인·작가 연합 교차 소개", "Indie Circle Cross-Showcase"),
      metric: bt(
        "작가 간 축전·샘플 교차 노출로 새 독자에게 닿음",
        "Guest art and sample cross-showcases reach new readers",
      ),
    },
  ];

  const hookWindowOptions: readonly {
    id: PromotionReaHookWindowId;
    label: string;
    detail: string;
  }[] = [
    {
      id: "3sec-thumb-stop",
      label: bt("3초 시선 멈춤 컷", "3s Scroll-Stop Key Cut"),
      detail: bt(
        "첫 3초 하이라이트 컷 배치 · 피드 이탈을 막는 도입 구간",
        "First 3-second highlight frame · stops feed scroll bounce",
      ),
    },
    {
      id: "15sec-cliffhanger",
      label: bt("15초 핵심 대사·반전", "15s Key Line & Twist"),
      detail: bt(
        "결정적 대사·반전 연출 뒤 본편 1화 링크로 바로 연결",
        "Decisive dialogue & twist reveal leading straight to Episode 1",
      ),
    },
    {
      id: "60sec-worldview",
      label: bt("60초 세계관·인물 소개", "60s World & Cast Preview"),
      detail: bt(
        "주요 인물 관계도·배경 음악 풀버전 미리보기",
        "Full character relationship map & soundtrack mood preview",
      ),
    },
  ];

  const activeChannel =
    promoChannelOptions.find((item) => item.id === promoChannel) ?? promoChannelOptions[0]!;
  const activeHookWindow =
    hookWindowOptions.find((item) => item.id === hookWindow) ?? hookWindowOptions[0]!;

  return (
    <div data-testid="promotion-board-root" data-ui-experience={experienceLevel} className="pc-shell" data-own-control-size="">
      <CampusObjectSource objects={publicPosts.map((post) => ({
        id: post.id,
        title: post.title,
        href: `/community/promote/${encodeURIComponent(post.id)}`,
        kind: "promotion-post",
        exposure: "public",
      }))} />
      <SceneHead scene="flyers" size="strip" title={bt("작품 홍보", "Showcase")}
        corner={<SiteContextualSubNav pathnameOverride="/community/promote" />}
        action={{ label: bt("소개하기", "Share mine"), icon: PenLine, to: "/community/promote/new" }}
        moreLabel={bt("더보기", "More")}
        more={[
          { label: bt("홍보 영상·트레일러 만들기", "Create a promo trailer"), icon: Clapperboard, to: "/showcase/promo" },
          { label: bt("홍보 영상 자료실", "Promo video library"), icon: Film, to: "/promo-library" },
          { label: bt("컷츠", "Cuts"), icon: Play, to: "/cuts" },
          { label: bt("용역·어시·팀원 찾기", "Find gigs · assistants · teammates"), icon: UsersRound, to: "/collaborate" },
          { label: bt("창작 갤러리", "Creator gallery"), icon: Images, to: "/showcase" },
          { label: bt("새로고침", "Refresh"), icon: RefreshCw, onSelect: feed.refresh, disabled: feed.loading },
          { label: bt("홍보관 링크 복사", "Copy showcase link"), icon: Link2, onSelect: () => void copyFilteredLink() },
          { label: bt("공개 피드 CSV", "Export feed CSV"), icon: Download, onSelect: handleExportCsv, disabled: publicPosts.length === 0 },
          ...(feed.page?.canModerate ? [{ label: bt("홍보 신고 관리", "Promotion report moderation"), icon: ShieldCheck, to: "/community/promote/moderation" }] : []),
        ]} />
      <PageExtra>
        {featuredPost ? null : <p className="m-0">{bt("완성 전의 이야기도, 시작하는 작가도 환영해요.", "Unfinished stories and starting creators are welcome.")}</p>}
        <p className="m-0">{bt("유료 상단 노출 없음 · 도용·스팸 신고 지원", "No paid boosts · Report plagiarism or spam")}</p>
      </PageExtra>
      <div className="my-3">
        <MoreMenu
          label={bt("소개 종류", "Post types")}
          text={picked.length > 0 ? picked.join(" · ") : bt("골라 보기", "Browse by")}
          items={[
            { id: "all", label: bt("전체", "All"), scene: "noticeboard", active: picked.length === 0, onSelect: () => setPick("all") },
            ...stageEntries.map(([value, label]) => ({
              id: `stage-${value}`, label: bt(label, STAGE_EN[value]), scene: STAGE_SCENES[value], active: stageVal === value, onSelect: () => setPick("stage", value),
            })),
            ...kindEntries.map(([value, label]) => ({
              id: `kind-${value}`, label: bt(label, KIND_EN[value]), scene: KIND_SCENES[value], active: kindVal === value, onSelect: () => setPick("kind", value),
            })),
          ]}
        />
      </div>
      {featuredPost ? (
        <Link
          data-testid="promotion-featured"
          className="mt-5 grid overflow-hidden rounded-xl border border-line bg-panel sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
          to={`/community/promote/${encodeURIComponent(featuredPost.id)}`}
          aria-label={bt(`${featuredPost.seriesTitle} 소개 보기`, `View the introduction of ${featuredPost.seriesTitle}`)}
        >
          <img src={featuredPost.cover} alt="" loading="lazy" decoding="async" className="aspect-video h-full w-full object-cover" />
          <span className="flex min-w-0 flex-col justify-center gap-1 p-4">
            <span className="text-sm text-fg-2">{bt("최신 표지 소개", "Newest cover spotlight")}</span>
            <strong className="text-xl text-fg">{featuredPost.seriesTitle}</strong>
            <span className="text-sm text-fg-2">{featuredPost.title}</span>
            <span className="text-sm text-fg-2">{featuredPost.author.name} · {bt(featuredPost.genre, GENRE_EN[featuredPost.genre] ?? featuredPost.genre)} · {bt(PROMOTION_STAGES[featuredPost.stage], STAGE_EN[featuredPost.stage] ?? PROMOTION_STAGES[featuredPost.stage])}</span>
          </span>
        </Link>
      ) : null}
      <section aria-labelledby="pc-discover-title">
        <h2 id="pc-discover-title" className="sr-only">{bt("작품 찾기", "Find works")}</h2>
        {feed.page?.items.length || filters.size > 0 ? <>
        <form className="mt-5 flex gap-2" role="search" onSubmit={(event) => { event.preventDefault(); setFilter("q", search.trim()); }}>
          <label className="sr-only" htmlFor="pc-search">{bt("작품명·제목·태그 검색", "Search by work, title, or tags")}</label>
          <input id="pc-search" className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 text-base text-fg" type="search" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} placeholder={bt("작품 검색", "Search works")} />
          {search.trim() ? <button className="grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-panel text-fg" type="submit" aria-label={bt("검색", "Search")}><Search size={18} aria-hidden="true" /></button> : null}
          <button className="grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-panel text-fg aria-expanded:border-accent" type="button" aria-label={bt("거르기", "Filter")} aria-expanded={filtersOpen} aria-controls="pc-filter-fields" onClick={() => setFiltersOpen((open) => !open)}><SlidersHorizontal size={18} aria-hidden="true" /></button>
        </form>
        <div id="pc-filter-fields" hidden={!filtersOpen} className="mt-3">
        <div className="pc-filters" role="group" aria-label={bt("탐색 상세 필터", "Discovery detail filters")}>
          <label>{bt("장르", "Genre")}
            <select className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" value={params.get("genre") ?? "all"} onChange={(event) => setFilter("genre", event.target.value)}>
              <option value="all">{bt("모든 장르", "All genres")}</option>
              {PROMOTION_GENRES.map((genre) => <option key={genre}>{bt(genre, GENRE_EN[genre] ?? genre)}</option>)}
            </select>
          </label>
          <button className="pc-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={!userId} type="button" aria-pressed={params.get("mine") === "true"} onClick={() => setFilter("mine", params.get("mine") === "true" ? "" : "true")}>{bt("내 게시물", "My posts")}</button>
          <button className="pc-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" disabled={!userId} type="button" aria-pressed={params.get("saved") === "true"} onClick={() => setFilter("saved", params.get("saved") === "true" ? "" : "true")}><Bookmark size={15} aria-hidden="true" />{bt("저장한 작품", "Saved works")}</button>
          {filters.size > 0 && <button className="pc-text-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" type="button" onClick={() => { setParams({}); setSearch(""); }}>{bt("필터 초기화", "Clear filters")}</button>}
        </div>
        </div>
        </> : null}
        {activeChips.length > 0 ? (
          <div
            data-testid="promotion-active-filter-bar"
            className="mt-3 flex flex-wrap items-center gap-2 text-sm"
          >
            <span className="sr-only">{bt("적용된 필터", "Active filters")}</span>
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                data-testid={`promotion-remove-chip-${chip.key}`}
                onClick={() => removeSingleFilter(chip.key)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-accent/45 bg-accent-soft px-3 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span>{chip.label}</span>
                <X size={13} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : null}
      </section>
      <section aria-label={bt("홍보 게시물 목록", "Promotion posts")}>
        {feed.error && (
          <SceneEmpty role="alert" scene="lost" text={feed.error} action={{ label: bt("다시 시도", "Retry"), icon: RefreshCw, onSelect: feed.refresh }} />
        )}
        {feed.loading && !feed.page && (
          <LoadingState variant="cards" cardCount={6} label={bt("새로운 작품을 불러오고 있어요.", "Loading new works…")} />
        )}
        {feed.loading && feed.page && (
          <p className="pc-notice" role="status">{bt("새로운 작품을 불러오고 있어요.", "Loading new works…")}</p>
        )}
        {!feed.loading && !feed.error && feed.page?.items.length === 0 && (
          filters.size > 0
            ? <SceneEmpty scene="seek" text={bt("조건에 맞는 게시물이 없어요", "No posts match these conditions")}
              action={{ label: bt("필터 초기화", "Clear filters"), onSelect: () => { setParams({}); setSearch(""); } }} />
            : <SceneEmpty scene="stall" text={bt("첫 이야기를 기다리고 있어요", "Waiting for the first story")} />
        )}
        <div className="pc-grid">
          {feed.page?.items.map((post, index) => (
            <PromotionCard key={post.id} post={post} index={index} />
          ))}
        </div>
        {feed.page?.hasMore && (
          <div className="pc-load-more">
            <button className="pc-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" type="button" disabled={feed.moreLoading || feed.loading} onClick={() => void feed.loadMore()}>
              {feed.moreLoading ? bt("불러오는 중…", "Loading…") : bt("더 많은 작품 보기", "Show more works")}
            </button>
          </div>
        )}
      </section>
      <SiteDisclosure
        id="promotion-teaser-planner-disclosure"
        title={bt("예고편 구성 도우미", "Teaser planner")}
        icon={Clapperboard}
        badge={4}
        className="mt-8"
        open={plannerOpen}
        onToggle={setPlannerOpen}
      >
      <section
        data-testid="promotion-rea-launch-funnel-bar"
        data-own-control-size=""
        aria-label={bt(
          "신작 런칭 트레일러 및 독자 전환 퍼널 시뮬레이터",
          "New Series Launch Trailer & Reader Conversion Funnel Simulator",
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 [word-break:keep-all]">
          <div>
            <p className="text-xs font-bold tracking-wider text-accent">
              {bt(
                "신작 예고편 · 독자 전환 흐름",
                "NEW SERIES TEASER · READER CONVERSION FLOW",
              )}
            </p>
            <h2 className="mt-1 text-sm font-bold text-fg sm:text-base [word-break:keep-all]">
              {bt(
                "홍보 채널 · 예고편 시간대별 독자 전환 가이드",
                "Promo Channel & Teaser Timeline Conversion Guide",
              )}
            </h2>
          </div>
          <span className="rounded-full border border-line bg-card px-3 py-1 text-xs font-semibold text-fg-2">
            {bt("예고편 4단계 흐름 기준", "4-Step Teaser Timeline")}
          </span>
        </div>

        <div className="mt-3 rounded-xl bg-card/80 px-3 py-2.5">
          <svg
            viewBox="0 0 640 84"
            className="h-auto w-full text-fg-2"
            aria-hidden="true"
          >
            <line
              x1="64"
              y1="30"
              x2="576"
              y2="30"
              stroke="currentColor"
              strokeOpacity="0.28"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <line
              x1="64"
              y1="30"
              x2="576"
              y2="30"
              className="text-accent transition-transform duration-200 ease-out motion-reduce:transition-none"
              style={{
                transformOrigin: "64px 30px",
                transform: `scaleX(${hookWindow === "3sec-thumb-stop" ? 171 / 512 : hookWindow === "15sec-cliffhanger" ? 341 / 512 : 1})`,
              }}
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            />
            {[
              { x: 64, time: bt("0초", "0s"), label: bt("첫 인상", "Opening"), active: true },
              {
                x: 235,
                time: bt("3초", "3s"),
                label: bt("시선 멈춤", "Scroll Stop"),
                active: hookWindow === "3sec-thumb-stop" || hookWindow === "15sec-cliffhanger" || hookWindow === "60sec-worldview",
              },
              {
                x: 405,
                time: bt("15초", "15s"),
                label: bt("핵심 대사", "Key Line"),
                active: hookWindow === "15sec-cliffhanger" || hookWindow === "60sec-worldview",
              },
              {
                x: 576,
                time: bt("본편", "Ep. 1"),
                label: bt("1화 바로가기", "Read Ep. 1"),
                active: hookWindow === "60sec-worldview",
              },
            ].map((node) => (
              <g key={node.x} className={node.active ? "text-accent" : "text-fg-2"}>
                <circle
                  cx={node.x}
                  cy="30"
                  r={node.active ? 10 : 7}
                  fill="currentColor"
                  fillOpacity={node.active ? 0.18 : 0.08}
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <circle cx={node.x} cy="30" r="3.5" fill="currentColor" />
                <text
                  x={node.x}
                  y="14"
                  textAnchor="middle"
                  fill="currentColor"
                  fontSize="11"
                  fontWeight="700"
                >
                  {node.time}
                </text>
                <text
                  x={node.x}
                  y="62"
                  textAnchor="middle"
                  fill="currentColor"
                  fontSize="11"
                  fontWeight={node.active ? "700" : "500"}
                >
                  {node.label}
                </text>
              </g>
            ))}
          </svg>
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div>
            <p className="mb-1.5 text-xs font-semibold text-fg-2">
              {bt("런칭 홍보 채널", "Launch Promo Channel")}
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("런칭 홍보 채널", "Launch Promo Channel")}>
              {promoChannelOptions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`promotion-rea-channel-${item.id}`}
                  aria-pressed={promoChannel === item.id}
                  onClick={() => setPromoChannel(item.id)}
                  className={cn(
                    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    promoChannel === item.id
                      ? "border-accent/60 bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-fg-2">
              {bt("예고편 핵심 구간", "Teaser Focus Window")}
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt("예고편 핵심 구간", "Teaser Focus Window")}>
              {hookWindowOptions.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`promotion-rea-hook-${item.id}`}
                  aria-pressed={hookWindow === item.id}
                  onClick={() => setHookWindow(item.id)}
                  className={cn(
                    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    hookWindow === item.id
                      ? "border-accent/60 bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div
          data-testid="promotion-rea-launch-funnel-status"
          className="mt-3 rounded-xl bg-card px-3.5 py-2.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]"
        >
          <span className="font-bold text-fg">{activeChannel.label}</span>
          {" · "}
          <span>{activeChannel.metric}</span>
          {" | "}
          <span className="font-semibold text-accent">{activeHookWindow.label}</span>
          {" — "}
          <span>{activeHookWindow.detail}</span>
          {" ("}
          <span>
            {bt(
              "연재 홍보 참고 기준",
              "Serialization promo reference benchmarks",
            )}
          </span>
          {")"}
        </div>

        <PromotionTeaserAudioPreview
          channel={promoChannel}
          hookWindow={hookWindow}
          postCount={publicPosts.length}
          isKo={isKo}
        />
      </section>
      </SiteDisclosure>
      <div className="mt-6">
        <AtelierPageVisualHero
          testId="promotion-board-visual-hero"
          imageSrc={PROMOTION_HERO.src}
          imageAlt={bt(PROMOTION_HERO.altKo, PROMOTION_HERO.altEn)}
          eyebrow={bt(PROMOTION_HERO.eyebrowKo, PROMOTION_HERO.eyebrowEn)}
          title={bt(PROMOTION_HERO.titleKo, PROMOTION_HERO.titleEn)}
          subtitle={bt(PROMOTION_HERO.subtitleKo, PROMOTION_HERO.subtitleEn)}
          chips={PROMOTION_HERO.chips.map((chip) => ({
            label: bt(chip.labelKo, chip.labelEn),
            value: bt(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={bt("홍보 게시 원칙 · 공정 노출 기준", "Showcase rules & fair listing")}
          disclosureCount={2}
        >
          <p className="m-0 [word-break:keep-all]">{bt("유료 상단 노출 없이 최신 등록순으로 공개되며, 읽기는 누구나 가능해요.", "Posts appear newest-first with no paid boosts, and anyone can browse freely.")}</p>
          <p className="m-0 [word-break:keep-all]">{bt("등록·댓글·저장은 로그인 후 이용할 수 있고, 도용·스팸·괴롭힘 게시물은 신고할 수 있어요.", "Sign in to post, comment, or save; report plagiarism, spam, or harassment anytime.")}</p>
        </AtelierPageVisualHero>
      </div>
    </div>
  );
}
