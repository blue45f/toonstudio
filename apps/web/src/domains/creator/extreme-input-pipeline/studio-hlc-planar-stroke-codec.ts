/**
 * 64비트 인과율 하이브리드 논리 시계(HLC: 48비트 물리 시각 ms + 16비트 논리 카운터 + 노드 ID)
 * 및 2차 차분 평면형(Planar SoA) ZigZag-LEB128 스트로크 와이어 코덱.
 * - Q12.4(1/16 px) 고정소수점 좌표, 12비트(0..4095) 필압, 무틸트 평면 생략, 균일 필압 단일 스칼라 압축,
 *   dtMs 1차 차분 ZigZag 압축 및 TextEncoder.encodeInto 무할당 커서로 와이어 크기와 직렬화 지연을 극소화한다.
 */

import type {
  HlcTickerLike,
  OrchestratorHlcStamp,
  OrchestratorStrokeEnvelope,
  StrokeWireEncoderLike,
} from "./studio-spsc-worker-input-orchestrator";

export interface DecodedPlanarStrokeEnvelope {
  readonly strokeId: string;
  readonly layerId: string;
  readonly brushId: number;
  readonly rgba: number;
  readonly hlc: OrchestratorHlcStamp;
  readonly hasTilt: boolean;
  readonly pointCount: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly pressure: Float64Array;
  readonly tiltX: Float64Array;
  readonly tiltY: Float64Array;
  readonly dtMs: Float64Array;
}

const WIRE_MAGIC_0 = 0x54; // 'T'
const WIRE_MAGIC_1 = 0x53; // 'S'
const WIRE_VERSION = 0x02;
const FLAG_HAS_TILT = 0x01;
const FLAG_CONST_PRESSURE = 0x02;
const FLAG_DELTA_DT = 0x04;
const MAX_LOGICAL_16 = 0xffff;

const F64_SCRATCH_BUF = new ArrayBuffer(8);
const F64_SCRATCH_VIEW = new DataView(F64_SCRATCH_BUF);
const F64_SCRATCH_BYTES = new Uint8Array(F64_SCRATCH_BUF);

export function compareHlcStamps(a: OrchestratorHlcStamp, b: OrchestratorHlcStamp): number {
  if (a.wallMs !== b.wallMs) return a.wallMs - b.wallMs;
  if (a.logical !== b.logical) return a.logical - b.logical;
  return a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0;
}

export class StudioHybridLogicalClock implements HlcTickerLike {
  public readonly nodeId: string;
  private lastWallMs = 0;
  private logical = 0;

  public constructor(nodeId: string, initialWallMs = 0) {
    if (!nodeId || nodeId.trim().length === 0) throw new Error("HLC nodeId는 비어 있을 수 없습니다.");
    this.nodeId = nodeId.trim();
    this.lastWallMs = Math.max(0, Math.trunc(initialWallMs));
  }

  public tick(physicalWallMs: number): OrchestratorHlcStamp {
    const phys = Math.max(0, Math.trunc(physicalWallMs));
    if (phys > this.lastWallMs) {
      this.lastWallMs = phys;
      this.logical = 0;
    } else if (this.logical < MAX_LOGICAL_16) {
      this.logical += 1;
    } else {
      this.lastWallMs += 1;
      this.logical = 0;
    }
    return { wallMs: this.lastWallMs, logical: this.logical, nodeId: this.nodeId };
  }

  public receiveRemote(remote: OrchestratorHlcStamp, physicalWallMs: number): OrchestratorHlcStamp {
    const phys = Math.max(0, Math.trunc(physicalWallMs));
    const rWall = Math.max(0, Math.trunc(remote.wallMs));
    if (phys > this.lastWallMs && phys > rWall) {
      this.lastWallMs = phys;
      this.logical = 0;
    } else if (rWall > this.lastWallMs) {
      this.lastWallMs = rWall;
      this.logical = Math.min(MAX_LOGICAL_16, (remote.logical | 0) + 1);
    } else if (this.lastWallMs > rWall) {
      this.logical = Math.min(MAX_LOGICAL_16, this.logical + 1);
    } else {
      this.logical = Math.min(MAX_LOGICAL_16, Math.max(this.logical, remote.logical | 0) + 1);
    }
    return { wallMs: this.lastWallMs, logical: this.logical, nodeId: this.nodeId };
  }
}

