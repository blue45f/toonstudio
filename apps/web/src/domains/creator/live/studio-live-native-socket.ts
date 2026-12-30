/**
 * 브라우저 표준 WebSocket 기반 무의존성 네이티브 `/studio-live` 클라이언트.
 * Rust 코어 서버(`native_wire.rs`, `native_transport.rs`)와 동일한 JSON 텍스트 +
 * 원자적 `TSLV` 바이너리 프레이밍을 사용하며, `auth` 값은 핸드셰이크 `connect` 메시지 외의
 * URL 쿼리·로그·오류 메시지에 절대 포함하지 않는다.
 */
import type { StudioLiveSocketLike, StudioLiveSocketManagerLike } from "./studio-live-socket-connection-factory";

const WS_CONNECTING = 0;
const WS_OPEN = 1;
const DEFAULT_SOCKET_PATH = "/studio-live";
const TSLV_MAGIC = [0x54, 0x53, 0x4c, 0x56] as const; // "TSLV"
const MAX_HEADER_BYTES = 1_048_576; // 1 MiB
const MAX_FRAME_BYTES = 16_777_216; // 16 MiB
const DEFAULT_PING_INTERVAL_MS = 25_000;
const DEFAULT_PING_TIMEOUT_MS = 20_000;
const MIN_PING_INTERVAL_MS = 1_000;
const MAX_PING_INTERVAL_MS = 120_000;
const MIN_PING_TIMEOUT_MS = 500;
const MAX_PING_TIMEOUT_MS = 60_000;
const MAX_TIMER_DELAY_MS = MAX_PING_INTERVAL_MS + MAX_PING_TIMEOUT_MS;
const DEFAULT_ACK_TIMEOUT_MS = 35_000;
const MAX_ERROR_MESSAGE_LENGTH = 500;
const MAX_BINARY_ATTACHMENTS = 256;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: true });

type SocketListener = (...args: unknown[]) => void;

