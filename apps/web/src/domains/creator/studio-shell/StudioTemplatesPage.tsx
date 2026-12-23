import { ArrowLeft, Download, FilePlus2, Heart, Layers, Link2, Search, X } from "lucide-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import {
  STUDIO_TEMPLATE_CATEGORIES,
  readStudioTemplateFavorites,
  searchStudioTemplates,
  writeStudioTemplateFavorites,
  type StudioTemplateCatalogItem,
  type StudioTemplateCategory,
} from "../project/template-catalog";
import { TEMPLATE_CATEGORY_LABELS, TEMPLATE_SPEC_LABELS } from "./studio-template-labels";
import {
  buildStudioTemplatesCsv,
  downloadStudioTemplatesCsv,
  parseTemplateCategoryParam,
  parseTemplateSpecPresetParam,
  type TemplateSpecPreset,
} from "./studio-templates-csv";
import { StudioTemplatesHeroShowcase } from "./StudioTemplatesHeroShowcase";
import { StudioTemplateSheetBody } from "./StudioTemplateSheetBody";
import { StudioTemplateVisualPreview } from "./StudioTemplateVisualPreview";
import { WorkbenchSheet } from "./WorkbenchSheet";
import "./studio-illustrated-project-surfaces.css";

const LazyStudioDesignPlatformWorkbench = lazyRetry(
  () =>
    import("../design-platform/StudioDesignPlatformWorkbench").then((mod) => ({
      default: mod.StudioDesignPlatformWorkbench,
    })),
  "StudioDesignPlatformWorkbench",
);

