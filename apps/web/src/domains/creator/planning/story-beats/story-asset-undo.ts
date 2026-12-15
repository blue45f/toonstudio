import type { PlotrConsistencyAsset, PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export interface StoryAssetDeletion {
  readonly ownerId: string;
  readonly projectId: string;
  readonly asset: PlotrConsistencyAsset;
  readonly assetOrder: readonly string[];
  readonly cutReferences: readonly {
    readonly cutId: string;
    readonly identity: string;
    readonly order: readonly string[];
  }[];
}

function cutIdentity(cut: PlotrCutCard): string {
  return cut.scriptSource !== undefined
    ? JSON.stringify([cut.scriptNumber ?? null, cut.scriptSource])
    : JSON.stringify([cut.actionSummary, cut.dialogues.map(({ speaker, text, kind }) => [speaker, text, kind])]);
}

export function captureStoryAssetDeletion(
  document: PlotrDocumentState,
  assetId: string,
  ownerId: string,
): StoryAssetDeletion | null {
  const asset = document.assets.find((entry) => entry.id === assetId);
  if (!asset) return null;
  return {
    ownerId,
    projectId: document.projectId,
    asset,
    assetOrder: document.assets.map((entry) => entry.id),
    cutReferences: document.cuts.filter((cut) => cut.referencedAssetIds.includes(assetId)).map((cut) => ({
      cutId: cut.id,
      identity: cutIdentity(cut),
      order: [...cut.referencedAssetIds],
    })),
  };
}

function insertionIndex(current: readonly string[], original: readonly string[], id: string): number {
  const oldIndex = original.indexOf(id);
  for (const successor of original.slice(oldIndex + 1)) {
    const index = current.indexOf(successor);
    if (index !== -1) return index;
  }
  for (const predecessor of original.slice(0, oldIndex).reverse()) {
    const index = current.indexOf(predecessor);
    if (index !== -1) return index + 1;
  }
  return Math.min(Math.max(0, oldIndex), current.length);
}

/** 삭제한 항목과 참조만 다시 넣어 삭제 뒤의 다른 편집·순서 변경을 보존한다. */
export function restoreDeletedStoryAsset(
  document: PlotrDocumentState,
  deletion: StoryAssetDeletion,
  ownerId: string,
): PlotrDocumentState | null {
  if (document.projectId !== deletion.projectId || ownerId !== deletion.ownerId || document.assets.length >= 200) return null;
  const asset = deletion.asset;
  if (document.assets.some((entry) => entry.id === asset.id ||
    (entry.category === asset.category && entry.name.trim() === asset.name.trim()))) return null;
  const assets = [...document.assets];
  assets.splice(insertionIndex(assets.map((entry) => entry.id), deletion.assetOrder, asset.id), 0, asset);
  const references = new Map(deletion.cutReferences.map((reference) => [reference.cutId, reference]));
  const cuts = document.cuts.map((cut) => {
    const reference = references.get(cut.id);
    if (!reference || reference.identity !== cutIdentity(cut) || cut.referencedAssetIds.includes(asset.id)) return cut;
    const ids = [...cut.referencedAssetIds];
    ids.splice(insertionIndex(ids, reference.order, asset.id), 0, asset.id);
    return { ...cut, referencedAssetIds: ids };
  });
  return { ...document, assets, cuts };
}
