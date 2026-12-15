import type { PlotrConsistencyAsset } from "./story-beat-types";
import { storyAssetImage } from "./story-image-generation";
import { storyImageText as t } from "./story-image-copy";

function assetKey(asset: PlotrConsistencyAsset): string {
  return asset.category + ":" + asset.name.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
}

/** 이름은 검토 후보를 찾을 때만 쓴다. 같은 이름의 두 인물은 서로 다른 소재일 수 있다. */
export function storyAssetMatches(current: readonly PlotrConsistencyAsset[]) {
  const byName = new Map<string, PlotrConsistencyAsset[]>();
  for (const asset of current) {
    const key = assetKey(asset);
    const matches = byName.get(key);
    if (matches) matches.push(asset);
    else byName.set(key, [asset]);
  }
  return (asset: PlotrConsistencyAsset): readonly PlotrConsistencyAsset[] => byName.get(assetKey(asset)) ?? [];
}

/** 실제로 보완할 항목이 없으면 작업자의 원본과 출처를 그대로 둔다. */
export function canFillStoryAsset(existing: PlotrConsistencyAsset, incoming: PlotrConsistencyAsset): boolean {
  return Boolean(
    (!existing.visualNote.trim() && incoming.visualNote.trim()) ||
    (!existing.costumeOrMaterial.trim() && incoming.costumeOrMaterial.trim()) ||
    (!existing.characterBible && incoming.characterBible) ||
    (!storyAssetImage(existing) && storyAssetImage(incoming))
  );
}

/** 원본 ID와 이번에 확인한 대상 ID가 짝지어진 경우에만 기존 소재의 빈 정보를 채운다. */
export function mergeStoryProjectAssets(
  current: readonly PlotrConsistencyAsset[],
  incoming: readonly PlotrConsistencyAsset[],
  sourceTitle: string,
  fillTargets: ReadonlyMap<string, string> = new Map(),
): readonly PlotrConsistencyAsset[] {
  const result = [...current];
  const matches = storyAssetMatches(current);
  const usedNames = new Set(current.map(assetKey));
  const filled = new Set<string>();
  for (const asset of incoming) {
    const targetId = fillTargets.get(asset.id);
    if (targetId !== undefined) {
      const candidates = matches(asset);
      const existing = candidates[0];
      if (!existing || candidates.length !== 1 || existing.id !== targetId || filled.has(targetId) || !asset.name.trim()) {
        throw new Error(t("기존 소재 하나에 원본 하나만 연결해 주세요. 소재가 바뀌었다면 다시 확인해 주세요.", "Choose one source per existing asset. Review any changed assets."));
      }
      filled.add(targetId);
      if (!canFillStoryAsset(existing, asset)) continue;
      const hasImage = Boolean(storyAssetImage(existing));
      result[current.indexOf(existing)] = { ...existing,
        visualNote: !existing.visualNote.trim() && asset.visualNote.trim() ? asset.visualNote : existing.visualNote,
        costumeOrMaterial: !existing.costumeOrMaterial.trim() && asset.costumeOrMaterial.trim() ? asset.costumeOrMaterial : existing.costumeOrMaterial,
        characterBible: existing.characterBible ?? asset.characterBible,
        ...(!hasImage && storyAssetImage(asset) ? { referenceImageDataUrl: storyAssetImage(asset), generatedImage: asset.generatedImage } : {}),
        sourceProjectLabel: existing.sourceProjectLabel ?? sourceTitle,
      };
    } else {
      const copy = { ...asset, id: `asset-${crypto.randomUUID()}`, sourceProjectLabel: sourceTitle };
      let suffix = 2;
      while (usedNames.has(assetKey(copy))) copy.name = `${asset.name.trim()} (${suffix++})`;
      usedNames.add(assetKey(copy));
      result.push(copy);
    }
    if (result.length > 200) throw new Error(t("프로젝트 소재는 200개까지 보관할 수 있어요.", "A project can contain at most 200 assets."));
  }
  return result;
}
