import type {
  StudioPeerFabricEvent, StudioPeerFabricPeer,
  StudioPeerFabricPort,
} from "./studio-peer-fabric";
import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";
import {
  PEER_BULK_ID_PATTERN as ID_PATTERN,
  PEER_BULK_KIND_SET as BULK_KIND_SET,
  PEER_BULK_MIME_PATTERN as MIME_PATTERN,
  STUDIO_PEER_BULK_DEFAULT_CHUNK_BYTES,
  STUDIO_PEER_BULK_KINDS,
  STUDIO_PEER_BULK_MAX_BYTES,
  STUDIO_PEER_BULK_MAX_CHUNKS,
  STUDIO_PEER_BULK_MAX_CHUNK_BYTES,
  STUDIO_PEER_BULK_SEND_WINDOW,
  STUDIO_PEER_BULK_WIRE,
  decodePeerBulkBase64 as decodeBase64,
  defaultPeerBulkTransferId as defaultTransferId,
  encodePeerBulkBase64 as encodeBase64,
  parsePeerBulkMessage as parseBulkMessage,
  parsePeerBulkOffer as parseOffer,
  peerBulkSha256Hex as sha256Hex,
  validPeerBulkMetadata as validMetadata,
  type StudioPeerBulkKind,
  type StudioPeerBulkMessage,
  type StudioPeerBulkOffer,
} from "./studio-peer-bulk-wire-codec";

export {
  STUDIO_PEER_BULK_DEFAULT_CHUNK_BYTES,
  STUDIO_PEER_BULK_KINDS,
  STUDIO_PEER_BULK_MAX_BYTES,
  STUDIO_PEER_BULK_MAX_CHUNKS,
  STUDIO_PEER_BULK_MAX_CHUNK_BYTES,
  STUDIO_PEER_BULK_SEND_WINDOW,
  STUDIO_PEER_BULK_WIRE,
  type StudioPeerBulkKind,
  type StudioPeerBulkOffer,
};

export interface StudioPeerBulkSendInput {
  readonly kind: StudioPeerBulkKind;
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface StudioPeerBulkReceived {
  readonly sender: StudioPeerFabricPeer;
  readonly offer: StudioPeerBulkOffer;
  readonly bytes: Uint8Array;
}

export interface StudioPeerBulkTransferReceipt {
  readonly transferId: string;
  readonly targetSessionId: string;
  readonly byteLength: number;
  readonly sha256: string;
}

export interface StudioPeerBulkTransferOptions {
  readonly maximumIncomingBytes?: number;
  readonly chunkSize?: number;
  readonly transferTimeoutMs?: number;
  readonly now?: () => number;
  readonly randomId?: () => string;
  readonly setTimeout?: (handler: () => void, delay: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
  readonly onOffer?: (
    sender: StudioPeerFabricPeer,
    offer: StudioPeerBulkOffer,
  ) => boolean | Promise<boolean>;
  readonly onReceive?: (received: StudioPeerBulkReceived) => void | Promise<void>;
}

interface OutgoingTransfer {
  readonly targetSessionId: string;
  readonly offer: StudioPeerBulkOffer;
  readonly bytes: Uint8Array;
  readonly resolve: (receipt: StudioPeerBulkTransferReceipt) => void;
  readonly reject: (error: Error) => void;
  readonly inFlight: Set<number>;
  nextIndex: number;
  accepted: boolean;
  completeSent: boolean;
  timer: unknown;
  pumpTimer: unknown | null;
}

interface IncomingTransfer {
  readonly sender: StudioPeerFabricPeer;
  readonly offer: StudioPeerBulkOffer;
  readonly chunks: Array<Uint8Array | null>;
  receivedBytes: number;
  timer: unknown;
}

export interface StudioPeerBulkTransferPort {
  send(targetSessionId: string, input: StudioPeerBulkSendInput): Promise<StudioPeerBulkTransferReceipt>;
  cancel(transferId: string, reason?: string): boolean;
  close(): void;
}

const DEFAULT_TIMEOUT_MS = 120_000;
const RETRY_DELAY_MS = 25;

/** RTC-only bulk transfer. A completed peer receipt is never a durable save acknowledgement. */
export class StudioPeerBulkTransfer implements StudioPeerBulkTransferPort {
  private readonly maximumIncomingBytes: number;
  private readonly chunkSize: number;
  private readonly transferTimeoutMs: number;
  private readonly now: () => number;
  private readonly makeId: () => string;
  private readonly schedule: (handler: () => void, delay: number) => unknown;
  private readonly cancelSchedule: (handle: unknown) => void;
  private readonly onOffer: NonNullable<StudioPeerBulkTransferOptions["onOffer"]>;
  private readonly onReceive: NonNullable<StudioPeerBulkTransferOptions["onReceive"]>;
  private readonly outgoing = new Map<string, OutgoingTransfer>();
  private readonly incoming = new Map<string, IncomingTransfer>();
  private readonly pendingOffers = new Set<string>();
  private readonly completing = new Set<string>();
  private readonly completed = new Map<string, {
    status: "completed" | "failed";
    reason?: string;
    expiresAt: number;
  }>();
  private unsubscribe: (() => void) | null;
  private closed = false;

