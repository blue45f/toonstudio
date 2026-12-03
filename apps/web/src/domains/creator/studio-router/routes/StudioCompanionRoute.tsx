import { Suspense } from "react";

import { useT } from "@/shared/lib/i18n";

import { StudioRouteLoading } from "../../StudioLazySurfaceFallback";
import { parseCompanionQueryAndHash } from "../../companion/companion-hash-route";
import {
  StudioCompanionEinkReviewView,
  StudioCompanionQrPaletteView,
} from "../../studio-multi-device-guide-and-peripherals/StudioCompanionQrAndEinkViews";
import { StudioToolsCompanionPage } from "../studio-lazy-surfaces";

export function StudioCompanionRoute({
  pathname,
  search,
  effectiveHash,
}: {
  readonly pathname: string;
  readonly search: string;
  readonly effectiveHash: string;
}) {
  const t = useT();
  const parsedCompanion = parseCompanionQueryAndHash(pathname, search, effectiveHash);
  if (parsedCompanion.isQrPaletteMode) {
    return <StudioCompanionQrPaletteView sessionId={parsedCompanion.qrSessionId} />;
  }
  if (parsedCompanion.isEinkRedlineMode) {
    return (
      <StudioCompanionEinkReviewView
        episode={parsedCompanion.einkEpisode}
        page={parsedCompanion.einkPage}
      />
    );
  }
  return (
    <Suspense fallback={<StudioRouteLoading label={t("studio.canvas.panelLoading.auxiliaryWindow", "Studio 보조 창을 여는 중...")} />}>
      <StudioToolsCompanionPage />
    </Suspense>
  );
}
