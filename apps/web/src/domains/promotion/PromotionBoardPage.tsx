import { ArrowRight, Bookmark, Check, Clapperboard, Download, Link2, PenLine, RefreshCw, Search, Compass, X } from "lucide-react";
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
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { LoadingState } from "@/shared/components/LoadingState";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { normalizeLocaleCode, useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp } from "@/shared/lib/store";
import { cn } from "@/shared/lib/utils";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

const SCOPE = "domains.promotion.PromotionBoardPage";
const PROMOTION_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["promotion-board"];

export function PromotionBoardPage() {
  const bt = useBilingual(SCOPE);
  const lang = useI18n((state) => state.lang);
  const isKo = normalizeLocaleCode(lang) === "ko";
  useDocumentTitle(bt("신작·작가 홍보 커뮤니티 · ToonStudio", "New work & creator spotlight community · ToonStudio"));
  const userId = useApp((state) => state.userId);
  const location = useLocation();
  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const [params, setParams] = useSearchParams(), [search, setSearch] = useState(params.get("q") ?? "");
  const promoChannel = parsePromotionChannelParam(params.get("channel"));
  const hookWindow = parsePromotionHookWindowParam(params.get("hook"));
  const paramQuery = params.get("q") ?? "";
  useEffect(() => {
    setSearch(paramQuery);
  }, [paramQuery]);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);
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
      setCopiedLink(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  };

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
    <div className="pc-shell" data-own-control-size="">
      <CampusObjectSource objects={publicPosts.map((post) => ({
        id: post.id,
        title: post.title,
        href: `/community/promote/${encodeURIComponent(post.id)}`,
        kind: "promotion-post",
        exposure: "public",
      }))} />
      <SiteContextualSubNav pathnameOverride="/community/promote" />
      <header className="pc-hero pc-hero-stage">
        <div className="pc-hero-art" aria-hidden="true">
          <img
            src="/brand/hero/promote-spotlight-1680.webp"
            srcSet="/brand/hero/promote-spotlight-960.webp 960w, /brand/hero/promote-spotlight-1680.webp 1680w"
            sizes="(max-width: 768px) 100vw, 1200px"
            width={1680}
            height={560}
            alt=""
            fetchPriority="high"
            className="motion-safe:animate-fade-up"
          />
          <span className="pc-hero-scrim" />
        </div>
        <p className="pc-hero-caption">
          {bt("작품 홍보 · 신작 스포트라이트 일러스트", "Story showcase & debut spotlight illustration")}
        </p>
        <div>
          <p className="pc-eyebrow"><Compass size={16} aria-hidden="true" /> {bt("툰스튜디오 · 창작자 스포트라이트", "TOONSTUDIO · CREATOR SPOTLIGHT")}</p>
          <h1>{bt("아직 발견하지 못한,", "Stories you haven't found yet,")}<br /><em>{bt("당신의 다음 웹툰.", "your next webtoon.")}</em></h1>
          <p className="pc-lead">{bt("첫 연재의 설렘부터 한 편의 트레일러까지.", "From the thrill of a first serialization to a full trailer.")}<br />{bt("새로운 작가를 만나고, 만드는 과정을 응원해 주세요.", "Meet new creators and cheer on their process.")}</p>
          <div className="pc-actions">
            <Link className="pc-button pc-primary min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" to="/community/promote/new"><PenLine size={17} aria-hidden="true" />{bt("내 작품 소개하기", "Introduce my work")}</Link>
            <Link className="pc-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" to="/showcase/promo"><Clapperboard size={16} aria-hidden="true" />{bt("홍보 영상·트레일러 만들기", "Create a promo trailer")} <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link className="pc-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" to="/collaborate">{bt("용역·어시·팀원 찾기", "Find gigs · assistants · teammates")} <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link className="pc-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" to="/showcase">{bt("창작 갤러리", "Creator gallery")} <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        </div>
        {featuredPost ? (
          <aside className="pc-hero-feature">
            <Link
              className="pc-hero-feature-cover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              to={`/community/promote/${encodeURIComponent(featuredPost.id)}`}
              aria-label={bt(`${featuredPost.seriesTitle} 소개 보기`, `View the introduction of ${featuredPost.seriesTitle}`)}
            >
              <img src={featuredPost.cover} alt="" loading="lazy" decoding="async" />
              <span className="pc-hero-feature-badge">{bt("최신 표지 소개", "Newest cover spotlight")}</span>
            </Link>
            <div className="pc-hero-feature-body">
              <strong>{featuredPost.seriesTitle}</strong>
              <span>{featuredPost.title}</span>
              <span>{featuredPost.author.name} · {bt(featuredPost.genre, GENRE_EN[featuredPost.genre] ?? featuredPost.genre)} · {bt(PROMOTION_STAGES[featuredPost.stage], STAGE_EN[featuredPost.stage] ?? PROMOTION_STAGES[featuredPost.stage])}</span>
              <p>{bt("유료 상단 노출 없이 최신 등록순으로 만나요.", "No paid boosts — just the newest posts first.")}</p>
            </div>
          </aside>
        ) : (
          <aside className="pc-hero-note">
            <Clapperboard size={42} aria-hidden="true" />
            <strong>{bt("완성 전의 이야기도,", "Unfinished stories are welcome,")}<br />{bt("시작하는 작가도 환영해요.", "and so are starting creators.")}</strong>
            <span>{bt("직접 창작한 작품 · 제작 과정 · 첫 독자의 피드백", "Original works · process · first-reader feedback")}</span>
            <p>{bt("유료 상단 노출 없이 최신 등록순으로 만나요.", "No paid boosts — just the newest posts first.")}</p>
          </aside>
        )}
      </header>
      <nav className="pc-quick" aria-label={bt("추천 탐색", "Suggested browsing")}>
        <button type="button" className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" onClick={() => { setParams((previous) => { const next = new URLSearchParams(previous); next.set("stage", "amateur"); next.delete("q"); return next; }); setSearch(""); }}>01 <strong>{bt("아마추어 작가 발견", "Discover amateur creators")}</strong><ArrowRight size={16} aria-hidden="true" /></button>
        <button type="button" className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" onClick={() => { setParams((previous) => { const next = new URLSearchParams(previous); next.set("stage", "debut"); next.delete("q"); return next; }); setSearch(""); }}>02 <strong>{bt("첫 작품·신작 모아보기", "First & new works")}</strong><ArrowRight size={16} aria-hidden="true" /></button>
        <button type="button" className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" onClick={() => { setParams((previous) => { const next = new URLSearchParams(previous); next.set("kind", "trailer"); next.delete("q"); return next; }); setSearch(""); }}>03 <strong>{bt("트레일러 상영관", "Trailer theater")}</strong><ArrowRight size={16} aria-hidden="true" /></button>
      </nav>
      <section
        data-testid="promotion-rea-launch-funnel-bar"
        data-own-control-size=""
        aria-label={bt(
          "신작 런칭 트레일러 및 독자 전환 퍼널 시뮬레이터",
          "New Series Launch Trailer & Reader Conversion Funnel Simulator",
        )}
        className="my-5 rounded-2xl border border-line bg-panel p-4 sm:p-5"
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

        <div className="mt-3 rounded-xl border border-line bg-card/80 px-3 py-2.5">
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
                    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    promoChannel === item.id
                      ? "border-accent bg-accent text-on-accent"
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
                    "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                    hookWindow === item.id
                      ? "border-accent bg-accent text-on-accent"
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
          className="mt-3 rounded-xl border border-line bg-card px-3.5 py-2.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]"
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
      <div className="my-5">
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
          <p className="m-0">{bt("유료 상단 노출 없이 최신 등록순으로 공개되며, 읽기는 누구나 가능해요.", "Posts appear newest-first with no paid boosts, and anyone can browse freely.")}</p>
          <p className="m-0">{bt("등록·댓글·저장은 로그인 후 이용할 수 있고, 도용·스팸·괴롭힘 게시물은 신고할 수 있어요.", "Sign in to post, comment, or save; report plagiarism, spam, or harassment anytime.")}</p>
        </AtelierPageVisualHero>
      </div>
      <section aria-labelledby="pc-discover-title">
        <div className="pc-heading">
          <div>
            <p className="pc-eyebrow">{bt("다음 이야기 발견", "DISCOVER THE NEXT STORY")}</p>
            <h2 id="pc-discover-title">{bt("창작자의 이야기를 만나보세요", "Meet the creators' stories")}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="promotion-copy-filter-link"
              onClick={() => void copyFilteredLink()}
              className="pc-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {copiedLink ? <Check size={15} aria-hidden="true" className="text-good" /> : <Link2 size={15} aria-hidden="true" />}
              {copiedLink ? bt("홍보관 링크 복사됨", "Showcase link copied") : bt("홍보관 링크 복사", "Copy showcase link")}
            </button>
            <button
              type="button"
              data-testid="promotion-export-csv"
              disabled={publicPosts.length === 0}
              onClick={handleExportCsv}
              className="pc-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Download size={15} aria-hidden="true" />
              {bt("공개 피드 CSV", "Export feed CSV")}
            </button>
            <button className="pc-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" type="button" disabled={feed.loading} onClick={feed.refresh}><RefreshCw size={16} aria-hidden="true" />{bt("새로고침", "Refresh")}</button>
          </div>
        </div>
        <form className="pc-search" role="search" onSubmit={(event) => { event.preventDefault(); setFilter("q", search.trim()); }}>
          <Search size={19} aria-hidden="true" />
          <label className="sr-only" htmlFor="pc-search">{bt("작품명·제목·태그 검색", "Search by work, title, or tags")}</label>
          <input id="pc-search" className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" type="search" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)} placeholder={bt("작품명, 제목, 태그로 검색", "Search by work, title, or tags")} />
          <button className="pc-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" type="submit">{bt("검색", "Search")}</button>
        </form>
        <div className="pc-tabs" role="group" aria-label={bt("게시물 유형", "Post type")}>
          {Object.entries({ all: bt("전체", "All"), ...Object.fromEntries(Object.entries(PROMOTION_KINDS).map(([value, label]) => [value, bt(label, KIND_EN[value as keyof typeof PROMOTION_KINDS] ?? label)])) }).map(([value, label]) => (
            <button key={value} type="button" className={cn("min-h-11 min-w-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent", (params.get("kind") ?? "all") === value && "bg-accent text-on-accent")} aria-pressed={(params.get("kind") ?? "all") === value} onClick={() => setFilter("kind", value)}>{label}</button>
          ))}
        </div>
        <div className="pc-filters" role="group" aria-label={bt("탐색 상세 필터", "Discovery detail filters")}>
          <label>{bt("활동 단계", "Creator stage")}
            <select className="min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" value={params.get("stage") ?? "all"} onChange={(event) => setFilter("stage", event.target.value)}>
              <option value="all">{bt("모든 작가", "All creators")}</option>
              {Object.entries(PROMOTION_STAGES).map(([value, label]) => <option key={value} value={value}>{bt(label, STAGE_EN[value as keyof typeof PROMOTION_STAGES] ?? label)}</option>)}
            </select>
          </label>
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
        {activeChips.length > 0 ? (
          <div
            data-testid="promotion-active-filter-bar"
            className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-panel/70 px-3.5 py-2.5 text-xs"
          >
            <span className="font-semibold text-fg-2">{bt("적용된 필터", "Active filters")}</span>
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                data-testid={`promotion-remove-chip-${chip.key}`}
                onClick={() => removeSingleFilter(chip.key)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-accent/45 bg-accent-soft px-3 text-xs font-semibold text-accent transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
          <div className="pc-error" role="alert">
            {feed.error}
            <button className="pc-button min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" type="button" onClick={feed.refresh}>{bt("다시 시도", "Retry")}</button>
          </div>
        )}
        {feed.loading && !feed.page && (
          <LoadingState variant="cards" cardCount={6} label={bt("새로운 작품을 불러오고 있어요.", "Loading new works…")} />
        )}
        {feed.loading && feed.page && (
          <p className="pc-notice" role="status">{bt("새로운 작품을 불러오고 있어요.", "Loading new works…")}</p>
        )}
        {!feed.loading && !feed.error && feed.page?.items.length === 0 && (
          <div className="pc-empty">
            <PenLine size={38} aria-hidden="true" />
            {filters.size > 0 ? (
              <>
                <h3>{bt("조건에 맞는 게시물이 없어요", "No posts match these conditions")}</h3>
                <p>{bt("필터를 초기화하면 전체 게시물을 다시 볼 수 있어요.", "Clear the filters to see all posts again.")}</p>
                <button className="pc-button pc-primary min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" type="button" onClick={() => { setParams({}); setSearch(""); }}>{bt("필터 초기화", "Clear filters")}</button>
              </>
            ) : (
              <>
                <h3>{bt("첫 이야기를 기다리고 있어요", "Waiting for the first story")}</h3>
                <p>{bt("직접 만든 작품과 작업 과정을 소개해 주세요.", "Introduce your own work and process.")}</p>
                <Link className="pc-button pc-primary min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" to="/community/promote/new">{bt("첫 소개 작성하기", "Write your first introduction")}</Link>
              </>
            )}
          </div>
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
      <footer className="pc-bottom">
        <p>{bt("유료 상단 노출 없음 · 도용·스팸 신고 지원", "No paid boosts · Report plagiarism or spam")}</p>
        <Link className="inline-flex min-h-11 items-center px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" to="/community">{bt("전체 커뮤니티", "All communities")}</Link>
        <Link className="inline-flex min-h-11 items-center px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" to="/showcase/promo">{bt("홍보 영상 스튜디오", "Promo video studio")}</Link>
        <Link className="inline-flex min-h-11 items-center px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" to="/promo-library">{bt("홍보 영상 자료실", "Promo video library")}</Link>
        <Link className="inline-flex min-h-11 items-center px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" to="/cuts">{bt("숏폼 컷츠 피드", "Cuts feed")}</Link>
        {feed.page?.canModerate && <Link className="inline-flex min-h-11 items-center px-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" to="/community/promote/moderation">{bt("홍보 신고 관리", "Promotion report moderation")}</Link>}
      </footer>
    </div>
  );
}
