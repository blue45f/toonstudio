import { inspectComfyInputRasterBytes, type ComfyInputRasterMime } from "@toonstudio/contracts/scenario-node-pipeline";
import { z } from "zod";

import { easyComicIdSchema } from "./easy-comic-project-model";

export interface EasyComicArtworkAsset {
  readonly id: string;
  readonly mime: ComfyInputRasterMime;
  readonly width: number;
  readonly height: number;
  readonly sha256: string;
  readonly bytes: ArrayBuffer;
}
const metadataSchema = z.object({
  id: easyComicIdSchema, mime: z.enum(["image/png", "image/jpeg", "image/webp"]),
  width: z.number().int().min(1).max(16_384), height: z.number().int().min(1).max(16_384),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
});
function arrayBuffer(value: unknown): ArrayBuffer {
  try {
    const size: unknown = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, "byteLength")?.get?.call(value);
    if (typeof size === "number" && size > 0 && size <= 16_000_000) return new Uint8Array(value as ArrayBuffer).slice().buffer;
  } catch { /* 잘못된 저장값은 아래 오류로 통일한다. */ }
  throw new Error("저장된 그림 바이트를 읽을 수 없어요.");
}
async function digest(bytes: ArrayBuffer): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (part) => part.toString(16).padStart(2, "0")).join("");
}
export async function createEasyComicArtworkAsset(blob: Blob, id: string = crypto.randomUUID()): Promise<EasyComicArtworkAsset> {
  if (blob.size > 16_000_000) throw new Error("그림 파일은 16MB 이하여야 해요.");
  const bytes = await blob.arrayBuffer();
  const metadata = inspectComfyInputRasterBytes(new Uint8Array(bytes));
  if (blob.type !== metadata.mime) throw new Error("그림의 파일 형식과 실제 내용이 달라요.");
  return { id: easyComicIdSchema.parse(id), ...metadata, sha256: await digest(bytes), bytes };
}
export async function parseEasyComicArtworkAsset(value: unknown): Promise<EasyComicArtworkAsset> {
  const meta = metadataSchema.parse(value);
  const raw = z.object({ bytes: z.unknown() }).parse(value);
  const bytes = arrayBuffer(raw.bytes);
  const actual = inspectComfyInputRasterBytes(new Uint8Array(bytes));
  if (actual.mime !== meta.mime || actual.width !== meta.width || actual.height !== meta.height || await digest(bytes) !== meta.sha256) {
    throw new Error("저장된 그림의 크기·형식·내용 검증에 실패했어요.");
  }
  return { ...meta, bytes };
}
export function easyComicAssetDataUrl(asset: EasyComicArtworkAsset): string {
  const bytes = new Uint8Array(asset.bytes);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return `data:${asset.mime};base64,${btoa(binary)}`;
}
export async function easyComicAssetFromDataUrl(id: string, dataUrl: string): Promise<EasyComicArtworkAsset> {
  if (dataUrl.length > 21_400_000) throw new Error("가져올 그림이 16MB 한도를 넘었어요.");
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/u.exec(dataUrl);
  if (!match?.[1] || !match[2]) throw new Error("PNG·JPEG·WebP 그림 데이터만 가져올 수 있어요.");
  const bytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
  return createEasyComicArtworkAsset(new Blob([bytes], { type: match[1] }), id);
}

export function easyComicAssetUrls(assets: readonly EasyComicArtworkAsset[]): Readonly<Record<string, string>> {
  return Object.fromEntries(assets.map((asset) => [asset.id, easyComicAssetDataUrl(asset)]));
}
