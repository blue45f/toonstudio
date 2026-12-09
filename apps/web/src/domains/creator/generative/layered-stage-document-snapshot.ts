import { z } from "zod";
import { MAX_WORKBENCH_LAYER_PIXELS, MAX_WORKBENCH_NODES, type WorkbenchDocumentState } from "./layered-stage-canvas-engine";
import { deserializeWorkbench, serializeWorkbench } from "./layered-stage-document-codec";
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

/** 픽셀은 JSON 숫자 배열로 부풀리지 않고 원본 바이트로 보존한다. 전체 스냅샷은 OPFS CAS가 소유한다. */
export function encodeWorkbenchSnapshot(document: WorkbenchDocumentState, savedAtIso: string): Uint8Array {
  const payload = serializeWorkbench(document, savedAtIso);
  // 저장 전에 모든 metadata와 연결도 복원과 같은 기준으로 검증한다.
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
