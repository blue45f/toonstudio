import type { PlotrConsistencyAsset } from "./plotr-types";
import { storyAssetImage } from "./story-image-generation";
import { storyImageText as t } from "./story-image-copy";

function normalizedAssetName(name: string): string {
  return name.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();
}

/** 같은 종류·이름은 빈 정보만 채우며 이미 편집한 외형과 생성 원본은 보존한다. */
export function mergeStoryProjectAssets(current: readonly PlotrConsistencyAsset[], incoming: readonly PlotrConsistencyAsset[], sourceTitle: string): readonly PlotrConsistencyAsset[] {
  const result = [...current];
  for (const asset of incoming) {
    const key = normalizedAssetName(asset.name);
    const existingIndex = result.findIndex((entry) => entry.category === asset.category && normalizedAssetName(entry.name) === key);
    const existing = result[existingIndex];
    if (existing) {
      const hasImage = Boolean(storyAssetImage(existing));
      result[existingIndex] = { ...existing,
        visualNote: existing.visualNote.trim() ? existing.visualNote : asset.visualNote,
        costumeOrMaterial: existing.costumeOrMaterial.trim() ? existing.costumeOrMaterial : asset.costumeOrMaterial,
        characterBible: existing.characterBible ?? asset.characterBible,
        ...(!hasImage && storyAssetImage(asset) ? { referenceImageDataUrl: storyAssetImage(asset), generatedImage: asset.generatedImage } : {}),
        sourceProjectLabel: existing.sourceProjectLabel ?? sourceTitle,
      };
    } else result.push({ ...asset, id: `asset-${crypto.randomUUID()}`, sourceProjectLabel: sourceTitle });
  }
  if (result.length > 200) throw new Error(t("프로젝트 소재는 200개까지 보관할 수 있어요.", "A project can contain at most 200 assets."));
  return result;
}
