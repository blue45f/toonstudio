import { EventEmitter } from "node:events";

import { describe, expect, it, vi } from "vitest";

import { createLocalApiProxyConfig } from "../../apps/web/config/vite-local-api-proxy";

import { installStudioFilterConnectionFault, observeStudioFilterNativeStages } from "./studio-filter-connection-fault";

import type { Page, Route, WebSocket, WebSocketRoute } from "playwright";


function harness() {
  const route = vi.fn(async (_match: (url: URL) => boolean, _handle: (route: Route) => Promise<void>) => {});
  const routeWebSocket = vi.fn(async (_match: (url: URL) => boolean, _handle: (socket: WebSocketRoute) => Promise<void>) => {});
  return { page: { route, routeWebSocket } as unknown as Page, route, routeWebSocket };
}

const origin = "http://127.0.0.1:5181";

describe("필터 연결 단절 검증의 권한과 실제 전달", () => {
  it.each(["https://www.toonstudio.cloud", "http://example.test:5181", "http://localhost:5181",
    "http://127.0.0.1", `${origin}/path`, `${origin}/?query=1`, `${origin}/#hash`,
    "http://fixture-user@127.0.0.1:5181"])("소유한 loopback origin이 아닌 %s에는 장애를 주입하지 않는다", async (url) => {
    const f = harness();
    await expect(installStudioFilterConnectionFault(f.page, url)).rejects.toThrow("loopback");
    expect(f.route).not.toHaveBeenCalled();
    expect(f.routeWebSocket).not.toHaveBeenCalled();
  });

  it("비밀번호만 있는 userinfo 문법도 거부한다", async () => {
    const f = harness();
    const url = new URL(origin);
    // 실제 자격증명이 아닌 URL 문법 경계 전용 값이다.
    url.password = "fixture-only";
    await expect(installStudioFilterConnectionFault(f.page, url.href)).rejects.toThrow("loopback");
    expect(f.route).not.toHaveBeenCalled();
    expect(f.routeWebSocket).not.toHaveBeenCalled();
  });

  it("같은 origin의 실제 native와 Socket.IO 경로에만 적용하고 HTTP 데이터 API는 보존한다", async () => {
    const f = harness();
    await installStudioFilterConnectionFault(f.page, origin);
    const [matches] = f.route.mock.calls[0]!;
    expect(matches(new URL(`${origin}/socket.io/?EIO=4&transport=polling`))).toBe(true);
    expect(matches(new URL("ws://127.0.0.1:5181/socket.io/?transport=websocket"))).toBe(true);
    for (const path of ["/studio-live", "/studio-live-collab"]) {
      expect(matches(new URL("ws://127.0.0.1:5181" + path))).toBe(true);
      expect(matches(new URL(origin + path + "/socket"))).toBe(true);
      expect(matches(new URL(origin + path + "-other"))).toBe(false);
      expect(matches(new URL("ws://127.0.0.1:4355" + path))).toBe(false);
    }
    for (const url of [`${origin}/api/creator/works`, `${origin}/socket.io-other`,
      "http://127.0.0.1:4355/socket.io/", "https://127.0.0.1:5181/socket.io/", "wss://other.test/socket.io/"]) {
      expect(matches(new URL(url)), url).toBe(false);
    }
  });

  it("기존 API와 Socket.IO 목적지는 유지하고 native proxy만 실제 Rust 서비스에 연결한다", () => {
    const nest = "http://127.0.0.1:4355", native = "http://127.0.0.1:4356";
    const defaults = createLocalApiProxyConfig(nest);
    expect(defaults["/studio-live"]?.target).toBe(nest);
    const isolated = createLocalApiProxyConfig(nest, native);
    expect(isolated["/api"]?.target).toBe(nest);
    expect(isolated["/socket.io"]?.target).toBe(nest);
    expect(isolated["/studio-live"]?.target).toBe(native);
    expect(isolated["/studio-live"]?.ws).toBe(true);
    expect(isolated["/studio-live"]?.changeOrigin).toBe(false);
  });

  it("서버 연결 전에는 단절 검증을 성공으로 처리하지 않는다", async () => {
    const f = harness();
    const fault = await installStudioFilterConnectionFault(f.page, origin);
    await expect(fault.disconnect()).rejects.toThrow("실제 QA WebSocket");
    expect(fault.evidence().disconnected).toBe(false);
  });

  it("정상 통신은 실제 서버에 전달하고 명시적 단절 후 재연결만 차단한다", async () => {
    const f = harness();
    const fault = await installStudioFilterConnectionFault(f.page, origin);
    const [, handlePolling] = f.route.mock.calls[0]!;
    const [, handleSocket] = f.routeWebSocket.mock.calls[0]!;
    const next = vi.fn(async () => {});
    const abort = vi.fn(async () => {});
    const request = { continue: next, abort } as unknown as Route;
    const serverClose = vi.fn(async () => {});
    const server = { close: serverClose } as unknown as WebSocketRoute;
    const clientClose = vi.fn(async () => {});
    const connect = vi.fn(() => server);
    const onMessage = vi.fn();
    const send = vi.fn();
    const client = { connectToServer: connect, close: clientClose, onMessage, send } as unknown as WebSocketRoute;
    await handlePolling(request);
    await handleSocket(client);
    expect(next).toHaveBeenCalledOnce();
    expect(connect).toHaveBeenCalledOnce();
    expect(abort).not.toHaveBeenCalled();
    expect(fault.isExpectedConsoleFailure(`WebSocket failed ws://127.0.0.1:5181/socket.io/`)).toBe(false);
    await fault.disconnect();
    expect(clientClose).toHaveBeenCalledOnce();
    expect(serverClose).toHaveBeenCalledOnce();
    await handlePolling(request);
    await handleSocket(client);
    expect(connect).toHaveBeenCalledOnce();
    expect(abort).toHaveBeenCalledWith("connectionreset");
    expect(onMessage).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(fault.evidence()).toEqual({ disconnected: true, connectedSockets: 1, blockedSockets: 1, blockedPollingRequests: 1 });
    fault.reconnect();
    expect(fault.evidence().disconnected).toBe(false);
    await handleSocket(client);
    await handlePolling(request);
    expect(connect).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenCalledTimes(2);
    expect(onMessage).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    await fault.disconnect();
    // 이미 닫은 연결을 다시 닫지 않고 이번에 실제로 연결한 소켓만 닫는다.
    expect(serverClose).toHaveBeenCalledTimes(2);
    expect(fault.isExpectedConsoleFailure(`WebSocket failed ws://127.0.0.1:5181/socket.io/`)).toBe(true);
    for (const path of ["/studio-live", "/studio-live-collab"]) {
      expect(fault.isExpectedConsoleFailure("WebSocket failed ws://127.0.0.1:5181" + path)).toBe(true);
      expect(fault.isExpectedConsoleFailure("WebSocket failed ws://127.0.0.1:5181" + path + "-other")).toBe(false);
      expect(fault.isExpectedConsoleFailure("WebSocket failed ws://127.0.0.1:4355" + path)).toBe(false);
    }
    expect(fault.isExpectedConsoleFailure(`TypeError: unexpected application crash ${origin}/socket.io/`)).toBe(false);
    expect(fault.isExpectedConsoleFailure("WebSocket failed wss://realtime.toonstudio.cloud/socket.io/")).toBe(false);
  });
});

