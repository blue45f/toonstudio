import { Suspense } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

import { StudioCanvasFocusHost } from "./StudioCanvasFocusBar";
import { StudioShellFloatingLayoutManager } from "./StudioShellFloatingLayoutManager";
import { StudioShellFloatingLayoutProvider } from "./StudioShellFloatingLayoutProvider";

const LazyStudioMobileThumbArcBar = lazyRetry(
  () =>
    import("./StudioMobileThumbArcBar").then((module) => ({
      default: module.StudioMobileThumbArcBar,
    })),
  "StudioMobileThumbArcBar",
);
const LazyStudioHoldShortcutRibbon = lazyRetry(
  () =>
    import("./StudioHoldShortcutRibbon").then((module) => ({
      default: module.StudioHoldShortcutRibbon,
    })),
  "StudioHoldShortcutRibbon",
);
const LazyStudioUniversalDropZone = lazyRetry(
  () =>
    import("./StudioUniversalDropZone").then((module) => ({
      default: module.StudioUniversalDropZone,
    })),
  "StudioUniversalDropZone",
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
