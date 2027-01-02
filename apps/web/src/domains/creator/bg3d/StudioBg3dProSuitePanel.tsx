import { Suspense, useState } from "react";

import { useStudioBg3dProSuiteRuntime } from "./studio-bg3d-suite-runtime-context";
import { StudioPanelLoading } from "../StudioLazySurfaceFallback";

import type { StudioBg3dProSuitePanelProps } from "./StudioBg3dProSuitePanelContent";
import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

export type {
  ProSuiteActiveTab,
  ProSuiteCategory,
  StudioBg3dProSuitePanelProps,
} from "./StudioBg3dProSuitePanelContent";

const LazyProSuiteContent = lazyRetry(async () => ({ default: (await import("./StudioBg3dProSuitePanelContent")).StudioBg3dProSuitePanel }), "StudioBg3dProSuitePanelContent");

/** Loads specialist tools on their first visible activation, then preserves their local state. */
export function StudioBg3dProSuitePanel(props: StudioBg3dProSuitePanelProps) {
  const t = useT();
  const runtime = useStudioBg3dProSuiteRuntime();
  const active = runtime?.proSuiteActive ?? true;
  const [hasActivated, setHasActivated] = useState(active);

  // The parent keeps tab panels mounted with `hidden`. Do not import the suite merely because
  // that hidden shell mounted. Once opened, retain it so switching tabs never erases edits.
  if (active && !hasActivated) setHasActivated(true);
  if (!active && !hasActivated) return null;

  return (
    <Suspense
      fallback={<StudioPanelLoading label={t("studio.canvas.panelLoading.proTools3d", "3D 전문 도구를 불러오는 중이에요.")} />}
    >
      <LazyProSuiteContent
        {...props}
        disabled={(props.disabled ?? false) || (runtime?.disabled ?? false)}
      />
    </Suspense>
  );
}
