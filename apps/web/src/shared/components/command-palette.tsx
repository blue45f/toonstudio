import { publicCatalogFetch } from "@/platform/api";
import * as Dialog from "@radix-ui/react-dialog";
import { playSfx } from "@/shared/fx";
import { drawingPanelHref, paletteDrawingIntent } from "@/shared/navigation/drawing-intent";
import { Command } from "cmdk";
import { Delete, Search, X } from "lucide-react";
import { useEffect, useState, useRef, useMemo } from "react";

import { CommandPaletteAiIntentSection, CommandPaletteConfirmationBanner } from "./ai-assist/CommandPaletteAiIntentSection";
import { dispatchNaturalCommandCandidate, dispatchPaletteAiIntent, dispatchPalettePipelineHandoff, resolveAiIntentPreviewItem } from "./ai-assist/command-palette-ai-intent";
import { parseNaturalCommandIntent, type NaturalIntentActionCandidate } from "./ai-assist/natural-command-intent-parser";
import { assistAmbiguousNaturalIntentOnDevice } from "./ai-assist/on-device-intent-assist";
import { CommandPaletteVoiceButton } from "./CommandPaletteVoiceButton";
import { localizePaletteStudioTools } from "./command-palette-tool-labels";
import { localizePaletteCommands } from "./command-palette-copy-en";
import { PALETTE_COMMANDS, PALETTE_MODE_TABS, palettePagesForLocale, PALETTE_STUDIO_TOOLS } from "./command-palette-data";
import { CommandPaletteCommandsGroup, CommandPaletteStudioToolsGroup } from "./command-palette-competitor-ui";
import { CommandPaletteEditorFeatureSection, type PaletteEditorFeature } from "./command-palette-editor-feature-section";
import { CommandPaletteFooter, CommandPaletteLeadSections, CommandPaletteModeTabs, CommandPaletteSearchContext, CommandPaletteTailSections } from "./command-palette-list-sections";
import "./command-palette-motion.css";
import { CommandPalettePreview } from "./command-palette-preview";
import { matchesCommandSearch, rankPaletteCommands, rankPalettePages, rankPaletteStudioTools, scoreCommandSearch } from "./command-palette-search";
import { CommandPaletteUnavailableStudioSection } from "./command-palette-unavailable-section";
import { CommandPaletteWorkflowLauncher } from "./command-palette-workflow-launcher";
import type { StudioIntentRouteMatch } from "@/shared/architecture/studio-feature-graph";
import type { StudioPipelineHandoffAction } from "@/shared/architecture/studio-production-pipeline-orchestrator";
import { inspectStudioCommandExecutionFromPalette, requestStudioCommandExecutionFromPalette, requestStudioCommandSearchFromAppShell, studioCommandSearchBridgeListenerCount } from "@/shared/lib/studio-command-search-bridge";
import type { UnavailableStudioFeatureMatch, UnifiedSearchSection } from "./unified-search";
import { LoadingState } from "./LoadingState";
import type { CommandContext, PaletteMode, PaletteSelectedItem } from "./command-palette-types";
import type { Title } from "@/shared/lib/types";
import { useI18n, useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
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
  const [pendingConfirmation, setPendingConfirmation] = useState<NaturalIntentActionCandidate | null>(null);
  const [onDeviceAssist, setOnDeviceAssist] = useState<{ readonly query: string; readonly candidates: readonly NaturalIntentActionCandidate[] } | null>(null);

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
  const studioTools = useMemo(() => localizePaletteStudioTools(PALETTE_STUDIO_TOOLS, language), [language]);
  const commands = useMemo(() => localizePaletteCommands(PALETTE_COMMANDS, language), [language]);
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

  useEffect(() => {
    playSfx(open ? "open" : "close");
    const previousOverflow = document.body.style.overflow;
    if (open) document.body.style.overflow = "hidden";
    const id = open ? undefined : setTimeout(() => { setQ(""); setMode("all"); setActiveValue(""); setPendingConfirmation(null); setOnDeviceAssist(null); }, 0);
    return () => {
      if (open) document.body.style.overflow = previousOverflow;
      if (id) clearTimeout(id);
    };
  }, [open]);

  const activeMode: PaletteMode = trimmedQ.startsWith(">") ? "commands"
    : trimmedQ.startsWith("@") || trimmedQ.startsWith("#") ? "titles"
    : trimmedQ.startsWith("/") ? "studio"
    : trimmedQ.startsWith("?") ? "shortcuts"
    : mode;

  const { results, isLoading: searchLoading, failed: searchError, retry: retrySearch } = useCommandPaletteTitleSearch({
    open,
    enabled: activeMode === "all" || activeMode === "titles",
    query: effectiveQuery,
    debouncedQuery: debouncedEffectiveQuery,
    tagSearch: isTagPrefix,
  });
  const isSearching = Boolean(effectiveQuery) && (searchSettling || searchLoading);

  // 강좌·도움말·소재 통합 검색은 검색어가 있을 때만 동적 import로 읽는다.
  useEffect(() => {
    const queryToSearch = debouncedTrimmedQ.replace(/^[>@/#?]/, "").trim();
    if (!open || !queryToSearch || (activeMode !== "all" && activeMode !== "commands" && activeMode !== "studio")) {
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
        setUnavailableStudioItems(providers.searchUnavailableStudioFeaturesForDocument(queryToSearch, pathname));
      })
      .catch(() => {
        if (!alive) return;
        setLocalSections([]);
        setUnavailableStudioItems([]);
      });
    return () => { alive = false; };
  }, [debouncedTrimmedQ, open, activeMode]);

  const unifiedCourseItems = localSections.find((section) => section.kind === "courses")?.items ?? [];
  const unifiedHelpItems = localSections.find((section) => section.kind === "help")?.items ?? [];
  const unifiedAssetItems = localSections.find((section) => section.kind === "assets")?.items ?? [];
  const unifiedAssetsMoreHref = localSections.find((section) => section.kind === "assets")?.moreHref;

  // 퍼지 보강(fuse.js)은 첫 검색 키 입력에서만 지연 로드한다.
  useEffect(() => {
    const queryToSearch = debouncedTrimmedQ.replace(/^[>@/#?]/, "").trim();
    if (!open || !queryToSearch) { setFuzzyExtras(EMPTY_FUZZY_EXTRAS); return; }
    let alive = true;
    void import("@/shared/lib/fuzzy-search")
      .then((fuzzy) => {
        if (!alive) return;
        const rankExtras = <T,>(pool: readonly T[], enabled: boolean, matches: (item: T) => boolean, textsOf: (item: T) => readonly string[]): readonly T[] =>
          enabled ? fuzzy.fuzzyRankByTexts(pool.filter((item) => !matches(item)), queryToSearch, textsOf, { limit: 6 }).map((ranked) => ranked.item) : [];
        setFuzzyExtras({
          commands: rankExtras(commands, activeMode === "all" || activeMode === "commands", (c) => matchesCommandSearch(c.title, queryToSearch, c.keywords, c.subtitle), (c) => [c.title, c.subtitle ?? "", ...(c.keywords ?? [])]),
          tools: rankExtras(studioTools, activeMode === "all" || activeMode === "studio", (tool) => matchesCommandSearch(tool.name, queryToSearch, tool.keywords, tool.tip, tool.competitorAliases), (tool) => [tool.name, tool.tip ?? "", ...(tool.keywords ?? []), ...(tool.competitorAliases?.map((a) => a.term) ?? [])]),
          pages: rankExtras(pages, activeMode === "all" || activeMode === "pages", (p) => matchesCommandSearch(p.title, queryToSearch, p.keywords, p.subtitle), (p) => [p.title, p.subtitle ?? "", ...(p.keywords ?? [])]),
        });
      })
      .catch(() => { if (alive) setFuzzyExtras(EMPTY_FUZZY_EXTRAS); });
    return () => { alive = false; };
  }, [debouncedTrimmedQ, open, activeMode, commands, pages, studioTools]);

  useEffect(() => {
    if (!open || effectiveQuery || !recentKey) return;
    let alive = true;
    const controller = new AbortController();
    publicCatalogFetch(`/api/titles?ids=${encodeURIComponent(recentKey)}`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((data: { items?: Title[] }) => {
        if (!alive) return;
        const byId = new Map((data.items ?? []).map((item) => [item.id, item]));
        setRecentTitles(recentKey.split(",").map((id) => byId.get(id)).filter((item): item is Title => Boolean(item)));
      })
      .catch(() => { if (alive) setRecentTitles([]); });
    return () => { alive = false; controller.abort(); };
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
    const command = commands.find((c) => c.id === cmdId);
    if (!command || imeGuard.isComposingNow()) return;
    if (command.destructive) {
      const guarded = parseNaturalCommandIntent(command.title, { limit: 1 }).candidates[0];
      if (guarded) {
        setPendingConfirmation(guarded);
        playSfx("tick");
        return;
      }
    }
    if (!imeGuard.claimExecution({ closesSurface: false })) return;
    command.action(createContext());
  };

  const executeStudioTool = (toolId: string) => {
    const tool = studioTools.find((t) => t.id === toolId);
    if (!tool || imeGuard.isComposingNow()) return;

    const currentPath = typeof window !== "undefined" ? window.location.pathname : "";
    const inStudio = currentPath === "/studio" || currentPath.startsWith("/studio/");
    const isActiveEditorCanvas =
      /^\/studio\/(?:canvas|comic|animation|draft\/[^/]+|p\/[^/]+\/d\/[^/]+)\/?$/u.test(currentPath)
      || /^\/studio\/(?:work|remix)\/[^/]+(?:\/(?:canvas|comic|animation))?\/?$/u.test(currentPath);
    const intent = paletteDrawingIntent(tool.id);
    const destination = intent ? drawingPanelHref(intent) : (tool.actionPath ?? "/studio/canvas");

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
        if (!imeGuard.claimExecution({ closesSurface: false })) return;
        if (!requestStudioCommandExecutionFromPalette(request)) {
          toast(bi("도구가 아직 준비되지 않았어요.", "The tool is not ready yet."), { tone: "default" });
          return;
        }
        imeGuard.markSurfaceClosing();
        toast(formatI18nTemplate(bi("스튜디오 기능 '{name}' 실행됨", "Ran studio feature '{name}'"), { name: tool.name }), { tone: "success" });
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
        toast(bi("편집기 도구 준비가 끝난 뒤 다시 실행해 주세요.", "Editor tools are still loading. Try again in a moment."), { tone: "default" });
        return;
      }

      go(destination);
      return;
    }

    go(destination);
  };

  /** 메뉴 명령은 바로 실행하고, 설정 칸이나 지금 못 쓰는 기능은 편집기 검색으로 이어 이유까지 보여 준다. */
  const runEditorFeature = ({ id, label: koreanLabel, english }: PaletteEditorFeature) => {
    if (imeGuard.isComposingNow() || !imeGuard.claimExecution({ closesSurface: false })) return;
    // 편집기 검색 색인에는 한국어와 영어 이름만 있어, 다른 언어로 번역한 이름을 넘기면 찾지 못한다.
    const label = language === "ko" ? koreanLabel : english?.label ?? koreanLabel;
    const request = { commandId: id, label };
    const accepted = (inspectStudioCommandExecutionFromPalette(request).status === "executable"
      && requestStudioCommandExecutionFromPalette(request))
      || requestStudioCommandSearchFromAppShell({ scope: "all", query: label });
    if (!accepted) {
      toast(bi("도구가 아직 준비되지 않았어요.", "The tool is not ready yet."), { tone: "default" });
      return;
    }
    imeGuard.markSurfaceClosing();
    playSfx("tick");
    onOpenChange(false);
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
  const executeNaturalIntent = (candidate: NaturalIntentActionCandidate, confirmedExplicitly = false) => {
    const ran = dispatchNaturalCommandCandidate({
      candidate,
      effectiveQuery,
      confirmedExplicitly,
      isComposingNow: () => imeGuard.isComposingNow(),
      claimExecution: () => imeGuard.claimExecution(),
      addRecentSearch,
      onRequireConfirmation: (guarded) => setPendingConfirmation(guarded),
      onClearRecentSearches: clearRecentSearches,
      toast,
      playSfx,
      closePalette: () => onOpenChange(false),
      navigate: (href) => router.push(href),
    });
    if (ran) setPendingConfirmation(null);
  };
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
    setPendingConfirmation(null);
    inputRef.current?.focus();
  };

  // Tab keeps its native focus-navigation contract. Arrow keys move within the category tablist.
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (imeGuard.shouldIgnoreKeyDown(e)) {
      e.preventDefault();
      return;
    }
    const control = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>("button, summary") : null;
    if (control && e.currentTarget.contains(control)) {
      // cmdk의 Enter 실행은 결과 선택에만 쓴다. 독립 버튼·접기 제목은 자신의 동작을 한 번 실행한다.
      if (e.key === "Enter" && !e.defaultPrevented) {
        e.preventDefault();
        control.click();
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
    ? rankPaletteCommands(commands, effectiveQuery)
    : [];
  const rankedStudioTools = activeMode === "all" || activeMode === "studio"
    ? rankPaletteStudioTools(studioTools, effectiveQuery)
    : [];
  const rankedPages = activeMode === "all" || activeMode === "pages"
    ? rankPalettePages(pages, effectiveQuery)
    : [];

  const isInitialAllView = !effectiveQuery && activeMode === "all";
  const fuzzySettled = effectiveQuery.length > 0 && effectiveQuery === debouncedTrimmedQ.replace(/^[>@/#?]/, "").trim();
  const visibleCommands = fuzzySettled
    ? [...rankedCommands.map((r) => r.item), ...fuzzyExtras.commands]
    : isInitialAllView
      ? rankedCommands.slice(0, 6).map((r) => r.item)
      : rankedCommands.map((r) => r.item);
  const visibleStudioTools = fuzzySettled && rankedStudioTools.length === 0
    ? fuzzyExtras.tools
    : isInitialAllView
      ? []
      : rankedStudioTools.map((r) => r.item);
  const visiblePages = fuzzySettled
    ? [...rankedPages.map((r) => r.item), ...fuzzyExtras.pages]
    : isInitialAllView
      ? rankedPages.slice(0, 6).map((r) => r.item)
      : rankedPages.map((r) => r.item);
  // 이 탭은 스튜디오 캔버스 단축키만 보여 준다. 페이지 이동과 명령에는 받아 주는 키가 없다.
  const visibleShortcutItems = useMemo(() => {
    if (activeMode !== "shortcuts") return [];
    const tools = studioTools.filter((tool) => tool.shortcutKey);
    if (!effectiveQuery) return tools;
    return tools
      .map((tool) => ({ tool, score: scoreCommandSearch(tool.name, effectiveQuery, [...tool.keywords, tool.shortcutKey, ...tool.shortcutKey.split("+")], tool.tip, tool.competitorAliases) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.tool);
  }, [activeMode, effectiveQuery, studioTools]);
  const toolAliasMatchById = new Map(
    rankedStudioTools.flatMap(({ item, matchedAlias }) => matchedAlias && !item.name.includes(matchedAlias.term)
      ? [[item.id, matchedAlias] as const] : []),
  );
  const parsedNaturalIntent = !matchedPrefix && activeMode === "all" && effectiveQuery.length >= 2
    ? parseNaturalCommandIntent(effectiveQuery, { limit: 3 })
    : null;
  const naturalIntentCandidates: readonly NaturalIntentActionCandidate[] =
    parsedNaturalIntent && onDeviceAssist?.query === effectiveQuery
      ? onDeviceAssist.candidates
      : (parsedNaturalIntent?.candidates ?? []);

  // 결정론 해석이 모호할 때만 기기 내 Gemini Nano를 조용히 보조 호출한다(네트워크 0건).
  useEffect(() => {
    if (!open || matchedPrefix || activeMode !== "all" || effectiveQuery.length < 2 || effectiveQuery !== debouncedEffectiveQuery) return;
    const snapshot = parseNaturalCommandIntent(effectiveQuery, { limit: 3 });
    if (!snapshot.ambiguous || snapshot.isDestructive) return;
    const controller = new AbortController();
    void assistAmbiguousNaturalIntentOnDevice(effectiveQuery, snapshot, { signal: controller.signal }).then((assisted) => {
      if (!controller.signal.aborted && assisted.usedOnDeviceModel) setOnDeviceAssist({ query: effectiveQuery, candidates: assisted.candidates });
    });
    return () => controller.abort();
  }, [open, matchedPrefix, activeMode, effectiveQuery, debouncedEffectiveQuery]);

  const topNaturalIntent = naturalIntentCandidates[0] ?? null;
  const topCommandScore = rankedCommands[0]?.score ?? 0;
  const topStudioToolScore = rankedStudioTools[0]?.score ?? 0;
  const naturalIntentTakesPriority = Boolean(
    topNaturalIntent && (
      topNaturalIntent.requiresConfirmation
      || (topNaturalIntent.score >= 45 && topNaturalIntent.score >= Math.max(topCommandScore, topStudioToolScore))
    ),
  );
  const toolsBeforeCommands = effectiveQuery.length > 0 && visibleStudioTools.length > 0 && (visibleCommands.length === 0 || topStudioToolScore > topCommandScore);
  const directTitlesSet = new Set([
    ...visibleCommands.map((item) => item.title),
    ...visibleStudioTools.map((item) => item.name),
  ]);
  // 편집기를 다 불러왔으면 편집기 기능은 못 쓰는 것이 아니라 여기서 바로 열 수 있다.
  const editorReady = studioCommandSearchBridgeListenerCount() > 0;
  const shownCommandIds = new Set(visibleStudioTools.map((tool) => tool.studioCommandId));
  const visibleEditorFeatures = fuzzySettled
    ? unavailableStudioItems.filter((item) => !directTitlesSet.has(item.label) && !shownCommandIds.has(item.id))
    : [];
  const firstEditorFeature = editorReady ? visibleEditorFeatures[0] : undefined;
  const firstRankedValue = activeMode === "shortcuts"
    ? visibleShortcutItems[0]?.id ?? ""
    : naturalIntentTakesPriority && topNaturalIntent
      ? `ai-intent-${topNaturalIntent.id}`
      : toolsBeforeCommands
        ? visibleStudioTools[0]?.id ?? ""
        : visibleCommands[0]?.id ?? visibleStudioTools[0]?.id
          ?? (firstEditorFeature ? `editor-feature-${firstEditorFeature.id}` : results[0] ? `title-${results[0].id}` : visiblePages[0]?.id ?? "");

  useEffect(() => {
    if (!open || !effectiveQuery || !firstRankedValue) return;
    setActiveValue(firstRankedValue);
  }, [open, effectiveQuery, activeMode, firstRankedValue]);

  let selectedItem: PaletteSelectedItem = null;
  if (activeValue.startsWith("ai-intent-")) {
    selectedItem = resolveAiIntentPreviewItem(activeValue.slice(10), naturalIntentCandidates, studioTools, commands, pages);
  } else if (activeValue.startsWith("title-")) {
    const titleId = activeValue.replace("title-", "");
    const found = results.find((r) => r.id === titleId) || recentTitles.find((r) => r.id === titleId);
    if (found) selectedItem = { type: "title", title: found };
  } else if (activeValue.startsWith("cmd-")) {
    const found = commands.find((c) => c.id === activeValue);
    if (found) selectedItem = { type: "command", command: found };
  } else if (activeValue.startsWith("tool-")) {
    const found = studioTools.find((t) => t.id === activeValue);
    if (found) selectedItem = { type: "studio-tool", tool: found };
  } else if (activeValue.startsWith("page-")) {
    const found = pages.find((p) => p.id === activeValue);
    if (found) selectedItem = { type: "page", page: found };
  } else if (activeValue.startsWith("recent-query-")) {
    const query = activeValue.replace("recent-query-", "");
    selectedItem = { type: "recent-query", query };
  }

  if (!selectedItem && !/^(?:remove-recent-query|unavailable-studio|editor-feature)-/u.test(activeValue)) {
    if (activeMode === "shortcuts" && visibleShortcutItems.length > 0) {
      selectedItem = { type: "studio-tool", tool: visibleShortcutItems[0]! };
    } else if (naturalIntentTakesPriority && topNaturalIntent) {
      selectedItem = resolveAiIntentPreviewItem(topNaturalIntent.id, naturalIntentCandidates, studioTools, commands, pages);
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
    && naturalIntentCandidates.length === 0 && results.length === 0 && visibleCommands.length === 0
    && visibleStudioTools.length === 0 && visibleEditorFeatures.length === 0
    && visiblePages.length === 0 && visibleShortcutItems.length === 0
    && unifiedCourseItems.length === 0 && unifiedHelpItems.length === 0 && unifiedAssetItems.length === 0,
  );

  const handleExecuteSelected = () => {
    const activeNaturalIntent = activeValue.startsWith("ai-intent-")
      ? naturalIntentCandidates.find((candidate) => `ai-intent-${candidate.id}` === activeValue) ?? null
      : selectedItem?.type === "natural-intent"
        ? selectedItem.candidate
        : null;
    if (activeNaturalIntent) { executeNaturalIntent(activeNaturalIntent); return; }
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

  const editorFeatureSection = editorReady
    ? <CommandPaletteEditorFeatureSection features={visibleEditorFeatures} onRun={runEditorFeature} />
    : <CommandPaletteUnavailableStudioSection items={visibleEditorFeatures} query={effectiveQuery} onNavigate={go} />;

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
        className="command-palette-scrim absolute inset-0 bg-scrim/75"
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
        className="pf-popup-open command-palette-surface relative flex max-h-[calc(100dvh-1.5rem)] min-w-0 w-full max-w-4xl flex-col overflow-hidden border border-line-strong bg-panel [word-break:keep-all] sm:max-h-[calc(100dvh-12dvh)]"
      >
        <div className="command-palette-search-row flex shrink-0 items-center gap-2 border-b border-line px-3 py-2 sm:px-4">
          <Search size={18} className="text-accent shrink-0" aria-hidden="true" />
          {activePrefix && (
            <span className="hidden items-center gap-1 rounded border border-accent/40 bg-accent-soft px-1.5 py-0.5 font-mono text-xs font-semibold text-accent sm:flex">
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
              setPendingConfirmation(null);
            }}
            placeholder={bi("작품, 작가, 도구 검색", "Find titles, creators or tools")}
            className="h-11 min-w-0 flex-1 bg-transparent px-2.5 text-base text-fg outline-none placeholder:text-fg-3"
          />
          <CommandPaletteVoiceButton
            open={open}
            language={language}
            onTranscript={(transcript) => { setQ(transcript); setMode("all"); setActiveValue(""); setPendingConfirmation(null); inputRef.current?.focus(); }}
          />
          {q && (
            <button
              type="button"
              onClick={() => { setQ(""); setActiveValue(""); setPendingConfirmation(null); inputRef.current?.focus(); }}
              aria-label={bi("검색어 지우기", "Clear search")}
              className="flex size-11 shrink-0 items-center justify-center rounded-xl text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              title={bi("검색어 지우기", "Clear search")}
            >
              <Delete size={18} aria-hidden="true" />
            </button>
          )}
          <kbd className="hidden rounded-md border border-line bg-card px-2 py-0.5 font-mono text-xs font-medium text-fg-3 sm:block">ESC</kbd>
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => { playSfx("close"); onOpenChange(false); }}
            className="grid size-11 shrink-0 place-items-center rounded-lg text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <X size={19} aria-hidden="true" />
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
              <CommandPaletteConfirmationBanner
                candidate={pendingConfirmation}
                onConfirm={(candidate) => executeNaturalIntent(candidate, true)}
                onCancel={() => {
                  setPendingConfirmation(null);
                  inputRef.current?.focus();
                }}
              />
              {effectiveQuery && isSearching && <LoadingState label={t("common.loading.search")} className="px-4 py-12" />}
              {!effectiveQuery && activeMode === "all" && !isTagPrefix && (
                <CommandPaletteWorkflowLauncher
                  open={open}
                  onNavigate={go}
                  onSelectWorkflow={executeAiIntent}
                  onSelectPipelineHandoff={executePipelineHandoff}
                />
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
            </div>
            <Command.List label={bi("검색 결과", "Search results")} aria-busy={isSearching || undefined}>
              <CommandPaletteLeadSections
                effectiveQuery={effectiveQuery} isTagPrefix={isTagPrefix} activeMode={activeMode}
                recentSearches={recentSearches} recentTitles={recentTitles}
                onSelectQuery={(selected) => { setQ(selected); setMode("titles"); }}
                onRemoveRecentSearch={removeRecentSearch} onNavigate={go}
              />
              {naturalIntentTakesPriority && (
                <CommandPaletteAiIntentSection query={effectiveQuery} matches={naturalIntentCandidates} onExecuteIntent={executeNaturalIntent} />
              )}

              {toolsBeforeCommands ? (
                <>
                  <CommandPaletteStudioToolsGroup tools={visibleStudioTools} aliasMatchById={toolAliasMatchById} onSelectTool={executeStudioTool} />
                  <CommandPaletteCommandsGroup commands={visibleCommands} onSelectCommand={executeCommand} />
                  {editorFeatureSection}
                </>
              ) : (
                <>
                  <CommandPaletteCommandsGroup commands={visibleCommands} onSelectCommand={executeCommand} />
                  {editorFeatureSection}
                  <CommandPaletteStudioToolsGroup tools={visibleStudioTools} aliasMatchById={toolAliasMatchById} onSelectTool={executeStudioTool} />
                </>
              )}

              {!naturalIntentTakesPriority && (
                <CommandPaletteAiIntentSection query={effectiveQuery} matches={naturalIntentCandidates} onExecuteIntent={executeNaturalIntent} />
              )}

              <CommandPaletteTailSections
                activeMode={activeMode} effectiveQuery={effectiveQuery} visibleShortcutItems={visibleShortcutItems}
                results={results} unifiedCourseItems={unifiedCourseItems} unifiedHelpItems={unifiedHelpItems}
                unifiedAssetItems={unifiedAssetItems} unifiedAssetsMoreHref={unifiedAssetsMoreHref} visiblePages={visiblePages}
                onExecuteStudioTool={executeStudioTool} onNavigate={go}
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
