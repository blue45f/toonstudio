import { defineBilingualText, translateParallelBilingualCopy, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { SITE_URL } from "@toonstudio/contracts/business";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clapperboard,
  Download,
  Film,
  Link2,
  MonitorPlay,
  Pause,
  Play,
  Ratio,
  Subtitles,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useReducedMotion } from "motion/react";
import { useLocation, useSearchParams } from "react-router-dom";

import { BRAND_FILM_CLOSING_CLIP } from "./brand-clips";
import {
  buildBrandFilmSpecsCsv,
  downloadBrandFilmCsv,
  filterBrandFilmEditionSpecs,
  parseBrandFilmEditionParam,
  type BrandFilmEditionId,
} from "./brand-film-csv";
import { BrandFilmStoryboard } from "./BrandFilmStoryboard";
import { CreatorBrandFilm } from "./CreatorBrandFilm";
import { CREATOR_FILM, HOME_COPY, creatorHomeLocale } from "./creator-home-content";
import type { CreatorBrandFilmController } from "./creator-film-playback";
import { PRODUCT_TOUR, formatProductTourDuration } from "./product-tour-content";
import "./public/intro-panels.css";

import Link from "@/shared/navigation/router-link";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import {
  useDocumentTitle,
  useJsonLd,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import { normalizeLocaleCode, useI18n, useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import { ServiceStoryJourney } from "@/shared/components/service-story-journey";

import "./marketing-page.css";
import "./brand-film-page.css";

const PAGE_COPY = {
  ko: {
    pageTitle: "툰스튜디오 브랜드 필름",
    metaDescription:
      "아이디어가 첫 장면이 되고 한 편의 이야기로 이어지는 툰스튜디오의 창작 흐름을 24초 Remotion 브랜드 필름으로 만나보세요.",
    imageAlt: "툰스튜디오 브랜드 필름의 창작 작업 화면",
    back: "서비스 소개",
    eyebrow: "BRAND FILM · 00:24",
    title: ["24초로 만나는", "툰스튜디오."],
    intro:
      "아이디어가 첫 장면이 되고, 장면이 한 편의 이야기로 이어지는 순간을 짧은 브랜드 필름에 담았어요. 장면마다 실제 기능으로 바로 이어져요.",
    watch: "브랜드 필름 재생",
    start: "새 작품 시작하기",
    factsLabel: "영상 제작 정보",
    facts: ["24초", "Remotion 모션", "16:9 · 9:16 · 1:1", "한·영 자막"],
    productionEyebrow: "MADE WITH REMOTION",
    productionTitle: "한 번의 구성으로, 모든 화면에 맞게.",
    productionBody:
      "React 기반 Remotion 컴포지션에서 장면과 글자, 전환을 프레임 단위로 구성하고 웹용 영상으로 렌더링했어요.",
    productionNote: `이 영상은 미리 렌더한 MP4 파일이에요. 웹에서 실시간으로 합성하는 영상은 ${formatProductTourDuration(PRODUCT_TOUR.duration, "ko")} 제품 투어뿐이에요.`,
    productionLinkVideos: "기술 영상 페이지: Remotion 제작 구조",
    productionLinkAtlas: "기술 도감: Remotion 카드",
    productionCards: [
      ["프레임 단위 모션", "30fps, 720프레임짜리 타임라인 하나로 네 장면의 움직임과 전환을 맞춰요."],
      ["세 가지 배포 비율", "가로형, 세로형, 정사각형 영상을 따로 렌더링해 웹과 소셜 채널에 바로 쓸 수 있어요."],
      ["자막과 대본", "한국어와 영어 WebVTT 자막, 장면별 이동, 읽을 수 있는 대본을 함께 제공해요."],
    ],
    closingEyebrow: "CREATE YOUR NEXT STORY",
    closingTitle: "이제 내 장면을 시작해 보세요.",
    closingBody:
      "웹툰 기획부터 드로잉, 3D 장면, 협업, 연재와 운영까지 하나의 제작 흐름으로 이어져요.",
    backdropBadge: "생성형 AI 배경 영상",
    promo: "내 작품 홍보 영상 만들기",
  },
  en: {
    pageTitle: "ToonStudio brand film",
    metaDescription:
      "Watch ToonStudio's 24-second Remotion brand film, following a creative idea from its first scene into a complete story.",
    imageAlt: "A creative workspace scene from the ToonStudio brand film",
    back: "About ToonStudio",
    eyebrow: "BRAND FILM · 00:24",
    title: ["Meet ToonStudio", "in 24 seconds."],
    intro:
      "A small idea becomes a first scene, then a story. This short brand film captures that journey, and every scene opens the matching feature.",
    watch: "Play the brand film",
    start: "Start a new work",
    factsLabel: "Film production details",
    facts: ["24 seconds", "Remotion motion", "16:9 · 9:16 · 1:1", "KO · EN captions"],
    productionEyebrow: "MADE WITH REMOTION",
    productionTitle: "One composition, ready for every screen.",
    productionBody:
      "Scenes, typography and transitions are composed frame by frame in React-based Remotion, then rendered into web-ready video.",
    productionNote: `This film is a pre-rendered MP4 file. Only the ${formatProductTourDuration(PRODUCT_TOUR.duration, "en")} product tour is composed live on the web.`,
    productionLinkVideos: "Engineering film page: Remotion production",
    productionLinkAtlas: "Tech atlas: Remotion card",
    productionCards: [
      ["Frame-accurate motion", "One 30fps, 720-frame timeline controls the motion and transitions across all four scenes."],
      ["Three delivery ratios", "Landscape, portrait and square editions are rendered for the web and social channels."],
      ["Captions and transcript", "Korean and English WebVTT captions, chapter navigation and a readable transcript are included."],
    ],
    closingEyebrow: "CREATE YOUR NEXT STORY",
    closingTitle: "Start your next scene.",
    closingBody:
      "Connect planning, drawing, 3D scenes, collaboration, publishing and series operations in one production flow.",
    backdropBadge: "AI-generated backdrop",
    promo: "Create a promo for my work",
  },
} as const;

const FULL_TOUR_KEY = defineBilingualText(
  "brandFilmPage",
  "fullProductTour",
  "9분 18초 전체 제품 투어",
  "9-minute 18-second full product tour",
);
const PRODUCTION_ICONS = [Clapperboard, Ratio, Subtitles] as const;
const BRAND_FILM_POSTER = `${SITE_URL}/brand/toonstudio-film-poster.jpg`;

export function BrandFilmPage() {
  const t = useT();
  const bi = useBilingualLocalizer("domains.marketing.BrandFilmPage");
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const editionFilter = parseBrandFilmEditionParam(searchParams.get("edition"));
  const [copiedLink, setCopiedLink] = useState(false);
  const language = useI18n((state) => state.lang);
  const locale = creatorHomeLocale(language);
  const isKo = locale === "ko";
  const documentLocale = normalizeLocaleCode(language) || "en";
  const copy = translateParallelBilingualCopy(t, "brandFilmPage", PAGE_COPY);
  const filmCopy = bi(HOME_COPY.ko, HOME_COPY.en);
  const filmController = useRef<CreatorBrandFilmController>(null);
  const reducedMotion = useReducedMotion();
  const [closingVideoPaused, setClosingVideoPaused] = useState(false);
  const closingVideoRef = useRef<HTMLVideoElement | null>(null);
  const isClosingVideoPaused = Boolean(reducedMotion) || closingVideoPaused;

  useEffect(() => {
    const video = closingVideoRef.current;
    if (!video) return;
    if (isClosingVideoPaused) {
      video.pause();
    } else {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === "function") {
        void playPromise.catch(() => undefined);
      }
    }
  }, [isClosingVideoPaused]);
  const visibleSpecs = useMemo(
    () => filterBrandFilmEditionSpecs(editionFilter),
    [editionFilter],
  );

  /** 히어로 버튼도 포스터와 같은 사용자 입력 경로로 바로 재생한다(재생 전에는 영상을 받지 않는다). */
  const playFilm = (event: MouseEvent<HTMLAnchorElement>) => {
    const controller = filmController.current;
    if (!controller || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    document.getElementById("creator-film")?.scrollIntoView({ block: "start" });
    controller.playFrom(0);
  };

  const editionOptions: readonly { id: BrandFilmEditionId; label: string }[] = [
    { id: "all", label: bi("전체 비율", "All editions") },
    { id: "landscape", label: "16:9" },
    { id: "portrait", label: "9:16" },
    { id: "square", label: "1:1" },
  ];

  function selectEdition(nextEdition: BrandFilmEditionId) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextEdition === "all") next.delete("edition");
      else next.set("edition", nextEdition);
      return next;
    }, { replace: true });
  }

  async function handleCopyFilmLink() {
    try {
      await navigator.clipboard?.writeText(
        `${window.location.origin}${location.pathname}${location.search}${location.hash}`,
      );
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      setCopiedLink(false);
    }
  }

  function handleExportFilmSpecsCsv() {
    const csv = buildBrandFilmSpecsCsv(visibleSpecs, CREATOR_FILM.duration, isKo);
    downloadBrandFilmCsv("toonstudio-brand-film-specs.csv", csv);
  }

  useDocumentTitle(copy.pageTitle);
  useMetaDescription(copy.metaDescription);
  usePageSocialMeta({
    canonicalPath: "/brand-film",
    title: copy.pageTitle,
    description: copy.metaDescription,
    image: BRAND_FILM_POSTER,
    imageAlt: copy.imageAlt,
  });
  useJsonLd({
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: copy.pageTitle,
    description: copy.metaDescription,
    thumbnailUrl: BRAND_FILM_POSTER,
    // 현재 MP4가 공개 저장소 main에 처음 반영된 시각(7401b221).
    uploadDate: "2026-09-06T13:06:23+09:00",
    contentUrl: `${SITE_URL}${CREATOR_FILM.src}`,
    embedUrl: `${SITE_URL}/brand-film#creator-film`,
    duration: `PT${CREATOR_FILM.duration}S`,
    inLanguage: documentLocale,
    isFamilyFriendly: true,
  });

  return (
    <div className="mk-page brand-film-page" data-brand-film="remotion" lang={documentLocale}>
      <div className="mk-shell pt-4">
        <SceneHead
          scene="film"
          title={bi("브랜드 필름", "Brand film")}
          titleId="brand-film-title"
          corner={<SiteContextualSubNav />}
          action={{ label: bi("재생", "Play"), icon: MonitorPlay, onSelect: () => playFilm({ preventDefault() {} } as unknown as MouseEvent<HTMLAnchorElement>) }}
          more={[{ label: t(FULL_TOUR_KEY), to: "/product-tour", icon: ArrowRight }] satisfies MoreItem[]}
          moreLabel={bi("더보기", "More")}
        />
      </div>

      <div className="mk-shell mt-3">
        <SurfaceTelemetryAudioHud
          testId="brand-film-telemetry-hud"
          locale={isKo ? "ko" : "en"}
          title={bi("브랜드 필름 배포 규격 분포", "Brand film delivery edition mix")}
          summaryBadge={`${CREATOR_FILM.duration}s · 30fps`}
          segments={[
            { id: "editions", label: bi("표시 비율", "Shown editions"), value: visibleSpecs.length, tone: "good" },
            { id: "scenes", label: bi("스토리 씬", "Story scenes"), value: 4, tone: "accent" },
            { id: "captions", label: bi("자막 트랙", "Caption tracks"), value: 2, tone: "cool" },
          ]}
        />
      </div>

      <section className="mk-shell brand-film-page__film-shell" aria-label={copy.watch}>
        <CreatorBrandFilm copy={filmCopy} locale={locale} hideHeading controllerRef={filmController} />
      </section>

      <BrandFilmStoryboard />

      <details className="mk-shell intro-more brand-film-page__tools">
        <summary>{bi("비율·사양", "Ratios & specs")}</summary>
        <div className="intro-more__body">
          <ul className="mk-chip-list mk-chip-list--rail" aria-label={copy.factsLabel}>
            {copy.facts.map((fact) => <li key={fact} className="mk-chip">{fact}</li>)}
          </ul>
          <div
            data-testid="brand-film-edition-bar"
            className="mt-3 flex flex-wrap items-center gap-2"
          >
            <div
              role="group"
              aria-label={bi("배포 비율 필터", "Delivery ratio filter")}
              className="flex flex-wrap items-center gap-1.5"
            >
              {editionOptions.map((option) => {
                const active = editionFilter === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`brand-film-edition-${option.id}`}
                    onClick={() => selectEdition(option.id)}
                    className={cn(
                      "inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border px-3 text-xs font-semibold transition-colors",
                      active
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              data-testid="brand-film-copy-link"
              onClick={() => void handleCopyFilmLink()}
              className="mk-button min-h-11"
            >
              {copiedLink ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
              {copiedLink ? bi("링크 복사됨", "Link copied") : bi("필름 주소 복사", "Copy film link")}
            </button>
            <button
              type="button"
              data-testid="brand-film-export-csv"
              onClick={handleExportFilmSpecsCsv}
              className="mk-button min-h-11"
            >
              <Download size={15} aria-hidden="true" />
              {bi("제작 사양 CSV 받기", "Export specs CSV")}
            </button>
          </div>
        </div>
      </details>

      {/* 영상을 어떻게 만들었는지는 궁금한 사람만 펼쳐 본다. */}
      <div className="mk-shell brand-film-page__more">
        <details className="mk-fold brand-film-page__production">
          <summary className="min-h-11">
            <span className="mk-fold__text">
              <span className="mk-eyebrow">{copy.productionEyebrow}</span>
              <span id="brand-film-production-title" className="mk-fold__title">{copy.productionTitle}</span>
            </span>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          <p className="mk-body brand-film-page__production-body">{copy.productionBody}</p>
          <p className="mk-body brand-film-page__production-note">{copy.productionNote}</p>
          <div className="brand-film-page__production-links">
            <Link href="/about/technology/videos" className="mk-link inline-flex min-h-11 items-center">
              {copy.productionLinkVideos}
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
            <Link href="/about/technology/atlas#remotion-composition-player" className="mk-link inline-flex min-h-11 items-center">
              {copy.productionLinkAtlas}
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
          <div className="brand-film-page__production-grid">
            {copy.productionCards.map(([title, body], index) => {
              const Icon = PRODUCTION_ICONS[index] ?? Clapperboard;
              return (
                <article key={title} className="mk-card">
                  <Icon size={22} strokeWidth={1.7} aria-hidden="true" />
                  <h3>{title}</h3>
                  <p>{body}</p>
                </article>
              );
            })}
          </div>
        </details>

        <section className="mk-closing brand-film-page__closing" aria-labelledby="brand-film-closing-title">
          <div className="brand-film-page__closing-media" aria-hidden="true">
            <video
              ref={closingVideoRef}
              autoPlay={!isClosingVideoPaused}
              muted
              loop
              playsInline
              preload="metadata"
              tabIndex={-1}
              src={BRAND_FILM_CLOSING_CLIP.src}
              width={BRAND_FILM_CLOSING_CLIP.width}
              height={BRAND_FILM_CLOSING_CLIP.height}
            />
          </div>
          <div>
            <p className="mk-eyebrow">{copy.closingEyebrow}</p>
            <h2 id="brand-film-closing-title" className="mk-h2">{copy.closingTitle}</h2>
            <p className="mk-body">{copy.closingBody}</p>
            <span className="brand-film-page__clip-badge">
              <Film size={13} aria-hidden="true" />
              {copy.backdropBadge}
            </span>
            {!reducedMotion ? (
              <button
                type="button"
                className="brand-film-page__clip-badge min-h-11"
                aria-pressed={closingVideoPaused}
                onClick={() => setClosingVideoPaused((prev) => !prev)}
              >
                {closingVideoPaused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
                <span>{closingVideoPaused ? bi("배경 영상 재생", "Play backdrop video") : bi("배경 영상 일시정지", "Pause backdrop video")}</span>
              </button>
            ) : null}
          </div>
          <div className="mk-actions">
            <Link href="/create" className="mk-button mk-button--primary min-h-11">
              {copy.start}
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
            <Link href="/showcase/promo" className="mk-button min-h-11">
              {copy.promo}
            </Link>
            <Link href="/promo-library" className="mk-button min-h-11">
              {bi("홍보 영상 자료실 219편", "Promo video library (219 clips)")}
            </Link>
            <Link href="/community/promote" className="mk-button min-h-11">
              {bi("신작·작가 홍보 게시판", "Creator promotion board")}
            </Link>
          </div>
        </section>

        <div className="brand-film-page__back">
          <Link href="/about" className="mk-back inline-flex min-h-11 items-center">
            <ArrowLeft size={16} aria-hidden="true" />
            {copy.back}
          </Link>
        </div>

        <details className="mk-fold">
          <summary className="min-h-11">
            <span className="mk-fold__text"><span className="mk-fold__title">{bi("기술·발표 자료 이어 보기", "Continue with the engineering and presentation material")}</span></span>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          <ServiceStoryJourney current="brand" className="brand-film-page__journey" />
        </details>
      </div>
    </div>
  );
}
