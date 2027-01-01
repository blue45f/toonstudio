import type { Page, WebSocketRoute } from "playwright";

/** 소유한 임시 API의 실제 연결만 끊는다. 인증 응답이나 ACK 프레임을 합성하지 않는다. */
export async function installStudioFilterConnectionFault(page: Page, origin: string) {
  const target = new URL(origin);
  if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || !target.port
    || target.pathname !== "/" || target.search || target.hash || target.username || target.password) {
    throw new Error("필터 연결 장애는 명시적인 loopback QA origin에서만 주입할 수 있습니다.");
  }
  const matches = (url: URL) => url.host === target.host
    && ["http:", "ws:"].includes(url.protocol)
    && ["/socket.io", "/studio-live", "/studio-live-collab"].some((path) =>
      url.pathname === path || url.pathname.startsWith(path + "/"));
  let disconnected = false;
  let connectedSockets = 0;
  let blockedSockets = 0;
  let blockedPollingRequests = 0;
  const connections: { client: WebSocketRoute; server: WebSocketRoute }[] = [];
  await page.route(matches, async (route) => {
    if (disconnected) {
      blockedPollingRequests += 1;
      await route.abort("connectionreset");
    } else await route.continue();
  });
  await page.routeWebSocket(matches, async (client) => {
    if (disconnected) {
      blockedSockets += 1;
      await client.close({ code: 1012, reason: "명시적 QA 연결 장애" });
      return;
    }
    // 정상 구간은 원래 API와 양방향 전달을 그대로 유지한다.
    connections.push({ client, server: client.connectToServer() });
    connectedSockets += 1;
  });
  return {
    async disconnect() {
      if (connections.length === 0) throw new Error("실제 QA WebSocket 연결이 확인되지 않았습니다.");
      disconnected = true;
      for (const { client, server } of connections.splice(0)) {
        await client.close({ code: 1012, reason: "명시적 QA 연결 장애" });
        await server.close({ code: 1012, reason: "명시적 QA 연결 장애" });
      }
    },
    reconnect() {
      if (!disconnected) throw new Error("주입한 연결 단절이 없습니다.");
      // 클라이언트의 정상 재연결 경로를 다시 열 뿐 인증 응답이나 ACK를 만들지 않는다.
      disconnected = false;
    },
    evidence: () => ({ disconnected, connectedSockets, blockedSockets, blockedPollingRequests }),
    isExpectedConsoleFailure(message: string) {
      return disconnected && (message.match(/(?:https?|wss?):\/\/[^\s'"<>]+/gu) ?? [])
        .some((url) => { try { return matches(new URL(url)); } catch { return false; } })
        && /WebSocket|ERR_CONNECTION_RESET|ERR_FAILED/u.test(message);
    },
  };
}

const NATIVE_STAGE_HEADER_BYTES = 64 * 1024;
const NATIVE_STAGE_MAX_SOCKETS = 64;
const NATIVE_STAGE_MAX_PENDING_ACKS = 64;
const NATIVE_STAGE_MAX_COUNT = 1_000_000;

type NativeStage = "join" | "wireSelect" | "sync" | "update";
const nativeStageEvents = new Map<string, NativeStage>([
  ["studio:join", "join"],
  ["studio:crdt:wire:select", "wireSelect"],
  ["studio:crdt:sync", "sync"],
  ["studio:crdt:binary:sync", "sync"],
  ["studio:crdt:update", "update"],
  ["studio:crdt:binary:update", "update"],
]);

function nativeStageCounts() {
  return { sent: 0, received: 0, ackOk: 0, ackError: 0, ackDenied: 0, ackMalformed: 0 };
}

function isNativeStageRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Decode only bounded protocol metadata. Never retain or report frame/header contents. */
function readNativeStageHeader(payload: string | Buffer): Record<string, unknown> | null {
  let text: string;
  if (typeof payload === "string") {
    if (payload.length > NATIVE_STAGE_HEADER_BYTES || Buffer.byteLength(payload) > NATIVE_STAGE_HEADER_BYTES) return null;
    text = payload;
  } else {
    if (!Buffer.isBuffer(payload) || payload.length < 8 || payload.toString("ascii", 0, 4) !== "TSLV") return null;
    const length = payload.readUInt32BE(4);
    if (length < 2 || length > NATIVE_STAGE_HEADER_BYTES || length > payload.length - 8) return null;
    text = payload.toString("utf8", 8, 8 + length);
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return isNativeStageRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Passive, QA-only evidence of actual wire stages. Does not send, intercept, log or modify frames. */
export function observeStudioFilterNativeStages(page: Page, origin: string) {
  const target = new URL(origin);
  if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || !target.port
    || target.pathname !== "/" || target.search || target.hash || target.username || target.password) {
    throw new Error("필터 실시간 관찰은 명시적인 loopback QA origin에서만 가능합니다.");
  }
  const counts = {
    observedSockets: 0, unobservedSockets: 0, socketErrors: 0, closedSockets: 0,
    observedFrames: 0, ignoredFrames: 0, unmatchedAcks: 0, untrackedAcks: 0,
    serverOpen: 0, clientConnect: 0, serverConnect: 0, serverConnectError: 0,
    joinAckHasEnvelope: 0, joinAckMissingEnvelope: 0,
    stages: { join: nativeStageCounts(), wireSelect: nativeStageCounts(), sync: nativeStageCounts(), update: nativeStageCounts() },
  };
  const increment = <T, K extends keyof T>(object: T, key: K) => {
    const value = object[key];
    if (typeof value === "number" && value < NATIVE_STAGE_MAX_COUNT) {
      // Every caller names a statically defined numeric counter, never a packet field.
      object[key] = (value + 1) as T[K];
    }
  };
  page.on("websocket", (socket) => {
    let url: URL;
    try { url = new URL(socket.url()); } catch { return; }
    if (url.protocol !== "ws:" || url.host !== target.host || url.username || url.password || url.search || url.hash
      || !["/studio-live", "/studio-live-collab"].some((path) => url.pathname === path || url.pathname.startsWith(path + "/"))) return;
    if (counts.observedSockets >= NATIVE_STAGE_MAX_SOCKETS) {
      increment(counts, "unobservedSockets");
      return;
    }
    increment(counts, "observedSockets");
    // Ephemeral numeric ACK correlation per observed socket; no identifiers enter evidence.
    const pending = new Map<number, NativeStage>();
    const observe = (direction: "sent" | "received", payload: string | Buffer) => {
      increment(counts, "observedFrames");
      const packet = readNativeStageHeader(payload);
      if (!packet) { increment(counts, "ignoredFrames"); return; }
      if (packet.t === "open" && direction === "received") { increment(counts, "serverOpen"); return; }
      if (packet.t === "connect") {
        increment(counts, direction === "sent" ? "clientConnect" : "serverConnect");
        return;
      }
      if (packet.t === "connect_error" && direction === "received") { increment(counts, "serverConnectError"); return; }
      const ack = typeof packet.ack === "number" && Number.isSafeInteger(packet.ack) && packet.ack >= 0 ? packet.ack : null;
      if (packet.t === "event" && typeof packet.e === "string") {
        const stage = nativeStageEvents.get(packet.e);
        if (!stage) return;
        increment(counts.stages[stage], direction);
        if (direction === "sent" && ack !== null) {
          if (pending.size >= NATIVE_STAGE_MAX_PENDING_ACKS && !pending.has(ack)) {
            increment(counts, "untrackedAcks");
            return;
          }
          pending.set(ack, stage);
        }
      } else if (packet.t === "ack" && direction === "received") {
        const stage = ack === null ? undefined : pending.get(ack);
        if (!stage || ack === null) { increment(counts, "unmatchedAcks"); return; }
        pending.delete(ack);
        const response = Array.isArray(packet.d) ? packet.d[0] : null;
        if (!isNativeStageRecord(response) || typeof response.ok !== "boolean") {
          increment(counts.stages[stage], "ackMalformed");
          return;
        }
        increment(counts.stages[stage], response.ok ? "ackOk" : "ackError");
        if (!response.ok && typeof response.code === "string"
          && ["forbidden", "unauthenticated", "access_revoked", "reader_upgrade_required"].includes(response.code)) {
          increment(counts.stages[stage], "ackDenied");
        }
        if (stage === "join" && response.ok) {
          const hasEnvelope = isNativeStageRecord(response.data) && isNativeStageRecord(response.data.self)
            && Array.isArray(response.data.participants) && Array.isArray(response.data.locks);
          // Shape evidence only, never substitutes for application's strict parser or synced state.
          increment(counts, hasEnvelope ? "joinAckHasEnvelope" : "joinAckMissingEnvelope");
        }
      }
    };
    socket.on("framesent", ({ payload }) => observe("sent", payload));
    socket.on("framereceived", ({ payload }) => observe("received", payload));
    socket.on("socketerror", () => increment(counts, "socketErrors"));
    socket.on("close", () => { pending.clear(); increment(counts, "closedSockets"); });
  });
  return { evidence: () => structuredClone(counts) };
}

/** Runtime evidence fields shared by successful and failed filter verification reports. */
export interface StudioFilterRuntimeEvidence {
  connectionFault: ReturnType<Awaited<ReturnType<typeof installStudioFilterConnectionFault>>["evidence"]> | null;
  nativeStages: ReturnType<ReturnType<typeof observeStudioFilterNativeStages>["evidence"]> | null;
  canonicalUnchangedChecks: number;
}
