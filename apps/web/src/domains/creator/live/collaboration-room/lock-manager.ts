import { resolveJosa } from "@/shared/lib/resolve-josa";
import { frozenStatus6Text } from "../../status-i18n/studio-runtime-ops-status-i18n";
import {
  STUDIO_LIVE_LOCK_MAX_LEASE_MS,
  createStudioLiveEnvelope,
  type StudioLiveEnvelope,
  type StudioLiveLockAcquireResult,
  type StudioLiveLockClaimPayload,
  type StudioLiveLockReleaseRequest,
  type StudioLiveLockReleaseResult,
  type StudioLiveLockRequest,
  type StudioLiveMessageKind,
  type StudioLiveParticipant,
  type StudioLivePayloadMap,
} from "../studio-live-collaboration-protocol";
import type {
  StudioLiveCanvasLockPolicy,
  StudioLiveTransport,
  StudioLiveTransportControlEvent,
} from "../studio-live-collaboration-transport";
import { copyParticipant } from "../studio-live-room-values";
import {
  applyLockClaimToMap,
  applyLockReleaseToMap,
  deleteLocksByOwner,
  findConflictingLock,
  pruneExpiredLocks,
  sortAndCopyLocks,
  validateTransportLockAcquireResult,
  validateTransportLockReleaseResult,
} from "./lock-arbitration";
import type {
  PendingStudioLiveLockClaim,
  PendingStudioLiveLockRelease,
  StudioLiveLock,
} from "./room-types";

export interface StudioLiveLockManagerHost {
  workId: string;
  participant: StudioLiveParticipant;
  lockLeaseMs: number;
  lockAckTimeoutMs: number;
  now: () => number;
  randomId: () => string;
  scheduleTimeout: (handler: () => void, delay: number) => unknown;
  cancelTimeout: (handle: unknown) => void;
  isReady: () => boolean;
  getTransport: () => StudioLiveTransport | null;
  getCanvasLockPolicy: () => StudioLiveCanvasLockPolicy;
  getPeerCount: () => number;
  hasPeer: (sessionId: string) => boolean;
  pruneRoomExpired: (now: number) => void;
  buildEnvelope: <K extends StudioLiveMessageKind>(
    kind: K,
    payload: StudioLivePayloadMap[K],
    targetSessionId?: string | null,
    sentAt?: number,
  ) => StudioLiveEnvelope<K>;
  post: <K extends StudioLiveMessageKind>(
    kind: K,
    payload: StudioLivePayloadMap[K],
    targetSessionId?: string | null,
    sentAt?: number,
  ) => boolean;
  sendEnvelope: (envelope: StudioLiveEnvelope) => boolean;
  emitLocks: () => void;
}

export class StudioLiveLockManager {
  private readonly locks = new Map<string, StudioLiveLock>();
  private readonly manuallyRenewedLocks = new Set<string>();
  private readonly pendingLockClaims = new Map<string, PendingStudioLiveLockClaim>();
  private readonly pendingLockReleases = new Map<string, PendingStudioLiveLockRelease>();

  constructor(private readonly host: StudioLiveLockManagerHost) {}

  getAuthoritativeLockCapability(): "fenced-v2" | null {
    const transport = this.host.getTransport();
    return this.host.isReady() && transport?.mode === "server"
      ? transport.authoritativeLockCapability ?? null : null;
  }

  /** Explicitly managed leases never fall back to local arbitration or automatic heartbeats. */
  claimAuthoritativeLockAsync(resource: string, renewLeaseId?: string): Promise<StudioLiveLockAcquireResult> {
    if (this.getAuthoritativeLockCapability() !== "fenced-v2") {
      return Promise.resolve({ status: "denied", resource, requestId: "unavailable", code: "unsupported_authority", message: frozenStatus6Text("studio.frozenStatus6.liveRoom.unsupportedAuthority", "서버가 확인하는 공유 자리 기능을 사용할 수 없어요.") });
    }
    this.manuallyRenewedLocks.add(resource);
    return this.claimLockAsync(resource, { renewLeaseId, leaseMs: 15_000 }).then((result) => {
      if (result.status !== "acquired" && !this.getLocks().some((lock) => lock.resource === resource && lock.owner.sessionId === this.host.participant.sessionId)) {
        this.manuallyRenewedLocks.delete(resource);
      }
      return result;
    });
  }

