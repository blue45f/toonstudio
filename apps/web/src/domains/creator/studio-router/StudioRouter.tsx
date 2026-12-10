import "../../../shared/styles/studio-route.css";

import { Suspense } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";

import { StudioRouteLoading } from "../StudioLazySurfaceFallback";
import { isStudioCanonicalHref } from "../studio-workspace-route";
import { resolveEffectiveCompanionHash } from "../companion/companion-hash-route";
import { StudioAiComicDirectorRoute, StudioLift3dPage } from "./studio-lazy-surfaces";
import { StudioCompanionRoute } from "./routes/StudioCompanionRoute";
import { StudioEditorRoute } from "./routes/StudioEditorRoute";
import { StudioProductionRoute } from "./routes/StudioProductionRoute";
import { StudioPublishRoute } from "./routes/StudioPublishRoute";
import { StudioStoriesRoute } from "./routes/StudioStoriesRoute";
import { StudioStoryworldRoute } from "./routes/StudioStoryworldRoute";
import { StudioWorkAssetsRoute } from "./routes/StudioWorkAssetsRoute";
import { resolveStudioRoute } from "./studio-route-manifest";
import { resolveStudioRouterCanonicalHref } from "./studio-router-canonical-href";
import { StudioRouteFailure, StudioRoutePlaceholder } from "./StudioRouteFallbacks";
import { useStudioI18nPriorityLoading } from "./useStudioI18nPriorityLoading";
import { useT } from "@/shared/lib/i18n";

export function StudioRouter() {
  const t = useT();
  useStudioI18nPriorityLoading();
  const location = useLocation();
  const navigate = useNavigate();
  const effectiveHash = resolveEffectiveCompanionHash(location.hash);
  const resolution = resolveStudioRoute({
    hash: effectiveHash,
    pathname: location.pathname,
    search: location.search,
  });

  if (resolution.kind === "invalid") {
    return (
      <StudioRouteFailure
        errorCode={resolution.errorCode}
        onOpenStudio={() => navigate("/studio", { replace: true })}
      />
    );
  }

  const currentHref = `${location.pathname}${location.search}`;
  const canonicalHref = resolveStudioRouterCanonicalHref(resolution, location.search);
  if (!isStudioCanonicalHref(currentHref, canonicalHref)) {
    return <Navigate replace state={location.state} to={`${canonicalHref}${effectiveHash}`} />;
  }

  switch (resolution.kind) {
    case "editor":
      return <StudioEditorRoute resolution={resolution} />;
    case "composition":
      return (
        <Suspense fallback={<StudioRouteLoading label={t("studio.canvas.panelLoading.aiDirectorSession", "AI 코믹 디렉터 세션을 여는 중...")} />}>
          <StudioAiComicDirectorRoute key={resolution.lifecycleKey} resolution={resolution} />
        </Suspense>
      );
    case "publish":
      return <StudioPublishRoute resolution={resolution} />;
    case "lift3d":
      return (
        <Suspense fallback={<StudioRouteLoading label={t("studio.canvas.panelLoading.lift3dWorkbench", "2D를 3D로 바꾸는 작업대를 여는 중…")} />}>
          <StudioLift3dPage initialSubject={resolution.subject} />
        </Suspense>
      );
    case "companion":
      return (
        <StudioCompanionRoute
          pathname={location.pathname}
          search={location.search}
          effectiveHash={effectiveHash}
        />
      );
    case "production":
      return (
        <StudioProductionRoute
          surface={resolution.surface}
          onOpenStudio={() => navigate(resolution.editorHref)}
        />
      );
    case "stories":
      return <StudioStoriesRoute key={resolution.lifecycleKey} workId={resolution.workId} remixSourceWorkId={resolution.remixSourceWorkId} />;
    case "storyworld":
      return (
        <StudioStoryworldRoute
          key={resolution.lifecycleKey}
          remixSourceWorkId={resolution.remixSourceWorkId}
          workId={resolution.workId}
        />
      );
    case "assets":
      return <StudioWorkAssetsRoute key={resolution.lifecycleKey} resolution={resolution} />;
    case "placeholder":
      return (
        <StudioRoutePlaceholder
          placeholderId={resolution.placeholderId}
          onOpenStudio={() => navigate("/studio")}
        />
      );
  }
}
