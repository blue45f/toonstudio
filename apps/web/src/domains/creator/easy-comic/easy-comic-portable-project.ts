import { z } from "zod";

import type { EasyComicProject } from "./easy-comic-catalog";
import { easyComicAssetDataUrl, easyComicAssetFromDataUrl, parseEasyComicArtworkAsset, type EasyComicArtworkAsset } from "./easy-comic-artwork-assets";
import { easyComicIdSchema } from "./easy-comic-project-model";
import { EASY_COMIC_PORTABLE_FILE_LIMIT, validateEasyComicProject } from "./easy-comic-project-schema";

const MAX_PORTABLE_BYTES = 48_000_000;
const envelope = z.object({
  schema: z.literal("toonstudio.easy-comic"),
  schemaVersion: z.literal(2).optional(),
  exportedAt: z.string().optional(),
  project: z.unknown(),
  assets: z.array(z.object({ id: easyComicIdSchema, dataUrl: z.string().max(21_400_000) }).strict()).max(12).optional(),
}).strict();

function checkReferencedAssets(project: EasyComicProject, assets: readonly EasyComicArtworkAsset[]): void {
  const ids = new Set(assets.map((asset) => asset.id));
  if (ids.size !== assets.length) throw new Error("그림 식별자가 중복된 JSON은 가져올 수 없어요.");
  const referenced = new Set(project.panels.flatMap((panel) => panel.artwork ? [panel.artwork.assetId] : []));
  if (referenced.size !== ids.size || [...referenced].some((id) => !ids.has(id))) throw new Error("컷의 그림 파일과 참조 목록이 맞지 않아요.");
  if (assets.reduce((total, asset) => total + asset.bytes.byteLength, 0) > MAX_PORTABLE_BYTES) throw new Error("작품의 전체 그림은 48MB 이하여야 해요.");
}

export async function exportPortableEasyComicProject(input: EasyComicProject, sourceAssets: readonly EasyComicArtworkAsset[]): Promise<string> {
  const project = validateEasyComicProject(input);
  const wanted = new Set(project.panels.flatMap((panel) => panel.artwork ? [panel.artwork.assetId] : []));
  const assets = await Promise.all(sourceAssets.filter((asset) => wanted.has(asset.id)).map(parseEasyComicArtworkAsset));
  checkReferencedAssets(project, assets);
  const json = JSON.stringify({ schema: "toonstudio.easy-comic", schemaVersion: 2, exportedAt: new Date().toISOString(), project,
    assets: assets.map((asset) => ({ id: asset.id, dataUrl: easyComicAssetDataUrl(asset) })) }, null, 2);
  if (json.length > EASY_COMIC_PORTABLE_FILE_LIMIT) throw new Error("JSON 내보내기 한도를 넘었어요. 컷을 나눠 저장해 주세요.");
  return json;
}

export async function importPortableEasyComicProject(json: string): Promise<{ readonly project: EasyComicProject; readonly assets: readonly EasyComicArtworkAsset[] }> {
  if (json.length > EASY_COMIC_PORTABLE_FILE_LIMIT) throw new Error("64MB 이하의 프로젝트 JSON을 선택해 주세요.");
  const parsed = envelope.parse(JSON.parse(json));
  const project = validateEasyComicProject(parsed.project);
  if (!parsed.schemaVersion && project.panels.some((panel) => panel.artwork)) throw new Error("그림이 포함된 프로젝트의 파일 버전이 빠졌어요.");
  const assets = await Promise.all((parsed.assets ?? []).map((asset) => easyComicAssetFromDataUrl(asset.id, asset.dataUrl)));
  checkReferencedAssets(project, assets);
  // 가져오기는 기존 작품을 덮지 않는 새 작품으로 저장한다.
  const remapped = new Map(assets.map((asset) => [asset.id, crypto.randomUUID()]));
  const copies = assets.map((asset) => ({ ...asset, id: remapped.get(asset.id) ?? asset.id }));
  const imported = { ...project, id: `easy-comic-${crypto.randomUUID()}`, panels: project.panels.map((panel) => panel.artwork
    ? { ...panel, artwork: { ...panel.artwork, assetId: remapped.get(panel.artwork.assetId) ?? panel.artwork.assetId } } : panel) };
  return { project: imported, assets: copies };
}
