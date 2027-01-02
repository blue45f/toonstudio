import { type ComponentProps, Suspense } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

// Heavy dock surfaces share the lazy boundary rather than importing from the dock body.
const LazyStudioShapeControls = lazyRetry(
  () => import("./studio-cuttoon-editor/StudioShapeControls").then((mod) => ({ default: mod.StudioShapeControls })),
  "StudioMobileDockShapeControls",
);
const LazyStudioCanvasGestureGuidePopover = lazyRetry(
  () => import("./studio-shell/StudioCanvasGestureGuidePopover").then(({ StudioCanvasGestureGuidePopover: Guide }) => ({ default: Guide })),
  "StudioCanvasGestureGuidePopover",
);

const LazyStudioMobileSheetHandle = lazyRetry(
  () =>
    import("./hardware/StudioMobileSheetHandle").then(({ StudioMobileSheetHandle }) => ({
      default: StudioMobileSheetHandle,
    })),
  "StudioMobileSheetHandle",
);

export function StudioShapeControls(
  props: ComponentProps<typeof import("./studio-cuttoon-editor/StudioShapeControls").StudioShapeControls>,
) {
  return <LazyStudioShapeControls {...props} />;
}

export function StudioCanvasGestureGuidePopover(
  props: ComponentProps<typeof import("./studio-shell/StudioCanvasGestureGuidePopover").StudioCanvasGestureGuidePopover>,
) {
  return <LazyStudioCanvasGestureGuidePopover {...props} />;
}

export function StudioMobileSheetHandleBoundary(
  props: ComponentProps<typeof import("./hardware/StudioMobileSheetHandle").StudioMobileSheetHandle>
) {
  return (
    <Suspense fallback={<div aria-hidden className="min-h-11 lg:hidden" />}>
      <LazyStudioMobileSheetHandle {...props} />
    </Suspense>
  );
}