function zigzagEncode32(value: number): number {
  const v = value | 0;
  return ((v << 1) ^ (v >> 31)) >>> 0;
}

function zigzagDecode32(u: number): number {
  return (u >>> 1) ^ -(u & 1);
}

class Leb128Cursor {
  public buf: Uint8Array;
  public pos = 0;

  public constructor(initialBytes = 65_536) {
    this.buf = new Uint8Array(initialBytes);
  }

  public ensure(extraBytes: number): void {
    if (this.pos + extraBytes <= this.buf.byteLength) return;
    let nextLen = this.buf.byteLength * 2;
    while (nextLen < this.pos + extraBytes) nextLen *= 2;
    const grown = new Uint8Array(nextLen);
    grown.set(this.buf.subarray(0, this.pos));
    this.buf = grown;
  }

  public writeU8(v: number): void {
    this.ensure(1);
    this.buf[this.pos] = v & 0xff;
    this.pos += 1;
  }

  public writeU32Le(v: number): void {
    this.ensure(4);
    const u = v >>> 0;
    this.buf[this.pos] = u & 0xff;
    this.buf[this.pos + 1] = (u >>> 8) & 0xff;
    this.buf[this.pos + 2] = (u >>> 16) & 0xff;
    this.buf[this.pos + 3] = (u >>> 24) & 0xff;
    this.pos += 4;
  }

  public writeF64Le(v: number): void {
    this.ensure(8);
    F64_SCRATCH_VIEW.setFloat64(0, v, true);
    this.buf.set(F64_SCRATCH_BYTES, this.pos);
    this.pos += 8;
  }

  public writeUleb128(value: number): void {
    this.ensure(5);
    let u = value >>> 0;
    while (u >= 0x80) {
      this.buf[this.pos] = (u & 0x7f) | 0x80;
      this.pos += 1;
      u >>>= 7;
    }
    this.buf[this.pos] = u;
    this.pos += 1;
  }

  public writeZigZag(value: number): void {
    this.writeUleb128(zigzagEncode32(value));
  }

  public writeUtf8(str: string, encoder: TextEncoder): void {
    const maxUtf8 = str.length * 3;
    if (maxUtf8 < 128) {
      this.ensure(1 + maxUtf8);
      const lenPos = this.pos;
      this.pos += 1;
      const res = encoder.encodeInto(str, this.buf.subarray(this.pos, this.pos + maxUtf8));
      const written = res.written ?? 0;
      this.buf[lenPos] = written & 0x7f;
      this.pos += written;
      return;
    }
    const bytes = encoder.encode(str);
    this.writeUleb128(bytes.byteLength);
    this.ensure(bytes.byteLength);
    this.buf.set(bytes, this.pos);
    this.pos += bytes.byteLength;
  }
}

export class StudioPlanarZigZagStrokeCodec implements StrokeWireEncoderLike {
  private readonly writer = new Leb128Cursor(65_536);
  private readonly textEncoder = new TextEncoder();
  private readonly textDecoder = new TextDecoder();
  private qPressureScratch = new Int32Array(1024);
  private lastEncodedByteLength = 0;

  public get lastWireByteLength(): number { return this.lastEncodedByteLength; }

