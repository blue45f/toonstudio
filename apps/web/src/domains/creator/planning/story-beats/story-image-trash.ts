import { z } from "zod";
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import type { PlotrConsistencyAsset, PlotrCutCard, PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { isStoryRasterDataUrl, MAX_STORY_IMAGE_BYTES } from "./story-image-model";
import { validateStoryDocument } from "./story-document-validation";

export const storyImageTrashText = (ko: string, en: string) => translateBilingualPair("studio.story.imageTrash", ko, en);
export const STORY_IMAGE_TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const STORY_IMAGE_TRASH_LIMITS = Object.freeze({ entries: 200, metadataChars: 8 * 1024 * 1024, snapshotBytes: 16 * 1024 * 1024, retainedBytes: 512 * 1024 * 1024 });
const id = z.string().min(1).max(256);
const hash = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
export const storyImageTrashScopeSchema = z.object({ ownerId: id, projectId: id }).strict();
export type StoryImageTrashScope = z.infer<typeof storyImageTrashScopeSchema>;
export function storyImageTrashScopeKey(scope: StoryImageTrashScope): string { const value = storyImageTrashScopeSchema.parse(scope); return JSON.stringify([value.ownerId, value.projectId]); }
export const storyImageTrashMediaSchema = z.object({ hash, bytes: z.number().int().positive().max(MAX_STORY_IMAGE_BYTES), mime: z.enum(["image/png", "image/jpeg", "image/webp"]) }).strict();
export type StoryImageTrashMedia = z.infer<typeof storyImageTrashMediaSchema>;
const snapshotSchema = z.object({ hash, bytes: z.number().int().positive().max(STORY_IMAGE_TRASH_LIMITS.snapshotBytes), images: z.array(storyImageTrashMediaSchema).max(20_000) }).strict();
export type StoryImageTrashSnapshot = z.infer<typeof snapshotSchema>;
export const storyImageTrashEntrySchema = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/u), kind: z.enum(["cut", "asset"]), targetId: id,
  slot: z.union([z.enum(["generated", "reference", "asset-original"]), z.number().int().nonnegative().max(199)]),
  reason: z.enum(["replaced", "removed"]), label: z.string().max(240), model: z.string().max(240).optional(),
  imageHash: hash, snapshotHash: hash, archivedAtIso: z.string().datetime(), expiresAtIso: z.string().datetime(),
}).strict().superRefine((entry, context) => {
  if (Date.parse(entry.expiresAtIso) - Date.parse(entry.archivedAtIso) !== STORY_IMAGE_TRASH_RETENTION_MS || entry.kind === "asset" && typeof entry.slot === "number" || entry.kind === "cut" && (entry.slot === "reference" || entry.slot === "asset-original") || (entry.slot === "reference" || entry.slot === "asset-original") && entry.model !== undefined || (entry.slot === "generated" || typeof entry.slot === "number") && entry.model === undefined) context.addIssue({ code: "custom", message: "보관 이미지의 만료 시각 또는 종류가 올바르지 않습니다." });
});
export type StoryImageTrashEntry = z.infer<typeof storyImageTrashEntrySchema>;
export const storyImageTrashLedgerSchema = z.object({
  version: z.literal(1), scope: storyImageTrashScopeSchema, revision: z.string().min(1).max(96),
  entries: z.array(storyImageTrashEntrySchema).max(STORY_IMAGE_TRASH_LIMITS.entries),
  snapshots: z.array(snapshotSchema).max(STORY_IMAGE_TRASH_LIMITS.entries),
}).strict().superRefine((ledger, context) => {
  const snapshots = new Map(ledger.snapshots.map((entry) => [entry.hash, entry]));
  if (new Set(ledger.entries.map((entry) => entry.id)).size !== ledger.entries.length || snapshots.size !== ledger.snapshots.length || ledger.entries.some((entry) => !snapshots.get(entry.snapshotHash)?.images.some((image) => image.hash === entry.imageHash))) context.addIssue({ code: "custom", message: "보관 이미지의 원본 참조가 올바르지 않습니다." });
});
export type StoryImageTrashLedger = z.infer<typeof storyImageTrashLedgerSchema>;
export interface StoryImageDiscard {
  readonly kind: "cut" | "asset"; readonly targetId: string; readonly slot: "generated" | "reference" | "asset-original" | number;
  readonly reason: "replaced" | "removed"; readonly label: string; readonly image: StoryCutImage | { readonly dataUrl: string };
}
export interface StoryImageTrashRecovered {
  readonly entry: StoryImageTrashEntry; readonly document: PlotrDocumentState;
  readonly image: StoryCutImage | null;
  readonly raster: { readonly dataUrl: string; readonly width: number; readonly height: number };
}
export interface StoryImageTrashListing {
  readonly entries: readonly StoryImageTrashEntry[]; readonly expiredCount: number; readonly cleanupPending: boolean;
}

