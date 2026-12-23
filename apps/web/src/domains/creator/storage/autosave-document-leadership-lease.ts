/** 여러 탭 가운데 자동 저장을 맡을 하나를 잠금으로 정한다. 화면에 보일 상태는 `autosave-document-leader.ts`가 만든다. */

import { sha256HexPortable } from "../studio-sha256";
import type {
  LeadershipRecord,
  StudioAutosaveDocumentLeadershipBasis,
  StudioAutosaveDocumentLeadershipRegistry,
  StudioAutosaveDocumentLease,
  StudioAutosaveDocumentRole,
} from "./autosave-document-leader";

export interface StudioAutosaveDocumentLockManagerLike {
  request<T>(
    name: string,
    options: {
      readonly mode: "exclusive";
      readonly ifAvailable?: boolean;
      readonly signal?: AbortSignal;
    },
    callback: (lock: unknown) => T | PromiseLike<T>,
  ): Promise<T>;
}

const LOCK_NAME_PREFIX = "toonstudio-studio-autosave-document";
const TEXT_ENCODER = new TextEncoder();

/**
 * The lock name is derived from a digest so the manuscript identity (user id, work id) never
 * appears in an origin-wide, enumerable Web Locks name. It is deliberately distinct from the
 * journal's `toonstudio-opfs-recovery:` lock: this one is held for the whole tab lifetime, the
 * journal lock is short-lived, and they are always acquired in that order (document then journal),
 * so the nesting cannot deadlock.
 */
export function studioAutosaveDocumentLockName(autosaveKey: string): string {
  const digest = sha256HexPortable(TEXT_ENCODER.encode(autosaveKey));
  return `${LOCK_NAME_PREFIX}:${digest.slice(0, 48)}`;
}

const defaultRegistry: StudioAutosaveDocumentLeadershipRegistry = new Map();

/**
 * Same-tab overlapping opens (React effect re-run, Strict Mode, key change) must not race the
 * Web Lock. The registry only helps after the first attempt has written it; this gate covers the
 * window before that write so one tab cannot demote itself to a follower of its own request.
 */
const inflightByRegistry = new WeakMap<
  StudioAutosaveDocumentLeadershipRegistry,
  Map<string, Promise<StudioAutosaveDocumentLease>>
>();

function inflightFor(
  registry: StudioAutosaveDocumentLeadershipRegistry,
): Map<string, Promise<StudioAutosaveDocumentLease>> {
  let inflight = inflightByRegistry.get(registry);
  if (!inflight) {
    inflight = new Map();
    inflightByRegistry.set(registry, inflight);
  }
  return inflight;
}

/** Test seam: an isolated realm registry so specs do not share one tab-wide leadership map. */
export function createStudioAutosaveDocumentLeadershipRegistry():
StudioAutosaveDocumentLeadershipRegistry {
  return new Map();
}

type LockAttempt =
  | Readonly<{ outcome: "held"; release: () => void }>
  | Readonly<{ outcome: "unavailable" }>
  | Readonly<{ outcome: "failed"; cause: unknown }>;

/**
 * Takes the lock without ever awaiting `request()` itself — the returned promise only settles when
 * the callback settles, and the callback is intentionally held open for the tab's lifetime.
 */
function attemptExclusiveLock(
  locks: StudioAutosaveDocumentLockManagerLike,
  lockName: string,
): Promise<LockAttempt> {
  return new Promise<LockAttempt>((resolve) => {
    let settled = false;
    const settle = (attempt: LockAttempt): void => {
      if (settled) return;
      settled = true;
      resolve(attempt);
    };
    let releaseHeldLock: (() => void) | null = null;
    const held = new Promise<void>((resolveHeld) => {
      releaseHeldLock = () => resolveHeld();
    });
    void Promise.resolve(
      locks.request(lockName, { mode: "exclusive", ifAvailable: true }, (lock) => {
        if (lock === null || lock === undefined) {
          settle({ outcome: "unavailable" });
          return undefined;
        }
        settle({ outcome: "held", release: releaseHeldLock! });
        return held;
      }),
    ).then(
      () => settle({ outcome: "unavailable" }),
      (cause: unknown) => settle({ outcome: "failed", cause }),
    );
  });
}

/**
 * Queues a blocking request. It is granted only when the current leader releases, so a follower can
 * inherit the document without ever preempting live, possibly unsaved, work in the leading tab.
 */
function queuePromotion(
  locks: StudioAutosaveDocumentLockManagerLike,
  record: LeadershipRecord,
): void {
  const controller = new AbortController();
  record.promotionAbort = controller;
  void Promise.resolve(
    locks.request(
      record.lockName,
      { mode: "exclusive", signal: controller.signal },
      (lock) => {
        if (lock === null || lock === undefined) return undefined;
        const held = new Promise<void>((resolveHeld) => {
          record.releaseHeldLock = () => resolveHeld();
        });
        record.role = "leader";
        record.basis = "promoted-after-handover";
        record.promotionAbort = null;
        record.resolvePromotion(true);
        return held;
      },
    ),
  ).catch(() => {
    // An aborted or denied promotion simply leaves this tab a follower; the reload path in the
    // follower notice stays the artist's way forward.
  });
}

