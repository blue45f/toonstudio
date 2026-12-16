/**
 * 같은 브라우저 안 여러 Studio 창 중 리더 하나를 고른다.
 *
 * - Web Locks가 있으면 그것이 권위다. 리더는 배타 잠금을 쥔 동안만 리더이고, 탭이 닫히거나 멈추면 브라우저가
 *   잠금을 풀어 대기열의 다음 창이 즉시 리더가 된다(분할 뇌 없음). `BroadcastChannel`은 누가 리더인지
 *   알리는 통로로만 쓴다.
 * - Web Locks가 없으면 `BroadcastChannel` 심장 박동 선출로 대신한다: 리더 공지가 없으면 후보 선언(claim)을
 *   하고, 선출 창 동안 더 작은 창 ID의 후보가 없을 때 리더가 된다. 팔로워는 `leaderTimeoutMs` 동안 박동이
 *   없으면 재선출하고, 두 리더가 마주치면 (epoch 큰 쪽 → 창 ID 작은 쪽) 하나만 남는다.
 * - 정상 종료(dispose·pagehide)는 `resign`을 알려 팔로워가 박동 타임아웃을 기다리지 않게 한다.
 */

export type StudioMultiWindowRole = "pending" | "leader" | "follower";

export interface StudioMultiWindowChannelLike {
  postMessage(value: unknown): void;
  addEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  removeEventListener(type: "message", listener: (event: MessageEvent<unknown>) => void): void;
  close(): void;
}

export interface StudioMultiWindowLockManagerLike {
  request(
    name: string,
    options: { readonly mode: "exclusive"; readonly signal?: AbortSignal },
    callback: (lock: unknown) => Promise<unknown>,
  ): Promise<unknown>;
}

export interface StudioMultiWindowLifecycleTarget {
  addEventListener(type: "pagehide", listener: () => void): void;
  removeEventListener(type: "pagehide", listener: () => void): void;
}

export interface StudioMultiWindowLeadershipState {
  readonly role: StudioMultiWindowRole;
  readonly leaderId: string | null;
  readonly epoch: number;
}

export interface StudioMultiWindowLeaderElectionOptions {
  readonly channelName: string;
  readonly windowId: string;
  readonly createChannel: (name: string) => StudioMultiWindowChannelLike;
  readonly locks?: StudioMultiWindowLockManagerLike | null;
  readonly lifecycle?: StudioMultiWindowLifecycleTarget | null;
  readonly heartbeatMs?: number;
  readonly leaderTimeoutMs?: number;
  readonly electionWindowMs?: number;
  readonly now?: () => number;
  readonly setTimeout?: (handler: () => void, delay: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
}

type ElectionMessage =
  | { readonly type: "hello"; readonly from: string }
  | { readonly type: "claim"; readonly from: string; readonly epoch: number }
  | { readonly type: "leader"; readonly from: string; readonly epoch: number }
  | { readonly type: "resign"; readonly from: string; readonly epoch: number };

const ELECTION_PROTOCOL = "toonstudio-multiwindow-election-v1";

function parseElectionMessage(value: unknown): ElectionMessage | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (record.protocol !== ELECTION_PROTOCOL || typeof record.from !== "string" || record.from.length === 0) return null;
  if (record.type === "hello") return { type: "hello", from: record.from };
  if (!Number.isSafeInteger(record.epoch) || (record.epoch as number) < 0) return null;
  const epoch = record.epoch as number;
  if (record.type === "claim" || record.type === "leader" || record.type === "resign") {
    return { type: record.type, from: record.from, epoch };
  }
  return null;
}

export class StudioMultiWindowLeaderElection {
  private readonly options: StudioMultiWindowLeaderElectionOptions;
  private readonly channel: StudioMultiWindowChannelLike;
  private readonly listeners = new Set<(state: StudioMultiWindowLeadershipState) => void>();
  private readonly heartbeatMs: number;
  private readonly leaderTimeoutMs: number;
  private readonly electionWindowMs: number;
  private readonly now: () => number;
  private readonly scheduleTimeout: (handler: () => void, delay: number) => unknown;
  private readonly cancelTimeout: (handle: unknown) => void;
  private state: StudioMultiWindowLeadershipState = { role: "pending", leaderId: null, epoch: 0 };
  private lastLeaderSeenAt = 0;
  private heartbeatTimer: unknown = null;
  private watchdogTimer: unknown = null;
  private electionTimer: unknown = null;
  private lowestRivalClaim: string | null = null;
  private lockAbort: AbortController | null = null;
  private releaseLock: (() => void) | null = null;
  private started = false;
  private disposed = false;
  /** Web Locks가 실제로 중재 중인지. 잠금 요청이 실패하면 심장 박동 선출로 내려간다. */
  private lockMode = false;
  private readonly decided: Promise<StudioMultiWindowLeadershipState>;
  private resolveDecided: (state: StudioMultiWindowLeadershipState) => void = () => undefined;
  private readonly onMessage = (event: MessageEvent<unknown>) => this.receive(parseElectionMessage(event.data));
  private readonly onPageHide = () => this.dispose();

