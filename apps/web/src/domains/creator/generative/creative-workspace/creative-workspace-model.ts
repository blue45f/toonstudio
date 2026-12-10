import { z } from "zod";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { parseStudioUploadImageDimensions } from "../../studio-upload-image-safety";

export const workspaceText = (ko: string, en: string) => translateBilingualPair("CreativeWorkspace", ko, en);
export const CREATIVE_LIMITS = { assets: 48, items: 160, imageBytes: 12 * 1024 * 1024, totalBytes: 48 * 1024 * 1024, metadataCharacters: 10 * 1024 * 1024, pixels: 4_194_304, imageEdge: 4096, promptCharacters: 24_000, boardWidth: 1200, boardHeight: 800 } as const;
// AI 설정의 모델 ID 300자와 공개 호스트 이름의 길이를 생성·저장에 동일하게 적용한다.
export const CREATIVE_GENERATION_METADATA_LIMITS = { model: 300, provider: 253 } as const;
// 저장된 JSON의 문자 상한은 제어문자 이스케이프도 포함한다. UTF-8은 그 UTF-16 길이의 최대 3배다.
// 원본의 base64 64MiB + 메타데이터 30MiB + 들여쓰기·이미지별 패딩 여유 2MiB를 왕복에 함께 적용한다.
export const CREATIVE_BOARD_FILE_BYTE_LIMIT = Math.ceil(CREATIVE_LIMITS.totalBytes / 3) * 4
  + CREATIVE_LIMITS.metadataCharacters * 3 + 2 * 1024 * 1024;
const id = z.string().min(1).max(128);
const text = z.string().max(2000);
export const creativeScopeSchema = z.object({ ownerId: id, projectId: id }).strict();
export type CreativeScope = z.infer<typeof creativeScopeSchema>;
export function creativeScopeKey(scope: CreativeScope): string { const value = creativeScopeSchema.parse(scope); return JSON.stringify([value.ownerId, value.projectId]); }

