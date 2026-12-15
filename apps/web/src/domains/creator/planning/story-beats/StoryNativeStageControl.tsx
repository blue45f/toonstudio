import "./story-native-stage-i18n";
import { Suspense, useState } from "react";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useT } from "@/shared/lib/i18n";
import { StudioSurfaceErrorBoundary } from "../../workspace/StudioSurfaceErrorBoundary";
import { StoryProductionLocaleBoundary } from "./StoryProductionLocaleBoundary";
import type { StoryNativeStageSnapshot } from "./story-native-stage-capture";
import type { StoryNativeStageReference, StoryNativeStageScope } from "./story-native-stage-reference";

const Workbench = lazyRetry(() => import("./StoryNativeStageWorkbench").then((module) => ({ default: module.StoryNativeStageWorkbench })), "StoryNativeStageWorkbench");

export interface StoryNativeStageControlProps {
  readonly scope: StoryNativeStageScope;
  readonly reference?: StoryNativeStageReference;
  readonly disabled?: boolean;
  readonly revision?: string;
  readonly current: () => boolean;
  /** 저장한 PNG와 영수증을 같은 콘티 변경으로 받아들이는 소유자 콜백이다. */
  readonly onCommit: (snapshot: StoryNativeStageSnapshot, expectedRevision?: string, current?: () => boolean) => boolean | Promise<boolean>;
}

/** 작업자가 누르기 전에는 VRM·BG3D 실행 코드를 진입 그래프에 올리지 않는다. */
export function StoryNativeStageControl(props: StoryNativeStageControlProps) {
  return <StoryProductionLocaleBoundary><NativeStageControl {...props} /></StoryProductionLocaleBoundary>;
}

function NativeStageControl(props: StoryNativeStageControlProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return <section className="space-y-3 [word-break:keep-all]" aria-label={t("storyNativeStage.sharedScene")}>
    <button type="button" data-testid="story-native-stage-open" disabled={props.disabled}
      className="min-h-11 rounded-lg border border-line px-3 py-2 text-sm" onClick={() => setOpen(true)}>
      {t("storyNativeStage.openEditor")}
    </button>
    {open && <StudioSurfaceErrorBoundary surfaceLabel={t("storyNativeStage.sharedScene")}
      detail={t("storyNativeStage.openFailed")}
      exitLabel={t("storyNativeStage.close")} retryLabel={t("storyNativeStage.retry")} onExit={() => setOpen(false)} resetKey={`${props.scope.owner}:${props.scope.projectId}:${props.scope.cutId}`}>
      <Suspense fallback={<p role="status">{t("storyNativeStage.loadingEditor")}</p>}>
        <Workbench key={JSON.stringify(props.scope)} {...props} onClose={() => setOpen(false)} />
      </Suspense>
    </StudioSurfaceErrorBoundary>}
  </section>;
}
