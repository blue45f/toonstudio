import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { isImeKeyboardEvent } from "@/shared/lib/palette-ime-guard";

import { isStudioDrawingEditorRoute, type StudioDrawingClarityStorage, type StudioDrawingPanelVisibility } from "./StudioDrawingClarityPolicy";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

import {
  broadcastStudioExclusiveSurfaceOpen,
  DrawingClarityContext,
  subscribeStudioExclusiveSurfaceOpen,
  type StudioDrawingClarityPanel,
} from "./StudioDrawingClarityContext";

export type StudioDrawingClaritySession = Pick<StudioCuttoonEditorViewSession,
  "currentWorkspaceOwnerScope" | "isMobile" | "workspaceState" | "workMode" | "canvasOnlyMode" | "mobileImmersive"
  | "uiDensityMode" | "studioDrawingClarityBaseline" | "location" | "appSettings">
  & StudioDrawingPanelVisibility
  & {
    readonly navigate?: StudioCuttoonEditorViewSession["navigate"];
    readonly pendingSaveIntent?: StudioCuttoonEditorViewSession["pendingSaveIntent"];
    readonly studioMenubarContentHandlers: Pick<StudioCuttoonEditorViewSession["studioMenubarContentHandlers"], "setStudioUiDensity">;
  };

function hasVisibleDialog() {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"],dialog[open]'))
    .some((node) => !node.closest("[hidden],[inert]") && node.getClientRects().length > 0
      && getComputedStyle(node).visibility !== "hidden");
}

