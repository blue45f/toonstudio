import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createNativeStudioLiveSocket,
  type NativeWebSocketLike,
  type NativeWebSocketMessageEvent,
} from "./studio-live-native-socket";
import {
  CONNECT_TIMEOUT_MS,
  createSocketAtEndpoint,
  STUDIO_LIVE_SOCKET_RETRY_POLICY,
} from "./studio-live-socket-connection-factory";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function encodeTslv(header: Record<string, unknown>, bins: readonly Uint8Array[]): Uint8Array {
  const headerBytes = encoder.encode(JSON.stringify({ ...header, bins: bins.map((b) => b.byteLength) }));
  const total = 8 + headerBytes.byteLength + bins.reduce((sum, b) => sum + b.byteLength, 0);
  const out = new Uint8Array(total);
  out.set([0x54, 0x53, 0x4c, 0x56], 0);
  new DataView(out.buffer).setUint32(4, headerBytes.byteLength, false);
  out.set(headerBytes, 8);
  let cursor = 8 + headerBytes.byteLength;
  for (const bin of bins) {
    out.set(bin, cursor);
    cursor += bin.byteLength;
  }
  return out;
}

function decodeTslv(value: string | ArrayBuffer | Uint8Array | undefined): {
  header: Record<string, unknown>;
  bins: Uint8Array[];
} {
  if (!(value instanceof Uint8Array) && !(value instanceof ArrayBuffer)) {
    throw new Error(`예상치 못한 TSLV 프레임 타입: ${typeof value}`);
  }
  const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value);
  expect(Array.from(bytes.subarray(0, 4))).toEqual([0x54, 0x53, 0x4c, 0x56]);
  const headerLen = new DataView(bytes.buffer).getUint32(4, false);
  const header = JSON.parse(decoder.decode(bytes.subarray(8, 8 + headerLen))) as Record<string, unknown>;
  const lengths = (header.bins as number[]) ?? [];
  const bins: Uint8Array[] = [];
  let cursor = 8 + headerLen;
  for (const len of lengths) {
    bins.push(bytes.slice(cursor, cursor + len));
    cursor += len;
  }
  expect(cursor).toBe(bytes.byteLength);
  return { header, bins };
}

class FakeWebSocket implements NativeWebSocketLike {
  static instances: FakeWebSocket[] = [];
  static throwOnConstruct: Error | null = null;

