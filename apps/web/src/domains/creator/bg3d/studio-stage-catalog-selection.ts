import { stagePackFile, type StudioStageVerifiedMcpAssetEntry } from "./studio-stage-mcp-asset-packs";
import { createStageModelResolver } from "./studio-stage-model-identity";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export type StudioStageCatalogHost = Parameters<typeof createStageModelResolver>[0] & Pick<StudioUnifiedStageHostLike,
  "getCustomModels" | "physicsRuntimeSourceRef" | "customModels" | "open" | "isRestoringScene"
  | "captureInFlightRef" | "frozenCut" | "physicsInteractionLocked" | "isTransforming" | "isCapturing"
  | "cutWorkId" | "cutDocumentKey" | "primitives"
> & Pick<StudioStageSpawnerHostLike, "selectedIds" | "selectedIdsRef" | "primitiveObjectsRef" | "effectivelyVisibleLayerIds" | "sharedCharacters">;

/** 숨김·잠금 상태인 소재도 원고에 남아 있다. 이름만 일치하거나 보관함과 첨부가 다르면 제외한다. */
export function placedStageCatalogEntries(host: StudioStageCatalogHost): readonly StudioStageVerifiedMcpAssetEntry[] {
  const models = host.getCustomModels?.() ?? host.physicsRuntimeSourceRef?.current?.customModels ?? host.customModels;
  if (!models?.length) return [];
  const resolve = createStageModelResolver(host);
  const entries: StudioStageVerifiedMcpAssetEntry[] = [];
  for (const model of models) {
    const hash = resolve(model).contentHash;
    const entry = hash?.startsWith("sha256:") && stagePackFile(hash.slice(7));
    if (entry) entries.push(entry);
  }
  return entries;
}

/** 파일을 읽는 중 장면이 바뀌면 누락 목록과 기존 공간에서 계산한 좌표를 함께 폐기한다. */
export function captureStageBundleSelection(host: StudioStageCatalogHost) {
  const scene = host.physicsRuntimeSourceRef?.current;
  const { cutWorkId, cutDocumentKey } = host;
  const entries = placedStageCatalogEntries(host);
  const models = host.getCustomModels?.() ?? host.customModels;
  return {
    ids: entries.map(entry => entry.id),
    isCurrent: () => {
      if (host.physicsRuntimeSourceRef?.current !== scene || host.open === false || host.isRestoringScene
        || host.cutWorkId !== cutWorkId || host.cutDocumentKey !== cutDocumentKey || host.isTransforming || host.isCapturing
        || host.captureInFlightRef?.current || host.frozenCut || host.physicsInteractionLocked) return false;
      if (!scene && models !== (host.getCustomModels?.() ?? host.customModels)) return false;
      const live = placedStageCatalogEntries(host);
      return live.length === entries.length && live.every((entry, i) => entry === entries[i]);
    },
  };
}
