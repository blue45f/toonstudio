import { copyText } from "@/shared/lib/copy-text";
// 쇼케이스(/showcase) — 검색·보기 조건 → 전체 작품 → 추천·창작 참여 안내.
// 만들기 갤러리 본체(CreateGalleryPage)는 건드리지 않고, 갤러리 본문은 공유 컴포넌트
// (GalleryToolbar·GalleryTabPanel)를 그대로 재사용한다.
import { ArrowRight, ChevronDown, FileSpreadsheet, Film, Headphones, Link2, Search, Send, X } from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import { buildShowcaseViewSpecCsv } from "../showcase/showcase-view-csv";

import "../showcase/showcase-page.css";
import { GalleryTabPanel } from "../publishing/GalleryTabPanels";
import { parseGalleryView, patchSearchParams } from "../publishing/gallery-query";
import { ShowcaseSocialHubBar } from "../publishing/ShowcaseSocialHubBar";
import { ShowcaseFilterTag } from "../publishing/ShowcaseFilterTag";
import { ShowcaseFilterVisualStrip } from "../publishing/ShowcaseFilterVisualStrip";
import { ShowcaseShortcutLinks, ShowcaseSpotlight } from "../publishing/ShowcaseSpotlight";

import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { CreativeJourneyLinks } from "@/shared/components/public-creative";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";
import { SHOWCASE_COLLABORATION_TRACKS } from "@/shared/navigation/webtoon-platform-router-ux-model";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { toast } from "@/shared/lib/toast-store";

const LazyCreatorSerializationPaceBoard = lazyRetry(
  () =>
    import("../editorial-remix/pacing/SerializationPaceBoard").then((module) => ({
      default: module.CreatorSerializationPaceBoard,
    })),
  "CreatorSerializationPaceBoard",
);

const SHOWCASE_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["creator-showcase"];
const SHOWCASE_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-production-serialization") ??
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];
const SHOWCASE_VIDEO_OVERVIEW =
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5.find((item) => item.id === "nbvid-community-career") ??
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5[4];
const SHOWCASE_VIDEO_CAPTIONS_SRC = "/audio/notebooklm-guides/guide-community-career.vtt";
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

/** 입력 중인 초안은 네이티브 입력에 두고, 제출한 검색 조건만 주소와 동기화한다. */
function ShowcaseSearchForm({ searchText, searchable, onFind }: {
  readonly searchText: string;
  readonly searchable: boolean;
  readonly onFind: (value: string | null) => void;
}) {
  const bt = useBilingual("ShowcasePage");
  const inputRef = useRef<HTMLInputElement>(null);
  const composingRef = useRef(false);
  const submittedRef = useRef<string | null>(null);
  useEffect(() => {
    if (submittedRef.current === searchText) {
      submittedRef.current = null;
      return;
    }
    submittedRef.current = null;
    if (inputRef.current) inputRef.current.value = searchText;
  }, [searchText]);

  return (
    <form
      role="search"
      aria-label={bt("불러온 작품에서 찾기", "Find in loaded works")}
      className="showcase-search-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!searchable || composingRef.current) return;
        const value = new FormData(event.currentTarget).get("q");
        const next = typeof value === "string" ? value.trim().slice(0, 200) : "";
        if (inputRef.current) inputRef.current.value = next;
        submittedRef.current = next;
        onFind(next || null);
      }}
    >
      <div className="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-line-strong bg-card pl-3 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
        <Search size={18} aria-hidden="true" className="shrink-0 text-fg-3" />
        <input
          ref={inputRef}
          type="search"
          name="q"
          enterKeyHint="search"
          maxLength={200}
          defaultValue={searchText}
          disabled={!searchable}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (composingRef.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) {
              event.preventDefault();
            }
          }}
          aria-label={bt("불러온 작품에서 제목·작가 찾기", "Find a title or creator in loaded works")}
          aria-describedby="showcase-search-scope"
          placeholder={bt("제목·작가", "Title or creator")}
          className="min-h-11 min-w-0 flex-1 bg-transparent text-base text-fg outline-none! placeholder:text-fg-3 disabled:opacity-60 [&::-webkit-search-cancel-button]:hidden"
        />
        {searchText && searchable ? (
          <button
            type="button"
            onClick={() => onFind(null)}
            aria-label={bt("검색 지우기", "Clear search")}
            className="grid size-11 shrink-0 place-items-center rounded-lg text-fg-2 hover:bg-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X size={17} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <p
        id="showcase-search-scope"
        className={searchable ? "sr-only" : "mt-1.5 text-xs leading-5 text-fg-3"}
      >
        {searchable
          ? bt("불러온 목록 안에서 제목과 작가만 찾아요", "Search titles and creators in the loaded list only")
          : bt(
              "이 보기에서는 제목과 작가로 찾을 수 없어요. 전체 작품·북마크로 돌아오면 검색어가 복원돼요.",
              "Title and creator search is unavailable in this view; your term returns in All works or Bookmarks.",
            )}
      </p>
    </form>
  );
}

