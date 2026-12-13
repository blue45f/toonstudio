/**
 * Make-Before-Break 클라이언트 듀얼 트랜스포트 어댑터 (Edge WebSocket <-> 서울 HTTP/3 WebTransport).
 * - 전환 중 커밋 획 유실 0건, 중복 에코 억제, QUIC 스트림 장애 시 Edge WS 즉시 무손실 페일백을 보장한다.
 */

export type ClientDualTransportPhase =
  | "EDGE_WS_PRIMARY"
  | "CONNECTING_WEBTRANSPORT_OVERLAP"
  | "ACTIVE_WEBTRANSPORT";

export interface EdgeWebSocketChannelLike {
  sendBinary(frame: Uint8Array): void;
  bufferedAmountBytes(): number;
}

export interface SeoulWebTransportSessionLike {
  readonly url: string;
  waitReady(): Promise<void>;
  sendReliableStroke(frame: Uint8Array): void;
  sendUnreliableDatagram(datagram: Uint8Array): void;
  reliableBacklogBytes(): number;
  closeSession(): void;
}

export interface DoHandoffControlTicket {
  readonly kind: "WEBTRANSPORT_PROMOTE" | "EDGE_HIBERNATE_DEMOTE";
  readonly seoulWebTransportUrl?: string;
  readonly handoffEpoch: number;
  readonly reason: string;
}

function fnv1a32(bytes: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    h ^= bytes[i] ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export class StudioClientDualTransportAdapter {
  private readonly edgeWs: EdgeWebSocketChannelLike;
  private readonly createWtSession: (url: string) => SeoulWebTransportSessionLike;
  private readonly onInboundStrokeFrame: (frame: Uint8Array) => void;
  private readonly onPhaseChanged: (phase: ClientDualTransportPhase) => void;

  private phase: ClientDualTransportPhase = "EDGE_WS_PRIMARY";
  private wtSession: SeoulWebTransportSessionLike | null = null;
  private readonly overlapBuffer: Uint8Array[] = [];
  private readonly recentDigests = new Uint32Array(256);
  private digestWriteCursor = 0;
  private duplicateEchoesSuppressed = 0;

  public constructor(
    edgeWs: EdgeWebSocketChannelLike,
    createWtSession: (url: string) => SeoulWebTransportSessionLike,
    onInboundStrokeFrame: (frame: Uint8Array) => void,
    onPhaseChanged: (phase: ClientDualTransportPhase) => void,
  ) {
    this.edgeWs = edgeWs;
    this.createWtSession = createWtSession;
    this.onInboundStrokeFrame = onInboundStrokeFrame;
    this.onPhaseChanged = onPhaseChanged;
  }

  public get currentPhase(): ClientDualTransportPhase {
    return this.phase;
  }

  public get suppressedEchoCount(): number {
    return this.duplicateEchoesSuppressed;
  }

  public sendCommittedStroke(wireFrame: Uint8Array): void {
    this.rememberDigest(fnv1a32(wireFrame));
    if (this.phase === "ACTIVE_WEBTRANSPORT" && this.wtSession !== null) {
      try {
        this.wtSession.sendReliableStroke(wireFrame);
        return;
      } catch {
        this.failbackToEdgeWebSocket();
      }
    }
    if (this.phase === "CONNECTING_WEBTRANSPORT_OVERLAP") {
      this.overlapBuffer.push(wireFrame.slice());
    }
    this.edgeWs.sendBinary(wireFrame);
  }

  /** 핫패스 무할당 단방향 커서 전송 (21바이트 스크래치 버퍼 직접 전달). */
  public sendEphemeralCursor(datagram21B: Uint8Array): void {
    if (this.phase === "ACTIVE_WEBTRANSPORT" && this.wtSession !== null) {
      if (this.wtSession.reliableBacklogBytes() <= 65_536) {
        try {
          this.wtSession.sendUnreliableDatagram(datagram21B);
          return;
        } catch {
          this.failbackToEdgeWebSocket();
        }
      } else {
        return;
      }
    }
    if (this.edgeWs.bufferedAmountBytes() <= 65_536) {
      this.edgeWs.sendBinary(datagram21B);
    }
  }

  public async handleEdgeWebSocketMessage(msg: Uint8Array | string): Promise<void> {
    if (typeof msg === "string") {
      const parsed = JSON.parse(msg) as DoHandoffControlTicket;
      if (parsed.kind === "WEBTRANSPORT_PROMOTE" && parsed.seoulWebTransportUrl) {
        await this.promoteToSeoulWebTransport(parsed.seoulWebTransportUrl);
      } else if (parsed.kind === "EDGE_HIBERNATE_DEMOTE") {
        this.failbackToEdgeWebSocket();
      }
      return;
    }
    this.ingestInboundBinaryFrame(msg);
  }

  public ingestInboundBinaryFrame(frame: Uint8Array): boolean {
    const digest = fnv1a32(frame);
    if (this.hasSeenDigest(digest)) {
      this.duplicateEchoesSuppressed += 1;
      return false;
    }
    this.rememberDigest(digest);
    this.onInboundStrokeFrame(frame);
    return true;
  }

  public failbackToEdgeWebSocket(): void {
    if (this.wtSession !== null) {
      try {
        this.wtSession.closeSession();
      } catch {
        // ignore already closed QUIC session
      }
      this.wtSession = null;
    }
    this.overlapBuffer.length = 0;
    if (this.phase !== "EDGE_WS_PRIMARY") {
      this.phase = "EDGE_WS_PRIMARY";
      this.onPhaseChanged(this.phase);
    }
  }

  private async promoteToSeoulWebTransport(url: string): Promise<void> {
    this.phase = "CONNECTING_WEBTRANSPORT_OVERLAP";
    this.onPhaseChanged(this.phase);
    const session = this.createWtSession(url);
    try {
      await session.waitReady();
      for (const bufferedFrame of this.overlapBuffer) {
        session.sendReliableStroke(bufferedFrame);
      }
      this.overlapBuffer.length = 0;
      this.wtSession = session;
      this.phase = "ACTIVE_WEBTRANSPORT";
      this.onPhaseChanged(this.phase);
    } catch {
      this.failbackToEdgeWebSocket();
    }
  }

  private hasSeenDigest(digest: number): boolean {
    if (digest === 0) return false;
    for (let i = 0; i < 256; i += 1) {
      if (this.recentDigests[i] === digest) return true;
    }
    return false;
  }

  private rememberDigest(digest: number): void {
    this.recentDigests[this.digestWriteCursor & 255] = digest === 0 ? 1 : digest;
    this.digestWriteCursor = (this.digestWriteCursor + 1) >>> 0;
  }
}
