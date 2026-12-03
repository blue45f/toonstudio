import { legacyStudioEditorHref, readInitialDocumentPathname } from "./studio-entry-redirect";
import { lazy, Suspense } from "react";
import { matchRoutes, Navigate, Route, Routes, useLocation } from "react-router-dom";

import { appRoutes } from "./groups/app-routes";
import { CommandPaletteEventBridge } from "./command-palette-event-bridge";
import { RouteFallback } from "./route-fallback";
import { RouteStage } from "./route-stage";
import { useRouteTitle } from "./route-titles";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { ErrorBoundary } from "@/app/errors/error-boundary";
import { useRouteSeoPolicy } from "@/shared/seo/use-document-title";
import { SiteRouteExperienceBoundary } from "@/shared/components/SiteRouteExperienceBoundary";
import { StudioOfflineRuntimeBoundary } from "@/domains/creator/offline/StudioOfflineRuntimeBoundary";
import { isStudioOfflineRuntimePath } from "@/domains/creator/offline/studio-offline-runtime-path";
import {
  isStudioWorkspaceLocation,
  isStudioWorkspaceRoutePathname,
} from "@/domains/creator/studio-workspace-route";

const StudioOfflineRuntime = lazy(
  () => import("@/domains/creator/offline/StudioOfflineRuntime").then((module) => ({
    default: module.StudioOfflineRuntime,
  })),
);

// This module lives for one browser document. Retain editor delivery mode across SPA transitions,
// but do not load cross-origin isolation for the lightweight Studio home, assets or learning pages.
const INITIAL_DOCUMENT_PATHNAME = readInitialDocumentPathname();

const StudioCrossOriginIsolationGate = lazyRetry(
  () => import("@/app/StudioCrossOriginIsolationGate").then((module) => ({
    default: module.StudioCrossOriginIsolationGate,
  })),
  "StudioCrossOriginIsolationGate",
);

/** Render the registered application routes inside their loading and error boundaries. */
function AppRouteTree({
  pathname, search, title,
}: Readonly<{ pathname: string; search: string; title: string }>) {
  return (
    <RouteStage pathname={pathname} search={search} accessibleTitle={title}>
      <ErrorBoundary resetKey={`${pathname}${search}`}>
        {isStudioOfflineRuntimePath(pathname) ? (
          <StudioOfflineRuntimeBoundary>
            <Suspense fallback={null}><StudioOfflineRuntime /></Suspense>
          </StudioOfflineRuntimeBoundary>
        ) : null}
        <CommandPaletteEventBridge />
        <Suspense fallback={<RouteFallback accessibleTitle={title} />}>
          <Routes>
            {appRoutes.map(({ element, id, path }) => (
              <Route key={id} id={id} path={path} element={element} />
            ))}
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </RouteStage>
  );
}

/** Render application routing with cross-origin isolation limited to editor workspaces. */
export function AppRouter() {
  const { pathname, search, hash, state } = useLocation();
  const routeTitle = useRouteTitle(pathname, search);
  useRouteSeoPolicy(pathname);
  // 라우터가 이 경로를 404로 그리는지. 깊은 404(/library/없는-경로)는 첫 마디만으로 가려낼 수 없다.
  const notFound = matchRoutes(appRoutes, pathname)?.at(-1)?.route.id === "not-found";

  const legacyEditorHref = legacyStudioEditorHref(pathname, search, hash);
  if (legacyEditorHref) return <Navigate replace state={state} to={legacyEditorHref} />;

  const documentWasStudioEditor = isStudioWorkspaceRoutePathname(
    INITIAL_DOCUMENT_PATHNAME ?? pathname,
  );
  const currentIsStudioEditor = isStudioWorkspaceLocation({ pathname, search });
  const routeTree = (
    <SiteRouteExperienceBoundary routeTitle={routeTitle} notFound={notFound}>
      <AppRouteTree pathname={pathname} search={search} title={routeTitle} />
    </SiteRouteExperienceBoundary>
  );
  const needsIsolationGate = currentIsStudioEditor || documentWasStudioEditor
    || globalThis.crossOriginIsolated === true;

  if (!needsIsolationGate) return routeTree;

  return (
    <Suspense fallback={<RouteFallback accessibleTitle={routeTitle} />}>
      <StudioCrossOriginIsolationGate
        pathname={pathname}
        documentWasStudio={documentWasStudioEditor}
        pending={<RouteFallback accessibleTitle={routeTitle} />}
      >
        {routeTree}
      </StudioCrossOriginIsolationGate>
    </Suspense>
  );
}