export interface NativeWebSocketMessageEvent { readonly data: unknown; }
export interface NativeWebSocketLike {
  binaryType: string;
  readonly readyState: number;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: NativeWebSocketMessageEvent) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onclose: ((event: unknown) => void) | null;
  send(data: string | ArrayBuffer | Uint8Array): void;
  close(code?: number, reason?: string): void;
}
export type NativeWebSocketConstructor = new (url: string) => NativeWebSocketLike;
export interface StudioLiveNativeSocketOptions {
  readonly path?: string;
  /** 명시하면 endpoint pathname을 base path로 보존하고 이 값을 네임스페이스로 쓴다. */
  readonly namespace?: string;
  readonly auth?: Record<string, unknown>;
  readonly reconnection?: boolean;
  readonly reconnectionAttempts?: number;
  readonly reconnectionDelay?: number;
  readonly reconnectionDelayMax?: number;
  readonly randomizationFactor?: number;
  readonly timeout?: number;
  readonly ackTimeoutMs?: number;
  readonly WebSocketConstructor?: NativeWebSocketConstructor;
  readonly locationOrigin?: string;
  readonly setTimeout?: (handler: () => void, delay: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
  readonly random?: () => number;
}

interface DecodedNativePacket {
  readonly kind: "open" | "connect" | "disconnect" | "connect_error" | "event" | "ack" | "ping" | "pong";
  readonly nsp: string;
  readonly event?: string;
  readonly ack: number | null;
  readonly data: unknown;
  readonly pingIntervalMs?: number;
  readonly pingTimeoutMs?: number;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
}
const setOwn = (t: Record<string, unknown>, k: string, v: unknown) =>
  Object.defineProperty(t, k, { value: v, enumerable: true, writable: true, configurable: true });
function normalizeNamespace(raw: string): string {
  const s = raw.trim().replace(/\/+$/u, "");
  return !s || s === "/" ? "/" : s.startsWith("/") ? s : `/${s}`;
}
function normalizeSocketPath(raw: string): string {
  const s = raw.trim().replace(/\/+$/u, "");
  if (!s) return DEFAULT_SOCKET_PATH;
  return s.startsWith("/") ? s : `/${s}`;
}
function buildWebSocketTarget(
  endpoint: string,
  options: { path: string; namespace?: string; locationOrigin?: string },
): { wsUrl: string; nsp: string } {
  const trimmed = endpoint.trim();
  if (!trimmed) throw new Error("실시간 서버 주소가 비어 있어요.");
  const baseOrigin = options.locationOrigin ?? globalThis.location?.origin;
  if (trimmed.startsWith("/") && !baseOrigin) throw new Error("상대 실시간 경로를 WebSocket 주소로 변환할 origin 정보가 없어요.");
  const parsed = trimmed.startsWith("/") ? new URL(trimmed, baseOrigin) : new URL(trimmed);
  if (parsed.username || parsed.password) throw new Error("실시간 서버 주소에 인증 정보를 포함할 수 없어요.");
  const wsProtocol = parsed.protocol === "https:" || parsed.protocol === "wss:" ? "wss:" : parsed.protocol === "http:" || parsed.protocol === "ws:" ? "ws:" : null;
  if (!wsProtocol) throw new Error("지원하지 않는 실시간 서버 프로토콜이에요.");
  const hasExplicitNsp = options.namespace !== undefined;
  const nsp = normalizeNamespace(hasExplicitNsp ? (options.namespace ?? "/") : parsed.pathname);
  const socketPath = normalizeSocketPath(options.path);
  const wsPath = hasExplicitNsp ? `${parsed.pathname.replace(/\/+$/u, "")}${socketPath}` : socketPath;
  return { wsUrl: `${wsProtocol}//${parsed.host}${wsPath}`, nsp };
}
const viewToArrayBuffer = (view: ArrayBufferView): ArrayBuffer => {
  const copy = new Uint8Array(view.byteLength);
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return copy.buffer;
};
const toUint8 = (chunk: ArrayBuffer | Uint8Array): Uint8Array =>
  chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
const isBlobLike = (v: unknown): v is { arrayBuffer(): Promise<ArrayBuffer> } =>
  typeof v === "object" && v !== null && typeof (v as { arrayBuffer?: unknown }).arrayBuffer === "function";

function deconstructBinary(value: unknown, attachments: Uint8Array[], seen: WeakSet<object>): unknown {
  if (value instanceof ArrayBuffer) {
    attachments.push(new Uint8Array(value));
    return { _bin: attachments.length - 1 };
  }
  if (ArrayBuffer.isView(value)) {
    attachments.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return { _bin: attachments.length - 1 };
  }
  if (!Array.isArray(value) && !isPlainObject(value)) return value;
  if (seen.has(value)) throw new Error("순환 참조가 포함된 실시간 페이로드는 전송할 수 없어요.");
  seen.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => deconstructBinary(item, attachments, seen));
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) setOwn(out, k, deconstructBinary(v, attachments, seen));
    return out;
  } finally {
    seen.delete(value);
  }
}

function validateAndReconstructBinary(
  value: unknown,
  buffers: readonly ArrayBuffer[],
  seen: boolean[],
): { ok: true; value: unknown } | { ok: false } {
  if (Array.isArray(value)) {
    const out: unknown[] = new Array(value.length);
    for (let i = 0; i < value.length; i += 1) {
      const r = validateAndReconstructBinary(value[i], buffers, seen);
      if (!r.ok) return r;
      out[i] = r.value;
    }
    return { ok: true, value: out };
  }
  if (!isPlainObject(value)) return { ok: true, value };
  if (Object.prototype.hasOwnProperty.call(value, "_bin")) {
    const keys = Object.keys(value);
    if (keys.length !== 1 || typeof value._bin !== "number") return { ok: false };
    const idx = value._bin;
    if (!Number.isSafeInteger(idx) || idx < 0 || idx >= buffers.length || seen[idx]) {
      return { ok: false };
    }
    seen[idx] = true;
    return { ok: true, value: buffers[idx] };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const r = validateAndReconstructBinary(v, buffers, seen);
    if (!r.ok) return r;
    setOwn(out, k, r.value);
  }
  return { ok: true, value: out };
}

function reconstructBinary(value: unknown, buffers: readonly ArrayBuffer[]): { ok: true; value: unknown } | { ok: false } {
  const seen = new Array<boolean>(buffers.length).fill(false);
  const res = validateAndReconstructBinary(value, buffers, seen);
  if (!res.ok || seen.some((used) => !used)) return { ok: false };
  return res;
}

