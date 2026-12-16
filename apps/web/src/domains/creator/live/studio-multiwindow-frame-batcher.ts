/**
 * 16ms(한 화면 프레임) 단위 창 간 메시지 묶음.
 *
 * 같은 브라우저의 여러 Studio 창은 `BroadcastChannel`로 CRDT 델타·실시간 이벤트·미리보기 상태를 주고받는다.
 * 메시지마다 `postMessage`(구조화 복제 + 수신 창 태스크 1개)를 쓰면 빠른 획에서 초당 수백 번 깨어난다.
 * 이 배처는 한 프레임 동안 모인 메시지를 순서대로 한 번에 보내고, 키별 상태(미리보기·연결 상태)는 마지막
 * 값만 남긴다(latest-wins). 메시지별 완료 약속(Promise)은 실제 전송 뒤에만 이행되고, 프레임 전송이 실패하면
 * 메시지를 하나씩 다시 보내 실패한 것만 거절한다 — 기존 "보내지 못하면 거절" 계약을 지킨다.
 */

export const STUDIO_MULTIWINDOW_FRAME_INTERVAL_MS = 16;
const DEFAULT_MAX_MESSAGES_PER_FRAME = 256;

/**
 * 숨겨진 탭의 타이머는 최소 1초로 묶인다. 리더 탭이 백그라운드여도 팔로워 창이 1초씩 늦지 않게
 * 숨김 상태에서는 프레임을 기다리지 않고 바로 보낸다(BroadcastChannel 전달 자체는 지연되지 않는다).
 */
export function isStudioDocumentHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

export interface StudioMultiWindowFrame<Message, State> {
  readonly sequence: number;
  readonly messages: readonly Message[];
  readonly states: Readonly<Record<string, State>>;
}

export interface StudioMultiWindowFrameBatcherOptions<Message, State> {
  readonly post: (frame: StudioMultiWindowFrame<Message, State>) => void;
  /** 프레임 전송이 실패했을 때 메시지 단위 재전송. 없으면 프레임 전체를 거절한다. */
  readonly postSingle?: (message: Message) => void;
  readonly intervalMs?: number;
  readonly maxMessagesPerFrame?: number;
  /** 참이면 프레임 타이머 없이 즉시 보낸다. 기본값은 {@link isStudioDocumentHidden}. */
  readonly flushImmediately?: () => boolean;
  readonly setTimeout?: (handler: () => void, delay: number) => unknown;
  readonly clearTimeout?: (handle: unknown) => void;
}

interface PendingMessage<Message> {
  readonly message: Message;
  readonly resolve: () => void;
  readonly reject: (error: Error) => void;
}

export class StudioMultiWindowFrameBatcher<Message, State = never> {
  private readonly options: StudioMultiWindowFrameBatcherOptions<Message, State>;
  private readonly intervalMs: number;
  private readonly maxMessages: number;
  private readonly scheduleTimeout: (handler: () => void, delay: number) => unknown;
  private readonly cancelTimeout: (handle: unknown) => void;
  private pending: PendingMessage<Message>[] = [];
  private states = new Map<string, State>();
  private timer: unknown = null;
  private sequence = 0;
  private disposed = false;

  constructor(options: StudioMultiWindowFrameBatcherOptions<Message, State>) {
    this.options = options;
    this.intervalMs = Math.max(0, Math.trunc(options.intervalMs ?? STUDIO_MULTIWINDOW_FRAME_INTERVAL_MS));
    this.maxMessages = Math.max(1, Math.trunc(options.maxMessagesPerFrame ?? DEFAULT_MAX_MESSAGES_PER_FRAME));
    this.scheduleTimeout = options.setTimeout ?? ((handler, delay) => globalThis.setTimeout(handler, delay));
    this.cancelTimeout = options.clearTimeout
      ?? ((handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>));
  }

  get framesSent(): number {
    return this.sequence;
  }

  /** 다음 프레임에 실을 메시지. 실제 전송 뒤 이행된다. */
  enqueue(message: Message): Promise<void> {
    if (this.disposed) return Promise.reject(new Error("창 간 프레임 배처가 이미 닫혔어요."));
    return new Promise<void>((resolve, reject) => {
      this.pending.push({ message, resolve, reject });
      if (this.pending.length >= this.maxMessages) this.flush();
      else this.schedule();
    });
  }

  /** 키별 최신 상태만 다음 프레임에 싣는다. */
  setState(key: string, state: State): void {
    if (this.disposed) return;
    this.states.set(key, state);
    this.schedule();
  }

  flush(): void {
    if (this.timer !== null) {
      this.cancelTimeout(this.timer);
      this.timer = null;
    }
    if (this.pending.length === 0 && this.states.size === 0) return;
    const batch = this.pending;
    const states = Object.fromEntries(this.states);
    this.pending = [];
    this.states = new Map();
    this.sequence += 1;
    try {
      this.options.post({ sequence: this.sequence, messages: batch.map((entry) => entry.message), states });
      for (const entry of batch) entry.resolve();
    } catch (cause) {
      this.retryIndividually(batch, cause);
    }
  }

  /** 남은 메시지를 보내고 닫는다. */
  dispose(): void {
    if (this.disposed) return;
    this.flush();
    this.disposed = true;
  }

  private schedule(): void {
    if ((this.options.flushImmediately ?? isStudioDocumentHidden)()) {
      this.flush();
      return;
    }
    if (this.timer !== null) return;
    this.timer = this.scheduleTimeout(() => {
      this.timer = null;
      this.flush();
    }, this.intervalMs);
  }

  private retryIndividually(batch: readonly PendingMessage<Message>[], cause: unknown): void {
    const frameError = cause instanceof Error ? cause : new Error("창 간 프레임을 보내지 못했어요.");
    for (const entry of batch) {
      if (!this.options.postSingle) {
        entry.reject(frameError);
        continue;
      }
      try {
        this.options.postSingle(entry.message);
        entry.resolve();
      } catch (singleCause) {
        entry.reject(singleCause instanceof Error ? singleCause : frameError);
      }
    }
  }
}
