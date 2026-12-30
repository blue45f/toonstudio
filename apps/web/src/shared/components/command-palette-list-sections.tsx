import { playSfx } from "@/shared/fx";
import { Command } from "cmdk";
import { BookOpen, ChevronDown, Clock, CornerDownLeft, ExternalLink, GraduationCap, RotateCcw, Search, Store, Tag, TriangleAlert, X } from "lucide-react";

import { CommandPaletteBeginnerQuickStart } from "./command-palette-competitor-ui";
import { TRENDING_TAG_EN } from "./command-palette-copy-en";
import { PALETTE_MODE_TABS, TRENDING_TAGS, type PALETTE_STUDIO_TOOLS, type palettePagesForLocale } from "./command-palette-data";
import type { PaletteMode } from "./command-palette-types";
import { MiniPoster } from "./rank-row";
import { PaletteToolIcon } from "./command-palette-tool-icon";
import { SiteToolIcon } from "./icons/SiteToolIcon";
import { RatingInline } from "./ui/stars";
import type { UnifiedSearchItem } from "./unified-search";

import { TYPE_EN } from "@/shared/lib/catalog-names-en";
import { ratingIsEstimated } from "@/shared/lib/estimate";
import { genreTextColor } from "@/shared/lib/genre-color";
import { TYPE_LABEL } from "@/shared/lib/taxonomy";
import type { Title } from "@/shared/lib/types";
import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const MODE_LABELS_EN: Record<PaletteMode, string> = {
  all: "All", titles: "Titles", commands: "Commands", studio: "Studio", pages: "Pages", shortcuts: "Shortcuts",
};

const COMPACT_TABS: Partial<Record<PaletteMode, readonly [string, string]>> = {
  commands: ["명령", "Actions"],
  studio: ["도구", "Tools"],
  shortcuts: ["단축키", "Keys"],
};

type PaletteStudioToolItem = (typeof PALETTE_STUDIO_TOOLS)[number];
type PalettePageItem = ReturnType<typeof palettePagesForLocale>[number];