function encodeTslvFrame(header: Record<string, unknown>, attachments: readonly Uint8Array[]): Uint8Array {
  if (attachments.length > MAX_BINARY_ATTACHMENTS) {
    throw new Error("바이너리 첨부 개수가 허용 상한을 초과했어요.");
  }
  const headerBytes = textEncoder.encode(JSON.stringify({ ...header, bins: attachments.map((b) => b.byteLength) }));
  if (headerBytes.byteLength < 2 || headerBytes.byteLength > MAX_HEADER_BYTES) {
    throw new Error("실시간 바이너리 헤더 크기가 허용 범위를 벗어났어요.");
  }
  let payloadLen = 0;
  for (const bin of attachments) {
    payloadLen += bin.byteLength;
    if (!Number.isSafeInteger(payloadLen) || payloadLen > MAX_FRAME_BYTES) {
      throw new Error("실시간 바이너리 프레임 크기가 허용 상한을 초과했어요.");
    }
  }
  const total = 8 + headerBytes.byteLength + payloadLen;
  if (!Number.isSafeInteger(total) || total > MAX_FRAME_BYTES) {
    throw new Error("실시간 바이너리 프레임 크기가 허용 상한을 초과했어요.");
  }
  const frame = new Uint8Array(total);
  frame.set(TSLV_MAGIC, 0);
  new DataView(frame.buffer).setUint32(4, headerBytes.byteLength, false);
  frame.set(headerBytes, 8);
  let cursor = 8 + headerBytes.byteLength;
  for (const bin of attachments) {
    frame.set(bin, cursor);
    cursor += bin.byteLength;
  }
  return frame;
}

function encodeNativePacket(
  kind: "connect" | "disconnect" | "event" | "ack",
  nsp: string,
  options: { event?: string; ack?: number | null; data?: unknown } = {},
): string | Uint8Array {
  const normalizedNsp = normalizeNamespace(nsp);
  const attachments: Uint8Array[] = [];
  const encodedData = options.data === undefined ? undefined : deconstructBinary(options.data, attachments, new WeakSet());
  const header: Record<string, unknown> = { t: kind, nsp: normalizedNsp };
  if (kind === "event" && options.event) header.e = options.event;
  if ((kind === "event" || kind === "ack") && options.ack !== null && options.ack !== undefined) {
    header.ack = options.ack;
  }
  if (encodedData !== undefined) header.d = encodedData;
  if (attachments.length > 0 && (kind === "event" || kind === "ack")) {
    return encodeTslvFrame(header, attachments);
  }
  return JSON.stringify(header);
}

function parseHeaderObject(raw: unknown, requireBinary: boolean): { packet: DecodedNativePacket; bins: number[] } | null {
  if (!isPlainObject(raw) || typeof raw.t !== "string") return null;
  const kind = raw.t;
  const nsp = normalizeNamespace(typeof raw.nsp === "string" ? raw.nsp : "/");
  if (kind === "ping" || kind === "pong") {
    return requireBinary ? null : { packet: { kind, nsp, ack: null, data: undefined }, bins: [] };
  }
  if (kind === "open") {
    if (requireBinary) return null;
    return {
      packet: {
        kind: "open",
        nsp,
        ack: null,
        data: raw,
        pingIntervalMs: typeof raw.pingIntervalMs === "number" ? raw.pingIntervalMs : undefined,
        pingTimeoutMs: typeof raw.pingTimeoutMs === "number" ? raw.pingTimeoutMs : undefined,
      },
      bins: [],
    };
  }
  if (kind === "connect" || kind === "disconnect" || kind === "connect_error") {
    if (requireBinary) return null;
    return { packet: { kind, nsp, ack: null, data: raw.d }, bins: [] };
  }
  if (kind !== "event" && kind !== "ack") return null;
  const bins: number[] = [];
  if (requireBinary) {
    if (!Array.isArray(raw.bins) || raw.bins.length > MAX_BINARY_ATTACHMENTS) return null;
    for (const item of raw.bins) {
      if (typeof item !== "number" || !Number.isSafeInteger(item) || item < 0) return null;
      bins.push(item);
    }
  }
  let ack: number | null = null;
  if (raw.ack !== undefined && raw.ack !== null) {
    if (typeof raw.ack !== "number" || !Number.isSafeInteger(raw.ack) || raw.ack < 0) return null;
    ack = raw.ack;
  }
  if (kind === "ack" && ack === null) return null;
  if (kind === "event" && (typeof raw.e !== "string" || !raw.e)) return null;
  return {
    packet: {
      kind,
      nsp,
      event: kind === "event" ? (raw.e as string) : undefined,
      ack,
      data: raw.d,
    },
    bins,
  };
}