function imageKey(image: StoryCutImage): string {
  return JSON.stringify([image.dataUrl, image.width, image.height, image.model, image.prompt, image.createdAtIso, image.inputFingerprint, image.provider ?? null]);
}
/** 동기 판별만 수행한다. 일반 글자·구도 편집은 저장소를 기다리지 않아도 된다. */
export function storyImageChangesBeforeDiscard(before: PlotrDocumentState, after: PlotrDocumentState): readonly StoryImageDiscard[] {
  if (before.projectId !== after.projectId) throw new Error(storyImageTrashText("다른 프로젝트의 원고로 바꿀 수 없어요.", "A document cannot be replaced with another project's document."));
  const result: StoryImageDiscard[] = [];
  const cuts = new Map(after.cuts.map((cut) => [cut.id, cut]));
  for (const cut of before.cuts) {
    const next = cuts.get(cut.id);
    if (cut.generatedImage && (!next?.generatedImage || imageKey(cut.generatedImage) !== imageKey(next.generatedImage))) result.push({ kind: "cut", targetId: cut.id, slot: "generated", reason: next ? "replaced" : "removed", label: cut.sceneTitle, image: cut.generatedImage });
    const retained = new Set([...(next?.sourceImages ?? []), ...(next?.generatedImage ? [next.generatedImage] : [])].map(imageKey));
    for (const [slot, image] of (cut.sourceImages ?? []).entries()) if (!retained.has(imageKey(image))) result.push({ kind: "cut", targetId: cut.id, slot, reason: next ? "replaced" : "removed", label: cut.sceneTitle, image });
  }
  const assets = new Map(after.assets.map((asset) => [asset.id, asset]));
  for (const asset of before.assets) {
    const next = assets.get(asset.id);
    if (asset.generatedImage && (!next?.generatedImage || imageKey(asset.generatedImage) !== imageKey(next.generatedImage))) result.push({ kind: "asset", targetId: asset.id, slot: "generated", reason: next ? "replaced" : "removed", label: asset.name, image: asset.generatedImage });
    if (asset.referenceImageDataUrl && asset.referenceImageDataUrl !== next?.referenceImageDataUrl) result.push({ kind: "asset", targetId: asset.id, slot: "reference", reason: next ? "replaced" : "removed", label: asset.name, image: { dataUrl: asset.referenceImageDataUrl } });
    if (asset.originalVisualSnapshot?.referenceImageDataUrl && JSON.stringify(asset.originalVisualSnapshot) !== JSON.stringify(next?.originalVisualSnapshot)) result.push({ kind: "asset", targetId: asset.id, slot: "asset-original", reason: next ? "replaced" : "removed", label: asset.name, image: { dataUrl: asset.originalVisualSnapshot.referenceImageDataUrl } });
  }
  return result;
}
export function storyImageTrashOriginal(document: PlotrDocumentState, entry: Pick<StoryImageTrashEntry, "kind" | "targetId" | "slot">): StoryCutImage | { readonly dataUrl: string } {
  let image: StoryCutImage | { readonly dataUrl: string } | undefined;
  if (entry.kind === "asset") {
    const asset = document.assets.find((item) => item.id === entry.targetId);
    if (entry.slot === "generated") image = asset?.generatedImage;
    else {
      const dataUrl = entry.slot === "reference" ? asset?.referenceImageDataUrl : asset?.originalVisualSnapshot?.referenceImageDataUrl;
      if (dataUrl) image = { dataUrl };
    }
  } else {
    const cut = document.cuts.find((item) => item.id === entry.targetId);
    image = entry.slot === "generated" ? cut?.generatedImage : typeof entry.slot === "number" ? cut?.sourceImages?.[entry.slot] : undefined;
  }
  if (!image || !isStoryRasterDataUrl(image.dataUrl)) throw new Error(storyImageTrashText("보관한 원본 이미지를 찾지 못했어요. 기록은 유지했어요.", "The archived original image could not be found. Its record has been retained."));
  return image;
}
export function storyImageTrashExpired(entry: StoryImageTrashEntry, nowMs: number): boolean { return nowMs >= Date.parse(entry.expiresAtIso); }
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") return `{${Object.entries(value).filter(([key]) => key !== "updatedAtIso").sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
export function storyImageTrashSnapshotDocument(value: unknown, projectId: string): PlotrDocumentState {
  const document = validateStoryDocument(value, projectId);
  // 현재 계약이 모르는 필드가 있으면 조용히 버리지 않고 원본 보관 기록을 유지한다.
  if (canonical(document) !== canonical(value)) throw new Error(storyImageTrashText("보관 원고에 현재 앱이 읽지 못하는 필드가 있어요. 원본을 바꾸지 않았어요.", "The archive contains fields this app cannot read. The original has not been changed."));
  return document;
}
function entityContentKey<T extends PlotrCutCard | PlotrConsistencyAsset>(entity: T): string { return JSON.stringify(entity); }

