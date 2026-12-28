/**
 * 브라우저 표준 WebSocket 기반 무의존성 Engine.IO v4 / Socket.IO v5 클라이언트.
 * Rust 코어 서버(`eio.rs`, `packet.rs`, `transport.rs`)와 동일한 프레이밍을 사용하며,
 * `auth` 값은 핸드셰이크 `40` 외의 URL 쿼리·로그·오류 메시지에 절대 포함하지 않는다.
 */
import type { StudioLiveSocketLike, StudioLiveSocketManagerLike } from "./studio-live-socket-connection-factory";

const WS_CONNECTING = 0;
const WS_OPEN = 1;
const DEFAULT_SOCKET_PATH = "/socket.io";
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

type SocketListener = (...args: unknown[]) => void;
type BinaryChunk = ArrayBuffer | Uint8Array;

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
interface DecodedSioPacket { readonly kind: 0 | 1 | 2 | 3 | 4 | 5 | 6; readonly attachments: number; readonly nsp: string; readonly id: number | null; readonly data: unknown; }
interface PendingBinaryPacket { readonly packet: DecodedSioPacket; readonly expected: number; readonly buffers: ArrayBuffer[]; }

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
  const s = raw.trim();
  if (!s || s === "/") return "/";
  return `${s.startsWith("/") ? s : `/${s}`}${s.endsWith("/") ? "" : "/"}`;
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
  return { wsUrl: `${wsProtocol}//${parsed.host}${wsPath}?EIO=4&transport=websocket`, nsp };
}
const viewToArrayBuffer = (view: ArrayBufferView): ArrayBuffer => {
  const copy = new Uint8Array(view.byteLength);
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return copy.buffer;
};
const isBlobLike = (v: unknown): v is { arrayBuffer(): Promise<ArrayBuffer> } =>
  typeof v === "object" && v !== null && typeof (v as { arrayBuffer?: unknown }).arrayBuffer === "function";
