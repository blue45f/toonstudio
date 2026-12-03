/**
 * 읽기 자원 상태와 재조회 일정. 화면 밖(React 밖) 객체라 가짜 타이머로 시험한다.
 * 규칙: 같은 요청은 동시에 하나(진행 중이면 다음 하나만 예약) · 사건 재조회 300ms 디바운스 ·
 * 스트림이 끊긴 동안 보이는 화면에서만 30초 폴링 · 실패 재시도 5→15→30→60초, 그 뒤로는 5분 ·
 * 숨으면 멈추고 다시 보이면 한 번.
 */

import { isAppApiError } from "@/platform/api";

export type PlazaReadErrorKind = "offline" | "server" | "rejected" | "timeout";

export type PlazaResource<T> =
  | { readonly kind: "idle" }
  | { readonly kind: "loading"; readonly sinceMs: number; readonly retrying: boolean; readonly prev?: T; readonly prevOkAt?: number }
  | { readonly kind: "ready"; readonly data: T; readonly okAt: number }
  | { readonly kind: "empty"; readonly okAt: number }
  | { readonly kind: "error"; readonly error: PlazaReadErrorKind; readonly atMs: number; readonly prev?: T; readonly prevOkAt?: number };

export const PLAZA_DEBOUNCE_MS = 300;
export const PLAZA_POLL_MS = 30_000;
/** 실패 재시도 간격. 마지막 값을 계속 쓴다(503이 전역 장애 알림을 되풀이해 띄우지 않게 5분까지 늘린다). */
export const PLAZA_RETRY_MS: readonly number[] = Object.freeze([5_000, 15_000, 30_000, 60_000, 300_000]);

export function toPlazaErrorKind(error: unknown): PlazaReadErrorKind {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  if (isAppApiError(error)) {
    if (error.kind === "offline") return "offline";
    if (error.kind === "timeout") return "timeout";
    if (error.status !== null && error.status >= 400 && error.status < 500) return "rejected";
    return "server";
  }
  if (error instanceof Error && error.name === "TimeoutError") return "timeout";
  return "server";
}

/** 마지막으로 성공한 시각(없으면 null). */
export function resourceOkAt<T>(resource: PlazaResource<T>): number | null {
  if (resource.kind === "ready" || resource.kind === "empty") return resource.okAt;
  if (resource.kind === "loading" || resource.kind === "error") return resource.prevOkAt ?? null;
  return null;
}

/** 지금 보여 줄 값(실패·재조회 중이면 앞의 값). */
export function resourceData<T>(resource: PlazaResource<T>): T | undefined {
  if (resource.kind === "ready") return resource.data;
  if (resource.kind === "loading" || resource.kind === "error") return resource.prev;
  return undefined;
}

export interface PlazaPollerClock {
  readonly now: () => number;
  readonly setTimeout: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>;
  readonly clearTimeout: (id: ReturnType<typeof setTimeout>) => void;
}

const DEFAULT_CLOCK: PlazaPollerClock = {
  now: () => Date.now(),
  setTimeout: (cb, ms) => globalThis.setTimeout(cb, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id),
};

export class PlazaPoller<T> {
  private resource: PlazaResource<T> = { kind: "idle" };
  private readonly listeners = new Set<() => void>();
  private inFlight = false;
  private queued = false;
  private failures = 0;
  private visible = true;
  private polling = false;
  private disposed = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDue = false;

  constructor(
    private readonly fetcher: () => Promise<T>,
    private readonly isEmpty: (data: T) => boolean,
    private readonly clock: PlazaPollerClock = DEFAULT_CLOCK,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getSnapshot = (): PlazaResource<T> => this.resource;

  private emit(next: PlazaResource<T>): void {
    this.resource = next;
    for (const listener of this.listeners) listener();
  }

  /** 지금 한 번 불러온다. 진행 중이면 끝난 뒤 한 번만 더. */
  readonly request = (): void => {
    if (this.disposed) return;
    if (this.inFlight) {
      this.queued = true;
      return;
    }
    this.clearTimer("retry");
    void this.run();
  };

  /** 스트림 사건 재조회: 300ms 안에 몰린 사건은 한 번으로 묶는다. */
  requestDebounced(): void {
    if (this.disposed) return;
    this.clearTimer("debounce");
    this.debounceTimer = this.clock.setTimeout(() => {
      this.debounceTimer = null;
      this.request();
    }, PLAZA_DEBOUNCE_MS);
  }

  /** 스트림이 연결되지 않은 동안만 켠다. */
  setPolling(on: boolean): void {
    if (this.polling === on) return;
    this.polling = on;
    if (on) this.schedulePoll();
    else this.clearTimer("poll");
  }

  /** 화면이 숨으면 멈추고, 다시 보이면 한 번 불러온다. */
  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    if (!visible) {
      this.retryDue = this.retryTimer !== null || this.retryDue;
      this.clearTimer("retry");
      this.clearTimer("poll");
      this.clearTimer("debounce");
      return;
    }
    this.retryDue = false;
    this.request();
    if (this.polling) this.schedulePoll();
  }

  /** 타이머를 모두 멈춘다(다시 `request()`로 이어 쓸 수 있다). 화면에서 내려갈 때. */
  stop(): void {
    this.polling = false;
    this.queued = false;
    this.clearTimer("retry");
    this.clearTimer("poll");
    this.clearTimer("debounce");
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer("retry");
    this.clearTimer("poll");
    this.clearTimer("debounce");
    this.listeners.clear();
  }

  private clearTimer(which: "retry" | "poll" | "debounce"): void {
    const key = `${which}Timer` as const;
    const id = this[key];
    if (id !== null) this.clock.clearTimeout(id);
    this[key] = null;
  }

  private schedulePoll(): void {
    this.clearTimer("poll");
    if (!this.polling || !this.visible || this.disposed) return;
    this.pollTimer = this.clock.setTimeout(() => {
      this.pollTimer = null;
      // 실패 중에는 재시도 간격이 일정을 맡는다(폴링으로 더 자주 두드리지 않는다).
      if (this.failures === 0) this.request();
      this.schedulePoll();
    }, PLAZA_POLL_MS);
  }

  private async run(): Promise<void> {
    this.inFlight = true;
    const prev = resourceData(this.resource);
    const prevOkAt = resourceOkAt(this.resource) ?? undefined;
    this.emit({ kind: "loading", sinceMs: this.clock.now(), retrying: this.failures > 0, ...(prev === undefined ? {} : { prev }), ...(prevOkAt === undefined ? {} : { prevOkAt }) });
    try {
      const data = await this.fetcher();
      if (this.disposed) return;
      this.failures = 0;
      const okAt = this.clock.now();
      this.emit(this.isEmpty(data) ? { kind: "empty", okAt } : { kind: "ready", data, okAt });
    } catch (error) {
      if (this.disposed) return;
      const delay = PLAZA_RETRY_MS[Math.min(this.failures, PLAZA_RETRY_MS.length - 1)];
      this.failures += 1;
      this.emit({
        kind: "error",
        error: toPlazaErrorKind(error),
        atMs: this.clock.now(),
        ...(prev === undefined ? {} : { prev }),
        ...(prevOkAt === undefined ? {} : { prevOkAt }),
      });
      if (this.visible) {
        this.retryTimer = this.clock.setTimeout(() => {
          this.retryTimer = null;
          this.request();
        }, delay);
      } else {
        this.retryDue = true;
      }
    } finally {
      this.inFlight = false;
    }
    if (this.queued && !this.disposed) {
      this.queued = false;
      this.request();
    }
  }
}
