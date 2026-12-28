import { resolveAttributedStageLayerModels, stageModelLayerCredit } from "./studio-bg3d-lt-layer-element";
import { resolveStageRenderSources } from "./studio-stage-render-credit";
import { uid } from "../workspace/studio-id";

import type { El } from "../studio-element-model";

export function detachStudioBg3dLtCopy(element: El): El {
  if (element.type !== "image" || !element.bg3dLtBundleId) return element;
  const sources = resolveStageRenderSources(element);
  return {
    ...element,
    ...(sources?.attributed.length && { communityAssetCredit: stageModelLayerCredit(sources.attributed, element.id) }),
    ...(sources?.licensed.length && { bg3dLtLicensedModelHashes: sources.licensed.map(model => model.sha256) }),
    groupId: undefined,
    bg3dScene: undefined,
    bg3dLtBundleId: undefined,
    bg3dLtRole: undefined,
    bg3dLtRenderMode: undefined,
    name: `${element.name?.trim() || "3D LT 레이어"} · 복사본`,
  };
}

export function remapStudioBg3dLtCopiedBundles(
  copies: El[],
  snapshotOnly: boolean,
  copiedIdMap?: ReadonlyMap<string, string>,
): El[] {
  const anchorCounts = new Map<string, number>();
  for (const element of copies) {
    if (element.type !== "image" || !element.bg3dLtBundleId) continue;
    if (element.bg3dScene !== undefined) {
      anchorCounts.set(
        element.bg3dLtBundleId,
        (anchorCounts.get(element.bg3dLtBundleId) ?? 0) + 1,
      );
    }
  }
  const sourceIdByCopyId = copiedIdMap ? new Map<string, string>() : null;
  if (copiedIdMap && sourceIdByCopyId) {
    for (const [sourceId, copyId] of copiedIdMap) sourceIdByCopyId.set(copyId, sourceId);
  }
  const bundleIdMap = new Map<string, string>();
  return copies.map((element) => {
    if (element.type !== "image") return element;
    if (!element.bg3dLtBundleId) {
      // 단독 복사돼 bg3dLtBundleId가 없어진 LT 스냅샷을 재복사하면 이전 ID 기반 귀속을 새 ID로 검증·갱신한다.
      if (element.bg3dScene || !element.communityAssetCredit) return element;
      const sourceId = sourceIdByCopyId?.get(element.id);
      if (!sourceId || sourceId === element.id) return element;
      const models = resolveAttributedStageLayerModels(element.communityAssetCredit, sourceId);
      if (!models?.length) return element;
      return { ...element, communityAssetCredit: stageModelLayerCredit(models, element.id) };
    }
    if (
      snapshotOnly ||
      !element.groupId ||
      anchorCounts.get(element.bg3dLtBundleId) !== 1
    ) {
      return detachStudioBg3dLtCopy(element);
    }
    const sourceBundleId = element.bg3dLtBundleId;
    let bundleId = bundleIdMap.get(sourceBundleId);
    if (!bundleId) {
      bundleId = uid();
      bundleIdMap.set(sourceBundleId, bundleId);
    }
    const models = element.communityAssetCredit && resolveStageRenderSources(element)?.attributed;
    return {
      ...element, bg3dLtBundleId: bundleId,
      ...(models?.length && { communityAssetCredit: stageModelLayerCredit(models, bundleId) }),
    };
  });
}