function deconstructBinary(value: unknown, attachments: BinaryChunk[], seen: WeakSet<object>): unknown {
  if (value instanceof ArrayBuffer) return (attachments.push(value), { _placeholder: true, num: attachments.length - 1 });
  if (ArrayBuffer.isView(value)) return (attachments.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)), { _placeholder: true, num: attachments.length - 1 });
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
function reconstructBinary(value: unknown, buffers: readonly ArrayBuffer[]): { ok: true; value: unknown } | { ok: false } {
  if (Array.isArray(value)) {
    const out: unknown[] = new Array(value.length);
    for (let i = 0; i < value.length; i += 1) {
      const r = reconstructBinary(value[i], buffers);
      if (!r.ok) return r;
      out[i] = r.value;
    }
    return { ok: true, value: out };
  }
  if (!isPlainObject(value)) return { ok: true, value };
  if (value._placeholder === true && typeof value.num === "number") {
    return Number.isInteger(value.num) && value.num >= 0 && value.num < buffers.length
      ? { ok: true, value: buffers[value.num] } : { ok: false };
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const r = reconstructBinary(v, buffers);
    if (!r.ok) return r;
    setOwn(out, k, r.value);
  }
  return { ok: true, value: out };
}
function encodeSioPacket(kind: 0 | 1 | 2 | 3, nsp: string, id: number | null, data?: unknown) {
  const attachments: BinaryChunk[] = [];
  const encodedData = data === undefined ? undefined : deconstructBinary(data, attachments, new WeakSet());
  const wireKind = attachments.length > 0 ? (kind === 2 ? 5 : kind === 3 ? 6 : kind) : kind;
  const normalizedNsp = normalizeNamespace(nsp);
  const header = `4${wireKind}${attachments.length > 0 ? `${attachments.length}-` : ""}${normalizedNsp !== "/" ? `${normalizedNsp},` : ""}${id !== null ? String(id) : ""}${encodedData !== undefined ? JSON.stringify(encodedData) : ""}`;
  return { header, attachments };
}
function decodeSioPacket(raw: string): DecodedSioPacket | null {
  if (!raw) return null;
  const kindNum = raw.charCodeAt(0) - 48;
  if (kindNum < 0 || kindNum > 6) return null;
  const kind = kindNum as DecodedSioPacket["kind"];
  let rest = raw.slice(1), attachments = 0, nsp = "/", id: number | null = null;
  if (kind === 5 || kind === 6) {
    const dash = rest.indexOf("-");
    if (dash <= 0 || !/^\d+$/u.test(rest.slice(0, dash))) return null;
    attachments = Number(rest.slice(0, dash));
    if (!Number.isSafeInteger(attachments) || attachments > MAX_BINARY_ATTACHMENTS) return null;
    rest = rest.slice(dash + 1);
  }
  if (rest.startsWith("/")) {
    const comma = rest.indexOf(",");
    nsp = normalizeNamespace(comma === -1 ? rest : rest.slice(0, comma));
    rest = comma === -1 ? "" : rest.slice(comma + 1);
  }
  const idMatch = /^\d+/u.exec(rest);
  if (idMatch) {
    const parsedId = Number(idMatch[0]);
    if (!Number.isSafeInteger(parsedId)) return null;
    id = parsedId;
    rest = rest.slice(idMatch[0].length);
  }
  if (!rest) return { kind, attachments, nsp, id, data: undefined };
  try { return { kind, attachments, nsp, id, data: JSON.parse(rest) }; } catch { return null; }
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
  let ws: NativeWebSocketLike | null = null, pendingBinary: PendingBinaryPacket | null = null;
  let connectTimer: unknown = null, reconnectTimer: unknown = null, heartbeatTimer: unknown = null;
  let sessionGen = 0, reconnectAttempt = 0, nextAckId = 0;
  let pingIntervalMs = DEFAULT_PING_INTERVAL_MS, pingTimeoutMs = DEFAULT_PING_TIMEOUT_MS;
  let manualDisconnect = false, protocolClosed = false, awaitingBlob = false;

  const clearTimer = (handle: unknown) => (handle !== null ? (cancelTimeout(handle), null) : null);
  const trySendRaw = (target: NativeWebSocketLike, data: string | BinaryChunk) => {
    if (target.readyState !== WS_OPEN) return false;
    try { target.send(data); return true; } catch { return false; }
  };
  const sendEncoded = (target: NativeWebSocketLike, packet: { header: string; attachments: BinaryChunk[] }) => {
    if (!trySendRaw(target, packet.header)) return;
    for (const attachment of packet.attachments) if (!trySendRaw(target, attachment)) return;
  };
  const teardown = () => {
    sessionGen += 1;
    socket.connected = false;
    ws = null;
    pendingBinary = null;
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
  const dispatchSio = (target: NativeWebSocketLike, packet: DecodedSioPacket, buffers: readonly ArrayBuffer[]) => {
    const resolved = buffers.length > 0 ? reconstructBinary(packet.data, buffers) : { ok: true as const, value: packet.data };
    if (!resolved.ok) return;
    const payload = resolved.value;
    if (packet.kind === 0) {
      connectTimer = clearTimer(connectTimer);
      reconnectAttempt = 0;
      socket.connected = true;
      socketEvents.emit("connect");
    } else if (packet.kind === 4 || packet.kind === 1) {
      protocolClosed = true;
      teardown();
      detachAndClose(target, 1000, packet.kind === 4 ? "connect error" : "server disconnect");
      if (packet.kind === 4) socketEvents.emit("connect_error", createConnectError(payload, socket.auth));
      else socketEvents.emit("disconnect", "io server disconnect");
    } else if (packet.kind === 2 || packet.kind === 5) {
      if (!Array.isArray(payload) || typeof payload[0] !== "string") return;
      const [eventName, ...eventArgs] = payload;
      if (packet.id !== null) {
        const ackId = packet.id;
        let sent = false;
        eventArgs.push((...ackValues: unknown[]) => {
          if (sent || !socket.connected || ws !== target || target.readyState !== WS_OPEN) return;
          sent = true;
          sendEncoded(target, encodeSioPacket(3, nsp, ackId, ackValues));
        });
      }
      socketEvents.emit(eventName, ...eventArgs);
    } else if (packet.id !== null) {
      const entry = pendingAcks.get(packet.id);
      if (!entry) return;
      pendingAcks.delete(packet.id);
      cancelTimeout(entry.timer);
      entry.callback(...(Array.isArray(payload) ? payload : []));
    }
  };
  const handleText = (target: NativeWebSocketLike, raw: string) => {
    if (!raw) return;
    const tag = raw[0], rest = raw.slice(1);
    if (tag === "0") {
      try {
        const open = JSON.parse(rest) as unknown;
        if (isPlainObject(open)) {
          if (typeof open.pingInterval === "number" && Number.isFinite(open.pingInterval) && open.pingInterval > 0) {
            pingIntervalMs = open.pingInterval > MAX_PING_INTERVAL_MS
              ? MAX_PING_INTERVAL_MS
              : open.pingInterval < MIN_PING_INTERVAL_MS
                ? MIN_PING_INTERVAL_MS
                : Math.trunc(open.pingInterval);
          }
          if (typeof open.pingTimeout === "number" && Number.isFinite(open.pingTimeout) && open.pingTimeout > 0) {
            pingTimeoutMs = open.pingTimeout > MAX_PING_TIMEOUT_MS
              ? MAX_PING_TIMEOUT_MS
              : open.pingTimeout < MIN_PING_TIMEOUT_MS
                ? MIN_PING_TIMEOUT_MS
                : Math.trunc(open.pingTimeout);
          }
        }
      } catch { /* 비정상 OPEN JSON은 기본 하트비트 주기를 유지한다. */ }
      armHeartbeat(target);
      return void sendEncoded(target, encodeSioPacket(0, nsp, null, socket.auth));
    }
    armHeartbeat(target);
    if (tag === "2") return void trySendRaw(target, `3${rest}`);
    if (tag === "1") return failTransport(target, "transport close");
    if (tag !== "4") return;
    pendingBinary = null;
    const packet = decodeSioPacket(rest);
    if (!packet || packet.nsp !== nsp) return;
    if ((packet.kind === 5 || packet.kind === 6) && packet.attachments > 0) {
      pendingBinary = { packet, expected: packet.attachments, buffers: [] };
      return;
    }
    dispatchSio(target, packet, []);
  };
  const handleBinary = (target: NativeWebSocketLike, buffer: ArrayBuffer) => {
    if (!pendingBinary) return;
    pendingBinary.buffers.push(buffer);
    if (pendingBinary.buffers.length < pendingBinary.expected) return;
    const ready = pendingBinary;
    pendingBinary = null;
    dispatchSio(target, ready.packet, ready.buffers);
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
      () => { if (ws === target && gen === sessionGen) { pendingBinary = null; resume(); } },
    );
  };
  const openSocket = () => {
    const gen = ++sessionGen;
    protocolClosed = awaitingBlob = false;
    pendingBinary = null;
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
        if (wasConnected && activeWs.readyState === WS_OPEN) trySendRaw(activeWs, encodeSioPacket(1, nsp, null).header);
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
      const packet = encodeSioPacket(2, nsp, ackId, [event, ...payloadArgs]);
      if (ackId !== null && ackCallback) {
        pendingAcks.set(ackId, { callback: ackCallback, timer: scheduleTimeout(() => pendingAcks.delete(ackId), ackTimeoutMs) });
      }
      sendEncoded(activeWs, packet);
      return socket;
    },
  };
  return socket;
}