  constructor(
    private readonly fabric: StudioPeerFabricPort,
    options: StudioPeerBulkTransferOptions = {},
  ) {
    const maximum = Number(options.maximumIncomingBytes);
    this.maximumIncomingBytes = Number.isSafeInteger(maximum)
      ? Math.max(1, Math.min(STUDIO_PEER_BULK_MAX_BYTES, maximum))
      : STUDIO_PEER_BULK_MAX_BYTES;
    const chunk = Number(options.chunkSize);
    this.chunkSize = Number.isSafeInteger(chunk)
      ? Math.max(1024, Math.min(STUDIO_PEER_BULK_MAX_CHUNK_BYTES, chunk))
      : STUDIO_PEER_BULK_DEFAULT_CHUNK_BYTES;
    const timeout = Number(options.transferTimeoutMs);
    this.transferTimeoutMs = Number.isSafeInteger(timeout)
      ? Math.max(5_000, Math.min(5 * 60_000, timeout))
      : DEFAULT_TIMEOUT_MS;
    this.now = options.now ?? Date.now;
    this.makeId = options.randomId ?? defaultTransferId;
    this.schedule = options.setTimeout ?? globalThis.setTimeout.bind(globalThis);
    this.cancelSchedule = options.clearTimeout ?? ((handle: unknown) => {
      globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>);
    });
    this.onOffer = options.onOffer ?? (() => true);
    this.onReceive = options.onReceive ?? (() => undefined);
    this.unsubscribe = fabric.subscribe("bulk-transfer-v1", (event) => {
      void this.receive(event).catch(() => undefined);
    });
  }

