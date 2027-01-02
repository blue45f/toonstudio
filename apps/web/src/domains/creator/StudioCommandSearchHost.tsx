/**
 * 통합 Command Search 진입점 — 버튼과 **⌘K / Ctrl+K / F1** 바인딩.
 *
 * F1 은 Studio 호스트가 직접 처리한다. 앱 전역 ⌘K / Ctrl+K 는 공유 AppShell의
 * CommandPaletteHost가 받은 뒤 `studio-command-search-bridge`로 전달한다. 따라서
 * 편집 중에는 정적 전역 팔레트가 아니라 실제 CommandRegistry 색인을 검색하고,
 * Studio 호스트가 아직 준비되지 않았을 때만 기존 전역 팔레트로 폴백한다.
 *
 * 다이얼로그 본체는 lazy 로 가져온다 — 검색을 한 번도 열지 않은 세션이 색인과
 * 다이얼로그 코드를 지불하지 않게 하기 위해서다.
 */

import { LayoutGrid, Search } from "lucide-react";
import { Suspense, useCallback, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  subscribeStudioCommandExecutionFromPalette,
  subscribeStudioCommandSearchFromAppShell,
} from "@/shared/lib/studio-command-search-bridge";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { getStudioCommandExecutionBindings } from "./hardware/command-execution-registry";

import { AiAssistLauncher } from "./ai/assist/AiAssistLauncher";
import { useStudioDrawingClarity } from "./studio-cuttoon-editor/StudioDrawingClarityContext";
import { STUDIO_ICON_SIZE, STUDIO_ICON_STROKE, studioChromeIconClass } from "./workspace/chrome-ui";
import {
  registerStudioCommandSearchHost, studioCommandSearchHostCount, subscribeStudioCommandSearchDeferredActions,
  subscribeStudioCommandSearchRequests, takeDeferredStudioCommandSearchAction,
  type StudioCommandSearchRequest,
  type StudioCommandSearchScope,
} from "./studio-help-center-channel";

import type {
  StudioCommandSearchCloseReason,
  StudioCommandSearchDialogProps,
} from "./StudioCommandSearchDialog";
import type { StudioInspectorFocusTarget } from "./studio-inspector-focus";
import type { StudioInspectorRoute } from "./studio-inspector-layout";
import { studioFocusTakesKey } from "./shortcuts/studio-quick-launcher-key";
import type { StudioExpandedEcosystemCommand } from "./shortcuts/studio-expanded-ecosystem-commands";
import type { StudioEcosystemLoadedModule } from "./studio-cuttoon-editor/studio-ecosystem-lazy-registry";
import type { ReactNode } from "react";

let dialogModule: Promise<typeof import("./StudioCommandSearchDialog")> | null = null;
const loadStudioCommandSearchDialog = () => (dialogModule ??= import("./StudioCommandSearchDialog"));

const StudioCommandSearchDialog = lazyRetry(
  () =>
    loadStudioCommandSearchDialog().then((module) => ({
      default: module.StudioCommandSearchDialog,
    })),
  "StudioCommandSearchDialog",
);

const LazyStudioExpandedToolsDrawer = lazyRetry(
  () =>
    import("./studio-cuttoon-editor/StudioExpandedToolsDrawer").then((module) => ({
      default: module.StudioExpandedToolsDrawer,
    })),
  "StudioExpandedToolsDrawer",
);

export type StudioCommandSearchHostProps = Omit<
  StudioCommandSearchDialogProps,
  "open" | "onClose" | "initialScope" | "initialQuery" | "onOpenProTools"
