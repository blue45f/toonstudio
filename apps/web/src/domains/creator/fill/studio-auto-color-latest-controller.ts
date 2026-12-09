export interface StudioAutoColorLatestState {
  readonly automatic: boolean;
  readonly running: boolean;
  readonly queued: boolean;
}

export interface StudioAutoColorLatestControllerOptions<Input, Result> {
  readonly prepare: (input: Input, signal: AbortSignal) => Promise<Result>;
  readonly accept: (result: Result, input: Input, automatic: boolean) => boolean;
  readonly isCurrent?: (input: Input) => boolean;
  readonly onState: (state: StudioAutoColorLatestState) => void;
  readonly onError: (error: unknown) => void;
}

interface Pending<Input> {
  readonly key: string;
  readonly input: Input;
  readonly automatic: boolean;
}

export class StudioAutoColorResultChangedError extends Error {
  constructor() {
    super("studio-auto-color-result-changed");
    this.name = "StudioAutoColorResultChangedError";
  }
}

/** 완료된 입력만 받으며 이전 계산이 끝난 뒤 최신 한 요청을 실행한다. */
export class StudioAutoColorLatestController<Input, Result> {
  readonly #options: StudioAutoColorLatestControllerOptions<Input, Result>;
  #automatic = false;
  #disposed = false;
  #version = 0;
  #pending: Pending<Input> | null = null;
  #active: { request: Pending<Input>; abort: AbortController } | null = null;
  #lastAcceptedKey: string | null = null;
  #drain: Promise<void> | null = null;

  constructor(options: StudioAutoColorLatestControllerOptions<Input, Result>) {
    this.#options = options;
  }

  setAutomatic(enabled: boolean): void {
    if (this.#disposed || this.#automatic === enabled) return;
    this.#automatic = enabled;
    if (enabled) this.#lastAcceptedKey = null;
    if (!enabled) {
      if (this.#pending?.automatic) this.#pending = null;
      if (this.#active?.request.automatic) {
        this.#version += 1;
        this.#active.abort.abort();
      }
    }
    this.#publish();
  }

  submit(input: Input, key: string, automatic: boolean): boolean {
    if (this.#disposed || (automatic && !this.#automatic)) return false;
    if (!automatic && (this.#active || this.#pending)) return false;
    if (automatic && (key === this.#lastAcceptedKey
      || key === this.#active?.request.key || key === this.#pending?.key)) return false;
    this.#version += 1;
    this.#pending = { key, input, automatic };
    this.#active?.abort.abort();
    this.#publish();
    this.#startDrain();
    return true;
  }

  invalidate(): void {
    if (this.#disposed) return;
    this.#version += 1;
    this.#pending = null;
    this.#active?.abort.abort();
    this.#publish();
  }

  cancel(): void {
    if (this.#disposed) return;
    this.#version += 1;
    this.#automatic = false;
    this.#pending = null;
    this.#lastAcceptedKey = null;
    this.#active?.abort.abort();
    this.#publish();
  }

  whenIdle(): Promise<void> {
    return this.#drain ?? Promise.resolve();
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#version += 1;
    this.#automatic = false;
    this.#pending = null;
    this.#active?.abort.abort();
  }

  #publish(): void {
    if (this.#disposed) return;
    this.#options.onState({
      automatic: this.#automatic,
      running: this.#active !== null,
      queued: this.#pending !== null,
    });
  }

  #startDrain(): void {
    if (this.#drain || this.#disposed) return;
    const draining = this.#drainPending();
    this.#drain = draining;
    void draining.finally(() => {
      if (this.#drain !== draining) return;
      this.#drain = null;
      if (this.#pending && !this.#disposed) this.#startDrain();
    });
  }

  async #drainPending(): Promise<void> {
    while (this.#pending && !this.#disposed) {
      const request = this.#pending;
      this.#pending = null;
      if (request.automatic && !this.#automatic) continue;
      const version = this.#version;
      const abort = new AbortController();
      const active = { request, abort };
      this.#active = active;
      this.#publish();
      try {
        const result = await this.#options.prepare(request.input, abort.signal);
        if (this.#disposed || abort.signal.aborted || version !== this.#version
          || (request.automatic && !this.#automatic)
          || this.#options.isCurrent?.(request.input) === false) continue;
        if (!this.#options.accept(result, request.input, request.automatic)) {
          throw new StudioAutoColorResultChangedError();
        }
        this.#lastAcceptedKey = request.key;
      } catch (error) {
        if (!this.#disposed && !abort.signal.aborted && version === this.#version
          && this.#options.isCurrent?.(request.input) !== false) {
          this.#automatic = false;
          this.#pending = null;
          this.#options.onError(error);
        }
      } finally {
        if (this.#active === active) this.#active = null;
        this.#publish();
      }
    }
  }
}