export const creativeAssetMetadataSchema = z.object({
  id, name: z.string().min(1).max(180), width: z.number().int().min(1).max(CREATIVE_LIMITS.imageEdge), height: z.number().int().min(1).max(CREATIVE_LIMITS.imageEdge),
  prompt: z.string().max(CREATIVE_LIMITS.promptCharacters).optional(),
  provider: z.string().max(CREATIVE_GENERATION_METADATA_LIMITS.provider).optional(),
  model: z.string().max(CREATIVE_GENERATION_METADATA_LIMITS.model).optional(),
  createdAt: z.string().datetime(), favorite: z.boolean(),
}).strict();
export const creativeAssetSchema = creativeAssetMetadataSchema.extend({ dataUrl: z.string().min(1).max(17 * 1024 * 1024) });
export type CreativeAsset = z.infer<typeof creativeAssetSchema>;
export type IncomingCreativeAsset = Pick<CreativeAsset, "dataUrl" | "name" | "width" | "height"> & Partial<Pick<CreativeAsset, "prompt" | "provider" | "model">>;
export const creativeBoardItemSchema = z.object({
  id, kind: z.enum(["image", "note", "rectangle", "ellipse", "frame"]), assetId: id.optional(),
  x: z.number().finite().min(0).max(1200), y: z.number().finite().min(0).max(800),
  width: z.number().finite().min(44).max(1200), height: z.number().finite().min(44).max(800),
  text, color: z.string().regex(/^#[0-9a-f]{6}$/iu),
  comments: z.array(z.object({ id, text: z.string().min(1).max(1000), createdAt: z.string().datetime() }).strict()).max(40),
}).strict();
export type CreativeBoardItem = z.infer<typeof creativeBoardItemSchema>;
export const creativeWorkspaceSchema = z.object({
  schemaVersion: z.literal(1), title: z.string().min(1).max(160),
  assets: z.array(creativeAssetSchema).max(CREATIVE_LIMITS.assets),
  items: z.array(creativeBoardItemSchema).max(CREATIVE_LIMITS.items),
}).strict();
export type CreativeWorkspace = z.infer<typeof creativeWorkspaceSchema>;
export function emptyCreativeWorkspace(): CreativeWorkspace {
  return { schemaVersion: 1, title: workspaceText("창작 보드", "Creative board"), assets: [], items: [] };
}
export function creativeImageBytes(dataUrl: string): { bytes: Uint8Array<ArrayBuffer>; mime: string; width: number; height: number } {
  if (typeof dataUrl !== "string" || dataUrl.length > 17 * 1024 * 1024) throw new Error(workspaceText("이미지 용량 한도를 넘었어요.", "The image exceeds the size limit."));
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/u.exec(dataUrl);
  if (!match || match[2].length % 4 !== 0) throw new Error(workspaceText("PNG·JPEG·WebP 원본을 선택해 주세요.", "Choose an original PNG, JPEG or WebP image."));
  const raw = atob(match[2]);
  if (!raw.length || raw.length > CREATIVE_LIMITS.imageBytes) throw new Error(workspaceText("이미지는 12MiB 이하여야 해요.", "Images must be no larger than 12 MiB."));
  const bytes = Uint8Array.from(raw, (character) => character.charCodeAt(0));
  const dimensions = parseStudioUploadImageDimensions(bytes);
  if (dimensions.format !== match[1] || dimensions.width > 4096 || dimensions.height > 4096 || dimensions.pixels > CREATIVE_LIMITS.pixels) {
    throw new Error(workspaceText("이미지 형식 또는 4MP 해상도 한도를 확인해 주세요.", "Check the image format and 4 MP resolution limit."));
  }
  return { bytes, mime: "image/" + match[1], width: dimensions.width, height: dimensions.height };
}
export function creativeBytesDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return "data:" + mime + ";base64," + btoa(binary);
}
export function parseCreativeWorkspace(input: unknown): CreativeWorkspace {
  const value = creativeWorkspaceSchema.parse(input);
  const assets = new Map(value.assets.map((asset) => [asset.id, asset]));
  if (assets.size !== value.assets.length || new Set(value.items.map((item) => item.id)).size !== value.items.length) throw new Error(workspaceText("중복된 항목 식별자가 있어요.", "Duplicate item identifiers were found."));
  let bytes = 0;
  for (const asset of value.assets) {
    const image = creativeImageBytes(asset.dataUrl); bytes += image.bytes.length;
    if (image.width !== asset.width || image.height !== asset.height) throw new Error(workspaceText("이미지 크기 정보가 원본과 달라요.", "The image dimensions do not match the original."));
  }
  if (bytes > CREATIVE_LIMITS.totalBytes) throw new Error(workspaceText("보드 이미지 합계가 48MiB를 넘었어요.", "Board images exceed the 48 MiB total limit."));
  for (const item of value.items) {
    if (item.x + item.width > 1200 || item.y + item.height > 800 || (item.kind === "image" ? !item.assetId || !assets.has(item.assetId) : item.assetId !== undefined)) {
      throw new Error(workspaceText("보드 영역 또는 연결된 이미지를 확인해 주세요.", "Check the board bounds and linked image."));
    }
    if (new Set(item.comments.map((comment) => comment.id)).size !== item.comments.length) throw new Error(workspaceText("댓글 식별자가 중복됐어요.", "Comment identifiers are duplicated."));
  }
  return value;
}
export function addCreativeAsset(value: CreativeWorkspace, input: IncomingCreativeAsset): CreativeWorkspace {
  const image = creativeImageBytes(input.dataUrl);
  if (image.width !== input.width || image.height !== input.height) throw new Error(workspaceText("원본 크기를 확인하지 못했어요.", "The original dimensions could not be verified."));
  const asset: CreativeAsset = { ...input, name: input.name.slice(0, 180) || "image.png", id: crypto.randomUUID(), createdAt: new Date().toISOString(), favorite: false };
  return parseCreativeWorkspace({ ...value, assets: [...value.assets, asset] });
}
export function createCreativeBoardItem(kind: CreativeBoardItem["kind"], asset?: CreativeAsset): CreativeBoardItem {
  const width = kind === "frame" ? 560 : 240;
  const height = asset ? Math.max(44, Math.min(320, width * asset.height / asset.width)) : kind === "frame" ? 360 : 160;
  return { id: crypto.randomUUID(), kind, ...(asset ? { assetId: asset.id } : {}), x: 32, y: 32, width, height,
    text: asset?.name ?? (kind === "note" ? workspaceText("여기에 아이디어를 적으세요.", "Add an idea here.") : kind === "frame" ? workspaceText("아트보드", "Artboard") : ""),
    color: kind === "note" ? "#fff2b3" : kind === "frame" ? "#e2e8f0" : "#91b6ed", comments: [] };
}
export function alignCreativeItems(items: readonly CreativeBoardItem[], selected: readonly string[], alignment: "left" | "top" | "center"): CreativeBoardItem[] {
  const group = items.filter((item) => selected.includes(item.id));
  if (group.length < 2) return [...items];
  const left = Math.min(...group.map((item) => item.x)); const right = Math.max(...group.map((item) => item.x + item.width));
  const top = Math.min(...group.map((item) => item.y));
  return items.map((item) => selected.includes(item.id) ? { ...item, ...(alignment === "top" ? { y: top } : { x: alignment === "left" ? left : (left + right - item.width) / 2 }) } : item);
}
export function mergeCreativeWorkspace(current: CreativeWorkspace, input: unknown): CreativeWorkspace {
  const incoming = parseCreativeWorkspace(input);
  const assetIds = new Map(incoming.assets.map((asset) => [asset.id, crypto.randomUUID()]));
  const assets = incoming.assets.map((asset) => ({ ...asset, id: assetIds.get(asset.id) ?? crypto.randomUUID() }));
  const items = incoming.items.map((item) => ({ ...item, id: crypto.randomUUID(), ...(item.assetId ? { assetId: assetIds.get(item.assetId) } : {}),
    comments: item.comments.map((comment) => ({ ...comment, id: crypto.randomUUID() })) }));
  return parseCreativeWorkspace({ ...current, assets: [...current.assets, ...assets], items: [...current.items, ...items] });
}
export function downloadCreativeFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