const FIRST_TILES = 8;
const SPEC_ORDER: readonly TemplateSpecPreset[] = ["all", "beginner", "webtoon-scroll", "shortform-square", "print-page"];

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
  const [copyNotice, setCopyNotice] = useState("");
  const [favoriteIds, setFavoriteIds] = useState<readonly string[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [searching, setSearching] = useState(() => (searchParams.get("q") ?? "") !== "");
  const [expanded, setExpanded] = useState(false);
  const searchField = useRef<HTMLInputElement>(null);
  const workbench = useRef<HTMLDivElement>(null);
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
    setCopyNotice("");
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
    () => templates.find((template) => template.id === selectedId),
    [selectedId, templates],
  );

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
    setCopyNotice(ok ? bt("필터 링크를 복사했어요.", "Copied the filter link.") : bt("링크를 복사하지 못했어요.", "Couldn't copy the link."));
  };

  const handleExportTemplatesCsv = () => {
    const csv = buildStudioTemplatesCsv(templates, favoriteIds);
    downloadStudioTemplatesCsv("toonstudio-templates-catalog.csv", csv);
  };

  const showAll = () => {
    setQuery("");
    setCategory("all");
    setSpecPreset("all");
    setFavoritesOnly(false);
    setSearching(false);
    syncTemplateUrl({ q: "", cat: "all", spec: "all", fav: false });
  };
  const toggleFavoritesOnly = () => {
    setFavoritesOnly(!favoritesOnly);
    syncTemplateUrl({ fav: !favoritesOnly });
  };
  const closeSheet = useCallback(() => setSelectedId(""), []);
  const shown = expanded ? templates : templates.slice(0, FIRST_TILES);

  return (
    <div data-studio-illustrated-surface="templates" className="min-h-[70dvh] bg-canvas">
      <Container size="wide" className="py-4 sm:py-6">
        <SceneHead
          scene="patterntable"
          size="strip"
          title={bt("템플릿", "Templates")}
          titleId="studio-templates-title"
          action={{ label: bt("빈 캔버스로 시작", "Start blank"), icon: FilePlus2, to: "/studio/new?lane=blank" }}
          more={[
            { id: "search", label: bt("템플릿 찾기", "Find a template"), icon: Search, opensPanel: true, onSelect: () => { setSearching(true); requestAnimationFrame(() => searchField.current?.focus()); } },
            { id: "favorites", label: bt("즐겨찾기만", "Favorites only"), icon: Heart, active: favoritesOnly, onSelect: toggleFavoritesOnly },
            { id: "batch", label: bt("표지·배너 여러 장", "Batch covers & banners"), icon: Layers, opensPanel: true, onSelect: () => { setDesignWorkbenchOpen(true); workbench.current?.scrollIntoView?.({ block: "start" }); } },
            { id: "copy", label: bt("필터 링크 복사", "Copy filter link"), icon: Link2, onSelect: () => void handleCopyFilterLink() },
            { id: "csv", label: bt("템플릿 목록 CSV", "Export templates CSV"), icon: Download, onSelect: handleExportTemplatesCsv },
            { id: "back", label: bt("작품 시작하기로", "Back to start a work"), icon: ArrowLeft, to: "/create" },
          ]}
        />
        <StudioTemplatesHeroShowcase templateCount={templates.length} />
        <p role="status" className="m-0 text-sm text-fg-2 empty:hidden">{copyNotice}</p>

        <section aria-label={bt("템플릿 찾기", "Find templates")} className="mt-5 flex flex-wrap items-center gap-2">
          <MoreMenu
            label={bt("종류 고르기", "Choose a kind")}
            text={category === "all" ? bt("모든 종류", "Any kind") : bt(TEMPLATE_CATEGORY_LABELS[category].ko, TEMPLATE_CATEGORY_LABELS[category].en)}
            items={STUDIO_TEMPLATE_CATEGORIES.map((candidate) => ({
              id: candidate,
              label: bt(TEMPLATE_CATEGORY_LABELS[candidate].ko, TEMPLATE_CATEGORY_LABELS[candidate].en),
              active: candidate === category,
              onSelect: () => { setCategory(candidate); syncTemplateUrl({ cat: candidate }); },
            }))}
          />
          <MoreMenu
            label={bt("크기 고르기", "Choose a size")}
            text={bt(TEMPLATE_SPEC_LABELS[specPreset].ko, TEMPLATE_SPEC_LABELS[specPreset].en)}
            items={SPEC_ORDER.map((preset) => ({
              id: preset,
              label: bt(TEMPLATE_SPEC_LABELS[preset].ko, TEMPLATE_SPEC_LABELS[preset].en),
              active: preset === specPreset,
              onSelect: () => { setSpecPreset(preset); syncTemplateUrl({ spec: preset }); },
            }))}
          />
          {favoritesOnly ? (
            <button type="button" onClick={toggleFavoritesOnly}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-line-strong bg-raised px-3 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-accent">
              <Heart size={16} fill="currentColor" aria-hidden="true" />{bt("즐겨찾기", "Favorites")}<X size={16} aria-hidden="true" />
            </button>
          ) : null}
          {searching ? (
            <label className="flex min-w-0 basis-full items-center gap-2 rounded-xl border border-line-strong bg-canvas px-3 sm:basis-72">
              <Search size={18} aria-hidden="true" className="shrink-0 text-fg-3" />
              <span className="sr-only">{bt("템플릿 검색", "Search templates")}</span>
              <input
                ref={searchField}
                type="search"
                value={query}
                onChange={(event) => { setQuery(event.target.value); syncTemplateUrl({ q: event.target.value }); }}
                placeholder={bt("이름·장르", "Name or genre")}
                className="min-h-11 min-w-0 flex-1 border-0 bg-transparent text-base text-fg outline-none"
              />
            </label>
          ) : null}
        </section>

        <section aria-live="polite" className="mt-5 grid gap-5">
          {templates.length > 0 ? (
            <PictureGrid min="clamp(8.5rem, 15vw, 14rem)" label={bt(`템플릿 ${templates.length}개`, `${templates.length} templates`)}>
              {shown.map((template) => (
                <PictureTile
                  key={template.id}
                  ratio="square"
                  label={bt(template.titleKo, template.titleEn)}
                  art={<StudioTemplateVisualPreview template={template} locale={language} bare />}
                  {...(favoriteIds.includes(template.id) ? { note: <Heart size={16} fill="currentColor" role="img" aria-label={bt("즐겨찾기", "Favorite")} /> } : {})}
                  onSelect={() => setSelectedId(template.id)}
                />
              ))}
            </PictureGrid>
          ) : (
            <SceneEmpty scene="seek" text={bt("조건에 맞는 템플릿이 없어요", "No matching templates")}
              action={{ label: bt("전체 템플릿 보기", "Show all templates"), onSelect: showAll }} />
          )}
          {templates.length > shown.length ? (
            <button type="button" onClick={() => setExpanded(true)}
              className="fx-press mx-auto min-h-11 cursor-pointer rounded-lg border border-line-strong bg-transparent px-5 text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-accent">
              {bt(`${templates.length - shown.length}개 더`, `${templates.length - shown.length} more`)}
            </button>
          ) : null}
        </section>

        <WorkbenchSheet title={bt("템플릿 보기", "Template")} open={selected !== undefined} onClose={closeSheet}>
          {selected ? (
            <StudioTemplateSheetBody
              locale={language}
              template={selected}
              favorite={favoriteIds.includes(selected.id)}
              onToggleFavorite={() => toggleFavorite(selected.id)}
            />
          ) : null}
        </WorkbenchSheet>

        <div ref={workbench} data-testid="studio-templates-design-workbench-disclosure" className="mt-8 scroll-mt-24">
          <SiteDisclosure title={bt("표지·배너 여러 장 만들기", "Batch covers & banners")} icon={Layers}
            open={designWorkbenchOpen} onToggle={setDesignWorkbenchOpen}>
            {designWorkbenchOpen ? (
              <Suspense fallback={<span role="status" className="block text-sm text-fg-2">{bt("불러오는 중이에요…", "Loading…")}</span>}>
                <LazyStudioDesignPlatformWorkbench />
              </Suspense>
            ) : null}
          </SiteDisclosure>
        </div>
      </Container>
    </div>
  );
}