  public encodeStroke(envelope: OrchestratorStrokeEnvelope): Uint8Array {
    const pts = envelope.points;
    const n = Math.max(0, pts.count | 0);
    if (n > this.qPressureScratch.length) {
      this.qPressureScratch = new Int32Array(Math.max(n, this.qPressureScratch.length * 2));
    }

    let hasTilt = false;
    let constPressure = n > 0;
    const firstQp = n > 0 ? Math.max(0, Math.min(4095, Math.round((pts.pressure[0] ?? 0) * 4095.0))) : 0;
    for (let i = 0; i < n; i += 1) {
      const qp = Math.max(0, Math.min(4095, Math.round((pts.pressure[i] ?? 0) * 4095.0)));
      this.qPressureScratch[i] = qp;
      if (qp !== firstQp) constPressure = false;
      if (!hasTilt && (Math.round(pts.tiltX[i] ?? 0) !== 0 || Math.round(pts.tiltY[i] ?? 0) !== 0)) {
        hasTilt = true;
      }
    }

    const flags =
      (hasTilt ? FLAG_HAS_TILT : 0) |
      (constPressure ? FLAG_CONST_PRESSURE : 0) |
      (n >= 2 ? FLAG_DELTA_DT : 0);

    const w = this.writer;
    w.pos = 0;
    w.writeU8(WIRE_MAGIC_0);
    w.writeU8(WIRE_MAGIC_1);
    w.writeU8(WIRE_VERSION);
    w.writeU8(flags);
    w.writeF64Le(envelope.hlc.wallMs);
    w.writeUleb128(envelope.hlc.logical & MAX_LOGICAL_16);
    w.writeUtf8(envelope.hlc.nodeId, this.textEncoder);
    w.writeUtf8(envelope.strokeId, this.textEncoder);
    w.writeUtf8(envelope.layerId, this.textEncoder);
    w.writeUleb128(envelope.brushId >>> 0);
    w.writeU32Le(envelope.rgba >>> 0);
    w.writeUleb128(n);

    this.writeSecondOrderIntPlane(w, pts.x, n, 16.0);
    this.writeSecondOrderIntPlane(w, pts.y, n, 16.0);

    if (constPressure) {
      if (n > 0) w.writeUleb128(firstQp);
    } else {
      let prevP = 0;
      for (let i = 0; i < n; i += 1) {
        const qp = this.qPressureScratch[i] ?? 0;
        w.writeZigZag(qp - prevP);
        prevP = qp;
      }
    }

    if ((flags & FLAG_DELTA_DT) !== 0) {
      w.writeUleb128(Math.max(0, Math.round((pts.dtMs[0] ?? 0) * 10.0)));
      let prevCadence = Math.max(0, Math.round((pts.dtMs[1] ?? 0) * 10.0));
      w.writeUleb128(prevCadence);
      for (let i = 2; i < n; i += 1) {
        const qDt = Math.max(0, Math.round((pts.dtMs[i] ?? 0) * 10.0));
        w.writeZigZag(qDt - prevCadence);
        prevCadence = qDt;
      }
    } else {
      for (let i = 0; i < n; i += 1) w.writeUleb128(Math.max(0, Math.round((pts.dtMs[i] ?? 0) * 10.0)));
    }

    if (hasTilt) {
      this.writeFirstOrderTiltPlane(w, pts.tiltX, n);
      this.writeFirstOrderTiltPlane(w, pts.tiltY, n);
    }

    const out = w.buf.slice(0, w.pos);
    this.lastEncodedByteLength = out.byteLength;
    return out;
  }

