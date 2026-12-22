import { catalogStatusText } from "./catalog-status-i18n";
import { useLocalCatalogFallback } from "./local-catalog-fallback";
import { ArrowRight, Check, Hash, Headphones, Layers, Link2, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";

import {
  filterTagDirectory,
  tagDirectorySort,
  type TagDirectoryEntry,
  type TagDirectorySort,
} from "./tag-directory";

import {
  ATELIER_HORIZON_PAGE_HEROES_24,
  NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-horizon-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { SectionArt } from "@/shared/components/section-art";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { genreBorder, genreTextColor, genreTint } from "@/shared/lib/genre-color";
import { useApiResource } from "@/platform/use-api-resource";

interface TagsResponse {
  readonly tags: TagDirectoryEntry[];
}

const INITIAL_VISIBLE = 24;
const VISIBLE_STEP = 48;
const MAX_COMBINED_TAGS = 5;
const TAGS_HERO = ATELIER_HORIZON_PAGE_HEROES_24["tags-index"];
const TAGS_AUDIO_GUIDE = NOTEBOOKLM_HORIZON_AUDIO_GUIDES_4[0];

export function TagsPage() {
  const b = useBilingual("domains.catalog.TagsPage");
  const location = useLocation();
  const apiState = useApiResource<TagsResponse>(
    "/api/tags",
    catalogStatusText("catalog.status.tags.loadFailed", "태그를 불러오지 못했어요."),
  );
  const { data, loading, error, reload } = useLocalCatalogFallback("/api/tags", apiState);
  const [params, setParams] = useSearchParams();
  const query = (params.get("q") ?? "").slice(0, 80);
  const sort = tagDirectorySort(params.get("sort"));
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE);
  const [sectionArtFailed, setSectionArtFailed] = useState(false);
  const [combineMode, setCombineMode] = useState(false);
  const [selectedTags, setSelectedTags] = useState<readonly string[]>([]);
  const [limitNotice, setLimitNotice] = useState(false);
  const [audioGuideOpen, setAudioGuideOpen] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const copyTimerRef = useRef<number | null>(null);
  const locale = b("ko-KR", "en-US");

  const filtered = useMemo(
    () => filterTagDirectory(data?.tags ?? [], query, sort),
    [data?.tags, query, sort],
  );
  const visible = filtered.slice(0, visibleCount);

  useEffect(() => setVisibleCount(INITIAL_VISIBLE), [query, sort]);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const updateParam = (name: "q" | "sort", value: string, fallback: string) => {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (!value || value === fallback) next.delete(name);
      else next.set(name, value);
      return next;
    }, { replace: true, preventScrollReset: true });
  };
  const setSort = (value: TagDirectorySort) => updateParam("sort", value, "popular");

  const toggleSelectedTag = (tag: string) => {
    setSelectedTags((prev) => {
      if (prev.includes(tag)) {
        setLimitNotice(false);
        return prev.filter((item) => item !== tag);
      }
      if (prev.length >= MAX_COMBINED_TAGS) {
        setLimitNotice(true);
        return prev;
      }
      setLimitNotice(false);
      return [...prev, tag];
    });
  };

  const copyTagsLink = async () => {
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      setCopyState("failed");
      return;
    }
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${location.pathname}${location.search}${location.hash}`);
      setCopyState("copied");
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopyState("idle"), 2200);
    } catch {
      setCopyState("failed");
    }
  };

  const combinedExploreHref =
    selectedTags.length > 0
      ? `/explore?tags=${selectedTags.map((tag) => encodeURIComponent(tag)).join(",")}`
      : "/explore";

  return (
    <Container size="wide" className="py-8 sm:py-11 lg:py-14">
      <SiteContextualSubNav pathnameOverride="/tags" className="mb-5" />
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-fg [word-break:keep-all] sm:text-3xl">
          {b("태그로 작품 찾기", "Find stories by tag")}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="tags-combine-mode-toggle"
            aria-pressed={combineMode}
            onClick={() => {
              setCombineMode((prev) => !prev);
              setLimitNotice(false);
            }}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors ${
              combineMode
                ? "border-accent bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
            }`}
          >
            <Layers size={14} aria-hidden="true" />
            {b("다중 태그 조합", "Combine multiple tags")}
          </button>
          <button
            type="button"
            data-testid="tags-copy-url-btn"
            onClick={() => void copyTagsLink()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
          >
            {copyState === "copied" ? <Check size={14} aria-hidden="true" className="text-good" /> : <Link2 size={14} aria-hidden="true" />}
            {copyState === "copied"
              ? b("태그 주소 복사됨", "Tag link copied")
              : copyState === "failed"
                ? b("주소창에서 직접 복사해 주세요", "Copy URL from address bar")
                : b("태그 주소 복사", "Copy tag link")}
          </button>
        </div>
      </header>

      <div className="mb-5">
        <AtelierPageVisualHero
          testId="tags-atelier-visual-hero"
          imageSrc={TAGS_HERO.src}
          imageAlt={b(TAGS_HERO.altKo, TAGS_HERO.altEn)}
          eyebrow={b(TAGS_HERO.eyebrowKo, TAGS_HERO.eyebrowEn)}
          title={b(TAGS_HERO.titleKo, TAGS_HERO.titleEn)}
          subtitle={b(TAGS_HERO.subtitleKo, TAGS_HERO.subtitleEn)}
          chips={TAGS_HERO.chips.map((chip) => ({
            label: b(chip.labelKo, chip.labelEn),
            value: b(chip.valueKo, chip.valueEn),
          }))}
          actions={
            TAGS_AUDIO_GUIDE ? (
              <div className="flex w-full flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="tags-audio-guide-toggle"
                    aria-pressed={audioGuideOpen}
                    onClick={() => setAudioGuideOpen((prev) => !prev)}
                    className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold [word-break:keep-all] transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
                      audioGuideOpen
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                    }`}
                  >
                    <Headphones size={14} aria-hidden="true" />
                    <span>
                      {audioGuideOpen
                        ? b("오디오 가이드 닫기", "Close audio guide")
                        : b("탐색 오디오 가이드 듣기", "Listen to browsing audio guide")}
                    </span>
                  </button>
                </div>
                {audioGuideOpen ? (
                  <div
                    data-testid="tags-audio-guide-player"
                    className="rounded-xl border border-line bg-panel p-2.5 [word-break:keep-all]"
                  >
                    <p className="mb-1.5 text-xs font-semibold text-fg">
                      {b(TAGS_AUDIO_GUIDE.titleKo, TAGS_AUDIO_GUIDE.titleEn)}
                    </p>
                    <audio
                      controls
                      preload="none"
                      src={TAGS_AUDIO_GUIDE.src}
                      aria-label={b(TAGS_AUDIO_GUIDE.titleKo, TAGS_AUDIO_GUIDE.titleEn)}
                      className="w-full"
                    >
                      <track
                        kind="captions"
                        src={TAGS_AUDIO_GUIDE.captionsSrc}
                        srcLang="ko"
                        label={b("한국어 자막", "Korean captions")}
                        default
                      />
                    </audio>
                  </div>
                ) : null}
              </div>
            ) : undefined
          }
          disclosureLabel={b(TAGS_HERO.disclosureLabelKo, TAGS_HERO.disclosureLabelEn)}
          disclosureCount={2}
        >
          <p className="m-0 [word-break:keep-all]">
            {b(
              "다중 태그 조합 모드를 켜면 최대 5개 태그를 골라 교집합 작품 목록으로 바로 이동할 수 있어요.",
              "Turn on multi-tag combine mode to pick up to 5 tags and open the matching stories shelf directly.",
            )}
          </p>
          <p className="m-0 [word-break:keep-all]">
            {b(
              "검색어와 정렬 기준(인기순·이름순)은 주소창에 반영되어 현재 탐색 조건을 그대로 공유할 수 있어요.",
              "Search queries and sort order (Popular or A–Z) stay in the URL so you can share the exact view.",
            )}
          </p>
        </AtelierPageVisualHero>
      </div>

      <section className="mb-3" aria-labelledby="tag-filter-title">
        <h2 id="tag-filter-title" className="sr-only">{b("태그 검색과 정렬", "Search and sort tags")}</h2>
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
          <label className="block">
            <span className="sr-only">{b("태그 검색", "Search tags")}</span>
            <span className="flex min-h-12 items-center gap-3 rounded-xl border border-line-strong bg-card px-3 text-fg-3 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent">
              <Search size={18} aria-hidden="true" />
              <input
                type="search"
                value={query}
                maxLength={80}
                onChange={(event) => updateParam("q", event.target.value, "")}
                placeholder={b("예: 힐링, 회귀, 학원물", "e.g. healing, regression, school")}
                className="min-h-11 min-w-0 flex-1 bg-transparent text-base text-fg outline-none"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => updateParam("q", "", "")}
                  className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                  aria-label={b("태그 검색 지우기", "Clear tag search")}
                >
                  <X size={17} aria-hidden="true" />
                </button>
              ) : null}
            </span>
          </label>
          <fieldset className="flex min-h-12 gap-2" aria-label={b("태그 정렬", "Sort tags")}>
            {(["popular", "name"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={sort === value}
                onClick={() => setSort(value)}
                className="min-h-11 rounded-xl border border-line bg-card px-4 text-sm font-bold text-fg-3 aria-pressed:border-accent/40 aria-pressed:bg-accent-soft aria-pressed:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                {value === "popular" ? b("인기순", "Popular") : b("이름순", "A–Z")}
              </button>
            ))}
          </fieldset>
        </div>
      </section>

      {(combineMode || selectedTags.length > 0) ? (
        <div
          data-testid="tags-multi-select-bar"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-panel/65 p-3 text-xs"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-fg-2 break-keep">
              {selectedTags.length === 0
                ? b("아래 태그를 최대 5개까지 눌러 조합해 보세요.", "Pick up to 5 tags below to combine them.")
                : b(`조합 태그 (${selectedTags.length}/${MAX_COMBINED_TAGS})`, `Selected tags (${selectedTags.length}/${MAX_COMBINED_TAGS})`)}
            </span>
            {selectedTags.map((tag) => (
              <button
                key={tag}
                type="button"
                data-testid={`tags-remove-selected-${tag}`}
                onClick={() => toggleSelectedTag(tag)}
                className="inline-flex min-h-11 items-center gap-1 rounded-full border border-accent/45 bg-accent-soft px-3 text-xs font-bold text-accent hover:border-accent"
              >
                <span>#{tag}</span>
                <X size={13} aria-hidden="true" />
              </button>
            ))}
          </div>
          {limitNotice ? (
            <p role="status" data-testid="tags-limit-notice" className="w-full text-xs font-medium text-warn break-keep">
              {b(
                `태그는 최대 ${MAX_COMBINED_TAGS}개까지 조합할 수 있어요. 기존 태그를 해제한 뒤 선택해 주세요.`,
                `You can combine up to ${MAX_COMBINED_TAGS} tags. Remove one before adding another.`,
              )}
            </p>
          ) : null}
          {selectedTags.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedTags([]);
                  setLimitNotice(false);
                }}
                className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2 hover:text-fg"
              >
                {b("선택 비우기", "Clear selection")}
              </button>
              <Link
                href={combinedExploreHref}
                data-testid="tags-combine-explore-link"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-xs font-bold text-on-accent hover:bg-accent/90"
              >
                {b(`${selectedTags.length}개 태그로 탐색`, `Explore ${selectedTags.length} tags`)}
                <ArrowRight size={13} aria-hidden="true" />
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}

      <p className="mt-5 text-xs text-fg-3" role="status" aria-live="polite">
        {loading
          ? catalogStatusText("catalog.status.tags.loading", "태그를 불러오는 중이에요.")
          : b(
              `${filtered.length.toLocaleString(locale)}개 태그 중 ${visible.length.toLocaleString(locale)}개 표시`,
              `Showing ${visible.length.toLocaleString(locale)} of ${filtered.length.toLocaleString(locale)} tags`,
            )}
      </p>

      {error ? (
        <div className="mt-5">
          <ErrorState title={catalogStatusText("catalog.status.tags.loadFailed", "태그를 불러오지 못했어요.")} message={error} onRetry={reload} />
        </div>
      ) : loading ? (
        <div role="status" aria-busy="true" className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label={catalogStatusText("catalog.status.tags.loadingAria", "태그 목록 불러오는 중")}>
          {Array.from({ length: 24 }).map((_, index) => (
            <span key={index} className="skeleton h-12 rounded-xl" />
          ))}
        </div>
      ) : visible.length ? (
        <>
          <SurfaceTelemetryAudioHud
            className="mt-4"
            testId="tags-telemetry-hud"
            audioButtonTestId="tags-telemetry-audio-btn"
            locale={locale.startsWith("ko") ? "ko" : "en"}
            title={b("태그 디렉터리 분포", "Tag directory distribution")}
            summaryBadge={sort === "popular" ? b("인기순", "Popular") : b("이름순", "A–Z")}
            segments={[
              { id: "visible", label: b("표시 태그", "Shown tags"), value: visible.length, tone: "accent" },
              { id: "remaining", label: b("잔여 태그", "Remaining"), value: Math.max(0, filtered.length - visible.length), tone: "cool" },
              { id: "selected", label: b("조합 선택", "Combined"), value: selectedTags.length, tone: "good" },
            ]}
          />
          <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label={b("태그 목록", "Tag list")}>
          {visible.map(({ tag, count }) => {
            const isSelected = selectedTags.includes(tag);
            const atLimit = !isSelected && selectedTags.length >= MAX_COMBINED_TAGS;
            return (
              <li key={tag} className="min-w-0">
                {combineMode ? (
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    data-testid={`tags-select-btn-${tag}`}
                    onClick={() => toggleSelectedTag(tag)}
                    className={`flex min-h-12 w-full items-center gap-2 rounded-xl border px-3 text-left text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 ${
                      isSelected
                        ? "border-accent bg-accent-soft text-accent"
                        : atLimit
                          ? "border-line bg-panel/60 text-fg-3 opacity-70"
                          : "border-[var(--tag-border)] bg-[var(--tag-bg)] text-[var(--tag-fg)]"
                    }`}
                    style={
                      {
                        "--tag-fg": genreTextColor(tag, 0.9),
                        "--tag-bg": genreTint(tag, 0.1),
                        "--tag-border": genreBorder(tag, 0.28),
                      } as React.CSSProperties
                    }
                  >
                    <span aria-hidden="true" className="shrink-0 opacity-50">#</span>
                    <span className="min-w-0 flex-1 truncate">{tag}</span>
                    <span className="shrink-0 rounded-full bg-canvas/60 px-2 py-1 text-xs font-semibold text-fg-3">
                      {count.toLocaleString(locale)}
                    </span>
                  </button>
                ) : (
                  <Link
                    href={`/explore?tags=${encodeURIComponent(tag)}`}
                    aria-label={b(`${tag}, 작품 ${count.toLocaleString(locale)}편`, `${tag}, ${count.toLocaleString(locale)} stories`)}
                    className="flex min-h-12 items-center gap-2 rounded-xl border border-[var(--tag-border)] bg-[var(--tag-bg)] px-3 text-sm font-bold text-[var(--tag-fg)] transition-transform duration-150 ease-out-expo hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                    style={
                      {
                        "--tag-fg": genreTextColor(tag, 0.9),
                        "--tag-bg": genreTint(tag, 0.1),
                        "--tag-border": genreBorder(tag, 0.28),
                      } as React.CSSProperties
                    }
                  >
                    <span aria-hidden="true" className="shrink-0 opacity-50">#</span>
                    <span className="min-w-0 flex-1 truncate">{tag}</span>
                    <span className="shrink-0 rounded-full bg-canvas/60 px-2 py-1 text-xs font-semibold text-fg-3">
                      {count.toLocaleString(locale)}
                    </span>
                  </Link>
                )}
              </li>
            );
          })}
          </ul>
        </>
      ) : (
        <div className="mt-5 rounded-2xl border border-dashed border-line-strong bg-panel/50 p-8 text-center">
          <Hash size={28} className="mx-auto text-accent" aria-hidden="true" />
          <h2 className="mt-3 font-display text-lg font-bold text-fg">
            {query
              ? catalogStatusText("catalog.status.tags.searchEmpty", "일치하는 태그가 없어요.")
              : catalogStatusText("catalog.status.tags.empty", "등록된 태그가 없어요.")}
          </h2>
          <p className="mt-2 text-sm leading-6 text-fg-3">
            {query
              ? b("검색어를 줄이거나 다른 표현으로 찾아보세요.", "Try shortening your query or using another term.")
              : b("카탈로그 태그 정보를 다시 불러오거나 조건별 탐색을 이용해 보세요.", "Reload catalog tags or try filtering in Explore.")}
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {query ? (
              <button
                type="button"
                onClick={() => updateParam("q", "", "")}
                className="min-h-11 rounded-xl px-4 text-sm font-bold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
              >
                {b("검색 초기화", "Reset search")}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={reload}
                  className="min-h-11 rounded-xl border border-line bg-card px-4 text-sm font-bold text-fg-2 hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  {b("다시 시도", "Retry")}
                </button>
                <Link
                  href="/explore"
                  className="inline-flex min-h-11 items-center rounded-xl border border-accent/40 bg-accent-soft/60 px-4 text-sm font-bold text-accent hover:border-accent"
                >
                  {b("조건으로 작품 찾기", "Find stories by filter")}
                </Link>
              </>
            )}
          </div>
        </div>
      )}

      {visible.length < filtered.length ? (
        <div className="mt-7 flex justify-center">
          <button
            type="button"
            onClick={() => setVisibleCount((count) => count + VISIBLE_STEP)}
            className="min-h-12 rounded-xl border border-line-strong bg-card px-5 text-sm font-bold text-fg-2 hover:border-accent/40 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            {b(
              `다음 ${Math.min(VISIBLE_STEP, filtered.length - visible.length).toLocaleString("ko-KR")}개 태그 보기`,
              `Show next ${Math.min(VISIBLE_STEP, filtered.length - visible.length).toLocaleString("en-US")} tags`,
            )}
          </button>
        </div>
      ) : null}
      <SiteDisclosure title={b("태그 탐색 안내", "Tag browsing guide")} className="mt-5">
        <p className="mb-4 text-sm leading-relaxed text-fg-2">{b("작품의 분위기와 소재를 검색하고, 인기순 또는 이름순으로 좁혀 보세요. 검색·정렬 조건은 주소에 남아 다시 열거나 공유할 수 있으며 태그는 처음 24개부터 더 보기로 이어서 표시해요.", "Find themes and moods, then sort by popularity or name. Search and sort stay in the URL for sharing; Tags start with 24 and load more on demand.")}</p>
        {sectionArtFailed ? (
          <div
            aria-hidden="true"
            data-testid="catalog-section-art-fallback"
            className="hidden aspect-[16/10] w-full place-items-center rounded-3xl border border-line bg-panel/70 px-4 text-center text-xs font-bold tracking-wider text-fg-3 lg:grid"
          >
            TAG SPECTRUM
          </div>
        ) : (
          <div
            ref={(node) => {
              const img = node?.querySelector("img");
              if (img && img.complete && img.naturalWidth === 0) {
                setSectionArtFailed(true);
              }
            }}
            onErrorCapture={() => setSectionArtFailed(true)}
            className="hidden lg:block"
          >
            <SectionArt
              image="explore"
              className="aspect-[16/10] w-full rounded-3xl border border-line object-cover"
            />
          </div>
        )}
      </SiteDisclosure>
    </Container>
  );
}
