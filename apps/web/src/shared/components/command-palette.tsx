import { apiFetch } from "@/platform/api";
import * as Dialog from "@radix-ui/react-dialog";
import { playSfx } from "@toonstudio/core/fx";
import { Command } from "cmdk";
import { Search, X } from "lucide-react";
import { useEffect, useState, useRef, useMemo } from "react";

import { CommandPaletteAiIntentSection, CommandPaletteAiQuickWorkflows } from "./ai-assist/CommandPaletteAiIntentSection";
import { dispatchPaletteAiIntent, dispatchPalettePipelineHandoff, resolveAiIntentPreviewItem } from "./ai-assist/command-palette-ai-intent";
import { PALETTE_COMMANDS, PALETTE_MODE_TABS, palettePagesForLocale, PALETTE_STUDIO_TOOLS } from "./command-palette-data";
import { CommandPaletteCommandsGroup, CommandPaletteSpectrumRibbon, CommandPaletteStudioToolsGroup } from "./command-palette-competitor-ui";
import { CommandPaletteFooter, CommandPaletteLeadSections, CommandPaletteModeTabs, CommandPaletteSearchContext, CommandPaletteTailSections, type PaletteShortcutEntry } from "./command-palette-list-sections";
import "./command-palette-motion.css";
import { CommandPalettePreview } from "./command-palette-preview";
import { matchesCommandSearch, rankPaletteCommands, rankPalettePages, rankPaletteStudioTools, scoreCommandSearch } from "./command-palette-search";
import { CommandPaletteUnavailableStudioSection } from "./command-palette-unavailable-section";
import { routeNaturalLanguageIntent, type StudioIntentRouteMatch } from "@/shared/architecture/studio-feature-graph";
import type { StudioPipelineHandoffAction } from "@/shared/architecture/studio-production-pipeline-orchestrator";
import { inspectStudioCommandExecutionFromPalette, requestStudioCommandExecutionFromPalette, requestStudioCommandSearchFromAppShell, studioCommandSearchBridgeListenerCount } from "@/shared/lib/studio-command-search-bridge";
import type { UnavailableStudioFeatureMatch, UnifiedSearchSection } from "./unified-search";
import { LoadingState } from "./LoadingState";
import type { CommandContext, PaletteMode, PaletteSelectedItem } from "./command-palette-types";
import type { Title } from "@/shared/lib/types";
import { useI18n, useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { usePaletteImeGuard } from "@/shared/lib/palette-ime-guard";
import { useApp } from "@/shared/lib/store";
import { toast } from "@/shared/lib/toast-store";
import { useRouter } from "@/shared/navigation/navigation";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { useCommandPaletteTitleSearch } from "./command-palette-title-search";

type PaletteCommandItem = (typeof PALETTE_COMMANDS)[number];
type PaletteStudioToolItem = (typeof PALETTE_STUDIO_TOOLS)[number];
type PalettePageItem = ReturnType<typeof palettePagesForLocale>[number];

/** 퍼지 보강 결과 — 정확 필터에 못 든 항목을 오타 허용으로 뒤에 붙인다. */
interface FuzzyPaletteExtras {
  readonly commands: readonly PaletteCommandItem[];
  readonly tools: readonly PaletteStudioToolItem[];
  readonly pages: readonly PalettePageItem[];
}

const EMPTY_FUZZY_EXTRAS: FuzzyPaletteExtras = { commands: [], tools: [], pages: [] };

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<PaletteMode>("all");
  const debouncedQ = useDebouncedValue(q, 140);
  const [localSections, setLocalSections] = useState<readonly UnifiedSearchSection[]>([]);
  const [unavailableStudioItems, setUnavailableStudioItems] = useState<readonly UnavailableStudioFeatureMatch[]>([]);
  const [fuzzyExtras, setFuzzyExtras] = useState<FuzzyPaletteExtras>(EMPTY_FUZZY_EXTRAS);
  const [recentTitles, setRecentTitles] = useState<Title[]>([]);
  const [activeValue, setActiveValue] = useState<string>("");

  const recentlyViewed = useApp((s) => s.recentlyViewed);
  const recentSearches = useApp((s) => s.recentSearches);
  const addRecentSearch = useApp((s) => s.addRecentSearch);
  const removeRecentSearch = useApp((s) => s.removeRecentSearch);
  const clearRecentSearches = useApp((s) => s.clearRecentSearches);

  const recentKey = recentlyViewed.slice(0, 6).join(",");
  const router = useRouter();
  const t = useT();
  const bi = useBilingual("command-palette");
  const language = useI18n((state) => state.lang);
  const pages = useMemo(() => palettePagesForLocale(language), [language]);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const imeGuard = usePaletteImeGuard(open);

  const trimmedQ = q.trim();
  const debouncedTrimmedQ = debouncedQ.trim();
  const matchedPrefix = ([">", "@", "/", "#", "?"] as const).find((p) => trimmedQ.startsWith(p));
  const activePrefix = matchedPrefix ?? "";
  const isTagPrefix = activePrefix === "#";
  const effectiveQuery = matchedPrefix ? trimmedQ.slice(1).trim() : trimmedQ;
  const debouncedEffectiveQuery = debouncedTrimmedQ.replace(/^[>@/#?]/, "").trim();
  const searchSettling = Boolean(effectiveQuery) && effectiveQuery !== debouncedEffectiveQuery;

  // Sound effects and body overflow management on open/close
  useEffect(() => {
    if (open) {
      playSfx("open");
    } else {
      playSfx("close");
    }
    const previousOverflow = document.body.style.overflow;
    if (open) {
      document.body.style.overflow = "hidden";
    }
    const id = open
      ? undefined
      : setTimeout(() => {
          setQ("");
          setMode("all");
          setActiveValue("");
        }, 0);
    return () => {
      if (open) document.body.style.overflow = previousOverflow;
      if (id) clearTimeout(id);
    };
  }, [open]);

  // Derive active mode synchronously from prefix if present, else fallback to state
  const activeMode: PaletteMode =
    trimmedQ.startsWith(">")
      ? "commands"
      : trimmedQ.startsWith("@") || trimmedQ.startsWith("#")
      ? "titles"
      : trimmedQ.startsWith("/")
      ? "studio"
      : trimmedQ.startsWith("?")
      ? "shortcuts"
      : mode;

  const { results, isLoading: searchLoading, failed: searchError, retry: retrySearch } = useCommandPaletteTitleSearch({
    open,
    enabled: activeMode === "all" || activeMode === "titles",
    query: effectiveQuery,
    debouncedQuery: debouncedEffectiveQuery,
    tagSearch: isTagPrefix,
  });
  const isSearching = Boolean(effectiveQuery) && (searchSettling || searchLoading);

  // 통합 검색 집계층: 전체 모드에서는 강좌·도움말(매뉴얼)·소재(로컬 색인) 섹션도 함께 찾는다.
  // 프로바이더는 강좌·매뉴얼·사이트맵 데이터를 끌어오므로 셸 청크에 넣지 않고
  // 검색어가 있을 때만 동적 import로 읽는다. 작품은 위 서버 검색, 페이지는 아래
  // filteredPages가 이미 맡고 있어 여기서는 세 유형만 채운다.
  useEffect(() => {
    if (
      !open
      || !debouncedTrimmedQ
      || (activeMode !== "all" && activeMode !== "commands" && activeMode !== "studio")
    ) {
      setLocalSections([]);
      setUnavailableStudioItems([]);
      return;
    }
    const queryToSearch = debouncedTrimmedQ.replace(/^[>@/#?]/, "").trim();
    if (!queryToSearch) {
      setLocalSections([]);
      setUnavailableStudioItems([]);
      return;
    }
    let alive = true;
    const pathname = typeof window !== "undefined" ? window.location.pathname : "/";
    void import("./unified-search-providers")
      .then((providers) => {
        if (!alive) return;
        setLocalSections(activeMode === "all" ? providers.searchUnifiedLocal(queryToSearch).sections : []);
        setUnavailableStudioItems(
          providers.searchUnavailableStudioFeaturesForDocument(queryToSearch, pathname),
        );
      })
      .catch(() => {
        if (!alive) return;
        setLocalSections([]);
        setUnavailableStudioItems([]);
      });
    return () => {
      alive = false;
    };
  }, [debouncedTrimmedQ, open, activeMode]);

  const unifiedCourseItems = localSections.find((section) => section.kind === "courses")?.items ?? [];
  const unifiedHelpItems = localSections.find((section) => section.kind === "help")?.items ?? [];
  const unifiedAssetItems = localSections.find((section) => section.kind === "assets")?.items ?? [];
  const unifiedAssetsMoreHref = localSections.find((section) => section.kind === "assets")?.moreHref;

  // 퍼지 보강(fuse.js): 동기 정확 필터(matchesCommandSearch)는 그대로 두고,
  // 거기 못 든 명령·도구·페이지를 오타 허용으로 랭킹해 뒤에 붙인다.
  // fuse.js는 진입(셸) 청크에 넣지 않으므로, 프로바이더와 같은 패턴으로
  // 검색어가 있을 때만 동적 import 한다 — 모듈은 검색 표면 전용 청크로
  // 분리되고, 첫 검색 키 입력에서만 로드된다.
  useEffect(() => {
    if (!open || !debouncedTrimmedQ) {
      setFuzzyExtras(EMPTY_FUZZY_EXTRAS);
      return;
    }
    const queryToSearch = debouncedTrimmedQ.replace(/^[>@/#?]/, "").trim();
    if (!queryToSearch) {
      setFuzzyExtras(EMPTY_FUZZY_EXTRAS);
      return;
    }
    let alive = true;
    void import("@/shared/lib/fuzzy-search")
      .then((fuzzy) => {
        if (!alive) return;
        const rankExtras = <T,>(
          pool: readonly T[],
          enabled: boolean,
          matches: (item: T) => boolean,
          textsOf: (item: T) => readonly string[],
        ): readonly T[] =>
          enabled
            ? fuzzy
                .fuzzyRankByTexts(pool.filter((item) => !matches(item)), queryToSearch, textsOf, { limit: 6 })
                .map((ranked) => ranked.item)
            : [];
        setFuzzyExtras({
          commands: rankExtras(
            PALETTE_COMMANDS,
            activeMode === "all" || activeMode === "commands",
            (cmd) => matchesCommandSearch(cmd.title, queryToSearch, cmd.keywords, cmd.subtitle),
            (cmd) => [cmd.title, cmd.subtitle ?? "", ...(cmd.keywords ?? [])],
          ),
          tools: rankExtras(
            PALETTE_STUDIO_TOOLS,
            activeMode === "all" || activeMode === "studio",
            (tool) => matchesCommandSearch(tool.name, queryToSearch, tool.keywords, tool.tip, tool.competitorAliases),
            (tool) => [tool.name, tool.tip ?? "", ...(tool.keywords ?? []), ...(tool.competitorAliases?.map((a) => a.term) ?? [])],
          ),
          pages: rankExtras(
            pages,
            activeMode === "all" || activeMode === "pages",
            (page) => matchesCommandSearch(page.title, queryToSearch, page.keywords, page.subtitle),
            (page) => [page.title, page.subtitle ?? "", ...(page.keywords ?? [])],
          ),
        });
      })
      .catch(() => {
        if (alive) setFuzzyExtras(EMPTY_FUZZY_EXTRAS);
      });
    return () => {
      alive = false;
    };
  }, [debouncedTrimmedQ, open, activeMode, pages]);

  // Load recently viewed titles when palette is open and query is empty
  useEffect(() => {
    if (!open || effectiveQuery || !recentKey) {
      return;
    }
    let alive = true;
    const controller = new AbortController();
    apiFetch(`/api/titles?ids=${encodeURIComponent(recentKey)}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((data: { items?: Title[] }) => {
        if (!alive) return;
        const byId = new Map((data.items ?? []).map((item) => [item.id, item]));
        setRecentTitles(
          recentKey
            .split(",")
            .map((id) => byId.get(id))
            .filter((item): item is Title => Boolean(item))
        );
      })
      .catch(() => {
        if (alive) setRecentTitles([]);
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [open, recentKey, effectiveQuery]);

  // Command Context builder
  const createContext = (): CommandContext => ({
    router,
    closePalette: () => {
      imeGuard.markSurfaceClosing();
      playSfx("close");
      onOpenChange(false);
    },
    showToast: (msg, opts) => toast(msg, opts),
    playSfx: (name) => playSfx(name),
    currentPath: typeof window !== "undefined" ? window.location.pathname : "/",
  });

  const go = (href: string, searchRecordQuery?: string) => {
    if (imeGuard.isComposingNow() || !imeGuard.claimExecution()) return;
    if (searchRecordQuery?.trim()) {
      addRecentSearch(searchRecordQuery.trim());
    }
    playSfx("close");
    onOpenChange(false);
    router.push(href);
  };

  const executeCommand = (cmdId: string) => {
    const command = PALETTE_COMMANDS.find((c) => c.id === cmdId);
    if (!command || imeGuard.isComposingNow() || !imeGuard.claimExecution({ closesSurface: false })) return;
    command.action(createContext());
  };

  const executeStudioTool = (toolId: string) => {
    const tool = PALETTE_STUDIO_TOOLS.find((t) => t.id === toolId);
    if (!tool || imeGuard.isComposingNow()) return;

    const currentPath = typeof window !== "undefined" ? window.location.pathname : "";
    const inStudio = currentPath === "/studio" || currentPath.startsWith("/studio/");
    const isActiveEditorCanvas =
      currentPath.startsWith("/studio/work/")
      || currentPath.startsWith("/studio/draft/")
      || currentPath.startsWith("/studio/canvas")
      || currentPath.startsWith("/studio/p/");

    if (inStudio) {
      const request = tool.studioCommandId
        ? { commandId: tool.studioCommandId, toolId: tool.id, label: tool.name, shortcutKey: tool.shortcutKey }
        : null;
      const availability = request
        ? inspectStudioCommandExecutionFromPalette(request)
        : { status: "unmounted" as const };

      if (availability.status === "disabled") {
        toast(availability.reason, { tone: "default" });
        playSfx("error");
        return;
      }

      if (availability.status === "executable" && request) {
        // IME·중복 Enter 가드를 실제 명령 실행보다 먼저 통과시켜 이중 실행을 차단한다.
        if (!imeGuard.claimExecution()) return;
        requestStudioCommandExecutionFromPalette(request);
        toast(`스튜디오 기능 '${tool.name}' 실행됨`, { tone: "success" });
        playSfx("tick");
        onOpenChange(false);
        return;
      }

      if (tool.shortcutKey && tool.shortcutKey.length === 1 && isActiveEditorCanvas) {
        if (!imeGuard.claimExecution()) return;
        window.dispatchEvent(new KeyboardEvent("keydown", { key: tool.shortcutKey.toLowerCase(), bubbles: true }));
        toast(`스튜디오 도구 '${tool.name}' 선택됨 (${tool.shortcutKey})`, { tone: "info" });
        playSfx("tick");
        onOpenChange(false);
        return;
      }

      if (studioCommandSearchBridgeListenerCount() > 0) {
        if (!imeGuard.claimExecution()) return;
        requestStudioCommandSearchFromAppShell({ scope: "all", query: tool.name });
        playSfx("tick");
        onOpenChange(false);
        return;
      }

      if (isActiveEditorCanvas) {
        toast("편집기 도구 준비가 끝난 뒤 다시 실행해 주세요.", { tone: "default" });
        return;
      }

      go(tool.actionPath ?? "/studio/canvas");
      return;
    }

    go(tool.actionPath ?? "/studio/canvas");
  };

  const executeAiIntent = (match: StudioIntentRouteMatch) => dispatchPaletteAiIntent({
    match,
    effectiveQuery,
    isComposingNow: () => imeGuard.isComposingNow(),
    claimExecution: () => imeGuard.claimExecution(),
    addRecentSearch,
    toast,
    playSfx,
    closePalette: () => onOpenChange(false),
    navigate: (href) => router.push(href),
  });
  const executePipelineHandoff = (handoff: StudioPipelineHandoffAction) => dispatchPalettePipelineHandoff({
    handoff,
    isComposingNow: () => imeGuard.isComposingNow(),
    claimExecution: () => imeGuard.claimExecution(),
    toast,
    playSfx,
    closePalette: () => onOpenChange(false),
    navigate: (href) => router.push(href),
  });

  // Switch tabs
  const handleSelectTab = (tabId: PaletteMode) => {
    playSfx("pop");
    setMode(tabId);
    if (matchedPrefix) setQ(effectiveQuery);
    setActiveValue("");
    inputRef.current?.focus();
  };

  // Tab keeps its native focus-navigation contract. Arrow keys move within the category tablist.
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (imeGuard.shouldIgnoreKeyDown(e)) {
      e.preventDefault();
      return;
    }
    const button = e.target instanceof HTMLElement ? e.target.closest<HTMLButtonElement>("button") : null;
    if (button && e.currentTarget.contains(button)) {
      // cmdk의 Enter 실행은 결과 선택에만 쓴다. 독립 버튼은 자신의 동작을 한 번 실행한다.
      if (e.key === "Enter" && !e.defaultPrevented) {
        e.preventDefault();
        button.click();
      } else if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) {
        e.preventDefault();
      }
      return;
    }
    if (e.key === "Backspace" && !q && mode !== "all") {
      setMode("all");
    }
  };

  const handleModeTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    tabId: PaletteMode,
  ) => {
    const keys = PALETTE_MODE_TABS.map((tab) => tab.id);
    const currentIndex = keys.indexOf(tabId);
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % keys.length;
    if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + keys.length) % keys.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = keys.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const next = keys[nextIndex];
    if (!next) return;
    handleSelectTab(next);
    window.requestAnimationFrame(() => {
      document.getElementById(`command-palette-mode-${next}`)?.focus();
    });
  };

  const rankedCommands = activeMode === "all" || activeMode === "commands"
    ? rankPaletteCommands(PALETTE_COMMANDS, effectiveQuery)
    : [];
  const rankedStudioTools = activeMode === "all" || activeMode === "studio"
    ? rankPaletteStudioTools(PALETTE_STUDIO_TOOLS, effectiveQuery)
    : [];
  const rankedPages = activeMode === "all" || activeMode === "pages"
    ? rankPalettePages(pages, effectiveQuery)
    : [];

  const fuzzySettled = effectiveQuery.length > 0 && effectiveQuery === debouncedTrimmedQ.replace(/^[>@/#?]/, "").trim();
  const visibleCommands = fuzzySettled
    ? [...rankedCommands.map((r) => r.item), ...fuzzyExtras.commands]
    : rankedCommands.map((r) => r.item);
  const visibleStudioTools = fuzzySettled
    ? [...rankedStudioTools.map((r) => r.item), ...fuzzyExtras.tools]
    : rankedStudioTools.map((r) => r.item);
  const visiblePages = fuzzySettled
    ? [...rankedPages.map((r) => r.item), ...fuzzyExtras.pages]
    : rankedPages.map((r) => r.item);
  const visibleShortcutItems = useMemo((): readonly PaletteShortcutEntry[] => {
    if (activeMode !== "shortcuts") return [];
    const entries: PaletteShortcutEntry[] = [
      ...PALETTE_COMMANDS.filter((cmd) => Boolean(cmd.shortcut?.length)).map((cmd): PaletteShortcutEntry => ({
        kind: "command",
        kindLabel: "명령",
        id: cmd.id,
        title: cmd.title,
        subtitle: cmd.subtitle,
        icon: cmd.icon,
        keys: cmd.shortcut!,
        score: effectiveQuery ? scoreCommandSearch(cmd.title, effectiveQuery, [...cmd.keywords, ...cmd.shortcut!, cmd.shortcut!.join(" "), cmd.shortcut!.join("+")], cmd.subtitle, cmd.competitorAliases) : 1,
        item: cmd,
      })),
      ...PALETTE_STUDIO_TOOLS.filter((tool) => tool.shortcutKey.trim().length > 0).map((tool): PaletteShortcutEntry => ({
        kind: "studio-tool",
        kindLabel: "스튜디오",
        id: tool.id,
        title: tool.name,
        subtitle: tool.tip,
        icon: tool.icon,
        keys: [tool.shortcutKey],
        score: effectiveQuery ? scoreCommandSearch(tool.name, effectiveQuery, [...tool.keywords, tool.shortcutKey, ...tool.shortcutKey.split("+").map((part) => part.trim()).filter(Boolean)], tool.tip, tool.competitorAliases) : 1,
        item: tool,
      })),
      ...pages.filter((page) => Boolean(page.shortcut?.length)).map((page): PaletteShortcutEntry => ({
        kind: "page",
        kindLabel: "페이지",
        id: page.id,
        title: page.title,
        subtitle: page.subtitle,
        icon: page.icon,
        keys: page.shortcut!,
        score: effectiveQuery ? scoreCommandSearch(page.title, effectiveQuery, [...page.keywords, ...page.shortcut!, page.shortcut!.join(" "), page.shortcut!.join("+")], page.subtitle) : 1,
        item: page,
      })),
    ];
    if (!effectiveQuery) return entries;
    return entries.filter((entry) => entry.score > 0).sort((a, b) => b.score - a.score);
  }, [activeMode, effectiveQuery, pages]);
  const toolAliasMatchById = new Map(
    rankedStudioTools.filter((r) => r.matchedAlias).map((r) => [r.item.id, r.matchedAlias!]),
  );
  const aiIntentMatches = useMemo((): readonly StudioIntentRouteMatch[] => {
    if (matchedPrefix || activeMode !== "all" || effectiveQuery.length < 2) return [];
    return routeNaturalLanguageIntent(effectiveQuery, { limit: 3, minScore: 22 });
  }, [matchedPrefix, activeMode, effectiveQuery]);
  const topAiIntent = aiIntentMatches[0] ?? null;
  const topCommandScore = rankedCommands[0]?.score ?? 0;
  const topStudioToolScore = rankedStudioTools[0]?.score ?? 0;
  const aiIntentTakesPriority = Boolean(
    topAiIntent && topAiIntent.score >= 45 && topAiIntent.score >= Math.max(topCommandScore, topStudioToolScore),
  );
  const toolsBeforeCommands = effectiveQuery.length > 0 && visibleStudioTools.length > 0 && (visibleCommands.length === 0 || topStudioToolScore > topCommandScore);
  const firstRankedValue = activeMode === "shortcuts"
    ? visibleShortcutItems[0]?.id ?? ""
    : aiIntentTakesPriority && topAiIntent
      ? `ai-intent-${topAiIntent.node.id}`
      : toolsBeforeCommands
        ? visibleStudioTools[0]?.id ?? ""
        : visibleCommands[0]?.id ?? visibleStudioTools[0]?.id ?? (results[0] ? `title-${results[0].id}` : visiblePages[0]?.id ?? "");

  useEffect(() => {
    if (!open || !effectiveQuery || !firstRankedValue) return;
    setActiveValue(firstRankedValue);
  }, [open, effectiveQuery, activeMode, firstRankedValue]);

  const directTitlesSet = new Set([
    ...visibleCommands.map((item) => item.title),
    ...visibleStudioTools.map((item) => item.name),
  ]);
  const visibleUnavailableStudioItems = fuzzySettled
    ? unavailableStudioItems.filter((item) => !directTitlesSet.has(item.label))
    : [];

  let selectedItem: PaletteSelectedItem = null;
  if (activeValue.startsWith("ai-intent-")) {
    selectedItem = resolveAiIntentPreviewItem(activeValue.slice(10), aiIntentMatches, PALETTE_STUDIO_TOOLS, PALETTE_COMMANDS, pages);
  } else if (activeValue.startsWith("title-")) {
    const titleId = activeValue.replace("title-", "");
    const found = results.find((r) => r.id === titleId) || recentTitles.find((r) => r.id === titleId);
    if (found) selectedItem = { type: "title", title: found };
  } else if (activeValue.startsWith("cmd-")) {
    const found = PALETTE_COMMANDS.find((c) => c.id === activeValue);
    if (found) selectedItem = { type: "command", command: found };
  } else if (activeValue.startsWith("tool-")) {
    const found = PALETTE_STUDIO_TOOLS.find((t) => t.id === activeValue);
    if (found) selectedItem = { type: "studio-tool", tool: found };
  } else if (activeValue.startsWith("page-")) {
    const found = pages.find((p) => p.id === activeValue);
    if (found) selectedItem = { type: "page", page: found };
  } else if (activeValue.startsWith("recent-query-")) {
    const query = activeValue.replace("recent-query-", "");
    selectedItem = { type: "recent-query", query };
  }

  if (!selectedItem && !activeValue.startsWith("remove-recent-query-") && !activeValue.startsWith("unavailable-studio-")) {
    if (activeMode === "shortcuts" && visibleShortcutItems.length > 0) {
      const firstShortcut = visibleShortcutItems[0]!;
      selectedItem = firstShortcut.kind === "command"
        ? { type: "command", command: firstShortcut.item }
        : firstShortcut.kind === "studio-tool"
          ? { type: "studio-tool", tool: firstShortcut.item }
          : { type: "page", page: firstShortcut.item };
    } else if (toolsBeforeCommands && visibleStudioTools.length > 0) {
      selectedItem = { type: "studio-tool", tool: visibleStudioTools[0]! };
    } else if (results.length > 0) {
      selectedItem = { type: "title", title: results[0]! };
    } else if (!effectiveQuery && recentTitles.length > 0) {
      selectedItem = { type: "title", title: recentTitles[0]! };
    } else if (visibleCommands.length > 0) {
      selectedItem = { type: "command", command: visibleCommands[0]! };
    } else if (visibleStudioTools.length > 0) {
      selectedItem = { type: "studio-tool", tool: visibleStudioTools[0]! };
    } else if (visiblePages.length > 0) {
      selectedItem = { type: "page", page: visiblePages[0]! };
    }
  }

  const showEmptyResult = Boolean(
    effectiveQuery && !isSearching && !searchError && !isTagPrefix
    && aiIntentMatches.length === 0 && results.length === 0 && visibleCommands.length === 0
    && visibleStudioTools.length === 0 && visibleUnavailableStudioItems.length === 0
    && visiblePages.length === 0 && visibleShortcutItems.length === 0
    && unifiedCourseItems.length === 0 && unifiedHelpItems.length === 0 && unifiedAssetItems.length === 0,
  );

  const handleExecuteSelected = () => {
    const activeAiIntent = activeValue.startsWith("ai-intent-")
      ? aiIntentMatches.find((m) => `ai-intent-${m.node.id}` === activeValue) ?? null
      : null;
    if (activeAiIntent) { executeAiIntent(activeAiIntent); return; }
    if (!selectedItem) return;
    if (selectedItem.type === "title") {
      go(`/title/${selectedItem.title.slug}`, q);
    } else if (selectedItem.type === "command") {
      executeCommand(selectedItem.command.id);
    } else if (selectedItem.type === "studio-tool") {
      executeStudioTool(selectedItem.tool.id);
    } else if (selectedItem.type === "page") {
      go(selectedItem.page.href);
    } else if (selectedItem.type === "recent-query") {
      setQ(selectedItem.query);
      setMode("titles");
    }
  };

  if (!open) return null;

  return (
    <Dialog.Root open={open} onOpenChange={(next) => {
      if (!next) playSfx("close");
      onOpenChange(next);
    }}>
    <Dialog.Portal>
    <Dialog.Content
      data-slot="dialog-positioner"
      ref={dialogRef}
      aria-label={t("command.palette.label")}
      aria-describedby={undefined}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        // 검색 진입점은 여러 곳이므로 실제로 열기 전 초점을 기억한다.
        const previousFocus = document.activeElement;
        returnFocusRef.current = previousFocus instanceof HTMLElement ? previousFocus : null;
        inputRef.current?.focus({ preventScroll: true });
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        // 명령 실행으로 다른 창에 이미 이동한 초점은 가로채지 않는다.
        const currentFocus = document.activeElement;
        if (returnFocusRef.current?.isConnected &&
          (currentFocus === document.body || dialogRef.current?.contains(currentFocus))) {
          returnFocusRef.current.focus({ preventScroll: true });
        }
      }}
      onEscapeKeyDown={(event) => {
        if (imeGuard.isComposingNow() || imeGuard.shouldIgnoreKeyDown(event)) event.preventDefault();
      }}
      className="command-palette-positioner fixed inset-0 z-[100] flex items-start justify-center px-3 pt-3 pb-3 sm:px-4 sm:pt-[10dvh]"
    >
      <Dialog.Title data-slot="dialog-title" className="sr-only">{t("command.palette.label")}</Dialog.Title>
      <div
        data-slot="dialog-overlay"
        aria-hidden="true"
        onClick={() => { playSfx("close"); onOpenChange(false); }}
        className="absolute inset-0 bg-scrim/75 backdrop-blur-md [-webkit-backdrop-filter:blur(12px)] transition-opacity motion-reduce:transition-none"
        style={{ animation: "fade-up 0.18s ease-out" }}
      />

      <Command
        data-slot="dialog-content"
        data-dialog-layout="command"
        shouldFilter={false}
        loop
        value={activeValue}
        onValueChange={setActiveValue}
        label={t("command.palette.label")}
        onKeyDown={handleKeyDown}
        className="pf-popup-open command-palette-spring-enter command-palette-surface relative flex max-h-[calc(100dvh-1.5rem)] min-w-0 w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line-strong bg-panel sm:max-h-[calc(100dvh-12dvh)]"
      >
        <CommandPaletteSpectrumRibbon />
        <div className="command-palette-search-row flex shrink-0 items-center gap-2 border-b border-line px-3 py-2 sm:px-4">
          <Search size={18} className="text-accent shrink-0" aria-hidden="true" />
          {activePrefix && (
            <span className="flex items-center gap-1 rounded border border-accent/40 bg-accent-soft px-1.5 py-0.5 font-mono text-xs font-semibold text-accent">
              {activePrefix}
              <span className="hidden text-xs font-normal sm:inline">
                {activePrefix === "#" ? bi("태그", "Tags") : activeMode === "commands" ? bi("명령", "Commands") : activeMode === "titles" ? bi("작품", "Titles") : activeMode === "studio" ? bi("도구", "Tools") : bi("단축키", "Shortcuts")}
              </span>
            </span>
          )}
          <Command.Input
            data-slot="input"
            data-variant="command"
            ref={inputRef}
            value={q}
            onValueChange={(value) => {
              setQ(value);
              setActiveValue("");
            }}
            placeholder={bi("작품 제목, 작가, 기능 명령, 스튜디오 도구 검색...", "Search titles, creators, commands and tools…")}
            className="h-11 min-w-0 flex-1 rounded-lg bg-transparent px-2.5 text-[0.95rem] text-fg outline-none placeholder:text-fg-3"
          />
          {q && (
            <button
              type="button"
              onClick={() => { setQ(""); setActiveValue(""); inputRef.current?.focus(); }}
              aria-label={bi("검색어 지우기", "Clear search")}
              className="flex size-11 shrink-0 items-center justify-center rounded-xl text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              title={bi("검색어 지우기", "Clear search")}
            >
              <X size={15} aria-hidden="true" />
            </button>
          )}
          <kbd className="hidden rounded-md border border-line bg-card px-2 py-0.5 font-mono text-xs font-medium text-fg-3 sm:block">ESC</kbd>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => { playSfx("close"); onOpenChange(false); }}
            className="grid size-11 shrink-0 place-items-center rounded-lg text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <CommandPaletteModeTabs
          activeMode={activeMode}
          onSelectTab={handleSelectTab}
          onTabKeyDown={handleModeTabKeyDown}
        />

        <div id="command-palette-results" role="tabpanel" aria-labelledby={`command-palette-mode-${activeMode}`} className="command-palette-results flex h-[56dvh] max-h-[520px] min-h-0 min-w-0 flex-1 divide-x divide-line">
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-2 scrollbar-thin">
            <div role="group" aria-label={bi("검색 도구", "Search tools")} data-command-palette-controls>
              {effectiveQuery && isSearching && (
                <LoadingState label={t("common.loading.search")} className="px-4 py-12" />
              )}
              <CommandPaletteSearchContext
                effectiveQuery={effectiveQuery}
                isTagPrefix={isTagPrefix}
                searchError={searchError}
                onRetrySearch={retrySearch}
                onSearchEverywhere={() => handleSelectTab("all")}
                showEmptyResult={showEmptyResult}
                notFoundText={t("common.notFoundWithQuery").replace("{query}", `'${effectiveQuery}'`)}
                activeMode={activeMode} recentSearches={recentSearches} recentTitles={recentTitles}
                onRunStudioTool={executeStudioTool}
                onSelectQuery={(selected) => { setQ(selected); setMode("titles"); }}
                onClearRecentSearches={clearRecentSearches} onNavigate={go}
              />
              {!effectiveQuery && activeMode === "all" && !isTagPrefix && (
                <CommandPaletteAiQuickWorkflows
                  onSelectWorkflow={executeAiIntent}
                  onSelectPipelineHandoff={executePipelineHandoff}
                />
              )}
            </div>
            <Command.List label={bi("검색 결과", "Search results")} aria-busy={isSearching || undefined}>
              <CommandPaletteLeadSections
                effectiveQuery={effectiveQuery} isTagPrefix={isTagPrefix} activeMode={activeMode}
                recentSearches={recentSearches} recentTitles={recentTitles}
                onSelectQuery={(selected) => { setQ(selected); setMode("titles"); }}
                onRemoveRecentSearch={removeRecentSearch} onNavigate={go}
              />
              {aiIntentTakesPriority && (
                <CommandPaletteAiIntentSection query={effectiveQuery} matches={aiIntentMatches} onExecuteIntent={executeAiIntent} />
              )}

              {toolsBeforeCommands ? (
                <>
                  <CommandPaletteStudioToolsGroup tools={visibleStudioTools} aliasMatchById={toolAliasMatchById} onSelectTool={executeStudioTool} />
                  <CommandPaletteCommandsGroup commands={visibleCommands} onSelectCommand={executeCommand} />
                  <CommandPaletteUnavailableStudioSection items={visibleUnavailableStudioItems} query={effectiveQuery} onNavigate={go} />
                </>
              ) : (
                <>
                  <CommandPaletteCommandsGroup commands={visibleCommands} onSelectCommand={executeCommand} />
                  <CommandPaletteUnavailableStudioSection items={visibleUnavailableStudioItems} query={effectiveQuery} onNavigate={go} />
                  <CommandPaletteStudioToolsGroup tools={visibleStudioTools} aliasMatchById={toolAliasMatchById} onSelectTool={executeStudioTool} />
                </>
              )}

              {!aiIntentTakesPriority && (
                <CommandPaletteAiIntentSection query={effectiveQuery} matches={aiIntentMatches} onExecuteIntent={executeAiIntent} />
              )}

              <CommandPaletteTailSections
                activeMode={activeMode} effectiveQuery={effectiveQuery} visibleShortcutItems={visibleShortcutItems}
                results={results} unifiedCourseItems={unifiedCourseItems} unifiedHelpItems={unifiedHelpItems}
                unifiedAssetItems={unifiedAssetItems} unifiedAssetsMoreHref={unifiedAssetsMoreHref} visiblePages={visiblePages}
                onExecuteCommand={executeCommand} onExecuteStudioTool={executeStudioTool} onNavigate={go}
              />
            </Command.List>
          </div>

          {/* Right: Live Inspector Preview (Hidden on small mobile screens) */}
          <div className="command-palette-preview hidden min-h-0 w-[320px] shrink-0 overflow-y-auto overscroll-contain bg-card/25 lg:block">
            <CommandPalettePreview selectedItem={selectedItem} onExecute={handleExecuteSelected} />
          </div>
        </div>

        {/* Footer Navigation Bar */}
        <CommandPaletteFooter />
      </Command>
    </Dialog.Content>
    </Dialog.Portal>
    </Dialog.Root>
  );
}