  public decodeStroke(wire: Uint8Array): DecodedPlanarStrokeEnvelope {
    if (wire.byteLength < 14 || wire[0] !== WIRE_MAGIC_0 || wire[1] !== WIRE_MAGIC_1 || wire[2] !== WIRE_VERSION) {
      throw new Error("유효하지 않은 평면형 스트로크 와이어 헤더입니다.");
    }
    const flags = wire[3] ?? 0;
    const hasTilt = (flags & FLAG_HAS_TILT) !== 0;
    const constPressure = (flags & FLAG_CONST_PRESSURE) !== 0;
    const deltaDt = (flags & FLAG_DELTA_DT) !== 0;
    let pos = 4;

    const readUleb = (): number => {
      let result = 0, shift = 0;
      while (pos < wire.byteLength) {
        const b = wire[pos] ?? 0;
        pos += 1;
        result |= (b & 0x7f) << shift;
        if ((b & 0x80) === 0) return result >>> 0;
        shift += 7;
      }
      throw new Error("트렁케이트된 LEB128 스트림입니다.");
    };
    const readZig = (): number => zigzagDecode32(readUleb());
    const readStr = (): string => {
      const len = readUleb();
      const s = this.textDecoder.decode(wire.subarray(pos, pos + len));
      pos += len;
      return s;
    };

    F64_SCRATCH_BYTES.set(wire.subarray(pos, pos + 8));
    const wallMs = F64_SCRATCH_VIEW.getFloat64(0, true);
    pos += 8;
    const logical = readUleb();
    const nodeId = readStr();
    const strokeId = readStr();
    const layerId = readStr();
    const brushId = readUleb();
    const rgba = ((wire[pos] ?? 0) | ((wire[pos + 1] ?? 0) << 8) | ((wire[pos + 2] ?? 0) << 16) | ((wire[pos + 3] ?? 0) << 24)) >>> 0;
    pos += 4;
    const n = readUleb();

    const x = this.readSecondOrderIntPlane(n, 16.0, readZig);
    const y = this.readSecondOrderIntPlane(n, 16.0, readZig);
    const pressure = new Float64Array(n);
    if (constPressure) {
      if (n > 0) pressure.fill(readUleb() / 4095.0);
    } else {
      let prevP = 0;
      for (let i = 0; i < n; i += 1) { prevP += readZig(); pressure[i] = prevP / 4095.0; }
    }

    const dtMs = new Float64Array(n);
    if (deltaDt && n >= 2) {
      dtMs[0] = readUleb() * 0.1;
      let prevCadence = readUleb();
      dtMs[1] = prevCadence * 0.1;
      for (let i = 2; i < n; i += 1) {
        prevCadence = Math.max(0, prevCadence + readZig());
        dtMs[i] = prevCadence * 0.1;
      }
    } else {
      for (let i = 0; i < n; i += 1) dtMs[i] = readUleb() * 0.1;
    }

    const tiltX = new Float64Array(n), tiltY = new Float64Array(n);
    if (hasTilt) {
      let ptx = 0, pty = 0;
      for (let i = 0; i < n; i += 1) { ptx += readZig(); tiltX[i] = ptx; }
      for (let i = 0; i < n; i += 1) { pty += readZig(); tiltY[i] = pty; }
    }

    return { strokeId, layerId, brushId, rgba, hlc: { wallMs, logical, nodeId }, hasTilt, pointCount: n, x, y, pressure, tiltX, tiltY, dtMs };
  }

  private writeSecondOrderIntPlane(w: Leb128Cursor, src: Float64Array, n: number, scale: number): void {
    let prev = 0, prevDelta = 0;
    for (let i = 0; i < n; i += 1) {
      const q = Math.round((src[i] ?? 0) * scale);
      const d1 = q - prev;
      w.writeZigZag(d1 - prevDelta);
      prev = q; prevDelta = d1;
    }
  }

  private readSecondOrderIntPlane(n: number, scale: number, readZig: () => number): Float64Array {
    const out = new Float64Array(n);
    let prev = 0, prevDelta = 0;
    const inv = 1.0 / scale;
    for (let i = 0; i < n; i += 1) {
      const d1 = prevDelta + readZig();
      const q = prev + d1;
      out[i] = q * inv;
      prev = q; prevDelta = d1;
    }
    return out;
  }

  private writeFirstOrderTiltPlane(w: Leb128Cursor, src: Float64Array, n: number): void {
    let prev = 0;
    for (let i = 0; i < n; i += 1) {
      const q = Math.max(-90, Math.min(90, Math.round(src[i] ?? 0)));
      w.writeZigZag(q - prev);
      prev = q;
    }
  }
}