function decodeNativeText(raw: string): DecodedNativePacket | null {
  if (!raw || raw.length > MAX_HEADER_BYTES) return null;
  try {
    return parseHeaderObject(JSON.parse(raw), false)?.packet ?? null;
  } catch {
    return null;
  }
}

function decodeTslvBinary(buffer: ArrayBuffer): { packet: DecodedNativePacket; buffers: ArrayBuffer[] } | null {
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength < 8 || bytes.byteLength > MAX_FRAME_BYTES) return null;
  for (let i = 0; i < 4; i += 1) {
    if (bytes[i] !== TSLV_MAGIC[i]) return null;
  }
  const headerLen = new DataView(buffer).getUint32(4, false);
  if (headerLen < 2 || headerLen > MAX_HEADER_BYTES) return null;
  const payloadStart = 8 + headerLen;
  if (payloadStart > bytes.byteLength) return null;
  let parsedHeader: unknown;
  try {
    parsedHeader = JSON.parse(textDecoder.decode(bytes.subarray(8, payloadStart)));
  } catch {
    return null;
  }
  const decoded = parseHeaderObject(parsedHeader, true);
  if (!decoded) return null;
  let total = 0;
  for (const len of decoded.bins) {
    total += len;
    if (!Number.isSafeInteger(total)) return null;
  }
  if (total !== bytes.byteLength - payloadStart) return null;
  const buffers: ArrayBuffer[] = [];
  let cursor = payloadStart;
  for (const len of decoded.bins) {
    buffers.push(buffer.slice(cursor, cursor + len));
    cursor += len;
  }
  const resolved = reconstructBinary(decoded.packet.data, buffers);
  if (!resolved.ok) return null;
  return { packet: { ...decoded.packet, data: resolved.value }, buffers };
}

function sanitizeErrorMessage(message: string, auth: Record<string, unknown>): string {
  let clean = message;
  for (const [k, v] of Object.entries(auth)) {
    if (typeof v === "string" && v && (k === "sessionToken" || v.length >= 4)) clean = clean.split(v).join("[redacted]");
  }
  return clean.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}
function createConnectError(rawData: unknown, auth: Record<string, unknown>): Error & { data?: unknown } {
  const msg = typeof rawData === "string" && rawData.trim() ? rawData
    : isPlainObject(rawData) && typeof rawData.message === "string" && rawData.message.trim() ? rawData.message
      : "실시간 서버 연결이 거부됐어요.";
  const error = new Error(sanitizeErrorMessage(msg, auth)) as Error & { data?: unknown };
  if (isPlainObject(rawData) && Object.hasOwn(rawData, "data") && rawData.data !== undefined) error.data = rawData.data;
  return error;
}
function createEmitter() {
  const map = new Map<string, Set<SocketListener>>();
  return {
    on: (ev: string, fn: SocketListener) => { const s = map.get(ev) ?? new Set<SocketListener>(); s.add(fn); map.set(ev, s); },
    off: (ev: string, fn: SocketListener) => { const s = map.get(ev); if (s) { s.delete(fn); if (!s.size) map.delete(ev); } },
    emit: (ev: string, ...args: unknown[]) => { const s = map.get(ev); if (s) for (const fn of [...s]) fn(...args); },
  };
}

