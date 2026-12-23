import { Suspense } from "react";
import { useSearchParams } from "react-router-dom";

import { StudioFileExportChoice } from "../../publishing/StudioFileExportChoice";
import { ReturnContextBanner } from "../../workspace/ReturnContextBanner";
import { StudioRouteLoading } from "../../StudioLazySurfaceFallback";
import { StudioDocumentRuntimeBoundary } from "../StudioDocumentRuntimeBoundary";
import { useStudioDraftScope } from "../useStudioDraftScope";

import type { StudioPublishRouteResolution } from "../studio-route-manifest";

import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useT } from "@/shared/lib/i18n";
import { useSession } from "@/domains/auth/public/session/auth-session-store";

const EpisodeReviewHandoff = lazyRetry(
  () => import("../../production-hub/EpisodeReviewHandoff"),
  "EpisodeReviewHandoff",
);

const StudioPublishingCommandCenter = lazyRetry(
  () => import("../../StudioPublishingCommandCenter").then((module) => ({
    default: module.StudioPublishingCommandCenter,
  })),
  "StudioPublishingCommandCenterRoute",
);

const PublishScheduleSeriesSection = lazyRetry(
  () => import("../../publishing/quick-publish/PublishScheduleSeriesSection").then((module) => ({
    default: module.PublishScheduleSeriesSection,
  })),
  "PublishScheduleSeriesSectionRoute",
);

const SeriesPublishingPanel = lazyRetry(
  () => import("../../publishing/quick-publish/SeriesPublishingPanel").then((module) => ({
    default: module.SeriesPublishingPanel,
  })),
  "SeriesPublishingPanelRoute",
);

export function StudioPublishRoute({ resolution }: {
  readonly resolution: StudioPublishRouteResolution;
}) {
  const t = useT();
  const { data: session } = useSession();
  const [searchParams] = useSearchParams();
  const seriesId = searchParams.get("seriesId");
  const authScopeKey = session?.user?.id ?? null;
  const routeKey = resolution.workId === null
    ? "publish:new"
    : `publish:${resolution.workId}`;
  const draftScope = useStudioDraftScope(routeKey, authScopeKey);
  const publishKey = JSON.stringify([
    "publish-command-center",
    resolution.workId ?? "new",
    draftScope.epoch,
  ]);

  return (
    <StudioDocumentRuntimeBoundary documentKey={publishKey}>
      <ReturnContextBanner />
      {resolution.workId === null && searchParams.has("projectId") && searchParams.has("episodeId") && (
        <Suspense fallback={null}>
          <EpisodeReviewHandoff params={searchParams} />
        </Suspense>
      )}
      <Suspense fallback={<StudioRouteLoading label={t("studio.canvas.shell.loadingPublishCenter", "검수·내보내기를 여는 중…")} />}>
        <StudioPublishingCommandCenter workId={resolution.workId} />
      </Suspense>
      {resolution.workId === null && !["id", "handoff", "seriesId", "challengeId", "titleId", "episodeId", "result"]
        .some((key) => searchParams.has(key)) && <StudioFileExportChoice key={authScopeKey ?? "device"} />}
      {seriesId ? (
        <>
          <Suspense fallback={null}>
            <SeriesPublishingPanel seriesId={seriesId} />
          </Suspense>
          <Suspense fallback={null}>
            <PublishScheduleSeriesSection seriesId={seriesId} />
          </Suspense>
        </>
      ) : null}
    </StudioDocumentRuntimeBoundary>
  );
}
