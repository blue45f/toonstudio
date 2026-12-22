import { getActiveI18nLocale, useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import { SITE_URL } from "@toonstudio/contracts/business";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  CirclePlay,
  Download,
  FileText,
  Film,
  ImageIcon,
  Layers,
  Link2,
  Users,
} from "lucide-react";
import { useMemo, useRef, useState, type MouseEvent } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { resolveAtelierHorizonHeroLocale } from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { useDocumentTitle, useJsonLd, useMetaDescription, usePageSocialMeta } from "@/shared/seo/use-document-title";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import { ServiceStoryJourney } from "@/shared/components/service-story-journey";

import { creatorHomeLocale } from "./creator-home-content";
import { IR_DECK_PDF, IR_DECK_PPTX, IR_DECK_SLIDE_COUNT, IR_DECK_STATUS, IR_DECK_UPDATED_AT } from "./ir-pitch-data";
import { ProductTourPlayer } from "./ProductTourPlayer";
import { ProductTourAdditions } from "./ProductTourAdditions";
import { ProductTourMadeNote } from "./ProductTourMadeNote";
import { ProductTourTechLinks } from "./ProductTourTechLinks";
import { RouteConditionBadges } from "./RouteConditionBadges";
import { ServiceFlowNext } from "./public/intro-primitives";
import { IntroTabs, type IntroTab } from "./public/intro-tabs";
import { parseProductTourLocation } from "./product-tour-location";
import type { ProductTourPlaybackController } from "./product-tour-playback";
import {
  PRODUCT_ROLES,
  PRODUCT_TOUR,
  PRODUCT_TOUR_COPY,
  formatProductTourTime,
  productTourChapterHref,
  productTourIsoDuration,
} from "./product-tour-content";
import {
  buildProductTourChaptersCsv,
  downloadProductTourCsv,
  filterProductTourChapters,
  parseProductTourVisualParam,
  type ProductTourVisualFilter,
} from "./product-tour-csv";

import "./marketing-page.css";
import "./product-tour-page.css";

const POSTER_URL = `${SITE_URL}${PRODUCT_TOUR.poster}`;

/** 영상 아래 보조 탭: 챕터별 기능 · 역할별 시작 · 영상 이후 더해진 기능. */
type TourMoreTab = "chapters" | "roles" | "new";