  getLocks(): StudioLiveLock[] {
    this.host.pruneRoomExpired(this.host.now());
    return sortAndCopyLocks(this.locks);
  }

  /**
   * Legacy fire-and-observe compatibility shim. Server callers that must gate a mutation on the
   * authoritative lease should await `claimLockAsync` instead of interpreting this boolean as ACK.
   */
  claimLock(resource: string): boolean {
    if (!this.host.isReady()) return false;
    if (this.usesCooperativeLocks()) {
      try {
        return this.claimLocalLock(resource);
      } catch {
        return false;
      }
    }
    if (this.pendingLockReleases.has(resource)) {
      void this.claimLockAsync(resource);
      return true;
    }
    if (this.pendingLockClaims.has(resource)) return true;
    if (findConflictingLock(this.locks, this.host.participant.sessionId, resource, this.host.now())) return false;
    void this.claimLockAsync(resource);
    return true;
  }

  /** Waits for the server-authoritative lock decision and always correlates it by request UUID. */
  claimLockAsync(resource: string, managed?: { renewLeaseId?: string; leaseMs: number }): Promise<StudioLiveLockAcquireResult> {
    if (managed && this.getAuthoritativeLockCapability() !== "fenced-v2") {
      return Promise.resolve({ status: "revoked", resource, requestId: "unavailable", code: "authority_unavailable", message: frozenStatus6Text("studio.frozenStatus6.liveRoom.authorityConnectionChanged", "공유 자리 서버 연결이 변경됐어요.") });
    }
    const pendingRelease = this.pendingLockReleases.get(resource);
    if (pendingRelease) {
      // A new gesture is serialized behind the previous lifecycle's ACK/timeout. Recursion occurs
      // only after completePendingLockRelease removes the map entry.
      return pendingRelease.promise.then(() => this.claimLockAsync(resource, managed));
    }
    const existingPending = this.pendingLockClaims.get(resource);
    if (existingPending) return existingPending.promise;

    let requestId = "unavailable";
    const now = this.host.now();
    try {
      requestId = this.host.randomId();
      createStudioLiveEnvelope({
        workId: this.host.workId,
        sender: this.host.participant,
        sentAt: now,
        sequence: 1,
        kind: "lock:claim",
        payload: { resource, claimId: requestId, leaseUntil: now + this.host.lockLeaseMs },
      });
    } catch (error) {
      return Promise.resolve({
        status: "denied",
        resource,
        requestId,
        code: "invalid_request",
        message: error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.liveRoom.lockRequestInvalid", "편집 잠금 요청이 올바르지 않아요."),
      });
    }
    if (!this.host.isReady()) {
      return Promise.resolve({
        status: "revoked",
        resource,
        requestId,
        code: "not_ready",
        message: frozenStatus6Text("studio.frozenStatus6.liveRoom.connectionNotReady", "공동작업 연결이 준비되지 않았어요."),
      });
    }

    this.host.pruneRoomExpired(now);
    const conflict = findConflictingLock(this.locks, this.host.participant.sessionId, resource, now);
    if (conflict) {
      return Promise.resolve({
        status: "denied",
        resource,
        requestId,
        code: "lock_conflict",
        message: frozenStatus6Text("studio.frozenStatus6.liveRoom.lockConflictOwner", { owner: conflict.owner.displayName || "다른 편집자" }, resolveJosa`${conflict.owner.displayName || "다른 편집자"}이(가) 이 영역을 편집 중이에요.`),
        lock: { ...conflict, owner: copyParticipant(conflict.owner) },
      });
    }

    const current = this.locks.get(resource);
    if (!managed && current?.owner.sessionId === this.host.participant.sessionId && current.leaseUntil > now) {
      return Promise.resolve({
        status: "acquired",
        resource,
        requestId,
        lock: { ...current, owner: copyParticipant(current.owner) },
      });
    }
    if (this.usesCooperativeLocks()) {
      if (!this.claimLocalLock(resource, requestId, now)) {
        return Promise.resolve({
          status: "denied",
          resource,
          requestId,
          code: "transport_error",
          message: frozenStatus6Text("studio.frozenStatus6.liveRoom.localLockSendFailed", "로컬 편집 잠금 요청을 보내지 못했어요."),
        });
      }
      const lock = this.locks.get(resource);
      if (!lock || lock.owner.sessionId !== this.host.participant.sessionId) {
        return Promise.resolve({
          status: "denied",
          resource,
          requestId,
          code: "lock_conflict",
          message: frozenStatus6Text("studio.frozenStatus6.liveRoom.lockTaken", "다른 편집 세션이 이 영역의 잠금을 먼저 획득했어요."),
        });
      }
      return Promise.resolve({
        status: "acquired",
        resource,
        requestId,
        lock: { ...lock, owner: copyParticipant(lock.owner) },
      });
    }

    const transport = this.host.getTransport();
    const acquireLock = transport?.acquireLock;
    if (!transport || !acquireLock) {
      return Promise.resolve({
        status: "denied",
        resource,
        requestId,
        code: "unsupported_transport",
        message: frozenStatus6Text("studio.frozenStatus6.liveRoom.lockUnsupported", "현재 팀 연결은 서버 확인형 편집 잠금을 지원하지 않아요."),
      });
    }
    let resolveResult!: (result: StudioLiveLockAcquireResult) => void;
    const promise = new Promise<StudioLiveLockAcquireResult>((resolve) => {
      resolveResult = resolve;
    });
    const pending: PendingStudioLiveLockClaim = { resource, requestId, promise, resolve: resolveResult, timeout: null };
    this.pendingLockClaims.set(resource, pending);
    pending.timeout = this.host.scheduleTimeout(() => {
      this.completePendingLockClaim(pending, {
        status: "timeout",
        resource,
        requestId,
        message: frozenStatus6Text("studio.frozenStatus6.liveRoom.lockResponseTimeout", "팀 서버의 편집 잠금 응답 시간이 초과됐어요."),
      });
    }, this.host.lockAckTimeoutMs);

    const request: StudioLiveLockRequest = {
      resource,
      requestId,
      leaseMs: managed?.leaseMs ?? this.host.lockLeaseMs,
      ...(managed?.renewLeaseId ? { renewLeaseId: managed.renewLeaseId } : {}),
    };
    let operation: Promise<StudioLiveLockAcquireResult>;
    try {
      operation = acquireLock.call(transport, request);
    } catch (error) {
      this.completePendingLockClaim(pending, {
        status: "denied",
        resource,
        requestId,
        code: "transport_error",
        message: error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.liveRoom.lockSendFailed", "편집 잠금 요청을 보내지 못했어요."),
      });
      return promise;
    }
    void operation.then(
      (result) => this.acceptTransportLockResult(pending, result),
      (error: unknown) => {
        this.completePendingLockClaim(pending, {
          status: "denied",
          resource,
          requestId,
          code: "transport_error",
          message: error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.liveRoom.lockConfirmFailed", "편집 잠금 요청을 확인하지 못했어요."),
        });
      },
    );
    return promise;
  }

