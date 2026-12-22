import { ArrowRight, ChevronDown, FolderOpen, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigationType } from "react-router-dom";

import { useI18n } from "@/shared/lib/i18n";
import Link from "@/shared/navigation/router-link";
import {
  activeProjectIdFromLocation,
  contextualProjectHref,
  readActiveProjectContext,
  supportsActiveProjectBridge,
  writeActiveProjectContext,
} from "./active-project-context";
import { EXAMPLE_PROJECT_ID } from "../workspace/example-project-content";
import { SAMPLE_PROJECT_ID } from "../workspace/sample-manuscript-content";
import { useProjectReturnHref } from "./use-project-return-href";
import { useStudioProjectLibrary } from "./useStudioProjectLibrary";

const DISMISS_KEY_PREFIX = "toonstudio:active-project-bridge:dismissed:";
const RETURN_KEY = "toonstudio:active-project-bridge:return:v1";
type ReturnAction = "project" | "contextual";
interface ReturnMarker {
  readonly historyKey: string;
  readonly pathname: string;
  readonly routeProjectId: string | null;
  readonly projectId: string;
  readonly action: ReturnAction;
}

function contextStorage(): Storage | null {
  try { return typeof window === "undefined" ? null : window.sessionStorage; }
  catch { return null; }
}

function readReturnMarker(): ReturnMarker | null {
  try {
    const raw = contextStorage()?.getItem(RETURN_KEY);
    if (!raw || raw.length > 2048) return null;
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object"
      || !("historyKey" in value) || typeof value.historyKey !== "string" || value.historyKey.length > 256
      || !("pathname" in value) || typeof value.pathname !== "string" || value.pathname.length > 512
      || !("routeProjectId" in value) || (value.routeProjectId !== null && (typeof value.routeProjectId !== "string" || value.routeProjectId.length > 160))
      || !("projectId" in value) || typeof value.projectId !== "string" || !value.projectId || value.projectId.length > 160
      || !("action" in value) || (value.action !== "project" && value.action !== "contextual")) return null;
    return { historyKey: value.historyKey, pathname: value.pathname, routeProjectId: value.routeProjectId, projectId: value.projectId, action: value.action };
  } catch { return null; }
}

function isNativeProjectHistoryReturn(): boolean {
  return globalThis.performance?.getEntriesByType?.("navigation").some((entry) => "type" in entry && entry.type === "back_forward") ?? false;
}

function dismissKey(pathname: string, projectId: string): string {
  const area = pathname.split("/").filter(Boolean)[0] ?? "home";
  return `${DISMISS_KEY_PREFIX}${area}:${projectId}`;
}

/** 공개 머리가 비워 둔 오른쪽 자리. 있으면 표지 단추를 그 자리에 둔다(머리 아래 띠를 만들지 않는다). */
function useHeaderReturnAnchor(): HTMLElement | null {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (typeof document === "undefined") return;
    setAnchor(document.querySelector<HTMLElement>("[data-manuscript-return-anchor]"));
  }, []);
  return anchor;
}

