import { Suspense } from "react";
import { useNavigate } from "react-router-dom";

import { StudioRouteLoading } from "../../StudioLazySurfaceFallback";

import type { StudioProductionRouteResolution } from "../studio-route-manifest";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const StudioProductionHubPage = lazyRetry(
  () => import("../../production-workflow/StudioProductionHubPage").then((module) => ({
    default: module.StudioProductionHubPage,
  })),
  "StudioProductionHubPage",
);

/** Keep page loading concerns outside the router's canonicalization and dispatch seam. */
export function StudioProductionRoute({ resolution }: {
  readonly resolution: StudioProductionRouteResolution;
}) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <Suspense fallback={<StudioRouteLoading label={t("studio.canvas.shell.loadingProductionHub", "제작 운영 허브를 여는 중...")} />}>
      <StudioProductionHubPage
        surface={resolution.surface}
        onOpenStudio={() => navigate(resolution.editorHref)}
      />
    </Suspense>
  );
}
