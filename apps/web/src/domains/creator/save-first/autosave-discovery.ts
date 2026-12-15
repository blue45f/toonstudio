import { useEffect, useRef, useState, type RefObject } from "react";

import { studioLifecycleAutosaveSidecarKey, studioSharedAutosaveCompatibility, type StudioAutosaveStorage } from "../studio-autosave";
import type {
  reconcileStudioAutosaveWithOpfsPrimary,
  StudioAutosaveOpfsSession,
  StudioAutosaveReconciliation,
  StudioAutosaveRecoveryCandidate,
} from "../storage/autosave-opfs-session";
import { settleStudioPromiseWithDeadline } from "../storage/autosave-opfs-bounded-race";
import type { StudioAutosaveSqlitePort } from "../storage/autosave-sqlite-store";
import {
  isStudioEditorMutationContinuationAllowed,
  type StudioEditorMutationState,
  type StudioEditorMutationTicket,
} from "../workspace/editor-scope";
import type { createStudioInitialRecoveryAdmission } from "./initial-recovery";

export type StudioAutosaveDiscoveryPhase = "authority" | "reconciliation";
type Reconcile = typeof reconcileStudioAutosaveWithOpfsPrimary;

/** 최초 복구 중의 리더 승격만 재조회한다. 열린 뒤의 편집/저장 readiness는 되감지 않는다. */
export function useStudioInitialRecoverySessionRevision({ admission, key, session, leadership }: {
  readonly admission: Pick<ReturnType<typeof createStudioInitialRecoveryAdmission>, "blocked">;
  readonly key: string;
  readonly session: RefObject<Promise<StudioAutosaveOpfsSession | null> | null>;
  readonly leadership: unknown;
}): number {
  const [revision, setRevision] = useState(0);
  const previous = useRef<{ key: string; session: typeof session.current } | null>(null);
  useEffect(() => {
    const prior = previous.current;
    previous.current = { key, session: session.current };
    if (prior?.key === key && prior.session !== session.current && admission.blocked(key)) {
      setRevision((current) => current + 1);
    }
  }, [admission, key, session, leadership]);
  return revision;
}

interface DiscoveryIdentity {
  readonly key: string;
  readonly session: unknown;
  readonly sqlite: unknown;
}

interface DiscoveryCurrent extends DiscoveryIdentity {
  readonly access: StudioEditorMutationState;
  readonly leaseDocumentKey: string | null;
  readonly saving: boolean;
  readonly drawing: boolean;
  readonly pendingStroke: boolean;
}

/** auth/work 티켓만으로는 workId=null인 서로 다른 로컬 원고를 구분할 수 없다. */
export function createStudioAutosaveDiscoveryFence(
  captured: DiscoveryIdentity & { readonly ticket: StudioEditorMutationTicket },
  readCurrent: () => DiscoveryCurrent,
) {
  const matches = (current: DiscoveryCurrent) => current.access.mounted && !current.access.aborted
    && current.key === captured.key && current.session === captured.session && current.sqlite === captured.sqlite
    && (current.leaseDocumentKey === null || current.leaseDocumentKey === captured.key);
  return {
    sameDocument: () => matches(readCurrent()),
    isCurrent: () => {
      const current = readCurrent();
      return matches(current) && !current.saving && !current.drawing && !current.pendingStroke
        && isStudioEditorMutationContinuationAllowed(captured.ticket, current.access);
    },
  };
}

export class StudioAutosaveDiscoverySupersededError extends Error {
  constructor() {
    super("저장본을 확인하는 동안 열린 원고나 편집 상태가 바뀌었어요.");
    this.name = "StudioAutosaveDiscoverySupersededError";
  }
}

interface StudioAutosaveDiscoveryOptions {
  readonly key: string;
  readonly storage: StudioAutosaveStorage;
  readonly session: Promise<StudioAutosaveOpfsSession | null>;
  readonly sqlite: Promise<StudioAutosaveSqlitePort | null>;
  readonly signal: AbortSignal;
  /** 시작할 때 캡처한 문서·세션·편집 세대와 진행 중 획을 호출자가 함께 확인한다. */
  readonly isCurrent: () => boolean;
  readonly onDelayed: (phase: StudioAutosaveDiscoveryPhase) => void;
  readonly loadReconcile?: () => Promise<Reconcile>;
}

