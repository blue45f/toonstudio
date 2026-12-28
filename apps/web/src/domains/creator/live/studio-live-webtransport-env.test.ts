import { afterEach, describe, expect, it, vi } from "vitest";

import type { StudioLiveTransportContext } from "./studio-live-collaboration-transport";
import {
  applyStudioRealtimePurposeRouting,
  resolveStudioWebTransportRoutingEnv,
  type StudioLiveSocketLike,
} from "./studio-live-socket-connection-factory";
import { createStudioServerLiveTransportFactory } from "./studio-live-socket-transport";

const spies = vi.hoisted(() => ({
  applyPurposeRouting: vi.fn(),
  createPurposeRoutedFactory: vi.fn(),
}));

vi.mock("./studio-live-purpose-routed-transport", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("./studio-live-purpose-routed-transport")
  >();
  spies.createPurposeRoutedFactory.mockImplementation(
    actual.createStudioCloudflarePurposeRoutedLiveTransportFactory,
  );
  return {
    ...actual,
    createStudioCloudflarePurposeRoutedLiveTransportFactory:
      spies.createPurposeRoutedFactory,
  };
});

vi.mock("./studio-live-socket-connection-factory", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("./studio-live-socket-connection-factory")
  >();
  spies.applyPurposeRouting.mockImplementation(
    actual.applyStudioRealtimePurposeRouting,
  );
  return {
    ...actual,
    applyStudioRealtimePurposeRouting: spies.applyPurposeRouting,
  };
});

const REALTIME_ORIGIN = "https://realtime.example.com";
const WEBTRANSPORT_ORIGIN = "https://wt.toonstudio.cloud";
const LOCAL_PARTICIPANT = {
  sessionId: "00000000-0000-4000-8000-000000000001",
  displayName: "작가",
  role: "editor" as const,
};

function createFakeSocket(): StudioLiveSocketLike {
  const socket: StudioLiveSocketLike = {
    connected: false,
    auth: {},
    connect: () => socket,
    disconnect: () => socket,
    emit: () => socket,
    on: () => socket,
    off: () => socket,
  };
  return socket;
}

function workContext(workId: string): StudioLiveTransportContext {
  return {
    workId,
    roomName: workId,
    participant: LOCAL_PARTICIPANT,
  };
}

