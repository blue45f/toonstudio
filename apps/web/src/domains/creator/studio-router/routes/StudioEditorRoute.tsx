import { type ComponentType, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";

import { StudioOfflinePanelBoundary } from "../../offline/StudioOfflinePanelBoundary";
import { resolveStudioLocalDocumentSource } from "../../studio-local-document-source";
import { studioEditorInstanceKey } from "../../workspace/editor-scope";
import { studioWorkspaceDocumentIdentity } from "../../project/workspace-route";
import { StudioRouteLoading } from "../../StudioLazySurfaceFallback";
import { resolveStudioMobileTouchPlan } from "../../hardware/mobile-touch-flow";
import { MobileFullEditNotice } from "../../studio-shell/MobileFullEditNotice";
import { StudioDocumentLayout } from "../StudioDocumentLayout";
import { StudioDocumentRuntimeBoundary } from "../StudioDocumentRuntimeBoundary";
import { useStudioDraftScope } from "../useStudioDraftScope";

import { StudioEditorOpeningCover } from "./StudioEditorOpeningCover";

import type { StudioEditorRouteResolution } from "../studio-route-manifest";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { getActiveServiceStatusSlot, subscribeModalStatusSlot } from "@/shared/lib/modal-status-slot";

const LegacyStudioEditorAdapter = lazyRetry(
  () => import("../../studio-legacy-editor-adapter").then((module) => ({
    default: module.LegacyStudioEditorAdapter,
  })),
  "LegacyStudioEditorAdapter",
);

// Optional offline guidance must not trigger the global chunk-reload recovery.
const STUDIO_CONNECTIVITY_EVENT = "toonspectrum:studio-connectivity";
const STUDIO_OFFLINE_AUTOMATION_EVENT = "toonspectrum:studio-offline-automation";
const OFFLINE_AUTOMATION_TRIGGER_PHASES = new Set(["partial", "error", "skipped"]);

function hasOfflineNavigationFallback(): boolean {
  if (typeof performance === "undefined" || typeof performance.getEntriesByType !== "function") return false;
  try {
    return performance.getEntriesByType("navigation").some((entry) => (
      entry.entryType === "navigation"
      && (entry as PerformanceNavigationTiming).serverTiming?.some(
        (timing) => timing.name === "toonstudio-offline",
      ) === true
    ));
  } catch {
    return false;
  }
}

function hasVisibleServiceStatusSlot(): boolean {
  const slot = getActiveServiceStatusSlot();
  if (!slot) return false;
  if (slot.kind === "modal") return true;
  return slot.element.closest("dialog:not([open]), [hidden]") === null;
}

function shouldMountStudioOfflinePanelNow(): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  if (hasOfflineNavigationFallback()) return true;
  return hasVisibleServiceStatusSlot();
}

function isOfflineAutomationTriggerEvent(event: Event): event is CustomEvent<{ readonly phase: string; readonly message: string }> {
  if (!(event instanceof CustomEvent) || !event.detail || typeof event.detail !== "object") return false;
  const detail = event.detail as { readonly phase?: unknown; readonly message?: unknown };
  return typeof detail.phase === "string"
    && typeof detail.message === "string"
    && OFFLINE_AUTOMATION_TRIGGER_PHASES.has(detail.phase);
}