  releaseLock(resource: string): boolean {
    if (this.pendingLockReleases.has(resource)) return true;
    const current = this.locks.get(resource);
    if (!current || current.owner.sessionId !== this.host.participant.sessionId) return false;
    if (!this.usesCooperativeLocks()) {
      void this.releaseLockAsync(resource);
      return true;
    }
    this.locks.delete(resource);
    this.host.emitLocks();
    try {
      return this.sendCooperativeLockEnvelope(this.host.buildEnvelope("lock:release", { resource, claimId: current.claimId }, null, this.host.now()));
    } catch {
      return false;
    }
  }

  releaseLockAsync(resource: string): Promise<StudioLiveLockReleaseResult> {
    const existingPending = this.pendingLockReleases.get(resource);
    if (existingPending) return existingPending.promise;

    let requestId = "unavailable";
    try {
      requestId = this.host.randomId();
    } catch (error) {
      return Promise.resolve({
        status: "denied",
        resource,
        requestId,
        claimId: "unavailable",
        code: "invalid_request",
        message: error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.liveRoom.unlockRequestInvalid", "편집 잠금 해제 요청이 올바르지 않아요."),
      });
    }
    const current = this.locks.get(resource);
    if (!current || current.owner.sessionId !== this.host.participant.sessionId) {
      return Promise.resolve({
        status: "denied",
        resource,
        requestId,
        claimId: current?.claimId ?? "unavailable",
        code: "not_owned",
        message: frozenStatus6Text("studio.frozenStatus6.liveRoom.noOwnedLock", "현재 세션이 소유한 편집 잠금이 없어요."),
      });
    }
    if (!this.host.isReady()) {
      return Promise.resolve({
        status: "revoked",
        resource,
        requestId,
        claimId: current.claimId,
        code: "not_ready",
        message: frozenStatus6Text("studio.frozenStatus6.liveRoom.connectionNotReady", "공동작업 연결이 준비되지 않았어요."),
      });
    }

    const request: StudioLiveLockReleaseRequest = { resource, requestId, claimId: current.claimId };
    if (this.usesCooperativeLocks()) {
      this.locks.delete(resource);
      this.host.emitLocks();
      let sent = false;
      try {
        sent = this.sendCooperativeLockEnvelope(this.host.buildEnvelope("lock:release", { resource, claimId: current.claimId }));
      } catch {
        // Local cleanup already completed; the bounded peer lease is the release fallback.
      }
      return Promise.resolve({ status: "released", resource, requestId, claimId: current.claimId, released: sent });
    }

    const transport = this.host.getTransport();
    const releaseLock = transport?.releaseLock;
    if (!transport || !releaseLock) {
      // Compatibility seam for custom/legacy server transports without correlated release.
      const sent = this.host.post("lock:release", { resource, claimId: current.claimId });
      if (sent) {
        this.locks.delete(resource);
        this.host.emitLocks();
      }
      return Promise.resolve(
        sent
          ? { status: "released", resource, requestId, claimId: current.claimId, released: true }
          : {
              status: "denied",
              resource,
              requestId,
              claimId: current.claimId,
              code: "unsupported_transport",
              message: frozenStatus6Text("studio.frozenStatus6.liveRoom.unlockUnsupported", "현재 팀 연결은 서버 확인형 잠금 해제를 지원하지 않아요."),
            },
      );
    }

    let resolveResult!: (result: StudioLiveLockReleaseResult) => void;
    const promise = new Promise<StudioLiveLockReleaseResult>((resolve) => {
      resolveResult = resolve;
    });
    const pending: PendingStudioLiveLockRelease = { request, promise, resolve: resolveResult, timeout: null };
    this.pendingLockReleases.set(resource, pending);
    pending.timeout = this.host.scheduleTimeout(() => {
      this.completePendingLockRelease(pending, {
        status: "timeout",
        resource,
        requestId,
        claimId: current.claimId,
        message: frozenStatus6Text("studio.frozenStatus6.liveRoom.unlockResponseTimeout", "팀 서버의 편집 잠금 해제 응답 시간이 초과됐어요."),
      });
    }, Math.max(this.host.lockAckTimeoutMs, STUDIO_LIVE_LOCK_MAX_LEASE_MS + 500));

    let operation: Promise<StudioLiveLockReleaseResult>;
    try {
      operation = releaseLock.call(transport, request);
    } catch (error) {
      this.completePendingLockRelease(pending, {
        status: "denied",
        resource,
        requestId,
        claimId: current.claimId,
        code: "transport_error",
        message: error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.liveRoom.unlockSendFailed", "편집 잠금 해제 요청을 보내지 못했어요."),
      });
      return promise;
    }
    void operation.then(
      (result) => this.acceptTransportLockReleaseResult(pending, result),
      (error: unknown) => {
        this.completePendingLockRelease(pending, {
          status: "denied",
          resource,
          requestId,
          claimId: current.claimId,
          code: "transport_error",
          message: error instanceof Error ? error.message : frozenStatus6Text("studio.frozenStatus6.liveRoom.unlockConfirmFailed", "편집 잠금 해제를 확인하지 못했어요."),
        });
      },
    );
    return promise;
  }

