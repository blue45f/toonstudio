import {
  parseStudioRealtimeInboundEvent,
  STUDIO_REALTIME_WORKLOADS,
  type StudioRealtimeInboundEvent,
  type StudioRealtimeOutboundEvent,
  type StudioRealtimeProviderHello,
  type StudioRealtimePublishAck,
  type StudioRealtimeScope,
  type StudioRealtimeWorkload,
} from "../studio-realtime-provider-protocol";
import { sha256HexPortable } from "../studio-sha256";
import {
  StudioRealtimeProviderUnavailableError,
  type StudioRealtimeProviderStatus,
} from "./realtime-provider-runtime";
import { StudioMultiWindowFrameBatcher, type StudioMultiWindowFrame } from "./studio-multiwindow-frame-batcher";
import {
  StudioMultiWindowLeaderElection,
  type StudioMultiWindowChannelLike,
  type StudioMultiWindowLeadershipState,
  type StudioMultiWindowLifecycleTarget,
  type StudioMultiWindowLockManagerLike,
} from "./studio-multiwindow-leader-election";

import type { StudioRealtimeWorkloadStatus } from "./realtime-workload-coordinator";
import type { StudioLiveTransportContext } from "./studio-live-collaboration-transport";

/**
 * 같은 브라우저의 여러 Studio 창이 실시간 공급자(Cloudflare Durable Object) WebSocket을 하나만 쓰게 한다.
 *
 * - 리더 창만 내부 코디네이터를 만들고 `ws_ticket`을 발급받아 업스트림 소켓을 연다. 팔로워 창은 티켓을
 *   요청하지 않는다(창마다 티켓·소켓을 열던 N배 연결·무료 한도 소모 제거).
 * - 리더는 받은 이벤트와 작업별 연결 상태를 16ms 프레임으로 묶어 `BroadcastChannel`로 팔로워에 전한다.
 * - 팔로워의 송신은 `isReady=false`로 각 창의 기본(primary) 전송으로 남긴다. 공급자 프로토콜은 발신
 *   세션과 티켓 세션이 같아야 하고 작업별 순번이 세션 단위라, 다른 창 이벤트를 리더 세션으로 대신 보내면
 *   신원·순번 계약이 깨진다.
 * - 리더 창이 닫히거나 멈추면 선출이 다음 창을 리더로 올리고, 새 리더가 자기 티켓으로 다시 연결한다.
 */

export interface StudioRealtimeCoordinatorLike {
  connect(): Promise<readonly PromiseSettledResult<StudioRealtimeProviderHello>[]>;
  dispose(): Promise<void>;
  isReady(workload: StudioRealtimeWorkload): boolean;
  publish(event: StudioRealtimeOutboundEvent, signal?: AbortSignal): Promise<StudioRealtimePublishAck>;
  subscribe(listener: (event: StudioRealtimeInboundEvent) => void): () => void;
  subscribeStatus(listener: (status: StudioRealtimeWorkloadStatus) => void): () => void;
}

