import { legacyStudioEditorHref, readInitialDocumentPathname } from "./studio-entry-redirect";
import { lazy, Suspense, useEffect, useMemo } from "react";
import { matchRoutes, Navigate, Route, Routes, useLocation } from "react-router-dom";

import { appRoutes } from "./groups/app-routes";
import { CommandPaletteEventBridge } from "./command-palette-event-bridge";
import { RouteFallback } from "./route-fallback";
import { RouteStage } from "./route-stage";
import { useRouteTitle } from "./route-titles";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useI18n } from "@/shared/lib/i18n";
import { ErrorBoundary } from "@/app/errors/error-boundary";
import { SiteRouteExperienceBoundary } from "@/shared/components/SiteRouteExperienceBoundary";
import { StudioOfflineRuntimeBoundary } from "@/domains/creator/offline/StudioOfflineRuntimeBoundary";
import { isStudioOfflineRuntimePath } from "@/domains/creator/offline/studio-offline-runtime-path";
import {
  isStudioWorkspaceLocation,
  isStudioWorkspaceRoutePathname,
} from "./studio-route-predicates";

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
function AppRouteTree({ pathname, search, title }: Readonly<{ pathname: string; search: string; title: string }>) {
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
  const lang = useI18n((state) => state.lang);
  useEffect(() => {
    let cancelled = false;
    void import("@/shared/seo/route-seo-policy-entry")
      .then((mod) => {
        if (!cancelled) mod.applyRouteSeoPolicy(pathname, lang);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pathname, lang]);
  const notFound = useMemo(() => matchRoutes(appRoutes, pathname)?.at(-1)?.route.id === "not-found", [pathname]); // 깊은 404 판별용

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
