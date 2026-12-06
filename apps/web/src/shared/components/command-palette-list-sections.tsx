import { playSfx } from "@toonstudio/core/fx";
import { Command } from "cmdk";
import { BookOpen, Clock, CornerDownLeft, ExternalLink, GraduationCap, Store, Tag, X } from "lucide-react";

import { CommandPaletteBeginnerQuickStart } from "./command-palette-competitor-ui";
import { PALETTE_MODE_TABS, TRENDING_TAGS, type PALETTE_COMMANDS, type PALETTE_STUDIO_TOOLS, type palettePagesForLocale } from "./command-palette-data";
import type { PaletteMode } from "./command-palette-types";
import { MiniPoster } from "./rank-row";
import { RatingInline } from "./ui/stars";
import type { UnifiedSearchItem } from "./unified-search";

import { statsAreEstimated } from "@/shared/lib/estimate";
import { genreTextColor } from "@/shared/lib/genre-color";
import { TYPE_LABEL } from "@/shared/lib/taxonomy";
import type { Title } from "@/shared/lib/types";
import { cn } from "@/shared/lib/utils";

type PaletteCommandItem = (typeof PALETTE_COMMANDS)[number];
type PaletteStudioToolItem = (typeof PALETTE_STUDIO_TOOLS)[number];
type PalettePageItem = ReturnType<typeof palettePagesForLocale>[number];

export type PaletteShortcutEntry =
  | {
      readonly kind: "command";
      readonly kindLabel: string;
      readonly id: string;
      readonly title: string;
      readonly subtitle: string;
      readonly icon: PaletteCommandItem["icon"];
      readonly keys: readonly string[];
      readonly score: number;
      readonly item: PaletteCommandItem;
    }
  | {
      readonly kind: "studio-tool";
      readonly kindLabel: string;
      readonly id: string;
      readonly title: string;
      readonly subtitle: string;
      readonly icon: PaletteStudioToolItem["icon"];
      readonly keys: readonly string[];
      readonly score: number;
      readonly item: PaletteStudioToolItem;
    }
  | {
      readonly kind: "page";
      readonly kindLabel: string;
      readonly id: string;
      readonly title: string;
      readonly subtitle: string;
      readonly icon: PalettePageItem["icon"];
      readonly keys: readonly string[];
      readonly score: number;
      readonly item: PalettePageItem;
    };