export function ProductTourPage() {
  const bi = useBilingualLocalizer("domains.marketing.ProductTourPage");
  const location = useLocation();
  const language = useI18n((state) => state.lang);
  const locale = creatorHomeLocale(language);
  const isKo = locale === "ko";
  const copy = bi(PRODUCT_TOUR_COPY.ko, PRODUCT_TOUR_COPY.en);
  const [searchParams, setSearchParams] = useSearchParams();
  const visualFilter = parseProductTourVisualParam(searchParams.get("visual"));
  const [copiedLink, setCopiedLink] = useState(false);
  const tourStartParam = searchParams.get("t") ?? "0";
  const heroStart = parseProductTourLocation(`?${searchParams.toString()}`).seconds;
  const playerController = useRef<ProductTourPlaybackController>(null);
  const visibleChapters = useMemo(
    () => filterProductTourChapters(PRODUCT_TOUR.chapters, visualFilter),
    [visualFilter],
  );

  useDocumentTitle(copy.pageTitle);
  useMetaDescription(copy.metaDescription);
  usePageSocialMeta({
    canonicalPath: "/product-tour",
    title: copy.pageTitle,
    description: copy.metaDescription,
    image: POSTER_URL,
    imageAlt: copy.pageTitle,
  });
  useJsonLd({
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: copy.pageTitle,
    description: copy.metaDescription,
    thumbnailUrl: POSTER_URL,
    // 9분 18초 버전이 공개 저장소 main에 처음 반영된 시각(08ceba11).
    uploadDate: "2026-10-21T20:17:11+09:00",
    contentUrl: `${SITE_URL}${PRODUCT_TOUR.src}`,
    embedUrl: `${SITE_URL}/product-tour#product-tour-video`,
    duration: productTourIsoDuration(PRODUCT_TOUR.duration),
    inLanguage: getActiveI18nLocale(),
    isFamilyFriendly: true,
    hasPart: PRODUCT_TOUR.chapters.map((chapter) => ({
      "@type": "Clip",
      name: bi(chapter.ko, chapter.en),
      startOffset: chapter.start,
      endOffset: chapter.end,
      url: `${SITE_URL}${productTourChapterHref(chapter.start)}`,
    })),
  });

  /**
   * 재생은 사용자 클릭 안에서 시작해야 소리가 막히지 않는다(재생 전에는 영상·음성을 받지 않는다).
   * 히어로 버튼과 '이 장면부터 보기'가 모두 이 경로로 한 번에 재생한다. 제어기가 없으면 딥링크로 이동한다.
   */
  const watchScene = (seconds: number) => (event: MouseEvent<HTMLAnchorElement>) => {
    const controller = playerController.current;
    if (!controller || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    document.getElementById("product-tour-video")?.scrollIntoView({ block: "start" });
    controller.playFrom(seconds, event);
  };

  const moreTabs: readonly IntroTab<TourMoreTab>[] = [
    { id: "chapters", label: bi("챕터별 기능", "Chapter features"), icon: Film },
    { id: "roles", label: bi("역할별 시작", "By role"), icon: Users },
    { id: "new", label: bi("새로 더해진 기능", "New since the tour"), icon: Layers },
  ];

  const visualOptions: readonly { id: ProductTourVisualFilter; label: string }[] = [
    { id: "all", label: bi("전체 챕터", "All chapters") },
    { id: "capture", label: bi("제품 화면 캡처", "Product captures") },
    { id: "concept", label: bi("개념 도해", "Concept illustrations") },
  ];

  function handleSelectVisual(nextVisual: ProductTourVisualFilter) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous);
      if (nextVisual === "all") next.delete("visual");
      else next.set("visual", nextVisual);
      return next;
    }, { replace: true });
  }

  async function handleCopyTourLink() {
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

  function handleExportChaptersCsv() {
    const csv = buildProductTourChaptersCsv(visibleChapters, isKo);
    downloadProductTourCsv("toonstudio-product-tour-chapters.csv", csv);
  }

  return (
    <div className="mk-page product-tour" lang={locale}>
      <div className="mk-shell pt-4">
        <SiteContextualSubNav pathnameOverride="/product-tour" />
      </div>
      <header className="mk-shell product-tour__hero">
        <div className="product-tour__hero-copy">
          <h1 className="mk-title">{copy.title[0]} <em>{copy.title[1]}</em></h1>
          <p className="mk-lead">{copy.intro}</p>
          <div className="mk-actions">
            <a className="mk-button mk-button--primary min-h-11" href="#product-tour-video" onClick={watchScene(heroStart)}><CirclePlay size={18} aria-hidden="true" />{copy.watch}</a>
            <Link className="mk-button min-h-11" href="/create">{copy.start}<ArrowRight size={17} aria-hidden="true" /></Link>
            <button
              type="button"
              data-testid="product-tour-copy-link"
              onClick={() => void handleCopyTourLink()}
              className="mk-button min-h-11"
            >
              {copiedLink ? <Check size={16} aria-hidden="true" /> : <Link2 size={16} aria-hidden="true" />}
              {copiedLink ? bi("링크 복사됨", "Link copied") : bi("투어 주소 복사", "Copy tour link")}
            </button>
            <button
              type="button"
              data-testid="product-tour-export-csv"
              onClick={handleExportChaptersCsv}
              className="mk-button min-h-11"
            >
              <Download size={16} aria-hidden="true" />
              {bi("챕터 목록 CSV", "Export chapters CSV")}
            </button>
          </div>
          <p className="mk-body product-tour__facts">{copy.facts.join(" · ")}</p>
        </div>
      </header>

      <div className="mk-shell mt-4">
        <AtelierPageVisualHero
          {...resolveAtelierHorizonHeroLocale("product-tour", locale)}
          testId="product-tour-hero"
        />
      </div>

      <section className="product-tour__player-shell" aria-label={copy.watch}>
        <ProductTourPlayer key={tourStartParam} locale={locale} controllerRef={playerController} />
      </section>

      <section className="mk-shell product-tour__more" aria-labelledby="product-tour-features-title">
        <div className="product-tour__more-head">
          <h2 id="product-tour-features-title" className="mk-h2">{copy.featuresTitle}</h2>
        </div>
        <SurfaceTelemetryAudioHud
          testId="product-tour-telemetry-hud"
          locale={isKo ? "ko" : "en"}
          title={bi("제품 투어 챕터·직군 구성", "Product tour chapters & role tracks")}
          summaryBadge={bi(`챕터 ${visibleChapters.length}/${PRODUCT_TOUR.chapters.length}`, `${visibleChapters.length}/${PRODUCT_TOUR.chapters.length} chapters`)}
          className="mt-3"
          segments={[
            { id: "capture", label: bi("실제 캡처", "Captures"), value: visibleChapters.filter((c) => c.visual === "capture").length, tone: "good" },
            { id: "concept", label: bi("개념 도해", "Concepts"), value: visibleChapters.filter((c) => c.visual === "concept").length, tone: "accent" },
            { id: "roles", label: bi("직군 동선", "Role tracks"), value: PRODUCT_ROLES.length, tone: "cool" },
          ]}
        />
        <IntroTabs
          tabs={moreTabs}
          fallback="chapters"
          label={bi("영상 이후 둘러보기", "After the film")}
          idPrefix="product-tour-more"
          param="view"
          mount="all"
          className="product-tour__tabs"
          panelClassName="mt-4"
        >
          {(id) => id === "chapters" ? (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="mk-body product-tour__note">{copy.featuresBody}</p>
                <div
                  role="group"
                  aria-label={bi("챕터 화면 구분 필터", "Chapter visual filter")}
                  data-testid="product-tour-visual-filter-bar"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {visualOptions.map((option) => {
                    const active = visualFilter === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={active}
                        data-testid={`product-tour-visual-${option.id}`}
                        onClick={() => handleSelectVisual(option.id)}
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
              </div>
              <ol className="product-tour-page__journey-grid mk-rail">
                {visibleChapters.map((chapter) => {
                  const title = bi(chapter.ko, chapter.en);
                  return (
                    <li key={chapter.id} className="product-tour__feature mk-card">
                      {/* 실제 제품 화면 캡처만 그림으로 둔다. 개념 도해(생성형 그림)는 그리지 않고 시간만 적는다. */}
                      {chapter.visual === "capture" ? (
                        <figure data-visual={chapter.visual}>
                          <img src={chapter.image} alt={bi(`${title} 실제 제품 화면`, `${title} — actual product screen`)} width={1440} height={1000} loading="lazy" decoding="async" />
                          <figcaption>{formatProductTourTime(chapter.start)}</figcaption>
                          <span className="product-tour__visual-badge">
                            <ImageIcon size={13} aria-hidden="true" />
                            {copy.captureBadge}
                          </span>
                        </figure>
                      ) : (
                        <p className="product-tour__chapter-time" data-visual="concept">
                          <span>{formatProductTourTime(chapter.start)}</span>
                        </p>
                      )}
                      <div className="product-tour__feature-copy">
                        <h3>{title}</h3>
                        <p>{bi(chapter.summary.ko, chapter.summary.en)}</p>
                        <div className="product-tour__feature-actions">
                          <span className="product-tour__feature-open">
                            <Link className="mk-link inline-flex min-h-11 items-center" href={chapter.feature.href}>
                              {copy.visualOpen}<span className="product-tour__feature-name">· {bi(chapter.feature.ko, chapter.feature.en)}</span><ArrowUpRight size={15} aria-hidden="true" />
                            </Link>
                            <RouteConditionBadges href={chapter.feature.href} />
                          </span>
                          <a className="product-tour__scene-link inline-flex min-h-11 items-center" href={productTourChapterHref(chapter.start)} onClick={watchScene(chapter.start)}>
                            <CirclePlay size={15} aria-hidden="true" />{copy.watchScene}
                          </a>
                        </div>
                        <ProductTourTechLinks chapterId={chapter.id} />
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : id === "roles" ? (
            <>
              <p className="mk-body product-tour__note">{copy.rolesBody}</p>
              <div className="product-tour__role-grid mk-rail">
                {PRODUCT_ROLES.map((role) => {
                  const [title, body] = bi(role.ko, role.en);
                  return (
                    <Link href={role.href} key={role.tag} className="product-tour__role mk-card">
                      <span className="mk-badge"><Users size={13} aria-hidden="true" />{role.tag}</span>
                      <h3>{title}</h3>
                      <p>{body}</p>
                      <small>{bi("이 역할로 시작", "Start in this role")}<ArrowRight size={14} aria-hidden="true" /></small>
                    </Link>
                  );
                })}
              </div>
            </>
          ) : (
            <ProductTourAdditions />
          )}
        </IntroTabs>
      </section>

      <section className="mk-shell product-tour__downloads" aria-labelledby="product-tour-downloads-title">
        <div className="product-tour__more-head">
          <h2 id="product-tour-downloads-title" className="mk-h2">{bi("문서로 받아 가세요", "Take the documents with you")}</h2>
        </div>
        <p className="mk-body product-tour__note">{bi("제품 소개서와 IR 검토본을 파일로 읽어 보세요.", "Read the product brief and the IR review deck as files.")}</p>
        <p className="mk-body product-tour__note" data-ir-deck-status={IR_DECK_STATUS}>
          {bi(`IR 파일은 ${IR_DECK_UPDATED_AT} 기준 검토본입니다. 웹 발표의 ${IR_DECK_SLIDE_COUNT}개 주제와 확인 근거를 반영했습니다.`, `The IR files are review copies dated ${IR_DECK_UPDATED_AT}, covering the web presentation’s ${IR_DECK_SLIDE_COUNT} topics and supporting evidence.`)}{" "}
          <Link className="mk-link inline-flex min-h-11 items-center" href="/ir/present">{bi("최신 웹 발표 보기", "View the current web presentation")}<ArrowRight size={14} aria-hidden="true" /></Link>
        </p>
        <div className="product-tour__downloads-grid mk-rail">
          <a className="product-tour__download-card mk-card" href="/brand/toonstudio-intro.pdf" download>
            <span className="mk-badge"><FileText size={13} aria-hidden="true" />PDF</span>
            <h3>{bi("제품 소개서", "Product brief")}</h3>
            <p>{bi("ToonStudio가 뭘 하는 서비스인지, 네 쪽으로 정리했어요.", "What ToonStudio does, in four pages.")}</p>
            <small>{bi("PDF 내려받기", "Download the PDF")}<Download size={14} aria-hidden="true" /></small>
          </a>
          <a className="product-tour__download-card mk-card" href={IR_DECK_PDF} download>
            <span className="mk-badge"><FileText size={13} aria-hidden="true" />PDF</span>
            <h3>{bi("IR 검토본 · PDF", "IR review deck · PDF")}</h3>
            <p>{bi(`${IR_DECK_UPDATED_AT} 기준 ${IR_DECK_SLIDE_COUNT}쪽 검토본입니다. 제품·가격 조건·검증 계획을 함께 확인하세요.`, `A ${IR_DECK_SLIDE_COUNT}-page review copy dated ${IR_DECK_UPDATED_AT}, covering the product, pricing qualifications and validation plans.`)}</p>
            <small>{bi("PDF 내려받기", "Download the PDF")}<Download size={14} aria-hidden="true" /></small>
          </a>
          <a className="product-tour__download-card mk-card" href={IR_DECK_PPTX} download>
            <span className="mk-badge"><FileText size={13} aria-hidden="true" />PPTX</span>
            <h3>{bi("IR 검토본 · PPTX (편집용)", "IR review deck · PPTX (editable)")}</h3>
            <p>{bi(`${IR_DECK_UPDATED_AT} 기준 ${IR_DECK_SLIDE_COUNT}장 검토본입니다. 문구와 도형을 편집할 수 있어요.`, `An editable ${IR_DECK_SLIDE_COUNT}-slide review copy dated ${IR_DECK_UPDATED_AT}, including editable text and shapes.`)}</p>
            <small>{bi("PPTX 내려받기", "Download the PPTX")}<Download size={14} aria-hidden="true" /></small>
          </a>
        </div>
      </section>

      <section className="mk-shell product-tour__next" aria-label={bi("이어서 보기", "Keep exploring")}>
        <ServiceFlowNext current="tour" />
        <div className="product-tour__next-links">
          <Link className="mk-link inline-flex min-h-11 items-center" href="/ir">{copy.irDeck}<ArrowRight size={14} aria-hidden="true" /></Link>
          <Link className="mk-link inline-flex min-h-11 items-center" href="/brand-film">{copy.brandFilm}<ArrowRight size={14} aria-hidden="true" /></Link>
          <Link className="mk-link inline-flex min-h-11 items-center" href="/promo-library">{bi("홍보 영상 자료실 219편", "Promo video library (219 clips)")}<ArrowRight size={14} aria-hidden="true" /></Link>
          <Link className="mk-link inline-flex min-h-11 items-center" href="/showcase/promo">{bi("작품 홍보 영상 스튜디오", "Promo video studio")}<ArrowRight size={14} aria-hidden="true" /></Link>
          <Link className="mk-link inline-flex min-h-11 items-center" href="/features">{copy.nextFeatures}<ArrowRight size={14} aria-hidden="true" /></Link>
          <Link className="mk-link inline-flex min-h-11 items-center" href="/about/workflow">{copy.nextWorkflow}<ArrowRight size={14} aria-hidden="true" /></Link>
          <Link className="mk-link inline-flex min-h-11 items-center" href="/about/technology">{copy.nextTechnology}<ArrowRight size={14} aria-hidden="true" /></Link>
        </div>
        <ProductTourMadeNote />
        <details className="mk-fold">
          <summary className="min-h-11">
            <span className="mk-fold__text"><span className="mk-fold__title">{bi("기술·발표 자료 이어 보기", "Continue with the engineering and presentation material")}</span></span>
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          <ServiceStoryJourney current="tour" />
        </details>
      </section>
    </div>
  );
}
