import {
  BookOpen,
  Box,
  Clapperboard,
  PenTool,
  PersonStanding,
  Search,
  Spline,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  STUDIO_EXPANDED_ECOSYSTEM_COMMANDS,
  type StudioExpandedEcosystemCommand,
} from "../shortcuts/studio-expanded-ecosystem-commands";
import {
  loadEcosystemModule,
  preloadEcosystemLoader,
  type StudioEcosystemLoadedModule,
} from "./studio-ecosystem-lazy-registry";
import {
  STUDIO_EXPANDED_TOOL_CATEGORIES,
  countExpandedToolsByCategory,
  filterExpandedTools,
  type StudioExpandedToolCardModel,
  type StudioExpandedToolCategoryId,
} from "./studio-expanded-tools-catalog";
import { studioQuickAccessKeyboardClaimed } from "./studio-quick-access-keyboard";

export interface StudioExpandedToolsDrawerProps {
  readonly open: boolean;
  readonly embeddedInModal?: boolean;
  readonly projectId?: string;
  readonly initialCategory?: StudioExpandedToolCategoryId | "all";
  readonly initialQuery?: string;
  readonly commands?: readonly StudioExpandedEcosystemCommand[];
  readonly onClose?: () => void;
  readonly onLaunchTool?: (
    command: StudioExpandedEcosystemCommand,
    loadedModule: StudioEcosystemLoadedModule,
  ) => void;
  readonly className?: string;
}

interface ActiveLaunchedTool {
  readonly card: StudioExpandedToolCardModel;
  readonly loadedModule: StudioEcosystemLoadedModule;
}

const LazyStudioExpandedToolRunnerHost = lazy(() =>
  import("./StudioExpandedToolRunnerHost").then((module) => ({
    default: module.StudioExpandedToolRunnerHost,
  })),
);

/** 분류마다 다른 선 글리프 하나(그림 파일 없음). 색은 글자색을 따른다. */
const CATEGORY_GLYPHS: Readonly<Record<StudioExpandedToolCategoryId, LucideIcon>> = {
  "2d-painting": PenTool,
  "vector-layout": Spline,
  "bg3d-dcc": Box,
  "character-3d": PersonStanding,
  "story-planning": BookOpen,
  "motion-production": Clapperboard,
};

function CategoryIcon({ categoryId }: { readonly categoryId: StudioExpandedToolCategoryId }) {
  const Glyph = CATEGORY_GLYPHS[categoryId];
  return <Glyph size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" data-studio-expanded-category-glyph={categoryId} />;
}

function revealCategoryTab(rail: HTMLDivElement, tab: HTMLButtonElement): void {
  const railBounds = rail.getBoundingClientRect();
  const tabBounds = tab.getBoundingClientRect();
  if (tabBounds.left < railBounds.left) rail.scrollLeft += tabBounds.left - railBounds.left;
  else if (tabBounds.right > railBounds.right) rail.scrollLeft += tabBounds.right - railBounds.right;
}

/**
 * Calm Chrome 3-Tier 점진 노출 규칙을 준수하는 지연 로드 전용 확장 전문 도구 서랍.
 *
 * - 기본 캔버스 시야를 가리지 않고 필요 시에만 열리는 서랍 표면으로 동작한다.
 * - 모든 도구 실행은 `loadEcosystemModule` 동적 `import()`만 호출해 초기 번들에 0바이트 영향을 준다.
 * - 의미 토큰, 44px 터치 타깃, 고른 분류 아래 2px 강조선, 키보드 탐색을 보장한다.
 */
