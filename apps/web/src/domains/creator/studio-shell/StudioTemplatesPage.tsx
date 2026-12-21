import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Compass,
  Download,
  Heart,
  LayoutTemplate,
  Link2,
  Plus,
  Search,
} from "lucide-react";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { copyText } from "@/shared/lib/copy-text";
import { useBilingual, type BilingualText } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";
import { Container } from "@/shared/components/section";
import { useI18n } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import {
  STUDIO_TEMPLATE_CATEGORIES,
  STUDIO_TEMPLATE_CATALOG,
  createStudioTemplateHandoff,
  defaultStudioTemplateValues,
  readStudioTemplateFavorites,
  searchStudioTemplates,
  studioTemplateStartHref,
  writeStudioTemplateFavorites,
  writeStudioTemplateHandoff,
  type StudioTemplateCatalogItem,
  type StudioTemplateCategory,
} from "../project/template-catalog";
import { planStudioTemplateApplication } from "../project/template-system";
import { StudioTemplatesHeroShowcase } from "./StudioTemplatesHeroShowcase";
import { StudioTemplateVisualPreview } from "./StudioTemplateVisualPreview";
import {
  buildStudioTemplatesCsv,
  downloadStudioTemplatesCsv,
  parseTemplateCategoryParam,
  parseTemplateSpecPresetParam,
  type TemplateSpecPreset,
} from "./studio-templates-csv";
import "./studio-illustrated-project-surfaces.css";

const LazyStudioDesignPlatformWorkbench = lazyRetry(
  () =>
    import("../design-platform/StudioDesignPlatformWorkbench").then((mod) => ({
      default: mod.StudioDesignPlatformWorkbench,
    })),
  "StudioDesignPlatformWorkbench",
);

const CATEGORY_LABELS: Readonly<Record<StudioTemplateCategory, BilingualText>> = {
  all: { ko: "전체", en: "All" },
  webtoon: { ko: "웹툰", en: "Webtoon" },
  illustration: { ko: "일러스트", en: "Illustration" },
  promotion: { ko: "표지·홍보", en: "Cover & promotion" },
  presentation: { ko: "발표 자료", en: "Presentation" },
  storyboard: { ko: "콘티", en: "Storyboard" },
};

function templateTitle(template: StudioTemplateCatalogItem, bt: (ko: string, en: string) => string): string {
  return bt(template.titleKo, template.titleEn);
}

function templateDescription(template: StudioTemplateCatalogItem, bt: (ko: string, en: string) => string): string {
  return bt(template.descriptionKo, template.descriptionEn);
}