  constructor(options: StudioMultiWindowLeaderElectionOptions) {
    this.options = options;
    this.heartbeatMs = Math.max(50, options.heartbeatMs ?? 1_000);
    this.leaderTimeoutMs = Math.max(this.heartbeatMs * 2, options.leaderTimeoutMs ?? 3_000);
    this.electionWindowMs = Math.max(10, options.electionWindowMs ?? 120);
    this.now = options.now ?? Date.now;
    this.scheduleTimeout = options.setTimeout ?? ((handler, delay) => globalThis.setTimeout(handler, delay));
    this.cancelTimeout = options.clearTimeout
      ?? ((handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>));
    this.channel = options.createChannel(options.channelName);
    this.decided = new Promise((resolve) => {
      this.resolveDecided = resolve;
    });
  }

  get current(): StudioMultiWindowLeadershipState {
    return this.state;
  }

  get windowId(): string {
    return this.options.windowId;
  }

  /** 첫 역할 결정(리더 또는 팔로워)까지 기다린다. */
  start(): Promise<StudioMultiWindowLeadershipState> {
    if (this.disposed) return Promise.resolve(this.state);
    if (this.started) return this.decided;
    this.started = true;
    this.channel.addEventListener("message", this.onMessage);
    this.options.lifecycle?.addEventListener("pagehide", this.onPageHide);
    this.post({ type: "hello", from: this.options.windowId });
    if (this.options.locks) this.requestLock(this.options.locks);
    else this.scheduleElection();
    return this.decided;
  }