/** 복원은 항상 새 항목이다. 현재 컷·소재와 원고 전체를 덮어쓰지 않는다. */
export function restoreStoryImageAsCopy(current: PlotrDocumentState, recovered: StoryImageTrashRecovered, nextId: () => string = () => crypto.randomUUID()): PlotrDocumentState {
  if (current.projectId !== recovered.document.projectId) throw new Error(storyImageTrashText("다른 프로젝트로 복원할 수 없어요.", "This image cannot be restored to another project."));
  const occupied = new Set([...current.cuts.map((cut) => cut.id), ...current.assets.map((asset) => asset.id)]);
  const freshId = () => { const value = nextId(); if (!value || occupied.has(value)) throw new Error(storyImageTrashText("복원 항목의 ID가 중복돼 다시 시도해 주세요.", "The restored item ID collided. Please retry.")); occupied.add(value); return value; };
  if (recovered.entry.kind === "asset") {
    const source = recovered.document.assets.find((asset) => asset.id === recovered.entry.targetId);
    if (!source) throw new Error(storyImageTrashText("원래 소재 정보를 찾지 못했어요.", "The original asset metadata is missing."));
    const restored = recovered.image
      ? { ...source, id: freshId(), generatedImage: recovered.image }
      : { ...source, id: freshId(), generatedImage: undefined, referenceImageDataUrl: recovered.raster.dataUrl,
        ...(recovered.entry.slot === "asset-original" && source.originalVisualSnapshot ? { visualNote: source.originalVisualSnapshot.visualNote, costumeOrMaterial: source.originalVisualSnapshot.costumeOrMaterial } : {}) };
    return validateStoryDocument({ ...current, assets: [...current.assets, restored], updatedAtIso: new Date().toISOString() }, current.projectId);
  }
  const source = recovered.document.cuts.find((cut) => cut.id === recovered.entry.targetId);
  if (!source) throw new Error(storyImageTrashText("원래 컷 정보를 찾지 못했어요.", "The original panel metadata is missing."));
  if (!recovered.image) throw new Error(storyImageTrashText("컷의 생성 정보를 찾지 못했어요. 현재 원고는 유지했어요.", "The panel's generation metadata is missing. The current document was retained."));
  const restoredImage = recovered.image;
  const assets = [...current.assets];
  const referencedAssetIds = source.referencedAssetIds.map((sourceId) => {
    const old = recovered.document.assets.find((asset) => asset.id === sourceId); if (!old) return sourceId;
    const existing = assets.find((asset) => asset.id === sourceId);
    if (existing && entityContentKey(existing) === entityContentKey(old)) return existing.id;
    const restored = { ...old, id: freshId() }; assets.push(restored); return restored.id;
  });
  const originals = [...(source.sourceImages ?? []), ...(source.generatedImage && imageKey(source.generatedImage) !== imageKey(restoredImage) ? [source.generatedImage] : [])];
  const sourceImages = [...new Map(originals.filter((image) => imageKey(image) !== imageKey(restoredImage)).map((image) => [imageKey(image), image])).values()];
  return validateStoryDocument({ ...current, assets, cuts: [...current.cuts, { ...source, id: freshId(), orderIndex: current.cuts.length, referencedAssetIds, generatedImage: restoredImage, renderReady: true, ...(sourceImages.length ? { sourceImages } : { sourceImages: undefined }) }], updatedAtIso: new Date().toISOString() }, current.projectId);
}