function TemplatePreview({
  locale,
  template,
  favorite,
  onToggleFavorite,
}: {
  readonly locale: string;
  readonly template: StudioTemplateCatalogItem;
  readonly favorite: boolean;
  readonly onToggleFavorite: () => void;
}) {
  const bt = useBilingual("StudioTemplatesPage.preview");
  const plan = useMemo(
    () => planStudioTemplateApplication(template.definition, defaultStudioTemplateValues(template)),
    [template],
  );
  const title = templateTitle(template, bt);
  const composition = template.definition.composition;
  const pageCount = composition?.pages.length ?? 0;
  const panelCount = composition?.pages.reduce((total, page) => total + page.panelCount, 0) ?? 0;
  const statusReady = plan.status === "ready";

  const prepareHandoff = () => {
    if (typeof window === "undefined") return;
    writeStudioTemplateHandoff(window.localStorage, createStudioTemplateHandoff(template.id));
  };

  return (
    <aside aria-label={bt("선택한 템플릿 구성", "Selected template structure")} className="rounded-3xl border border-line bg-card p-5 shadow-sm lg:sticky lg:top-6 lg:self-start sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-accent-soft text-accent">
          <LayoutTemplate size={22} aria-hidden="true" />
        </span>
        <button
          type="button"
          onClick={onToggleFavorite}
          aria-pressed={favorite}
          aria-label={bt("즐겨찾기 전환", "Toggle favorite")}
          style={{ minHeight: "44px", minWidth: "44px" }}
          className={cn(
            "grid size-11 min-h-11 min-w-11 place-items-center rounded-xl border transition-colors",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70",
            favorite
              ? "border-accent/40 bg-accent-soft text-accent"
              : "border-line bg-panel text-fg-3 hover:text-fg",
          )}
        >
          <Heart size={18} fill={favorite ? "currentColor" : "none"} aria-hidden="true" />
        </button>
      </div>

      <StudioTemplateVisualPreview template={template} locale={locale} showNavigation className="mt-4" />
      <span className="mt-4 block text-xs font-bold uppercase tracking-wide text-accent">
        {bt(CATEGORY_LABELS[template.category].ko, CATEGORY_LABELS[template.category].en)}
      </span>
      <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-fg [word-break:keep-all]">{title}</h2>

      <details className="group mt-4 rounded-2xl border border-line bg-panel/70 px-3.5 py-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>{bt("구성·레이어·권리 상세 보기", "View structure, layers & rights")}</span>
          <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-line/60 pb-3 pt-2.5">
          <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">{templateDescription(template, bt)}</p>

          <dl className="mt-3 grid grid-cols-4 divide-x divide-line/60 border-y border-line/60 py-2.5 text-center">
            <div className="px-1">
              <dt className="text-xs font-medium text-fg-3">{bt("페이지", "Pages")}</dt>
              <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">{pageCount}</dd>
            </div>
            <div className="px-1">
              <dt className="text-xs font-medium text-fg-3">{bt("컷", "Panels")}</dt>
              <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">{panelCount}</dd>
            </div>
            <div className="px-1">
              <dt className="text-xs font-medium text-fg-3">{bt("슬롯", "Slots")}</dt>
              <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">{template.definition.slots.length}</dd>
            </div>
            <div className="px-1">
              <dt className="text-xs font-medium text-fg-3">{bt("레이어", "Layers")}</dt>
              <dd className="mt-0.5 text-sm font-bold tabular-nums text-fg">{composition?.layerLabels.length ?? 0}</dd>
            </div>
          </dl>

          {composition ? (
            <div className="mt-3 border-b border-line/60 pb-3">
              <span className="block text-xs font-semibold text-fg">{bt(composition.canvasLabelKo, composition.canvasLabelEn)}</span>
              {locale.startsWith("ko") ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {composition.layerLabels.slice(0, 6).map((label) => (
                    <span key={label} className="rounded-md bg-card px-2 py-0.5 text-xs font-medium text-fg-2">
                      {label}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {locale.startsWith("ko") ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {template.tags.map((tag) => (
                <span key={tag} className="rounded-full bg-card px-2.5 py-0.5 text-xs font-semibold text-fg-2">
                  {tag}
                </span>
              ))}
            </div>
          ) : null}
          <p className="mt-3 flex items-center gap-2 text-xs font-semibold text-fg-2">
            <CheckCircle2 size={15} className={statusReady ? "shrink-0 text-success" : "shrink-0 text-warning"} aria-hidden="true" />
            <span>
              {statusReady
                ? bt("안전한 기본값으로 바로 시작할 수 있어요", "Ready with safe defaults")
                : bt("이미지 사용 조건을 시작 전에 확인해요", "Review image rights before starting")}
            </span>
          </p>
        </div>
      </details>

      <Link
        href={studioTemplateStartHref(template.id)}
        onClick={prepareHandoff}
        className={cn(
          "mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2",
        )}
      >
        {bt("이 템플릿으로 시작", "Start with this template")}
        <ArrowRight size={17} aria-hidden="true" />
      </Link>
    </aside>
  );
}

const SPEC_PRESETS: readonly {
  readonly id: TemplateSpecPreset;
  readonly labelKo: string;
  readonly labelEn: string;
}[] = [
  { id: "all", labelKo: "전체 규격", labelEn: "All specs" },
  { id: "beginner", labelKo: "입문 추천", labelEn: "Beginner picks" },
  { id: "webtoon-scroll", labelKo: "세로 스크롤 웹툰 (800px)", labelEn: "Vertical webtoon (800px)" },
  { id: "shortform-square", labelKo: "인스타툰·숏폼 (1:1)", labelEn: "Instatoon & short-form (1:1)" },
  { id: "print-page", labelKo: "출판·페이지 만화", labelEn: "Print & page manga" },
] as const;

function matchesSpecPreset(template: StudioTemplateCatalogItem, preset: TemplateSpecPreset): boolean {
  switch (preset) {
    case "all":
      return true;
    case "beginner":
      return template.difficulty === "easy";
    case "webtoon-scroll":
      return template.category === "webtoon" && !template.id.includes("four-panel");
    case "shortform-square":
      return (
        template.id.includes("four-panel") ||
        template.category === "promotion" ||
        template.tags.some((tag) => tag.includes("4컷") || tag.includes("SNS"))
      );
    case "print-page":
      return (
        template.category === "storyboard" ||
        template.category === "presentation" ||
        template.category === "illustration"
      );
  }
}

export function StudioTemplatesPage() {
  const bt = useBilingual("StudioTemplatesPage");
  const language = useI18n((state) => state.lang);
  const [searchParams, setSearchParams] = useSearchParams();
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
  const [category, setCategory] = useState<StudioTemplateCategory>(() => parseTemplateCategoryParam(searchParams.get("cat")));
  const [specPreset, setSpecPreset] = useState<TemplateSpecPreset>(() => parseTemplateSpecPresetParam(searchParams.get("spec")));
  const [favoritesOnly, setFavoritesOnly] = useState(() => searchParams.get("fav") === "1");
  const [copiedLink, setCopiedLink] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<readonly string[]>([]);
  const [selectedId, setSelectedId] = useState<string>(STUDIO_TEMPLATE_CATALOG[0]?.id ?? "");
  const [designWorkbenchOpen, setDesignWorkbenchOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setFavoriteIds(readStudioTemplateFavorites(window.localStorage));
  }, []);

  const syncTemplateUrl = (patch: {
    q?: string;
    cat?: StudioTemplateCategory;
    spec?: TemplateSpecPreset;
    fav?: boolean;
  }) => {
    const nextQ = patch.q ?? query;
    const nextCat = patch.cat ?? category;
    const nextSpec = patch.spec ?? specPreset;
    const nextFav = patch.fav ?? favoritesOnly;
    setCopiedLink(false);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (!nextQ.trim()) next.delete("q"); else next.set("q", nextQ);
        if (nextCat === "all") next.delete("cat"); else next.set("cat", nextCat);
        if (nextSpec === "all") next.delete("spec"); else next.set("spec", nextSpec);
        if (!nextFav) next.delete("fav"); else next.set("fav", "1");
        return next;
      },
      { replace: true },
    );
  };

  const templates = useMemo(() => {
    const base = searchStudioTemplates({
      text: query,
      category,
      favoriteIds,
      favoritesOnly,
    });
    return base.filter((item) => matchesSpecPreset(item, specPreset));
  }, [category, favoriteIds, favoritesOnly, query, specPreset]);

  const selected = useMemo(
    () => templates.find((template) => template.id === selectedId) ?? templates[0],
    [selectedId, templates],
  );

  const prepareTemplateHandoff = (templateId: string) => {
    if (typeof window === "undefined") return;
    writeStudioTemplateHandoff(window.localStorage, createStudioTemplateHandoff(templateId));
  };

  const showBlankCanvasCard = query === "" && category === "all" && specPreset === "all" && !favoritesOnly;

  const toggleFavorite = (templateId: string) => {
    setFavoriteIds((current) => {
      const next = current.includes(templateId)
        ? current.filter((id) => id !== templateId)
        : [...current, templateId];
      if (typeof window === "undefined") return Object.freeze(next);
      return writeStudioTemplateFavorites(window.localStorage, next);
    });
  };

  const handleCopyFilterLink = async () => {
    const suffix = searchParams.toString();
    const url = `${window.location.origin}/studio/templates${suffix ? `?${suffix}` : ""}`;
    const ok = await copyText(url);
    setCopiedLink(ok);
  };

  const handleExportTemplatesCsv = () => {
    const csv = buildStudioTemplatesCsv(templates, favoriteIds);
    downloadStudioTemplatesCsv("toonstudio-templates-catalog.csv", csv);
  };

  return (
    <div data-studio-illustrated-surface="templates" className="min-h-[70dvh] bg-canvas">
      <Container size="wide" className="py-8 sm:py-12">
        <Link
          href="/create"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          {bt("작품 시작하기로 돌아가기", "Back to start a work")}
        </Link>
        <header className="mt-3 flex gap-6">
          <div className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-xs font-bold tracking-wide text-accent">
              <Compass size={15} aria-hidden="true" /> {bt("툰스튜디오 템플릿", "TOONSTUDIO TEMPLATES")}
            </span>
            <h1 className="mt-2 max-w-4xl break-keep text-3xl font-bold tracking-tight text-fg sm:text-4xl">
              {bt("무엇을 만들지 고르세요", "Choose what you want to make")}
            </h1>
          </div>
        </header>

        <StudioTemplatesHeroShowcase
          templateCount={templates.length}
          activeSpec={specPreset}
          onSelectSpec={(nextSpec) => {
            setSpecPreset(nextSpec);
            syncTemplateUrl({ spec: nextSpec });
          }}
        />

        <section className="mt-7 rounded-3xl border border-line bg-card p-4 shadow-sm sm:p-5" aria-label={bt("템플릿 찾기", "Find templates")}>
          <label className="relative block">
            <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden="true" />
            <span className="sr-only">{bt("템플릿 검색", "Search templates")}</span>
            <input
              type="search"
              value={query}
              onChange={(event) => {
                const nextVal = event.target.value;
                setQuery(nextVal);
                syncTemplateUrl({ q: nextVal });
              }}
              placeholder={bt("웹툰, 피칭, 캐릭터 시트처럼 검색", "Search webtoon, pitch, character sheet…")}
              className="min-h-12 w-full rounded-xl border border-line bg-panel pl-10 pr-4 text-sm text-fg outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/20"
            />
          </label>
          <div
            role="group"
            aria-label={bt("템플릿 카테고리 필터", "Template category filter")}
            className="mt-3 flex flex-wrap items-center gap-2"
          >
            {STUDIO_TEMPLATE_CATEGORIES.map((candidate) => (
              <button
                key={candidate}
                type="button"
                onClick={() => {
                  setCategory(candidate);
                  syncTemplateUrl({ cat: candidate });
                }}
                aria-pressed={candidate === category}
                style={{ minHeight: "44px" }}
                className={cn(
                  "min-h-11 rounded-full border px-3.5 py-2 text-xs font-bold transition-colors",
                  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70",
                  candidate === category
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-panel text-fg-2 hover:border-accent/40 hover:text-fg",
                )}
              >
                {bt(CATEGORY_LABELS[candidate].ko, CATEGORY_LABELS[candidate].en)}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                const nextFav = !favoritesOnly;
                setFavoritesOnly(nextFav);
                syncTemplateUrl({ fav: nextFav });
              }}
              aria-pressed={favoritesOnly}
              style={{ minHeight: "44px" }}
              className={cn(
                "ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition-colors",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70",
                favoritesOnly
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-panel text-fg-2 hover:text-fg",
              )}
            >
              <Heart size={14} fill={favoritesOnly ? "currentColor" : "none"} aria-hidden="true" />
              {bt("즐겨찾기", "Favorites")}
            </button>
          </div>
          <div
            role="group"
            aria-label={bt("규격·목적별 빠른 필터", "Quick filters by spec and purpose")}
            className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-3"
          >
            <span className="mr-1 text-xs font-bold text-fg-3">
              {bt("규격·목적 빠른 필터:", "Spec & purpose:")}
            </span>
            {SPEC_PRESETS.map((preset) => {
              const active = specPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setSpecPreset(preset.id);
                    syncTemplateUrl({ spec: preset.id });
                  }}
                  aria-pressed={active}
                  data-template-spec-preset={preset.id}
                  style={{ minHeight: "44px" }}
                  className={cn(
                    "min-h-11 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors",
                    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70",
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-panel text-fg-2 hover:border-accent/40 hover:text-fg",
                  )}
                >
                  {bt(preset.labelKo, preset.labelEn)}
                </button>
              );
            })}
          </div>
        </section>

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-live="polite">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-fg-3 tabular-nums">
                {bt(`${templates.length}개 템플릿`, `${templates.length} templates`)}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyFilterLink()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:bg-panel hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Link2 size={14} aria-hidden="true" />
                  {copiedLink ? bt("필터 링크 복사됨", "Copied link") : bt("필터 링크 복사", "Copy filter link")}
                </button>
                <button
                  type="button"
                  onClick={handleExportTemplatesCsv}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-xs font-bold text-fg-2 transition-colors hover:bg-panel hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Download size={14} aria-hidden="true" />
                  {bt("템플릿 목록 CSV", "Export templates CSV")}
                </button>
              </div>
            </div>
            {templates.length > 0 ? (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {showBlankCanvasCard ? (
                  <article className="group rounded-2xl border border-dashed border-accent/40 bg-card p-4 shadow-sm">
                    <span className="grid size-11 place-items-center rounded-xl bg-accent-soft text-accent">
                      <Plus size={22} aria-hidden="true" />
                    </span>
                    <h2 className="mt-3 text-base font-bold leading-6 text-fg">
                      {bt("빈 캔버스로 바로 시작", "Start with a blank canvas")}
                    </h2>
                    <span className="mt-1.5 inline-flex rounded-md bg-panel px-2 py-0.5 text-xs font-semibold text-fg-2">
                      {bt("자유 규격 · 기본 빈 레이어", "Free ratio · Blank layer")}
                    </span>
                    <Link
                      href="/studio/new?lane=blank"
                      style={{ minHeight: "44px" }}
                      className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 text-xs font-bold text-on-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                    >
                      {bt("빈 캔버스로 시작", "Start blank")}
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </article>
                ) : null}
                {templates.map((template) => {
                  const active = selected?.id === template.id;
                  const favorite = favoriteIds.includes(template.id);
                  return (
                    <article
                      key={template.id}
                      data-studio-template-selected={active}
                      className={cn(
                        "group rounded-2xl border bg-card p-4 shadow-sm transition",
                        active ? "border-accent/55 ring-2 ring-accent/15" : "border-line hover:border-accent/35",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedId(template.id)}
                        aria-label={`${templateTitle(template, bt)} ${bt("시각 미리보기", "visual preview")}`}
                        aria-pressed={active}
                        style={{ minHeight: "44px" }}
                        className="block min-h-11 w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                      >
                        <StudioTemplateVisualPreview template={template} locale={language} compact />
                      </button>
                      <div className="mt-3 flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedId(template.id)}
                          style={{ minHeight: "44px" }}
                          className="min-h-11 min-w-0 flex-1 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex rounded-full bg-accent-soft px-2 py-1 text-xs font-bold text-accent">
                              {bt(CATEGORY_LABELS[template.category].ko, CATEGORY_LABELS[template.category].en)}
                            </span>
                            {template.difficulty === "easy" ? (
                              <span className="inline-flex rounded-full border border-accent/30 bg-panel px-2 py-0.5 text-xs font-bold text-accent">
                                {bt("입문 추천", "Beginner pick")}
                              </span>
                            ) : null}
                          </div>
                          <h2 className="mt-3 text-base font-bold leading-6 text-fg">{templateTitle(template, bt)}</h2>
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleFavorite(template.id)}
                          aria-pressed={favorite}
                          aria-label={bt("즐겨찾기 전환", "Toggle favorite")}
                          style={{ minHeight: "44px", minWidth: "44px" }}
                          className="grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-lg text-fg-3 hover:bg-panel hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
                        >
                          <Heart size={15} fill={favorite ? "currentColor" : "none"} aria-hidden="true" />
                        </button>
                      </div>
                      {template.definition.composition ? (
                        <div className="mt-3 space-y-1.5 rounded-xl border border-line/70 bg-panel/70 p-2.5">
                          <span className="block text-xs font-bold text-fg">
                            {bt(template.definition.composition.canvasLabelKo, template.definition.composition.canvasLabelEn)}
                          </span>
                          <span className="block text-xs font-semibold text-fg-3 tabular-nums">
                            {bt(
                              `${template.definition.composition.pages.length}페이지 · ${template.definition.composition.pages.reduce((total, page) => total + page.panelCount, 0)}컷·영역 · 편집 슬롯 ${template.definition.slots.length}`,
                              `${template.definition.composition.pages.length} pages · ${template.definition.composition.pages.reduce((total, page) => total + page.panelCount, 0)} panels · ${template.definition.slots.length} slots`,
                            )}
                          </span>
                          <span data-template-layer-stack-badge="true" className="inline-flex rounded-md bg-accent/10 px-2 py-0.5 text-xs font-bold text-accent">
                            {bt("콘티 + 선화 + 밑색 + 말풍선 레이어 기본 포함", "Includes storyboard + line + flat color + balloon layers")}
                          </span>
                        </div>
                      ) : null}
                      <div className="mt-4 space-y-2">
                        <Link
                          href={studioTemplateStartHref(template.id)}
                          onClick={() => prepareTemplateHandoff(template.id)}
                          style={{ minHeight: "44px" }}
                          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-accent px-3 text-xs font-bold text-on-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2"
                        >
                          {bt("이 템플릿으로 시작", "Start with this template")}
                          <ArrowRight size={15} aria-hidden="true" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setSelectedId(template.id)}
                          style={{ minHeight: "44px" }}
                          className="min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-xs font-bold text-fg-2 transition-colors hover:border-accent/40 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:ring-2 focus-visible:ring-accent/70"
                        >
                          {bt("구성 보기", "View structure")}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-3xl border border-dashed border-line bg-card p-10 text-center">
                <LayoutTemplate size={28} className="mx-auto text-fg-3" aria-hidden="true" />
                <h2 className="mt-3 text-lg font-bold text-fg">{bt("조건에 맞는 템플릿이 없어요", "No matching templates")}</h2>
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setCategory("all");
                    setSpecPreset("all");
                    setFavoritesOnly(false);
                    syncTemplateUrl({ q: "", cat: "all", spec: "all", fav: false });
                  }}
                  style={{ minHeight: "44px" }}
                  className="mt-4 min-h-11 rounded-xl bg-accent px-4 text-sm font-bold text-on-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {bt("전체 템플릿 보기", "Show all templates")}
                </button>
              </div>
            )}
          </section>

          {selected ? (
            <TemplatePreview
              locale={language}
              template={selected}
              favorite={favoriteIds.includes(selected.id)}
              onToggleFavorite={() => toggleFavorite(selected.id)}
            />
          ) : null}
        </div>

        <details
          data-testid="studio-templates-design-workbench-disclosure"
          open={designWorkbenchOpen}
          onToggle={(event) => setDesignWorkbenchOpen(event.currentTarget.open)}
          className="group mt-8 rounded-3xl border border-line bg-card p-4 shadow-sm"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <span>{bt("표지·배너 대량 제작 워크벤치 열기", "Open cover & banner batch workbench")}</span>
            <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          {designWorkbenchOpen ? (
            <div className="mt-4 border-t border-line pt-4">
              <Suspense
                fallback={
                  <span role="status" className="block text-xs text-fg-2">
                    {bt("디자인 워크벤치를 불러오는 중이에요…", "Loading design workbench…")}
                  </span>
                }
              >
                <LazyStudioDesignPlatformWorkbench />
              </Suspense>
            </div>
          ) : null}
        </details>
      </Container>
    </div>
  );
}