/** 공동 문서와 이미 열린 문서의 기존 조회 계약은 최초 로컬 복구 변경과 분리한다. */
export async function discoverStudioAutosaveRecoveryBounded(
  options: Pick<StudioAutosaveDiscoveryOptions, "key" | "storage" | "session" | "sqlite">,
): Promise<StudioAutosaveReconciliation> {
  const [{ reconcileStudioAutosaveWithOpfsPrimary: reconcile }, session, sqlite] = await Promise.all([
    import("../storage/autosave-opfs-session"),
    settleStudioPromiseWithDeadline(options.session, null),
    settleStudioPromiseWithDeadline(options.sqlite, null),
  ]);
  return settleStudioPromiseWithDeadline(reconcile({
    session, sqlite, storage: options.storage, key: options.key, allowLegacy: false,
  }), {
    candidate: null, compatibilityCandidate: null, authority: null,
    durability: "none", emptyReadIncomplete: true, migratedToOpfs: false,
  }, 1500);
}

export function studioAutosaveRecoveryBlockedReason(
  saved: StudioAutosaveRecoveryCandidate | null,
  workId: string | null,
  sharedDocument: { readonly revision: number } | null,
): "legacy-unversioned" | "work-mismatch" | "revision-mismatch" | null {
  if (saved?.authority === "browser-storage-compatibility") return "legacy-unversioned";
  const compatibility = saved && workId && sharedDocument
    ? studioSharedAutosaveCompatibility(saved.payload, { workId, revision: sharedDocument.revision })
    : null;
  return compatibility && !compatibility.compatible ? compatibility.reason : null;
}

function requireCurrent(options: StudioAutosaveDiscoveryOptions): void {
  options.signal.throwIfAborted();
  if (!options.isCurrent()) throw new StudioAutosaveDiscoverySupersededError();
}

/** 기한은 지연 안내에만 사용한다. 아직 읽지 못한 저장소를 null/빈 원고로 바꾸지 않는다. */
function observePhase<T>(
  promise: Promise<T>,
  phase: StudioAutosaveDiscoveryPhase,
  timeoutMs: number,
  options: StudioAutosaveDiscoveryOptions,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      globalThis.clearTimeout(timer);
      options.signal.removeEventListener("abort", abort);
    };
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      callback();
    };
    const abort = () => finish(() => reject(options.signal.reason));
    const timer = globalThis.setTimeout(() => {
      if (!settled && !options.signal.aborted && options.isCurrent()) options.onDelayed(phase);
    }, timeoutMs);
    options.signal.addEventListener("abort", abort, { once: true });
    if (options.signal.aborted) abort();
    // 취소 뒤 실제 I/O가 늦게 끝나도 rejection을 처리하고 결과를 다시 전달하지 않는다.
    promise.then(
      (value) => finish(() => resolve(value)),
      (cause: unknown) => finish(() => reject(cause)),
    );
  });
}

/**
 * 문서별 한 번의 읽기를 끝까지 관측한다. 이 경로는 저장소 정리/미러 쓰기를 하지 않으며,
 * 늦은 후보가 도착해도 최초 문서와 편집 상태가 그대로일 때만 호출자에게 돌려준다.
 */
export async function discoverStudioAutosaveRecovery(
  options: StudioAutosaveDiscoveryOptions,
): Promise<StudioAutosaveReconciliation> {
  requireCurrent(options);
  const [authorities, reconcile] = await observePhase(
    Promise.all([
      Promise.allSettled([options.session, options.sqlite] as const),
      options.loadReconcile?.() ?? import("../storage/autosave-opfs-session").then(
        (runtime) => runtime.reconcileStudioAutosaveWithOpfsPrimary,
      ),
    ]),
    "authority", 1200, options,
  );
  requireCurrent(options);
  const session = authorities[0].status === "fulfilled" ? authorities[0].value : null;
  const sqlite = authorities[1].status === "fulfilled" ? authorities[1].value : null;
  const result = await observePhase(reconcile({
    session, sqlite, storage: options.storage, key: options.key,
    allowLegacy: false, readOnly: true, signal: options.signal,
  }), "reconciliation", 1500, options);
  requireCurrent(options);
  const candidate = result.candidate;
  const allowedKey = !candidate || candidate.key === options.key
    || (candidate.authority === "browser-storage-compatibility" && candidate.key === studioLifecycleAutosaveSidecarKey(options.key));
  if (!allowedKey) throw new StudioAutosaveDiscoverySupersededError();
  // 실패한 authority에 남은 원고가 있을 수 있다. 정상 반대쪽 후보는 쓰되 빈 결과는 확정하지 않는다.
  return !candidate && authorities.some((authority) => authority.status === "rejected")
    ? { ...result, emptyReadIncomplete: true }
    : result;
}
