import { Suspense, useState } from "react";

import type { StudioBg3dViewPanelBridgeProps } from "./StudioBg3dViewPanel";
import { StudioPanelLoading } from "../StudioLazySurfaceFallback";
import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const ViewPanel = lazyRetry(() => import("./StudioBg3dViewPanel").then(({ StudioBg3dViewPanel }) => ({ default: StudioBg3dViewPanel })), "StudioBg3dViewPanel");

/** Load on first use, then retain the mounted panel across tab switches. */
export function StudioBg3dViewPanel(props: StudioBg3dViewPanelBridgeProps) {
  const t = useT();
  const [activated, setActivated] = useState(!props.hidden);
  // A guarded update of this component records the first visible render without an effect or
  // a mutable ref. Later hidden renders must preserve the panel's in-progress UI state.
  if (!props.hidden && !activated) setActivated(true);
  if (props.hidden && !activated) return null;

  return (
    <Suspense
      fallback={
        <div hidden={props.hidden}>
          <StudioPanelLoading label={t("studio.canvas.panelLoading.viewTools", "보기 도구를 불러오는 중이에요.")} />
        </div>
      }
    >
      <ViewPanel {...props} />
    </Suspense>
  );
}