describe("resolveStudioWebTransportRoutingEnv", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("환경변수가 비어 있으면 WebTransport와 datagram을 비활성 상태로 둔다", () => {
    expect(resolveStudioWebTransportRoutingEnv({})).toEqual({
      webTransportOrigin: undefined,
      webTransportDatagrams: false,
    });
    expect(
      resolveStudioWebTransportRoutingEnv({
        VITE_STUDIO_WEBTRANSPORT_ORIGIN: undefined,
        VITE_STUDIO_WEBTRANSPORT_DATAGRAMS: undefined,
      }),
    ).toEqual({
      webTransportOrigin: undefined,
      webTransportDatagrams: false,
    });
  });

  it("정확한 HTTPS origin과 true/1 플래그를 정규화해 허용한다", () => {
    expect(
      resolveStudioWebTransportRoutingEnv({
        VITE_STUDIO_WEBTRANSPORT_ORIGIN: WEBTRANSPORT_ORIGIN,
        VITE_STUDIO_WEBTRANSPORT_DATAGRAMS: "true",
      }),
    ).toEqual({
      webTransportOrigin: WEBTRANSPORT_ORIGIN,
      webTransportDatagrams: true,
    });
    expect(
      resolveStudioWebTransportRoutingEnv({
        VITE_STUDIO_WEBTRANSPORT_ORIGIN: ` ${WEBTRANSPORT_ORIGIN} `,
        VITE_STUDIO_WEBTRANSPORT_DATAGRAMS: " 1 ",
      }),
    ).toEqual({
      webTransportOrigin: WEBTRANSPORT_ORIGIN,
      webTransportDatagrams: true,
    });
  });

  it("유효한 origin에서도 허용값 외 datagram 문자열은 false로 닫힌다", () => {
    for (const flag of [undefined, "", "false", "0", "yes", "TRUE"]) {
      expect(
        resolveStudioWebTransportRoutingEnv({
          VITE_STUDIO_WEBTRANSPORT_ORIGIN: WEBTRANSPORT_ORIGIN,
          VITE_STUDIO_WEBTRANSPORT_DATAGRAMS: flag,
        }),
      ).toEqual({
        webTransportOrigin: WEBTRANSPORT_ORIGIN,
        webTransportDatagrams: false,
      });
    }
  });

  it("잘못된 origin은 datagram 플래그가 켜져 있어도 fail-closed로 거부한다", () => {
    const invalidOrigins = [
      "http://wt.toonstudio.cloud",
      "https://user:pw@wt.toonstudio.cloud",
      "https://wt.example.com/path",
      "https://wt.example.com/",
      "https://wt.example.com/?a=1",
      "https://wt.example.com/#frag",
      "https://wt.toonstudio.cloud:443",
      "not-a-url",
      "",
      "   ",
    ];
    for (const origin of invalidOrigins) {
      expect(
        resolveStudioWebTransportRoutingEnv({
          VITE_STUDIO_WEBTRANSPORT_ORIGIN: origin,
          VITE_STUDIO_WEBTRANSPORT_DATAGRAMS: "true",
        }),
      ).toEqual({
        webTransportOrigin: undefined,
        webTransportDatagrams: false,
      });
    }
  });

  it("유효한 origin 없이 datagram 플래그만 지정되면 false를 유지한다", () => {
    expect(
      resolveStudioWebTransportRoutingEnv({
        VITE_STUDIO_WEBTRANSPORT_DATAGRAMS: "true",
      }),
    ).toEqual({
      webTransportOrigin: undefined,
      webTransportDatagrams: false,
    });
    expect(
      resolveStudioWebTransportRoutingEnv({
        VITE_STUDIO_WEBTRANSPORT_DATAGRAMS: "1",
      }),
    ).toEqual({
      webTransportOrigin: undefined,
      webTransportDatagrams: false,
    });
  });

  it("기본 환경변수 미설정 시 두 purpose routing 호출 지점 모두 WebSocket 기본 경로를 유지한다", () => {
    vi.stubEnv("VITE_STUDIO_REALTIME_ORIGIN", REALTIME_ORIGIN);
    vi.stubEnv("VITE_STUDIO_WEBTRANSPORT_ORIGIN", "");
    vi.stubEnv("VITE_STUDIO_WEBTRANSPORT_DATAGRAMS", "");
    vi.stubEnv("VITE_STUDIO_LIVE_P2P_ENABLED", "false");

    const factory = createStudioServerLiveTransportFactory("token-1", {
      socketEndpoint: "https://api.example.com/studio-live",
      createSocket: createFakeSocket,
    });
    const primaryTransport = factory(workContext("work-saved-1"));
    const jamTransport = factory(workContext("work-instant-room1-ab12"));

    expect(spies.applyPurposeRouting).toHaveBeenCalledTimes(2);
    for (const [, environment] of spies.applyPurposeRouting.mock.calls) {
      expect(environment).toMatchObject({
        realtimeOrigin: REALTIME_ORIGIN,
        webTransportOrigin: undefined,
        webTransportDatagrams: false,
      });
    }
    expect(spies.createPurposeRoutedFactory).toHaveBeenCalledTimes(2);
    for (const [options] of spies.createPurposeRoutedFactory.mock.calls) {
      expect(options).not.toHaveProperty("webTransportEndpoint");
      expect(options).not.toHaveProperty("datagramCursorLane");
    }
    primaryTransport.close();
    jamTransport.close();
  });

  it("유효한 WebTransport 환경변수가 두 applyStudioRealtimePurposeRouting 호출 지점에 모두 전달된다", () => {
    vi.stubEnv("VITE_STUDIO_REALTIME_ORIGIN", REALTIME_ORIGIN);
    vi.stubEnv("VITE_STUDIO_WEBTRANSPORT_ORIGIN", WEBTRANSPORT_ORIGIN);
    vi.stubEnv("VITE_STUDIO_WEBTRANSPORT_DATAGRAMS", "true");
    vi.stubEnv("VITE_STUDIO_LIVE_P2P_ENABLED", "false");

    const factory = createStudioServerLiveTransportFactory("token-2", {
      socketEndpoint: "https://api.example.com/studio-live",
      createSocket: createFakeSocket,
    });
    const primaryTransport = factory(workContext("work-saved-2"));
    const jamTransport = factory(workContext("work-instant-room2-cd34"));

    expect(spies.applyPurposeRouting).toHaveBeenCalledTimes(2);
    for (const [, environment] of spies.applyPurposeRouting.mock.calls) {
      expect(environment).toMatchObject({
        realtimeOrigin: REALTIME_ORIGIN,
        webTransportOrigin: WEBTRANSPORT_ORIGIN,
        webTransportDatagrams: true,
      });
    }
    expect(spies.createPurposeRoutedFactory).toHaveBeenCalledTimes(2);
    for (const [options] of spies.createPurposeRoutedFactory.mock.calls) {
      expect(options).toMatchObject({
        realtimeOrigin: REALTIME_ORIGIN,
        webTransportEndpoint: WEBTRANSPORT_ORIGIN,
        datagramCursorLane: true,
      });
    }
    primaryTransport.close();
    jamTransport.close();
  });

  it("잘못된 origin 또는 origin 없는 datagram 플래그는 두 호출 지점 모두 fail-closed 된다", () => {
    const cases: Array<{ origin: string; datagrams: string }> = [
      { origin: "http://wt.toonstudio.cloud", datagrams: "true" },
      { origin: "https://user:pw@wt.toonstudio.cloud", datagrams: "true" },
      { origin: "https://wt.example.com/path", datagrams: "true" },
      { origin: "not-a-url", datagrams: "true" },
      { origin: "", datagrams: "true" },
    ];

    for (const testCase of cases) {
      vi.clearAllMocks();
      vi.stubEnv("VITE_STUDIO_REALTIME_ORIGIN", REALTIME_ORIGIN);
      vi.stubEnv("VITE_STUDIO_WEBTRANSPORT_ORIGIN", testCase.origin);
      vi.stubEnv("VITE_STUDIO_WEBTRANSPORT_DATAGRAMS", testCase.datagrams);
      vi.stubEnv("VITE_STUDIO_LIVE_P2P_ENABLED", "false");

      const factory = createStudioServerLiveTransportFactory("token-3", {
        socketEndpoint: "https://api.example.com/studio-live",
        createSocket: createFakeSocket,
      });
      const primaryTransport = factory(workContext("work-saved-3"));
      const jamTransport = factory(workContext("work-instant-room3-ef56"));

      expect(spies.applyPurposeRouting).toHaveBeenCalledTimes(2);
      for (const [, environment] of spies.applyPurposeRouting.mock.calls) {
        expect(environment).toMatchObject({
          realtimeOrigin: REALTIME_ORIGIN,
          webTransportOrigin: undefined,
          webTransportDatagrams: false,
        });
      }
      expect(spies.createPurposeRoutedFactory).toHaveBeenCalledTimes(2);
      for (const [options] of spies.createPurposeRoutedFactory.mock.calls) {
        expect(options).not.toHaveProperty("webTransportEndpoint");
        expect(options).not.toHaveProperty("datagramCursorLane");
      }
      primaryTransport.close();
      jamTransport.close();
    }

    // Direct pass-through sanity check on the parsed config helper.
    const routed = applyStudioRealtimePurposeRouting(
      () => ({
        mode: "server",
        crdtFanout: "none",
        ready: false,
        connect: async () => undefined,
        send: () => true,
        subscribe: () => () => undefined,
        subscribeControl: () => () => undefined,
        close: () => undefined,
      }),
      {
        realtimeOrigin: REALTIME_ORIGIN,
        ...resolveStudioWebTransportRoutingEnv({
          VITE_STUDIO_WEBTRANSPORT_ORIGIN: WEBTRANSPORT_ORIGIN,
          VITE_STUDIO_WEBTRANSPORT_DATAGRAMS: "true",
        }),
      },
    )(workContext("work-direct"));
    expect(spies.createPurposeRoutedFactory).toHaveBeenLastCalledWith(
      expect.objectContaining({
        webTransportEndpoint: WEBTRANSPORT_ORIGIN,
        datagramCursorLane: true,
      }),
    );
    routed.close();
  });
});