export function CommandPaletteModeTabs({
  activeMode,
  onSelectTab,
  onTabKeyDown,
}: {
  readonly activeMode: PaletteMode;
  readonly onSelectTab: (tabId: PaletteMode) => void;
  readonly onTabKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>, tabId: PaletteMode) => void;
}) {
  return (
    <div
      data-slot="tabs-list"
      data-variant="command"
      role="tablist"
      aria-label="검색 범위"
      className="flex items-center gap-1.5 overflow-x-auto border-b border-line/70 bg-card/40 px-4 py-2 text-xs scrollbar-none"
    >
      {PALETTE_MODE_TABS.map((tab) => {
        const isActive = activeMode === tab.id;
        return (
          <button
            key={tab.id}
            id={`command-palette-mode-${tab.id}`}
            data-slot="tabs-trigger"
            type="button"
            role="tab"
            aria-selected={isActive}
            tabIndex={isActive ? 0 : -1}
            onClick={() => onSelectTab(tab.id)}
            onKeyDown={(event) => onTabKeyDown(event, tab.id)}
            className={cn(
              "flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 font-medium break-keep transition-[background-color,color,box-shadow,transform] duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              isActive
                ? "bg-raised text-accent shadow-sm ring-1 ring-accent/30 font-semibold"
                : "text-fg-3 hover:bg-card hover:text-fg",
            )}
          >
            <span>{tab.label}</span>
            {tab.prefix && <span className="font-mono text-xs opacity-60">{tab.prefix}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function CommandPaletteLeadSections({
  effectiveQuery,
  isTagPrefix = false,
  searchError = false,
  showEmptyResult,
  notFoundText,
  activeMode,
  recentSearches,
  recentTitles,
  onRunStudioTool,
  onSelectQuery,
  onClearRecentSearches,
  onRemoveRecentSearch,
  onNavigate,
}: {
  readonly effectiveQuery: string;
  readonly isTagPrefix?: boolean;
  readonly searchError?: boolean;
  readonly showEmptyResult: boolean;
  readonly notFoundText: string;
  readonly activeMode: PaletteMode;
  readonly recentSearches: readonly string[];
  readonly recentTitles: readonly Title[];
  readonly onRunStudioTool: (toolId: string) => void;
  readonly onSelectQuery: (query: string) => void;
  readonly onClearRecentSearches: () => void;
  readonly onRemoveRecentSearch: (query: string) => void;
  readonly onNavigate: (href: string, searchRecordQuery?: string) => void;
}) {
  const normalizedTagQuery = effectiveQuery.toLowerCase();
  const matchedTags = isTagPrefix
    ? TRENDING_TAGS.filter((item) =>
        !normalizedTagQuery || item.tag.toLowerCase().includes(normalizedTagQuery) || item.label.toLowerCase().includes(normalizedTagQuery),
      )
    : [];

  return (
    <>
      {searchError && effectiveQuery && (
        <div role="alert" className="mx-2 my-2 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-center text-xs text-fg-2 break-keep">
          <p className="font-semibold text-fg">작품 검색 서버에 잠시 연결하지 못했어요.</p>
          <p className="mt-1 text-fg-3">명령어·도구·페이지 바로가기는 계속 이용할 수 있어요.</p>
          <button
            type="button"
            onClick={() => onNavigate(isTagPrefix ? `/explore?tags=${encodeURIComponent(effectiveQuery)}` : `/search?q=${encodeURIComponent(effectiveQuery)}`)}
            className="mt-2.5 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent hover:text-on-accent"
          >
            <span>{isTagPrefix ? `'#${effectiveQuery}' 태그 탐색 열기` : "통합 검색 결과 열기"}</span>
            <ExternalLink size={12} aria-hidden="true" />
          </button>
        </div>
      )}

      {isTagPrefix && (
        <Command.Group
          forceMount
          heading={<div className="px-2 py-1 text-xs font-medium text-fg-3">태그로 작품 찾기</div>}
        >
          {effectiveQuery && (
            <Command.Item
              forceMount
              value={`tag-direct-${effectiveQuery}`}
              onSelect={() => onNavigate(`/explore?tags=${encodeURIComponent(effectiveQuery)}`, `#${effectiveQuery}`)}
              className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-accent transition-colors data-[selected=true]:bg-accent-soft"
            >
              <Tag size={14} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 flex-1 truncate break-keep">#{effectiveQuery} 태그로 작품 탐색</span>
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
              <span className="min-w-0 flex-1 truncate font-medium break-keep">{item.label}</span>
              <span className="text-fg-3">조건 탐색</span>
            </Command.Item>
          ))}
          <Command.Item
            forceMount
            value="__all-tags-directory"
            onSelect={() => onNavigate(effectiveQuery ? `/tags?q=${encodeURIComponent(effectiveQuery)}` : "/tags")}
            className="flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-fg-2 transition-colors data-[selected=true]:bg-raised"
          >
            <span>전체 태그 디렉터리 열기</span>
            <ExternalLink size={12} aria-hidden="true" />
          </Command.Item>
        </Command.Group>
      )}

      {showEmptyResult && (
        <div className="px-4 py-12 text-center text-sm text-fg-3 break-keep">
          <p>{notFoundText}</p>
          <p className="mt-1 text-xs text-fg-3">
            다른 키워드나 접두사(<code>&gt;</code> 명령어, <code>/</code> 도구, <code>#</code> 태그)를 시도해보세요.
          </p>
          <button
            type="button"
            onClick={() => onNavigate(`/search?q=${encodeURIComponent(effectiveQuery)}`)}
            className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent hover:bg-accent hover:text-on-accent"
          >
            <span>통합 검색 결과 열기</span>
            <ExternalLink size={12} aria-hidden="true" />
          </button>
        </div>
      )}

      {!effectiveQuery && activeMode === "all" && !isTagPrefix && (
        <>
          <CommandPaletteBeginnerQuickStart onRunTool={onRunStudioTool} />
          <div className="px-3 py-2">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-fg-3">
              <Tag size={12} className="text-accent" aria-hidden="true" />
              <span>인기 탐색 태그</span>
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
                  className="inline-flex min-h-11 items-center rounded-md border border-line bg-card px-3 py-1.5 text-xs text-fg-2 break-keep transition-[border-color,color,transform] duration-150 hover:border-accent hover:text-accent active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {!effectiveQuery && recentSearches.length > 0 && (activeMode === "all" || activeMode === "titles") && (
        <Command.Group
          forceMount
          heading={
            <div className="flex items-center justify-between px-2 py-1">
              <span className="text-xs font-medium text-fg-3">최근 검색어</span>
              <button
                type="button"
                onClick={() => {
                  onClearRecentSearches();
                  playSfx("tick");
                }}
                className="inline-flex min-h-11 items-center px-2 text-xs text-fg-3 hover:text-bad"
              >
                전체 삭제
              </button>
            </div>
          }
        >
          {recentSearches.slice(0, 5).map((searchQuery) => (
            <Command.Item
              forceMount
              key={`search-${searchQuery}`}
              value={`recent-query-${searchQuery}`}
              onSelect={() => {
                onSelectQuery(searchQuery);
                playSfx("tick");
              }}
              className="group flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-xs transition-colors data-[selected=true]:bg-raised"
            >
              <div className="flex items-center gap-2">
                <Clock size={13} className="text-fg-3" />
                <span className="text-fg">{searchQuery}</span>
              </div>
              <button
                type="button"
                aria-label={`${searchQuery} 검색어 삭제`}
                onClick={(e) => {
                  e.stopPropagation();
                  onRemoveRecentSearch(searchQuery);
                  playSfx("tick");
                }}
                className="grid size-11 shrink-0 place-items-center rounded-lg text-fg-3 opacity-100 transition-opacity hover:text-bad focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                title="검색어 삭제"
              >
                <X size={13} />
              </button>
            </Command.Item>
          ))}
        </Command.Group>
      )}

      {!effectiveQuery && recentTitles.length > 0 && (activeMode === "all" || activeMode === "titles") && (
        <Command.Group forceMount heading={<div className="px-2 py-1 text-xs font-medium text-fg-3">최근 본 작품</div>}>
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
                  <span style={{ color: genreTextColor(item.genres[0] ?? "", 0.8) }}>{TYPE_LABEL[item.type]}</span>
                  · {item.author}
                </span>
              </div>
              <RatingInline value={item.stats.ratingAvg} estimated={statsAreEstimated(item)} size="xs" />
              <CornerDownLeft size={13} className="text-fg-3 opacity-0 group-data-[selected=true]:opacity-100" />
            </Command.Item>
          ))}
        </Command.Group>
      )}
    </>
  );
}

export function CommandPaletteFooter() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-panel/80 px-4 py-2 text-xs text-fg-2">
      <div className="flex items-center gap-3">
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">←→</kbd>
          <span>분류 전환</span>
        </span>
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">&gt;</kbd>
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">/</kbd>
          <span>접두사 필터</span>
        </span>
      </div>
      <div className="hidden items-center gap-3 sm:flex">
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">↑↓</kbd>
          <span>이동</span>
        </span>
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">↵</kbd>
          <span>실행</span>
        </span>
        <span className="flex items-center gap-1">
          <kbd className="rounded border border-line bg-card px-1 py-0.5 font-mono text-xs text-fg-2">Esc</kbd>
          <span>닫기</span>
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
  onExecuteCommand,
  onExecuteStudioTool,
  onNavigate,
}: {
  readonly activeMode: string;
  readonly effectiveQuery: string;
  readonly visibleShortcutItems: readonly PaletteShortcutEntry[];
  readonly results: readonly Title[];
  readonly unifiedCourseItems: readonly UnifiedSearchItem[];
  readonly unifiedHelpItems: readonly UnifiedSearchItem[];
  readonly unifiedAssetItems: readonly UnifiedSearchItem[];
  readonly unifiedAssetsMoreHref?: string;
  readonly visiblePages: readonly PalettePageItem[];
  readonly onExecuteCommand: (cmdId: string) => void;
  readonly onExecuteStudioTool: (toolId: string) => void;
  readonly onNavigate: (href: string, searchRecordQuery?: string) => void;
}) {
  return (
    <>
      {activeMode === "shortcuts" && visibleShortcutItems.length > 0 && (
        <Command.Group
          forceMount
          heading={
            <div className="px-2 py-1 text-xs font-medium text-fg-3 tabular-nums">
              단축키 ({visibleShortcutItems.length})
            </div>
          }
        >
          {visibleShortcutItems.map((entry) => {
            const Icon = entry.icon;
            return (
              <Command.Item
                forceMount
                key={`shortcut-${entry.id}`}
                value={entry.id}
                onSelect={() => {
                  if (entry.kind === "command") onExecuteCommand(entry.item.id);
                  else if (entry.kind === "studio-tool") onExecuteStudioTool(entry.item.id);
                  else onNavigate(entry.item.href);
                }}
                className="group flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-fg transition-colors data-[selected=true]:bg-raised"
              >
                <div className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-line bg-card text-accent">
                  <Icon size={15} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-fg break-keep">{entry.title}</span>
                    <span className="rounded bg-panel px-1.5 py-0.5 text-xs text-fg-3">{entry.kindLabel}</span>
                  </div>
                  <p className="truncate text-xs text-fg-3">{entry.subtitle}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {entry.keys.map((k, idx) => (
                    <kbd
                      key={`${entry.id}-${idx}-${k}`}
                      className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-xs font-semibold text-accent"
                    >
                      {k}
                    </kbd>
                  ))}
                </div>
                <CornerDownLeft size={13} className="text-fg-3 opacity-0 group-data-[selected=true]:opacity-100" />
              </Command.Item>
            );
          })}
        </Command.Group>
      )}

      {results.length > 0 && (
        <Command.Group
          forceMount
          heading={
            <div className="px-2 py-1 text-xs font-medium text-fg-3 tabular-nums">
              작품 검색 결과 ({results.length})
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
                  <span style={{ color: genreTextColor(item.genres[0] ?? "", 0.8) }}>{TYPE_LABEL[item.type]}</span>
                  · {item.author}
                </span>
              </div>
              <RatingInline value={item.stats.ratingAvg} estimated={statsAreEstimated(item)} size="xs" />
              <CornerDownLeft size={13} className="text-fg-3 opacity-0 group-data-[selected=true]:opacity-100" />
            </Command.Item>
          ))}

          <Command.Item
            forceMount
            value="__all-search"
            onSelect={() => onNavigate(`/search?q=${encodeURIComponent(effectiveQuery)}`, effectiveQuery)}
            className="mt-1 flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold text-accent transition-colors data-[selected=true]:bg-accent-soft"
          >
            <span>'{effectiveQuery}' 전체 검색 페이지 열기</span>
            <ExternalLink size={12} />
          </Command.Item>
        </Command.Group>
      )}

      {(
        [
          { items: unifiedCourseItems, title: "강좌", prefix: "course", Icon: GraduationCap },
          { items: unifiedHelpItems, title: "도움말·매뉴얼", prefix: "helpdoc", Icon: BookOpen },
          { items: unifiedAssetItems, title: "소재", prefix: "asset", Icon: Store },
        ] as const
      ).map(({ items, title, prefix, Icon }) =>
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
                <Icon size={16} className="shrink-0 text-fg-3" />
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
        <Command.Group forceMount heading={<div className="px-2 py-1 text-xs font-medium text-fg-3">소재</div>}>
          <Command.Item
            forceMount
            value="__assets-search"
            onSelect={() => onNavigate(unifiedAssetsMoreHref, effectiveQuery)}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-semibold text-accent transition-colors data-[selected=true]:bg-accent-soft"
          >
            <Store size={16} className="shrink-0" />
            <span>소재 마켓에서 '{effectiveQuery}' 찾기</span>
            <ExternalLink size={12} className="ml-auto" />
          </Command.Item>
        </Command.Group>
      )}

      {visiblePages.length > 0 && (
        <Command.Group
          forceMount
          heading={<div className="px-2 py-1 text-xs font-medium text-fg-3">페이지 바로가기</div>}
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
                <Icon size={16} className="shrink-0 text-fg-3" />
                <div className="min-w-0 flex-1">
                  <span className="font-medium text-fg">{page.title}</span>
                  <span className="ml-2 text-xs text-fg-3">
                    {page.trail ? <span className="font-medium text-fg-2">{page.trail} › </span> : null}
                    {page.subtitle}
                  </span>
                </div>
                {page.shortcut && (
                  <div className="hidden items-center gap-1 sm:flex">
                    {page.shortcut.map((k) => (
                      <kbd
                        key={k}
                        className="rounded border border-line bg-card px-1.5 py-0.5 font-mono text-xs text-fg-3"
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                )}
              </Command.Item>
            );
          })}
        </Command.Group>
      )}
    </>
  );
}