> & {
  /** 트리거 버튼을 숨기고 전역 단축키만 남긴다(모바일 등). */
  hideTrigger?: boolean;
  /** Make the owning surface visible before the global search dialog opens. */
  onRequestOpen?: () => void;
  pendingRequest?: StudioCommandSearchRequest | null;
  onRequestHandled?: () => void;
  /** Transfer deferred requests only while this host's subscriptions are installed. */
  onReadyChange?: (ready: boolean) => void;
  /**
   * 트리거와 같은 줄 오른쪽에 붙는 크롬 버튼(예: 인스펙터 접기).
   *
   * 인스펙터는 이 줄 위에 "인스펙터 / 접기" 전용 캡션 행을 따로 갖고 있었다. 캡션은
   * 바로 아래 탭 스트립이 이미 말해 주는 정보라 세로 공간만 먹었으므로, 접기 버튼을
   * 검색 트리거 옆으로 옮기고 행 하나를 캔버스에 돌려준다.
   */
  trailing?: ReactNode;
  /**
   * 대기 호스트: 화면에 아무것도 그리지 않고 F1·⌘K·검색 요청만 받는다. 간단 그리기 화면은
   * 인스펙터(진짜 호스트)를 레이어 패널을 처음 열 때까지 마운트하지 않으므로, 그 사이에
   * F1·⌘K가 사이트 전역 검색으로 새지 않게 이 호스트가 대신 받는다. 인스펙터 호스트가
   * 마운트되면 요청을 그쪽에 양보한다. 다만 자기 창이 이미 열려 있으면 그 창이 이어 받는다.
   */
  standby?: boolean;
};

/** 전역 명령 검색에서 고르면 키를 흉내 내거나 다른 명령을 부르지 않고 바로 열 인스펙터 자리(탭과 펼칠 칸). */
const PLACE_BY_PALETTE_TOOL: Readonly<Record<string, readonly [StudioInspectorRoute, StudioInspectorFocusTarget?]>> = {
  "tool-layers": [{ primary: "layers" }],
  "tool-alpha-lock": [{ primary: "layers" }],
  "tool-work-panel": [{ primary: "properties" }],
  "tool-puppet-warp": [{ primary: "properties", image: "transform" }],
  "tool-streamline": [{ primary: "properties" }, "tool.line-correction"],
};

/**
 * 지금 검색창을 띄운 호스트(useId). 간단 화면에서는 대기 호스트와 인스펙터 호스트가 함께 붙을 수 있으므로,
 * 한 호스트의 창이 열려 있는 동안 들어온 요청은 그 창이 받고 다른 호스트는 창을 겹쳐 열지 않는다.
 */
let searchWindowHolder: string | null = null;

function holdStudioCommandSearchWindow(hostId: string): () => void {
  searchWindowHolder = hostId;
  return () => {
    if (searchWindowHolder === hostId) searchWindowHolder = null;
  };
}

const searchWindowHeldByOtherHost = (hostId: string) =>
  searchWindowHolder !== null && searchWindowHolder !== hostId;

