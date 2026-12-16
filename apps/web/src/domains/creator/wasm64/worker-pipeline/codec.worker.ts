/**
 * Dedicated Codec Worker: binary CRDT packet encoding/decoding & tile compression off the main thread.
 */

import {
  compressRgbaTileChunk,
  decodeCrdtBinaryFrame,
  decompressRgbaTileChunk,
  encodeCrdtBinaryFrame,
  type CrdtBinaryFrameInput,
} from "./codec-worker-processor";

export type CodecWorkerRequest =
  | { readonly id: number; readonly epoch: number; readonly type: "encode-crdt"; readonly input: CrdtBinaryFrameInput }
  | { readonly id: number; readonly epoch: number; readonly type: "decode-crdt"; readonly frameBytes: Uint8Array }
  | { readonly id: number; readonly epoch: number; readonly type: "compress-tile"; readonly rgba: Uint8Array }
  | { readonly id: number; readonly epoch: number; readonly type: "decompress-tile"; readonly compressed: Uint8Array; readonly expectedBytes: number };

const scope = globalThis as unknown as {
  addEventListener(type: "message", handler: (event: MessageEvent<CodecWorkerRequest>) => void): void;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

function handleCodecMessage(msg: CodecWorkerRequest): void {
  try {
    if (msg.type === "encode-crdt") {
      const encoded = encodeCrdtBinaryFrame(msg.input);
      scope.postMessage({ id: msg.id, epoch: msg.epoch, ok: true, encoded }, [encoded.buffer]);
      return;
    }
    if (msg.type === "decode-crdt") {
      const decoded = decodeCrdtBinaryFrame(msg.frameBytes);
      scope.postMessage({ id: msg.id, epoch: msg.epoch, ok: true, decoded }, [decoded.payload.buffer]);
      return;
    }
    if (msg.type === "compress-tile") {
      const compressed = compressRgbaTileChunk(msg.rgba);
      scope.postMessage({ id: msg.id, epoch: msg.epoch, ok: true, compressed }, [compressed.buffer]);
      return;
    }
    if (msg.type === "decompress-tile") {
      const rgba = decompressRgbaTileChunk(msg.compressed, msg.expectedBytes);
      scope.postMessage({ id: msg.id, epoch: msg.epoch, ok: true, rgba }, [rgba.buffer]);
    }
  } catch (err) {
    scope.postMessage({
      id: msg.id,
      epoch: msg.epoch,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

if (typeof scope.addEventListener === "function") {
  scope.addEventListener("message", (event) => handleCodecMessage(event.data));
}