  async send(
    targetSessionId: string,
    input: StudioPeerBulkSendInput,
  ): Promise<StudioPeerBulkTransferReceipt> {
    if (this.closed) throw new Error("P2P 전송 채널이 종료됐어요.");
    if (!this.fabric.getPeers("bulk-transfer-v1").some(
      (peer) => peer.sessionId === targetSessionId,
    )) throw new Error("상대 기기가 P2P 대용량 전송을 지원하지 않아요.");
    if (!BULK_KIND_SET.has(input.kind)
      || typeof input.name !== "string" || input.name.length < 1 || input.name.length > 240
      || typeof input.mimeType !== "string" || !MIME_PATTERN.test(input.mimeType)
      || !(input.bytes instanceof Uint8Array) || input.bytes.byteLength < 1
      || input.bytes.byteLength > STUDIO_PEER_BULK_MAX_BYTES
      || !validMetadata(input.metadata ?? {})) {
      throw new TypeError("P2P 전송 입력이 안전 한도를 벗어났어요.");
    }
    const bytes = new Uint8Array(input.bytes.byteLength);
    bytes.set(input.bytes);
    const sha256 = await sha256Hex(bytes);
    const transferId = this.makeId();
    if (!ID_PATTERN.test(transferId) || this.outgoing.has(transferId)) {
      throw new Error("P2P 전송 식별자가 올바르지 않거나 중복됐어요.");
    }
    const offer: StudioPeerBulkOffer = {
      transferId,
      kind: input.kind,
      name: input.name,
      mimeType: input.mimeType,
      byteLength: bytes.byteLength,
      sha256,
      chunkSize: this.chunkSize,
      chunkCount: Math.ceil(bytes.byteLength / this.chunkSize),
      metadata: Object.freeze({ ...(input.metadata ?? {}) }),
    };
    if (!parseOffer(offer as unknown as Record<string, unknown>)) {
      throw new TypeError("P2P 전송 제안이 안전 계약을 통과하지 못했어요.");
    }
    return new Promise((resolve, reject) => {
      const transfer: OutgoingTransfer = {
        targetSessionId,
        offer,
        bytes,
        resolve,
        reject,
        inFlight: new Set(),
        nextIndex: 0,
        accepted: false,
        completeSent: false,
        timer: 0,
        pumpTimer: null,
      };
      transfer.timer = this.schedule(
        () => this.failOutgoing(transferId, "P2P 전송 시간이 초과됐어요.", true),
        this.transferTimeoutMs,
      );
      this.outgoing.set(transferId, transfer);
      if (!this.sendMessage(targetSessionId, { type: "offer", ...offer })) {
        this.failOutgoing(transferId, "P2P 전송 제안을 전달하지 못했어요.", false);
      }
    });
  }

  cancel(transferId: string, reason = "사용자가 P2P 전송을 취소했어요."): boolean {
    if (!this.outgoing.has(transferId)) return false;
    this.failOutgoing(transferId, reason, true);
    return true;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const transferId of [...this.outgoing.keys()]) {
      this.failOutgoing(transferId, "P2P 전송 채널이 종료됐어요.", false);
    }
    for (const [key, transfer] of this.incoming) {
      this.cancelSchedule(transfer.timer);
      this.sendMessage(transfer.sender.sessionId, {
        type: "cancel",
        transferId: transfer.offer.transferId,
        reason: "P2P 전송 채널이 종료됐어요.",
      });
      this.incoming.delete(key);
    }
    this.pendingOffers.clear();
    this.completing.clear();
    this.completed.clear();
  }

  private sendMessage(targetSessionId: string, message: StudioPeerBulkMessage): boolean {
    return this.fabric.send(
      targetSessionId,
      "bulk-transfer-v1",
      JSON.stringify(message),
      { trafficClass: "bulk", ttlMs: this.transferTimeoutMs },
    );
  }

  private async receive(event: StudioPeerFabricEvent): Promise<void> {
    if (this.closed || event.capability !== "bulk-transfer-v1") return;
    let candidate: unknown;
    try {
      candidate = JSON.parse(event.payload) as unknown;
    } catch {
      return;
    }
    const message = parseBulkMessage(candidate);
    if (!message) return;
    this.pruneCompleted();
    switch (message.type) {
      case "offer":
        await this.receiveOffer(event.sender, message);
        break;
      case "accept":
        this.receiveAccept(event.sender, message.transferId);
        break;
      case "reject":
      case "cancel":
        this.receiveFailure(event.sender, message.transferId, message.reason);
        break;
      case "chunk":
        this.receiveChunk(event.sender, message);
        break;
      case "ack":
        this.receiveAck(event.sender, message.transferId, message.index);
        break;
      case "complete":
        await this.receiveComplete(event.sender, message.transferId, message.sha256);
        break;
      case "receipt":
        this.receiveReceipt(event.sender, message);
        break;
    }
  }

