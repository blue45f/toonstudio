import {
  createStudioCloudflareRealtimeAdapterFactory,
  resolveStudioCloudflareRealtimeOrigin,
  type StudioCloudflareRealtimeWebSocketFactory,
} from "./realtime-provider-cloudflare-adapter";
import {
  StudioRealtimeProviderFallbackRequiredError,
  type StudioRealtimeProviderAdapter,
  type StudioRealtimeProviderAdapterFactory,
} from "./realtime-provider-runtime";
import {
  createStudioWebTransportSocketFactory,
  type StudioWebTransportFactory,
} from "./realtime-webtransport-socket";
import type { StudioSpatialPoseDatagram } from "./studio-live-spatial-pose-datagram";

/**
 * WebTransport 우선 · WebSocket 폴백의 실시간 어댑터 합성.
 *
 * 선택 구조(능력 감지 → 서버 수용 → 폴백):
 * 1. 단일 `providerId` 유지: `StudioRealtimeProviderSession`은 체인 내 공급자 ID 중복을
 *    금지하고 티켓 발급기도 단일 `providerId`를 검증한다. 따라서 WebTransport가 설정되면
 *    같은 `providerId`를 가진 복합 어댑터 하나를 구성해 동일 티켓으로 QUIC을 먼저 시도하고
 *    미지원·핸드셰이크 실패 시 즉시 WebSocket으로 폴백한다.
 * 2. 단독 팩토리(`createStudioWebTransportRealtimeAdapterFactory`): 브라우저가
 *    `WebTransport`를 지원하지 않으면 `StudioRealtimeProviderFallbackRequiredError`를 던진다.
 * 3. 기본 비활성: `webTransportEndpoint`가 설정되지 않으면 기존 WebSocket 단일 체인 그대로다.
 */

export function studioWebTransportClientSupported(): boolean {
  if (typeof globalThis === "undefined") return false;
  if (!("WebTransport" in globalThis)) return false;
  const secureContext = (globalThis as { isSecureContext?: unknown })
    .isSecureContext;
  return secureContext !== false;
}

/** WebTransport 엔드포인트도 실시간 origin과 같은 엄격한 https origin만 허용한다. */
export function resolveStudioWebTransportEndpoint(
  value: string | null | undefined,
): string | null {
  return resolveStudioCloudflareRealtimeOrigin(value);
}

export interface StudioWebTransportRealtimeAdapterFactoryOptions {
  readonly providerId: string;
  readonly realtimeOrigin: string;
  /** https origin. 방 경로는 WebSocket 방 URL의 경로를 그대로 옮긴다. */
  readonly webTransportEndpoint: string;
  readonly datagramCursorLane?: boolean;
  readonly createTransport?: StudioWebTransportFactory;
  readonly clientSupported?: () => boolean;
  readonly spatialPoseActorId?: number;
  readonly onSpatialPoseDatagram?: (pose: StudioSpatialPoseDatagram) => void;
}

export function createStudioWebTransportRealtimeAdapterFactory(
  options: StudioWebTransportRealtimeAdapterFactoryOptions,
): StudioRealtimeProviderAdapterFactory {
  const inner = createStudioCloudflareRealtimeAdapterFactory({
    providerId: options.providerId,
    realtimeOrigin: options.realtimeOrigin,
    createWebSocket: createStudioWebTransportSocketFactory({
      endpoint: options.webTransportEndpoint,
      datagramCursorLane: options.datagramCursorLane ?? false,
      createTransport: options.createTransport,
      spatialPoseActorId: options.spatialPoseActorId,
      onSpatialPoseDatagram: options.onSpatialPoseDatagram,
    }),
  });
  const clientSupported =
    options.clientSupported ?? studioWebTransportClientSupported;
  return Object.freeze({
    descriptor: inner.descriptor,
    create: () => {
      if (!clientSupported()) {
        throw new StudioRealtimeProviderFallbackRequiredError(
          options.providerId,
        );
      }
      return inner.create();
    },
  });
}

export interface StudioRealtimeAdapterFactoriesOptions {
  readonly providerId: string;
  readonly realtimeOrigin: string;
  /** 설정된 경우에만 WebTransport 우선 · WebSocket 자동 폴백 어댑터를 구성한다. */
  readonly webTransportEndpoint?: string;
  readonly datagramCursorLane?: boolean;
  readonly createTransport?: StudioWebTransportFactory;
  readonly createWebSocket?: StudioCloudflareRealtimeWebSocketFactory;
  readonly clientSupported?: () => boolean;
  readonly spatialPoseActorId?: number;
  readonly onSpatialPoseDatagram?: (pose: StudioSpatialPoseDatagram) => void;
}

