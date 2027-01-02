import { Suspense, type ReactNode } from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

import type { AdjustmentElement } from "../layer/studio-adjustment-element-guard";

const StudioAdjustmentElGroup = lazyRetry(
  () => import("./StudioAdjustmentElGroup").then((module) => ({ default: module.StudioAdjustmentElGroup })),
  "StudioAdjustmentElGroup",
);

export function StudioAdjustmentElLazyBoundary({
  element,
  composite,
  pixelRatio,
  width,
  height,
  cacheKey,
  children,
}: {
  element: AdjustmentElement;
  composite: string;
  pixelRatio: number;
  width: number;
  height: number;
  cacheKey: string;
  children: ReactNode;
}) {
  return (
    <Suspense fallback={<>{children}</>}>
      <StudioAdjustmentElGroup element={element} composite={composite} pixelRatio={pixelRatio} width={width} height={height} cacheKey={cacheKey}>
        {children}
      </StudioAdjustmentElGroup>
    </Suspense>
  );
}
