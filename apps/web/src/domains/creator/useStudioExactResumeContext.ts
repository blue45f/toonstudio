import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

import { markStudioProjectOpened } from "./studio-project-library-store";
import {
  STUDIO_EXACT_RESUME_RESTORED_EVENT,
  readStudioExactResumeContext,
  writeStudioExactResumeContext,
  type StudioExactResumeContextV1,
  type WriteStudioExactResumeContextInput,
} from "./studio-exact-resume-context";

import type { StudioDocumentWorkspaceId } from "./studio-document-workspace";
import type { DrawMode, Tool } from "./studio-editor-tool-model";

interface ResumePageLike {
  readonly id: string;
  readonly elements: readonly { readonly id: string }[];
}

export interface UseStudioExactResumeContextInput {
  readonly projectId: string | null;
  readonly documentId: string | null;
  readonly workspace: StudioDocumentWorkspaceId | null;
  readonly focus: string | null;
  readonly language: string | null;
  readonly sourceVersion: string | null;
  readonly resumeRequested: boolean;
  readonly hydrated: boolean;
  readonly pages: readonly ResumePageLike[];
  readonly currentPageId: string;
  readonly setCurrentPageId: (pageId: string) => boolean;
  readonly selectedId: string | null;
  readonly marqueeIds: readonly string[];
  readonly setSelectedId: (id: string | null) => void;
  readonly setMarqueeIds: (ids: string[]) => void;
  readonly zoom: number;
  readonly setZoom: (zoom: number) => void;
  readonly scrollLeft: number;
  readonly scrollTop: number;
  readonly viewportRef: RefObject<HTMLElement | null>;
  readonly updateViewport: () => void;
  readonly primaryToolActivatedRef: RefObject<boolean>;
  readonly tool: Tool;
  readonly setTool: (tool: Tool) => void;
  readonly drawMode: DrawMode;
  readonly setDrawMode: (mode: DrawMode) => void;
  readonly onRestored?: (context: StudioExactResumeContextV1) => void;
}

function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function selectedIds(selectedId: string | null, marqueeIds: readonly string[]): readonly string[] {
  if (marqueeIds.length > 0) return marqueeIds;
  return selectedId ? [selectedId] : [];
}

function applyViewportResume(viewport: HTMLElement, scrollLeft: number, scrollTop: number): void {
  viewport.scrollLeft = Math.min(scrollLeft, Math.max(0, viewport.scrollWidth - viewport.clientWidth));
  viewport.scrollTop = Math.min(scrollTop, Math.max(0, viewport.scrollHeight - viewport.clientHeight));
}

// 원고 복구와 캔버스 마운트는 서로 다른 시점에 끝날 수 있다.
// 평소에는 확대율이 배치에 반영될 때까지 두 프레임만 기다린다.
// 느린 전환 중에는 매 프레임 검사하지 않고 노드가 붙거나 크기를 얻을 때만 재시도한다.
function whenResumeViewportIsReady(
  viewportRef: RefObject<HTMLElement | null>,
  apply: (viewport: HTMLElement) => void,
): () => void {
  let frame: number | null = null;
  let mounted: MutationObserver | null = null;
  let resized: ResizeObserver | null = null;
  let observed: HTMLElement | null = null;
  let stopped = false;

  function stop() {
    stopped = true;
    if (frame !== null) cancelAnimationFrame(frame);
    mounted?.disconnect();
    resized?.disconnect();
  }

  function check() {
    frame = null;
    if (stopped) return;
    const viewport = viewportRef.current;
    if (viewport && viewport.clientWidth > 0 && viewport.clientHeight > 0) {
      stop();
      apply(viewport);
      return;
    }
    if (!mounted) {
      mounted = new MutationObserver(() => {
        if (viewportRef.current !== observed) schedule();
      });
      mounted.observe(document.body, { subtree: true, childList: true });
    }
    if (viewport !== observed) {
      resized?.disconnect();
      observed = viewport;
      if (viewport && typeof ResizeObserver === "function") {
        resized = new ResizeObserver(() => {
          if (viewport.clientWidth > 0 && viewport.clientHeight > 0) schedule();
        });
        resized.observe(viewport);
      }
    }
  }

  function schedule() {
    if (stopped || frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(check);
    });
  }

  schedule();
  return stop;
}

