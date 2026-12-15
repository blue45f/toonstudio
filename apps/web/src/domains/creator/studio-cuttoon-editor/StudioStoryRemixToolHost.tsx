/**
 * `/studio?tool=fresh-ideas` (리다이렉트 후 `/studio/draft/canvas?tool=fresh-ideas`) 라이브 진입 호스트.
 *
 * - `studio-ecosystem-lazy-registry`의 `fresh-ideas-workbench` / `story-find-replace-panel` 지연 청크만
 *   동적 로드하므로 초기 Studio 진입 번들을 0바이트도 늘리지 않는다.
 * - 열린 2D Konva 원고의 실제 `pages`를 `StudioLiveCanvasBridgeContext`로 공급해
 *   `extractEpisodeTelemetryForFreshIdeas` 실측 집계와 1클릭 캔버스 말풍선 레이어 주입(`commitPages`)을 즉시 수행한다.
 */
import { Compass, Layers, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactElement } from "react";

import type { PageState } from "../project/page-state";
import { StudioExpandedToolUiStage } from "./StudioExpandedToolUiStage";
import {
  getEcosystemLazyEntry,
  isDeferredEcosystemModule,
  loadEcosystemModule,
} from "./studio-ecosystem-lazy-registry";
import {
  StudioLiveCanvasBridgeContext,
  type StudioLiveCanvasBridgeValue,
} from "./studio-live-canvas-bridge-context";

type ActiveLiveTab = "fresh-ideas-workbench" | "story-find-replace-panel";

export interface StudioStoryRemixToolHostProps {
  readonly projectId?: string;
  readonly documentTitleKo?: string;
  readonly pages: readonly PageState[];
  readonly currentPageId: string;
  readonly commitPages: (
    nextPages: PageState[],
    options?: { readonly bypassReviewLock?: boolean },
  ) => boolean;
  readonly onClose?: () => void;
}

export function StudioStoryRemixToolHost({
  projectId,
  documentTitleKo,
  pages,
  currentPageId,
  commitPages,
  onClose,
}: StudioStoryRemixToolHostProps): ReactElement | null {
  const [dismissed, setDismissed] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveLiveTab>("fresh-ideas-workbench");
  const [loadedModule, setLoadedModule] = useState<Record<string, unknown> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activityNotice, setActivityNotice] = useState<string>("");

  const handleClose = useCallback(() => {
    setDismissed(true);
    if (typeof window !== "undefined" && window.location.search.includes("tool=fresh-ideas")) {
      try {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.delete("tool");
        window.history.replaceState(window.history.state, "", nextUrl.toString());
      } catch {
        // 테스트 JSDOM 환경 무시
      }
    }
    onClose?.();
  }, [onClose]);

  useEffect(() => {
    if (dismissed) return;
    let active = true;
    setLoadedModule(null);
    setLoadError(null);
    void loadEcosystemModule(activeTab).then(
      (mod) => {
        if (!active) return;
        if (isDeferredEcosystemModule(mod)) {
          setLoadError(mod.unavailableReason);
          return;
        }
        setLoadedModule(mod);
      },
      (caught: unknown) => {
        if (!active) return;
        setLoadError(caught instanceof Error ? caught.message : "작업대를 불러오지 못했어요.");
      },
    );
    return () => {
      active = false;
    };
  }, [activeTab, dismissed]);

  useEffect(() => {
    if (dismissed || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dismissed, handleClose]);

  const bridgeValue = useMemo<StudioLiveCanvasBridgeValue>(
    () => ({
      projectId: projectId?.trim() || "active-studio-workspace",
      documentTitleKo: documentTitleKo?.trim() || "현재 열린 원고",
      pages,
      currentPageId,
      commitPages,
    }),
    [commitPages, currentPageId, documentTitleKo, pages, projectId],
  );

  if (dismissed) return null;

  const entry = getEcosystemLazyEntry(activeTab);

  return (
    <StudioLiveCanvasBridgeContext.Provider value={bridgeValue}>
      <div
        data-testid="studio-fresh-ideas-tool-backdrop"
        className="fixed inset-0 z-[75] flex justify-end bg-canvas/60"
      >
        <aside
          role="dialog"
          aria-modal="false"
          aria-label="새 각도 발상 · 5-Lens 콘티 작업대"
          data-testid="studio-fresh-ideas-tool-drawer"
          className="flex h-full w-full max-w-3xl flex-col border-l border-line bg-canvas text-fg shadow-2xl [word-break:keep-all]"
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Compass size={16} className="shrink-0 text-accent" aria-hidden />
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold text-fg">
                  새 각도 발상 · 5-Lens 콘티 작업대
                </h2>
                <p className="truncate text-xs text-fg-2">
                  열린 캔버스 {pages.length}페이지 실측 연동 · 1클릭 말풍선 레이어 주입
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <div role="tablist" aria-label="발상·캔버스 주입 탭" className="inline-flex gap-1">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "fresh-ideas-workbench"}
                  data-testid="studio-fresh-ideas-tab-workbench"
                  onClick={() => setActiveTab("fresh-ideas-workbench")}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none ${
                    activeTab === "fresh-ideas-workbench"
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised"
                  }`}
                >
                  <Compass size={13} aria-hidden />
                  <span>5-Lens 콘티</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "story-find-replace-panel"}
                  data-testid="studio-fresh-ideas-tab-story-editor"
                  onClick={() => setActiveTab("story-find-replace-panel")}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-[background-color,border-color,color] duration-150 motion-reduce:transition-none ${
                    activeTab === "story-find-replace-panel"
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised"
                  }`}
                >
                  <Layers size={13} aria-hidden />
                  <span>말풍선 주입·치환</span>
                </button>
              </div>

              <button
                type="button"
                data-testid="studio-fresh-ideas-tool-close"
                onClick={handleClose}
                aria-label="새 각도 발상 작업대 닫기"
                className="grid min-h-11 min-w-11 place-items-center rounded-lg border border-line bg-card text-fg-2 transition-colors hover:bg-raised hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <X size={16} aria-hidden />
              </button>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
            {loadError ? (
              <p role="alert" className="rounded-xl border border-bad/40 bg-bad/10 p-4 text-xs text-bad">
                {loadError}
              </p>
            ) : !loadedModule || !entry ? (
              <p
                role="status"
                data-testid="studio-fresh-ideas-tool-loading"
                className="rounded-xl border border-line bg-panel p-4 text-xs text-fg-2"
              >
                5-Lens 콘티 작업대를 불러오는 중이에요...
              </p>
            ) : (
              <StudioExpandedToolUiStage
                loaderId={activeTab}
                primaryExportName={entry.primaryExportName}
                loadedModule={loadedModule}
                projectId={bridgeValue.projectId}
                onBack={() => setActiveTab("fresh-ideas-workbench")}
                onCloseDrawer={handleClose}
                onActivity={setActivityNotice}
                onCommitSeededCanvasPages={(nextPages, summary) => {
                  const committed = commitPages([...nextPages]);
                  if (committed) setActivityNotice(summary);
                  return committed;
                }}
              />
            )}
          </div>

          {activityNotice ? (
            <footer className="border-t border-line bg-panel px-4 py-2">
              <p
                role="status"
                aria-live="polite"
                data-testid="studio-fresh-ideas-tool-activity"
                className="text-xs font-medium text-fg-2"
              >
                {activityNotice}
              </p>
            </footer>
          ) : null}
        </aside>
      </div>
    </StudioLiveCanvasBridgeContext.Provider>
  );
}
