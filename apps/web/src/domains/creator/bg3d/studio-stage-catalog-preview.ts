import { STUDIO_STAGE_VRM_CHARACTER_CATALOG } from "./studio-stage-actor-catalog";
import { STUDIO_STAGE_ATTACHED_MODELS } from "./studio-stage-attached-models";
import type { Bg3dModelLibraryEntry } from "./bg3d-model-library";
import { STUDIO_STAGE_CATALOG_PROPS, STUDIO_STAGE_SELECTABLE_TRIPO_SET_PACK } from "./studio-stage-mcp-asset-packs";
import { WEBTOON_STAGE_FOLDER } from "./studio-stage-illustrated-models";
import { WEBTOON_STAGE_CAST, WEBTOON_STAGE_PROPS, webtoonStageModel } from "./studio-stage-webtoon-scenes";

interface ModelSource {
  readonly contentHash: string | null;
  readonly byteSize: number | null;
}

const previews = new Map<string, { readonly size: number; readonly url: string }>();
// 검수된 출연진은 기존 사진을 써서, 배치 직후 모델마다 GPU를 다시 점유하지 않는다.
for (const { sha256, byteLength, thumbnailUrl } of STUDIO_STAGE_VRM_CHARACTER_CATALOG) {
  if (thumbnailUrl) previews.set("sha256:" + sha256, { size: byteLength, url: thumbnailUrl });
}
for (const { model, sha256, byteLength } of STUDIO_STAGE_ATTACHED_MODELS) {
  const { thumbnailUrl } = webtoonStageModel(model, "desktop");
  if (thumbnailUrl) previews.set("sha256:" + sha256, { size: byteLength, url: thumbnailUrl });
}
for (const model of [...WEBTOON_STAGE_CAST, ...WEBTOON_STAGE_PROPS]) {
  for (const profile of ["desktop", "mobile"] as const) {
    const entry = webtoonStageModel(model, profile);
    if (entry.thumbnailUrl) previews.set("sha256:" + entry.sha256, { size: entry.byteLength, url: entry.thumbnailUrl });
  }
}
for (const entry of [...STUDIO_STAGE_CATALOG_PROPS, ...STUDIO_STAGE_SELECTABLE_TRIPO_SET_PACK]) {
  previews.set("sha256:" + entry.sha256, { size: entry.byteLength, url: entry.thumbnailUrl ?? `${WEBTOON_STAGE_FOLDER}/catalog/${entry.id}.webp` });
}

/** 파일명이 같은 외부 모델에 카탈로그 사진을 붙이지 않는다. */
export function stageCatalogPreview({ contentHash, byteSize }: ModelSource): string | null {
  const preview = contentHash && previews.get(contentHash);
  return preview && preview.size === byteSize ? preview.url : null;
}

/** 보관함 표시용이다. 로컬에 저장한 사진이 우선이고 원고나 모델 레코드에는 URL을 쓰지 않는다. */
export function withStageCatalogPreview(entry: Bg3dModelLibraryEntry): Bg3dModelLibraryEntry {
  if (entry.thumbnail || entry.status !== "verified" || !entry.canUse) return entry;
  const thumbnail = stageCatalogPreview(entry);
  return thumbnail ? { ...entry, thumbnail } : entry;
}
