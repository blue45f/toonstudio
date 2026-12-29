import { type ComponentProps, lazy, Suspense } from "react";

// Heavy dock surfaces share the lazy boundary rather than importing from the dock body.
export const StudioShapeControls = lazy(() => import("./studio-cuttoon-editor/StudioShapeControls")
  .then(mod => ({ default: mod.StudioShapeControls })));
export const StudioCanvasGestureGuidePopover = lazy(() => import("./studio-shell/StudioCanvasGestureGuidePopover")
  .then(({ StudioCanvasGestureGuidePopover: Guide }) => ({ default: Guide })));

const LazyStudioMobileSheetHandle = lazy(() =>
  import("./hardware/StudioMobileSheetHandle").then(({ StudioMobileSheetHandle }) => ({
    default: StudioMobileSheetHandle,
  }))
);

export function StudioMobileSheetHandleBoundary(
  props: ComponentProps<typeof import("./hardware/StudioMobileSheetHandle").StudioMobileSheetHandle>
) {
  return (
    <Suspense fallback={<div aria-hidden className="min-h-11 lg:hidden" />}>
      <LazyStudioMobileSheetHandle {...props} />
    </Suspense>
  );
}
