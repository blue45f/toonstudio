import { defineBilingualText, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { translateParallelBilingualCopy } from "@/shared/lib/i18n-bilingual-tree";
import { SITE_URL } from "@toonstudio/contracts/business";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clapperboard,
  Download,
  Film,
  Info,
  Library,
  Link2,
  Megaphone,
  MonitorPlay,
  PenLine,
  Ratio,
  Send,
  Subtitles,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import {
  buildBrandFilmSpecsCsv,
  downloadBrandFilmCsv,
  filterBrandFilmEditionSpecs,
  parseBrandFilmEditionParam,
  type BrandFilmEditionId,
} from "./brand-film-csv";
import { CreatorBrandFilm } from "./CreatorBrandFilm";
import type { CreatorBrandFilmStageController } from "./CreatorBrandFilm";
import { CREATOR_FILM, HOME_COPY, creatorHomeLocale } from "./creator-home-content";
import { PRODUCT_TOUR, formatProductTourDuration } from "./product-tour-content";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import Link from "@/shared/navigation/router-link";
import {
  FLOW_ATELIER_SHOWCASE_REELS_10,
  GEMINI_ULTRA_STUDIO_VIGNETTES_16,
  NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4,
  resolveAtelierUltraHeroLocale,
} from "@/shared/audio/atelier-ultra-media-packs";
import { AtelierDockedMediaDeck } from "@/shared/components/AtelierDockedMediaDeck";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { PageExtra } from "@/shared/components/scene/PageExtras";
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
    start: "새 작품",
    factsLabel: "영상 제작 정보",
    facts: ["24초", "Remotion 모션", "16:9 · 9:16 · 1:1", "한·영 자막"],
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
    promo: "홍보 영상 만들기",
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
  // 접기는 들어온 주소로 한 번만 정한다. 안에서 거르기를 바꿔 주소가 달라져도 저절로 닫히지 않는다.
  const [infoOpen] = useState(() => searchParams.has("edition"));
  const [copiedLink, setCopiedLink] = useState(false);
  const language = useI18n((state) => state.lang);
  const locale = creatorHomeLocale(language);
  const isKo = locale === "ko";
  const brandFilmHero = resolveAtelierUltraHeroLocale("atelier-brand-cinema", locale);
  const documentLocale = normalizeLocaleCode(language) || "en";
  const copy = translateParallelBilingualCopy(t, "brandFilmPage", PAGE_COPY);
  const filmCopy = bi(HOME_COPY.ko, HOME_COPY.en);
  const filmController = useRef<CreatorBrandFilmStageController>(null);
  const visibleSpecs = useMemo(
    () => filterBrandFilmEditionSpecs(editionFilter),
    [editionFilter],
  );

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
          action={{ label: bi("재생", "Play"), icon: MonitorPlay, onSelect: () => filmController.current?.playFrom(0) }}
          more={[
            { id: "film-downloads", label: bi("영상 받기", "Download the film"), icon: Download, opensPanel: true, onSelect: () => filmController.current?.showDownloads() },
            { id: "film-tour", label: t(FULL_TOUR_KEY), icon: ArrowRight, to: "/product-tour" },
            { id: "film-start", label: copy.start, icon: PenLine, to: "/create" },
            { id: "film-publish", label: bi("연재 준비", "Prepare to publish"), icon: Send, to: "/studio/publish" },
            { id: "film-promo", label: copy.promo, icon: Film, to: "/showcase/promo" },
            { id: "film-library", label: bi("홍보 영상 자료실", "Promo video library"), icon: Library, to: "/promo-library" },
            { id: "film-promote", label: bi("작품 홍보", "Promote"), icon: Megaphone, to: "/community/promote" },
            { id: "film-about", label: copy.back, icon: Info, to: "/about" },
          ] satisfies MoreItem[]}
          moreLabel={bi("더보기", "More")}
        />
        <AtelierPageVisualHero
          {...brandFilmHero}
          testId="brand-film-visual-hero"
          actions={
            <AtelierDockedMediaDeck
              ko={locale !== "en"}
              heroPreview={{ src: brandFilmHero.imageSrc, alt: brandFilmHero.imageAlt }}
              reel={FLOW_ATELIER_SHOWCASE_REELS_10[3]}
              overviewVideo={NOTEBOOKLM_ATLAS_VIDEO_OVERVIEWS_4[1]}
              visualCard={GEMINI_ULTRA_STUDIO_VIGNETTES_16[2]}
              testIdPrefix="brand-film-media"
            />
          }
        />
        <PageExtra>
          <p>{copy.intro}</p>
          <p>{copy.facts.join(" · ")}</p>
        </PageExtra>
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

      <div className="mk-shell brand-film-page__film-shell">
        <CreatorBrandFilm
          key={location.hash}
          copy={filmCopy}
          locale={locale}
          hideHeading
          folded={location.hash !== "#creator-film"}
          controllerRef={filmController}
        />
      </div>

      <div className="mk-shell brand-film-page__more">
        <SiteDisclosure
          title={bi("제작 정보", "About the film")}
          icon={Clapperboard}
          defaultOpen={infoOpen}
          className="brand-film-page__production"
          bodyClassName="brand-film-page__production-body"
        >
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
          <h2 className="brand-film-page__production-title">{copy.productionTitle}</h2>
          <p className="mk-body">{copy.productionBody}</p>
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
          <ServiceStoryJourney current="brand" />
        </SiteDisclosure>
      </div>
    </div>
  );
}
