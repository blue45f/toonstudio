import { Suspense } from "react";
import { useSearchParams } from "react-router-dom";

import { StudioRouteLoading } from "../../StudioLazySurfaceFallback";

import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const StudioStoryworldLabPage = lazyRetry(
  () => import("../../storyworld/StudioStoryworldLabPage").then((module) => ({
    default: module.StudioStoryworldLabPage,
  })),
  "StudioStoryworldLabPage",
);

type StudioStoryworldRouteProps = {
  readonly workId: string | null;
  readonly remixSourceWorkId: string | null;
};

/** The router owns document identity; this leaf owns the asynchronous page boundary. */
export function StudioStoryworldRoute(props: StudioStoryworldRouteProps) {
  const t = useT();
  const [params] = useSearchParams();
  const rawView = params.get("view");
  const initialView =
    rawView === "plausibility" || rawView === "settings" ? rawView : null;
  return (
    <Suspense fallback={<StudioRouteLoading label={t("studio.canvas.shell.loadingStoryworldLab", "스토리월드 인과관계 랩을 여는 중...")} />}>
      <StudioStoryworldLabPage {...props} initialView={initialView} />
    </Suspense>
  );
}
