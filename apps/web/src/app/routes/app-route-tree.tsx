import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";

import { appRoutes } from "./groups/app-routes";
import { CommandPaletteEventBridge } from "./command-palette-event-bridge";
import { RouteFallback } from "./route-fallback";
import { RouteStage } from "./route-stage";

import { ErrorBoundary } from "@/app/errors/error-boundary";
import { StudioOfflineRuntimeBoundary } from "@/domains/creator/offline/StudioOfflineRuntimeBoundary";
import { isStudioOfflineRuntimePath } from "@/domains/creator/offline/studio-offline-runtime-path";

const StudioOfflineRuntime = lazy(
  () => import("@/domains/creator/offline/StudioOfflineRuntime").then((module) => ({
    default: module.StudioOfflineRuntime,
  })),
);

/** Render the registered application routes inside their loading and error boundaries. */
export function AppRouteTree({
  pathname,
  search,
  title,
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
