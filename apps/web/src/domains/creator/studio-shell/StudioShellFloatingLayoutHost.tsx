import { Suspense, lazy } from "react";

import { StudioCanvasFocusHost } from "./StudioCanvasFocusBar";
import { StudioShellFloatingLayoutManager } from "./StudioShellFloatingLayoutManager";
import { StudioShellFloatingLayoutProvider } from "./StudioShellFloatingLayoutProvider";

const LazyStudioMobileThumbArcBar = lazy(() =>
  import("./StudioMobileThumbArcBar").then((module) => ({
    default: module.StudioMobileThumbArcBar,
  })),
);
const LazyStudioHoldShortcutRibbon = lazy(() =>
  import("./StudioHoldShortcutRibbon").then((module) => ({
    default: module.StudioHoldShortcutRibbon,
  })),
);
const LazyStudioUniversalDropZone = lazy(() =>
  import("./StudioUniversalDropZone").then((module) => ({
    default: module.StudioUniversalDropZone,
  })),
);

/** Lazy document-lifetime owner for optional floating chrome and its durable preferences. */
export function StudioShellFloatingLayoutHost() {
  return (
    <StudioShellFloatingLayoutProvider>
      <StudioShellFloatingLayoutManager />
      <StudioCanvasFocusHost />
      <Suspense fallback={null}>
        <LazyStudioMobileThumbArcBar />
        <LazyStudioHoldShortcutRibbon />
        <LazyStudioUniversalDropZone />
      </Suspense>
    </StudioShellFloatingLayoutProvider>
  );
}
