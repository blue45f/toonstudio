import { panelStatusText } from "./studio-panel-primary-status-i18n";
import { r4CreatorStatusText } from "./r4-cat1-status-i18n";
/**
 * 통합 Command Search — 스튜디오 F1 / ⌘K 단일 검색 표면.
 * CSP · Photoshop · SketchUp · Krita · Procreate 용어 별칭을 지원한다.
 */

import { Ban, ChevronRight, HelpCircle, Play, Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { usePaletteImeGuard } from "@/shared/lib/palette-ime-guard";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import "@/shared/components/command-palette-motion.css";

import { STUDIO_ICON_SIZE, STUDIO_ICON_STROKE, studioChromeIconClass } from "./workspace/chrome-ui";
import { StudioSearchQuickPin } from "./workspace/StudioSearchQuickPin";
import { StudioCommandSearchBeginnerGuide } from "./planning/StudioCommandSearchBeginnerGuide";
import { StudioCommandSearchProResult } from "./planning/StudioCommandSearchProResult";
import { filterExpandedTools } from "./studio-cuttoon-editor/studio-expanded-tools-catalog";
import { StudioCommandSearchOptionUnavailableMeta, StudioCommandSearchUnavailableCallout } from "./planning/StudioCommandSearchUnavailableGuidance";
import {
  executeStudioSearchAlternative, resolveStudioSearchEntryUnavailability,
  type StudioSearchAlternativeIntent, type StudioSearchUnavailabilityGuidance,
} from "./planning/studio-command-search-unavailability";
import { STUDIO_COMMAND_PLAIN_KOREAN_LABELS, useStudioSearchCommandBindings, useStudioSearchIndex } from "./planning/studio-command-search-bindings";
import type { StudioCommandExecutionBinding } from "./hardware/command-execution-registry";
import {
  STUDIO_SEARCH_SECTION_LABELS, STUDIO_SEARCH_SECTION_ORDER, searchStudio,
  type StudioSearchEntry, type StudioSearchIndex, type StudioSearchKind, type StudioSearchOutcome, type StudioSearchResult,
} from "./studio-command-search";
import { getStudioShortcuts, studioShortcutFor, subscribeStudioShortcuts } from "./shortcuts/studio-command-shortcut";
import { studioSearchCopy, type StudioSearchBilingual } from "./planning/studio-command-search-copy";
import {
  StudioCommandLauncherChips, StudioCommandShortcutBadge,
  type StudioCommandRecentItem, type StudioCommandStageId,
} from "./planning/StudioCommandLauncherChips";
import { handleStudioCommandSearchScopeKey } from "./planning/studio-command-search-scope-keyboard";
import {
  STUDIO_COMMAND_SEARCH_SCOPE_KINDS, STUDIO_COMMAND_SEARCH_SCOPE_LABELS, STUDIO_COMMAND_SEARCH_SCOPES,
  type StudioCommandSearchScope,
} from "./hardware/command-search-scope";
import type { StudioInspectorFocusTarget } from "./studio-inspector-focus";
import type { StudioInspectorRoute } from "./studio-inspector-layout";
import type { StudioInspectorActionContext } from "./inspector/studio-inspector-actions";

export type StudioCommandSearchCloseReason = "dismiss" | "action";

export interface StudioCommandSearchDialogProps {
  open: boolean;
  onClose: (reason?: StudioCommandSearchCloseReason) => void;
  onOpenProTools?: (query: string) => void;
  /** 인스펙터 라우트로 이동. 없으면 그 행은 이동한다고 광고하지 않는다. */
  onNavigateInspector?: (
    route: StudioInspectorRoute,
    focusTarget?: StudioInspectorFocusTarget,
  ) => void;
  /** 튜토리얼 허브 열기. */
  onOpenTutorial?: (tutorialId: string) => void;
  /** 그리기 팔레트 펼치기. */
  onExpandPalette?: (paletteId: "sub-tools" | "tool-properties") => void;
  /**
   * 명령 도움말 열기. 첫 인자는 Wave A 카탈로그의 `helpNodeId`, 둘째는 그 노드가
   * 딸린 **카탈로그 명령 id** 다 — 도움말 표면이 실제로 렌더할 수 있는 것은
   * 카탈로그 명령뿐이라(`buildStudioToolHelp`) 이 콜백은 명령 행에서만 불린다.
   * 소비자가 없으면 명령 행은 "도움말"이라고 광고하지 않는다.
   */
  onOpenHelp?: (helpNodeId: string, commandId: string) => void;
  /** Live Inspector context keeps selection-only search results honest. */
  inspectorContext?: StudioInspectorActionContext;
  /**
   * 첫 범위. 인스펙터의 찾기는 '현재 패널'로 열고, F1·메뉴·모바일 도크는 '전체'로 연다.
   * 화면당 검색 표면은 하나이고(감사 §5.5) 진입점은 범위만 고른다.
   */
  initialScope?: StudioCommandSearchScope;
  /** 다른 부분 검색 표면(예: 전체 도구)에서 검색어를 유지한 채 넘겨줄 때 사용. */
  initialQuery?: string;
}

export type { StudioCommandSearchScope } from "./hardware/command-search-scope";

const SCOPE_LABELS = STUDIO_COMMAND_SEARCH_SCOPE_LABELS;

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

function resultKey(result: StudioSearchResult): string {
  return `${result.entry.kind}:${result.entry.id}`;
}

/* ------------------------------------------------------------ activation */

/**
 * 행 하나가 **실제로** 할 수 있는 일.
 *
 * 감사가 잡은 결함은 "결과를 실행할 수 없다"가 아니라 **"실행할 수 없는데
 * 실행한다고 적혀 있다"** 였다. 푸터는 언제나 `Enter 실행` 이라고 말했지만
 * 명령 행(코퍼스의 대부분)의 활성화 분기는 소비자가 없는 옵셔널 콜백 하나뿐이라
 * 조용히 no-op 이었다. 그래서 이 모듈은 능력을 먼저 계산하고 배지·푸터·비활성
 * 표시를 전부 그 계산에서 파생시킨다 — **배선이 없으면 광고도 없다.**
 */
export type StudioCommandSearchActionKind = "execute" | "inspector" | "palette" | "tutorial" | "help" | "none";

export interface StudioCommandSearchAction {
  kind: StudioCommandSearchActionKind;
  /** 행 오른쪽 배지 — "이 행에서 Enter 를 누르면 무엇이 되는가". */
  badge: string;
  /** 푸터가 `Enter ` 뒤에 붙이는 문구. */
  hint: string;
}

/** 소비자가 실제로 넘겨 준 핸들러 집합. */
export interface StudioCommandSearchHandlerAvailability {
  inspector: boolean; palette: boolean; tutorial: boolean; help: boolean;
}

const noAction = (): StudioCommandSearchAction => Object.freeze({
  kind: "none",
  badge: "열 수 없음",
  hint: r4CreatorStatusText("r4cat1.creator.commandSearch.noActionHint", "이 항목은 아직 검색에서 열 수 없어요"),
});

const SELECTION_REQUIRED_ACTION: StudioCommandSearchAction = Object.freeze({
  kind: "none", badge: "선택 필요", hint: "캔버스에서 요소를 먼저 선택하세요",
});

function studioCommandSearchAction(
  entry: StudioSearchEntry,
  available: StudioCommandSearchHandlerAvailability,
  _inspectorContext: StudioInspectorActionContext | undefined,
  commandBindings: ReadonlyMap<string, StudioCommandExecutionBinding>,
  unavailability: StudioSearchUnavailabilityGuidance | null,
): StudioCommandSearchAction {
  if (unavailability) {
    if (unavailability.badge === "선택 필요") return { ...SELECTION_REQUIRED_ACTION, hint: unavailability.footerHint };
    if (unavailability.badge === "사용 불가") {
      return {
        kind: "none",
        badge: panelStatusText("studio.panelStatus.commandSearch.unavailableBadge", "사용 불가"),
        hint: unavailability.footerHint || panelStatusText("studio.panelStatus.commandSearch.unavailableHint", "현재 상태에서는 이 명령을 사용할 수 없어요"),
      };
    }
    return noAction();
  }
  const target = entry.target;
  switch (target.type) {
    case "inspector": return available.inspector ? { kind: "inspector", badge: "이동", hint: "인스펙터로 이동" } : noAction();
    case "palette": return available.palette ? { kind: "palette", badge: "펼치기", hint: "팔레트 펼치기" } : noAction();
    case "tutorial": return available.tutorial ? { kind: "tutorial", badge: "튜토리얼", hint: "튜토리얼 열기" } : noAction();
    case "command": {
      const binding = commandBindings.get(target.commandId);
      if (binding && !binding.disabled) return { kind: "execute", badge: "실행", hint: "명령 실행" };
      return available.help ? { kind: "help", badge: "도움말", hint: "도움말 열기" } : noAction();
    }
    default: return noAction();
  }
}

const ACTION_ICON: Readonly<Record<StudioCommandSearchActionKind, typeof ChevronRight>> = Object.freeze({
  execute: Play, inspector: ChevronRight, palette: ChevronRight, tutorial: ChevronRight, help: HelpCircle, none: Ban,
});

const VENDOR_LABEL: Readonly<Record<string, string>> = Object.freeze({
  csp: "Clip Studio", photoshop: "Photoshop", sketchup: "SketchUp", krita: "Krita", procreate: "Procreate",
});

function matchNote(result: StudioSearchResult, otherName: string): string | null {
  if (!result.matchedAlias) return null;
  const vendorLabel = VENDOR_LABEL[result.matchedAlias.vendor] ?? otherName;
  return `${vendorLabel} "${result.matchedAlias.term}"`;
}

const VENDOR_PILL_TONE: Readonly<Record<string, string>> = Object.freeze({
  csp: "border-accent/45 bg-accent-soft text-accent",
  photoshop: "border-cool/45 bg-cool/15 text-cool",
  sketchup: "border-warn/45 bg-warn/15 text-warn",
  procreate: "border-good/45 bg-good-soft text-good",
});

const STAGE_ENTRY_IDS: Readonly<Record<Exclude<StudioCommandStageId, "all">, readonly string[]>> = Object.freeze({
  draw: ["tool.pen", "tool.eraser", "tool.fill", "property.stroke-stabilization", "panel.brush-studio", "property.color-fill-assist", "view.symmetry-guide", "view.flip-horizontal"],
  layer: ["layer.new-raster", "panel.layer-list", "property.layer-mask", "layer.clipping-mask", "property.blend-mode", "property.opacity", "layer.duplicate", "layer.merge-down"],
  balloon: ["text.add-balloon", "tool.lettering", "insert.text", "section.element.bubble", "section.element.typography-appearance", "text.dialogue-batch", "text.dialogue-translate", "insert.cut-tools"],
  export: ["file.save-draft", "file.export", "file.publish-preflight", "file.publish-package", "file.rights-manifest", "file.checkpoints", "inspector.publish", "comic.scroll-preview"],
});

const studioCommandDisplayLabel = (bt: StudioSearchBilingual, entry: Pick<StudioSearchEntry, "id" | "label" | "labelEn">) =>
  bt(STUDIO_COMMAND_PLAIN_KOREAN_LABELS[entry.id] ?? entry.label, entry.labelEn ?? entry.label);

const MAX_RECENT_COMMANDS = 3;
let recentCommandIds: readonly string[] = Object.freeze([]);
const recentListeners = new Set<() => void>();
const emitRecent = () => { for (const listener of recentListeners) listener(); };
const recordRecentStudioCommand = (entryId: string) => {
  if (!entryId) return;
  recentCommandIds = Object.freeze([entryId, ...recentCommandIds.filter((id) => id !== entryId)].slice(0, MAX_RECENT_COMMANDS));
  emitRecent();
};
const clearRecentStudioCommands = () => {
  if (recentCommandIds.length === 0) return;
  recentCommandIds = Object.freeze([]);
  emitRecent();
};
const subscribeRecentStudioCommands = (listener: () => void) => { recentListeners.add(listener); return () => recentListeners.delete(listener); };
const getRecentStudioCommandIds = () => recentCommandIds;

function buildStageStudioSearchOutcome(
  stage: Exclude<StudioCommandStageId, "all">, index: StudioSearchIndex, kinds: readonly StudioSearchKind[] | null,
): StudioSearchOutcome {
  const byId = new Map(index.entries.map((entry) => [entry.id, entry]));
  const byKind = new Map<StudioSearchKind, StudioSearchResult[]>();
  STAGE_ENTRY_IDS[stage].forEach((entryId, offset) => {
    const entry = byId.get(entryId);
    if (!entry || (kinds && !kinds.includes(entry.kind))) return;
    const row: StudioSearchResult = { entry, score: 100 - offset, matchedOn: "label" };
    const bucket = byKind.get(entry.kind);
    if (bucket) bucket.push(row);
    else byKind.set(entry.kind, [row]);
  });
  const sections = STUDIO_SEARCH_SECTION_ORDER.flatMap((kind) => {
    const results = byKind.get(kind);
    return results?.length ? [{ kind, label: STUDIO_SEARCH_SECTION_LABELS[kind], results, matched: results.length, truncated: false }] : [];
  });
  const totalShown = sections.reduce((sum, section) => sum + section.results.length, 0);
  return { query: "", sections, totalShown, totalMatched: totalShown, truncated: false };
}

export function StudioCommandSearchDialog({
  open, onClose, onOpenProTools, onNavigateInspector, onOpenTutorial, onExpandPalette, onOpenHelp,
  inspectorContext, initialScope = "all", initialQuery = "",
}: StudioCommandSearchDialogProps) {
  const titleId = useId(), inputId = useId(), listboxId = useId(), scopeGroupId = useId();
  const bt = useBilingual("studio.commandSearch");
  const say = (text: string) => studioSearchCopy(bt, text);
  const [query, setQuery] = useState(initialQuery);
  const [scope, setScope] = useState<StudioCommandSearchScope>(initialScope);
  const [stage, setStage] = useState<StudioCommandStageId>("all");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const imeGuard = usePaletteImeGuard(open);
  const commandExecutionBindings = useStudioSearchCommandBindings();
  const recentCommandIds = useSyncExternalStore(subscribeRecentStudioCommands, getRecentStudioCommandIds, getRecentStudioCommandIds);
  const shortcuts = useSyncExternalStore(subscribeStudioShortcuts, getStudioShortcuts, getStudioShortcuts);
  const searchIndex = useStudioSearchIndex(commandExecutionBindings);
  const scopeKinds = STUDIO_COMMAND_SEARCH_SCOPE_KINDS[scope];
  const emptyQuery = query.trim().length === 0;
  const outcome: StudioSearchOutcome = useMemo(
    () => (emptyQuery && stage !== "all"
      ? buildStageStudioSearchOutcome(stage, searchIndex, scopeKinds)
      : searchStudio(query, scopeKinds ? { kinds: scopeKinds } : {}, searchIndex)),
    [emptyQuery, query, scopeKinds, searchIndex, stage],
  );
  /** 좁힌 범위에서 아무것도 안 맞을 때 전체에서는 몇 건이 맞는지 계산한다(감사 §5.5). */
  const fallbackOutcome: StudioSearchOutcome | null = useMemo(
    () => (scopeKinds && query.trim().length > 0 && outcome.totalMatched === 0 ? searchStudio(query, {}, searchIndex) : null),
    [outcome.totalMatched, query, scopeKinds, searchIndex],
  );
  const available = useMemo<StudioCommandSearchHandlerAvailability>(
    () => ({ inspector: Boolean(onNavigateInspector), palette: Boolean(onExpandPalette), tutorial: Boolean(onOpenTutorial), help: Boolean(onOpenHelp) }),
    [onExpandPalette, onNavigateInspector, onOpenHelp, onOpenTutorial],
  );

  /**
   * 구획 구조를 유지한 채 행마다 평면 인덱스·option id·실제 능력을 미리 붙인다.
   * `aria-activedescendant` 가 가리킬 id 와 `data-active` 가 붙을 행이 같은 곳에서
   * 나와야 둘이 어긋나지 않는다.
   */
  const grouped = useMemo(() => {
    const groups: {
      section: (typeof outcome.sections)[number];
      rows: readonly {
        result: StudioSearchResult; index: number; optionId: string;
        action: StudioCommandSearchAction; unavailability: StudioSearchUnavailabilityGuidance | null;
      }[];
    }[] = [];
    let consumed = 0;
    const allowHref = typeof window !== "undefined";
    for (const section of outcome.sections) {
      const base = consumed;
      groups.push({
        section,
        rows: section.results.map((result, offset) => {
          const unavailability = resolveStudioSearchEntryUnavailability(
            result.entry, available, inspectorContext, commandExecutionBindings, { allowNavigationHrefFallback: allowHref },
          );
          return {
            result, index: base + offset, optionId: `${listboxId}-option-${base + offset}`, unavailability,
            action: studioCommandSearchAction(result.entry, available, inspectorContext, commandExecutionBindings, unavailability),
          };
        }),
      });
      consumed = base + section.results.length;
    }
    return groups;
  }, [available, commandExecutionBindings, inspectorContext, listboxId, outcome]);

  const flat = useMemo(() => grouped.flatMap((group) => group.rows), [grouped]);
  const proQuery = query.trim();
  const proMatches = useMemo(() => {
    if (!open || !onOpenProTools || (scope !== "all" && scope !== "command") || !proQuery) return [];
    if (outcome.totalMatched && proQuery.length < 2) return [];
    const cards = filterExpandedTools({ categoryId: "all", query: proQuery });
    if (outcome.totalMatched && !cards.some((card) => card.matchedField === "label" || card.matchedField === "alias")) return [];
    return cards;
  }, [onOpenProTools, open, outcome.totalMatched, proQuery, scope]);
  const showProMatches = useCallback(() => onOpenProTools?.(proQuery), [onOpenProTools, proQuery]);
  const proOnly = flat.length === 0 && proMatches.length > 0;
  const activeRow = flat[activeIndex];
  const calloutRow = activeRow?.unavailability ? activeRow : flat.find((row) => row.unavailability !== null);
  const calloutGuidance = calloutRow?.unavailability ?? null;

  const recentItems = useMemo<readonly StudioCommandRecentItem[]>(() => {
    if (!emptyQuery || recentCommandIds.length === 0) return [];
    const byId = new Map(searchIndex.entries.map((entry) => [entry.id, entry]));
    return recentCommandIds.flatMap((id) => {
      const entry = byId.get(id);
      if (!entry) return [];
      const unavailability = resolveStudioSearchEntryUnavailability(
        entry, available, inspectorContext, commandExecutionBindings, { allowNavigationHrefFallback: typeof window !== "undefined" },
      );
      const action = studioCommandSearchAction(entry, available, inspectorContext, commandExecutionBindings, unavailability);
      const rawShortcut = studioShortcutFor(entry.id, shortcuts, entry.shortcut);
      return [{
        result: { entry, score: 100, matchedOn: "label" },
        label: studioCommandDisplayLabel(bt, entry),
        ...(rawShortcut ? { shortcut: studioSearchCopy(bt, rawShortcut) } : {}),
        inert: action.kind === "none",
      }];
    });
  }, [available, bt, commandExecutionBindings, emptyQuery, inspectorContext, recentCommandIds, searchIndex, shortcuts]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, scope, stage]);

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery);
    setScope(initialScope);
    setStage("all");
    const raf = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [initialQuery, initialScope, open]);

  // 활성 행을 시야에 유지한다. 포커스는 combobox 에 남으므로 브라우저가 자동으로
  // 스크롤해 주지 않는다 — activedescendant 패턴에서는 우리가 해야 한다.
  useEffect(() => {
    if (!open || !activeRow) return;
    const node = document.getElementById(activeRow.optionId);
    node?.scrollIntoView?.({ block: "nearest" });
  }, [activeRow, open]);

  const runAlternative = useCallback((intent: StudioSearchAlternativeIntent) => {
    if (!imeGuard.claimExecution()) return;
    executeStudioSearchAlternative(intent, {
      commandBindings: commandExecutionBindings, onCloseAction: () => onClose("action"),
      onNavigateInspector, onExpandPalette, onOpenHelp, onOpenTutorial,
    });
  }, [commandExecutionBindings, imeGuard, onClose, onExpandPalette, onNavigateInspector, onOpenHelp, onOpenTutorial]);

  const activate = useCallback((result: StudioSearchResult) => {
    const target = result.entry.target;
    const unavailability = resolveStudioSearchEntryUnavailability(
      result.entry, available, inspectorContext, commandExecutionBindings, { allowNavigationHrefFallback: typeof window !== "undefined" },
    );
    const action = studioCommandSearchAction(result.entry, available, inspectorContext, commandExecutionBindings, unavailability);
    const finishAction = () => { recordRecentStudioCommand(result.entry.id); onClose("action"); };
    switch (action.kind) {
      case "inspector": {
        if (target.type !== "inspector" || !imeGuard.claimExecution()) return;
        const route: StudioInspectorRoute = {
          primary: target.primary,
          ...(target.image ? { image: target.image } : {}),
          ...(target.document ? { document: target.document } : {}),
        };
        if (target.focusTarget) onNavigateInspector?.(route, target.focusTarget);
        else onNavigateInspector?.(route);
        finishAction();
        return;
      }
      case "tutorial":
        if (target.type !== "tutorial" || !imeGuard.claimExecution()) return;
        onOpenTutorial?.(target.tutorialId);
        finishAction();
        return;
      case "palette":
        if (target.type !== "palette" || !imeGuard.claimExecution()) return;
        onExpandPalette?.(target.paletteId);
        finishAction();
        return;
      case "execute": {
        if (target.type !== "command") return;
        const binding = commandExecutionBindings.get(target.commandId);
        if (!binding || binding.disabled || !imeGuard.claimExecution()) return;
        binding.execute();
        finishAction();
        return;
      }
      case "help":
        if (target.type !== "command" || !imeGuard.claimExecution()) return;
        onOpenHelp?.(result.entry.helpNodeId, target.commandId);
        finishAction();
        return;
      default:
        return;
    }
  }, [available, commandExecutionBindings, imeGuard, inspectorContext, onClose, onExpandPalette, onNavigateInspector, onOpenHelp, onOpenTutorial]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (imeGuard.shouldIgnoreKeyDown(event)) {
        if (event.key === "Enter" || event.key === "Escape") event.preventDefault();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (handleStudioCommandSearchScopeKey(event, setScope)) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (flat.length === 0) return;
        if (document.activeElement !== inputRef.current) inputRef.current?.focus();
        setActiveIndex((previous) => {
          const step = event.key === "ArrowDown" ? 1 : -1;
          return (previous + step + flat.length) % flat.length;
        });
        return;
      }
      if (event.key === "Enter") {
        if (proOnly && document.activeElement === inputRef.current) {
          event.preventDefault();
          showProMatches();
          return;
        }
        if (event.altKey && calloutGuidance?.alternatives[0]) {
          event.preventDefault();
          runAlternative(calloutGuidance.alternatives[0]);
          return;
        }
        const row = flat[activeIndex];
        if (row && document.activeElement === inputRef.current) {
          event.preventDefault();
          activate(row.result);
        } else if (row && !document.activeElement?.closest("button")) {
          event.preventDefault();
          activate(row.result);
        }
        return;
      }
      if (event.key !== "Tab") return;
      // aria-modal 계약을 지키는 포커스 트랩. 감사 §2.9 가 온로드 모달에서
      // 트랩 부재를 심각 결함으로 판정했으므로 새 모달은 처음부터 가둔다.
      const root = dialogRef.current;
      if (!root) return;
      // 결과 행은 `role="option"` + `tabIndex=-1` 이라 탭 순서에 없다(콤보박스
      // 계약). 트랩 후보에서도 같은 기준으로 빼지 않으면 Tab 이 옵션에 갇힌다.
      const focusables = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (node) => node.tabIndex >= 0,
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [activate, activeIndex, calloutGuidance, flat, imeGuard, onClose, proOnly, runAlternative, showProMatches],
  );

  // 키 처리는 JSX prop 대신 노드 리스너로 건다. `role="dialog"` 컨테이너는
  // 비인터랙티브 요소라 핸들러를 prop 으로 붙이면 a11y 규칙에 걸린다.
  // lazy 창의 DOM이 준비된 커밋부터 키를 받는다. passive effect를 기다리면 먼저 열린 화면에서 Escape가 샐 수 있다.
  useLayoutEffect(() => {
    const node = dialogRef.current;
    if (!open || !node) return;
    // F1이 인스펙터를 연 직후에는 검색 입력보다 패널 제목이 먼저 초점을 받을 수 있다.
    // 그 전이 동안에도 맨 위 검색의 첫 Escape를 받고, 별도 대화상자의 키는 남겨 둔다.
    const dismissBeforeFocus = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || imeGuard.shouldIgnoreKeyDown(event) || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof Node && node.contains(target)) return;
      if (target instanceof Element && target.closest('[role="dialog"], dialog[open]')) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    node.addEventListener("keydown", onKeyDown);
    window.addEventListener("keydown", dismissBeforeFocus, true);
    return () => {
      node.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keydown", dismissBeforeFocus, true);
    };
  }, [imeGuard, open, onClose, onKeyDown]);

  if (!open || typeof document === "undefined") return null;

  const hasResults = flat.length > 0;
  const footerHint = hasResults
    ? formatI18nTemplate(say("↑↓ 이동 · Enter {action} · Esc 닫기"), { action: say(activeRow?.action.hint ?? "열기") })
    : proOnly ? bt("Enter 전문 도구에서 보기 · Esc 닫기", "Enter View in pro tools · Esc Close") : say("Esc 닫기");

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center bg-canvas/60 px-4 pt-[12dvh]"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[70dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-line-strong bg-panel shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={STUDIO_ICON_SIZE.context} strokeWidth={STUDIO_ICON_STROKE} aria-hidden className={studioChromeIconClass({ tone: "muted" })} />
          <h2 id={titleId} className="sr-only">{say("기능·설정 찾기")}</h2>
          <input
            ref={inputRef}
            id={inputId}
            type="search"
            role="combobox"
            aria-labelledby={titleId}
            aria-autocomplete="list"
            aria-expanded={hasResults}
            aria-controls={listboxId}
            {...(activeRow ? { "aria-activedescendant": activeRow.optionId } : {})}
            value={query}
            autoComplete="off"
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={bt("도구나 기능 이름으로 찾기", "Search by tool or feature name")}
            className="min-h-11 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-3"
          />
          <button
            type="button"
            onClick={() => onClose()}
            title={say("닫기 (Esc)")}
            className="flex size-11 shrink-0 items-center justify-center rounded-lg text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <X size={STUDIO_ICON_SIZE.context} strokeWidth={STUDIO_ICON_STROKE} aria-hidden className={studioChromeIconClass({ tone: "default" })} />
            <span className="sr-only">{say("검색 닫기")}</span>
          </button>
        </div>

        <div
          role="radiogroup"
          aria-label={say("검색 범위")}
          id={scopeGroupId}
          data-studio-command-search-scope={scope}
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-line px-3 py-1.5"
        >
          {STUDIO_COMMAND_SEARCH_SCOPES.map((candidate) => {
            const checked = candidate === scope;
            return (
              <button
                key={candidate}
                type="button"
                role="radio"
                aria-checked={checked}
                tabIndex={checked ? 0 : -1}
                data-scope={candidate}
                onClick={() => setScope(candidate)}
                className={`min-h-11 shrink-0 rounded-lg border px-3 text-xs font-semibold whitespace-nowrap transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  checked
                    ? "border-fg-2 bg-raised text-fg"
                    : "border-line text-fg-3 hover:bg-raised hover:text-fg"
                }`}
              >
                {say(SCOPE_LABELS[candidate])}
              </button>
            );
          })}
        </div>

        <p role="status" aria-live="polite" className="sr-only">
          {proOnly ? bt(`전문 도구에서 ${proMatches.length}개를 찾았어요.`, `Pro tools found: ${proMatches.length}.`) : emptyQuery && stage === "all"
            ? say("검색어를 입력하세요.")
            : formatI18nTemplate(say("{total}개 중 {shown}개를 보여 줘요."), { total: outcome.totalMatched, shown: outcome.totalShown })}
        </p>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
          {emptyQuery ? (
            <>
              <StudioCommandLauncherChips
                stage={stage}
                onSelectStage={setStage}
                recentItems={recentItems}
                onActivateRecent={activate}
                onClearRecent={clearRecentStudioCommands}
                emptyStageInScope={stage !== "all" && outcome.sections.length === 0}
                canWidenScope={Boolean(scopeKinds)}
                onWidenScope={() => setScope("all")}
              />
              {stage === "all" ? (
                <StudioCommandSearchBeginnerGuide
                  onPickQuery={(next) => {
                    setQuery(next);
                    inputRef.current?.focus();
                  }}
                />
              ) : null}
            </>
          ) : !proOnly && outcome.sections.length === 0 ? (
            <div className="px-2 py-6 text-center text-xs text-fg-3">
              <p>
                {scopeKinds
                  ? panelStatusText("studio.panelStatus.commandSearch.scopeEmpty", {"scopeLabel": say(SCOPE_LABELS[scope]), "query": query}, "{scopeLabel} 범위에서 “{query}” 과(와) 맞는 항목이 없어요.")
                  : panelStatusText("studio.panelStatus.commandSearch.searchEmpty", {"query": query}, "“{query}” 과(와) 맞는 기능을 찾지 못했어요.")}
              </p>
              {fallbackOutcome && fallbackOutcome.totalMatched > 0 ? (
                <button
                  type="button"
                  onClick={() => setScope("all")}
                  data-studio-command-search-widen="true"
                  className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-accent/40 bg-accent-soft px-3 text-xs font-semibold text-accent transition-colors hover:border-accent/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  {formatI18nTemplate(say("전체에서 {count}건 보기"), { count: fallbackOutcome.totalMatched })}
                </button>
              ) : null}
            </div>
          ) : null}
          {/* APG collapsed combobox: aria-controls 대상 유지, 결과 없을 때만 hidden */}
          <div
            id={listboxId}
            role="listbox"
            aria-labelledby={titleId}
            hidden={!hasResults}
          >
            {grouped.map(({ section, rows }) => {
                const groupHeadingId = `${listboxId}-group-${section.kind}`;
                return (
                  <section
                    key={section.kind}
                    role="group"
                    aria-labelledby={groupHeadingId}
                    className="mb-2 last:mb-0"
                  >
                    <div className="flex items-baseline justify-between gap-2 px-2 py-1">
                      <h3
                        id={groupHeadingId}
                        className="text-xs font-semibold uppercase tracking-wider text-fg-3"
                      >
                        {say(section.label)}
                      </h3>
                      {section.truncated ? (
                        <span className="text-xs tabular-nums text-fg-3">
                          {formatI18nTemplate(say("외 {count}건"), { count: section.matched - section.results.length })}
                        </span>
                      ) : null}
                    </div>
                    {/*
                      DOM 은 목록으로 두되 ARIA 트리는 listbox › group › option 이
                      되도록 중간 래퍼를 presentation 으로 지운다.
                    */}
                    <ul role="presentation" className="space-y-0.5">
                      {rows.map(({ result, index, optionId, action, unavailability }) => {
                        const note = matchNote(result, say("다른 이름"));
                        const shortcut = studioShortcutFor(result.entry.id, shortcuts, result.entry.shortcut);
                        const inert = action.kind === "none";
                        const ActionIcon = ACTION_ICON[action.kind];
                        return (
                          <li key={resultKey(result)} role="presentation">
                            <button
                              type="button"
                              id={optionId}
                              role="option"
                              tabIndex={-1}
                              aria-selected={index === activeIndex}
                              {...(inert ? { "aria-disabled": true } : {})}
                              data-active={index === activeIndex ? "true" : undefined}
                              data-action={action.kind}
                              onPointerEnter={() => setActiveIndex(index)}
                              onClick={() => activate(result)}
                              className={`flex min-h-11 w-full min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg px-2 py-1.5 text-left transition-colors data-[active=true]:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                                inert
                                  ? "cursor-not-allowed opacity-70"
                                  : "hover:bg-raised"
                              }`}
                            >
                              {/* 글자를 크게 키우면 배지가 아래 줄로 내려가 위치와 이유가 잘리지 않는다. */}
                              <span className="min-w-[min(100%,10rem)] flex-1">
                                <span className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate text-sm text-fg [word-break:keep-all]">
                                    {studioCommandDisplayLabel(bt, result.entry)}
                                  </span>
                                  {note && result.matchedAlias ? (
                                    <span className={`inline-flex max-w-full items-center rounded-full border px-1.5 py-px text-xs font-semibold break-keep ${VENDOR_PILL_TONE[result.matchedAlias.vendor] ?? "border-line bg-card text-fg-2"}`}>
                                      {note}
                                    </span>
                                  ) : null}
                                </span>
                                {/* 휴대폰 도구 목록은 PC 메뉴와 묶음이 달라 명령의 메뉴 위치가 맞지 않는다. */}
                                <span className={`block truncate text-xs text-fg-3 ${result.entry.kind === "command" ? "max-md:hidden" : ""}`}>
                                  {say(result.entry.location)}
                                </span>
                                {unavailability ? (
                                  <StudioCommandSearchOptionUnavailableMeta
                                    guidance={unavailability}
                                  />
                                ) : null}
                              </span>
                              <span className="flex shrink-0 items-center gap-1.5">
                                {shortcut ? <StudioCommandShortcutBadge shortcut={say(shortcut)} /> : null}
                                <span className="rounded-full border border-line px-1.5 py-px text-xs text-fg-3 [word-break:keep-all]">
                                  {say(action.badge)}
                                </span>
                                <ActionIcon size={STUDIO_ICON_SIZE.subtab} strokeWidth={STUDIO_ICON_STROKE} aria-hidden className={studioChromeIconClass({ tone: "muted" })} />
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
            })}
          </div>
          {proMatches.length > 0 && <StudioCommandSearchProResult cards={proMatches} onShow={showProMatches} />}
          {calloutRow && calloutGuidance ? (
            <StudioCommandSearchUnavailableCallout
              guidance={calloutGuidance}
              entryName={studioCommandDisplayLabel(bt, calloutRow.result.entry)}
              onRunAlternative={runAlternative}
            />
          ) : null}
        </div>

        {activeRow?.result.entry.target.type === "command" ? (
          <StudioSearchQuickPin
            key={activeRow.result.entry.target.commandId}
            commandId={activeRow.result.entry.target.commandId}
            menuDisabled={commandExecutionBindings.get(activeRow.result.entry.target.commandId)?.disabled === true}
            label={studioCommandDisplayLabel(bt, activeRow.result.entry)}
            onPaletteOpened={() => onClose("action")}
          />
        ) : null}
        <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-1.5 text-xs text-fg-3">
          <span>{footerHint}</span>
          {outcome.truncated ? (
            <span className="tabular-nums">
              {formatI18nTemplate(say("{total}건 중 {shown}건 표시"), { total: outcome.totalMatched, shown: outcome.totalShown })}
            </span>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