  renewOnHeartbeat(now: number): void {
    for (const lock of Array.from(this.locks.values())) {
      if (lock.owner.sessionId !== this.host.participant.sessionId) continue;
      if (this.manuallyRenewedLocks.has(lock.resource)) continue;
      if (this.pendingLockReleases.has(lock.resource)) continue;
      const payload: StudioLiveLockClaimPayload = { resource: lock.resource, claimId: lock.claimId, leaseUntil: now + this.host.lockLeaseMs };
      const envelope = this.host.buildEnvelope("lock:claim", payload, null, now);
      if (this.usesCooperativeLocks()) {
        this.applyLockClaim(envelope);
        if (!this.sendCooperativeLockEnvelope(envelope)) {
          // Do not keep a local-only extension when collaborators missed the renewal.
          this.locks.set(lock.resource, lock);
          this.host.emitLocks();
        }
      } else {
        this.host.sendEnvelope(envelope);
      }
    }
  }

  applyLockClaim(envelope: StudioLiveEnvelope<"lock:claim">): void {
    if (applyLockClaimToMap(this.locks, envelope, this.host.now())) this.host.emitLocks();
  }

  applyLockRelease(envelope: StudioLiveEnvelope<"lock:release">): void {
    if (applyLockReleaseToMap(this.locks, envelope)) this.host.emitLocks();
  }