  readonly url: string;
  binaryType = "blob";
  readyState = 0;
  onopen: ((event: unknown) => void) | null = null;
  onmessage: ((event: NativeWebSocketMessageEvent) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onclose: ((event: unknown) => void) | null = null;
  readonly sent: Array<string | ArrayBuffer | Uint8Array> = [];
  readonly closeCalls: Array<{ code?: number; reason?: string }> = [];

  constructor(url: string) {
    if (FakeWebSocket.throwOnConstruct) {
      const error = FakeWebSocket.throwOnConstruct;
      FakeWebSocket.throwOnConstruct = null;
      throw error;
    }
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send(data: string | ArrayBuffer | Uint8Array): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closeCalls.push({ code, reason });
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  serverOpen(pingIntervalMs = 25_000, pingTimeoutMs = 20_000): void {
    this.readyState = 1;
    this.onopen?.({});
    this.serverText(JSON.stringify({ t: "open", sid: "live_test_sid", pingIntervalMs, pingTimeoutMs }));
  }

  serverText(data: string): void {
    this.onmessage?.({ data });
  }

  serverBinary(data: ArrayBuffer | Uint8Array | Blob): void {
    this.onmessage?.({ data });
  }

  serverClose(code = 1006, reason = "abnormal"): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

function latestWs(): FakeWebSocket {
  const ws = FakeWebSocket.instances.at(-1);
  if (!ws) throw new Error("생성된 가짜 WebSocket이 없어요.");
  return ws;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeWebSocket.instances = [];
  FakeWebSocket.throwOnConstruct = null;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("무의존성 네이티브 /studio-live JSON+TSLV WebSocket 클라이언트", () => {
  it("커스텀 네임스페이스 URL을 변환하고 open 직후 connect auth 핸드셰이크를 보낸다", () => {
    const token = "secret-session-token-custom-nsp";
    const socket = createNativeStudioLiveSocket(
      "https://realtime.toonstudio.example/studio-live?token=leak-attempt#hash",
      { auth: { sessionToken: token }, WebSocketConstructor: FakeWebSocket },
    );
    const connected = vi.fn();
    socket.on("connect", connected);

    socket.connect();
    const ws = latestWs();
    expect(ws.url).toBe("wss://realtime.toonstudio.example/studio-live");
    expect(ws.url).not.toContain(token);
    expect(ws.url).not.toContain("leak-attempt");
    expect(ws.url).not.toContain("EIO=4");
    expect(ws.binaryType).toBe("arraybuffer");

    ws.serverOpen();
    expect(ws.sent).toEqual([
      JSON.stringify({ t: "connect", nsp: "/studio-live", d: { sessionToken: token } }),
    ]);
    expect(socket.connected).toBe(false);

    ws.serverText(JSON.stringify({ t: "connect", nsp: "/studio-live", d: { sid: "live_1" } }));
    expect(socket.connected).toBe(true);
    expect(connected).toHaveBeenCalledOnce();
    socket.disconnect();
  });

  it("기본 네임스페이스(/)와 명시적 base pathname·상대 경로를 올바르게 변환한다", () => {
    const defaultNsp = createNativeStudioLiveSocket("http://127.0.0.1:4001", {
      auth: { sessionToken: "tok-default" },
      WebSocketConstructor: FakeWebSocket,
    });
    defaultNsp.connect();
    const ws1 = latestWs();
    expect(ws1.url).toBe("ws://127.0.0.1:4001/studio-live");
    ws1.serverOpen();
    expect(ws1.sent).toEqual([JSON.stringify({ t: "connect", nsp: "/", d: { sessionToken: "tok-default" } })]);
    ws1.serverText(JSON.stringify({ t: "connect", nsp: "/", d: { sid: "live_root" } }));
    expect(defaultNsp.connected).toBe(true);
    defaultNsp.disconnect();

    const basePreserved = createNativeStudioLiveSocket("https://edge.toonstudio.example/gateway", {
      namespace: "/studio-live",
      auth: { sessionToken: "tok-base" },
      WebSocketConstructor: FakeWebSocket,
    });
    basePreserved.connect();
    const ws2 = latestWs();
    expect(ws2.url).toBe("wss://edge.toonstudio.example/gateway/studio-live");
    ws2.serverOpen();
    expect(ws2.sent).toEqual([
      JSON.stringify({ t: "connect", nsp: "/studio-live", d: { sessionToken: "tok-base" } }),
    ]);
    basePreserved.disconnect();

    const relative = createNativeStudioLiveSocket("/studio-live", {
      locationOrigin: "https://www.toonstudio.cloud",
      WebSocketConstructor: FakeWebSocket,
    });
    relative.connect();
    expect(latestWs().url).toBe("wss://www.toonstudio.cloud/studio-live");
    relative.disconnect();
  });

  it("URL 인증 정보·비허용 프로토콜·상대 origin 부재를 거부한다", () => {
    expect(() =>
      createNativeStudioLiveSocket("https://user:pw@realtime.example/studio-live", {
        WebSocketConstructor: FakeWebSocket,
      }),
    ).toThrow();
    expect(() =>
      createNativeStudioLiveSocket("ftp://realtime.example/studio-live", {
        WebSocketConstructor: FakeWebSocket,
      }),
    ).toThrow();
    expect(() =>
      createNativeStudioLiveSocket("/studio-live", {
        WebSocketConstructor: FakeWebSocket,
      }),
    ).toThrow();
  });

  it("JSON ping에 pong으로 응답하고 하트비트 만료 시 종료 후 재연결한다", () => {
    const socket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      ...STUDIO_LIVE_SOCKET_RETRY_POLICY,
      random: () => 0.5,
      WebSocketConstructor: FakeWebSocket,
    });
    const disconnected = vi.fn();
    socket.on("disconnect", disconnected);

    socket.connect();
    const ws1 = latestWs();
    ws1.serverOpen(1_000, 500);
    ws1.serverText(JSON.stringify({ t: "connect", nsp: "/studio-live", d: { sid: "live_hb" } }));

    vi.advanceTimersByTime(1_000);
    ws1.serverText(JSON.stringify({ t: "ping" }));
    expect(ws1.sent.at(-1)).toBe(JSON.stringify({ t: "pong" }));

    vi.advanceTimersByTime(1_000);
    expect(socket.connected).toBe(true);

    vi.advanceTimersByTime(500);
    expect(socket.connected).toBe(false);
    expect(disconnected).toHaveBeenCalledWith("ping timeout");

    vi.advanceTimersByTime(1_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    socket.disconnect();
  });

  it("connect_error에서 data.code를 보존하고 에러 메시지에서 sessionToken을 마스킹한다", () => {
    const secret = "ultra-secret-session-jwt";
    const socket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      auth: { sessionToken: secret },
      WebSocketConstructor: FakeWebSocket,
    });
    const errors: Array<Error & { data?: unknown }> = [];
    socket.on("connect_error", (err) => errors.push(err as Error & { data?: unknown }));

    socket.connect();
    const ws1 = latestWs();
    ws1.serverOpen();
    ws1.serverText(
      JSON.stringify({
        t: "connect_error",
        nsp: "/studio-live",
        d: { message: `토큰 거부: ${secret}`, data: { code: "unauthenticated" } },
      }),
    );

    expect(socket.connected).toBe(false);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.data).toEqual({ code: "unauthenticated" });
    expect(errors[0]?.message).not.toContain(secret);
    expect(errors[0]?.message).toContain("[redacted]");

    vi.advanceTimersByTime(30_000);
    expect(FakeWebSocket.instances).toHaveLength(1);

    socket.auth = { sessionToken: "refreshed-token-value" };
    socket.connect();
    const ws2 = latestWs();
    ws2.serverOpen();
    expect(ws2.sent).toEqual([
      JSON.stringify({ t: "connect", nsp: "/studio-live", d: { sessionToken: "refreshed-token-value" } }),
    ]);
    socket.disconnect();
  });

  it("텍스트 event와 ack를 양방향으로 처리하고 다른 네임스페이스 패킷은 무시한다", () => {
    const socket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      WebSocketConstructor: FakeWebSocket,
    });
    const serverPing = vi.fn();
    const joinAck = vi.fn();
    socket.on("server:ask", serverPing);

    socket.connect();
    const ws = latestWs();
    ws.serverOpen();
    ws.serverText(JSON.stringify({ t: "connect", nsp: "/studio-live", d: { sid: "live_evt" } }));

    ws.serverText(JSON.stringify({ t: "event", nsp: "/other", e: "server:ask", d: [{ bad: true }] }));
    expect(serverPing).not.toHaveBeenCalled();

    socket.emit("studio:join", { workId: "w-1" }, joinAck);
    expect(ws.sent.at(-1)).toBe(
      JSON.stringify({ t: "event", nsp: "/studio-live", e: "studio:join", ack: 0, d: [{ workId: "w-1" }] }),
    );
    ws.serverText(JSON.stringify({ t: "ack", nsp: "/studio-live", ack: 0, d: [{ ok: true, connectionId: "live_evt" }] }));
    expect(joinAck).toHaveBeenCalledWith({ ok: true, connectionId: "live_evt" });

    ws.serverText(JSON.stringify({ t: "event", nsp: "/studio-live", e: "server:ask", ack: 7, d: [{ question: "ready" }] }));
    expect(serverPing).toHaveBeenCalledOnce();
    const [payload, ackFn] = serverPing.mock.calls[0] as [unknown, (...args: unknown[]) => void];
    expect(payload).toEqual({ question: "ready" });
    ackFn({ accepted: true });
    ackFn({ accepted: false });
    expect(ws.sent.filter((frame) => typeof frame === "string" && frame.includes('"t":"ack"'))).toEqual([
      JSON.stringify({ t: "ack", nsp: "/studio-live", ack: 7, d: [{ accepted: true }] }),
    ]);
    socket.disconnect();
  });

  it("원자적 TSLV 바이너리 event/ack 다중 첨부 송수신 및 Blob 수신 순서를 보장한다", async () => {
    const socket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      WebSocketConstructor: FakeWebSocket,
    });
    const crdtAck = vi.fn();
    const remoteBinary = vi.fn();
    const afterBlob = vi.fn();
    socket.on("studio:crdt:remote", remoteBinary);
    socket.on("studio:after-blob", afterBlob);

    socket.connect();
    const ws = latestWs();
    ws.serverOpen();
    ws.serverText(JSON.stringify({ t: "connect", nsp: "/studio-live", d: { sid: "live_bin" } }));

    const raw = new Uint8Array([9, 10, 11, 12, 13]);
    const slicedView = raw.subarray(1, 4);
    const buf = new Uint8Array([1, 2, 3]).buffer;
    socket.emit("studio:crdt:update:binary:v1", { meta: { first: buf, second: slicedView } }, crdtAck);
    const sent = decodeTslv(ws.sent.at(-1));
    expect(sent.header).toEqual({
      t: "event",
      nsp: "/studio-live",
      e: "studio:crdt:update:binary:v1",
      ack: 0,
      d: [{ meta: { first: { _bin: 0 }, second: { _bin: 1 } } }],
      bins: [3, 3],
    });
    expect(sent.bins).toEqual([new Uint8Array([1, 2, 3]), new Uint8Array([10, 11, 12])]);

    const ackFrame = encodeTslv(
      { t: "ack", nsp: "/studio-live", ack: 0, d: [{ ok: true, b: { _bin: 1 }, a: { _bin: 0 } }] },
      [new Uint8Array([21, 22]), new Uint8Array([31, 32, 33])],
    );
    ws.serverBinary(new Uint8Array(ackFrame).buffer);
    expect(crdtAck).toHaveBeenCalledOnce();
    const ackObj = crdtAck.mock.calls[0]?.[0] as { ok: boolean; a: ArrayBuffer; b: ArrayBuffer };
    expect(ackObj.ok).toBe(true);
    expect(new Uint8Array(ackObj.a)).toEqual(new Uint8Array([21, 22]));
    expect(new Uint8Array(ackObj.b)).toEqual(new Uint8Array([31, 32, 33]));

    const blobFrame = encodeTslv(
      { t: "event", nsp: "/studio-live", e: "studio:crdt:remote", d: [{ payload: { _bin: 0 } }] },
      [new Uint8Array([41, 42, 43])],
    );
    const blobLike = { arrayBuffer: async () => blobFrame.buffer } as unknown as Blob;
    ws.serverBinary(blobLike);
    ws.serverText(JSON.stringify({ t: "event", nsp: "/studio-live", e: "studio:after-blob", d: [{ seq: 2 }] }));
    expect(remoteBinary).not.toHaveBeenCalled();
    expect(afterBlob).not.toHaveBeenCalled();

    await vi.waitFor(() => {
      expect(afterBlob).toHaveBeenCalledWith({ seq: 2 });
    });
    expect(remoteBinary).toHaveBeenCalledOnce();
    const eventPayload = remoteBinary.mock.calls[0]?.[0] as { payload: ArrayBuffer };
    expect(new Uint8Array(eventPayload.payload)).toEqual(new Uint8Array([41, 42, 43]));
    expect(remoteBinary.mock.invocationCallOrder[0]).toBeLessThan(
      afterBlob.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
    );
    socket.disconnect();
  });

  it("연결 timeout, 지수 백오프 재연결, reconnectionAttempts 소진 시 reconnect_failed를 발행한다", () => {
    const socket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      ...STUDIO_LIVE_SOCKET_RETRY_POLICY,
      random: () => 0.5,
      WebSocketConstructor: FakeWebSocket,
    });
    const connectErrors: unknown[] = [];
    const reconnectFailed = vi.fn();
    socket.on("connect_error", (err) => connectErrors.push(err));
    socket.io?.on("reconnect_failed", reconnectFailed);

    socket.connect();
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(CONNECT_TIMEOUT_MS);
    expect(connectErrors).toHaveLength(1);
    expect((connectErrors[0] as Error).message).toBe("timeout");

    const expectedDelays = [1_000, 2_000, 4_000, 8_000, 8_000, 8_000, 8_000, 8_000];
    expectedDelays.forEach((delay, index) => {
      vi.advanceTimersByTime(delay - 1);
      expect(FakeWebSocket.instances).toHaveLength(index + 1);
      vi.advanceTimersByTime(1);
      expect(FakeWebSocket.instances).toHaveLength(index + 2);
      latestWs().serverClose();
    });

    expect(FakeWebSocket.instances).toHaveLength(9);
    expect(reconnectFailed).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(9);
  });

  it("서버 disconnect와 수동 disconnect()는 타이머와 pending ack를 정리한다", () => {
    const socket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      ...STUDIO_LIVE_SOCKET_RETRY_POLICY,
      random: () => 0.5,
      WebSocketConstructor: FakeWebSocket,
    });
    const disconnects: unknown[] = [];
    const ackAfterDisconnect = vi.fn();
    socket.on("disconnect", (reason) => disconnects.push(reason));

    socket.connect();
    const ws1 = latestWs();
    ws1.serverOpen();
    ws1.serverText(JSON.stringify({ t: "connect", nsp: "/studio-live", d: { sid: "live_srv" } }));
    ws1.serverText(JSON.stringify({ t: "disconnect", nsp: "/studio-live" }));
    expect(socket.connected).toBe(false);
    expect(disconnects).toEqual(["io server disconnect"]);
    vi.advanceTimersByTime(30_000);
    expect(FakeWebSocket.instances).toHaveLength(1);

    socket.connect();
    const ws2 = latestWs();
    ws2.serverOpen();
    ws2.serverText(JSON.stringify({ t: "connect", nsp: "/studio-live", d: { sid: "live_cli" } }));
    socket.emit("studio:lock:request", { resourceId: "r-1" }, ackAfterDisconnect);
    socket.disconnect();
    expect(socket.connected).toBe(false);
    expect(ws2.sent.at(-1)).toBe(JSON.stringify({ t: "disconnect", nsp: "/studio-live" }));
    expect(disconnects).toEqual(["io server disconnect", "io client disconnect"]);
    ws2.serverText(JSON.stringify({ t: "ack", nsp: "/studio-live", ack: 0, d: [{ ok: true }] }));
    expect(ackAfterDisconnect).not.toHaveBeenCalled();

    FakeWebSocket.throwOnConstruct = new Error("blocked secret-tok-err");
    const failing = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      ...STUDIO_LIVE_SOCKET_RETRY_POLICY,
      auth: { sessionToken: "secret-tok-err" },
      WebSocketConstructor: FakeWebSocket,
    });
    const errSpy = vi.fn();
    failing.on("connect_error", errSpy);
    failing.connect();
    expect((errSpy.mock.calls[0]?.[0] as Error).message).not.toContain("secret-tok-err");
    failing.disconnect();
    vi.advanceTimersByTime(30_000);
    expect(errSpy).toHaveBeenCalledOnce();
  });

  it("createSocketAtEndpoint는 전역 WebSocket으로 /studio-live에 직접 연결하고 auth를 URL에 싣지 않는다", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const token = "factory-token-never-in-url";
    const socket = createSocketAtEndpoint("https://live.toonstudio.example/studio-live", {
      sessionToken: token,
    });
    socket.connect();
    const ws = latestWs();
    expect(ws.url).toBe("wss://live.toonstudio.example/studio-live");
    expect(ws.url).not.toContain(token);
    expect(socket.io).toBeDefined();
    socket.disconnect();
  });

  it("비정상적으로 큰 서버 pingIntervalMs·pingTimeoutMs를 상한 내로 제한한다", () => {
    const socket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      ...STUDIO_LIVE_SOCKET_RETRY_POLICY,
      WebSocketConstructor: FakeWebSocket,
    });
    const closed = vi.fn();
    socket.on("disconnect", closed);
    socket.connect();
    const ws = latestWs();
    ws.serverOpen(1e15, 1e15);
    ws.serverText(JSON.stringify({ t: "connect", nsp: "/studio-live", d: { sid: "live_clamp" } }));
    expect(socket.connected).toBe(true);
    vi.advanceTimersByTime(179_999);
    expect(socket.connected).toBe(true);
    vi.advanceTimersByTime(1);
    expect(socket.connected).toBe(false);
    expect(closed).toHaveBeenCalledWith("ping timeout");
  });

  it("TSLV _bin 전단사 위반(중복·누락·범위 외·다중 키) 프레임을 거절하고 직렬화 실패 ACK는 소켓을 유지한다", () => {
    const socket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      ...STUDIO_LIVE_SOCKET_RETRY_POLICY,
      WebSocketConstructor: FakeWebSocket,
    });
    const received = vi.fn();
    socket.on("studio:bin:bad", received);
    socket.on("studio:ack:circular", (...args: unknown[]) => {
      const ack = args[1] as (...ackArgs: unknown[]) => void;
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      ack(circular);
    });

    socket.connect();
    const ws = latestWs();
    ws.serverOpen();
    ws.serverText(JSON.stringify({ t: "connect", nsp: "/studio-live", d: { sid: "live_bij" } }));

    const badFrames = [
      encodeTslv({ t: "event", nsp: "/studio-live", e: "studio:bin:bad", d: [{ _bin: 0 }, { _bin: 0 }] }, [new Uint8Array([1])]),
      encodeTslv({ t: "event", nsp: "/studio-live", e: "studio:bin:bad", d: [{}] }, [new Uint8Array([1])]),
      encodeTslv({ t: "event", nsp: "/studio-live", e: "studio:bin:bad", d: [{ _bin: 99 }] }, [new Uint8Array([1])]),
      encodeTslv({ t: "event", nsp: "/studio-live", e: "studio:bin:bad", d: [{ _bin: 0, x: 1 }] }, [new Uint8Array([1])]),
      encodeTslv({ t: "event", nsp: "/studio-live", e: "studio:bin:bad", d: [{ _bin: 0 }] }, []),
    ];
    for (const frame of badFrames) ws.serverBinary(new Uint8Array(frame).buffer);
    expect(received).not.toHaveBeenCalled();

    const sentBefore = ws.sent.length;
    expect(() =>
      ws.serverText(JSON.stringify({ t: "event", nsp: "/studio-live", e: "studio:ack:circular", ack: 9, d: [{}] })),
    ).not.toThrow();
    expect(ws.sent.length).toBe(sentBefore);
    expect(socket.connected).toBe(true);
    socket.disconnect();
  });
});
