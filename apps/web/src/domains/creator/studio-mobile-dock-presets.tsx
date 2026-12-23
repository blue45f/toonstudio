import { type ComponentProps, lazy, Suspense } from "react";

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