export function createNativeStudioLiveSocket(endpoint: string, options: StudioLiveNativeSocketOptions = {}): StudioLiveSocketLike {
  const {
    path = DEFAULT_SOCKET_PATH, namespace, locationOrigin, auth,
    reconnection = true, reconnectionAttempts = 8, reconnectionDelay = 1_000,
    reconnectionDelayMax = 8_000, randomizationFactor = 0.25,
    timeout: timeoutMs = 15_000, ackTimeoutMs = DEFAULT_ACK_TIMEOUT_MS,
    WebSocketConstructor, random = Math.random,
    setTimeout: scheduleTimeout = (h: () => void, d: number) => {
      if (!Number.isFinite(d) || d <= 0) return globalThis.setTimeout(h, 0);
      if (d > MAX_TIMER_DELAY_MS) return globalThis.setTimeout(h, MAX_TIMER_DELAY_MS);
      return globalThis.setTimeout(h, Math.trunc(d));
    },
    clearTimeout: cancelTimeout = (h: unknown) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
  } = options;
  const { wsUrl, nsp } = buildWebSocketTarget(endpoint, { path, namespace, locationOrigin });
  const wsCtor = (WebSocketConstructor ?? globalThis.WebSocket) as NativeWebSocketConstructor | undefined;
  if (typeof wsCtor !== "function") throw new Error("이 환경에서는 WebSocket을 사용할 수 없어요.");
  const socketEvents = createEmitter(), managerEvents = createEmitter();
  const pendingAcks = new Map<number, { callback: SocketListener; timer: unknown }>();
  const deferredFrames: Array<{ kind: "text" | "binary"; data: unknown }> = [];
  let ws: NativeWebSocketLike | null = null;
  let connectTimer: unknown = null, reconnectTimer: unknown = null, heartbeatTimer: unknown = null;
  let sessionGen = 0, reconnectAttempt = 0, nextAckId = 0;
  let pingIntervalMs = DEFAULT_PING_INTERVAL_MS, pingTimeoutMs = DEFAULT_PING_TIMEOUT_MS;
  let manualDisconnect = false, protocolClosed = false, awaitingBlob = false;

  const clearTimer = (handle: unknown) => (handle !== null ? (cancelTimeout(handle), null) : null);
  const trySendRaw = (target: NativeWebSocketLike, data: string | Uint8Array) => {
    if (target.readyState !== WS_OPEN) return false;
    try { target.send(data); return true; } catch { return false; }
  };
  const teardown = () => {
    sessionGen += 1;
    socket.connected = false;
    ws = null;
    awaitingBlob = false;
    deferredFrames.length = 0;
    connectTimer = clearTimer(connectTimer);
    heartbeatTimer = clearTimer(heartbeatTimer);
    for (const entry of pendingAcks.values()) cancelTimeout(entry.timer);
    pendingAcks.clear();
  };
  const detachAndClose = (target: NativeWebSocketLike, code: number, reason: string) => {
    target.onopen = target.onmessage = target.onerror = target.onclose = null;
    if (target.readyState === WS_CONNECTING || target.readyState === WS_OPEN) {
      try { target.close(code, reason); } catch { return; }
    }
  };
  const scheduleReconnect = () => {
    if (manualDisconnect || !reconnection || reconnectTimer !== null) return;
    if (reconnectAttempt >= reconnectionAttempts) return void managerEvents.emit("reconnect_failed");
    const base = Math.min(reconnectionDelayMax, reconnectionDelay * 2 ** reconnectAttempt);
    const delay = Math.max(0, Math.min(reconnectionDelayMax, Math.round(base * (1 + randomizationFactor * (random() * 2 - 1)))));
    reconnectAttempt += 1;
    reconnectTimer = scheduleTimeout(() => {
      reconnectTimer = null;
      if (!manualDisconnect && !socket.connected) openSocket();
    }, delay);
  };
  const failTransport = (target: NativeWebSocketLike, reason: "transport close" | "ping timeout") => {
    const wasConnected = socket.connected;
    teardown();
    detachAndClose(target, reason === "ping timeout" ? 4000 : 1000, reason);
    socketEvents.emit(wasConnected ? "disconnect" : "connect_error", wasConnected ? reason : new Error("websocket error"));
    scheduleReconnect();
  };
  const armHeartbeat = (target: NativeWebSocketLike) => {
    heartbeatTimer = clearTimer(heartbeatTimer);
    const delay = Math.min(MAX_TIMER_DELAY_MS, Math.max(MIN_PING_INTERVAL_MS + MIN_PING_TIMEOUT_MS, Math.trunc(pingIntervalMs + pingTimeoutMs)));
    heartbeatTimer = scheduleTimeout(() => { if (ws === target) failTransport(target, "ping timeout"); }, delay);
  };
  const clamp = (value: number, min: number, max: number) =>
    value > max ? max : value < min ? min : Math.trunc(value);

  const dispatchPacket = (target: NativeWebSocketLike, packet: DecodedNativePacket) => {
    if (packet.kind === "open") {
      if (packet.pingIntervalMs !== undefined && Number.isFinite(packet.pingIntervalMs) && packet.pingIntervalMs > 0) {
        pingIntervalMs = clamp(packet.pingIntervalMs, MIN_PING_INTERVAL_MS, MAX_PING_INTERVAL_MS);
      }
      if (packet.pingTimeoutMs !== undefined && Number.isFinite(packet.pingTimeoutMs) && packet.pingTimeoutMs > 0) {
        pingTimeoutMs = clamp(packet.pingTimeoutMs, MIN_PING_TIMEOUT_MS, MAX_PING_TIMEOUT_MS);
      }
      armHeartbeat(target);
      trySendRaw(target, encodeNativePacket("connect", nsp, { data: socket.auth }));
      return;
    }
    armHeartbeat(target);
    if (packet.kind === "ping") return void trySendRaw(target, JSON.stringify({ t: "pong" }));
    if (packet.kind === "pong") return;
    if (packet.nsp !== nsp) return;

    const payload = packet.data;

    if (packet.kind === "connect") {
      connectTimer = clearTimer(connectTimer);
      reconnectAttempt = 0;
      socket.connected = true;
      socketEvents.emit("connect");
    } else if (packet.kind === "connect_error" || packet.kind === "disconnect") {
      protocolClosed = true;
      teardown();
      detachAndClose(target, 1000, packet.kind === "connect_error" ? "connect error" : "server disconnect");
      if (packet.kind === "connect_error") socketEvents.emit("connect_error", createConnectError(payload, socket.auth));
      else socketEvents.emit("disconnect", "io server disconnect");
    } else if (packet.kind === "event" && packet.event) {
      const eventArgs = Array.isArray(payload) ? [...payload] : payload === undefined ? [] : [payload];
      if (packet.ack !== null) {
        const ackId = packet.ack;
        let sent = false;
        eventArgs.push((...ackValues: unknown[]) => {
          if (sent || !socket.connected || ws !== target || target.readyState !== WS_OPEN) return;
          sent = true;
          try {
            trySendRaw(target, encodeNativePacket("ack", nsp, { ack: ackId, data: ackValues }));
          } catch {
            // 직렬화할 수 없는 ACK 페이로드는 소켓을 유지한 채 전송만 건너뛴다.
          }
        });
      }
      socketEvents.emit(packet.event, ...eventArgs);
    } else if (packet.kind === "ack" && packet.ack !== null) {
      const entry = pendingAcks.get(packet.ack);
      if (!entry) return;
      pendingAcks.delete(packet.ack);
      cancelTimeout(entry.timer);
      entry.callback(...(Array.isArray(payload) ? payload : []));
    }
  };

  const handleText = (target: NativeWebSocketLike, raw: string) => {
    const packet = decodeNativeText(raw);
    if (!packet) return;
    dispatchPacket(target, packet);
  };
  const handleBinary = (target: NativeWebSocketLike, buffer: ArrayBuffer) => {
    const decoded = decodeTslvBinary(buffer);
    if (!decoded) return;
    dispatchPacket(target, decoded.packet);
  };
  const processFrame = (gen: number, target: NativeWebSocketLike, kind: "text" | "binary", data: unknown) => {
    if (kind === "text" && typeof data === "string") return handleText(target, data);
    if (data instanceof ArrayBuffer) return handleBinary(target, data);
    if (ArrayBuffer.isView(data)) return handleBinary(target, viewToArrayBuffer(data));
    if (!isBlobLike(data)) return;
    awaitingBlob = true;
    const resume = () => {
      if (ws !== target || gen !== sessionGen) return;
      awaitingBlob = false;
      while (!awaitingBlob && deferredFrames.length > 0 && ws === target && gen === sessionGen) {
        const next = deferredFrames.shift();
        if (next) processFrame(gen, target, next.kind, next.data);
      }
    };
    void data.arrayBuffer().then(
      (buf) => { if (ws === target && gen === sessionGen) { handleBinary(target, buf); resume(); } },
      () => { if (ws === target && gen === sessionGen) resume(); },
    );
  };
  const openSocket = () => {
    const gen = ++sessionGen;
    protocolClosed = awaitingBlob = false;
    deferredFrames.length = 0;
    connectTimer = clearTimer(connectTimer);
    heartbeatTimer = clearTimer(heartbeatTimer);
    let target: NativeWebSocketLike;
    try {
      target = new wsCtor(wsUrl);
      target.binaryType = "arraybuffer";
    } catch (error) {
      socketEvents.emit("connect_error", new Error(sanitizeErrorMessage(error instanceof Error ? error.message : "websocket error", socket.auth)));
      return scheduleReconnect();
    }
    ws = target;
    connectTimer = scheduleTimeout(() => {
      if (ws !== target || socket.connected) return;
      teardown();
      detachAndClose(target, 4000, "connect timeout");
      socketEvents.emit("connect_error", new Error("timeout"));
      scheduleReconnect();
    }, timeoutMs);
    target.onmessage = (event) => {
      if (ws !== target || gen !== sessionGen) return;
      const kind = typeof event.data === "string" ? "text" : "binary";
      if (awaitingBlob) deferredFrames.push({ kind, data: event.data });
      else processFrame(gen, target, kind, event.data);
    };
    target.onerror = () => { /* 브라우저는 onerror 직후 onclose를 호출하므로 이중 처리를 피한다. */ };
    target.onclose = () => {
      if (ws !== target || gen !== sessionGen) return;
      const wasConnected = socket.connected;
      const skip = manualDisconnect || protocolClosed;
      teardown();
      if (skip) return;
      socketEvents.emit(wasConnected ? "disconnect" : "connect_error", wasConnected ? "transport close" : new Error("websocket error"));
      scheduleReconnect();
    };
  };

  const io: StudioLiveSocketManagerLike = {
    on: (event, listener) => (managerEvents.on(event, listener), io),
    off: (event, listener) => (managerEvents.off(event, listener), io),
  };
  const socket: StudioLiveSocketLike = {
    connected: false,
    auth: auth ? { ...auth } : {},
    io,
    on: (event, listener) => (socketEvents.on(event, listener), socket),
    off: (event, listener) => (socketEvents.off(event, listener), socket),
    connect() {
      manualDisconnect = false;
      if (socket.connected || (ws && (ws.readyState === WS_CONNECTING || ws.readyState === WS_OPEN))) return socket;
      reconnectTimer = clearTimer(reconnectTimer);
      reconnectAttempt = 0;
      openSocket();
      return socket;
    },
    disconnect() {
      manualDisconnect = true;
      reconnectAttempt = 0;
      reconnectTimer = clearTimer(reconnectTimer);
      const wasConnected = socket.connected, activeWs = ws;
      teardown();
      if (activeWs) {
        if (wasConnected && activeWs.readyState === WS_OPEN) trySendRaw(activeWs, encodeNativePacket("disconnect", nsp));
        detachAndClose(activeWs, 1000, "client disconnect");
      }
      if (wasConnected) socketEvents.emit("disconnect", "io client disconnect");
      return socket;
    },
    emit(event, ...args) {
      const activeWs = ws;
      if (!socket.connected || !activeWs || activeWs.readyState !== WS_OPEN) return socket;
      const payloadArgs = [...args];
      const ackCallback = typeof payloadArgs.at(-1) === "function" ? (payloadArgs.pop() as SocketListener) : undefined;
      const ackId = ackCallback ? nextAckId++ : null;
      const encoded = encodeNativePacket("event", nsp, { event, ack: ackId, data: payloadArgs });
      if (ackId !== null && ackCallback) {
        pendingAcks.set(ackId, { callback: ackCallback, timer: scheduleTimeout(() => pendingAcks.delete(ackId), ackTimeoutMs) });
      }
      trySendRaw(activeWs, typeof encoded === "string" ? encoded : toUint8(encoded));
      return socket;
    },
  };
  return socket;
}
