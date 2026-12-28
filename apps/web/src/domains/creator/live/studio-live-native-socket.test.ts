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

  serverOpen(pingInterval = 25_000, pingTimeout = 20_000): void {
    this.readyState = 1;
    this.onopen?.({});
    this.serverText(
      `0${JSON.stringify({
        sid: "eio_test_sid",
        upgrades: [],
        pingInterval,
        pingTimeout,
        maxPayload: 16 * 1024 * 1024,
      })}`,
    );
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

function toBytes(value: string | ArrayBuffer | Uint8Array | undefined): Uint8Array {
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  throw new Error(`예상치 못한 바이너리 프레임 타입: ${typeof value}`);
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

describe("무의존성 네이티브 EIO4/SIO5 WebSocket 클라이언트", () => {
  it("커스텀 네임스페이스 URL을 변환하고 EIO4 OPEN 직후 40 auth 핸드셰이크를 보낸다", () => {
    const token = "secret-session-token-custom-nsp";
    const socket = createNativeStudioLiveSocket(
      "https://realtime.toonstudio.example/studio-live?token=leak-attempt#hash",
      {
        auth: { sessionToken: token },
        WebSocketConstructor: FakeWebSocket,
      },
    );
    const connected = vi.fn();
    socket.on("connect", connected);

    socket.connect();
    const ws = latestWs();
    expect(ws.url).toBe("wss://realtime.toonstudio.example/socket.io/?EIO=4&transport=websocket");
    expect(ws.url).not.toContain(token);
    expect(ws.url).not.toContain("leak-attempt");
    expect(ws.binaryType).toBe("arraybuffer");

    ws.serverOpen();
    expect(ws.sent).toEqual([`40/studio-live,${JSON.stringify({ sessionToken: token })}`]);
    expect(socket.connected).toBe(false);

    ws.serverText('40/studio-live,{"sid":"sio_1"}');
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
    expect(ws1.url).toBe("ws://127.0.0.1:4001/socket.io/?EIO=4&transport=websocket");
    ws1.serverOpen();
    expect(ws1.sent).toEqual(['40{"sessionToken":"tok-default"}']);
    ws1.serverText('40{"sid":"sio_root"}');
    expect(defaultNsp.connected).toBe(true);
    defaultNsp.disconnect();

    const basePreserved = createNativeStudioLiveSocket("https://edge.toonstudio.example/gateway", {
      namespace: "/studio-live",
      auth: { sessionToken: "tok-base" },
      WebSocketConstructor: FakeWebSocket,
    });
    basePreserved.connect();
    const ws2 = latestWs();
    expect(ws2.url).toBe("wss://edge.toonstudio.example/gateway/socket.io/?EIO=4&transport=websocket");
    ws2.serverOpen();
    expect(ws2.sent).toEqual(['40/studio-live,{"sessionToken":"tok-base"}']);
    basePreserved.disconnect();

    const relative = createNativeStudioLiveSocket("/studio-live", {
      locationOrigin: "https://www.toonstudio.cloud",
      WebSocketConstructor: FakeWebSocket,
    });
    relative.connect();
    expect(latestWs().url).toBe("wss://www.toonstudio.cloud/socket.io/?EIO=4&transport=websocket");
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

  it("PING(2)에 즉시 PONG(3)으로 응답하고 하트비트 만료 시 종료 후 재연결한다", () => {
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
    ws1.serverText('40/studio-live,{"sid":"sio_hb"}');

    vi.advanceTimersByTime(1_000);
    ws1.serverText("2probe");
    expect(ws1.sent.at(-1)).toBe("3probe");

    // 1_000ms 경과 후에도 갱신된 하트비트(1_500ms) 때문에 유지되어야 한다.
    vi.advanceTimersByTime(1_000);
    expect(socket.connected).toBe(true);

    // 추가 500ms 무응답 시 ping timeout 종료.
    vi.advanceTimersByTime(500);
    expect(socket.connected).toBe(false);
    expect(disconnected).toHaveBeenCalledWith("ping timeout");

    // 지터 없는 첫 재연결 지연(1_000ms) 후 새 WebSocket을 연다.
    vi.advanceTimersByTime(1_000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    socket.disconnect();
  });

  it("CONNECT_ERROR(44)에서 data.code를 보존하고 에러 메시지에서 sessionToken을 마스킹한다", () => {
    const secret = "ultra-secret-session-jwt";
    const socket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      auth: { sessionToken: secret },
      WebSocketConstructor: FakeWebSocket,
    });
    const errors: Array<Error & { data?: unknown }> = [];
    socket.on("connect_error", (err) => {
      errors.push(err as Error & { data?: unknown });
    });

    socket.connect();
    const ws1 = latestWs();
    ws1.serverOpen();
    ws1.serverText(
      `44/studio-live,${JSON.stringify({
        message: `토큰 거부: ${secret}`,
        data: { code: "unauthenticated" },
      })}`,
    );

    expect(socket.connected).toBe(false);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.data).toEqual({ code: "unauthenticated" });
    expect(errors[0]?.message).not.toContain(secret);
    expect(errors[0]?.message).toContain("[redacted]");

    // 인증 오류는 자동 재연결하지 않고 auth 갱신 후 수동 connect()로 재시도한다.
    vi.advanceTimersByTime(30_000);
    expect(FakeWebSocket.instances).toHaveLength(1);

    socket.auth = { sessionToken: "refreshed-token-value" };
    socket.connect();
    const ws2 = latestWs();
    ws2.serverOpen();
    expect(ws2.sent).toEqual(['40/studio-live,{"sessionToken":"refreshed-token-value"}']);
    socket.disconnect();
  });

  it("텍스트 EVENT(42)와 ACK(43)를 양방향으로 처리하고 다른 네임스페이스 패킷은 무시한다", () => {
    const socket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      WebSocketConstructor: FakeWebSocket,
    });
    const serverPing = vi.fn();
    const joinAck = vi.fn();
    socket.on("server:ask", serverPing);

    socket.connect();
    const ws = latestWs();
    ws.serverOpen();
    ws.serverText('40/studio-live,{"sid":"sio_evt"}');

    // 다른 네임스페이스 패킷은 전달되지 않아야 한다.
    ws.serverText('42/other,["server:ask",{"bad":true}]');
    expect(serverPing).not.toHaveBeenCalled();

    // 클라이언트 -> 서버 event + ack.
    socket.emit("studio:join", { workId: "w-1" }, joinAck);
    expect(ws.sent.at(-1)).toBe('42/studio-live,0["studio:join",{"workId":"w-1"}]');
    ws.serverText('43/studio-live,0[{"ok":true,"connectionId":"sio_evt"}]');
    expect(joinAck).toHaveBeenCalledWith({ ok: true, connectionId: "sio_evt" });

    // 서버 -> 클라이언트 event + ack (중복 호출 방지 포함).
    ws.serverText('42/studio-live,7["server:ask",{"question":"ready"}]');
    expect(serverPing).toHaveBeenCalledOnce();
    const [payload, ackFn] = serverPing.mock.calls[0] as [unknown, (...args: unknown[]) => void];
    expect(payload).toEqual({ question: "ready" });
    ackFn({ accepted: true });
    ackFn({ accepted: false });
    expect(ws.sent.filter((frame) => typeof frame === "string" && frame.startsWith("43"))).toEqual([
      '43/studio-live,7[{"accepted":true}]',
    ]);
    socket.disconnect();
  });

  it("BINARY_EVENT(45)와 BINARY_ACK(46) 다중 placeholder 송수신 및 Blob 수신을 처리한다", async () => {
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
    ws.serverText('40/studio-live,{"sid":"sio_bin"}');

    // 송신: ArrayBuffer + subarray(non-zero byteOffset) 다중 첨부 + ack.
    const raw = new Uint8Array([9, 10, 11, 12, 13]);
    const slicedView = raw.subarray(1, 4);
    const buf = new Uint8Array([1, 2, 3]).buffer;
    socket.emit(
      "studio:crdt:update:binary:v1",
      { meta: { first: buf, second: slicedView } },
      crdtAck,
    );
    expect(ws.sent.slice(-3)[0]).toBe(
      '452-/studio-live,0["studio:crdt:update:binary:v1",{"meta":{"first":{"_placeholder":true,"num":0},"second":{"_placeholder":true,"num":1}}}]',
    );
    expect(toBytes(ws.sent.slice(-2)[0])).toEqual(new Uint8Array([1, 2, 3]));
    expect(toBytes(ws.sent.slice(-1)[0])).toEqual(new Uint8Array([10, 11, 12]));

    // BINARY_ACK(46) 수신: 역순 placeholder 번호도 num 기준으로 정확히 치환한다.
    ws.serverText(
      '462-/studio-live,0[{"ok":true,"b":{"_placeholder":true,"num":1},"a":{"_placeholder":true,"num":0}}]',
    );
    ws.serverBinary(new Uint8Array([21, 22]).buffer);
    ws.serverBinary(new Uint8Array([31, 32, 33]));
    expect(crdtAck).toHaveBeenCalledOnce();
    const ackObj = crdtAck.mock.calls[0]?.[0] as { ok: boolean; a: ArrayBuffer; b: ArrayBuffer };
    expect(ackObj.ok).toBe(true);
    expect(ackObj.a).toBeInstanceOf(ArrayBuffer);
    expect(ackObj.b).toBeInstanceOf(ArrayBuffer);
    expect(new Uint8Array(ackObj.a)).toEqual(new Uint8Array([21, 22]));
    expect(new Uint8Array(ackObj.b)).toEqual(new Uint8Array([31, 32, 33]));

    // BINARY_EVENT(45) Blob 수신 중 뒤따른 텍스트 프레임의 FIFO 순서 보장.
    const blobLike = {
      arrayBuffer: async () => new Uint8Array([41, 42, 43]).buffer,
    } as unknown as Blob;
    ws.serverText(
      '451-/studio-live,["studio:crdt:remote",{"payload":{"_placeholder":true,"num":0}}]',
    );
    ws.serverBinary(blobLike);
    ws.serverText('42/studio-live,["studio:after-blob",{"seq":2}]');
    expect(remoteBinary).not.toHaveBeenCalled();
    expect(afterBlob).not.toHaveBeenCalled();

    await vi.waitFor(() => {
      expect(afterBlob).toHaveBeenCalledWith({ seq: 2 });
    });
    expect(remoteBinary).toHaveBeenCalledOnce();
    const eventPayload = remoteBinary.mock.calls[0]?.[0] as { payload: ArrayBuffer };
    expect(eventPayload.payload).toBeInstanceOf(ArrayBuffer);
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

    // 초기 연결 timeout.
    vi.advanceTimersByTime(CONNECT_TIMEOUT_MS);
    expect(connectErrors).toHaveLength(1);
    expect((connectErrors[0] as Error).message).toBe("timeout");

    // 8회 지수 백오프 재시도: 1000, 2000, 4000, 8000, 8000, 8000, 8000, 8000.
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

  it("서버 DISCONNECT(41)는 io server disconnect를 발행하고 수동 disconnect()는 모든 타이머를 취소한다", () => {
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
    ws1.serverText('40/studio-live,{"sid":"sio_srv"}');
    ws1.serverText("41/studio-live,");
    expect(socket.connected).toBe(false);
    expect(disconnects).toEqual(["io server disconnect"]);
    vi.advanceTimersByTime(30_000);
    expect(FakeWebSocket.instances).toHaveLength(1);

    // 재접속 후 수동 disconnect는 41 송신·ack 정리·재연결 금지를 보장한다.
    socket.connect();
    const ws2 = latestWs();
    ws2.serverOpen();
    ws2.serverText('40/studio-live,{"sid":"sio_cli"}');
    socket.emit("studio:lock:request", { resourceId: "r-1" }, ackAfterDisconnect);
    socket.disconnect();
    expect(socket.connected).toBe(false);
    expect(ws2.sent.at(-1)).toBe("41/studio-live,");
    expect(disconnects).toEqual(["io server disconnect", "io client disconnect"]);
    ws2.serverText('43/studio-live,0[{"ok":true}]');
    expect(ackAfterDisconnect).not.toHaveBeenCalled();

    // 생성 직후 예외가 발생해도 토큰이 노출되지 않고 재연결 대기 중 수동 disconnect로 중단된다.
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

  it("createSocketAtEndpoint는 전역 WebSocket으로 네이티브 소켓을 생성하고 auth를 URL에 싣지 않는다", () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);
    const token = "factory-token-never-in-url";
    const socket = createSocketAtEndpoint("https://live.toonstudio.example/studio-live", {
      sessionToken: token,
    });
    socket.connect();
    const ws = latestWs();
    expect(ws.url).toBe("wss://live.toonstudio.example/socket.io/?EIO=4&transport=websocket");
    expect(ws.url).not.toContain(token);
    expect(socket.io).toBeDefined();
    socket.disconnect();
  });

  it("비정상적으로 큰 서버 pingInterval·pingTimeout을 상한 내로 제한해 타이머 자원 고갈을 막는다", () => {
    const socket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      ...STUDIO_LIVE_SOCKET_RETRY_POLICY,
      WebSocketConstructor: FakeWebSocket,
    });
    const closed = vi.fn();
    socket.on("disconnect", closed);
    socket.connect();
    const ws = latestWs();
    ws.serverOpen(1e15, 1e15);
    ws.serverText('40/studio-live,{"sid":"sio_clamp"}');
    expect(socket.connected).toBe(true);
    // 상한 합계(120s + 60s = 180s)에 ping timeout으로 정상 종료돼야 한다.
    vi.advanceTimersByTime(179_999);
    expect(closed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(closed).toHaveBeenCalledWith("ping timeout");
    socket.disconnect();

    // 하한 미만 값은 최소 합계(1_000 + 500 = 1_500ms)로 제한된다.
    const lowSocket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      ...STUDIO_LIVE_SOCKET_RETRY_POLICY,
      WebSocketConstructor: FakeWebSocket,
    });
    const lowClosed = vi.fn();
    lowSocket.on("disconnect", lowClosed);
    lowSocket.connect();
    const lowWs = latestWs();
    lowWs.serverOpen(10, 10);
    lowWs.serverText('40/studio-live,{"sid":"sio_low"}');
    vi.advanceTimersByTime(1_499);
    expect(lowClosed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(lowClosed).toHaveBeenCalledWith("ping timeout");
    lowSocket.disconnect();

    // 비유한·음수 값은 기본 합계(25_000 + 20_000 = 45_000ms)를 유지한다.
    const badSocket = createNativeStudioLiveSocket("https://rt.example/studio-live", {
      ...STUDIO_LIVE_SOCKET_RETRY_POLICY,
      WebSocketConstructor: FakeWebSocket,
    });
    const badClosed = vi.fn();
    badSocket.on("disconnect", badClosed);
    badSocket.connect();
    const badWs = latestWs();
    badWs.serverOpen(Number.NaN, -5);
    badWs.serverText('40/studio-live,{"sid":"sio_bad"}');
    vi.advanceTimersByTime(44_999);
    expect(badClosed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(badClosed).toHaveBeenCalledWith("ping timeout");
    badSocket.disconnect();
  });
});