  handleTransportLockEvent(event: Extract<StudioLiveTransportControlEvent, { type: "lock" }>): void {
    if (event.lock.action === "acquired") {
      const next: StudioLiveLock = {
        resource: event.lock.resource,
        claimId: event.lock.claimId,
        owner: copyParticipant(event.lock.owner),
        leaseUntil: event.lock.leaseUntil,
      };
      if (next.owner.sessionId === this.host.participant.sessionId && this.pendingLockReleases.has(next.resource)) return;
      this.locks.set(next.resource, next);
      this.host.emitLocks();
      const pending = this.pendingLockClaims.get(next.resource);
      if (pending && event.lock.requestId === pending.requestId && next.owner.sessionId === this.host.participant.sessionId) {
        this.completePendingLockClaim(pending, {
          status: "acquired",
          resource: next.resource,
          requestId: pending.requestId,
          lock: { ...next, owner: copyParticipant(next.owner) },
        });
      }
      return;
    }
    const current = this.locks.get(event.lock.resource);
    if (!current || current.claimId !== event.lock.claimId) return;
    this.locks.delete(event.lock.resource);
    this.host.emitLocks();
  }

  releaseSelfLocksOnClose(): void {
    for (const lock of this.locks.values()) {
      if (lock.owner.sessionId !== this.host.participant.sessionId) continue;
      this.host.post("lock:release", { resource: lock.resource, claimId: lock.claimId });
    }
  }

  deletePeerLocks(sessionId: string): boolean {
    return deleteLocksByOwner(this.locks, sessionId);
  }

  pruneExpired(now: number): boolean {
    return pruneExpiredLocks(this.locks, this.host.participant.sessionId, this.host.hasPeer, now);
  }

  revokePending(code: string, message: string): void {
    for (const pending of Array.from(this.pendingLockClaims.values())) {
      this.completePendingLockClaim(pending, { status: "revoked", resource: pending.resource, requestId: pending.requestId, code, message });
    }
    for (const pending of Array.from(this.pendingLockReleases.values())) {
      this.completePendingLockRelease(pending, { status: "revoked", resource: pending.request.resource, requestId: pending.request.requestId, claimId: pending.request.claimId, code, message });
    }
  }

  clearLocks(): boolean {
    const hadLocks = this.locks.size > 0;
    this.locks.clear();
    return hadLocks;
  }

  clearAll(): void {
    this.locks.clear();
    this.manuallyRenewedLocks.clear();
  }

  private usesCooperativeLocks(): boolean {
    return this.host.getTransport()?.mode === "local" || this.host.getCanvasLockPolicy() === "cooperative";
  }