  subscribe(listener: (state: StudioMultiWindowLeadershipState) => void): () => void {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 리더라면 자리를 내놓고(팔로워가 즉시 재선출) 모든 자원을 정리한다. */
  dispose(): void {
    if (this.disposed) return;
    const wasLeader = this.state.role === "leader";
    this.disposed = true;
    if (wasLeader) this.post({ type: "resign", from: this.options.windowId, epoch: this.state.epoch });
    for (const timer of [this.heartbeatTimer, this.watchdogTimer, this.electionTimer]) {
      if (timer !== null) this.cancelTimeout(timer);
    }
    this.heartbeatTimer = this.watchdogTimer = this.electionTimer = null;
    this.releaseLock?.();
    this.lockAbort?.abort();
    this.options.lifecycle?.removeEventListener("pagehide", this.onPageHide);
    this.channel.removeEventListener("message", this.onMessage);
    this.channel.close();
    this.listeners.clear();
  }

  private post(message: ElectionMessage): void {
    try {
      this.channel.postMessage({ protocol: ELECTION_PROTOCOL, ...message });
    } catch {
      // A closed channel only happens during teardown; the lock/heartbeat path still converges.
    }
  }

  private setState(next: StudioMultiWindowLeadershipState): void {
    const previous = this.state;
    this.state = next;
    if (next.role !== "pending") this.resolveDecided(next);
    if (previous.role === next.role && previous.leaderId === next.leaderId && previous.epoch === next.epoch) return;
    for (const listener of [...this.listeners]) {
      try {
        listener(next);
      } catch {
        // A consumer failure must not desynchronize the election state machine.
      }
    }
  }

  private requestLock(locks: StudioMultiWindowLockManagerLike): void {
    this.lockAbort = new AbortController();
    const fallback = () => {
      // AbortError on dispose. Any other failure falls back to heartbeat election.
      this.lockMode = false;
      if (!this.disposed && this.state.role !== "leader") this.scheduleElection();
    };
    this.lockMode = true;
    try {
      void locks.request(this.options.channelName, { mode: "exclusive", signal: this.lockAbort.signal }, () => {
        if (this.disposed) return Promise.resolve();
        this.becomeLeader();
        return new Promise<void>((resolve) => {
          this.releaseLock = resolve;
        });
      }).catch(fallback);
    } catch {
      fallback();
    }
  }

  private becomeLeader(): void {
    if (this.disposed) return;
    this.cancelElection();
    if (this.watchdogTimer !== null) this.cancelTimeout(this.watchdogTimer);
    this.watchdogTimer = null;
    this.setState({ role: "leader", leaderId: this.options.windowId, epoch: this.state.epoch + 1 });
    this.announce();
  }

  private announce(): void {
    if (this.disposed || this.state.role !== "leader") return;
    this.post({ type: "leader", from: this.options.windowId, epoch: this.state.epoch });
    this.heartbeatTimer = this.scheduleTimeout(() => {
      this.heartbeatTimer = null;
      this.announce();
    }, this.heartbeatMs);
  }

  private followLeader(leaderId: string, epoch: number): void {
    this.cancelElection();
    this.lastLeaderSeenAt = this.now();
    this.setState({ role: "follower", leaderId, epoch });
    this.armWatchdog();
  }

  private armWatchdog(): void {
    // Web Locks가 중재하면 리더 소멸은 잠금 이양으로 드러난다. 백그라운드 탭 타이머 지연으로 늦은 박동을
    // 리더 소멸로 오인해 중계를 끊지 않도록 감시 타이머를 두지 않는다.
    if (this.watchdogTimer !== null || this.disposed || this.lockMode) return;
    this.watchdogTimer = this.scheduleTimeout(() => {
      this.watchdogTimer = null;
      if (this.disposed || this.state.role !== "follower") return;
      if (this.now() - this.lastLeaderSeenAt >= this.leaderTimeoutMs) this.handleLeaderLoss();
      else this.armWatchdog();
    }, this.leaderTimeoutMs);
  }

  private handleLeaderLoss(): void {
    this.setState({ role: "pending", leaderId: null, epoch: this.state.epoch });
    // With Web Locks the queued request is granted automatically once the old holder is gone.
    if (!this.lockMode) this.scheduleElection();
  }

  private cancelElection(): void {
    if (this.electionTimer !== null) this.cancelTimeout(this.electionTimer);
    this.electionTimer = null;
    this.lowestRivalClaim = null;
  }

  /** 심장 박동 선출: 선출 창 동안 리더 공지가 없으면 후보 선언, 다음 창에서 더 작은 후보가 없으면 리더. */
  private scheduleElection(): void {
    if (this.disposed || this.electionTimer !== null || this.state.role === "leader") return;
    this.lowestRivalClaim = null;
    this.electionTimer = this.scheduleTimeout(() => {
      this.electionTimer = null;
      if (this.disposed || this.state.role !== "pending") return;
      this.post({ type: "claim", from: this.options.windowId, epoch: this.state.epoch });
      this.electionTimer = this.scheduleTimeout(() => {
        this.electionTimer = null;
        if (this.disposed || this.state.role !== "pending") return;
        if (this.lowestRivalClaim !== null && this.lowestRivalClaim < this.options.windowId) {
          this.lowestRivalClaim = null;
          this.scheduleElection();
          return;
        }
        this.becomeLeader();
      }, this.electionWindowMs);
    }, this.electionWindowMs);
  }

  private receive(message: ElectionMessage | null): void {
    if (!message || this.disposed || message.from === this.options.windowId) return;
    switch (message.type) {
      case "hello":
        if (this.state.role === "leader") this.post({ type: "leader", from: this.options.windowId, epoch: this.state.epoch });
        return;
      case "claim":
        if (this.state.role === "leader") {
          this.post({ type: "leader", from: this.options.windowId, epoch: this.state.epoch });
        } else if (this.lowestRivalClaim === null || message.from < this.lowestRivalClaim) {
          this.lowestRivalClaim = message.from;
        }
        return;
      case "leader":
        this.receiveLeader(message.from, message.epoch);
        return;
      case "resign":
        if (this.state.leaderId === message.from) this.handleLeaderLoss();
        return;
    }
  }

  private receiveLeader(from: string, epoch: number): void {
    if (this.state.role === "leader") {
      // Heartbeat split-brain only (Web Locks never grants two holders): higher epoch, then lower id wins.
      const yields = epoch > this.state.epoch || (epoch === this.state.epoch && from < this.options.windowId);
      if (!yields || this.lockMode) return;
      if (this.heartbeatTimer !== null) this.cancelTimeout(this.heartbeatTimer);
      this.heartbeatTimer = null;
      this.followLeader(from, epoch);
      return;
    }
    if (this.state.role === "follower" && this.state.leaderId === from) {
      this.lastLeaderSeenAt = this.now();
      return;
    }
    if (this.state.role === "follower" && epoch < this.state.epoch) return;
    this.followLeader(from, epoch);
  }
}
