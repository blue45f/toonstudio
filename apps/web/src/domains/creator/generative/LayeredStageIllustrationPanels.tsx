import { Suspense } from "react";

import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { RegionRectBounds, WorkbenchDocumentState, WorkbenchLayer } from "./layered-stage-canvas-engine";
import type { LayeredStageDocumentSession } from "./use-layered-stage-document";
import type { useLayeredStageGeneration } from "./use-layered-stage-generation";

const LocalIllustrationPanel = lazyRetry(
  () => import("../illustration/LocalIllustrationPanel"),
  "LocalIllustrationPanel",
);
const EasyComicHandoff = lazyRetry(
  () =>
    import("../easy-comic/LayeredStageEasyComicHandoff").then((module) => ({ default: module.LayeredStageEasyComicHandoff })),
  "LayeredStageEasyComicHandoff",
);
const IllustrationToolsPanel = lazyRetry(
  () =>
    import("../illustration/IllustrationToolsPanel").then((module) => ({ default: module.IllustrationToolsPanel })),
  "IllustrationToolsPanel",
);

interface Props {
  readonly actorId: string | null;
  readonly sessionRevision: ReturnType<typeof getAuthSessionRevision>;
  readonly session: LayeredStageDocumentSession;
  readonly panel: "local" | "tools" | null;
  readonly region: RegionRectBounds;
  readonly generation: ReturnType<typeof useLayeredStageGeneration>;
  readonly handoffId?: string;
  readonly editorBusy: boolean;
  readonly illustrationBusy: boolean;
  readonly manuscriptBusy: boolean;
  readonly onIllustrationBusy: (busy: boolean) => void;
  readonly onManuscriptBusy: (busy: boolean) => void;
}

/** 기기 전용 도구와 전체 도구는 같은 원고·권한·편집 이력을 거쳐 명시적으로 적용한다. */
export function LayeredStageIllustrationPanels(props: Props) {
  const { actorId, sessionRevision, session, panel, region, generation, handoffId, editorBusy } = props;
  const { document: doc, documentIdentity, revision } = session;
  const bt = useBilingual("StudioLayeredStageWorkbench");
  const locked = editorBusy || props.manuscriptBusy || Boolean(session.storageError);
  const apply = (expected: WorkbenchDocumentState, layers: readonly WorkbenchLayer[]) => {
    session.edit((previous) => {
      if (locked || getAuthSessionRevision() !== sessionRevision || getAuthUserId() !== actorId
        || !session.isCurrentDocument(documentIdentity, revision) || previous !== expected || expected !== doc) {
        throw new Error(bt("원고가 바뀌었어요.", "The artwork changed."));
      }
      return { ...previous, layers: [...layers, ...previous.layers],
        activeLayerId: layers.find((layer) => layer.kind === "raster")?.id ?? previous.activeLayerId };
    });
  };
  return <>
    {/* 첫 그림을 디코딩하는 동안 주소가 바뀌어도 인계가 끝나고 작업 잠금을 풀 때까지 유지한다. */}
    {handoffId || doc.easyComicOrigin || props.manuscriptBusy ? <Suspense fallback={<p role="status">{bt("원고 인계 불러오는 중…", "Loading panel handoff…")}</p>}>
      <EasyComicHandoff actorId={actorId} handoffId={handoffId} session={session}
        locked={editorBusy || props.illustrationBusy} onBusyChange={props.onManuscriptBusy} />
    </Suspense> : null}
    {panel && <Suspense fallback={<p role="status">{bt("작화 도구 여는 중…", "Loading illustration tools…")}</p>}>
      {panel === "local"
        ? <LocalIllustrationPanel key={JSON.stringify([actorId, sessionRevision, documentIdentity, revision])}
            artwork={doc} region={region} locked={locked} onApply={(layers) => apply(doc, layers)} />
        : <IllustrationToolsPanel document={doc} documentIdentity={documentIdentity} revision={revision}
            region={region} actorId={actorId} locked={locked} onBusyChange={props.onIllustrationBusy} onApply={apply}
            generationDisabledReason={!actorId ? bt("로그인하면 이미지 생성을 사용할 수 있어요.", "Sign in to generate images.")
              : generation.statusLoading ? bt("생성 서버 확인 중이에요.", "Checking the generation server.")
                : generation.statusError ?? (!generation.status?.configured ? bt("생성 서버가 준비되지 않았어요.", "The generation server is not ready.") : null)}
            referenceDisabledReason={!generation.status?.references.configured
              ? bt("참고 이미지 생성 서버가 준비되지 않았어요.", "Reference-image generation is not ready.") : null} />}
    </Suspense>}
  </>;
}
