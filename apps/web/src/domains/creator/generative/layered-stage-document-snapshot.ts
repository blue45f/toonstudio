import { z } from "zod";
import { MAX_WORKBENCH_LAYER_PIXELS, MAX_WORKBENCH_NODES, type WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { deserializeWorkbench, serializeWorkbench } from "./layered-stage-storage-and-psd";
import { MAX_CHARACTER_IMAGE_CHARS } from "./layered-stage-document-memory";

const MAGIC = [0x54, 0x53, 0x4c, 0x31] as const;
const MAX_HEADER_BYTES = MAX_CHARACTER_IMAGE_CHARS + 8 * 1024 * 1024;
export const MAX_WORKBENCH_SNAPSHOT_BYTES = 8 + MAX_HEADER_BYTES + MAX_WORKBENCH_LAYER_PIXELS * 4;
const headerSchema = z.object({
  layers: z.array(z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("folder") }).passthrough(),
    z.object({ kind: z.literal("raster"), rgbaByteLength: z.number().int().positive().max(MAX_WORKBENCH_LAYER_PIXELS * 4) }).passthrough(),
  ])).min(1).max(MAX_WORKBENCH_NODES),
}).passthrough();

/** 기존 TSL1 바이트 계약을 그대로 사용한다. 현재 저장 정본은 SQLite의 레이어별 CAS manifest다. */
export function encodeWorkbenchSnapshot(document: WorkbenchDocumentState, savedAtIso: string): Uint8Array {
  const payload = serializeWorkbench(document, savedAtIso);
  deserializeWorkbench(payload);
  const buffers: ArrayBuffer[] = [];
  const layers = payload.layers.map((layer) => {
    if (layer.kind === "folder") return layer;
    const { rgbaBuffer, ...metadata } = layer;
    buffers.push(rgbaBuffer);
    return { ...metadata, rgbaByteLength: rgbaBuffer.byteLength };
  });
  const header = new TextEncoder().encode(JSON.stringify({ ...payload, layers }));
  if (header.byteLength > MAX_HEADER_BYTES) throw new Error("원고 설명과 캐릭터 이미지의 저장 한도를 넘었어요.");
  const bytes = new Uint8Array(8 + header.byteLength + buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0));
  bytes.set(MAGIC);
  new DataView(bytes.buffer).setUint32(4, header.byteLength, true);
  bytes.set(header, 8);
  let offset = 8 + header.byteLength;
  for (const buffer of buffers) { bytes.set(new Uint8Array(buffer), offset); offset += buffer.byteLength; }
  return bytes;
}

/** 전체 스냅샷의 픽셀·캐릭터·레시피를 복원하고, 미지원 metadata를 버리는 변환은 거부한다. */
export function decodeWorkbenchSnapshot(bytes: Uint8Array): WorkbenchDocumentState {
  if (bytes.byteLength < 8 || bytes.byteLength > MAX_WORKBENCH_SNAPSHOT_BYTES || MAGIC.some((byte, index) => bytes[index] !== byte)) {
    throw new Error("저장된 원고 스냅샷의 형식 또는 크기가 올바르지 않아요.");
  }
  const headerLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  if (headerLength > MAX_HEADER_BYTES || headerLength > bytes.byteLength - 8) throw new Error("원고 스냅샷의 설명이 잘렸어요.");
  const header = headerSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(8, 8 + headerLength))));
  let offset = 8 + headerLength;
  const layers = header.layers.map((layer) => {
    if (layer.kind === "folder") return layer;
    const { rgbaByteLength, ...metadata } = layer;
    if (rgbaByteLength > bytes.byteLength - offset) throw new Error("원고 스냅샷의 픽셀이 잘렸어요.");
    const rgbaBuffer = bytes.slice(offset, offset + rgbaByteLength).buffer;
    offset += rgbaByteLength;
    return { ...metadata, rgbaBuffer };
  });
  if (offset !== bytes.byteLength) throw new Error("원고 스냅샷에 알 수 없는 추가 바이트가 있어요.");
  return deserializeWorkbench({ ...header, layers });
}