  /**
   * A solo editor must not lose local drawing because no collaboration route exists. Once a peer
   * is present, however, a cooperative claim succeeds only after the complete room route accepts
   * the envelope; the P2P overlay itself rejects partial mesh fanout.
   */
  private sendCooperativeLockEnvelope(envelope: StudioLiveEnvelope): boolean {
    let sent = false;
    try {
      sent = this.host.getTransport()?.send(envelope) === true;
    } catch {
      // Treat adapter exceptions like a failed route; solo editing remains local.
    }
    return sent || this.host.getPeerCount() === 0;
  }

  private claimLocalLock(resource: string, requestId?: string, requestedAt = this.host.now()): boolean {
    if (!this.host.isReady()) return false;
    this.host.pruneRoomExpired(requestedAt);
    if (findConflictingLock(this.locks, this.host.participant.sessionId, resource, requestedAt)) return false;
    const previous = this.locks.get(resource);
    const claimId = previous?.claimId ?? requestId ?? this.host.randomId();
    const payload: StudioLiveLockClaimPayload = { resource, claimId, leaseUntil: requestedAt + this.host.lockLeaseMs };
    const envelope = this.host.buildEnvelope("lock:claim", payload, null, requestedAt);
    this.applyLockClaim(envelope);
    if (this.sendCooperativeLockEnvelope(envelope)) return true;

    // A mesh send can fail after one peer accepted a brand-new claim. Retract only that new claim.
    if (!previous) {
      try {
        this.host.getTransport()?.send(this.host.buildEnvelope("lock:release", { resource, claimId }, null, requestedAt));
      } catch {
        // The original short lease remains the bounded fallback if compensation also cannot be sent.
      }
    }
    if (previous) this.locks.set(resource, previous);
    else this.locks.delete(resource);
    this.host.emitLocks();
    return false;
  }

  private acceptTransportLockResult(pending: PendingStudioLiveLockClaim, result: StudioLiveLockAcquireResult): void {
    if (this.pendingLockClaims.get(pending.resource) !== pending) return;
    const validated = validateTransportLockAcquireResult(pending, result, this.host.participant.sessionId, this.host.now());
    if (validated.status === "acquired") {
      const lock = validated.lock;
      const previous = this.locks.get(lock.resource);
      this.locks.set(lock.resource, { ...lock, owner: copyParticipant(lock.owner) });
      if (previous?.claimId !== lock.claimId || previous.owner.sessionId !== lock.owner.sessionId || previous.leaseUntil !== lock.leaseUntil) {
        this.host.emitLocks();
      }
    }
    this.completePendingLockClaim(pending, validated);
  }

  private completePendingLockClaim(pending: PendingStudioLiveLockClaim, result: StudioLiveLockAcquireResult): void {
    if (this.pendingLockClaims.get(pending.resource) !== pending) return;
    this.pendingLockClaims.delete(pending.resource);
    if (pending.timeout !== null) this.host.cancelTimeout(pending.timeout);
    pending.timeout = null;
    pending.resolve(result);
  }

  private acceptTransportLockReleaseResult(pending: PendingStudioLiveLockRelease, result: StudioLiveLockReleaseResult): void {
    if (this.pendingLockReleases.get(pending.request.resource) !== pending) return;
    this.completePendingLockRelease(pending, validateTransportLockReleaseResult(pending, result));
  }

  private completePendingLockRelease(pending: PendingStudioLiveLockRelease, result: StudioLiveLockReleaseResult): void {
    if (this.pendingLockReleases.get(pending.request.resource) !== pending) return;
    this.pendingLockReleases.delete(pending.request.resource);
    this.manuallyRenewedLocks.delete(pending.request.resource);
    if (pending.timeout !== null) this.host.cancelTimeout(pending.timeout);
    pending.timeout = null;
    const current = this.locks.get(pending.request.resource);
    if (current?.owner.sessionId === this.host.participant.sessionId) {
      // Release intent wins locally even on timeout/denial so this Room never heartbeats it again.
      this.locks.delete(pending.request.resource);
      this.host.emitLocks();
    }
    pending.resolve(result);
  }
}