export function ShowcasePage() {
  const bt = useBilingual("ShowcasePage");
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeHeroMedia, setActiveHeroMedia] = useState<"video" | "audio" | null>(null);

  const view = parseGalleryView(searchParams);
  const searchText = (searchParams.get("q") ?? "").trim().slice(0, 200);
  const searchable = view.tab === "works" || view.tab === "saved";
  const galleryQuery = searchParams.toString();
  const galleryAnchor = `${galleryQuery ? `?${galleryQuery}` : ""}#showcase-browse-title`;

  const patchView = (patch: Readonly<Record<string, string | null>>) => {
    setSearchParams(patchSearchParams(searchParams, patch), { replace: true });
  };
  const clearAllFilters = () => patchView({ tag: null, content: null, provenance: null, portfolio: null });

  const handleCopyViewLink = async () => {
    const shareUrl = `${window.location.origin}${location.pathname}${location.search}${location.hash}`;
    if (await copyText(shareUrl)) toast(bt("보기 주소를 복사했어요", "View link copied"), { tone: "success" });
    else toast(bt("주소창에서 직접 복사해 주세요", "Copy the link from the address bar"), { tone: "error" });
  };

  const handleExportSpecCsv = () => {
    const nowIso = new Date().toISOString();
    const csv = buildShowcaseViewSpecCsv({
      exportedAt: nowIso,
      tab: view.tab,
      sort: String(view.query.sort ?? "latest"),
      contentType: String(view.query.contentType ?? "all"),
      tag: searchParams.get("tag") ?? "",
      searchText,
    });
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-showcase-spec-${nowIso.slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Container size="wide" className="showcase-surface py-6 sm:py-10">
      <SceneHead scene="gallery" size="strip" title={bt("전시", "Showcase")} titleId="showcase-title" className="mb-4"
        corner={<SiteContextualSubNav />}
        action={{ label: bt("걸기", "Exhibit"), to: "/studio" }}
        moreLabel={bt("더보기", "More")}
        more={[
          { id: "copy", label: bt("보기 주소 복사", "Copy view link"), icon: Link2, onSelect: () => void handleCopyViewLink() },
          { id: "csv", label: bt("탐색 조건 CSV", "Export filter CSV"), icon: FileSpreadsheet, onSelect: handleExportSpecCsv },
        ]} />

      <section aria-labelledby="showcase-browse-title" className="mt-4">
        <div className="showcase-controls-bar" data-testid="showcase-unified-toolbar">
          <ShowcaseSearchForm searchText={searchText} searchable={searchable} onFind={(q) => patchView({ q })} />
          <ShowcaseFilterTag view={view} onPatch={patchView} />
        </div>
        <PageExtra><ShowcaseFilterVisualStrip
          tab={view.tab}
          sort={String(view.query.sort ?? "latest")}
          hasFacetFilter={Boolean(
            searchParams.get("tag")
            || searchParams.get("content")
            || searchParams.get("provenance")
            || searchParams.get("portfolio"),
          )}
          hasSearchQuery={Boolean(searchText)}
        /></PageExtra>
        <h2 id="showcase-browse-title" className="sr-only">{bt("전체 작품 둘러보기", "Browse all works")}</h2>
        <div key={`${view.tab}-${view.query.sort}-${view.query.contentType}`} className="ink-cascade mt-4">
          <GalleryTabPanel
            view={view}
            onResetFilters={clearAllFilters}
            searchText={searchText}
            onClearSearch={() => patchView({ q: null })}
            featuredCollapsed
          />
        </div>
        {view.tab === "works" && !searchText ? (
          <details className="group/showcase-spotlight mt-5 rounded-xl border border-line bg-panel/45">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3.5 text-sm font-medium text-fg-2 outline-none transition-colors duration-150 hover:text-fg focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
              {bt("추천 작품 한 편 보기", "See a spotlight work")}
              <ChevronDown size={16} aria-hidden className="transition-transform duration-150 group-open/showcase-spotlight:rotate-180 motion-reduce:transition-none" />
            </summary>
            <div className="border-t border-line p-3.5">
              <ShowcaseSpotlight />
            </div>
          </details>
        ) : null}
      </section>

      <div className="mt-6">
        <AtelierPageVisualHero
          testId="creator-showcase-visual-hero"
          imageSrc={SHOWCASE_HERO.src}
          imageAlt={bt(SHOWCASE_HERO.altKo, SHOWCASE_HERO.altEn)}
          eyebrow={bt(SHOWCASE_HERO.eyebrowKo, SHOWCASE_HERO.eyebrowEn)}
          title={bt(SHOWCASE_HERO.titleKo, SHOWCASE_HERO.titleEn)}
          subtitle={bt(SHOWCASE_HERO.subtitleKo, SHOWCASE_HERO.subtitleEn)}
          chips={SHOWCASE_HERO.chips.map((chip) => ({
            label: bt(chip.labelKo, chip.labelEn),
            value: bt(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={bt("전시·커리어 동영상 및 연재 오디오 브리핑", "Showcase video & serialization audio briefing")}
          disclosureCount={2}
        >
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={activeHeroMedia === "video"}
              onClick={() => setActiveHeroMedia((prev) => (prev === "video" ? null : "video"))}
              className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "video" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
            >
              <Film size={14} aria-hidden="true" />
              <span>{bt(`${SHOWCASE_VIDEO_OVERVIEW.titleKo} (${SHOWCASE_VIDEO_OVERVIEW.durationLabel})`, `${SHOWCASE_VIDEO_OVERVIEW.titleEn} (${SHOWCASE_VIDEO_OVERVIEW.durationLabel})`)}</span>
            </button>
            <button
              type="button"
              aria-pressed={activeHeroMedia === "audio"}
              onClick={() => setActiveHeroMedia((prev) => (prev === "audio" ? null : "audio"))}
              className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "audio" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
            >
              <Headphones size={14} aria-hidden="true" />
              <span>{bt(SHOWCASE_AUDIO_GUIDE.titleKo, SHOWCASE_AUDIO_GUIDE.titleEn)}</span>
            </button>
          </div>
          {activeHeroMedia === "video" ? (
            <div className="rounded-xl border border-line bg-card p-2.5">
              <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                {bt(SHOWCASE_VIDEO_OVERVIEW.titleKo, SHOWCASE_VIDEO_OVERVIEW.titleEn)} · {bt(SHOWCASE_VIDEO_OVERVIEW.badgeKo, SHOWCASE_VIDEO_OVERVIEW.badgeEn)}
              </p>
              <video controls playsInline preload="none" poster={SHOWCASE_VIDEO_OVERVIEW.posterSrc} src={SHOWCASE_VIDEO_OVERVIEW.videoSrc} aria-label={bt(SHOWCASE_VIDEO_OVERVIEW.titleKo, SHOWCASE_VIDEO_OVERVIEW.titleEn)} className="aspect-video w-full rounded-lg bg-panel object-cover">
                <track kind="captions" src={SHOWCASE_VIDEO_CAPTIONS_SRC} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default />
              </video>
            </div>
          ) : null}
          {activeHeroMedia === "audio" ? (
            <div className="rounded-xl border border-line bg-card p-2.5">
              <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                {bt(SHOWCASE_AUDIO_GUIDE.titleKo, SHOWCASE_AUDIO_GUIDE.titleEn)} · {bt(SHOWCASE_AUDIO_GUIDE.badgeKo, SHOWCASE_AUDIO_GUIDE.badgeEn)}
              </p>
              <audio controls preload="none" src={SHOWCASE_AUDIO_GUIDE.src} aria-label={bt(SHOWCASE_AUDIO_GUIDE.titleKo, SHOWCASE_AUDIO_GUIDE.titleEn)} className="w-full">
                <track kind="captions" src={SHOWCASE_AUDIO_GUIDE.captionsSrc} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default />
              </audio>
            </div>
          ) : null}
        </AtelierPageVisualHero>
      </div>

      <details
        className="group/showcase-participation mt-8 rounded-2xl border border-line bg-panel/40"
        aria-label={bt("내 작품 소개·협업 참여", "Share your work and collaborate")}
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium text-fg-2 outline-none transition-colors duration-150 hover:text-fg focus-visible:ring-2 focus-visible:ring-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
          {bt("내 작품 소개·협업 참여", "Share your work and collaborate")}
          <ChevronDown className="size-4 shrink-0 text-fg-3 transition-transform duration-150 group-open/showcase-participation:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <div className="space-y-6 border-t border-line p-4 sm:p-5">
          <ShowcaseShortcutLinks />
          <ShowcaseSocialHubBar />
          <section
            aria-label={bt("크리에이터 쇼케이스 · 협업 · 공모 트랙", "Creator showcase, collaboration & contest tracks")}
            data-testid="showcase-rea-collaboration-tracks"
            className="space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-fg">
                {bt("작품 소개와 협업 시작하기", "Share work and start collaborating")}
              </h2>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {SHOWCASE_COLLABORATION_TRACKS.map((track) => (
                <div
                  key={track.id}
                  className="flex flex-col justify-between rounded-xl border border-line bg-card p-3.5"
                >
                  <div>
                    <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">{track.label}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-fg-2">{track.description}</p>
                  </div>
                  <div className="mt-3 border-t border-line/60 pt-2">
                    <Link
                      href={track.id === "portfolio-curation" ? galleryAnchor : track.route}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-xs font-medium text-fg-2 outline-none hover:text-fg hover:underline focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {track.ctaLabel}
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </section>
          <section
            aria-labelledby="showcase-publish-cta"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card/75 p-4 sm:p-5"
          >
            <div className="min-w-0">
              <h2 id="showcase-publish-cta" className="text-base font-semibold text-fg">
                {bt("내 작품도 이곳에 소개해 보세요", "Feature your own work here")}
              </h2>
              <p className="mt-1 text-sm leading-6 text-fg-2">
                {bt("발행할 때 공개 범위를 ‘전체 공개’로 고르면 갤러리에 올라가요.", "Choose “Public” when you publish and your work appears here.")}
              </p>
            </div>
            <Link href="/studio/publish" className={buttonClass({ size: "lg", variant: "solid", className: "min-h-11 h-11 gap-1.5 rounded-lg px-4 text-sm font-medium" })}>
              <Send size={15} aria-hidden />
              {bt("발행하러 가기", "Go to publishing")}
            </Link>
          </section>
          <Suspense fallback={null}>
            <LazyCreatorSerializationPaceBoard />
          </Suspense>
          <CreativeJourneyLinks compact />
        </div>
      </details>
    </Container>
  );
}