  private async receiveOffer(
    sender: StudioPeerFabricPeer,
    offer: StudioPeerBulkOffer,
  ): Promise<void> {
    const key = `${sender.sessionId}:${offer.transferId}`;
    if (this.incoming.has(key)) {
      this.sendMessage(sender.sessionId, { type: "accept", transferId: offer.transferId });
      return;
    }
    if (this.pendingOffers.has(key)) return;
    if (offer.byteLength > this.maximumIncomingBytes) {
      this.sendMessage(sender.sessionId, {
        type: "reject",
        transferId: offer.transferId,
        reason: "수신 허용 크기를 초과했어요.",
      });
      return;
    }
    this.pendingOffers.add(key);
    let accepted = false;
    try {
      accepted = await this.onOffer(sender, offer);
    } catch {
      // Reject below; feature callbacks never own the shared peer channel.
    } finally {
      this.pendingOffers.delete(key);
    }
    if (this.closed) return;
    if (!accepted) {
      this.sendMessage(sender.sessionId, {
        type: "reject",
        transferId: offer.transferId,
        reason: "상대 기기가 P2P 전송을 거절했어요.",
      });
      return;
    }
    const transfer: IncomingTransfer = {
      sender: { ...sender, capabilities: Object.freeze([...sender.capabilities]) },
      offer: { ...offer, metadata: Object.freeze({ ...offer.metadata }) },
      chunks: Array.from({ length: offer.chunkCount }, () => null),
      receivedBytes: 0,
      timer: 0,
    };
    transfer.timer = this.schedule(
      () => this.failIncoming(key, "P2P 수신 시간이 초과됐어요.", true),
      this.transferTimeoutMs,
    );
    this.incoming.set(key, transfer);
    if (!this.sendMessage(sender.sessionId, { type: "accept", transferId: offer.transferId })) {
      this.failIncoming(key, "P2P 수신 승인을 전달하지 못했어요.", false);
    }
  }

  private receiveAccept(sender: StudioPeerFabricPeer, transferId: string): void {
    const transfer = this.outgoing.get(transferId);
    if (!transfer || transfer.targetSessionId !== sender.sessionId) return;
    transfer.accepted = true;
    this.touchOutgoing(transferId, transfer);
    this.pump(transferId, transfer);
  }

  private receiveFailure(
    sender: StudioPeerFabricPeer,
    transferId: string,
    reason: string,
  ): void {
    const outgoing = this.outgoing.get(transferId);
    if (outgoing?.targetSessionId === sender.sessionId) {
      this.failOutgoing(transferId, reason, false);
      return;
    }
    const key = `${sender.sessionId}:${transferId}`;
    if (this.incoming.has(key)) this.failIncoming(key, reason, false);
  }

  private receiveChunk(
    sender: StudioPeerFabricPeer,
    message: Extract<StudioPeerBulkMessage, { type: "chunk" }>,
  ): void {
    const key = `${sender.sessionId}:${message.transferId}`;
    const transfer = this.incoming.get(key);
    if (!transfer || this.completing.has(key) || message.index >= transfer.offer.chunkCount) return;
    const decoded = decodeBase64(message.data);
    const expectedLength = message.index === transfer.offer.chunkCount - 1
      ? transfer.offer.byteLength - message.index * transfer.offer.chunkSize
      : transfer.offer.chunkSize;
    if (!decoded || decoded.byteLength !== expectedLength) {
      this.failIncoming(key, "P2P 청크 크기 또는 인코딩이 올바르지 않아요.", true);
      return;
    }
    const existing = transfer.chunks[message.index];
    if (existing) {
      if (!existing.every((value, index) => value === decoded[index])) {
        this.failIncoming(key, "동일한 P2P 청크가 다른 바이트로 재전송됐어요.", true);
        return;
      }
    } else {
      transfer.chunks[message.index] = decoded;
      transfer.receivedBytes += decoded.byteLength;
    }
    if (transfer.receivedBytes > transfer.offer.byteLength) {
      this.failIncoming(key, "P2P 수신 바이트가 선언 크기를 초과했어요.", true);
      return;
    }
    this.touchIncoming(key, transfer);
    const ack = () => this.sendMessage(sender.sessionId, {
      type: "ack",
      transferId: message.transferId,
      index: message.index,
    });
    if (!ack()) {
      this.schedule(() => {
        if (this.incoming.has(key)) ack();
      }, RETRY_DELAY_MS);
    }
  }

