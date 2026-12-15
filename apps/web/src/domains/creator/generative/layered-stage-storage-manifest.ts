import { z } from "zod";

import type { StudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { MAX_WORKBENCH_LAYER_PIXELS, MAX_WORKBENCH_NODES, validateWorkbenchDimensions, type WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { MAX_CHARACTER_IMAGE_CHARS } from "./layered-stage-document-memory";
import { decodeWorkbenchSnapshot, MAX_WORKBENCH_SNAPSHOT_BYTES } from "./layered-stage-document-snapshot";
import { deserializeWorkbench } from "./layered-stage-storage-and-psd";

export const ALTERNATE_WORKBENCH_NAMESPACE = "studio-layered-artwork";
export const WORKBENCH_SESSION_NAMESPACE = "studio-layered-session";
export const MAX_WORKBENCH_MANIFEST_CHARS = MAX_CHARACTER_IMAGE_CHARS + 8 * 1024 * 1024;
const hashSchema = z.string().regex(/^sha256:[a-f0-9]{64}$/u);
export const workbenchPixelReferenceSchema = z.object({
  hash: hashSchema, bytes: z.number().int().min(4).max(MAX_WORKBENCH_LAYER_PIXELS * 4),
}).strict();
const manifestSchema = z.object({
  version: z.literal(3), actorId: z.string().nullable(), documentId: z.string().min(1).max(100),
  compatibilityFingerprint: hashSchema.optional(),
  payload: z.object({
    version: z.literal(2), documentId: z.string(), storageRevision: z.string().uuid(),
    canvasWidth: z.number().int(), canvasHeight: z.number().int(),
    layers: z.array(z.record(z.string(), z.unknown())).min(1).max(MAX_WORKBENCH_NODES),
  }).passthrough(),
}).strict();
export type LayeredStageManifest = z.infer<typeof manifestSchema>;
const snapshotManifestSchema = z.object({
  version: z.literal(1), documentId: z.string().min(1).max(100), storageRevision: z.string().uuid(),
  savedAtIso: z.string().datetime(), hash: hashSchema,
  bytes: z.number().int().positive().max(MAX_WORKBENCH_SNAPSHOT_BYTES),
}).strict();

export function readLayeredStageManifest(raw: string, actorId: string | null, documentId: string): LayeredStageManifest {
  if (raw.length > MAX_WORKBENCH_MANIFEST_CHARS) throw new Error("저장된 원고 본문이 허용 크기를 넘었어요.");
  const manifest = manifestSchema.parse(JSON.parse(raw));
  if (manifest.actorId !== actorId || manifest.documentId !== documentId || manifest.payload.documentId !== documentId) {
    throw new Error("저장된 원고의 계정·문서 범위가 일치하지 않아요.");
  }
  validateWorkbenchDimensions(manifest.payload.canvasWidth, manifest.payload.canvasHeight);
  let pixels = 0;
  for (const layer of manifest.payload.layers) {
    if (layer.kind === "folder") continue;
    if (layer.kind !== "raster" || typeof layer.width !== "number" || typeof layer.height !== "number"
      || !Number.isSafeInteger(layer.width) || !Number.isSafeInteger(layer.height)
      || layer.width < 1 || layer.height < 1 || layer.width > 16_384 || layer.height > 16_384) {
      throw new Error("저장된 원고의 래스터 크기가 올바르지 않아요.");
    }
    const ref = workbenchPixelReferenceSchema.parse(layer.rgbaRef);
    pixels += layer.width * layer.height;
    if (pixels > MAX_WORKBENCH_LAYER_PIXELS || ref.bytes !== layer.width * layer.height * 4) {
      throw new Error("저장된 원고의 픽셀 바이트 수가 올바르지 않아요.");
    }
  }
  return manifest;
}

export function readWorkbenchSnapshotManifest(raw: string, documentId: string) {
  if (raw.length > 4096) throw new Error("저장된 원고 스냅샷의 정보가 허용 크기를 넘었어요.");
  const manifest = snapshotManifestSchema.parse(JSON.parse(raw));
  if (manifest.documentId !== documentId) throw new Error("저장된 원고의 문서 범위가 일치하지 않아요.");
  return manifest;
}

export function layeredStageManifestHashes(manifest: LayeredStageManifest | null): string[] {
  return manifest?.payload.layers.flatMap((layer) => layer.kind === "raster"
    ? [workbenchPixelReferenceSchema.parse(layer.rgbaRef).hash] : []) ?? [];
}

export async function readStoredWorkbench(namespace: string, raw: string, actorId: string | null,
  documentId: string, assets: StudioOpfsAssetStore): Promise<WorkbenchDocumentState> {
  if (namespace === ALTERNATE_WORKBENCH_NAMESPACE || namespace === WORKBENCH_SESSION_NAMESPACE) {
    const manifest = readWorkbenchSnapshotManifest(raw, documentId);
    const bytes = await assets.get(manifest.hash, { verify: true });
    if (!bytes || bytes.byteLength !== manifest.bytes) throw new Error("저장된 원고 파일이 없거나 손상됐어요. 원본을 보존했어요.");
    const document = decodeWorkbenchSnapshot(bytes);
    if (document.documentId !== documentId || document.storageRevision !== manifest.storageRevision
      || document.lastSavedAtIso !== manifest.savedAtIso) throw new Error("원고 스냅샷과 저장 정보가 일치하지 않아요.");
    return document;
  }
  const manifest = readLayeredStageManifest(raw, actorId, documentId);
  const layers = [];
  for (const layer of manifest.payload.layers) {
    if (layer.kind === "folder") { layers.push(layer); continue; }
    const { rgbaRef, ...metadata } = layer;
    const ref = workbenchPixelReferenceSchema.parse(rgbaRef);
    const bytes = await assets.get(ref.hash, { verify: true });
    if (!bytes || bytes.byteLength !== ref.bytes) throw new Error("저장한 원고 픽셀이 없거나 손상됐어요.");
    layers.push({ ...metadata, rgbaBuffer: bytes.slice().buffer });
  }
  return deserializeWorkbench({ ...manifest.payload, layers });
}

export async function workbenchSourceFingerprint(raw: string): Promise<string> {
  const bytes = new TextEncoder().encode(raw);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `sha256:${Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** revision·저장 시각은 두 저장 방식에서 비교할 수 없으므로 실제 원고 내용으로만 판정한다. */
export function sameWorkbenchContent(first: WorkbenchDocumentState, second: WorkbenchDocumentState): boolean {
  const metadata = (document: WorkbenchDocumentState) => JSON.stringify(document, (key, value: unknown) => {
    if (key === "storageRevision" || key === "lastSavedAtIso" || value instanceof Uint8Array) return undefined;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    }
    return value;
  });
  if (metadata(first) !== metadata(second)) return false;
  return first.layers.every((layer, index) => {
    const other = second.layers[index];
    return layer.kind === "folder" || other?.kind === "raster" && layer.rgba.byteLength === other.rgba.byteLength
      && layer.rgba.every((byte, offset) => byte === other.rgba[offset]);
  });
}