export function ActiveProjectContextBridge() {
  const { pathname, search, key: historyKey } = useLocation();
  const navigationType = useNavigationType();
  const previousHistoryKey = useRef<string | null>(null);
  const korean = useI18n((state) => state.lang.startsWith("ko"));
  const locale = korean ? "ko" : "en";
  const library = useStudioProjectLibrary(locale, "active");
  const [dismissed, setDismissed] = useState(false);
  const asideRef = useRef<HTMLElement>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const summaryRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const headerAnchor = useHeaderReturnAnchor();
  const routeKey = `${pathname}${search}`;
  const explicitProjectId = useMemo(
    () => activeProjectIdFromLocation(pathname, search),
    [pathname, search],
  );
  // 탭·검색 조건은 작품 선택을 바꾸지 않는다. URL이 다른 작품을 명시하면 기존 우선순위를 따른다.
  const selectionKey = `${pathname}\n${explicitProjectId ?? ""}`;
  const [manualSelection, setManualSelection] = useState<{ selectionKey: string; projectId: string } | null>(() => {
    const marker = readReturnMarker();
    return isNativeProjectHistoryReturn() && marker?.historyKey === historyKey && marker.pathname === pathname
      && marker.routeProjectId === explicitProjectId ? { selectionKey, projectId: marker.projectId } : null;
  });
  const manualProjectId = manualSelection?.selectionKey === selectionKey ? manualSelection.projectId : null;
  const storedProjectId = readActiveProjectContext(contextStorage());
  const projectOptions = useMemo(() => [...library.projects]
    .sort((left, right) => Date.parse(right.lastOpenedAt) - Date.parse(left.lastOpenedAt)), [library.projects]);
  const recentProject = projectOptions[0] ?? null;
  const selectedProject = projectOptions.find((project) => project.id === manualProjectId)
    ?? projectOptions.find((project) => project.id === explicitProjectId)
    ?? projectOptions.find((project) => project.id === storedProjectId)
    ?? recentProject;

  useEffect(() => {
    if (!selectedProject || typeof window === "undefined") return;
    writeActiveProjectContext(contextStorage(), selectedProject.id);
  }, [selectedProject]);

  useEffect(() => {
    if (!selectedProject || typeof window === "undefined") {
      setDismissed(false);
      return;
    }
    try {
      setDismissed(window.sessionStorage.getItem(dismissKey(pathname, selectedProject.id)) === "1");
    } catch {
      setDismissed(false);
    }
  }, [pathname, selectedProject]);

  useEffect(() => {
    const details = detailsRef.current;
    if (!details) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented || !details.open) return;
      details.open = false;
      summaryRef.current?.focus();
      event.preventDefault();
      event.stopPropagation();
    };
    // 떠서 열리는 메뉴는 바깥을 누르면 닫힌다.
    const onPointerDown = (event: PointerEvent) => {
      if (details.open && event.target instanceof Node && !details.contains(event.target)) details.open = false;
    };
    details.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      details.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [dismissed, routeKey, selectedProject?.id]);

  useEffect(() => {
    const returnedInApp = navigationType === "POP" && previousHistoryKey.current !== null && previousHistoryKey.current !== historyKey;
    previousHistoryKey.current = historyKey;
    const restore = (historyReturn: boolean) => {
      const marker = readReturnMarker();
      if (!marker || marker.historyKey !== historyKey || marker.pathname !== pathname
        || marker.routeProjectId !== explicitProjectId || marker.projectId !== selectedProject?.id) return;
      const details = detailsRef.current;
      if (!details || dismissed) return;
      try { contextStorage()?.removeItem(RETURN_KEY); } catch { /* 저장이 막혀도 현재 화면은 유지한다. */ }
      if (!historyReturn) return;
      const focused = document.activeElement;
      // 일반 진입과 외부 입력의 초점은 건드리지 않고, 표식을 만든 뒤로 복귀에만 적용한다.
      if (focused && focused !== document.body && focused !== document.documentElement
        && focused.id !== "main-content" && !asideRef.current?.contains(focused)) return;
      const target = details.querySelector<HTMLAnchorElement>(`[data-active-project-return-action="${marker.action}"]`);
      if (!target) return;
      details.open = true;
      target.focus({ preventScroll: true });
    };
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) restore(true); };
    restore(returnedInApp || isNativeProjectHistoryReturn());
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [dismissed, explicitProjectId, historyKey, navigationType, pathname, selectedProject?.id]);

  const connected = supportsActiveProjectBridge(pathname) && !dismissed;
  const returnHref = useProjectReturnHref(
    connected ? selectedProject?.id : undefined, selectedProject?.lastOpenedDocumentId,
  );
  if (!connected || !selectedProject) return null;
  // 예제·샘플 원고는 돌아갈 '내 원고'가 아니다. 진짜 원고에만 표지 단추를 둔다.
  if (selectedProject.id === EXAMPLE_PROJECT_ID || selectedProject.id === SAMPLE_PROJECT_ID) return null;

  const contextual = contextualProjectHref(pathname, selectedProject.id);
  const projectHref = `/studio/p/${encodeURIComponent(selectedProject.id)}/overview`;
  const close = () => {
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem(dismissKey(pathname, selectedProject.id), "1");
      } catch {
        // Dismiss in memory when storage is unavailable.
      }
    }
    if (asideRef.current?.contains(document.activeElement)) {
      document.getElementById("main-content")?.focus({ preventScroll: true });
    }
    setDismissed(true);
  };
  const selectProject = (projectId: string) => {
    setManualSelection({ selectionKey, projectId });
    setDismissed(false);
    if (typeof window !== "undefined") {
      writeActiveProjectContext(contextStorage(), projectId);
    }
  };

  const rememberReturn = (event: MouseEvent<HTMLAnchorElement>, action: ReturnAction) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const href = event.currentTarget.getAttribute("href");
    if (!href?.startsWith("/") || href.startsWith("//")) return;
    // 현재 작품의 내부 이동 원점만 기록하며 주소 query·원고·저장 상태는 복제하지 않는다.
    try {
      contextStorage()?.setItem(RETURN_KEY, JSON.stringify({ historyKey, pathname, routeProjectId: explicitProjectId, projectId: selectedProject.id, action }));
    } catch { /* 복귀 표식이 없어도 기존 링크 이동은 계속한다. */ }
  };

  // 머리 오른쪽의 원고 표지 단추(44px): 누르면 그 원고로 돌아간다. 작품 바꾸기·연결 행동은 옆 접힘 메뉴에 그대로 있다.
  // 계정 사진으로 보이지 않게 세로 종이 모양으로 그리고, 넓은 화면에서는 하는 일을 글로도 보인다.
  const bridge = (
    <aside
      ref={asideRef}
      data-active-project-context="true"
      data-active-project-variant="chip"
      aria-label={korean ? "현재 작품 연결" : "Current work connection"}
      className={headerAnchor ? "relative flex items-center gap-1" : "relative z-30 mx-auto mt-2 flex w-full max-w-[var(--site-content-max,82.5rem)] items-center justify-end gap-1 px-[var(--site-page-gutter,1rem)]"}
    >
      {returnHref && (
        <Link
          href={returnHref}
          className="active-manuscript-return"
          data-active-manuscript-return="true"
          aria-label={korean ? `${selectedProject.title} 원고로 돌아가기` : `Back to draft: ${selectedProject.title}`}
          data-tooltip={korean ? `${selectedProject.title} 원고로 돌아가기` : `Back to draft: ${selectedProject.title}`}
        >
          <span aria-hidden="true" className="active-manuscript-return__cover">{selectedProject.title.trim().slice(0, 1) || "·"}</span>
          <span className="active-manuscript-return__label">{korean ? "원고로 돌아가기" : "Back to draft"}</span>
        </Link>
      )}
      <details
        key={routeKey}
        ref={detailsRef}
        className="group relative min-w-0 max-w-full"
        onToggle={(event) => {
          if (event.currentTarget !== detailsRef.current || event.currentTarget.open) return;
          if (menuRef.current?.contains(document.activeElement)) summaryRef.current?.focus();
        }}
      >
        <summary
          ref={summaryRef}
          aria-controls={menuId}
          data-tooltip={selectedProject.title}
          className="grid size-11 cursor-pointer list-none place-items-center rounded-full text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden"
        >
          <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
          <span className="sr-only">{korean ? "현재 작품" : "Current work"}</span>
          <strong data-active-project-title="true" className="sr-only">{selectedProject.title}</strong>
        </summary>
        <div ref={menuRef} id={menuId} role="region" aria-label={korean ? "현재 작품 메뉴" : "Current work menu"} className="absolute right-0 top-[calc(100%+4px)] z-40 grid w-[min(24rem,calc(100vw-2rem))] gap-3 rounded-xl border border-line bg-panel p-3.5 shadow-[var(--elevation-2)]">
          <div className="min-w-0">
            {projectOptions.length > 1 ? (
              <label className="block min-w-0 text-xs font-medium text-fg-2">
                {korean ? "작품 바꾸기" : "Change work"}
                <select
                  data-active-project-selector="true"
                  value={selectedProject.id}
                  onChange={(event) => selectProject(event.target.value)}
                  className="mt-1.5 min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-3 text-sm font-medium text-fg outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/30"
                >
                  {projectOptions.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}
                </select>
              </label>
            ) : (
              <p className="break-words text-sm font-medium text-fg [overflow-wrap:anywhere]">{selectedProject.title}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={contextual.href} data-active-project-return-action="contextual" onClick={(event) => rememberReturn(event, "contextual")} className="ink-arrow inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-xs font-semibold text-on-accent transition-colors hover:bg-accent-2 motion-reduce:transition-none">
              {korean ? contextual.labelKo : contextual.labelEn}
              <ArrowRight size={15} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
            </Link>
            <Link href={projectHref} data-active-project-return-action="project" onClick={(event) => rememberReturn(event, "project")} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors hover:border-line-strong hover:text-fg motion-reduce:transition-none">
              <FolderOpen size={15} strokeWidth={1.5} aria-hidden="true" />
              {korean ? "프로젝트" : "Project"}
            </Link>
            <button type="button" onClick={close} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg motion-reduce:transition-none">
              <X size={15} strokeWidth={1.5} aria-hidden="true" />
              {korean ? "이 작품 안내 숨기기" : "Hide work notice"}
            </button>
          </div>
        </div>
      </details>
    </aside>
  );
  return headerAnchor ? createPortal(bridge, headerAnchor) : bridge;
}

export default ActiveProjectContextBridge;
