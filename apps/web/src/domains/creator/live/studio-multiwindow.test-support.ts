import type {
  StudioMultiWindowChannelLike,
  StudioMultiWindowLockManagerLike,
} from "./studio-multiwindow-leader-election";

/**
 * 같은 브라우저 창들의 `BroadcastChannel`·Web Locks를 한 프로세스에서 재현하는 테스트 하네스.
 * 전달은 실제처럼 비동기(마이크로태스크)이고 구조화 복제를 거치며, 보낸 창 자신에게는 돌아오지 않는다.
 */
export class StudioMultiWindowChannelHub {
  private readonly channels = new Set<MemoryChannel>();
  readonly posted: Array<{ readonly name: string; readonly value: unknown }> = [];

  create = (name: string): StudioMultiWindowChannelLike => {
    const channel = new MemoryChannel(this, name);
    this.channels.add(channel);
    return channel;
  };

  /** 탭 강제 종료: 정리 코드 없이 해당 창 채널이 사라진다. */
  crash(channels: readonly StudioMultiWindowChannelLike[]): void {
    for (const channel of channels) {
      if (channel instanceof MemoryChannel) {
        channel.closed = true;
        this.channels.delete(channel);
      }
    }
  }

  deliver(sender: MemoryChannel, value: unknown): void {
    this.posted.push({ name: sender.name, value });
    const copy = structuredClone(value);
    for (const channel of [...this.channels]) {
      if (channel === sender || channel.name !== sender.name || channel.closed) continue;
      queueMicrotask(() => channel.dispatch(copy));
    }
  }

  remove(channel: MemoryChannel): void {
    this.channels.delete(channel);
  }
}

class MemoryChannel implements StudioMultiWindowChannelLike {
  private readonly listeners = new Set<(event: MessageEvent<unknown>) => void>();
  closed = false;

  constructor(private readonly hub: StudioMultiWindowChannelHub, readonly name: string) {}

  postMessage(value: unknown): void {
    if (this.closed) throw new Error("channel closed");
    this.hub.deliver(this, value);
  }

  addEventListener(_type: "message", listener: (event: MessageEvent<unknown>) => void): void {
    this.listeners.add(listener);
  }

  removeEventListener(_type: "message", listener: (event: MessageEvent<unknown>) => void): void {
    this.listeners.delete(listener);
  }

  dispatch(data: unknown): void {
    if (this.closed) return;
    for (const listener of [...this.listeners]) listener({ data } as MessageEvent<unknown>);
  }

  close(): void {
    this.closed = true;
    this.listeners.clear();
    this.hub.remove(this);
  }
}

interface LockWaiter {
  readonly callback: (lock: unknown) => Promise<unknown>;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: unknown) => void;
  readonly signal: AbortSignal | undefined;
}

/** 이름별 배타 Web Lock. 보유 콜백의 약속이 끝나야(창 종료 포함) 다음 대기자에게 넘어간다. */
export class StudioMultiWindowMemoryLocks implements StudioMultiWindowLockManagerLike {
  private readonly held = new Map<string, LockWaiter>();
  private readonly queues = new Map<string, LockWaiter[]>();
  private readonly holders = new Map<string, () => void>();

  request(
    name: string,
    options: { readonly mode: "exclusive"; readonly signal?: AbortSignal },
    callback: (lock: unknown) => Promise<unknown>,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const waiter: LockWaiter = { callback, resolve, reject, signal: options.signal };
      options.signal?.addEventListener("abort", () => {
        const queue = this.queues.get(name) ?? [];
        const index = queue.indexOf(waiter);
        if (index >= 0) {
          queue.splice(index, 1);
          reject(new DOMException("aborted", "AbortError"));
        }
      }, { once: true });
      const queue = this.queues.get(name) ?? [];
      queue.push(waiter);
      this.queues.set(name, queue);
      this.pump(name);
    });
  }

  holderCount(name: string): number {
    return this.held.has(name) ? 1 : 0;
  }

  /** 탭 강제 종료: 브라우저가 보유 잠금을 풀어 준다. */
  releaseHeldBy(name: string): void {
    this.holders.get(name)?.();
  }

  private pump(name: string): void {
    if (this.held.has(name)) return;
    const next = this.queues.get(name)?.shift();
    if (!next) return;
    this.held.set(name, next);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.held.delete(name);
      this.holders.delete(name);
      queueMicrotask(() => this.pump(name));
    };
    this.holders.set(name, release);
    Promise.resolve()
      .then(() => next.callback({ name }))
      .then((value) => {
        release();
        next.resolve(value);
      }, (error: unknown) => {
        release();
        next.reject(error);
      });
  }
}