function createAbortError(): Error {
  if (typeof DOMException === "function") {
    return new DOMException("The operation was aborted.", "AbortError");
  }
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function createWebTransportWithWebSocketFallbackFactory(
  options: StudioRealtimeAdapterFactoriesOptions & {
    readonly webTransportEndpoint: string;
  },
): StudioRealtimeProviderAdapterFactory {
  const wsFactory = createStudioCloudflareRealtimeAdapterFactory({
    providerId: options.providerId,
    realtimeOrigin: options.realtimeOrigin,
    createWebSocket: options.createWebSocket,
  });
  const wtFactory = createStudioWebTransportRealtimeAdapterFactory({
    providerId: options.providerId,
    realtimeOrigin: options.realtimeOrigin,
    webTransportEndpoint: options.webTransportEndpoint,
    datagramCursorLane: options.datagramCursorLane,
    createTransport: options.createTransport,
    clientSupported: options.clientSupported,
    spatialPoseActorId: options.spatialPoseActorId,
    onSpatialPoseDatagram: options.onSpatialPoseDatagram,
  });
  const clientSupported =
    options.clientSupported ?? studioWebTransportClientSupported;

  return Object.freeze({
    descriptor: wsFactory.descriptor,
    create: (): StudioRealtimeProviderAdapter => {
      let active: StudioRealtimeProviderAdapter | null = null;
      let inFlight: StudioRealtimeProviderAdapter | null = null;
      let closed = false;
      return {
        descriptor: wsFactory.descriptor,
        async connect(request, ticket, handlers, signal) {
          if (closed || signal.aborted) {
            throw createAbortError();
          }
          if (clientSupported()) {
            let wtAdapter: StudioRealtimeProviderAdapter | null = null;
            try {
              wtAdapter = await wtFactory.create();
              if (closed || signal.aborted) {
                await Promise.resolve(wtAdapter.close()).catch(() => undefined);
                throw createAbortError();
              }
              inFlight = wtAdapter;
              let promoted = false;
              const hello = await wtAdapter.connect(
                request,
                ticket,
                {
                  onEvent: (event) => {
                    if (promoted && !closed) handlers.onEvent(event);
                  },
                  onDisconnect: (reason) => {
                    if (promoted && !closed) handlers.onDisconnect(reason);
                  },
                },
                signal,
              );
              if (closed || signal.aborted) {
                if (inFlight === wtAdapter) inFlight = null;
                await Promise.resolve(wtAdapter.close()).catch(() => undefined);
                throw createAbortError();
              }
              promoted = true;
              if (inFlight === wtAdapter) inFlight = null;
              active = wtAdapter;
              return hello;
            } catch (error) {
              if (inFlight === wtAdapter) inFlight = null;
              await Promise.resolve(wtAdapter?.close()).catch(() => undefined);
              if (
                closed ||
                signal.aborted ||
                (error instanceof Error && error.name === "AbortError")
              ) {
                throw closed || signal.aborted ? createAbortError() : error;
              }
            }
          }
          if (closed || signal.aborted) {
            throw createAbortError();
          }
          let wsAdapter: StudioRealtimeProviderAdapter | null = null;
          try {
            wsAdapter = await wsFactory.create();
            if (closed || signal.aborted) {
              await Promise.resolve(wsAdapter.close()).catch(() => undefined);
              throw createAbortError();
            }
            inFlight = wsAdapter;
            let promoted = false;
            const hello = await wsAdapter.connect(
              request,
              ticket,
              {
                onEvent: (event) => {
                  if (promoted && !closed) handlers.onEvent(event);
                },
                onDisconnect: (reason) => {
                  if (promoted && !closed) handlers.onDisconnect(reason);
                },
              },
              signal,
            );
            if (closed || signal.aborted) {
              if (inFlight === wsAdapter) inFlight = null;
              await Promise.resolve(wsAdapter.close()).catch(() => undefined);
              throw createAbortError();
            }
            promoted = true;
            if (inFlight === wsAdapter) inFlight = null;
            active = wsAdapter;
            return hello;
          } catch (error) {
            if (inFlight === wsAdapter) inFlight = null;
            await Promise.resolve(wsAdapter?.close()).catch(() => undefined);
            if (closed || signal.aborted) {
              throw createAbortError();
            }
            throw error;
          }
        },
        publish(event, signal) {
          if (!active) {
            return Promise.reject(
              new StudioRealtimeProviderFallbackRequiredError(options.providerId),
            );
          }
          return active.publish(event, signal);
        },
        async close() {
          closed = true;
          const targets = [active, inFlight].filter(
            (item): item is StudioRealtimeProviderAdapter => item !== null,
          );
          active = null;
          inFlight = null;
          for (const target of targets) {
            await Promise.resolve(target.close()).catch(() => undefined);
          }
        },
      };
    },
  });
}

/**
 * 세션의 제공자 체인을 만든다.
 * - `webTransportEndpoint` 미설정: 기존 WebSocket 단일 어댑터.
 * - `webTransportEndpoint` 설정: 단일 `providerId` 안에서 WebTransport를 먼저 시도하고
 *   미지원 또는 핸드셰이크 실패 시 동일 티켓으로 WebSocket에 자동 폴백하는 복합 어댑터.
 */
export function createStudioRealtimeAdapterFactories(
  options: StudioRealtimeAdapterFactoriesOptions,
): StudioRealtimeProviderAdapterFactory[] {
  if (options.webTransportEndpoint) {
    return [
      createWebTransportWithWebSocketFallbackFactory({
        ...options,
        webTransportEndpoint: options.webTransportEndpoint,
      }),
    ];
  }
  return [
    createStudioCloudflareRealtimeAdapterFactory({
      providerId: options.providerId,
      realtimeOrigin: options.realtimeOrigin,
      createWebSocket: options.createWebSocket,
    }),
  ];
}