export interface StudioMultiWindowRealtimeRelayOptions {
  readonly scope: StudioRealtimeScope;
  readonly windowId: string;
  readonly createLeaderCoordinator: () => StudioRealtimeCoordinatorLike;
  readonly createChannel: (name: string) => StudioMultiWindowChannelLike;
  readonly locks?: StudioMultiWindowLockManagerLike | null;
  readonly lifecycle?: StudioMultiWindowLifecycleTarget | null;
  readonly frameIntervalMs?: number;
  readonly heartbeatMs?: number;
  readonly leaderTimeoutMs?: number;
  readonly electionWindowMs?: number;
  readonly now?: () => number;
  readonly setTimeout?: (handler: () => void, delay: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
}

type RelayFrame = StudioMultiWindowFrame<StudioRealtimeInboundEvent, StudioRealtimeWorkloadStatus>;

const RELAY_PROTOCOL = "toonstudio-multiwindow-realtime-relay-v1";
const TEXT_ENCODER = new TextEncoder();
const WORKLOADS: ReadonlySet<string> = new Set(STUDIO_REALTIME_WORKLOADS);

/** 작업·방 식별자가 출처 전역 이름(BroadcastChannel·Web Locks)에 그대로 드러나지 않게 해시한다. */
export function studioMultiWindowRoomKey(scope: StudioRealtimeScope): string {
  return sha256HexPortable(TEXT_ENCODER.encode(`${scope.workId}\u0000${scope.roomId}`)).slice(0, 40);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRelayedProviderStatus(value: unknown): StudioRealtimeProviderStatus | null {
  if (!isRecord(value) || !Number.isSafeInteger(value.attempt) || (value.attempt as number) < 0) return null;
  const attempt = value.attempt as number;
  const providerId = typeof value.providerId === "string" ? value.providerId : null;
  if (value.providerId !== null && typeof value.providerId !== "string") return null;
  switch (value.state) {
    case "idle":
      return { state: "idle", providerId: null, attempt: 0 };
    case "connecting":
      return { state: "connecting", providerId, attempt };
    case "reconnecting":
      return { state: "reconnecting", providerId, attempt };
    case "ready":
      return providerId === null ? null : { state: "ready", providerId, attempt };
    case "waiting":
      return typeof value.retryInMs === "number" && Number.isFinite(value.retryInMs)
        ? { state: "waiting", providerId: null, attempt, retryInMs: value.retryInMs }
        : null;
    case "revoked":
      return { state: "revoked", providerId, attempt };
    case "disposed":
      return { state: "disposed", providerId: null, attempt };
    default:
      return null;
  }
}

function parseRelayedWorkloadStatus(value: unknown): StudioRealtimeWorkloadStatus | null {
  if (!isRecord(value) || typeof value.routeId !== "string" || typeof value.workload !== "string") return null;
  if (!WORKLOADS.has(value.workload)) return null;
  const status = parseRelayedProviderStatus(value.status);
  return status ? { routeId: value.routeId, workload: value.workload as StudioRealtimeWorkload, status } : null;
}

export class StudioMultiWindowRealtimeRelay implements StudioRealtimeCoordinatorLike {
  private readonly options: StudioMultiWindowRealtimeRelayOptions;
  private readonly election: StudioMultiWindowLeaderElection;
  private readonly channel: StudioMultiWindowChannelLike;
  private readonly eventListeners = new Set<(event: StudioRealtimeInboundEvent) => void>();
  private readonly statusListeners = new Set<(status: StudioRealtimeWorkloadStatus) => void>();
  private readonly statuses = new Map<StudioRealtimeWorkload, StudioRealtimeWorkloadStatus>();
  private inner: StudioRealtimeCoordinatorLike | null = null;
  private upstreamConnect: Promise<readonly PromiseSettledResult<StudioRealtimeProviderHello>[]> | null = null;
  private innerUnsubscribers: Array<() => void> = [];
  private batcher: StudioMultiWindowFrameBatcher<StudioRealtimeInboundEvent, StudioRealtimeWorkloadStatus> | null = null;
  private connectRequested = false;
  private disposed = false;
  private followedLeader: string | null = null;
  private readonly unsubscribeElection: () => void;
  private readonly onRelayMessage = (event: MessageEvent<unknown>) => this.receive(event.data);

  constructor(options: StudioMultiWindowRealtimeRelayOptions) {
    this.options = options;
    const roomKey = studioMultiWindowRoomKey(options.scope);
    this.election = new StudioMultiWindowLeaderElection({
      channelName: `toonstudio-studio-realtime-leader:${roomKey}`,
      windowId: options.windowId,
      createChannel: options.createChannel,
      ...(options.locks === undefined ? {} : { locks: options.locks }),
      ...(options.lifecycle === undefined ? {} : { lifecycle: options.lifecycle }),
      ...(options.heartbeatMs === undefined ? {} : { heartbeatMs: options.heartbeatMs }),
      ...(options.leaderTimeoutMs === undefined ? {} : { leaderTimeoutMs: options.leaderTimeoutMs }),
      ...(options.electionWindowMs === undefined ? {} : { electionWindowMs: options.electionWindowMs }),
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.setTimeout === undefined ? {} : { setTimeout: options.setTimeout }),
      ...(options.clearTimeout === undefined ? {} : { clearTimeout: options.clearTimeout }),
    });
    this.channel = options.createChannel(`toonstudio-studio-realtime-relay:${roomKey}`);
    this.channel.addEventListener("message", this.onRelayMessage);
    this.unsubscribeElection = this.election.subscribe((state) => this.onLeadership(state));
  }

  get leadership(): StudioMultiWindowLeadershipState {
    return this.election.current;
  }

  /** 업스트림 소켓을 가진 창인지(테스트·진단). */
  get holdsUpstream(): boolean {
    return this.inner !== null;
  }

  async connect(): Promise<readonly PromiseSettledResult<StudioRealtimeProviderHello>[]> {
    if (this.disposed) throw new DOMException("The operation was aborted.", "AbortError");
    this.connectRequested = true;
    const state = await this.election.start();
    if (this.disposed) throw new DOMException("The operation was aborted.", "AbortError");
    if (state.role !== "leader" || !this.inner) return [];
    this.upstreamConnect ??= this.inner.connect();
    return this.upstreamConnect;
  }

  isReady(workload: StudioRealtimeWorkload): boolean {
    return this.inner?.isReady(workload) ?? false;
  }

  publish(event: StudioRealtimeOutboundEvent, signal?: AbortSignal): Promise<StudioRealtimePublishAck> {
    if (this.disposed) return Promise.reject(new DOMException("The operation was aborted.", "AbortError"));
    return this.inner ? this.inner.publish(event, signal) : Promise.reject(new StudioRealtimeProviderUnavailableError());
  }

  subscribe(listener: (event: StudioRealtimeInboundEvent) => void): () => void {
    if (this.disposed) return () => undefined;
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  subscribeStatus(listener: (status: StudioRealtimeWorkloadStatus) => void): () => void {
    if (this.disposed) return () => undefined;
    this.statusListeners.add(listener);
    for (const status of this.statuses.values()) this.safeCall(listener, status);
    return () => this.statusListeners.delete(listener);
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribeElection();
    const inner = this.releaseUpstream();
    this.election.dispose();
    this.channel.removeEventListener("message", this.onRelayMessage);
    this.channel.close();
    this.eventListeners.clear();
    this.statusListeners.clear();
    this.statuses.clear();
    await inner?.dispose();
  }

  private safeCall<Value>(listener: (value: Value) => void, value: Value): void {
    try {
      listener(value);
    } catch {
      // One Studio surface cannot interrupt delivery to the remaining listeners.
    }
  }

  private emitEvent(event: StudioRealtimeInboundEvent): void {
    for (const listener of [...this.eventListeners]) this.safeCall(listener, event);
  }

  private emitStatus(status: StudioRealtimeWorkloadStatus): void {
    this.statuses.set(status.workload, status);
    for (const listener of [...this.statusListeners]) this.safeCall(listener, status);
  }

  private post(message: Record<string, unknown>): void {
    this.channel.postMessage({ protocol: RELAY_PROTOCOL, ...message });
  }

  private onLeadership(state: StudioMultiWindowLeadershipState): void {
    if (this.disposed) return;
    if (state.role === "leader") {
      this.followedLeader = null;
      this.acquireUpstream(state.epoch);
      return;
    }
    const released = this.releaseUpstream();
    if (released) void released.dispose();
    if (state.role === "pending") {
      this.markRelayUnavailable();
      return;
    }
    if (state.leaderId !== this.followedLeader) {
      this.followedLeader = state.leaderId;
      this.markRelayUnavailable();
      this.post({ type: "snapshot-request", from: this.options.windowId });
    }
  }

  /** 리더를 잃는 동안 소비자가 공급자 경로를 준비됨으로 오인하지 않게 한다. */
  private markRelayUnavailable(): void {
    for (const previous of [...this.statuses.values()]) {
      if (previous.status.state === "reconnecting") continue;
      this.emitStatus({ ...previous, status: { state: "reconnecting", providerId: null, attempt: previous.status.attempt } });
    }
  }

  private acquireUpstream(epoch: number): void {
    if (this.inner) return;
    const batcher = new StudioMultiWindowFrameBatcher<StudioRealtimeInboundEvent, StudioRealtimeWorkloadStatus>({
      post: (frame) => this.post({ type: "frame", leaderId: this.options.windowId, epoch, frame }),
      ...(this.options.frameIntervalMs === undefined ? {} : { intervalMs: this.options.frameIntervalMs }),
      ...(this.options.setTimeout === undefined ? {} : { setTimeout: this.options.setTimeout }),
      ...(this.options.clearTimeout === undefined ? {} : { clearTimeout: this.options.clearTimeout }),
    });
    const inner = this.options.createLeaderCoordinator();
    this.batcher = batcher;
    this.inner = inner;
    this.innerUnsubscribers = [
      inner.subscribe((event) => {
        this.emitEvent(event);
        void batcher.enqueue(event).catch(() => undefined);
      }),
      inner.subscribeStatus((status) => {
        this.emitStatus(status);
        batcher.setState(status.workload, status);
      }),
    ];
    if (this.connectRequested) {
      this.upstreamConnect = inner.connect();
      void this.upstreamConnect.catch(() => undefined);
    }
  }

  private releaseUpstream(): StudioRealtimeCoordinatorLike | null {
    const inner = this.inner;
    for (const unsubscribe of this.innerUnsubscribers) unsubscribe();
    this.innerUnsubscribers = [];
    this.batcher?.dispose();
    this.batcher = null;
    this.inner = null;
    this.upstreamConnect = null;
    return inner;
  }

  private receive(value: unknown): void {
    if (this.disposed || !isRecord(value) || value.protocol !== RELAY_PROTOCOL) return;
    if (value.type === "snapshot-request") {
      if (!this.inner || !this.batcher) return;
      for (const status of this.statuses.values()) this.batcher.setState(status.workload, status);
      this.batcher.flush();
      return;
    }
    if (value.type !== "frame" || this.inner) return;
    const leadership = this.election.current;
    if (leadership.role !== "follower" || value.leaderId !== leadership.leaderId || !isRecord(value.frame)) return;
    const frame = value.frame as Partial<RelayFrame>;
    for (const raw of Array.isArray(frame.messages) ? frame.messages : []) {
      const event = parseStudioRealtimeInboundEvent(raw, this.options.scope);
      if (event) this.emitEvent(event);
    }
    for (const raw of isRecord(frame.states) ? Object.values(frame.states) : []) {
      const status = parseRelayedWorkloadStatus(raw);
      if (status) this.emitStatus(status);
    }
  }
}

export type StudioMultiWindowCoordinatorWrapper = (
  context: StudioLiveTransportContext,
  scope: StudioRealtimeScope,
  create: () => StudioRealtimeCoordinatorLike,
) => StudioRealtimeCoordinatorLike;

/** 한 탭이 같은 방 전송을 잠시 둘 열 수 있으므로(React 재마운트) 창 ID는 중계 인스턴스마다 고유하다. */
function uniqueWindowId(sessionId: string): string {
  const suffix = typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${sessionId}:${suffix}`;
}

function browserLockManager(): StudioMultiWindowLockManagerLike | null {
  const locks = globalThis.navigator?.locks;
  return locks && typeof locks.request === "function" ? locks : null;
}

/**
 * 브라우저(창·`BroadcastChannel`이 있는 환경)에서만 멀티 윈도우 중계를 켠다. Web Locks가 있으면 그것으로
 * 리더를 중재하고, 없으면 `BroadcastChannel` 심장 박동 선출을 쓴다. 비브라우저 런타임은 기존 경로 그대로다.
 */
export function resolveBrowserMultiWindowCoordinatorWrapper(): StudioMultiWindowCoordinatorWrapper | null {
  if (typeof window === "undefined" || typeof globalThis.BroadcastChannel !== "function") return null;
  return (context, scope, create) => new StudioMultiWindowRealtimeRelay({
    scope,
    windowId: uniqueWindowId(context.participant.sessionId),
    createLeaderCoordinator: create,
    createChannel: (name) => new globalThis.BroadcastChannel(name),
    locks: browserLockManager(),
    lifecycle: window,
  });
}