function observerHarness() {
  const on = vi.fn((_event: string, _listener: (socket: WebSocket) => void) => {});
  const page = { on } as unknown as Page;
  const socketAt = (url: string) => {
    const socket = Object.assign(new EventEmitter(), { url: () => url });
    on.mock.calls[0]![1](socket as unknown as WebSocket);
    return socket;
  };
  return { page, on, socketAt };
}

function nativeHeaderBinary(header: unknown): Buffer {
  const json = Buffer.from(JSON.stringify(header));
  const prefix = Buffer.alloc(8);
  prefix.write("TSLV");
  prefix.writeUInt32BE(json.length, 4);
  return Buffer.concat([prefix, json, Buffer.from("private-fixture-binary")]);
}

describe("실제 네이티브 필터 연결 단계의 수동 관찰", () => {
  it("관찰된 open, join, CRDT ACK의 단계만 집계하고 자격·원고·ID는 기록하지 않는다", () => {
    const h = observerHarness();
    const observer = observeStudioFilterNativeStages(h.page, origin);
    const socket = h.socketAt("ws://127.0.0.1:5181/studio-live");
    const sent = (payload: unknown) => socket.emit("framesent", { payload: JSON.stringify(payload) });
    const received = (payload: unknown) => socket.emit("framereceived", { payload: JSON.stringify(payload) });
    received({ t: "open", sid: "private-fixture-sid" });
    sent({ t: "connect", d: { sessionToken: "private-fixture-token" } });
    received({ t: "connect", d: { principal: "private-fixture-principal" } });
    sent({ t: "event", e: "studio:join", ack: 10, d: [{ workId: "private-fixture-work" }] });
    received({ t: "ack", ack: 10, d: [{ ok: true, connectionId: "private-fixture-flat" }] });
    sent({ t: "event", e: "studio:join", ack: 11 });
    received({ t: "ack", ack: 11, d: [{ ok: true, data: { self: {}, participants: [], locks: [] } }] });
    sent({ t: "event", e: "studio:crdt:wire:select", ack: 12 });
    received({ t: "ack", ack: 12, d: [{ ok: false, code: "forbidden", message: "private-fixture-error" }] });
    socket.emit("framesent", { payload: nativeHeaderBinary({ t: "event", e: "studio:crdt:binary:sync", ack: 13 }) });
    socket.emit("framereceived", { payload: nativeHeaderBinary({ t: "ack", ack: 13, d: [{ ok: true, data: { private: "private-fixture-document" } }] }) });
    sent({ t: "event", e: "studio:crdt:binary:update", ack: 14 });
    received({ t: "ack", ack: 14, d: [{ ok: false, code: { toString: "private-fixture-unknown" } }] });
    received({ t: "ack", ack: 999, d: [{ ok: true }] });
    received({ t: "connect_error", d: { message: "private-fixture-error" } });
    socket.emit("socketerror", "private-fixture-error");
    socket.emit("close");
    const evidence = observer.evidence();
    expect(evidence).toMatchObject({
      observedSockets: 1, closedSockets: 1, serverOpen: 1, clientConnect: 1, serverConnect: 1,
      serverConnectError: 1, socketErrors: 1, joinAckHasEnvelope: 1, joinAckMissingEnvelope: 1, unmatchedAcks: 1,
      stages: {
        join: { sent: 2, ackOk: 2 },
        wireSelect: { sent: 1, ackError: 1, ackDenied: 1 },
        sync: { sent: 1, ackOk: 1 },
        update: { sent: 1, ackError: 1, ackDenied: 0 },
      },
    });
    expect(JSON.stringify(evidence)).not.toContain("private-fixture");
    evidence.stages.join.ackOk = 99;
    expect(observer.evidence().stages.join.ackOk).toBe(2);
  });

  it("관찰을 소유한 loopback의 두 네이티브 경로로 제한한다", () => {
    const h = observerHarness();
    expect(() => observeStudioFilterNativeStages(h.page, "https://www.toonstudio.cloud")).toThrow("loopback");
    expect(h.on).not.toHaveBeenCalled();
    const observer = observeStudioFilterNativeStages(h.page, origin);
    for (const url of [
      "wss://www.toonstudio.cloud/studio-live", "ws://127.0.0.1:4355/studio-live",
      "ws://127.0.0.1:5181/studio-live-other", "ws://127.0.0.1:5181/socket.io/",
      "ws://127.0.0.1:5181/studio-live?secret=private-fixture",
    ]) expect(h.socketAt(url).listenerCount("framereceived")).toBe(0);
    expect(h.socketAt("ws://127.0.0.1:5181/studio-live-collab").listenerCount("framereceived")).toBe(1);
    expect(observer.evidence().observedSockets).toBe(1);
  });

  it("프레임 헤더와 연결별 ACK 추적 개수를 제한한다", () => {
    const h = observerHarness();
    const observer = observeStudioFilterNativeStages(h.page, origin);
    const socket = h.socketAt("ws://127.0.0.1:5181/studio-live");
    for (let ack = 0; ack < 65; ack++) {
      socket.emit("framesent", { payload: JSON.stringify({ t: "event", e: "studio:join", ack }) });
    }
    socket.emit("framereceived", { payload: "x".repeat(65 * 1024) });
    socket.emit("framereceived", { payload: Buffer.from("TSLVbad") });
    socket.emit("framereceived", { payload: JSON.stringify({ t: "ack", ack: 0, d: [{}] }) });
    for (let i = 0; i < 63; i++) h.socketAt("ws://127.0.0.1:5181/studio-live");
    expect(h.socketAt("ws://127.0.0.1:5181/studio-live").listenerCount("framereceived")).toBe(0);
    expect(observer.evidence()).toMatchObject({ observedSockets: 64, unobservedSockets: 1, untrackedAcks: 1,
      ignoredFrames: 2, stages: { join: { sent: 65, ackMalformed: 1 } } });
  });
});