  private receiveAck(
    sender: StudioPeerFabricPeer,
    transferId: string,
    index: number,
  ): void {
    const transfer = this.outgoing.get(transferId);
    if (!transfer || transfer.targetSessionId !== sender.sessionId) return;
    if (transfer.inFlight.delete(index)) this.touchOutgoing(transferId, transfer);
    this.pump(transferId, transfer);
  }

  private async receiveComplete(
    sender: StudioPeerFabricPeer,
    transferId: string,
    declaredSha256: string,
  ): Promise<void> {
    const key = `${sender.sessionId}:${transferId}`;
    const previous = this.completed.get(key);
    if (previous) {
      this.sendMessage(sender.sessionId, {
        type: "receipt",
        transferId,
        status: previous.status,
        ...(previous.reason ? { reason: previous.reason } : {}),
      });
      return;
    }
    const transfer = this.incoming.get(key);
    if (!transfer || this.completing.has(key)) return;
    if (declaredSha256 !== transfer.offer.sha256
      || transfer.receivedBytes !== transfer.offer.byteLength
      || transfer.chunks.some((chunk) => chunk === null)) {
      this.failIncoming(key, "P2P 완료 정보가 수신 상태와 일치하지 않아요.", true);
      return;
    }
    this.completing.add(key);
    this.touchIncoming(key, transfer);
    const bytes = new Uint8Array(transfer.offer.byteLength);
    let offset = 0;
    for (const chunk of transfer.chunks) {
      if (!chunk) return;
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    let status: "completed" | "failed" = "completed";
    let reason: string | undefined;
    try {
      if (await sha256Hex(bytes) !== transfer.offer.sha256) {
        throw new Error("수신한 P2P 파일의 SHA-256이 일치하지 않아요.");
      }
      await this.onReceive({ sender: transfer.sender, offer: transfer.offer, bytes });
    } catch (error) {
      status = "failed";
      reason = error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.peerBulk.receiveFailed", "P2P 수신 처리에 실패했어요.");
    }
    if (this.closed || this.incoming.get(key) !== transfer) return;
    this.cancelSchedule(transfer.timer);
    this.incoming.delete(key);
    this.completing.delete(key);
    const boundedReason = reason?.slice(0, 240);
    this.completed.set(key, {
      status,
      ...(boundedReason ? { reason: boundedReason } : {}),
      expiresAt: this.now() + this.transferTimeoutMs,
    });
    this.pruneCompleted();
    this.sendMessage(sender.sessionId, {
      type: "receipt",
      transferId,
      status,
      ...(boundedReason ? { reason: boundedReason } : {}),
    });
  }

  private receiveReceipt(
    sender: StudioPeerFabricPeer,
    message: Extract<StudioPeerBulkMessage, { type: "receipt" }>,
  ): void {
    const transfer = this.outgoing.get(message.transferId);
    if (!transfer || transfer.targetSessionId !== sender.sessionId) return;
    if (message.status === "failed") {
      this.failOutgoing(
        message.transferId,
        message.reason || "상대 기기가 P2P 수신을 완료하지 못했어요.",
        false,
      );
      return;
    }
    this.cleanupOutgoing(message.transferId, transfer);
    transfer.resolve({
      transferId: message.transferId,
      targetSessionId: sender.sessionId,
      byteLength: transfer.offer.byteLength,
      sha256: transfer.offer.sha256,
    });
  }

  private pump(transferId: string, transfer: OutgoingTransfer): void {
    if (this.closed || this.outgoing.get(transferId) !== transfer || !transfer.accepted) return;
    if (transfer.pumpTimer !== null) {
      this.cancelSchedule(transfer.pumpTimer);
      transfer.pumpTimer = null;
    }
    let blocked = false;
    while (transfer.inFlight.size < STUDIO_PEER_BULK_SEND_WINDOW
      && transfer.nextIndex < transfer.offer.chunkCount) {
      const index = transfer.nextIndex;
      const start = index * transfer.offer.chunkSize;
      const end = Math.min(start + transfer.offer.chunkSize, transfer.bytes.byteLength);
      transfer.inFlight.add(index);
      transfer.nextIndex += 1;
      if (!this.sendMessage(transfer.targetSessionId, {
        type: "chunk",
        transferId,
        index,
        data: encodeBase64(transfer.bytes.subarray(start, end)),
      })) {
        transfer.inFlight.delete(index);
        transfer.nextIndex = index;
        blocked = true;
        break;
      }
    }
    if (transfer.nextIndex === transfer.offer.chunkCount
      && transfer.inFlight.size === 0 && !transfer.completeSent) {
      if (this.sendMessage(transfer.targetSessionId, {
        type: "complete",
        transferId,
        sha256: transfer.offer.sha256,
      })) {
        transfer.completeSent = true;
        this.touchOutgoing(transferId, transfer);
      } else {
        blocked = true;
      }
    }
    if (blocked && this.outgoing.get(transferId) === transfer) {
      transfer.pumpTimer = this.schedule(() => {
        transfer.pumpTimer = null;
        this.pump(transferId, transfer);
      }, RETRY_DELAY_MS);
    }
  }

  private touchOutgoing(transferId: string, transfer: OutgoingTransfer): void {
    this.cancelSchedule(transfer.timer);
    transfer.timer = this.schedule(
      () => this.failOutgoing(transferId, "P2P 전송 시간이 초과됐어요.", true),
      this.transferTimeoutMs,
    );
  }

  private touchIncoming(key: string, transfer: IncomingTransfer): void {
    this.cancelSchedule(transfer.timer);
    transfer.timer = this.schedule(
      () => this.failIncoming(key, "P2P 수신 시간이 초과됐어요.", true),
      this.transferTimeoutMs,
    );
  }

  private cleanupOutgoing(transferId: string, transfer: OutgoingTransfer): void {
    this.cancelSchedule(transfer.timer);
    if (transfer.pumpTimer !== null) this.cancelSchedule(transfer.pumpTimer);
    this.outgoing.delete(transferId);
  }

  private failOutgoing(transferId: string, reason: string, notify: boolean): void {
    const transfer = this.outgoing.get(transferId);
    if (!transfer) return;
    this.cleanupOutgoing(transferId, transfer);
    if (notify && !this.closed) {
      this.sendMessage(transfer.targetSessionId, {
        type: "cancel",
        transferId,
        reason: reason.slice(0, 240),
      });
    }
    transfer.reject(new Error(reason));
  }

  private failIncoming(key: string, reason: string, notify: boolean): void {
    const transfer = this.incoming.get(key);
    if (!transfer) return;
    this.cancelSchedule(transfer.timer);
    this.incoming.delete(key);
    this.completing.delete(key);
    if (notify && !this.closed) {
      this.sendMessage(transfer.sender.sessionId, {
        type: "receipt",
        transferId: transfer.offer.transferId,
        status: "failed",
        reason: reason.slice(0, 240),
      });
    }
  }

  private pruneCompleted(): void {
    const now = this.now();
    for (const [key, value] of this.completed) {
      if (value.expiresAt < now) this.completed.delete(key);
    }
    while (this.completed.size > 256) {
      const oldest = this.completed.keys().next().value;
      if (typeof oldest !== "string") break;
      this.completed.delete(oldest);
    }
  }
}

export function createStudioPeerBulkTransfer(
  fabric: StudioPeerFabricPort,
  options: StudioPeerBulkTransferOptions = {},
): StudioPeerBulkTransferPort {
  return new StudioPeerBulkTransfer(fabric, options);
}
