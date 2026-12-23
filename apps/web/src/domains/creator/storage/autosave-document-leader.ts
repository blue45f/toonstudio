/**
 * Document-open leader discipline for the Studio autosave document key.
 *
 * The durable journal already fences *writes* with an OPFS writer lease, but that lease is only
 * taken at the first checkpoint. Between opening a manuscript and its first autosave, two tabs on
 * the same origin believe they both own the document, and the loser silently forks into the second
 * persistence authority. This module moves the decision to document-open time using the Web Locks
 * API, which the browser releases automatically when a tab is destroyed — so a closed leader always
 * yields, and no expiry sweep of our own is needed.
 *
 * Rules encoded here:
 *  - The first tab to open a document key holds an exclusive Web Lock for as long as it stays open.
 *  - A later tab becomes a **follower**. It never steals leadership from a live leader, because the
 *    leader may hold unsaved work.
 *  - A follower queues a normal (blocking) lock request. It is granted only once the leader
 *    releases, which is exactly the hand-over the yield rule asks for.
 *  - Repeated opens of the same key inside one tab join the existing record by reference count.
 *    A tab must never contend with itself (React effect re-runs and key changes overlap the old and
 *    new session), otherwise a single tab would demote itself to read-only against its own document.
 */

export type StudioAutosaveDocumentRole = "leader" | "follower";

/** Why this tab leads. `uncontended` means the Web Locks API could not arbitrate. */
export type StudioAutosaveDocumentLeadershipBasis =
  | "web-lock"
  | "promoted-after-handover"
  | "locks-unavailable";

export interface StudioAutosaveDocumentLease {
  readonly documentKey: string;
  readonly lockName: string;
  /** Live role. A follower flips to `leader` only after the previous leader released. */
  readonly role: StudioAutosaveDocumentRole;
  readonly basis: StudioAutosaveDocumentLeadershipBasis;
  /**
   * Resolves `true` once this tab holds leadership. Already-leading leases resolve immediately.
   * A `timeoutMs` of `0` polls the current state without waiting.
   */
  waitForLeadership(options?: {
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
  }): Promise<boolean>;
  release(): Promise<void>;
}

export type StudioAutosaveDocumentLeadershipRegistry = Map<string, LeadershipRecord>;

export interface LeadershipRecord {
  readonly lockName: string;
  role: StudioAutosaveDocumentRole;
  basis: StudioAutosaveDocumentLeadershipBasis;
  refCount: number;
  /** Settles the held-lock callback, which is what actually releases the Web Lock. */
  releaseHeldLock: (() => void) | null;
  /** Aborts the queued promotion request of a follower. */
  promotionAbort: AbortController | null;
  promotion: Promise<boolean>;
  resolvePromotion: (promoted: boolean) => void;
  registry: StudioAutosaveDocumentLeadershipRegistry;
}

export interface StudioAutosaveDocumentLeadershipNotice {
  readonly tone: "good" | "warn";
  readonly title: string;
  readonly detail: string;
  readonly actionLabel: string | null;
  /** True only when this tab may persist. Save-safety chrome must not claim green otherwise. */
  readonly canPersist: boolean;
  /**
   * Persist leadership never fences the in-memory / CRDT drawing path. A second tab must still
   * be able to apply a local stroke while the first tab owns OPFS/SQLite.
   */
  readonly canDraw: boolean;
}

/**
 * Copy for the follower notice. Deliberately explicit: a silent read-only demotion is what let the
 * artist keep drawing into a tab whose strokes were never stored.
 */
export function presentStudioAutosaveDocumentLeadership(
  lease: Pick<StudioAutosaveDocumentLease, "role" | "basis">,
  options: { liveJam?: boolean } = {},
): StudioAutosaveDocumentLeadershipNotice {
  if (lease.role === "leader") {
    return Object.freeze({
      tone: "good" as const,
      title: "이 탭이 원고를 저장해요",
      detail: options.liveJam
        ? "다른 탭에서도 바로 같이 그릴 수 있어요. 이 기기 저장은 이 탭이 맡아요."
        : "같은 원고를 연 다른 탭은 읽기 전용으로 열려요.",
      actionLabel: null,
      canPersist: true,
      canDraw: true,
    });
  }
  if (options.liveJam) {
    return Object.freeze({
      tone: "good" as const,
      title: "다른 탭과 같이 그리는 중이에요",
      detail:
        "이 탭에서도 바로 그릴 수 있어요. 커서와 획은 실시간으로 맞춰지고, 이 기기 저장은 먼저 연 탭이 맡아요.",
      actionLabel: null,
      canPersist: false,
      canDraw: true,
    });
  }
  return Object.freeze({
    tone: "warn" as const,
    title: "이 원고는 다른 탭에서 편집 중이에요",
    detail:
      "먼저 연 탭이 저장을 맡고 있어서 이 탭에서 그린 내용은 저장되지 않아요."
      + " 먼저 연 탭을 닫고 새로고침하면 이 탭에서 이어서 편집할 수 있어요.",
    actionLabel: "새로고침으로 다시 확인",
    canPersist: false,
    canDraw: true,
  });
}

/**
 * Persist leadership fences OPFS/SQLite only. Followers still apply local CRDT/document edits.
 */
export function studioAutosaveLeadershipAllowsLocalEdit(
  lease: Pick<StudioAutosaveDocumentLease, "role" | "basis"> | null,
): boolean {
  if (!lease) return true;
  return presentStudioAutosaveDocumentLeadership(lease, { liveJam: true }).canDraw;
}