export function StudioExpandedToolsDrawer({
  open,
  embeddedInModal = false,
  projectId,
  initialCategory = "2d-painting",
  initialQuery = "",
  commands = STUDIO_EXPANDED_ECOSYSTEM_COMMANDS,
  onClose,
  onLaunchTool,
  className,
}: StudioExpandedToolsDrawerProps) {
  const titleId = useId();
  const searchInputId = useId();
  const bt = useBilingual("StudioExpandedToolsDrawer");
  const [selectedCategory, setSelectedCategory] = useState<StudioExpandedToolCategoryId | "all">(
    initialCategory,
  );
  const [query, setQuery] = useState(initialQuery);
  const normalizedQuery = query.trim().toLowerCase();
  const activeCategory = normalizedQuery ? "all" : selectedCategory;
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [activeLaunched, setActiveLaunched] = useState<ActiveLaunchedTool | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>(() =>
    bt("분류를 고르거나 이름·단축키로 찾아요.", "Pick a category or search by name or shortcut."),
  );
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const tabListRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const gridScrollTop = useRef(0);
  const launchRequest = useRef<symbol | null>(null);
  const lastLaunchedCardIdRef = useRef<string | null>(null);
  const pendingFocusRestoreRef = useRef(false);
  const cardButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const handleReturnToList = useCallback(() => {
    pendingFocusRestoreRef.current = true;
    setActiveLaunched(null);
    setStatusMessage("도구 목록으로 돌아왔어요.");
  }, []);

  const handleEscape = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.key !== "Escape" || studioQuickAccessKeyboardClaimed(event)) return;
    if (activeLaunched) {
      event.preventDefault();
      event.stopPropagation();
      handleReturnToList();
      return;
    }
    onClose?.();
  });

  useEffect(() => {
    if (!open) {
      setActiveLaunched(null);
      setLoadingId(null);
      pendingFocusRestoreRef.current = false;
      return;
    }
    const handleGlobalKey = (event: globalThis.KeyboardEvent) => handleEscape(event);
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, [open]);

  useLayoutEffect(() => () => { launchRequest.current = null; }, [open]);
  useLayoutEffect(() => {
    if (open && embeddedInModal && mobileSearchOpen) searchInputRef.current?.focus();
  }, [open, embeddedInModal, mobileSearchOpen]);

  useLayoutEffect(() => {
    if (!open) return;
    if (activeLaunched !== null) {
      if (embeddedInModal) drawerRef.current?.focus({ preventScroll: true });
      return;
    }
    if (!pendingFocusRestoreRef.current) return;
    pendingFocusRestoreRef.current = false;
    if (gridRef.current) gridRef.current.scrollTop = gridScrollTop.current;
    const targetId = lastLaunchedCardIdRef.current;
    const card = targetId ? cardButtonRefs.current.get(targetId) : undefined;
    const search = embeddedInModal && !mobileSearchOpen ? null : searchInputRef.current;
    const target = card ?? search ?? tabListRef.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]');
    target?.focus({ preventScroll: true });
  }, [open, activeLaunched, embeddedInModal, mobileSearchOpen]);

  useLayoutEffect(() => {
    const rail = tabListRef.current;
    const activeTab = rail?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]');
    if (rail && activeTab) revealCategoryTab(rail, activeTab);
  }, [open, activeCategory, activeLaunched]);

  const categoryCounts = useMemo(() => countExpandedToolsByCategory(commands), [commands]);

  const filteredTools = useMemo(
    () =>
      filterExpandedTools({
        categoryId: activeCategory,
        query,
        commands,
      }),
    [commands, query, activeCategory],
  );

  const tabOrder: readonly (StudioExpandedToolCategoryId | "all")[] = useMemo(
    () => ["all", ...STUDIO_EXPANDED_TOOL_CATEGORIES.map((c) => c.id)],
    [],
  );

  const handleFilterChange = useCallback((category: StudioExpandedToolCategoryId | "all", nextQuery: string) => {
    const normalizedNext = nextQuery.trim().toLowerCase();
    const nextCategory = normalizedNext ? "all" : category;
    if (launchRequest.current !== null && (normalizedNext !== normalizedQuery || nextCategory !== activeCategory)) {
      launchRequest.current = null;
      setLoadingId(null);
      setStatusMessage(bt("도구 열기를 취소했어요. 목록에서 다시 선택할 수 있어요.", "Opening the tool was canceled. Select a tool from the list to open it."));
    }
    setSelectedCategory(category);
    setQuery(nextQuery);
  }, [activeCategory, bt, normalizedQuery]);

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      if (studioQuickAccessKeyboardClaimed(event.nativeEvent)) return;
      let nextIndex = -1;
      if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabOrder.length;
      else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabOrder.length) % tabOrder.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = tabOrder.length - 1;
      if (nextIndex < 0) return;

      event.preventDefault();
      const nextId = tabOrder[nextIndex];
      handleFilterChange(nextId, "");
      const rail = tabListRef.current;
      const nextTab = rail?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[nextIndex];
      if (rail && nextTab) {
        nextTab.focus({ preventScroll: true });
        if (nextId === activeCategory) revealCategoryTab(rail, nextTab);
      }
    },
    [activeCategory, handleFilterChange, tabOrder],
  );

  const handleLaunchCard = useCallback(
    async (card: StudioExpandedToolCardModel) => {
      const request = Symbol();
      launchRequest.current = request;
      lastLaunchedCardIdRef.current = card.command.id;
      gridScrollTop.current = gridRef.current?.scrollTop ?? 0;
      setLoadingId(card.command.id);
      setStatusMessage(`${card.command.koreanLabel} 모듈을 지연 불러오는 중이에요...`);
      try {
        const loaded = await loadEcosystemModule(card.command.panelLoaderId);
        if (request !== launchRequest.current) return;
        if (
          typeof loaded === "object" &&
          loaded !== null &&
          "kind" in loaded &&
          loaded.kind === "deferred"
        ) {
          setStatusMessage(
            card.command.unavailableReason ??
              `${card.command.koreanLabel} 기능은 준비 예정이에요.`,
          );
        } else {
          setStatusMessage(`${card.command.koreanLabel} 도구를 열었어요.`);
        }
        setActiveLaunched({ card, loadedModule: loaded });
        onLaunchTool?.(card.command, loaded);
      } catch (caught) {
        const detail = caught instanceof Error ? caught.message : "모듈 로드에 실패했어요.";
        if (request === launchRequest.current) setStatusMessage(`${card.command.koreanLabel} 불러오기 실패: ${detail}`);
      } finally {
        if (request === launchRequest.current) {
          launchRequest.current = null;
          setLoadingId(null);
        }
      }
    },
    [onLaunchTool],
  );

  if (!open) return null;
  const Container = embeddedInModal ? "div" : "aside";

  return (
    <Container
      ref={drawerRef}
      role={embeddedInModal ? undefined : "dialog"}
      aria-modal={embeddedInModal ? undefined : "false"}
      aria-labelledby={embeddedInModal ? undefined : titleId}
      tabIndex={embeddedInModal ? -1 : undefined}
      data-testid="studio-expanded-tools-drawer"
      data-studio-expanded-tools-tier="tier-3-lazy"
      data-active-tool-id={activeLaunched?.card.command.id ?? ""}
      className={cn(
        "flex h-full w-full max-w-2xl flex-col overflow-x-hidden border-l border-line bg-canvas text-fg shadow-[var(--elevation-2)] [word-break:keep-all]",
        className,
      )}
    >
      {activeLaunched ? (
        <>
          <h2 id={titleId} className="sr-only">
            확장 전문 도구 — {activeLaunched.card.command.koreanLabel}
          </h2>
          <Suspense
            fallback={(
              <div
                data-testid="expanded-tool-runner-loading"
                className="flex flex-1 items-center justify-center p-6 text-xs text-fg-2"
              >
                {activeLaunched.card.command.koreanLabel} 실행 화면을 불러오는 중이에요...
              </div>
            )}
          >
            <LazyStudioExpandedToolRunnerHost
              command={activeLaunched.card.command}
              card={activeLaunched.card}
              loadedModule={activeLaunched.loadedModule}
              projectId={projectId}
              onBack={handleReturnToList}
              onCloseDrawer={onClose}
            />
          </Suspense>
        </>
      ) : (
        <>
          {/* 상단 헤더 */}
          <header className="flex items-center justify-between gap-3 border-b border-line bg-panel px-4 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 id={titleId} className="text-sm font-semibold tracking-tight text-fg">
                  {bt("확장 전문 도구", "Expanded tools")}
                </h2>
                {!embeddedInModal && <span className="inline-flex items-center gap-1 text-xs font-medium text-fg-3">
                  <kbd className="font-mono text-xs">F1</kbd>
                  <span aria-hidden>·</span>
                  <kbd className="font-mono text-xs">⌘K</kbd>
                </span>}
              </div>
              {!embeddedInModal && <p className="mt-0.5 text-xs text-fg-2">
                {bt(`${commands.length}종 · 엔진 카드는 예시 실행`, `${commands.length} tools · engine cards run as samples`)}
              </p>}
            </div>

            {embeddedInModal && (
              <button type="button"
                aria-label={mobileSearchOpen ? bt("확장 도구 검색 닫기", "Close expanded tool search") : bt("확장 도구 검색", "Search expanded tools")}
                aria-controls={`${searchInputId}-region`}
                aria-expanded={mobileSearchOpen}
                onClick={() => {
                  if (mobileSearchOpen) handleFilterChange(selectedCategory, "");
                  setMobileSearchOpen(!mobileSearchOpen);
                }}
                className="grid size-11 shrink-0 place-items-center rounded-lg border border-line bg-card text-fg-2 focus-visible:ring-2 focus-visible:ring-accent">
                <Search className="size-4" aria-hidden />
              </button>
            )}
            <button
              type="button"
              data-testid="expanded-tools-close"
              onClick={onClose}
              aria-label={bt("확장 전문 도구 서랍 닫기", "Close expanded tools")}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-card text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </header>

          {/* 검색 입력 (한국어 · 단축키 · 경쟁 툴 별칭 통합 필터) */}
          <div id={`${searchInputId}-region`} hidden={embeddedInModal && !mobileSearchOpen} className="border-b border-line bg-panel px-4 py-2.5">
            <label htmlFor={searchInputId} className="sr-only">
              도구명, 단축키, 기존 툴 별칭 검색
            </label>
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 h-4 w-4 text-fg-2"
                aria-hidden
              />
              <input
                ref={searchInputRef}
                id={searchInputId}
                type="search"
                value={query}
                onChange={(event) => handleFilterChange(selectedCategory, event.currentTarget.value)}
                data-testid="expanded-tools-search-input"
                placeholder={bt("도구 이름이나 단축키로 찾기", "Search by tool name or shortcut")}
                className="min-h-11 w-full rounded-lg border border-line bg-card py-2 pl-9 pr-3 text-sm text-fg placeholder:text-fg-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </div>
          </div>

          {/* 분류 탭 + 전체 보기 (고른 탭 아래 2px 강조선) */}
          <div
            ref={tabListRef}
            role="tablist"
            aria-label={bt("확장 도구 분류", "Expanded tool categories")}
            data-testid="expanded-tools-category-tabs"
            className="flex items-center gap-1 overflow-x-auto border-b border-line bg-panel px-3"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeCategory === "all"}
              tabIndex={activeCategory === "all" ? 0 : -1}
              data-testid="expanded-tools-tab-all"
              data-active-baseline={activeCategory === "all" ? "inset-lavender-2px" : "none"}
              onClick={() => handleFilterChange("all", "")}
              onKeyDown={(event) => handleTabKeyDown(event, 0)}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                activeCategory === "all"
                  ? "bg-card text-fg shadow-[inset_0_-2px_0_0_var(--studio-accent)]"
                  : "text-fg-2 hover:bg-raised/60 hover:text-fg",
              )}
            >
              <span>{bt("전체", "All")}</span>
              <span className="tabular-nums text-fg-3">{commands.length}</span>
            </button>

            {STUDIO_EXPANDED_TOOL_CATEGORIES.map((category, idx) => {
              const isSelected = activeCategory === category.id;
              return (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  data-testid={`expanded-tools-tab-${category.id}`}
                  data-active-baseline={isSelected ? "inset-lavender-2px" : "none"}
                  title={bt(`${category.labelKo} — ${category.descriptionKo}`, `${category.labelEn} — ${category.descriptionEn}`)}
                  onClick={() => handleFilterChange(category.id, "")}
                  onKeyDown={(event) => handleTabKeyDown(event, idx + 1)}
                  className={cn(
                    "inline-flex min-h-11 shrink-0 items-center gap-1.5 px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                    isSelected
                      ? "bg-card text-fg shadow-[inset_0_-2px_0_0_var(--studio-accent)]"
                      : "text-fg-2 hover:bg-raised/60 hover:text-fg",
                  )}
                >
                  <CategoryIcon categoryId={category.id} />
                  <span>{bt(category.labelKo, category.labelEn)}</span>
                  <span className="tabular-nums text-fg-3">{categoryCounts[category.id]}</span>
                </button>
              );
            })}
          </div>

          {/* 도구 카드 목록 */}
          <div
            ref={gridRef}
            role="region"
            aria-label={bt("확장 도구 검색 결과", "Expanded tool results")}
            data-testid="expanded-tools-grid"
            className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain p-4"
          >
            {filteredTools.length === 0 ? (
              <div
                data-testid="expanded-tools-empty"
                className="rounded-xl border border-line bg-panel p-6 text-center text-sm text-fg-2"
              >
                검색어와 일치하는 도구가 없어요. 다른 한국어 이름이나 기존 툴 별칭으로 찾아보세요.
              </div>
            ) : (
              <div className={cn("grid grid-cols-1 gap-2.5", !embeddedInModal && "sm:grid-cols-2")}>
                {filteredTools.map((card) => {
                  const isBusy = loadingId === card.command.id;
                  const isPlanned = card.status === "planned";
                  return (
                    <button
                      key={card.command.id}
                      ref={(node) => {
                        if (node) cardButtonRefs.current.set(card.command.id, node);
                        else cardButtonRefs.current.delete(card.command.id);
                      }}
                      type="button"
                      data-testid={`expanded-tool-card-${card.command.id}`}
                      data-tool-category={card.categoryId}
                      data-tool-status={card.status}
                      aria-busy={isBusy}
                      title={
                        card.command.unavailableReason
                        ?? (card.status === "engine-ready"
                          ? `${card.command.koreanLabel} (예시 체험 전용 — 원고에는 반영되지 않아요)`
                          : `${card.command.koreanLabel} 실행 (실제 작업 패널 열기)`)
                      }
                      onMouseEnter={() => preloadEcosystemLoader(card.command.panelLoaderId)}
                      onFocus={() => preloadEcosystemLoader(card.command.panelLoaderId)}
                      onClick={() => void handleLaunchCard(card)}
                      className={cn(
                        "group flex min-h-11 min-w-0 flex-col items-start justify-between gap-2 rounded-xl border border-line bg-card p-3 text-left transition-colors hover:border-accent/60 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                        isPlanned && "opacity-80",
                      )}
                    >
                      <div className="flex w-full min-w-0 items-start justify-between gap-2">
                        <span className="min-w-0 text-sm font-medium leading-snug text-fg">
                          {card.command.koreanLabel}
                        </span>
                        <span
                          className={cn(
                            "shrink-0 rounded-md border px-1.5 py-0.5 text-xs font-medium",
                            card.status === "ui-ready"
                              ? "border-line-strong bg-panel text-fg"
                              : card.status === "engine-ready"
                                ? "border-line bg-panel text-fg"
                                : "border-line bg-panel text-fg-2",
                          )}
                        >
                          {isBusy ? "불러오는 중" : card.statusBadgeKo}
                        </span>
                      </div>

                      <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-1.5">
                        <span className="min-w-0 truncate text-xs text-fg-2">
                          {query.trim() && (card.matchedField === "alias" || card.matchedField === "product")
                            ? `별칭 일치 · ${card.command.competitorAliases[0]?.conceptNote ?? ""}`
                            : card.command.competitorAliases[0]?.conceptNote ?? ""}
                        </span>
                        {card.shortcutKeycaps.length > 0 ? (
                          <span
                            className="inline-flex shrink-0 items-center gap-0.5"
                            aria-label={`단축키 ${card.command.shortcut}`}
                          >
                            {card.shortcutKeycaps.map((cap) => (
                              <kbd
                                key={cap}
                                className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-xs text-fg"
                              >
                                {cap}
                              </kbd>
                            ))}
                          </span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* 하단 상태바 */}
      <footer className="flex items-center justify-between gap-2 border-t border-line bg-panel px-4 py-2 text-xs text-fg-2">
        <p role="status" aria-live="polite" data-testid="expanded-tools-status" className="min-w-0 truncate">
          {statusMessage}
        </p>
        <span className="shrink-0 tabular-nums">
          {activeLaunched ? bt("도구 실행 중", "Tool running") : bt(`표시 ${filteredTools.length}종`, `${filteredTools.length} shown`)}
        </span>
      </footer>
    </Container>
  );
}
