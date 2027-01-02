import "../../ai/studio-story-i18n";
import { Suspense } from "react";
import { StudioRouteLoading } from "../../StudioLazySurfaceFallback";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { useT } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { storyServerWorkspaceId } from "../../ai/story-workspace-document";

const StudioStoryWorkspace = lazyRetry(() => import("../../ai/StudioStoryWorkspace")
  .then((module) => ({ default: module.StudioStoryWorkspace })), "StudioStoryWorkspace");

/** URL의 작품 정체성과 로그인 계정을 한 편집 세션에 결박한다. */
export function StudioStoriesRoute({ workId, remixSourceWorkId }: {
  readonly workId: string | null; readonly remixSourceWorkId: string | null;
}) {
  const session = useSession();
  const t = useT();
  const actorId = session.data?.user?.id ?? null;
  const title = t("studio.story.workspace.title", "스토리즈");
  useDocumentTitle(`${title} · ToonStudio`);
  const workspaceId = actorId && workId && !remixSourceWorkId ? storyServerWorkspaceId(actorId, workId)
    : JSON.stringify(["stories", actorId ?? "guest", workId ?? null, remixSourceWorkId ?? null]);
  return <div className="mx-auto w-full max-w-[76rem] min-w-0 p-4 [word-break:keep-all] sm:p-6 lg:p-8">
    <h1 className="mb-3 text-2xl font-extrabold tracking-tight text-fg sm:mb-5 sm:text-4xl">{title}</h1>
    <Suspense fallback={<StudioRouteLoading label={t("studio.story.workspace.loading", "스토리를 여는 중…")} />}>
      <StudioStoryWorkspace key={workspaceId} workspaceId={workspaceId} actorId={actorId} authReady={session.ready}
        toolArtwork={<ScenePanel scene="story" ratio="wide" playback="hover" decorative />}
        workId={workId ?? undefined} remixWorkId={remixSourceWorkId ?? undefined} />
    </Suspense>
  </div>;
}