function DeferredStudioOfflinePanel() {
  const [needed, setNeeded] = useState(shouldMountStudioOfflinePanelNow);
  const [LoadedPanel, setLoadedPanel] = useState<ComponentType | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const pendingAutomationRef = useRef<unknown>(null);
  const replayingRef = useRef(false);

  useEffect(() => {
    if (needed || typeof window === "undefined") return;
    let active = true;
    let slotClickCleanup: (() => void) | null = null;
    const activate = () => { if (active) setNeeded(true); };
    const onConnectivity = (event: Event) => {
      if (!(event instanceof CustomEvent) || !event.detail || typeof event.detail !== "object") return;
      const detail = event.detail as { readonly mode?: unknown; readonly localOnly?: unknown };
      // Ignore the initial unverified capability probe ("reconnecting" with localOnly=false) so healthy cold starts stay idle.
      if (detail.mode === "offline" || detail.mode === "server-unavailable" || detail.localOnly === true) {
        activate();
      }
    };
    const syncSlot = () => {
      slotClickCleanup?.();
      slotClickCleanup = null;
      const slot = getActiveServiceStatusSlot();
      if (!slot) return;
      if (slot.kind === "modal" || slot.element.closest("dialog:not([open]), [hidden]") === null) {
        activate();
        return;
      }
      const trigger = slot.summary.closest("button");
      if (trigger) {
        trigger.addEventListener("click", activate, { once: true });
        slotClickCleanup = () => trigger.removeEventListener("click", activate);
      }
    };
    syncSlot();
    const unsubscribeSlot = subscribeModalStatusSlot(syncSlot);
    window.addEventListener("offline", activate);
    window.addEventListener(STUDIO_CONNECTIVITY_EVENT, onConnectivity);
    void (typeof navigator !== "undefined" ? navigator.storage?.estimate?.() : undefined)
      ?.then(({ usage, quota }) => {
        if (typeof usage === "number" && typeof quota === "number" && quota > 0 && usage / quota >= 0.9) {
          activate();
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
      slotClickCleanup?.();
      unsubscribeSlot();
      window.removeEventListener("offline", activate);
      window.removeEventListener(STUDIO_CONNECTIVITY_EVENT, onConnectivity);
    };
  }, [needed]);

  // Keep listening until the panel finishes mounting so events arriving in-flight (e.g. partial -> ready) are not dropped.
  useEffect(() => {
    if (LoadedPanel || typeof window === "undefined") return;
    const onAutomation = (event: Event) => {
      if (replayingRef.current) return;
      if (isOfflineAutomationTriggerEvent(event)) {
        pendingAutomationRef.current = event.detail;
        setNeeded(true);
      } else if (needed && event instanceof CustomEvent && event.detail && typeof event.detail === "object") {
        pendingAutomationRef.current = event.detail;
      }
    };
    window.addEventListener(STUDIO_OFFLINE_AUTOMATION_EVENT, onAutomation);
    return () => window.removeEventListener(STUDIO_OFFLINE_AUTOMATION_EVENT, onAutomation);
  }, [LoadedPanel, needed]);

  useEffect(() => {
    if (!needed || LoadedPanel || loadError !== null) return;
    let active = true;
    void import("../../offline/StudioOfflinePanel").then(
      (module) => {
        if (active) setLoadedPanel(() => module.StudioOfflinePanel);
      },
      (error: unknown) => {
        if (active) setLoadError(error);
      },
    );
    return () => { active = false; };
  }, [LoadedPanel, loadError, needed]);

  useEffect(() => {
    if (!LoadedPanel || pendingAutomationRef.current === null || typeof window === "undefined") return;
    const detail = pendingAutomationRef.current;
    pendingAutomationRef.current = null;
    replayingRef.current = true;
    try {
      window.dispatchEvent(new CustomEvent(STUDIO_OFFLINE_AUTOMATION_EVENT, { detail }));
    } finally {
      replayingRef.current = false;
    }
  }, [LoadedPanel]);

  if (loadError !== null) throw loadError;
  if (!LoadedPanel) return null;
  return <LoadedPanel />;
}

const StudioWorkspaceContextCoach = lazyRetry(
  () => import("../../studio-shell/StudioWorkspaceContextCoach").then((module) => ({
    default: module.StudioWorkspaceContextCoach,
  })),
  "StudioWorkspaceContextCoach",
);

const StudioEpisodeDocumentHandoff = lazyRetry(
  () => import("../../planning/StudioEpisodeDocumentHandoff").then((module) => ({
    default: module.StudioEpisodeDocumentHandoff,
  })),
  "StudioEpisodeDocumentHandoff",
);

const StoryNativeEditorHandoff = lazyRetry(
  () => import("../../planning/story-beats/StoryNativeEditorHandoff").then((module) => ({ default: module.StoryNativeEditorHandoff })),
  "StoryNativeEditorHandoff",
);

export function StudioEditorRoute({ resolution }: {
  readonly resolution: StudioEditorRouteResolution;
}) {
  const t = useT();
  const { data: session } = useSession();
  const authScopeKey = session?.user?.id ?? null;
  const location = useLocation();
  const source = useMemo(() => {
    let storage: Storage | null = null;
    try {
      if (typeof window !== "undefined") storage = window.localStorage;
    } catch {
      // Keep unknown sources locked when browser storage cannot be inspected.
    }
    return resolveStudioLocalDocumentSource(resolution.workspaceRoute, storage, location.search);
  }, [location.search, resolution.workspaceRoute]);
  const route = source.route;
  const identity = studioWorkspaceDocumentIdentity(route);
  const draftScope = useStudioDraftScope(identity, authScopeKey);
  const editorKey = studioEditorInstanceKey({
    authScopeKey,
    canonicalDocumentIdentity: route.projectId && route.documentId ? identity : null,
    draftSessionEpoch: draftScope.epoch,
    remixId: route.remixSourceWorkId,
    workId: route.workId,
  });

  useEffect(() => {
    if (route.surface === "bg3d") {
      void import("../../bg3d/StudioBackground3D").catch(() => undefined);
    } else if (route.surface === "poser") {
      void import("../../vrm/StudioVrmPoser").catch(() => undefined);
    }
    if (
      typeof window === "undefined"
      || typeof window.matchMedia !== "function"
      || window.matchMedia("(max-width: 1023px)").matches
    ) {
      // 폰·좁은 태블릿의 그리기 독(펜·되돌리기)은 편집기가 그려진 뒤에야 따로 받기 시작해서 몇 초 늦게 붙었다.
      // 편집기 코드와 나란히 미리 받아 둔다(데스크톱은 독을 쓰지 않으니 받지 않는다).
      if (route.surface === "canvas" && typeof window !== "undefined") {
        void import("../../StudioMobileEditingDock").catch(() => undefined);
      }
      return;
    }

    // Start the inspector request beside the editor chunk so the canvas remains the critical paint
    // without introducing a second waterfall for the desktop properties rail.
    void import("../../inspector/inspector-aside-loader")
      .then(({ preloadStudioInspectorAside }) => preloadStudioInspectorAside())
      .catch(() => undefined);
  }, [route.surface]);

  if (source.redirectHref) {
    return <Navigate replace state={location.state} to={`${source.redirectHref}${location.hash}`} />;
  }

  const { projectId, documentId } = route;
  const episodeId = new URLSearchParams(location.search).get("episode");
  const handoffTokens = new URLSearchParams(location.search).getAll("storyHandoff");
  const storyHandoff = handoffTokens.length === 1 ? handoffTokens[0] : undefined;
  return (
    <StudioDocumentRuntimeBoundary documentKey={editorKey}>
      <StudioDocumentLayout
        draftSessionEpoch={draftScope.epoch}
        studioRoute={route}
      >
        {route.surface === "poser" ? (
          <Suspense fallback={null}>
            <StudioWorkspaceContextCoach surface={route.surface} />
          </Suspense>
        ) : null}
        {/*
          표면별 터치 경계는 studio-mobile-touch-flow 정본 계획을 그대로 소비한다.
          예전처럼 모든 표면에 "모바일 도크 그리기"를 약속하면, 도크가 없는 3D 배경·포저·
          DCC 표면에서 "눌렀는데 안 되는" 거짓 안내가 된다 — 되는/안 되는 목록은 표면마다 다르다.
        */}
        {route.surface !== "bg3d" && (() => {
          const touchPlan = resolveStudioMobileTouchPlan(route.surface);
          return (
            <MobileFullEditNotice
              startCollapsed={route.surface === "canvas"}
              surfaceId={`studio-editor-${route.surface}`}
              surfaceLabel={touchPlan.label}
              mobileCapabilities={touchPlan.canDo}
              mobileLimitations={touchPlan.cannotDo}
              touchTier={touchPlan.tier}
            />
          );
        })()}
        <StudioOfflinePanelBoundary>
          <DeferredStudioOfflinePanel />
        </StudioOfflinePanelBoundary>
        {route.surface === "canvas" ? (
          <StudioEditorOpeningCover projectOverviewHref={projectId ? `/studio/p/${encodeURIComponent(projectId)}/overview` : undefined} />
        ) : null}
        <Suspense fallback={route.surface === "canvas" ? null : <StudioRouteLoading label={t("studio.canvas.shell.loadingEditor", "Studio 편집기를 여는 중...")} />}>
          <LegacyStudioEditorAdapter
            remixId={route.remixSourceWorkId}
            studioRoute={route}
            renderEpisodeHandoff={route.workId === null && projectId && documentId && (episodeId !== null || storyHandoff !== undefined)
              ? (editor) => (
                <Suspense fallback={null}>
                  {storyHandoff !== undefined ? <StoryNativeEditorHandoff key={storyHandoff} projectId={projectId} documentId={documentId} token={storyHandoff} editor={editor} />
                    : <StudioEpisodeDocumentHandoff key={episodeId} projectId={projectId} documentId={documentId} search={location.search} editor={editor} />}
                </Suspense>
              ) : undefined}
          />
        </Suspense>
      </StudioDocumentLayout>
    </StudioDocumentRuntimeBoundary>
  );
}