function createLease(record: LeadershipRecord, documentKey: string): StudioAutosaveDocumentLease {
  let released = false;
  const releaseWaiters = new Set<() => void>();
  return Object.freeze({
    documentKey,
    lockName: record.lockName,
    get role(): StudioAutosaveDocumentRole {
      // Releasing one handle must revoke that handle without demoting other same-tab owners
      // which still retain the shared Web Lock through this record's reference count.
      return released ? "follower" : record.role;
    },
    get basis(): StudioAutosaveDocumentLeadershipBasis {
      return record.basis;
    },
    async waitForLeadership(options: {
      readonly timeoutMs?: number;
      readonly signal?: AbortSignal;
    } = {}): Promise<boolean> {
      if (released) return false;
      if (record.role === "leader") return true;
      const timeoutMs = options.timeoutMs;
      if (timeoutMs === 0) return false;
      return new Promise<boolean>((resolve) => {
        let timer: ReturnType<typeof setTimeout> | null = null;
        let done = false;
        const onRelease = (): void => finish(false);
        const onAbort = (): void => finish(record.role === "leader");
        const finish = (value: boolean): void => {
          if (done) return;
          done = true;
          if (timer !== null) clearTimeout(timer);
          releaseWaiters.delete(onRelease);
          options.signal?.removeEventListener("abort", onAbort);
          resolve(!released && value);
        };
        releaseWaiters.add(onRelease);
        if (timeoutMs !== undefined) {
          timer = setTimeout(() => finish(record.role === "leader"), timeoutMs);
        }
        if (options.signal?.aborted) {
          onAbort();
          return;
        }
        options.signal?.addEventListener("abort", onAbort, { once: true });
        void record.promotion.then((promoted) => finish(promoted));
      });
    },
    async release(): Promise<void> {
      if (released) return;
      released = true;
      for (const finish of releaseWaiters) finish();
      record.refCount -= 1;
      if (record.refCount > 0) return;
      record.registry.delete(record.lockName);
      record.promotionAbort?.abort();
      record.promotionAbort = null;
      record.releaseHeldLock?.();
      record.releaseHeldLock = null;
      record.resolvePromotion(false);
      // Yield to the microtask queue so a queued follower observes the release before the caller
      // continues — a same-tick re-open would otherwise race its own hand-over.
      await Promise.resolve();
    },
  });
}

function adoptRecord(
  record: LeadershipRecord,
  documentKey: string,
): StudioAutosaveDocumentLease {
  record.refCount += 1;
  return createLease(record, documentKey);
}

/**
 * Requests document leadership for `autosaveKey`.
 *
 * When the Web Locks API is missing the tab is reported as leader on the `locks-unavailable` basis:
 * this module must never make an environment worse than it already is, and the OPFS writer lease
 * still fences the actual checkpoint writes there.
 */
export async function requestStudioAutosaveDocumentLeadership(input: {
  readonly autosaveKey: string;
  readonly locks: StudioAutosaveDocumentLockManagerLike | null | undefined;
  readonly registry?: StudioAutosaveDocumentLeadershipRegistry;
}): Promise<StudioAutosaveDocumentLease> {
  if (input.autosaveKey.trim().length === 0) {
    throw new Error("자동저장 문서 leader 식별자가 비어 있어요.");
  }
  const registry = input.registry ?? defaultRegistry;
  const lockName = studioAutosaveDocumentLockName(input.autosaveKey);
  const existing = registry.get(lockName);
  if (existing) return adoptRecord(existing, input.autosaveKey);

  const inflight = inflightFor(registry);
  const pending = inflight.get(lockName);
  if (pending) {
    try {
      await pending;
    } catch {
      // The in-flight open failed; this caller still needs its own attempt.
    }
    const after = registry.get(lockName);
    if (after) return adoptRecord(after, input.autosaveKey);
  }

  let settleInflight: (lease: StudioAutosaveDocumentLease) => void = () => undefined;
  let failInflight: (cause: unknown) => void = () => undefined;
  const gate = new Promise<StudioAutosaveDocumentLease>((resolve, reject) => {
    settleInflight = resolve;
    failInflight = reject;
  });
  inflight.set(lockName, gate);
  try {
    const lease = await acquireStudioAutosaveDocumentLeadership({
      autosaveKey: input.autosaveKey,
      locks: input.locks,
      registry,
      lockName,
    });
    settleInflight(lease);
    return lease;
  } catch (cause) {
    failInflight(cause);
    throw cause;
  } finally {
    if (inflight.get(lockName) === gate) inflight.delete(lockName);
  }
}

async function acquireStudioAutosaveDocumentLeadership(input: {
  readonly autosaveKey: string;
  readonly locks: StudioAutosaveDocumentLockManagerLike | null | undefined;
  readonly registry: StudioAutosaveDocumentLeadershipRegistry;
  readonly lockName: string;
}): Promise<StudioAutosaveDocumentLease> {
  const { registry, lockName } = input;
  const existing = registry.get(lockName);
  if (existing) return adoptRecord(existing, input.autosaveKey);

  let resolvePromotion: (promoted: boolean) => void = () => undefined;
  const promotion = new Promise<boolean>((resolve) => {
    resolvePromotion = resolve;
  });
  const record: LeadershipRecord = {
    lockName,
    role: "leader",
    basis: "locks-unavailable",
    refCount: 1,
    releaseHeldLock: null,
    promotionAbort: null,
    promotion,
    resolvePromotion,
    registry,
  };

  const locks = input.locks;
  if (!locks || typeof locks.request !== "function") {
    registry.set(lockName, record);
    resolvePromotion(true);
    return createLease(record, input.autosaveKey);
  }

  const attempt = await attemptExclusiveLock(locks, lockName);
  if (attempt.outcome === "held") {
    record.role = "leader";
    record.basis = "web-lock";
    record.releaseHeldLock = attempt.release;
    registry.set(lockName, record);
    resolvePromotion(true);
    return createLease(record, input.autosaveKey);
  }
  if (attempt.outcome === "failed") {
    registry.set(lockName, record);
    resolvePromotion(true);
    return createLease(record, input.autosaveKey);
  }
  record.role = "follower";
  record.basis = "web-lock";
  registry.set(lockName, record);
  queuePromotion(locks, record);
  return createLease(record, input.autosaveKey);
}
