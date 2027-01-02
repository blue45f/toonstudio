import { Suspense } from "react";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import "../studio-bg3d-panel-status-i18n";

import { useStudioBg3dProSuiteRuntime } from "./studio-bg3d-suite-runtime-context";

import type { StudioBg3dProductionWorkflowPanelProps } from "./StudioBg3dProductionWorkflowPanel";
import { StudioPanelLoading } from "../StudioLazySurfaceFallback";

const LazyProductionIntentPanel = lazyRetry(() => import("./StudioBg3dProductionIntentPanel").then((module) => ({ default: module.StudioBg3dProductionIntentPanel })), "StudioBg3dProductionIntentPanel");
const LazyProductionWorkflowPanel = lazyRetry(() => import("./StudioBg3dProductionWorkflowPanel").then((module) => ({ default: module.StudioBg3dProductionWorkflowPanel })), "StudioBg3dProductionWorkflowPanel");

function ProductionPanelLoading({ label }: { readonly label: string }) {
  return <StudioPanelLoading label={label} />;
}

/** Load cross-tool presets only when the connected director is actually mounted. */
export function StudioBg3dProductionIntentPanel() {
  const t = useT();
  const runtime = useStudioBg3dProSuiteRuntime();
  if (!runtime?.sceneSummary) return null;

  return (
    <Suspense fallback={<ProductionPanelLoading label={t("studio.bg3dPanelStatus.productionWorkflow.presetsLoading", "제작 프리셋 불러오는 중…")} />}>
      <LazyProductionIntentPanel />
    </Suspense>
  );
}

/** Keep workflow presentation out of the editor activation graph without deferring export locks. */
export function StudioBg3dProductionWorkflowPanel(props: StudioBg3dProductionWorkflowPanelProps) {
  const t = useT();
  const runtime = useStudioBg3dProSuiteRuntime();
  if (!runtime?.sceneSummary) return null;

  return (
    <Suspense fallback={<ProductionPanelLoading label={t("studio.bg3dPanelStatus.productionWorkflow.flowLoading", "3D 제작 흐름 불러오는 중…")} />}>
      <LazyProductionWorkflowPanel {...props} />
    </Suspense>
  );
}
