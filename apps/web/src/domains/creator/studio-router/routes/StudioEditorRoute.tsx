import { lazy, Suspense, useEffect, useMemo } from "react";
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

const LegacyStudioEditorAdapter = lazyRetry(
  () => import("../../studio-legacy-editor-adapter").then((module) => ({
    default: module.LegacyStudioEditorAdapter,
  })),
  "LegacyStudioEditorAdapter",
);

// Optional offline guidance must not trigger the global chunk-reload recovery.
const StudioOfflinePanel = lazy(
  () => import("../../offline/StudioOfflinePanel").then((module) => ({ default: module.StudioOfflinePanel })),
);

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
          <Suspense fallback={null}><StudioOfflinePanel /></Suspense>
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