/** 원고는 작업 단계와 저장된 배치에 관계없이 같은 셸을 사용한다. 열린 패널만 화면 크기별로 기억한다. */
export function StudioDrawingClarityProvider({
  session: s,
  presentation = "integrated",
  children,
}: {
  readonly session: StudioDrawingClaritySession;
  readonly presentation?: "integrated" | "app";
  readonly choiceStorage?: StudioDrawingClarityStorage | null;
  readonly children: ReactNode;
}) {
  const [selectionHost, setSelectionHost] = useState<HTMLDivElement | null>(null);
  const mobileProSearch = useRef<((query: string) => boolean) | null>(null);
  const compactViewport = useMediaQuery("(max-width: 1279px)");
  const viewportBucket = compactViewport ? "compact" : "large";
  const [openedByBucket, setOpenedByBucket] = useState<{
    compact: { owner: string; workspace: string; panel: StudioDrawingClarityPanel } | null;
    large: { owner: string; workspace: string; panel: StudioDrawingClarityPanel } | null;
  }>({ compact: null, large: null });
  const owner = s.currentWorkspaceOwnerScope;
  const triggerRef = useRef<HTMLElement | null>(null);
  const available = isStudioDrawingEditorRoute(s.location, s);
  const editorPresentation = available ? "integrated" : presentation;
  const active = available && !s.canvasOnlyMode && (!s.mobileImmersive || s.isMobile);
  useLayoutEffect(() => {
    if (typeof document === "undefined" || !active) return;
    const root = document.documentElement;
    root.setAttribute("data-studio-clarity", "true");
    return () => {
      root.removeAttribute("data-studio-clarity");
    };
  }, [active]);
  const workspace = s.workspaceState.activeWorkspaceId;
  const opened = openedByBucket[viewportBucket];
  const panelRequest = active && opened?.owner === owner && opened.workspace === workspace ? opened : null;
  const panel = panelRequest?.panel ?? null;
  const close = useCallback((options?: { readonly preserveFocus?: boolean }) => {
    setOpenedByBucket((previous) => (previous[viewportBucket] === null ? previous : { ...previous, [viewportBucket]: null }));
    if (options?.preserveFocus) return;
    const trigger = triggerRef.current;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  }, [viewportBucket]);
  const open = useCallback((next: StudioDrawingClarityPanel, trigger: HTMLElement) => {
    triggerRef.current = trigger;
    const current = openedByBucket[viewportBucket];
    const closing = current?.owner === owner && current.workspace === workspace && current.panel === next;
    setOpenedByBucket((previous) => {
      const prev = previous[viewportBucket];
      const nextEntry = prev?.owner === owner && prev.workspace === workspace && prev.panel === next
        ? null
        : { owner, workspace, panel: next };
      return { ...previous, [viewportBucket]: nextEntry };
    });
    if (!closing) broadcastStudioExclusiveSurfaceOpen("clarity-panel");
  }, [openedByBucket, owner, viewportBucket, workspace]);
  const reveal = useCallback((next: StudioDrawingClarityPanel, trigger: HTMLElement) => {
    triggerRef.current = trigger;
    setOpenedByBucket((previous) => ({ ...previous, [viewportBucket]: { owner, workspace, panel: next } }));
    broadcastStudioExclusiveSurfaceOpen("clarity-panel");
  }, [owner, viewportBucket, workspace]);
  useEffect(() => subscribeStudioExclusiveSurfaceOpen((surfaceOwner) => {
    if (surfaceOwner !== "clarity-panel") {
      setOpenedByBucket((previous) => (previous[viewportBucket] === null ? previous : { ...previous, [viewportBucket]: null }));
    }
  }), [viewportBucket]);
  const prevPendingSaveKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const nextIntent = s.pendingSaveIntent ?? null;
    const nextKey = active && !s.isMobile && nextIntent ? `${owner}:${workspace}:${viewportBucket}:${nextIntent}` : null;
    if (prevPendingSaveKeyRef.current === nextKey) return;
    prevPendingSaveKeyRef.current = nextKey;
    if (!nextKey) return;
    const saveTrigger = document.querySelector<HTMLElement>('[data-studio-clarity-save="true"]');
    if (saveTrigger) triggerRef.current = saveTrigger;
    setOpenedByBucket((previous) => ({ ...previous, [viewportBucket]: { owner, workspace, panel: "layers" } }));
  }, [active, owner, s.isMobile, s.pendingSaveIntent, viewportBucket, workspace]);
  const chooseSimple = useCallback(() => {
    close();
    document.getElementById("studio-canvas-workspace")?.focus({ preventScroll: true });
  }, [close]);
  const showSavedLayout = useCallback(() => {
    const trigger = document.querySelector<HTMLElement>("[data-studio-clarity-more-trigger]")
      ?? (document.activeElement instanceof HTMLElement ? document.activeElement : document.body);
    reveal("commands", trigger);
  }, [reveal]);

  useEffect(() => {
    // 펜 도구가 먼저 연 패널도 사용자가 다시 요청하면 새 단추에서 제목으로 이동한다.
    if (!panelRequest) return;
    const targetId = `studio-drawing-clarity-panel-${panelRequest.panel}`;
    const opener = triggerRef.current;
    const movedOutside = (pane: HTMLElement | null, el: EventTarget | null) =>
      el instanceof HTMLElement && el !== document.body && el !== document.documentElement && el !== opener && !pane?.contains(el);
    const pending = new AbortController();
    let frame: number | undefined;
    const observer = new MutationObserver(() => focus(true));
    const stop = () => {
      observer.disconnect();
      pending.abort();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
    function focus(deferred: boolean) {
      const pane = document.getElementById(targetId);
      if (pane?.contains(document.activeElement) || (deferred && movedOutside(pane, document.activeElement))) return stop();
      const target = pane?.querySelector<HTMLElement>("[data-clarity-pane-heading]");
      if (!target || target.closest("[hidden],[inert]")) return;
      if (hasVisibleDialog()) return stop();
      observer.disconnect();
      target.focus({ preventScroll: true });
      // 지연 로드된 제목이 붙은 직후에는 브라우저가 열기 단추로 초점을 돌릴 수 있다.
      // 다음 화면에서 한 번만 확인하고, 그 사이 사용자가 이동하거나 입력했다면 양보한다.
      if (!pending.signal.aborted) frame = requestAnimationFrame(() => {
        const active = document.activeElement;
        if ((active === opener || active === document.body) && !hasVisibleDialog()) {
          document.getElementById(targetId)?.querySelector<HTMLElement>("[data-clarity-pane-heading]")?.focus({ preventScroll: true });
        }
        stop();
      });
    }
    const options = { capture: true, signal: pending.signal };
    document.addEventListener("focusin", (event) => {
      if (movedOutside(document.getElementById(targetId), event.target)) stop();
    }, options);
    document.addEventListener("keydown", stop, options);
    document.addEventListener("pointerdown", stop, options);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "inert"] });
    focus(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || isImeKeyboardEvent(event) || hasVisibleDialog() || document.querySelector('[data-studio-main-menu-panel="true"]')) return;
      event.preventDefault(); event.stopPropagation(); close();
    };
    // 문서 팝오버가 먼저 Escape를 처리하고, 남은 입력만 배경 패널을 닫는다.
    window.addEventListener("keydown", escape);
    return () => { stop(); window.removeEventListener("keydown", escape); };
  }, [panelRequest, close]);

  const contextValue = useMemo(
    () => ({
      active,
      available,
      presentation: editorPresentation,
      selectionHost,
      setSelectionHost,
      mobileProSearch,
      panel,
      open,
      reveal,
      close,
      chooseSimple,
      showSavedLayout,
    }),
    [
      active,
      available,
      editorPresentation,
      selectionHost,
      panel,
      open,
      reveal,
      close,
      chooseSimple,
      showSavedLayout,
    ],
  );

  return <DrawingClarityContext.Provider value={contextValue}>{children}</DrawingClarityContext.Provider>;
}

