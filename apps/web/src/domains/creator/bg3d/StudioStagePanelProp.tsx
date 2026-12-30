"use no memo";
import { Suspense, useLayoutEffect, useRef } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import type { StudioReverseAssetKitPanelProps } from "../reverse-kit/StudioReverseAssetKitPanel";
import type { StudioBg3dSceneAssistantHost } from "./studio-bg3d-assistant-host";
import { readStageImportLayout } from "./studio-stage-actor-spawner";

const PanelPropKit = lazyRetry(
  () => import("../reverse-kit/StudioReverseAssetKitPanel").then(m => ({ default: m.StudioReverseAssetKitPanel })),
  "StudioReverseAssetKitPanel",
);

interface Props {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly ready: boolean;
  readonly onPlaced: () => void;
}

/** 같은 배역과 파일을 쓰는 다른 원고로 분석 중인 그림이나 배치 요청이 넘어가지 않게 한다. */
export function StudioStagePanelProp(props: Props) {
  const { h } = props;
  const scope = JSON.stringify([
    h.sharedStageSessionScopeKey, h.operation, h.cutWorkId, h.cutDocumentKey, h.cutTeamDocument,
    h.recoveryScope?.authUserId, h.recoveryScope?.workId, h.cutCopy?.source.bundleId, h.cutCopy?.frameId,
  ]);
  return <PanelPropSession key={scope} {...props} />;
}

function PanelPropSession({ h, ready, onPlaced }: Props) {
  const bt = useBilingual("StudioStagePanelProp");
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);

  const place: NonNullable<StudioReverseAssetKitPanelProps["onPlaceProp"]> = async (file, declaration, signal, heightMeters) => {
    if (!ready || signal.aborted || pending.current || !h.importMarketplaceModelFiles || !h.open
      || h.isUploadingModel || h.isBatchRenderingShots || h.isRestoringScene || h.frozenCut || h.isCapturing
      || h.captureInFlightRef?.current || h.placementActive || h.placementSession?.phase === "preview"
      || !Number.isFinite(heightMeters) || heightMeters <= 0 || heightMeters > 3.001) return false;
    const session = h.beginStageImport?.();
    if (!session?.isCurrent() || session.signal.aborted) return false;
    const scene = h.physicsRuntimeSourceRef?.current;
    const attempt = new AbortController();
    pending.current = attempt;
    const active = () => pending.current === attempt && !signal.aborted && !attempt.signal.aborted
      && !session.signal.aborted && session.isCurrent() && h.open && !h.frozenCut;
    const current = () => active() && h.physicsRuntimeSourceRef?.current === scene;
    const stop = () => attempt.abort();
    signal.addEventListener("abort", stop, { once: true });
    session.signal.addEventListener("abort", stop, { once: true });
    let committed = false;
    try {
      const stageLayout = readStageImportLayout(h, "prop");
      const label = file.name.replace(/\.glb$/iu, "").trim().slice(0, 64);
      // 장면에 놓는 높이는 미리보기와 같은 메시에서 측정한다. 위치는 기존 소품 배치기가 정한다.
      committed = await h.importMarketplaceModelFiles(
        [file], { status: declaration.status, commercialUse: declaration.status !== "unknown" && declaration.commercialUse },
        attempt.signal, "floor",
        [{ source: "studio-generated", classification: "prop", heightMeters, ...(stageLayout && { stageLayout }), ...(label && { label }) }],
        undefined, undefined, current, () => { committed = true; },
      ) || committed;
    } catch {
      // 장면에 넣은 뒤 표기 저장이 실패해도 같은 소품을 다시 넣지 않는다.
      if (!committed) return false;
    } finally {
      signal.removeEventListener("abort", stop);
      session.signal.removeEventListener("abort", stop);
      if (committed && active()) onPlaced();
      if (pending.current === attempt) pending.current = null;
    }
    return committed;
  };

  return <Suspense fallback={<p role="status" className="py-3 text-sm text-fg-2">
    {bt("원고 소품 도구를 여는 중…", "Opening prop tools…")}
  </p>}>
    <PanelPropKit propsOnly onPlaceProp={place} />
  </Suspense>;
}