export function StudioCommandSearchHost({
  hideTrigger = false,
  standby = false,
  onRequestOpen,
  pendingRequest,
  onRequestHandled,
  onReadyChange,
  trailing,
  ...dialogProps
}: StudioCommandSearchHostProps) {
  const bt = useBilingual("studio.commandSearch");
  const mobileProSearch = useStudioDrawingClarity()?.mobileProSearch;
  const hostId = useId();
  const [open, setOpen] = useState(false);
  const [expandedToolsOpen, setExpandedToolsOpen] = useState(false);
  const [proQuery, setProQuery] = useState("");
  const [recentExpandedTool, setRecentExpandedTool] = useState<{
    readonly id: string;
    readonly koreanLabel: string;
  } | null>(null);
  // 어느 진입점이 열었는지에 따라 첫 범위가 다르다 — 인스펙터의 찾기는 '현재 패널',
  // F1·⌘K·메뉴·모바일 도크는 '전체'. 다이얼로그 안에서는 언제든 칩으로 바꿀 수 있다.
  const [scope, setScope] = useState<StudioCommandSearchScope>("all");
  const [initialQuery, setInitialQuery] = useState("");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const expandedToolsTriggerRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const handleLaunchExpandedTool = useCallback(
    (command: StudioExpandedEcosystemCommand, loadedModule: StudioEcosystemLoadedModule) => {
      if (loadedModule && typeof loadedModule === "object") {
        setRecentExpandedTool({ id: command.id, koreanLabel: command.koreanLabel });
      }
    },
    [],
  );
  const showProSearch = useCallback((query: string) => {
    setOpen(false);
    setInitialQuery("");
    if (mobileProSearch?.current?.(query)) {
      restoreFocusRef.current = null;
      return;
    }
    setProQuery(query);
    setExpandedToolsOpen(true);
  }, [mobileProSearch]);
  const closeExpandedTools = useCallback(() => {
    setExpandedToolsOpen(false);
    setProQuery("");
    const returnTo = restoreFocusRef.current;
    restoreFocusRef.current = null;
    const restore = () => {
      const target = returnTo?.isConnected ? returnTo : expandedToolsTriggerRef.current ?? triggerRef.current;
      target?.focus({ preventScroll: true });
    };
    if (globalThis.requestAnimationFrame) {
      globalThis.requestAnimationFrame(restore);
    } else {
      restore();
    }
  }, []);
  const close = useCallback((reason: StudioCommandSearchCloseReason = "dismiss") => {
    setOpen(false);
    setInitialQuery("");
    const restoreTarget = restoreFocusRef.current;
    restoreFocusRef.current = null;
    if (reason === "action" || !restoreTarget) return;
    const restore = () => {
      const target = restoreTarget.isConnected ? restoreTarget : triggerRef.current;
      target?.focus({ preventScroll: true });
    };
    if (globalThis.requestAnimationFrame) {
      globalThis.requestAnimationFrame(restore);
    } else {
      restore();
    }
  }, []);
  const openSearch = useCallback((nextScope: StudioCommandSearchScope = "all", nextQuery = "") => {
    // 새로 여는 검색창은 아직 아무 호스트도 이어 받지 못한 이전 이동을 대신한다(나중에 뒤에서 실행되지 않게).
    if (!open) takeDeferredStudioCommandSearchAction();
    if (!open && typeof document !== "undefined") {
      const activeElement = document.activeElement;
      restoreFocusRef.current =
        activeElement instanceof HTMLElement && activeElement !== document.body
          ? activeElement
          : triggerRef.current;
    }
    onRequestOpen?.();
    setScope(nextScope);
    setInitialQuery(nextQuery);
    setOpen(true);
  }, [onRequestOpen, open]);

  // 대기 호스트는 창이 닫혀 있는 동안 인스펙터 호스트가 붙어 있으면 요청을 양보한다(창이 두 개 뜨지 않게).
  const yieldsToInspectorHost = useCallback(
    () => standby && studioCommandSearchHostCount() > 1,
    [standby],
  );
  useEffect(() => {
    if (!open && !expandedToolsOpen) return;
    return holdStudioCommandSearchWindow(hostId);
  }, [expandedToolsOpen, hostId, open]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "F1") return;
      if (event.defaultPrevented) return;
      if (expandedToolsOpen || searchWindowHeldByOtherHost(hostId)) return;
      if (!open && yieldsToInspectorHost()) return;
      // 글자를 넣는 칸에서는 브라우저의 F1 도움말을 막지 않는다.
      if (!open && studioFocusTakesKey(event.target, event)) return;
      event.preventDefault();
      if (open) close();
      else openSearch();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [close, expandedToolsOpen, hostId, open, openSearch, yieldsToInspectorHost]);

  // 메뉴·인스펙터·모바일 도크는 도메인 채널, 전역 ⌘K / Ctrl+K 는 AppShell 브리지를
  // 사용한다. 둘 다 같은 `openSearch`로 수렴해 색인·범위·포커스 복귀 계약이 갈라지지 않는다.
  // 다른 호스트의 창이 열려 있으면 그 창이 받고, 창을 연 호스트는 양보하지 않고 열린 창으로 받는다.
  const openRequest = useEffectEvent((request: StudioCommandSearchRequest) => {
    if (expandedToolsOpen || searchWindowHeldByOtherHost(hostId) || (!open && yieldsToInspectorHost())) return;
    openSearch(request.scope ?? "all", request.query ?? "");
  });
  const inspectPaletteCommand = useEffectEvent(
    (request: { readonly commandId: string; readonly toolId?: string }) => {
      if (PLACE_BY_PALETTE_TOOL[request.toolId ?? ""] && dialogProps.onNavigateInspector) {
        return { status: "executable" as const };
      }
      const bindings = getStudioCommandExecutionBindings();
      const binding = bindings.get(request.commandId);
      if (binding) {
        if (!binding.disabled) {
          return { status: "executable" as const, label: binding.label };
        }
        return {
          status: "disabled" as const,
          reason: binding.unavailableReason ?? bt("지금 편집 상태에서는 이 기능을 쓸 수 없어요.", "This feature is unavailable in the current editing state."),
        };
      }
      if (request.commandId === "tool.liquify") {
        if (dialogProps.onNavigateInspector) {
          return { status: "executable" as const, label: bt("액화 / 유동화 (선택·보정)", "Liquify (Select · adjust)") };
        }
        const fallbackWarp = bindings.get("filter.pinch-bloat");
        if (fallbackWarp && !fallbackWarp.disabled) {
          return { status: "executable" as const, label: fallbackWarp.label };
        }
      }
      return { status: "unbound" as const };
    },
  );
  const executePaletteCommand = useEffectEvent(
    (request: { readonly commandId: string; readonly toolId?: string }) => {
      const place = PLACE_BY_PALETTE_TOOL[request.toolId ?? ""];
      if (place && dialogProps.onNavigateInspector) {
        dialogProps.onNavigateInspector(...place);
        return true;
      }
      const bindings = getStudioCommandExecutionBindings();
      const binding = bindings.get(request.commandId);
      if (binding && !binding.disabled) {
        binding.execute();
        return true;
      }
      if (request.commandId === "tool.liquify") {
        if (dialogProps.onNavigateInspector) {
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true }));
          dialogProps.onNavigateInspector({ primary: "properties", image: "retouch" });
          return true;
        }
        const fallbackWarp = bindings.get("filter.pinch-bloat");
        if (fallbackWarp && !fallbackWarp.disabled) {
          fallbackWarp.execute();
          return true;
        }
      }
      return false;
    },
  );
  useEffect(() => {
    const unsubscribeStudio = subscribeStudioCommandSearchRequests(openRequest);
    const unsubscribeAppShell = subscribeStudioCommandSearchFromAppShell(openRequest);
    const unsubscribePaletteExec = subscribeStudioCommandExecutionFromPalette({
      inspect: inspectPaletteCommand,
      execute: executePaletteCommand,
    });
    const unregisterReady = registerStudioCommandSearchHost();
    return () => {
      unsubscribeStudio();
      unsubscribeAppShell();
      unsubscribePaletteExec();
      unregisterReady();
    };
  }, []);

  // 대기 호스트는 숨긴 조작의 유일한 입구라, 쉬는 시간에 검색창 코드를 미리 받아 둔다.
  // F1 직후 바로 친 글자가 창이 늦게 떠서 캔버스 단축키로 새지 않게 한다.
  useEffect(() => {
    if (!standby) return;
    const idle = globalThis.requestIdleCallback;
    if (idle) {
      const handle = idle(() => void loadStudioCommandSearchDialog(), { timeout: 4_000 });
      return () => globalThis.cancelIdleCallback?.(handle);
    }
    const timer = globalThis.setTimeout(() => void loadStudioCommandSearchDialog(), 1_500);
    return () => globalThis.clearTimeout(timer);
  }, [standby]);

  // 대기 호스트에서 고른 인스펙터·팔레트 이동을 인스펙터 호스트가 이어 간다 — 마운트될 때,
  // 그리고 이미 붙어 있는데 대기 호스트가 연 창에서 이동을 고른 때(맡김 알림).
  const resumeDeferredAction = useEffectEvent(() => {
    if (standby) return;
    const action = takeDeferredStudioCommandSearchAction();
    if (!action) return;
    if (action.type === "inspector") {
      if (action.focusTarget) dialogProps.onNavigateInspector?.(action.route, action.focusTarget);
      else dialogProps.onNavigateInspector?.(action.route);
    } else {
      dialogProps.onExpandPalette?.(action.paletteId);
    }
  });
  useEffect(() => {
    if (standby) return;
    resumeDeferredAction();
    return subscribeStudioCommandSearchDeferredActions(resumeDeferredAction);
  }, [standby]);

  useEffect(() => {
    onReadyChange?.(true);
    return () => onReadyChange?.(false);
  }, [onReadyChange]);

  useEffect(() => {
    if (!pendingRequest) return;
    // 다른 호스트의 창이 이미 떠 있으면 그 창이 받은 것으로 보고 겹쳐 열지 않는다.
    if (!searchWindowHeldByOtherHost(hostId)) openSearch(pendingRequest.scope ?? "all", pendingRequest.query ?? "");
    onRequestHandled?.();
  }, [hostId, pendingRequest, onRequestHandled, openSearch]);

  return (
    <>
      {/* 모바일은 검색 트리거를 숨기지만 AI 보조 입구는 남긴다. 입구는 키가 없어도 늘 보이고(ToonStudio AI), 지연 로드되는 동안에는 빈 줄(empty:hidden)이 보이지 않는다. */}
      {standby ? null : hideTrigger && !trailing ? (
        <div className="flex min-w-0 items-center justify-end border-b border-line px-1 empty:hidden" data-ai-assist-mobile-row="true">
          <AiAssistLauncher />
        </div>
      ) : (
        
        <div
          data-studio-command-search-row="true"
          className="flex min-w-0 flex-wrap items-center gap-1 border-b border-line pb-1"
        >
          {hideTrigger ? null : (
            <button
              ref={triggerRef}
              type="button"
              onClick={() => openSearch("all")}
              data-testid="studio-command-search-trigger"
              data-inspector-priority="chrome"
              title={bt("기능·설정 찾기 (⌘K / Ctrl+K / F1)", "Find features and settings (⌘K / Ctrl+K / F1)")}
              className="flex min-h-11 min-w-[12rem] flex-1 items-center gap-2 overflow-hidden rounded-lg px-2.5 text-left text-xs text-fg-3 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <Search
                size={STUDIO_ICON_SIZE.contextMenu}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "default" })}
              />
              <span className="min-w-0 flex-1 truncate">
                {bt("기능·설정 찾기 · 다른 앱 용어도 검색", "Find features and settings · other apps' terms work too")}
              </span>
              <span
                className="flex shrink-0 items-center gap-1"
                aria-label={bt("단축키 Command K, Control K 또는 F1", "Shortcut Command K, Control K, or F1")}
              >
                <kbd className="inline-flex min-w-6 items-center justify-center rounded border border-line-strong/70 bg-card px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none text-fg-2 tabular-nums">
                  ⌘K
                </kbd>
                <kbd className="inline-flex min-w-6 items-center justify-center rounded border border-line-strong/70 bg-card px-1.5 py-0.5 font-mono text-[11px] font-medium leading-none text-fg-2 tabular-nums">
                  F1
                </kbd>
              </span>
            </button>
          )}
          {hideTrigger ? null : (
            <button
              ref={expandedToolsTriggerRef}
              type="button"
              onClick={() => {
                onRequestOpen?.();
                setExpandedToolsOpen(true);
              }}
              data-testid="studio-expanded-tools-launcher"
              data-recent-expanded-tool={recentExpandedTool?.id ?? ""}
              data-inspector-priority="chrome"
              aria-label={bt("확장 전문 도구 서랍 열기", "Open the pro tools drawer")}
              aria-expanded={expandedToolsOpen}
              title={
                recentExpandedTool
                  ? bt(`확장 전문 도구 서랍 (최근 실행: ${recentExpandedTool.koreanLabel})`, `Pro tools drawer (last used: ${recentExpandedTool.koreanLabel})`)
                  : bt("확장 전문 도구 서랍 (6대 분류)", "Pro tools drawer (6 groups)")
              }
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <LayoutGrid
                size={STUDIO_ICON_SIZE.contextMenu}
                strokeWidth={STUDIO_ICON_STROKE}
                aria-hidden
                className={studioChromeIconClass({ tone: "default" })}
              />
              <span className="hidden sm:inline">{bt("확장 도구", "Pro tools")}</span>
            </button>
          )}
          <AiAssistLauncher />
          {trailing}
        </div>
      )}
      {open ? (
        <Suspense fallback={null}>
          <StudioCommandSearchDialog
            {...dialogProps}
            open
            initialScope={scope}
            initialQuery={initialQuery}
            onOpenProTools={showProSearch}
            onClose={close}
          />
        </Suspense>
      ) : null}
      {expandedToolsOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              data-testid="studio-expanded-tools-backdrop"
              className="fixed inset-0 z-50 flex justify-end"
            >
              <button
                type="button"
                aria-label={bt("확장 전문 도구 배경 닫기", "Close the pro tools drawer")}
                onClick={closeExpandedTools}
                className="absolute inset-0 bg-canvas/60"
              />
              <Suspense fallback={null}>
                <LazyStudioExpandedToolsDrawer
                  open
                  initialQuery={proQuery}
                  onClose={closeExpandedTools}
                  onLaunchTool={handleLaunchExpandedTool}
                  className="relative z-10"
                />
              </Suspense>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