export function useStudioExactResumeContext(input: UseStudioExactResumeContextInput): void {
  const {
    projectId, documentId, workspace, focus, language, sourceVersion, resumeRequested, hydrated,
    pages, currentPageId, setCurrentPageId, selectedId, marqueeIds, setSelectedId, setMarqueeIds,
    zoom, setZoom, scrollLeft, scrollTop, viewportRef, updateViewport, tool, setTool, drawMode, setDrawMode,
    primaryToolActivatedRef, onRestored,
  } = input;
  const restoreIdentity = `${projectId ?? ""}\u0000${documentId ?? ""}`;
  const restoredRef = useRef(false);
  const attemptedPageSwitchRef = useRef<string | null>(null);
  const pendingViewportRef = useRef<{ pageId: string; stop: () => void } | null>(null);
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestPersistPayloadRef = useRef<WriteStudioExactResumeContextInput | null>(null);
  const hasPendingPersistFlushRef = useRef(false);

  const flushPendingPersist = () => {
    if (!hasPendingPersistFlushRef.current || !latestPersistPayloadRef.current) return;
    const payload = latestPersistPayloadRef.current;
    hasPendingPersistFlushRef.current = false;
    latestPersistPayloadRef.current = null;
    const storage = browserStorage();
    if (!storage) return;
    try {
      writeStudioExactResumeContext(storage, payload, window);
    } catch {
      // Resume state is convenience metadata and must never interrupt navigation or teardown.
    }
  };

  useLayoutEffect(() => {
    restoredRef.current = false;
    attemptedPageSwitchRef.current = null;
    return () => {
      pendingViewportRef.current?.stop();
      pendingViewportRef.current = null;
    };
  }, [restoreIdentity, resumeRequested]);

  useLayoutEffect(() => {
    const pending = pendingViewportRef.current;
    if (!pending || (hydrated && pending.pageId === currentPageId)) return;
    pending.stop();
    pendingViewportRef.current = null;
    // 복구가 다시 시작되면 새 원고가 준비됐을 때 재시도한다. 작가가 직접 옮긴 페이지는 유지한다.
    if (!hydrated) restoredRef.current = false;
  }, [currentPageId, hydrated]);

  useEffect(() => () => {
    flushPendingPersist();
  }, [restoreIdentity]);

  useLayoutEffect(() => {
    if (
      restoredRef.current
      || !resumeRequested
      || !hydrated
      || !projectId
      || !documentId
      || !workspace
    ) return;
    const storage = browserStorage();
    const context = storage
      ? readStudioExactResumeContext(storage, projectId, documentId)
      : null;
    if (!context) {
      restoredRef.current = true;
      return;
    }
    const targetPage = context.pageId
      ? pages.find((page) => page.id === context.pageId)
      : null;
    if (context.pageId && !targetPage) {
      restoredRef.current = true;
      return;
    }
    if (targetPage && currentPageId !== targetPage.id) {
      setCurrentPageId(targetPage.id);
      return;
    }
    const activePage = pages.find((page) => page.id === currentPageId) ?? pages[0];
    const availableIds = new Set(activePage?.elements.map((element) => element.id) ?? []);
    const restoredSelection = context.selectedElementIds.filter((id) => availableIds.has(id));
    if (restoredSelection.length > 1) {
      setSelectedId(null);
      setMarqueeIds([...restoredSelection]);
    } else {
      setMarqueeIds([]);
      setSelectedId(restoredSelection[0] ?? null);
    }
    setTool(context.tool);
    setDrawMode(context.drawMode);
    setZoom(context.zoom);
    restoredRef.current = true;
    const stop = whenResumeViewportIsReady(viewportRef, (viewport) => {
      pendingViewportRef.current = null;
      applyViewportResume(viewport, context.scrollLeft, context.scrollTop);
      updateViewport();
      const restoredContext = Object.freeze({
        ...context,
        pageId: activePage?.id ?? null,
        selectedElementIds: Object.freeze([...restoredSelection]),
      });
      onRestored?.(restoredContext);
      window.dispatchEvent(new CustomEvent(STUDIO_EXACT_RESUME_RESTORED_EVENT, {
        detail: restoredContext,
      }));
    });
    pendingViewportRef.current = { pageId: currentPageId, stop };
  }, [
    currentPageId,
    documentId,
    drawMode,
    hydrated,
    onRestored,
    pages,
    projectId,
    resumeRequested,
    setCurrentPageId,
    setDrawMode,
    setMarqueeIds,
    setSelectedId,
    setTool,
    setZoom,
    tool,
    updateViewport,
    viewportRef,
    workspace,
  ]);

  useLayoutEffect(() => {
    if (
      restoredRef.current
      || resumeRequested
      || !hydrated
      || !projectId
      || !documentId
      || !workspace
    ) return;
    if (focus) {
      restoredRef.current = true;
      return;
    }
    const storage = browserStorage();
    const context = storage
      ? readStudioExactResumeContext(storage, projectId, documentId)
      : null;
    if (!context) {
      restoredRef.current = true;
      return;
    }
    const targetPage = context.pageId
      ? pages.find((page) => page.id === context.pageId)
      : null;
    if (context.pageId && !targetPage) {
      restoredRef.current = true;
      return;
    }
    if (
      targetPage
      && currentPageId !== targetPage.id
      && attemptedPageSwitchRef.current !== targetPage.id
    ) {
      attemptedPageSwitchRef.current = targetPage.id;
      if (setCurrentPageId(targetPage.id)) return;
    }
    restoredRef.current = true;
    // 원고를 여는 사이 이미 선택한 도구는 유지하고, 페이지와 레이어 복원은 계속한다.
    if (!primaryToolActivatedRef.current) {
      setTool(context.tool);
      setDrawMode(context.drawMode);
    }
    if (selectedId !== null || marqueeIds.length > 0) return;
    const activePage = pages.find((page) => page.id === currentPageId) ?? pages[0];
    if (!activePage || (context.pageId !== null && context.pageId !== activePage.id)) return;
    const availableIds = new Set(activePage.elements.map((element) => element.id));
    const restoredSelection = context.selectedElementIds.filter((id) => availableIds.has(id));
    if (restoredSelection.length === 0) return;
    if (restoredSelection.length > 1) {
      setSelectedId(null);
      setMarqueeIds([...restoredSelection]);
    } else {
      setMarqueeIds([]);
      setSelectedId(restoredSelection[0] ?? null);
    }
  }, [
    currentPageId,
    documentId,
    focus,
    hydrated,
    marqueeIds.length,
    pages,
    primaryToolActivatedRef,
    projectId,
    resumeRequested,
    selectedId,
    setCurrentPageId,
    setDrawMode,
    setMarqueeIds,
    setSelectedId,
    setTool,
    workspace,
  ]);

  useEffect(() => {
    if (!hydrated || !projectId || !documentId) return;
    const storage = browserStorage();
    if (!storage) return;
    try {
      markStudioProjectOpened(storage, projectId, documentId, { target: window });
    } catch {
      // Server-owned or imported documents may not exist in the local project index.
    }
  }, [documentId, hydrated, projectId]);

  useEffect(() => {
    if (
      !hydrated
      || !projectId
      || !documentId
      || !workspace
      || !restoredRef.current
      || pendingViewportRef.current !== null
    ) return;
    const viewport = viewportRef.current;
    latestPersistPayloadRef.current = {
      projectId,
      documentId,
      workspace,
      pageId: currentPageId || null,
      selectedElementIds: selectedIds(selectedId, marqueeIds),
      zoom,
      scrollLeft: viewport?.scrollLeft ?? scrollLeft,
      scrollTop: viewport?.scrollTop ?? scrollTop,
      tool,
      drawMode,
      focus,
      language,
      sourceVersion,
    };
    hasPendingPersistFlushRef.current = true;
    if (persistTimerRef.current !== null) clearTimeout(persistTimerRef.current);
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      flushPendingPersist();
    }, 450);
    return () => {
      if (persistTimerRef.current !== null) clearTimeout(persistTimerRef.current);
      persistTimerRef.current = null;
    };
  }, [
    currentPageId,
    documentId,
    drawMode,
    focus,
    hydrated,
    language,
    marqueeIds,
    projectId,
    resumeRequested,
    scrollLeft,
    scrollTop,
    selectedId,
    sourceVersion,
    tool,
    viewportRef,
    workspace,
    zoom,
  ]);

  useEffect(() => () => {
    if (persistTimerRef.current !== null) clearTimeout(persistTimerRef.current);
    flushPendingPersist();
  }, []);
}
