import {
  BookOpen,
  Box,
  ChevronRight,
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

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { expandedToolName } from "../shortcuts/studio-expanded-tool-names";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  STUDIO_EXPANDED_ECOSYSTEM_COMMANDS,
  type StudioExpandedEcosystemCommand,
} from "../shortcuts/studio-expanded-ecosystem-commands";
import {
  isDeferredEcosystemModule,
  loadEcosystemModule,
  preloadEcosystemLoader,
  type StudioEcosystemLoadedModule,
} from "./studio-ecosystem-lazy-registry";
import {
  STUDIO_EXPANDED_TOOL_CATEGORIES,
  countExpandedToolsByCategory,
  expandedToolIsPanel,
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

const LazyStudioExpandedToolRunnerHost = lazyRetry(
  () => import("./StudioExpandedToolRunnerHost").then((module) => ({
    default: module.StudioExpandedToolRunnerHost,
  })),
  "StudioExpandedToolRunnerHost",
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
  const [mobileSearchOpen, setMobileSearchOpen] = useState(() => Boolean(initialQuery.trim()));
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [activeLaunched, setActiveLaunched] = useState<ActiveLaunchedTool | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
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
    setStatusMessage(bt("도구 목록으로 돌아왔어요.", "Back to the tool list."));
  }, [bt]);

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
    if (open && ((embeddedInModal && mobileSearchOpen) || (!embeddedInModal && initialQuery.trim()))) {
      searchInputRef.current?.focus({ preventScroll: true });
    }
  }, [open, embeddedInModal, mobileSearchOpen, initialQuery]);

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
    } else if (!launchRequest.current) {
      setStatusMessage("");
    }
    if (gridRef.current) gridRef.current.scrollTop = 0;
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
      const { ko, en } = expandedToolName(card.command);
      setStatusMessage(bt(`${ko} 여는 중`, `Opening ${en}`));
      try {
        const loaded = await loadEcosystemModule(card.command.panelLoaderId);
        if (request !== launchRequest.current) return;
        if (isDeferredEcosystemModule(loaded)) {
          setStatusMessage(bt(`${ko} 도구는 준비 중이에요.`, `${en} isn’t available yet.`));
          return;
        }
        setStatusMessage(bt(`${ko} 열림`, `${en} opened`));
        setActiveLaunched({ card, loadedModule: loaded });
        onLaunchTool?.(card.command, loaded);
      } catch {
        if (request === launchRequest.current) {
          setStatusMessage(bt("도구를 열지 못했어요. 다시 눌러 주세요.", "Couldn't open this tool. Try again."));
        }
      } finally {
        if (request === launchRequest.current) {
          launchRequest.current = null;
          setLoadingId(null);
        }
      }
    },
    [bt, onLaunchTool],
  );

  if (!open) return null;
  const activeName = activeLaunched ? expandedToolName(activeLaunched.card.command) : null;
  const activeLabel = activeName ? bt(activeName.ko, activeName.en) : "";
  // 검색 중에는 정확히 일치한 도구를 앞에 둔다. 둘러볼 때만 실제 패널부터 보여 준다.
  const sections = normalizedQuery
    ? [{ id: "matches", title: "", tools: filteredTools }]
    : [
        { id: "panels", title: bt("작업 패널", "Tool panels"), tools: [
          ...filteredTools.filter((card) => card.status === "ui-ready"),
          ...filteredTools.filter((card) => card.status === "engine-ready" && expandedToolIsPanel(card)),
        ] },
        { id: "samples", title: bt("예시 보기 · 원고는 바뀌지 않아요", "Samples · Your work stays unchanged"), tools: filteredTools.filter((card) => card.status === "engine-ready" && !expandedToolIsPanel(card)) },
        { id: "planned", title: bt("준비 중", "Coming soon"), tools: filteredTools.filter((card) => card.status === "planned") },
      ].filter((section) => section.tools.length > 0);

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
            {bt("확장 전문 도구", "Expanded tools")} · {activeLabel}
          </h2>
          <Suspense
            fallback={(
              <div
                data-testid="expanded-tool-runner-loading"
                className="flex flex-1 items-center justify-center p-6 text-xs text-fg-2"
              >
                {bt(`${activeLabel} 여는 중`, `Opening ${activeLabel}`)}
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
              <h2 id={titleId} className="text-sm font-semibold tracking-tight text-fg">
                {bt("확장 전문 도구", "Expanded tools")}
              </h2>
              {!embeddedInModal && <p className="mt-0.5 text-xs text-fg-2">
                {bt("예전에 쓰던 도구 이름으로도 찾을 수 있어요.", "You can search using names from other apps.")}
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

          {/* 검색 입력 (도구 이름 · 다른 제품에서 부르는 이름) */}
          <div id={`${searchInputId}-region`} hidden={embeddedInModal && !mobileSearchOpen} className="border-b border-line bg-panel px-4 py-2.5">
            <label htmlFor={searchInputId} className="sr-only">
              {bt("도구 이름이나 다른 앱에서 쓰던 이름으로 찾기", "Search by tool name, or by its name in another app")}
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
                onKeyDown={(event) => {
                  if (event.key !== "ArrowDown" || studioQuickAccessKeyboardClaimed(event.nativeEvent)) return;
                  const first = gridRef.current?.querySelector<HTMLButtonElement>("button");
                  if (!first) return;
                  event.preventDefault();
                  first.focus();
                }}
                data-testid="expanded-tools-search-input"
                placeholder={bt("도구 이름으로 찾기", "Search by tool name")}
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
            className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain p-3"
          >
            {filteredTools.length === 0 ? (
              <div data-testid="expanded-tools-empty" className="py-8 text-center text-sm text-fg-2">
                {bt("찾는 도구가 없어요. 다른 이름으로 검색해 보세요.", "No tools found. Try another name.")}
              </div>
            ) : sections.map((section) => (
              <section key={section.id} className="mb-5 last:mb-0">
                {section.title && (
                  <h3 className="mb-2 px-1 text-xs font-semibold text-fg-2">{section.title}</h3>
                )}
                <div className={cn("grid grid-cols-1 gap-x-3 gap-y-1", !embeddedInModal && "sm:grid-cols-2")}>
                  {section.tools.map((card) => {
                    const { command, status } = card;
                    const isBusy = loadingId === command.id;
                    const { ko, en, glyph } = expandedToolName(command);
                    const name = bt(ko, en);
                    const kind = expandedToolIsPanel(card) ? bt("패널 열기", "Open panel")
                      : status === "engine-ready" ? bt("예시 보기 · 원고는 그대로", "Sample only · No edits")
                      : bt("준비 중", "Coming soon");
                    const action = isBusy ? bt("여는 중", "Opening") : kind;
                    return (
                      <button
                        key={command.id}
                        ref={(node) => {
                          if (node) cardButtonRefs.current.set(command.id, node);
                          else cardButtonRefs.current.delete(command.id);
                        }}
                        type="button"
                        data-testid={`expanded-tool-card-${command.id}`}
                        data-tool-category={card.categoryId}
                        data-tool-status={status}
                        aria-busy={isBusy}
                        aria-label={`${name}, ${action}`}
                        title={`${name} · ${kind}`}
                        onMouseEnter={() => preloadEcosystemLoader(command.panelLoaderId)}
                        onFocus={() => preloadEcosystemLoader(command.panelLoaderId)}
                        onClick={() => void handleLaunchCard(card)}
                        className="group flex min-h-12 min-w-0 items-center gap-3 rounded-lg border border-line bg-card px-3 py-2 text-left transition-colors hover:border-accent/60 hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent motion-reduce:transition-none"
                      >
                        <ActionIcon icon={CATEGORY_GLYPHS[card.categoryId]} glyph={glyph} size={27} className="shrink-0" />
                        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                          <span className="block text-sm font-medium leading-snug text-fg">{name}</span>
                          {(normalizedQuery || isBusy) && <span className="mt-0.5 block text-xs text-fg-2">{action}</span>}
                        </span>
                        <ChevronRight size={16} aria-hidden className="shrink-0 text-fg-2 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      {/* 하단 상태바 */}
      <footer className={activeLaunched ? "sr-only" : "flex items-center justify-between gap-2 border-t border-line bg-panel px-4 py-2 text-xs text-fg-2"}>
        <p role="status" aria-live="polite" data-testid="expanded-tools-status" className="min-w-0 [overflow-wrap:anywhere]">
          {statusMessage || (normalizedQuery ? bt("전체 도구에서 검색", "Searching all tools") : bt("분류를 고르거나 검색하세요.", "Pick a category or search."))}
        </p>
        {!activeLaunched && <span className="shrink-0 tabular-nums">
          {bt(`표시 ${filteredTools.length}종`, `${filteredTools.length} shown`)}
        </span>}
      </footer>
    </Container>
  );
}