export function CommandPaletteModeTabs({
  activeMode,
  onSelectTab,
  onTabKeyDown,
}: {
  readonly activeMode: PaletteMode;
  readonly onSelectTab: (tabId: PaletteMode) => void;
  readonly onTabKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>, tabId: PaletteMode) => void;
}) {
  const bi = useBilingual("command-palette");
  return (
    <div
      data-slot="tabs-list"
      data-variant="command"
      role="tablist"
      aria-label={bi("검색 범위", "Search scope")}
      className="command-palette-tabs flex shrink-0 items-center gap-1 overflow-x-auto overscroll-x-contain border-b border-line px-3 py-1.5 text-xs scrollbar-thin [word-break:keep-all] sm:px-4"
    >
      {PALETTE_MODE_TABS.map((tab) => {
        const isActive = activeMode === tab.id;
        const label = bi(tab.label, MODE_LABELS_EN[tab.id]);
        const compact = COMPACT_TABS[tab.id];
        const shortLabel = compact && bi(compact[0], compact[1]);
        return (
          <button
            key={tab.id}
            id={`command-palette-mode-${tab.id}`}
            data-slot="tabs-trigger"
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-controls="command-palette-results"
            tabIndex={isActive ? 0 : -1}
            onClick={() => onSelectTab(tab.id)}
            onKeyDown={(event) => onTabKeyDown(event, tab.id)}
            className={cn(
              "flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 font-medium break-keep transition-colors duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
              isActive
                ? "bg-accent-soft text-accent font-semibold"
                : "text-fg-2 hover:bg-raised hover:text-fg",
            )}
          >
            {shortLabel && shortLabel !== label ? (
              <>
                <span className="sm:hidden">{shortLabel}</span>
                <span className="hidden sm:inline">{label}</span>
              </>
            ) : <span>{label}</span>}
            {tab.prefix && <span className="hidden font-mono text-xs opacity-60 sm:inline">{tab.prefix}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function CommandPaletteSearchContext({
  effectiveQuery,
  isTagPrefix = false,
  searchError = false,
  onRetrySearch,
  onSearchEverywhere,
  showEmptyResult,
  notFoundText,
  activeMode,
  recentSearches,
  recentTitles,
  onRunStudioTool,
  onSelectQuery,
  onClearRecentSearches,
  onNavigate,
}: {
  readonly effectiveQuery: string;
  readonly isTagPrefix?: boolean;
  readonly searchError?: boolean;
  readonly onRetrySearch?: () => void;
  readonly onSearchEverywhere?: () => void;
  readonly showEmptyResult: boolean;
  readonly notFoundText: string;
  readonly activeMode: PaletteMode;
  readonly recentSearches: readonly string[];
  readonly recentTitles: readonly Title[];
  readonly onRunStudioTool: (toolId: string) => void;
  readonly onSelectQuery: (query: string) => void;
  readonly onClearRecentSearches: () => void;
  readonly onNavigate: (href: string, searchRecordQuery?: string) => void;
}) {
  const bi = useBilingual("command-palette");
  return (
    <>
      {searchError && effectiveQuery && (
        <div role="alert" className="command-palette-notice mx-1 my-2 rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-fg-2 break-keep">
          <div className="flex items-start gap-3">
            <TriangleAlert size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
            <div className="min-w-0">
              <p className="font-semibold text-fg">{bi("작품 검색 서버에 잠시 연결하지 못했어요.", "Title search is temporarily unavailable.")}</p>
              <p className="mt-1 leading-6 text-fg-2">{bi("명령어·도구·페이지 바로가기는 계속 이용할 수 있어요.", "Commands, tools and page shortcuts are still available.")}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {onRetrySearch ? (
              <button type="button" onClick={onRetrySearch}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent px-3 text-sm font-semibold text-on-accent hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                <RotateCcw size={15} aria-hidden="true" />
                {bi("다시 검색", "Retry search")}
              </button>
            ) : null}
            <button type="button"
              onClick={() => onNavigate(isTagPrefix ? `/explore?tags=${encodeURIComponent(effectiveQuery)}` : `/search?q=${encodeURIComponent(effectiveQuery)}`)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line-strong px-3 text-sm font-medium text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <span>{isTagPrefix ? bi("태그 탐색 열기", "Explore tags") : bi("통합 검색 결과 열기", "Open all search results")}</span>
              <ExternalLink size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {showEmptyResult && (
        <div className="command-palette-empty px-4 py-10 text-center text-sm text-fg-2 break-keep">
          <Search size={24} className="mx-auto mb-3 text-fg-3" aria-hidden="true" />
          <p className="font-medium text-fg [overflow-wrap:anywhere]">{notFoundText}</p>
          <p className="mt-2 leading-6">
            {bi("더 짧은 검색어나 익숙한 기능 이름으로 찾아보세요.", "Try a shorter phrase or a familiar feature name.")}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {activeMode !== "all" && onSearchEverywhere ? (
              <button type="button" onClick={onSearchEverywhere}
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-accent px-3 text-sm font-semibold text-on-accent hover:bg-accent-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                {bi("전체 범위에서 찾기", "Search all categories")}
              </button>
            ) : null}
            <button type="button" onClick={() => onNavigate(`/search?q=${encodeURIComponent(effectiveQuery)}`)}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line-strong px-3 text-sm font-medium text-fg hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <span>{bi("통합 검색 결과 열기", "Open all search results")}</span>
              <ExternalLink size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {!effectiveQuery && activeMode === "titles" && recentTitles.length === 0 && (
        <div className="command-palette-empty px-5 py-10 text-center text-sm text-fg-2 break-keep">
          <BookOpen size={24} className="mx-auto mb-3 text-fg-3" aria-hidden="true" />
          <p className="font-semibold text-fg">{bi("다음 이야기를 찾아보세요", "Find your next story")}</p>
          <p className="mt-2 leading-6">{bi("작품 제목이나 작가 이름을 입력해 주세요. #으로 장르와 태그도 찾을 수 있어요.", "Enter a title or creator name. Start with # to explore genres and tags.")}</p>
        </div>
      )}

      {!effectiveQuery && activeMode === "all" && !isTagPrefix && (
        <details
          data-command-palette-more-discovery=""
          className="group mx-3 my-1.5 rounded-xl border border-line bg-card/45 [word-break:keep-all]"
        >
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
            <span className="min-w-0 truncate">
              {bi("더 찾아보기 · 다른 앱 용어 · 인기 태그", "Explore more · Other app terms · Popular tags")}
            </span>
            <ChevronDown
              size={14}
              aria-hidden="true"
              className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <div className="border-t border-line/70 pt-1">
            <CommandPaletteBeginnerQuickStart onRunTool={onRunStudioTool} />
            <div className="px-3 py-2">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-fg-3">
                <Tag size={12} className="text-accent" aria-hidden="true" />
                <span>{bi("인기 탐색 태그", "Popular tags")}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {TRENDING_TAGS.map((item) => (
                  <button
                    key={item.tag}
                    type="button"
                    onClick={() => {
                      playSfx("tick");
                      onSelectQuery(item.tag);
                    }}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-line bg-card px-3 py-1.5 text-xs text-fg-2 [word-break:keep-all] transition-[border-color,color,transform] duration-150 hover:border-accent hover:text-accent active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
                  >
                    {bi(item.label, TRENDING_TAG_EN[item.tag] ?? item.label)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </details>
      )}

      {!effectiveQuery && recentSearches.length > 0 && (activeMode === "all" || activeMode === "titles") ? (
        <div className="flex justify-end px-3 py-1">
          <button type="button" onClick={() => { onClearRecentSearches(); playSfx("tick"); }}
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2 text-xs text-fg-3 [word-break:keep-all] hover:text-bad focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            {bi("최근 검색 기록 전체 삭제", "Clear recent searches")}
          </button>
        </div>
      ) : null}
    </>
  );
}

/** 결과 목록에는 방향키와 Enter로 실행하는 단일 동작만 둔다. */
export function CommandPaletteLeadSections({
  effectiveQuery, isTagPrefix = false, activeMode, recentSearches, recentTitles,
  onSelectQuery, onRemoveRecentSearch, onNavigate,
}: {
  readonly effectiveQuery: string;
  readonly isTagPrefix?: boolean;
  readonly activeMode: PaletteMode;
  readonly recentSearches: readonly string[];
  readonly recentTitles: readonly Title[];
  readonly onSelectQuery: (query: string) => void;
  readonly onRemoveRecentSearch: (query: string) => void;
  readonly onNavigate: (href: string, searchRecordQuery?: string) => void;
}) {
  const bi = useBilingual("command-palette");
  const normalizedTagQuery = effectiveQuery.toLowerCase();
  const matchedTags = isTagPrefix
    ? TRENDING_TAGS.filter((item) =>
        !normalizedTagQuery || item.tag.toLowerCase().includes(normalizedTagQuery) || item.label.toLowerCase().includes(normalizedTagQuery)
        || TRENDING_TAG_EN[item.tag]?.toLowerCase().includes(normalizedTagQuery),
      )
    : [];
  return (
    <>
      {isTagPrefix && (
        <Command.Group
          forceMount
          heading={<div className="px-2 py-1 text-xs font-medium text-fg-3">{bi("태그로 작품 찾기", "Find titles by tag")}</div>}
        >
          {effectiveQuery && (
            <Command.Item
              forceMount
              value={`tag-direct-${effectiveQuery}`}
              onSelect={() => onNavigate(`/explore?tags=${encodeURIComponent(effectiveQuery)}`, `#${effectiveQuery}`)}
              className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-accent transition-colors data-[selected=true]:bg-accent-soft"
            >
              <Tag size={14} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 flex-1 truncate break-keep">{formatI18nTemplate(bi("#{query} 태그로 작품 탐색", "Explore titles tagged #{query}"), { query: effectiveQuery })}</span>
              <ExternalLink size={12} aria-hidden="true" className="shrink-0" />
            </Command.Item>
          )}
          {matchedTags.map((item) => (
            <Command.Item
              forceMount
              key={`tag-item-${item.tag}`}
              value={`tag-item-${item.tag}`}
              onSelect={() => onNavigate(`/explore?tags=${encodeURIComponent(item.tag)}`, item.tag)}
              className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-fg transition-colors data-[selected=true]:bg-raised"
            >
              <Tag size={13} aria-hidden="true" className="shrink-0 text-accent" />
              <span className="min-w-0 flex-1 truncate font-medium break-keep">{bi(item.label, TRENDING_TAG_EN[item.tag] ?? item.label)}</span>
              <span className="text-fg-3">{bi("조건 탐색", "Explore")}</span>
            </Command.Item>
          ))}
          <Command.Item
            forceMount
            value="__all-tags-directory"
            onSelect={() => onNavigate(effectiveQuery ? `/tags?q=${encodeURIComponent(effectiveQuery)}` : "/tags")}
            className="flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-fg-2 transition-colors data-[selected=true]:bg-raised"
          >
            <span>{bi("전체 태그 보기", "Browse all tags")}</span>
            <ExternalLink size={12} aria-hidden="true" />
          </Command.Item>
        </Command.Group>
      )}

      {!effectiveQuery && recentSearches.length > 0 && (activeMode === "all" || activeMode === "titles") && (
        <Command.Group
          forceMount
          heading={<div className="px-2 py-1 text-xs font-medium text-fg-3">{bi("최근 검색어", "Recent searches")}</div>}
        >
          {recentSearches.slice(0, 5).map((searchQuery) => (
            <div key={`search-${searchQuery}`} className="flex items-center gap-1">
              <Command.Item
                forceMount
                value={`recent-query-${searchQuery}`}
                onSelect={() => {
                  onSelectQuery(searchQuery);
                  playSfx("tick");
                }}
                className="group flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 text-xs transition-colors data-[selected=true]:bg-raised"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Clock size={13} className="shrink-0 text-fg-3" aria-hidden="true" />
                  <span className="min-w-0 truncate text-fg">{searchQuery}</span>
                </div>
              </Command.Item>
              <Command.Item
                forceMount
                value={`remove-recent-query-${searchQuery}`}
                aria-label={bi(`${searchQuery} 검색어 삭제`, `Remove recent search ${searchQuery}`)}
                onSelect={() => {
                  onRemoveRecentSearch(searchQuery);
                  playSfx("tick");
                }}
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg text-fg-3 transition-colors hover:text-bad data-[selected=true]:bg-raised data-[selected=true]:text-bad"
                title={bi("검색어 삭제", "Remove search")}
              >
                <X size={13} aria-hidden="true" />
              </Command.Item>
            </div>
          ))}
        </Command.Group>
      )}

      {!effectiveQuery && recentTitles.length > 0 && (activeMode === "all" || activeMode === "titles") && (
        <Command.Group forceMount heading={<div className="px-2 py-1 text-xs font-medium text-fg-3">{bi("최근 본 작품", "Recently viewed")}</div>}>
          {recentTitles.map((item) => (
            <Command.Item
              forceMount
              key={`recent-${item.id}`}
              value={`title-${item.id}`}
              onSelect={() => onNavigate(`/title/${item.slug}`, item.title)}
              className="group flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 transition-colors data-[selected=true]:bg-raised"
            >
              <MiniPoster title={item} className="w-8 shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-fg">{item.title}</span>
                <span className="flex items-center gap-1.5 text-xs text-fg-3">
                  <span style={{ color: genreTextColor(item.genres[0] ?? "", 0.8) }}>{bi(TYPE_LABEL[item.type], TYPE_EN[item.type])}</span>
                  · {item.author}
                </span>
              </div>
              <RatingInline value={item.stats.ratingAvg} estimated={ratingIsEstimated(item)} size="xs" />
              <CornerDownLeft size={13} className="text-fg-3 opacity-0 group-data-[selected=true]:opacity-100" />
            </Command.Item>
          ))}
        </Command.Group>
      )}
    </>
  );
}

export function CommandPaletteFooter() {
  const bi = useBilingual("command-palette");
  return (
    <div className="command-palette-footer flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-panel/80 px-3 py-2 text-xs text-fg-2 [word-break:keep-all] sm:px-4">
      <div className="flex items-center gap-3">
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">←→</kbd>
          <span>{bi("분류 전환", "Categories")}</span>
        </span>
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">&gt;</kbd>
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">/</kbd>
          <span>{bi("접두사 필터", "Quick filters")}</span>
        </span>
      </div>
      <div className="hidden items-center gap-3 sm:flex">
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">↑↓</kbd>
          <span>{bi("이동", "Navigate")}</span>
        </span>
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">↵</kbd>
          <span>{bi("실행", "Run")}</span>
        </span>
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">Esc</kbd>
          <span>{bi("닫기", "Close")}</span>
        </span>
      </div>
    </div>
  );
}

export function CommandPaletteTailSections({
  activeMode,
  effectiveQuery,
  visibleShortcutItems,
  results,
  unifiedCourseItems,
  unifiedHelpItems,
  unifiedAssetItems,
  unifiedAssetsMoreHref,
  visiblePages,
  onExecuteStudioTool,
  onNavigate,
}: {
  readonly activeMode: string;
  readonly effectiveQuery: string;
  readonly visibleShortcutItems: readonly PaletteStudioToolItem[];
  readonly results: readonly Title[];
  readonly unifiedCourseItems: readonly UnifiedSearchItem[];
  readonly unifiedHelpItems: readonly UnifiedSearchItem[];
  readonly unifiedAssetItems: readonly UnifiedSearchItem[];
  readonly unifiedAssetsMoreHref?: string;
  readonly visiblePages: readonly PalettePageItem[];
  readonly onExecuteStudioTool: (toolId: string) => void;
  readonly onNavigate: (href: string, searchRecordQuery?: string) => void;
}) {
  const bi = useBilingual("command-palette");
  return (
    <>
      {activeMode === "shortcuts" && visibleShortcutItems.length > 0 && (
        <Command.Group
          forceMount
          heading={
            <div className="px-2 py-1 text-xs font-medium text-fg-3 tabular-nums">
              {bi("스튜디오 캔버스 단축키", "Studio canvas shortcuts")} ({visibleShortcutItems.length})
            </div>
          }
        >
          {visibleShortcutItems.map((tool) => (
            <Command.Item
              forceMount
              key={`shortcut-${tool.id}`}
              value={tool.id}
              onSelect={() => onExecuteStudioTool(tool.id)}
              className="group flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-fg transition-colors data-[selected=true]:bg-raised"
            >
              <PaletteToolIcon tool={tool} />
              <div className="min-w-0 flex-1">
                <span className="font-medium text-fg break-keep">{tool.name}</span>
                <p className="truncate text-xs text-fg-3">{tool.tip}</p>
              </div>
              <kbd className="shrink-0 rounded border border-line bg-card px-1.5 py-0.5 font-mono text-xs font-semibold text-accent">
                {tool.shortcutKey}
              </kbd>
              <CornerDownLeft size={13} className="text-fg-3 opacity-0 group-data-[selected=true]:opacity-100" />
            </Command.Item>
          ))}
        </Command.Group>
      )}

      {results.length > 0 && (
        <Command.Group
          forceMount
          heading={
            <div className="px-2 py-1 text-xs font-medium text-fg-3 tabular-nums">
              {bi("작품 검색 결과", "Titles")} ({results.length})
            </div>
          }
        >
          {results.map((item) => (
            <Command.Item
              forceMount
              key={`search-res-${item.id}`}
              value={`title-${item.id}`}
              onSelect={() => onNavigate(`/title/${item.slug}`, item.title)}
              className="group flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 transition-colors data-[selected=true]:bg-raised"
            >
              <MiniPoster title={item} className="w-8 shrink-0" />
              <div className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-fg">{item.title}</span>
                <span className="flex items-center gap-1.5 text-xs text-fg-3">
                  <span style={{ color: genreTextColor(item.genres[0] ?? "", 0.8) }}>{bi(TYPE_LABEL[item.type], TYPE_EN[item.type])}</span>
                  · {item.author}
                </span>
              </div>
              <RatingInline value={item.stats.ratingAvg} estimated={ratingIsEstimated(item)} size="xs" />
              <CornerDownLeft size={13} className="text-fg-3 opacity-0 group-data-[selected=true]:opacity-100" />
            </Command.Item>
          ))}

          <Command.Item
            forceMount
            value="__all-search"
            onSelect={() => onNavigate(`/search?q=${encodeURIComponent(effectiveQuery)}`, effectiveQuery)}
            className="mt-1 flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-accent transition-colors data-[selected=true]:bg-accent-soft"
          >
            <span>{formatI18nTemplate(bi("'{query}' 전체 검색 페이지 열기", "Open full search for '{query}'"), { query: effectiveQuery })}</span>
            <ExternalLink size={12} />
          </Command.Item>
        </Command.Group>
      )}

      {(
        [
          { items: unifiedCourseItems, title: bi("강좌", "Courses"), prefix: "course", Icon: GraduationCap, iconId: "learn" },
          { items: unifiedHelpItems, title: bi("도움말·매뉴얼", "Help and manual"), prefix: "helpdoc", Icon: BookOpen, iconId: "help" },
          { items: unifiedAssetItems, title: bi("소재", "Assets"), prefix: "asset", Icon: Store, iconId: "market" },
        ] as const
      ).map(({ items, title, prefix, Icon, iconId }) =>
        items.length > 0 ? (
          <Command.Group
            key={prefix}
            forceMount
            heading={
              <div className="px-2 py-1 text-xs font-medium text-fg-3 tabular-nums">
                {title} ({items.length})
              </div>
            }
          >
            {items.map((item) => (
              <Command.Item
                forceMount
                key={`${prefix}-${item.id}`}
                value={`${prefix}-${item.id}`}
                onSelect={() => onNavigate(item.href, effectiveQuery)}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-fg transition-colors data-[selected=true]:bg-raised"
              >
                <SiteToolIcon id={iconId} href={item.href} fallbackIcon={Icon} size={15} strokeWidth={1.7} badge scale="sm" />
                <div className="min-w-0 flex-1">
                  <span className="font-medium text-fg">{item.title}</span>
                  {item.description ? <span className="ml-2 text-xs text-fg-3">{item.description}</span> : null}
                </div>
              </Command.Item>
            ))}
          </Command.Group>
        ) : null,
      )}

      {unifiedAssetsMoreHref && effectiveQuery && (
        <Command.Group forceMount heading={<div className="px-2 py-1 text-xs font-medium text-fg-3">{bi("소재", "Assets")}</div>}>
          <Command.Item
            forceMount
            value="__assets-search"
            onSelect={() => onNavigate(unifiedAssetsMoreHref, effectiveQuery)}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-semibold text-accent transition-colors data-[selected=true]:bg-accent-soft"
          >
            <SiteToolIcon id="market" fallbackIcon={Store} size={15} strokeWidth={1.7} badge scale="sm" />
            <span>{formatI18nTemplate(bi("소재 마켓에서 '{query}' 찾기", "Find '{query}' in the asset market"), { query: effectiveQuery })}</span>
            <ExternalLink size={12} className="ml-auto" />
          </Command.Item>
        </Command.Group>
      )}

      {visiblePages.length > 0 && (
        <Command.Group
          forceMount
          heading={<div className="px-2 py-1 text-xs font-medium text-fg-3">{bi("페이지 바로가기", "Pages")}</div>}
        >
          {visiblePages.map((page) => {
            const Icon = page.icon;
            return (
              <Command.Item
                forceMount
                key={page.id}
                value={page.id}
                onSelect={() => onNavigate(page.href)}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-fg transition-colors data-[selected=true]:bg-raised"
              >
                <SiteToolIcon id={page.id} href={page.href} fallbackIcon={Icon} size={15} strokeWidth={1.7} badge scale="sm" />
                <div className="min-w-0 flex-1">
                  <span className="font-medium text-fg">{page.title}</span>
                  <span className="ml-2 text-xs text-fg-3">
                    {page.trail ? <span className="font-medium text-fg-2">{page.trail} › </span> : null}
                    {page.subtitle}
                  </span>
                </div>
              </Command.Item>
            );
          })}
        </Command.Group>
      )}
    </>
  );
}
