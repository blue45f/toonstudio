import { Suspense } from "react";

import { useT } from "@/shared/lib/i18n";

import { StudioRouteLoading } from "../../StudioLazySurfaceFallback";
import { StudioToolsCompanionPage } from "../studio-lazy-surfaces";

export function StudioCompanionRoute() {
  const t = useT();
  return (
    <Suspense fallback={<StudioRouteLoading label={t("studio.canvas.panelLoading.auxiliaryWindow", "Studio 보조 창을 여는 중...")} />}>
      <StudioToolsCompanionPage />
    </Suspense>
  );
}
